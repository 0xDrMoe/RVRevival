import { describe, expect, it, vi } from "vitest";
import { botInfoButtons } from "../src/commands/botInfo.js";
import { ConfigError, voteUrl } from "../src/config.js";
import { createBotListPoster, dblToken, REPEAT_AFTER_MS, topggToken } from "../src/stats/botLists.js";
import { closeDatabase } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";
import { proDashboard } from "./helpers/proDashboard.js";

describe("bot lists", () => {
  it("sends the server count to discordbotlist.com too, each list on its own", async () => {
    const BOT = "100000000000000001";
    expect(dblToken({})).toBeNull();
    expect(dblToken({ DBL_TOKEN: " tok2 " })).toBe("tok2");
    const fetch = vi.fn(async (url) => ({ ok: !url.includes("top.gg"), status: url.includes("top.gg") ? 500 : 200 }));
    const poster = createBotListPoster({ token: "tok", dblToken: "tok2", logger: fakeLogger(), fetch });
    expect(poster.enabled).toBe(true);
    expect(await poster.post({ servers: 42, shards: 1, botId: BOT })).toBe(true);
    const [url, init] = fetch.mock.calls.find(([address]) => address.includes("discordbotlist.com"));
    expect(url).toBe(`https://discordbotlist.com/api/v1/bots/${BOT}/stats`);
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("tok2");
    expect(JSON.parse(init.body)).toEqual({ guilds: 42 });
    // top.gg refused: only it is tried again.
    expect(await poster.post({ servers: 42, shards: 1, botId: BOT })).toBe(false);
    expect(fetch.mock.calls.map(([address]) => new URL(address).hostname)).toEqual(["top.gg", "discordbotlist.com", "top.gg"]);
    // Only this list, and nothing until the bot's ID is known.
    const only = vi.fn(async () => ({ ok: true, status: 200 }));
    const alone = createBotListPoster({ dblToken: "tok2", logger: fakeLogger(), fetch: only });
    expect(alone.enabled).toBe(true);
    expect(await alone.post({ servers: 7 })).toBe(false);
    expect(only).not.toHaveBeenCalled();
    expect(await alone.post({ servers: 7, botId: BOT })).toBe(true);
    expect(only).toHaveBeenCalledTimes(1);
  });

  it("sends the slash commands to discordbotlist.com once, with the token the way it takes it", async () => {
    const BOT = "100000000000000001";
    const commands = [{ name: "ping", description: "Pong!", type: 1 }];
    // This list wants "Bot " in front: the bare token is refused first.
    const fetch = vi.fn(async (_url, init) => (init.headers.Authorization === "Bot tok2" ? { ok: true, status: 200 } : { ok: false, status: 401 }));
    const poster = createBotListPoster({ token: null, dblToken: "tok2", logger: fakeLogger(), fetch });
    expect(await poster.postCommands({ commands })).toBe(false);
    expect(await poster.postCommands({ commands: [], botId: BOT })).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(await poster.postCommands({ commands, botId: BOT })).toBe(true);
    expect(fetch.mock.calls.map(([, init]) => init.headers.Authorization)).toEqual(["tok2", "Bot tok2"]);
    const [url, init] = fetch.mock.calls[1];
    expect(url).toBe(`https://discordbotlist.com/api/v1/bots/${BOT}/commands`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual(commands);
    // Sent already: not again. The count goes straight out the way that worked.
    expect(await poster.postCommands({ commands, botId: BOT })).toBe(false);
    expect(await poster.post({ servers: 3, botId: BOT })).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch.mock.calls[2][1].headers.Authorization).toBe("Bot tok2");
    // top.gg isn't sent commands, and a refused list is tried again.
    const refused = vi.fn(async () => ({ ok: false, status: 500 }));
    const both = createBotListPoster({ token: "tok", dblToken: "tok2", logger: fakeLogger(), fetch: refused });
    expect(await both.postCommands({ commands, botId: BOT })).toBe(false);
    expect(await both.postCommands({ commands, botId: BOT })).toBe(false);
    expect(refused.mock.calls.every(([address]) => address.includes("discordbotlist.com/"))).toBe(true);
    expect(refused).toHaveBeenCalledTimes(2);
  });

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
