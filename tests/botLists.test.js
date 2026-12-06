import { describe, expect, it, vi } from "vitest";
import { botInfoButtons } from "../src/commands/botInfo.js";
import { ConfigError, voteUrl } from "../src/config.js";
import { createBotListPoster, REPEAT_AFTER_MS, topggToken } from "../src/stats/botLists.js";
import { closeDatabase } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";
import { proDashboard } from "./helpers/proDashboard.js";

describe("bot lists", () => {
  it("sends the server count to top.gg, only when it's worth sending", async () => {
    const clock = { now: 1_000_000 };
    const fetch = vi.fn(async () => ({ ok: true, status: 204 }));
    const poster = createBotListPoster({ token: "tok", logger: fakeLogger(), fetch, now: () => clock.now });
    expect(await poster.post({ servers: 42, shards: 1 })).toBe(true);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://top.gg/api/v1/projects/@me/metrics");
    expect(init.method).toBe("PATCH");
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect(JSON.parse(init.body)).toEqual({ server_count: 42, shard_count: 1 });
    // Same count again soon: nothing sent. A new count, or hours later: sent.
    expect(await poster.post({ servers: 42 })).toBe(false);
    expect(await poster.post({ servers: 43 })).toBe(true);
    clock.now += REPEAT_AFTER_MS + 1;
    expect(await poster.post({ servers: 43 })).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("sends nothing without a token and survives a list that's down", async () => {
    const fetch = vi.fn(async () => ({ ok: false, status: 401 }));
    const off = createBotListPoster({ token: null, logger: fakeLogger(), fetch });
    expect(off.enabled).toBe(false);
    expect(await off.post({ servers: 5 })).toBe(false);
    off.start(() => ({ servers: 5 }));
    expect(fetch).not.toHaveBeenCalled();
    const logger = fakeLogger();
    const refused = createBotListPoster({ token: "tok", logger, fetch });
    expect(await refused.post({ servers: 5 })).toBe(false);
    const down = createBotListPoster({ token: "tok", logger, fetch: vi.fn(async () => Promise.reject(new Error("offline"))) });
    expect(await down.post({ servers: 5 })).toBe(false);
    // A refused count is tried again next time.
    fetch.mockResolvedValueOnce({ ok: true, status: 204 });
    expect(await refused.post({ servers: 5 })).toBe(true);
    expect(await refused.post({ servers: -1 })).toBe(false);
  });

  it("reads the token and the vote link from .env", () => {
    expect(topggToken({})).toBeNull();
    expect(topggToken({ TOPGG_TOKEN: " Bearer abc " })).toBe("abc");
    expect(voteUrl({})).toBeNull();
    expect(voteUrl({ VOTE_URL: "https://top.gg/bot/1/vote" })).toBe("https://top.gg/bot/1/vote");
    expect(() => voteUrl({ VOTE_URL: "javascript:alert(1)" })).toThrow(ConfigError);
    expect(() => voteUrl({ VOTE_URL: "http://top.gg/bot/1/vote" })).toThrow(ConfigError);
  });

  it("shows a Vote button on /botinfo only with a vote link", () => {
    const urls = (options) => botInfoButtons({ clientId: "1", dashboardUrl: "https://rabble.example", language: "en", ...options })[0].components.map((button) => button.data.url);
    expect(urls({})).toEqual(["https://rabble.example", "https://rabble.example/invite", "https://rabble.example/privacy"]);
    expect(urls({ voteLink: "https://top.gg/bot/1/vote" })).toContain("https://top.gg/bot/1/vote");
  });

  it("sends /vote to the vote link, or a 404 without one", async () => {
    const withLink = await proDashboard({ config: { voteUrl: "https://top.gg/bot/1/vote" } });
    const go = await withLink.send({}, "GET", "/vote");
    expect(go.statusCode).toBe(302);
    expect(go.headers.location).toBe("https://top.gg/bot/1/vote");
    await withLink.app.close();
    closeDatabase(withLink.db);
    const without = await proDashboard();
    expect((await without.send({}, "GET", "/vote")).statusCode).toBe(404);
    await without.app.close();
    closeDatabase(without.db);
  });
});
