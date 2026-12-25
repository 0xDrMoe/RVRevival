import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDashboard } from "../src/dashboard/app.js";
import { appsScript, formHookUrl } from "../src/forms/appsScript.js";
import { FormFeedStore } from "../src/forms/formFeedStore.js";
import { PLAN_LIMITS } from "../src/plans/plans.js";
import { buildFormPost, parseSubmission, RESPONSE_FILE_NAME, sampleSubmission } from "../src/forms/formPost.js";
import { CaseStore } from "../src/moderation/caseStore.js";
import { GuildSettings } from "../src/settings/guildSettings.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";

const URL_ORIGIN = "https://dash.example.com";
const GUILD_ID = "900000000000000001";
const USER_ID = "300000000000000001";
const CHANNEL_ID = "500000000000000001";
const ROLE_ID = "700000000000000011";
const HIGH_ROLE_ID = "700000000000000012";
const MANAGE_GUILD = String(1 << 5);

const config = {
  token: ["a".repeat(24), "b".repeat(6), "c".repeat(27)].join("."),
  clientId: "100000000000000001",
  clientSecret: "client-secret",
  url: URL_ORIGIN,
  port: 3080,
  sessionSecret: "x".repeat(40),
};

function fakeDiscord() {
  return {
    clientId: config.clientId,
    authorizeUrl: (state) => `https://discord.com/oauth2/authorize?state=${state}`,
    exchangeCode: vi.fn(async () => ({ accessToken: "user-access-token", expiresInSeconds: 604800 })),
    revokeToken: vi.fn(async () => {}),
    fetchUser: vi.fn(async () => ({ id: USER_ID, username: "moe", global_name: "Moe", avatar: null })),
    fetchUserGuilds: vi.fn(async () => [{ id: GUILD_ID, name: "Test", icon: null, owner: false, permissions: MANAGE_GUILD }]),
    botGuildIds: vi.fn(async () => new Set([GUILD_ID])),
    botReach: vi.fn(async () => ({ servers: 1, members: 10 })),
    guild: vi.fn(async (id) => ({
      id,
      name: "Test",
      icon: null,
      features: [],
      roles: [
        { id: GUILD_ID, name: "@everyone", color: 0, position: 0, managed: false },
        { id: ROLE_ID, name: "Staff", color: 0, position: 1, managed: false },
        { id: HIGH_ROLE_ID, name: "Admins", color: 0, position: 2, managed: false },
      ],
      emojis: [],
    })),
    channels: vi.fn(async () => [{ id: CHANNEL_ID, name: "applications", type: 0, parent_id: null, position: 0 }]),
    member: vi.fn(async () => null),
    postMessage: vi.fn(async () => ({ id: "800000000000000001" })),
  };
}

const feedLike = (extra = {}) => ({ id: 1, guildId: GUILD_ID, name: "Staff application", roleId: null, color: null, showEmail: false, posts: 0, formTitle: null, ...extra });

describe("form submissions", () => {
  it("tidies a response and drops what it can't trust", () => {
    const { submission } = parseSubmission({
      v: 1,
      form: { title: " Apply ", url: "https://evil.example.com/forms" },
      response: { submittedAt: "2026-12-03T06:00:00.000Z", email: "not an email" },
      answers: [
        { question: "Name", answer: " Sam " },
        { question: "Days", answer: ["Friday", "", "Saturday"] },
        { question: "", answer: "" },
      ],
    });
    expect(submission).toEqual({
      title: "Apply",
      url: null,
      submittedAt: Date.parse("2026-12-03T06:00:00.000Z"),
      email: null,
      answers: [
        { question: "Name", answer: "Sam" },
        { question: "Days", answer: "• Friday\n• Saturday" },
        { question: "Question 3", answer: "" },
      ],
    });
  });

  it("keeps a Google Forms link and a real email", () => {
    const { submission } = parseSubmission({ form: { url: "https://docs.google.com/forms/d/abc_123/edit#responses" }, response: { email: "sam@example.com" }, answers: [] });
    expect(submission.url).toBe("https://docs.google.com/forms/d/abc_123/edit#responses");
    expect(submission.email).toBe("sam@example.com");
  });

  it("refuses responses that aren't the right shape", () => {
    expect(parseSubmission(null).error).toBeTruthy();
    expect(parseSubmission([]).error).toBeTruthy();
    expect(parseSubmission({ answers: "hi" }).error).toBeTruthy();
    expect(parseSubmission({ answers: [{ question: 1, answer: "x" }] }).error).toBeTruthy();
    expect(parseSubmission({ answers: [{ question: "q", answer: { a: 1 } }] }).error).toBeTruthy();
    expect(parseSubmission({ answers: [{ question: "q", answer: "x".repeat(20_001) }] }).error).toBeTruthy();
    expect(parseSubmission({ answers: Array.from({ length: 201 }, () => ({ question: "q", answer: "a" })) }).error).toBeTruthy();
  });
});

