// Votes from a bot list: the signed webhook, what is kept, and the Voter
// badge on rank cards (cosmetic only).
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { dblWebhookSecret, topggWebhookSecret, voteUrl, voteUrls, ConfigError } from "../src/config.js";
import { DBL_HOOK_PATH, TOPGG_HOOK_PATH } from "../src/dashboard/routes/votes.js";
import { buildRankCardSvg, loadCardFonts } from "../src/images/cards.js";
import { openDatabase } from "../src/storage/database.js";
import { DBL_SAME_VOTE_MS, DBL_VOTE_ID, readDblVote, readTopggEvent, useVoteStore, VOTER_BADGE, VOTER_BADGE_MS, VoteStore, voterBadgeOf } from "../src/stats/votes.js";
import { proDashboard, USER, OTHER } from "./helpers/proDashboard.js";

const SECRET = "whs_test_secret_1234";
const BOT = "100000000000000001";
const vote = (overrides = {}) => ({
  type: "vote.create",
  data: {
    id: "808499215864008704",
    weight: 1,
    created_at: new Date(Date.now() - 1000).toISOString(),
    expires_at: new Date(Date.now() + 12 * 3600_000).toISOString(),
    project: { id: "1", type: "bot", platform: "discord", platform_id: BOT },
    user: { id: "2", platform_id: USER, name: "moe", avatar_url: "" },
    ...overrides,
  },
});
const signed = (body, { secret = SECRET, at = Math.floor(Date.now() / 1000) } = {}) => `t=${at},v1=${createHmac("sha256", secret).update(`${at}.${body}`).digest("hex")}`;

describe("the vote store", () => {
  it("keeps one row per person and counts a vote delivered twice once", () => {
    let now = 1_000_000_000_000;
    const votes = new VoteStore(openDatabase(), { now: () => now });
    expect(votes.get(USER)).toBeNull();
    expect(votes.isVoter(USER)).toBe(false);
    expect(votes.record({ userId: USER, voteId: "a" })).toBe(true);
    expect(votes.record({ userId: USER, voteId: "a" })).toBe(false);
    expect(votes.get(USER)).toEqual({ votes: 1, lastVoteAt: now });
    now += 13 * 3600_000;
    expect(votes.record({ userId: USER, voteId: "b" })).toBe(true);
    expect(votes.get(USER)).toEqual({ votes: 2, lastVoteAt: now });
    expect(votes.record({ userId: "not-an-id", voteId: "c" })).toBe(false);
  });

  it("shows the badge for a week after the last vote, then stops", () => {
    let now = 1_000_000_000_000;
    const votes = new VoteStore(openDatabase(), { now: () => now });
    votes.record({ userId: USER, voteId: "a" });
    useVoteStore(votes);
    try {
      expect(voterBadgeOf(USER)).toBe(VOTER_BADGE);
      expect(voterBadgeOf(OTHER)).toBeNull();
      now += VOTER_BADGE_MS - 1;
      expect(voterBadgeOf(USER)).toBe(VOTER_BADGE);
      now += 2;
      expect(voterBadgeOf(USER)).toBeNull();
    } finally {
      useVoteStore(null);
    }
    expect(voterBadgeOf(USER)).toBeNull();
  });

  it("a vote's time can't be in the future", () => {
    const now = 1_000_000_000_000;
    const votes = new VoteStore(openDatabase(), { now: () => now });
    votes.record({ userId: USER, voteId: "a", at: now + 10 * VOTER_BADGE_MS });
    expect(votes.get(USER).lastVoteAt).toBe(now);
  });
});

describe("reading top.gg's events", () => {
  it("reads a vote, a test, and nothing else", () => {
    expect(readTopggEvent(vote(), { clientId: BOT })).toMatchObject({ kind: "vote", userId: USER, voteId: "808499215864008704", weight: 1 });
    expect(readTopggEvent(vote({ weight: 2 }), { clientId: BOT }).weight).toBe(2);
    expect(readTopggEvent({ type: "webhook.test", data: {} })).toEqual({ kind: "test" });
    expect(readTopggEvent({ type: "something.else" })).toBeNull();
    expect(readTopggEvent(null)).toBeNull();
  });

  it("ignores a vote for another bot or without a Discord user", () => {
    expect(readTopggEvent(vote({ project: { platform_id: "100000000000000009" } }), { clientId: BOT })).toBeNull();
    expect(readTopggEvent(vote({ user: { platform_id: "moe" } }), { clientId: BOT })).toBeNull();
    expect(readTopggEvent(vote({ user: undefined }), { clientId: BOT })).toBeNull();
  });
});

