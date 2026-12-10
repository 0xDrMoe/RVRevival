// A copy of each nightly backup somewhere other than this server: any
// S3-compatible storage (Cloudflare R2, Backblaze B2, Wasabi, MinIO, AWS S3).
// storage/backups.js makes the backup; this gzips it and uploads it as
// <prefix>bot-YYYY-MM-DD.db.gz. Off until the BACKUP_S3_* keys are in .env.
//
// No SDK: one signed PUT (AWS Signature Version 4, path-style address,
// unsigned payload so the file is streamed rather than read into memory).
// How long copies are kept is the bucket's own lifecycle rule.

import { createHash, createHmac } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { rm, stat } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";

export const DEFAULT_REGION = "auto";
export const DEFAULT_PREFIX = "rabble/";
// A night's upload that takes longer than this is given up on.
export const UPLOAD_TIMEOUT_MS = 15 * 60 * 1000;
const UNSIGNED = "UNSIGNED-PAYLOAD";
const KEYS = ["BACKUP_S3_ENDPOINT", "BACKUP_S3_BUCKET", "BACKUP_S3_ACCESS_KEY_ID", "BACKUP_S3_SECRET_ACCESS_KEY"];

const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const hmac = (key, text) => createHmac("sha256", key).update(text).digest();
// S3 wants every byte but A-Z a-z 0-9 - _ . ~ percent-encoded.
const encode = (text) => encodeURIComponent(text).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

// The BACKUP_S3_* settings from .env, or null when off-site copies are off.
// Throws when only some are set, or one is malformed.
export function offsiteSettings(env = process.env) {
  const value = (name) => env[name]?.trim() || null;
  const given = KEYS.filter((name) => value(name));
  if (given.length === 0) {
    return null;
  }
  if (given.length < KEYS.length) {
    throw new Error(`Off-site backups need all of ${KEYS.join(", ")}; missing ${KEYS.filter((name) => !given.includes(name)).join(", ")}.`);
  }
  let endpoint;
  try {
    endpoint = new URL(value("BACKUP_S3_ENDPOINT"));
  } catch {
    throw new Error("BACKUP_S3_ENDPOINT should be an address like https://<account>.r2.cloudflarestorage.com.");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
  if (endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && local)) {
    throw new Error("BACKUP_S3_ENDPOINT should start with https://.");
  }
  const bucket = value("BACKUP_S3_BUCKET");
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) {
    throw new Error("BACKUP_S3_BUCKET should be a bucket name (lowercase letters, numbers, dots and dashes).");
  }
  const prefix = (value("BACKUP_S3_PREFIX") ?? DEFAULT_PREFIX).replace(/^\/+/, "");
  if (prefix.length > 200 || /[^\w./-]/.test(prefix)) {
    throw new Error("BACKUP_S3_PREFIX should be a short folder name like rabble/.");
  }
  return {
    endpoint: endpoint.href.replace(/\/+$/, ""),
    bucket,
    region: value("BACKUP_S3_REGION") ?? DEFAULT_REGION,
    prefix: prefix && !prefix.endsWith("/") ? `${prefix}/` : prefix,
    accessKeyId: value("BACKUP_S3_ACCESS_KEY_ID"),
    secretAccessKey: value("BACKUP_S3_SECRET_ACCESS_KEY"),
  };
}

// Signs one request (Signature Version 4, service "s3"). `headers` are the
// ones to sign besides host, x-amz-date and x-amz-content-sha256. Returns
// every header to send, Authorization included.
export function signRequest({ method, url, headers = {}, payloadHash = UNSIGNED, accessKeyId, secretAccessKey, region, now = Date.now() }) {
  const target = new URL(url);
  const amzDate = new Date(now).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = amzDate.slice(0, 8);
  const all = { ...headers, host: target.host, "x-amz-content-sha256": payloadHash, "x-amz-date": amzDate };
  const signed = Object.fromEntries(Object.entries(all).map(([name, value]) => [name.toLowerCase(), String(value).trim().replace(/\s+/g, " ")]));
  const names = Object.keys(signed).sort();
  const query = [...target.searchParams.entries()]
    .map(([name, value]) => `${encode(name)}=${encode(value)}`)
    .sort()
    .join("&");
  const canonical = [method, target.pathname, query, ...names.map((name) => `${name}:${signed[name]}`), "", names.join(";"), payloadHash].join("\n");
  const scope = `${day}/${region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n");
  const key = ["s3", "aws4_request"].reduce((secret, part) => hmac(secret, part), hmac(hmac(`AWS4${secretAccessKey}`, day), region));
  const signature = hmac(key, toSign).toString("hex");
  return { ...signed, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}` };
}

// Sends `file` (already on disk, `bytes` long) to `url` with one PUT.
function put(url, headers, file, bytes, timeoutMs) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const send = target.protocol === "http:" ? httpRequest : httpsRequest;
    const request = send(target, { method: "PUT", headers: { ...headers, "content-length": bytes }, timeout: timeoutMs }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.length < 16 && chunks.push(chunk));
      response.on("end", () => {
        if (response.statusCode >= 200 && response.statusCode < 300) {
          resolve();
          return;
        }
        // The storage's own reason (<Code>AccessDenied</Code>), never the request.
        const code = /<Code>([\w.]{1,60})<\/Code>/.exec(Buffer.concat(chunks).toString("utf8"))?.[1];
        reject(new Error(`The storage answered ${response.statusCode}${code ? ` (${code})` : ""}.`));
      });
      response.on("error", reject);
    });
    request.on("timeout", () => request.destroy(new Error("The upload took too long.")));
    request.on("error", reject);
    createReadStream(file).on("error", (error) => request.destroy(error)).pipe(request);
  });
}

// An uploader for `settings` (offsiteSettings()): upload(file, day) gzips the
// backup next to it, uploads that and removes it. Returns { key, bytes }.
export function createOffsiteUploader(settings, { now = Date.now, timeoutMs = UPLOAD_TIMEOUT_MS } = {}) {
  return {
    bucket: settings.bucket,
    async upload(file, day) {
      const packed = `${file}.${process.pid}.gz.tmp`;
      try {
        await pipeline(createReadStream(file), createGzip({ level: 6 }), createWriteStream(packed, { mode: 0o600 }));
        const { size } = await stat(packed);
        const key = `${settings.prefix}bot-${day}.db.gz`;
        const url = `${settings.endpoint}/${settings.bucket}/${key.split("/").map(encode).join("/")}`;
        const headers = signRequest({
          method: "PUT",
          url,
          headers: { "content-type": "application/gzip" },
          accessKeyId: settings.accessKeyId,
          secretAccessKey: settings.secretAccessKey,
          region: settings.region,
          now: now(),
        });
        await put(url, headers, packed, size, timeoutMs);
        return { key, bytes: size };
      } finally {
        await rm(packed, { force: true });
      }
    },
  };
}
