// What keeps the site quick: big files compressed once, everything a page
// needs named up front, and Discord's answers reused while a fresh one loads.
import zlib from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assetVersion, preloadTags, scriptsNeeded, versionedScripts } from "../src/dashboard/app.js";
import { createDiscordApi } from "../src/dashboard/discordApi.js";
import { compressedAsset, preferredEncoding } from "../src/dashboard/staticAssets.js";
import { G1, proDashboard } from "./helpers/proDashboard.js";

describe("compressed files", () => {
  it("picks brotli, then gzip, and respects a refusal", () => {
    expect(preferredEncoding("gzip, deflate, br")).toBe("br");
    expect(preferredEncoding("gzip, deflate")).toBe("gzip");
    expect(preferredEncoding("br;q=0, gzip;q=0.5")).toBe("gzip");
    expect(preferredEncoding("identity")).toBeUndefined();
    expect(preferredEncoding(undefined)).toBeUndefined();
  });

  const fakeReply = () => {
    const reply = { headers: {}, body: undefined };
    reply.type = (value) => reply.header("Content-Type", value);
    reply.header = (name, value) => {
      reply.headers[name] = value;
      return reply;
    };
    reply.send = (body) => {
      reply.body = body;
      return reply;
    };
    return reply;
  };

  it("compresses a file once and sends the same bytes afterwards", async () => {
    const text = "const answer = 42;\n".repeat(400);
    const asset = compressedAsset(text, "text/javascript; charset=utf-8");
    const first = await asset.send({ headers: { "accept-encoding": "br, gzip" } }, fakeReply());
    const second = await asset.send({ headers: { "accept-encoding": "br" } }, fakeReply());
    expect(first.headers["Content-Encoding"]).toBe("br");
    expect(first.headers.Vary).toBe("Accept-Encoding");
    expect(second.body).toBe(first.body);
    expect(zlib.brotliDecompressSync(first.body).toString()).toBe(text);
    const zipped = await asset.send({ headers: { "accept-encoding": "gzip" } }, fakeReply());
    expect(zipped.headers["Content-Encoding"]).toBe("gzip");
    expect(zlib.gunzipSync(zipped.body).toString()).toBe(text);
  });

  it("sends small files, and browsers that take no encoding, the plain text", async () => {
    const small = await compressedAsset("tiny", "text/plain").send({ headers: { "accept-encoding": "br" } }, fakeReply());
    expect(small.headers["Content-Encoding"]).toBeUndefined();
    expect(small.body.toString()).toBe("tiny");
    const plain = await compressedAsset("x".repeat(5000), "text/plain").send({ headers: {} }, fakeReply());
    expect(plain.headers["Content-Encoding"]).toBeUndefined();
    expect(plain.body.length).toBe(5000);
  });
});

describe("what a page fetches up front", () => {
  const version = "0123456789ab";
  const scripts = versionedScripts(version);

  it("follows imports made up front, never import()", () => {
    const shell = scriptsNeeded(scripts, ["/app.js"]);
    expect(shell).toContain("/ui.js");
    expect(shell).toContain("/fun.js");
    expect(shell).not.toContain("/dashboard.js");
    expect(shell).not.toContain("/guide.js");
    const signedIn = scriptsNeeded(scripts, ["/app.js", "/dashboard.js", "/guide.js"]);
    expect(signedIn).toContain("/layoutBoard.js");
    expect(signedIn).toContain("/guideCommands.js");
    expect(signedIn).not.toContain("/emojiData.js");
    expect(new Set(signedIn).size).toBe(signedIn.length);
  });

  it("names the dashboard's scripts only on signed-in pages, always under the versioned address", () => {
    const home = preloadTags(scripts, version, "/");
    expect(home).toContain(`href="/locales/en.json?v=${version}"`);
    expect(home).toContain(`<link rel="modulepreload" href="/ui.js?v=${version}" />`);
    expect(home).not.toContain("dashboard.js");
    expect(home).not.toContain("/app.js");
    expect(preloadTags(scripts, version, "/guide")).toContain(`/guide.js?v=${version}`);
    const server = preloadTags(scripts, version, `/g/${G1}/automod`);
    expect(server).toContain(`/dashboard.js?v=${version}`);
    expect(server).toContain(`/guideCommands.js?v=${version}`);
    for (const tag of server.split("\n")) {
      expect(tag).toContain(`?v=${version}"`);
    }
  });

  describe("as served", () => {
    let app;
    afterEach(async () => {
      await app?.close();
    });

    it("fills the page's preload tags and serves the words and the stylesheet compressed and kept for good", async () => {
      ({ app } = await proDashboard());
      const version = assetVersion();
      const home = (await app.inject({ method: "GET", url: "/" })).body;
      expect(home).not.toContain("%PRELOAD%");
      expect(home).toContain(`<link rel="modulepreload" href="/fun.js?v=${version}" />`);
      // No address is asked for twice under two names.
      expect(home).not.toMatch(/href="\/[\w.]+\.js"/);
      const server = (await app.inject({ method: "GET", url: `/g/${G1}/overview` })).body;
      expect(server).toContain(`<link rel="modulepreload" href="/dashboard.js?v=${version}" />`);

      for (const [url, type] of [
        [`/locales/en.json?v=${version}`, "application/json"],
        [`/style.css?v=${version}`, "text/css"],
        [`/dashboard.js?v=${version}`, "text/javascript"],
      ]) {
        const response = await app.inject({ method: "GET", url, headers: { "accept-encoding": "gzip, br" } });
        expect(response.statusCode, url).toBe(200);
        expect(response.headers["content-type"], url).toContain(type);
        expect(response.headers["content-encoding"], url).toBe("br");
        expect(response.headers["cache-control"], url).toBe("public, max-age=31536000, immutable");
        expect(response.headers.vary, url).toContain("Accept-Encoding");
      }
      const words = await app.inject({ method: "GET", url: "/locales/en.json" });
      expect(words.headers["cache-control"]).toBe("public, max-age=0");
      expect(JSON.parse(words.body).appName ?? JSON.parse(words.body)).toBeTruthy();
    });
  });
});

