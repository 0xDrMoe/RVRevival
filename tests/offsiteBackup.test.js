// Off-site copies of the nightly backup (storage/offsite.js).
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BACKUP_REPORT, BotHealthStore } from "../src/stats/botHealth.js";
import { createBackupScheduler, OFFSITE_RETRY_MS } from "../src/storage/backups.js";
import { openDatabase } from "../src/storage/database.js";
import { createOffsiteUploader, offsiteSettings, signRequest } from "../src/storage/offsite.js";
import { fakeLogger } from "./helpers/fakes.js";

const NOON = Date.parse("2026-12-10T12:00:00Z");
const ENV = {
  BACKUP_S3_ENDPOINT: "https://account.r2.example.com/",
  BACKUP_S3_BUCKET: "rabble-backups",
  BACKUP_S3_ACCESS_KEY_ID: "key-id",
  BACKUP_S3_SECRET_ACCESS_KEY: "secret",
};

describe("off-site backup settings", () => {
  it("is off with no keys, and needs all four", () => {
    expect(offsiteSettings({})).toBeNull();
    expect(offsiteSettings(ENV)).toEqual({ endpoint: "https://account.r2.example.com", bucket: "rabble-backups", region: "auto", prefix: "rabble/", accessKeyId: "key-id", secretAccessKey: "secret" });
    expect(offsiteSettings({ ...ENV, BACKUP_S3_REGION: "us-west-004", BACKUP_S3_PREFIX: "/nightly" })).toMatchObject({ region: "us-west-004", prefix: "nightly/" });
    expect(() => offsiteSettings({ BACKUP_S3_BUCKET: "rabble-backups" })).toThrow(/BACKUP_S3_ENDPOINT/);
  });

  it("refuses a plain http address, a bad bucket or a strange folder", () => {
    expect(() => offsiteSettings({ ...ENV, BACKUP_S3_ENDPOINT: "http://storage.example.com" })).toThrow(/https/);
    expect(() => offsiteSettings({ ...ENV, BACKUP_S3_ENDPOINT: "not an address" })).toThrow();
    expect(() => offsiteSettings({ ...ENV, BACKUP_S3_BUCKET: "Bad Bucket" })).toThrow(/bucket/);
    expect(() => offsiteSettings({ ...ENV, BACKUP_S3_PREFIX: "a b?" })).toThrow(/PREFIX/);
    // A local test server may be plain http.
    expect(offsiteSettings({ ...ENV, BACKUP_S3_ENDPOINT: "http://127.0.0.1:9000" }).endpoint).toBe("http://127.0.0.1:9000");
  });

  it("never puts the secret in an error", () => {
    try {
      offsiteSettings({ ...ENV, BACKUP_S3_BUCKET: "Bad Bucket", BACKUP_S3_SECRET_ACCESS_KEY: "very-secret-value" });
    } catch (error) {
      expect(error.message).not.toContain("very-secret-value");
    }
  });
});

describe("request signing", () => {
  // The worked example in the storage API's own documentation (GET Object).
  it("matches the published Signature Version 4 example", () => {
    const headers = signRequest({
      method: "GET",
      url: "https://examplebucket.s3.amazonaws.com/test.txt",
      headers: { Range: "bytes=0-9" },
      payloadHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      region: "us-east-1",
      now: Date.UTC(2013, 4, 24),
    });
    expect(headers.authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    );
    expect(headers["x-amz-date"]).toBe("20130524T000000Z");
  });
});