describe("form posts", () => {
  const submission = (answers, extra = {}) => ({ title: "Apply", url: null, submittedAt: 1_700_000_000_000, email: "sam@example.com", answers, ...extra });

  it("posts one field per answer, with the number, title and time", () => {
    const { payload, files, allowedRoles } = buildFormPost(feedLike(), submission([{ question: "Name", answer: "Sam" }, { question: "Notes", answer: "" }]), { number: 4 });
    const [embed] = payload.embeds;
    expect(embed).toMatchObject({ title: "Staff application", footer: { text: "Apply" }, timestamp: new Date(1_700_000_000_000).toISOString() });
    expect(embed.description).toContain("#4");
    expect(embed.description).not.toContain("sam@example.com");
    expect(embed.fields).toEqual([
      { name: "Name", value: "Sam" },
      { name: "Notes", value: "*No answer*" },
    ]);
    expect(files).toEqual([]);
    expect(allowedRoles).toEqual([]);
    expect(payload.content).toBeUndefined();
  });

  it("pings the feed's role only, never @everyone", () => {
    expect(buildFormPost(feedLike({ roleId: ROLE_ID }), submission([]), { number: 1 })).toMatchObject({ payload: { content: `<@&${ROLE_ID}>` }, allowedRoles: [ROLE_ID] });
    const everyone = buildFormPost(feedLike({ roleId: GUILD_ID }), submission([]), { number: 1 });
    expect(everyone.payload.content).toBeUndefined();
    expect(everyone.allowedRoles).toEqual([]);
    // Tests ping too, so staff can check the ping works.
    expect(buildFormPost(feedLike({ roleId: ROLE_ID }), submission([]), { number: 1, test: true }).allowedRoles).toEqual([ROLE_ID]);
  });

  it("pings every role in the feed's list, still never @everyone", () => {
    const post = buildFormPost(feedLike({ roleIds: [HIGH_ROLE_ID, GUILD_ID, ROLE_ID] }), submission([]), { number: 1 });
    expect(post).toMatchObject({ payload: { content: `<@&${HIGH_ROLE_ID}> <@&${ROLE_ID}>` }, allowedRoles: [HIGH_ROLE_ID, ROLE_ID] });
  });

  it("shows the email only when the feed allows it", () => {
    const { payload } = buildFormPost(feedLike({ showEmail: true }), submission([]), { number: 1 });
    expect(payload.embeds[0].description).toContain("sam@example.com");
  });

  it("never cuts an answer short: long ones go in response.txt", () => {
    const long = "word ".repeat(400).trim();
    const { payload, files } = buildFormPost(feedLike(), submission([{ question: "Short", answer: "ok" }, { question: "Why?", answer: long }]), { number: 2 });
    const [embed] = payload.embeds;
    expect(embed.fields).toEqual([{ name: "Short", value: "ok" }]);
    expect(embed.description).toContain(RESPONSE_FILE_NAME);
    expect(embed.description).not.toContain("…");
    expect(files).toHaveLength(1);
    const text = files[0].data.toString("utf8");
    expect(text).toContain(long);
    expect(text).toContain("1. Short\nok");
  });

  it("stays inside Discord's limits with many answers", () => {
    const answers = Array.from({ length: 40 }, (_, index) => ({ question: `Question ${index}`, answer: "x".repeat(500) }));
    const { payload, files } = buildFormPost(feedLike(), submission(answers), { number: 1 });
    const [embed] = payload.embeds;
    const size = embed.title.length + embed.description.length + embed.footer.text.length + embed.fields.reduce((sum, field) => sum + field.name.length + field.value.length, 0);
    expect(embed.fields.length).toBeLessThanOrEqual(25);
    expect(size).toBeLessThanOrEqual(6000);
    expect(files).toHaveLength(1);
  });

  it("doesn't let answers dress up links", () => {
    const { payload } = buildFormPost(feedLike(), submission([{ question: "Site", answer: "[google.com](https://evil.example)" }]), { number: 1 });
    expect(payload.embeds[0].fields[0].value).toBe("[google.com]\\(https://evil.example)");
  });

  it("has a test response that builds", () => {
    const { payload } = buildFormPost(feedLike(), sampleSubmission(feedLike()), { number: 1, test: true });
    expect(payload.embeds[0].description).toMatch(/test/i);
  });
});