describe("the webhook's secret", () => {
  it("is optional and must look like top.gg's", () => {
    expect(topggWebhookSecret({})).toBeNull();
    expect(topggWebhookSecret({ TOPGG_WEBHOOK_SECRET: ` ${SECRET} ` })).toBe(SECRET);
    expect(() => topggWebhookSecret({ TOPGG_WEBHOOK_SECRET: "hunter2" })).toThrow(ConfigError);
  });

  it("is explained in .env.example", () => {
    const example = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
    expect(example).toContain("TOPGG_WEBHOOK_SECRET=");
    expect(example).toContain("/hooks/topgg");
  });
});

describe(`POST ${TOPGG_HOOK_PATH}`, () => {
  let app;
  afterEach(async () => {
    await app?.close();
  });
  const post = (body, headers = {}) => app.inject({ method: "POST", url: TOPGG_HOOK_PATH, payload: body, headers: { "content-type": "application/json", ...headers } });

  it("is a 404 until a secret is set", async () => {
    ({ app } = await proDashboard());
    const body = JSON.stringify(vote());
    expect((await post(body, { "x-topgg-signature": signed(body) })).statusCode).toBe(404);
  });

  it("counts a signed vote once, with no login and no Origin", async () => {
    const dashboard = await proDashboard({ config: { topggWebhookSecret: SECRET } });
    app = dashboard.app;
    const votes = new VoteStore(dashboard.db);
    const body = JSON.stringify(vote());
    const first = await post(body, { "x-topgg-signature": signed(body) });
    expect(first.statusCode).toBe(200);
    expect(first.headers["cache-control"]).toBe("no-store");
    expect(votes.get(USER).votes).toBe(1);
    // top.gg retries: the same vote again changes nothing.
    expect((await post(body, { "x-topgg-signature": signed(body) })).statusCode).toBe(200);
    expect(votes.get(USER).votes).toBe(1);
    expect(votes.isVoter(USER)).toBe(true);
  });

  it("refuses a missing, wrong or old signature and saves nothing", async () => {
    const dashboard = await proDashboard({ config: { topggWebhookSecret: SECRET } });
    app = dashboard.app;
    const votes = new VoteStore(dashboard.db);
    const body = JSON.stringify(vote());
    expect((await post(body)).statusCode).toBe(401);
    expect((await post(body, { "x-topgg-signature": signed(body, { secret: "whs_someone_else_1" }) })).statusCode).toBe(401);
    expect((await post(body, { "x-topgg-signature": signed(body, { at: Math.floor(Date.now() / 1000) - 3600 }) })).statusCode).toBe(401);
    // Signed for another body.
    expect((await post(JSON.stringify(vote({ user: { platform_id: OTHER } })), { "x-topgg-signature": signed(body) })).statusCode).toBe(401);
    expect(votes.get(USER)).toBeNull();
    expect(votes.get(OTHER)).toBeNull();
  });

  it("accepts the dashboard's test event and events it doesn't use", async () => {
    const dashboard = await proDashboard({ config: { topggWebhookSecret: SECRET } });
    app = dashboard.app;
    for (const event of [{ type: "webhook.test", data: {} }, { type: "something.new", data: {} }, vote({ project: { platform_id: "100000000000000009" } })]) {
      const body = JSON.stringify(event);
      expect((await post(body, { "x-topgg-signature": signed(body) })).statusCode).toBe(200);
    }
    expect(new VoteStore(dashboard.db).get(USER)).toBeNull();
  });
});

describe("the badge on a rank card", () => {
  it("draws the voter's badge in its own colours", async () => {
    const rank = { name: "Moe", username: "moe", level: 3, current: 10, needed: 100, place: 1, labels: { level: "Level", rank: "Rank", xp: "XP" }, numbers: String, color: "#7c5cff" };
    const fonts = await loadCardFonts();
    const voter = buildRankCardSvg({ rank: { ...rank, badge: { text: "Voter", english: "Voter", kind: "voter" } }, avatar: null, fonts });
    const supporter = buildRankCardSvg({ rank: { ...rank, badge: { text: "Pro supporter", english: "Pro supporter", kind: "supporter" } }, avatar: null, fonts });
    expect(voter).toContain("VOTER");
    expect(voter).toContain("#5eead4");
    expect(supporter).toContain("#f5b83d");
    expect(supporter).not.toContain("#5eead4");
  });
});

const DBL_SECRET = "dbl_test_secret_0123456789abcdef";
const dblVote = (overrides = {}) => ({ admin: false, avatar: "a1b2c3", username: "moe", id: USER, ...overrides });