describe("Discord's answers are reused while a fresh one loads", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const tick = () => new Promise((resolve) => setImmediate(resolve));

  function slowDiscord() {
    let version = 0;
    const waiting = [];
    const rest = {
      get: vi.fn(
        (route) =>
          new Promise((resolve) => {
            version += 1;
            const value = route.endsWith("/channels") ? [{ id: "1", name: `channel-v${version}` }] : { id: "5", name: `v${version}`, roles: [] };
            waiting.push(() => resolve(value));
          }),
      ),
    };
    // Lets Discord answer everything asked so far.
    const answer = async () => {
      await tick();
      while (waiting.length > 0) {
        waiting.shift()();
      }
      await tick();
    };
    return { rest, answer, discord: createDiscordApi({ config: { url: "https://example.test", clientId: "9" }, rest }) };
  }

  it("answers at once from a kept server, refreshes behind it, and waits once it is too old", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { rest, answer, discord } = slowDiscord();
    const first = discord.guild("5");
    await answer();
    expect((await first).name).toBe("v1");
    // Within half a minute: the kept answer, Discord isn't asked.
    vi.advanceTimersByTime(20_000);
    expect((await discord.guild("5")).name).toBe("v1");
    expect(rest.get).toHaveBeenCalledTimes(1);
    // Older: still answered at once, with a fresh one fetched behind it.
    vi.advanceTimersByTime(60_000);
    expect((await discord.guild("5")).name).toBe("v1");
    expect(rest.get).toHaveBeenCalledTimes(2);
    await answer();
    expect((await discord.guild("5")).name).toBe("v2");
    // Too old to show: waits for Discord.
    vi.advanceTimersByTime(11 * 60_000);
    let settled = false;
    const late = discord.guild("5").then((guild) => {
      settled = true;
      return guild;
    });
    await tick();
    expect(settled).toBe(false);
    await answer();
    expect((await late).name).toBe("v3");
  });

  it("keeps the old answer when the refresh fails", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let fail = false;
    const rest = { get: vi.fn(async () => (fail ? Promise.reject(new Error("Discord is down")) : { id: "5", name: "kept", roles: [] })) };
    const discord = createDiscordApi({ config: { url: "https://example.test", clientId: "9" }, rest });
    await discord.guild("5");
    fail = true;
    vi.advanceTimersByTime(60_000);
    expect((await discord.guild("5")).name).toBe("kept");
    await tick();
    expect((await discord.guild("5")).name).toBe("kept");
  });

  it("a member's roles, which decide access, are never reused past half a minute", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const rest = { get: vi.fn(async () => ({ roles: [String(rest.get.mock.calls.length)] })) };
    const discord = createDiscordApi({ config: { url: "https://example.test", clientId: "9" }, rest });
    expect((await discord.member("5", "7")).roles).toEqual(["1"]);
    vi.advanceTimersByTime(31_000);
    expect((await discord.member("5", "7")).roles).toEqual(["2"]);
  });

  it("before a change, waits for the server as Discord has it now", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { rest, answer, discord } = slowDiscord();
    const first = Promise.all([discord.guild("5"), discord.channels("5")]);
    await answer();
    await first;
    // Fresh enough: nothing is asked.
    await discord.settleGuild("5");
    expect(rest.get).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(60_000);
    const settling = discord.settleGuild("5");
    await answer();
    await settling;
    expect(rest.get).toHaveBeenCalledTimes(4);
    expect((await discord.guild("5")).name).toBe("v3");
    expect(rest.get).toHaveBeenCalledTimes(4);
  });

  it("a change to a server's settings asks Discord to settle first; reading doesn't", async () => {
    const settleGuild = vi.fn(async () => {});
    const { app, login } = await proDashboard({ discordExtra: { settleGuild } });
    try {
      const cookies = await login();
      await app.inject({ method: "GET", url: `/api/guilds/${G1}`, cookies });
      expect(settleGuild).not.toHaveBeenCalled();
      await app.inject({ method: "PUT", url: `/api/guilds/${G1}/settings`, cookies, headers: { origin: "https://dash.example.com" }, payload: {} });
      expect(settleGuild).toHaveBeenCalledWith(G1);
      // Someone who isn't signed in never makes the dashboard ask Discord.
      settleGuild.mockClear();
      await app.inject({ method: "PUT", url: `/api/guilds/${G1}/settings`, headers: { origin: "https://dash.example.com" }, payload: {} });
      expect(settleGuild).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
});