describe("the form's script", () => {
  it("holds the feed's address and secret as safe strings", () => {
    const script = appsScript({ baseUrl: `${URL_ORIGIN}/`, feed: { id: 7, name: "Apps\n\"quoted\"", secret: 'se"cret' } });
    expect(script).toContain(`const RABBLE_URL = "${URL_ORIGIN}/hooks/forms/7";`);
    expect(script).toContain('const RABBLE_SECRET = "se\\"cret";');
    expect(script).toContain("// Rabble form feed: Apps \"quoted\"");
    expect(script).toContain("function setup()");
    expect(script).toContain("function sendToRabble(event)");
    expect(formHookUrl(URL_ORIGIN, 3)).toBe(`${URL_ORIGIN}/hooks/forms/3`);
  });
});

describe("form feed store", () => {
  it("adds, counts, posts and replaces secrets", () => {
    const store = new FormFeedStore();
    const feed = store.add({ guildId: GUILD_ID, name: "Reports", channelId: CHANNEL_ID, createdBy: USER_ID });
    expect(feed.secret).toMatch(/^[\w-]{32}$/);
    expect(store.count(GUILD_ID)).toBe(1);
    expect(store.posted(feed.id, { at: 5, formTitle: "Report form" })).toBe(1);
    store.failed(feed.id, "nope");
    expect(store.get(feed.id)).toMatchObject({ posts: 1, lastPostAt: 5, formTitle: "Report form", lastError: "nope" });
    const renewed = store.replaceSecret(GUILD_ID, feed.id);
    expect(renewed.secret).not.toBe(feed.secret);
    expect(store.replaceSecret("other", feed.id)).toBeUndefined();
    expect(store.delete(GUILD_ID, feed.id)).toBe(true);
  });
});