describe("discordbotlist.com votes", () => {
  it("reads the voter's ID and nothing else", () => {
    expect(readDblVote(dblVote())).toEqual({ kind: "vote", userId: USER });
    for (const body of [null, {}, [], "x", dblVote({ id: "moe" }), dblVote({ id: null }), dblVote({ id: { $ne: 1 } })]) {
      expect(readDblVote(body)).toBeNull();
    }
  });

  it("counts a repeat within the list's 12 hours once, and the next vote again", () => {
    let now = 1_000_000_000_000;
    const votes = new VoteStore(openDatabase(), { now: () => now });
    const record = () => votes.record({ userId: USER, voteId: DBL_VOTE_ID, sameWithin: DBL_SAME_VOTE_MS });
    expect(record()).toBe(true);
    now += DBL_SAME_VOTE_MS - 1;
    expect(record()).toBe(false);
    expect(votes.get(USER)).toEqual({ votes: 1, lastVoteAt: 1_000_000_000_000 });
    now += 3600_000;
    expect(record()).toBe(true);
    expect(votes.get(USER)).toEqual({ votes: 2, lastVoteAt: now });
    // A vote on another list in between is its own vote.
    expect(votes.record({ userId: USER, voteId: "808499215864008704" })).toBe(true);
  });

  it("the secret is optional and must be hard to guess", () => {
    expect(dblWebhookSecret({})).toBeNull();
    expect(dblWebhookSecret({ DBL_WEBHOOK_SECRET: ` ${DBL_SECRET} ` })).toBe(DBL_SECRET);
    expect(() => dblWebhookSecret({ DBL_WEBHOOK_SECRET: "hunter2" })).toThrow(ConfigError);
    expect(() => dblWebhookSecret({ DBL_WEBHOOK_SECRET: "a secret with spaces in it, long enough" })).toThrow(ConfigError);
    const example = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
    for (const text of ["DBL_WEBHOOK_SECRET=", "DBL_TOKEN=", "DBL_VOTE_URL=", "/hooks/dbl"]) {
      expect(example).toContain(text);
    }
  });

  it("voting pages: the main one first, no doubles, each an https address", () => {
    const top = "https://top.gg/bot/1/vote";
    const dbl = "https://discordbotlist.com/bots/rabble/upvote";
    expect(voteUrls({})).toEqual([]);
    expect(voteUrl({})).toBeNull();
    expect(voteUrls({ VOTE_URL: top, DBL_VOTE_URL: dbl })).toEqual([top, dbl]);
    expect(voteUrl({ VOTE_URL: top, DBL_VOTE_URL: dbl })).toBe(top);
    expect(voteUrl({ DBL_VOTE_URL: dbl })).toBe(dbl);
    expect(voteUrls({ VOTE_URL: dbl, DBL_VOTE_URL: dbl })).toEqual([dbl]);
    expect(() => voteUrls({ DBL_VOTE_URL: "http://discordbotlist.com/bots/rabble" })).toThrow(ConfigError);
  });
});

describe(`POST ${DBL_HOOK_PATH}`, () => {
  let app;
  afterEach(async () => {
    await app?.close();
  });
  const post = (body, headers = {}) => app.inject({ method: "POST", url: DBL_HOOK_PATH, payload: body, headers: { "content-type": "application/json", ...headers } });

  it("is a 404 until a secret is set", async () => {
    ({ app } = await proDashboard());
    expect((await post(JSON.stringify(dblVote()), { authorization: DBL_SECRET })).statusCode).toBe(404);
  });

  it("counts a vote sent with the secret once, with no login and no Origin", async () => {
    const dashboard = await proDashboard({ config: { dblWebhookSecret: DBL_SECRET } });
    app = dashboard.app;
    const votes = new VoteStore(dashboard.db);
    const body = JSON.stringify(dblVote());
    const first = await post(body, { authorization: DBL_SECRET });
    expect(first.statusCode).toBe(200);
    expect(first.headers["cache-control"]).toBe("no-store");
    expect(votes.get(USER).votes).toBe(1);
    expect((await post(body, { authorization: DBL_SECRET })).statusCode).toBe(200);
    expect(votes.get(USER).votes).toBe(1);
    expect(votes.isVoter(USER)).toBe(true);
    expect(votes.get(OTHER)).toBeNull();
  });

  it("refuses a missing or wrong secret before reading the body, and saves nothing", async () => {
    const dashboard = await proDashboard({ config: { dblWebhookSecret: DBL_SECRET, topggWebhookSecret: SECRET } });
    app = dashboard.app;
    const votes = new VoteStore(dashboard.db);
    const body = JSON.stringify(dblVote());
    for (const headers of [{}, { authorization: "" }, { authorization: `${DBL_SECRET}x` }, { authorization: DBL_SECRET.slice(0, -1) }, { authorization: `Bearer ${DBL_SECRET}` }, { authorization: SECRET }]) {
      expect((await post(body, headers)).statusCode).toBe(401);
    }
    expect((await post("{not json", {})).statusCode).toBe(401);
    expect(votes.get(USER)).toBeNull();
  });

  it("accepts a body it can't read without counting anything", async () => {
    const dashboard = await proDashboard({ config: { dblWebhookSecret: DBL_SECRET } });
    app = dashboard.app;
    for (const body of [{}, dblVote({ id: "moe" }), []]) {
      expect((await post(JSON.stringify(body), { authorization: DBL_SECRET })).statusCode).toBe(200);
    }
    expect(new VoteStore(dashboard.db).get(USER)).toBeNull();
  });
});