describe("uploading a backup", () => {
  let dir;
  let server;
  let received;
  let status;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "rabble-offsite-"));
    received = [];
    status = 200;
    server = createServer((request, response) => {
      const chunks = [];
      request.on("data", (chunk) => chunks.push(chunk));
      request.on("end", () => {
        received.push({ method: request.method, url: request.url, headers: request.headers, body: Buffer.concat(chunks) });
        response.statusCode = status;
        response.end(status === 200 ? "" : "<Error><Code>AccessDenied</Code><Message>no</Message></Error>");
      });
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });

  const uploader = () =>
    createOffsiteUploader(offsiteSettings({ ...ENV, BACKUP_S3_ENDPOINT: `http://127.0.0.1:${server.address().port}` }), { now: () => NOON });

  it("sends the file gzipped with one signed PUT and cleans up after itself", async () => {
    const file = join(dir, "bot-2026-12-10.db");
    const content = Buffer.from("SQLite format 3\0".repeat(500));
    await writeFile(file, content);
    const result = await uploader().upload(file, "2026-12-10");
    expect(result.key).toBe("rabble/bot-2026-12-10.db.gz");
    const [request] = received;
    expect(request.method).toBe("PUT");
    expect(request.url).toBe("/rabble-backups/rabble/bot-2026-12-10.db.gz");
    expect(Number(request.headers["content-length"])).toBe(result.bytes);
    expect(result.bytes).toBeLessThan(content.length);
    expect(gunzipSync(request.body).equals(content)).toBe(true);
    expect(request.headers["x-amz-content-sha256"]).toBe("UNSIGNED-PAYLOAD");
    expect(request.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=key-id\/20261210\/auto\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
    expect(request.headers.authorization).not.toContain("secret");
    expect(await readdir(dir)).toEqual(["bot-2026-12-10.db"]);
  });

  it("reports the storage's refusal without leaving files behind", async () => {
    status = 403;
    const file = join(dir, "bot-2026-12-10.db");
    await writeFile(file, "x");
    await expect(uploader().upload(file, "2026-12-10")).rejects.toThrow("The storage answered 403 (AccessDenied).");
    expect(await readdir(dir)).toEqual(["bot-2026-12-10.db"]);
  });
});

describe("the backup scheduler with off-site copies", () => {
  let dir;
  let db;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "rabble-offsite-"));
    db = openDatabase(join(dir, "bot.db"));
  });
  afterEach(async () => {
    db.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("uploads each day's backup once and remembers it across restarts", async () => {
    const health = new BotHealthStore(db);
    const offsite = { upload: vi.fn(async () => ({ key: "k", bytes: 123 })) };
    let now = NOON;
    const options = { db, health, logger: fakeLogger(), dir: join(dir, "backups"), now: () => now, offsite };
    const scheduler = createBackupScheduler(options);
    await scheduler.check();
    expect(offsite.upload).toHaveBeenCalledWith(expect.stringContaining("bot-2026-12-10.db"), "2026-12-10");
    expect(health.readHealth(BACKUP_REPORT).report.offsite).toEqual({ day: "2026-12-10", bytes: 123, at: NOON });
    await scheduler.check();
    // A restart the same day doesn't upload it again.
    await createBackupScheduler(options).check();
    expect(offsite.upload).toHaveBeenCalledTimes(1);
  });

  it("tries a failed upload again later, and says what went wrong meanwhile", async () => {
    const health = new BotHealthStore(db);
    const upload = vi.fn(async () => {
      throw new Error("The storage answered 403 (AccessDenied).");
    });
    let now = NOON;
    const logger = fakeLogger();
    const scheduler = createBackupScheduler({ db, health, logger, dir: join(dir, "backups"), now: () => now, offsite: { upload } });
    expect(await scheduler.check()).toMatchObject({ day: "2026-12-10" });
    // The backup itself is fine; only the copy failed.
    expect(health.readHealth(BACKUP_REPORT).report).toMatchObject({ lastError: null, offsite: { error: "The storage answered 403 (AccessDenied)." } });
    now += 60 * 60 * 1000;
    await scheduler.check();
    expect(upload).toHaveBeenCalledTimes(1);
    now += OFFSITE_RETRY_MS;
    upload.mockImplementation(async () => ({ key: "k", bytes: 9 }));
    await scheduler.check();
    expect(upload).toHaveBeenCalledTimes(2);
    expect(health.readHealth(BACKUP_REPORT).report.offsite).toEqual({ day: "2026-12-10", bytes: 9, at: now });
  });

  it("reports off-site copies as not set up without an uploader", async () => {
    const health = new BotHealthStore(db);
    await createBackupScheduler({ db, health, logger: fakeLogger(), dir: join(dir, "backups"), now: () => NOON }).check();
    expect(health.readHealth(BACKUP_REPORT).report.offsite).toBeNull();
  });
});