describe("dashboard form feeds", () => {
  let db;
  let discord;
  let app;
  let store;

  beforeEach(async () => {
    db = openDatabase();
    discord = fakeDiscord();
    store = new FormFeedStore(db);
    app = await buildDashboard({ config, db, discord, guildSettings: new GuildSettings(db), store: new CaseStore(db), logger: fakeLogger() });
  });

  afterEach(async () => {
    await app.close();
    closeDatabase(db);
  });

  async function login() {
    const begin = await app.inject({ method: "GET", url: "/auth/login" });
    const stateCookie = begin.cookies.find((cookie) => cookie.name === "rabble_oauth_state");
    const state = new URL(begin.headers.location).searchParams.get("state");
    const callback = await app.inject({ method: "GET", url: `/auth/callback?code=abc&state=${state}`, cookies: { rabble_oauth_state: stateCookie.value } });
    return { rabble_session: callback.cookies.find((cookie) => cookie.name === "rabble_session").value };
  }

  const send = (cookies, method, url, payload) => app.inject({ method, url, cookies, payload, headers: { origin: URL_ORIGIN } });
  const base = `/api/guilds/${GUILD_ID}/forms`;
  const hook = (feed, payload, secret = feed.secret) =>
    app.inject({ method: "POST", url: `/hooks/forms/${feed.id}`, payload, headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" } });
  const response = { v: 1, form: { title: "Apply" }, response: { submittedAt: "2026-12-03T06:00:00.000Z" }, answers: [{ question: "Name", answer: "Sam" }] };

  it("needs a login", async () => {
    expect((await app.inject({ method: "GET", url: base })).statusCode).toBe(401);
  });

  it("adds, lists, edits and removes a form feed", async () => {
    const cookies = await login();
    // Form feeds come with Pro: a free server that doesn't keep them from before can't add one.
    const refused = await send(cookies, "POST", base, { name: "Staff application", channelId: CHANNEL_ID });
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ error: "pro-feature", key: "api_proFeature" });
    db.prepare("INSERT INTO kept_features (guild_id, feature, at) VALUES (?, 'formFeeds', 1)").run(GUILD_ID);
    const added = await send(cookies, "POST", base, { name: " Staff   application ", channelId: CHANNEL_ID, roleId: ROLE_ID, color: 0x22aa88, showEmail: true });
    expect(added.statusCode).toBe(200);
    const { form } = added.json();
    expect(form).toMatchObject({ name: "Staff application", channelId: CHANNEL_ID, roleId: ROLE_ID, color: 0x22aa88, showEmail: true, url: `${URL_ORIGIN}/hooks/forms/${form.id}` });
    expect(form.script).toContain(form.secret);

    expect((await send(cookies, "GET", base)).json()).toMatchObject({ max: PLAN_LIMITS.formFeeds.free, forms: [{ id: form.id }] });

    const edited = await send(cookies, "PATCH", `${base}/${form.id}`, { name: "Apps", roleId: null });
    expect(edited.json().form).toMatchObject({ name: "Apps", roleId: null, roleIds: [], color: 0x22aa88, showEmail: true });

    // Several roles, saved in the server's order (highest first).
    const several = await send(cookies, "PATCH", `${base}/${form.id}`, { roleIds: [ROLE_ID, HIGH_ROLE_ID] });
    expect(several.json().form).toMatchObject({ roleIds: [HIGH_ROLE_ID, ROLE_ID], roleId: HIGH_ROLE_ID });
    // Leaving the roles out keeps them.
    expect((await send(cookies, "PATCH", `${base}/${form.id}`, { name: "Apps 2" })).json().form.roleIds).toEqual([HIGH_ROLE_ID, ROLE_ID]);

    const renewed = await send(cookies, "POST", `${base}/${form.id}/secret`);
    expect(renewed.json().form.secret).not.toBe(form.secret);

    expect((await send(cookies, "DELETE", `${base}/${form.id}`)).statusCode).toBe(200);
    expect(store.list(GUILD_ID)).toEqual([]);
  });

  it("refuses bad settings, @everyone and more than the limit", async () => {
    const cookies = await login();
    db.prepare("INSERT INTO kept_features (guild_id, feature, at) VALUES (?, 'formFeeds', 1)").run(GUILD_ID);
    expect((await send(cookies, "POST", base, { name: "", channelId: CHANNEL_ID })).statusCode).toBe(400);
    expect((await send(cookies, "POST", base, { name: "A", channelId: "1" })).statusCode).toBe(400);
    expect((await send(cookies, "POST", base, { name: "A", channelId: CHANNEL_ID, roleId: GUILD_ID })).statusCode).toBe(400);
    expect((await send(cookies, "POST", base, { name: "A", channelId: CHANNEL_ID, roleIds: [ROLE_ID, GUILD_ID] })).statusCode).toBe(400);
    expect((await send(cookies, "POST", base, { name: "A", channelId: CHANNEL_ID, roleIds: ["700000000000000099"] })).statusCode).toBe(400);
    expect((await send(cookies, "POST", base, { name: "A", channelId: CHANNEL_ID, roleIds: ROLE_ID })).statusCode).toBe(400);
    expect((await send(cookies, "POST", base, { name: "A", channelId: CHANNEL_ID, color: -1 })).statusCode).toBe(400);
    for (let index = 0; index < PLAN_LIMITS.formFeeds.free; index += 1) {
      store.add({ guildId: GUILD_ID, name: `F${index}`, channelId: CHANNEL_ID, createdBy: USER_ID });
    }
    expect((await send(cookies, "POST", base, { name: "One more", channelId: CHANNEL_ID })).statusCode).toBe(409);
  });

  it("posts a test response that pings the feed's role", async () => {
    const cookies = await login();
    const feed = store.add({ guildId: GUILD_ID, name: "Reports", channelId: CHANNEL_ID, roleId: ROLE_ID, createdBy: USER_ID });
    expect((await send(cookies, "POST", `${base}/${feed.id}/test`)).statusCode).toBe(200);
    const [channelId, payload, files, options] = discord.postMessage.mock.calls[0];
    expect(channelId).toBe(CHANNEL_ID);
    expect(payload.embeds[0].description).toMatch(/test/i);
    expect(files).toEqual([]);
    expect(options).toEqual({ pingRoles: [ROLE_ID] });
    expect(payload.content).toBe(`<@&${ROLE_ID}>`);
    expect(store.get(feed.id).posts).toBe(0);
  });

  it("posts a response from the form's script, with no Origin and the role allowed to ping", async () => {
    const feed = store.add({ guildId: GUILD_ID, name: "Reports", channelId: CHANNEL_ID, roleId: ROLE_ID, createdBy: USER_ID });
    const result = await hook(feed, response);
    expect(result.statusCode).toBe(200);
    expect(result.json()).toEqual({ ok: true, number: 1 });
    const [channelId, payload, , options] = discord.postMessage.mock.calls[0];
    expect(channelId).toBe(CHANNEL_ID);
    expect(payload.content).toBe(`<@&${ROLE_ID}>`);
    expect(payload.embeds[0].fields).toEqual([{ name: "Name", value: "Sam" }]);
    expect(options).toEqual({ pingRoles: [ROLE_ID] });
    expect(store.get(feed.id)).toMatchObject({ posts: 1, formTitle: "Apply" });
    expect(result.headers["cache-control"]).toBe("no-store");
  });

  it("answers 404 alike for a wrong secret or an unknown feed", async () => {
    const feed = store.add({ guildId: GUILD_ID, name: "Reports", channelId: CHANNEL_ID, createdBy: USER_ID });
    expect((await hook(feed, response, "wrong")).statusCode).toBe(404);
    expect((await hook({ id: feed.id + 1, secret: feed.secret }, response)).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: `/hooks/forms/${feed.id}`, payload: response })).statusCode).toBe(404);
    expect((await hook({ id: `0${feed.id}`, secret: feed.secret }, response)).statusCode).toBe(404);
    expect(discord.postMessage).not.toHaveBeenCalled();
  });

  it("refuses a malformed response", async () => {
    const feed = store.add({ guildId: GUILD_ID, name: "Reports", channelId: CHANNEL_ID, createdBy: USER_ID });
    const result = await hook(feed, { answers: "nope" });
    expect(result.statusCode).toBe(400);
    expect(result.json().error).toBe("bad-response");
  });

  it("says why a response couldn't be posted, and shows it on the page", async () => {
    const feed = store.add({ guildId: GUILD_ID, name: "Reports", channelId: CHANNEL_ID, createdBy: USER_ID });
    discord.postMessage.mockRejectedValueOnce(Object.assign(new Error("Missing Access"), { status: 403 }));
    const result = await hook(feed, response);
    expect(result.statusCode).toBe(502);
    expect(result.json().message).toMatch(/can't post/);
    expect(store.get(feed.id)).toMatchObject({ posts: 0, lastError: expect.stringMatching(/can't post/) });
    expect((await hook(feed, response)).statusCode).toBe(200);
    expect(store.get(feed.id).lastError).toBeNull();
  });

  it("limits how many responses a feed posts a minute", async () => {
    const feed = store.add({ guildId: GUILD_ID, name: "Reports", channelId: CHANNEL_ID, createdBy: USER_ID });
    const codes = [];
    for (let index = 0; index < 21; index += 1) {
      codes.push((await hook(feed, response)).statusCode);
    }
    expect(codes.slice(0, 20).every((code) => code === 200)).toBe(true);
    expect(codes[20]).toBe(429);
  });
});
