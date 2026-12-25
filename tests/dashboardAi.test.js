import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDashboard } from "../src/dashboard/app.js";
import { CaseStore } from "../src/moderation/caseStore.js";
import { KnowledgeStore, MAX_ARTICLES } from "../src/ai/knowledgeStore.js";
import { AiUsageStore } from "../src/ai/usageStore.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";

const URL_ORIGIN = "https://dash.example.com";
const GUILD_ID = "900000000000000001";
const USER_ID = "300000000000000001";
const BOT_ROLE = "700000000000000009";
const RED = "700000000000000011";
const MANAGE_GUILD = String(1 << 5);

const config = {
  token: ["a".repeat(24), "b".repeat(6), "c".repeat(27)].join("."),
  clientId: "100000000000000001",
  clientSecret: "client-secret",
  url: URL_ORIGIN,
  port: 3080,
  sessionSecret: "x".repeat(40),
};

// A fake Discord whose roles really change, so the routes' role moves can be checked.
function fakeDiscord({ features = [] } = {}) {
  let next = 50;
  const roles = [
    { id: GUILD_ID, name: "@everyone", color: 0, position: 0, managed: false },
    { id: BOT_ROLE, name: "Rabble", color: 0, position: 5, managed: true },
  ];
  return {
    roles,
    clientId: config.clientId,
    authorizeUrl: (state) => `https://discord.com/oauth2/authorize?state=${state}`,
    exchangeCode: vi.fn(async () => ({ accessToken: "user-access-token", expiresInSeconds: 604800 })),
    revokeToken: vi.fn(async () => {}),
    fetchUser: vi.fn(async () => ({ id: USER_ID, username: "moe", global_name: "Moe", avatar: null })),
    fetchUserGuilds: vi.fn(async () => [{ id: GUILD_ID, name: "Test", icon: null, owner: false, permissions: MANAGE_GUILD }]),
    botGuildIds: vi.fn(async () => new Set([GUILD_ID])),
    botReach: vi.fn(async () => ({ servers: 1, members: 10 })),
    guild: vi.fn(async (id) => ({ id, name: "Test", icon: null, features, roles: roles.map((role) => ({ ...role })), emojis: [] })),
    channels: vi.fn(async () => []),
    member: vi.fn(async () => null),
    botMember: vi.fn(async () => ({ nick: null, avatar: null, banner: null, roles: [BOT_ROLE] })),
    postMessage: vi.fn(async () => ({})),
    createRole: vi.fn(async (guildId, body) => {
      const role = { id: `7000000000000001${next++}`, name: body.name, color: body.colors.primary_color, position: 1, managed: false };
      roles.forEach((entry) => {
        if (entry.position >= 1 && entry.id !== GUILD_ID) {
          entry.position += 1;
        }
      });
      roles.push(role);
      return role;
    }),
    editRole: vi.fn(async (guildId, roleId, body) => ({ id: roleId, ...body })),
    deleteRole: vi.fn(async (guildId, roleId) => {
      roles.splice(roles.findIndex((role) => role.id === roleId), 1);
    }),
    setRolePositions: vi.fn(async () => {}),
  };
}

describe("dashboard AI assistant", () => {
  let db;
  let guildSettings;
  let app;

  async function build(ai, aiClient, extra = {}) {
    db = openDatabase();
    guildSettings = new GuildSettings(db);
    app = await buildDashboard({ config: { ...config, ai, ...extra }, db, discord: fakeDiscord(), guildSettings, store: new CaseStore(db), logger: fakeLogger(), aiClient });
  }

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
  const base = `/api/guilds/${GUILD_ID}/ai`;

  it("needs a login", async () => {
    await build(undefined);
    expect((await app.inject({ method: "GET", url: base })).statusCode).toBe(401);
  });

  it("says whether this bot has an AI key, and this month's use", async () => {
    await build(undefined);
    const cookies = await login();
    expect((await send(cookies, "GET", base)).json()).toMatchObject({ available: false, articles: [], limit: 20000, botLimit: 20000, credits: { free: 25, topup: 0, monthly: 0, left: 25, out: false } });
    await app.close();
    closeDatabase(db);

    await build({ apiKey: "sk-test", model: "claude-haiku-5-5", monthlyLimit: 100 });
    new AiUsageStore(db).record(GUILD_ID, { inputTokens: 10, outputTokens: 5 });
    const info = (await send(await login(), "GET", base)).json();
    expect(info).toMatchObject({ available: true, model: "claude-haiku-5-5", limit: 100, botLimit: 100, usage: { requests: 1, inputTokens: 10, outputTokens: 5 } });
    expect(JSON.stringify(info)).not.toContain("sk-test");
  });

  it("shows the server's AI credits, opens Checkout for them and moves a plan", async () => {
    const opened = [];
    const stripe = {
      sellsAi: (kind, id) => (kind === "tier" && id === "starter") || (kind === "topup" && id === "small"),
      aiCheckout: vi.fn(async (values) => {
        opened.push(values);
        return "https://checkout.stripe.test/c/ai";
      }),
    };
    await build(undefined, undefined, { stripe: { secretKey: "sk_test_1", webhookSecret: "whsec_test", priceId: "price_1" } });
    await app.close();
    app = await buildDashboard({ config: { ...config, stripe: { secretKey: "sk_test_1", webhookSecret: "whsec_test", priceId: "price_1" } }, db, discord: fakeDiscord(), guildSettings, store: new CaseStore(db), logger: fakeLogger(), stripe });
    const cookies = await login();
    expect((await app.inject({ method: "GET", url: `${base}/credits` })).statusCode).toBe(401);
    const wallet = (await send(cookies, "GET", `${base}/credits`)).json();
    expect(wallet).toMatchObject({ free: 25, left: 25, monthly: 0, plans: [], elsewhere: [], billing: false, shop: { free: 25, pro: 100 } });
    expect(wallet.shop.tiers.map((tier) => [tier.id, tier.credits, tier.price, tier.sold])).toEqual([
      ["starter", 1000, 299, true],
      ["plus", 1800, 499, false],
      ["max", 4000, 999, false],
      ["ultra", 8500, 1999, false],
    ]);
    expect(wallet.shop.topups.filter((pack) => pack.sold).map((pack) => pack.id)).toEqual(["small"]);

    expect((await send(cookies, "POST", `${base}/checkout`, { kind: "tier", id: "nope" })).statusCode).toBe(400);
    expect((await send(cookies, "POST", `${base}/checkout`, { kind: "tier", id: "plus" })).statusCode).toBe(404);
    const checkout = await send(cookies, "POST", `${base}/checkout`, { kind: "topup", id: "small" });
    expect(checkout.json()).toEqual({ url: "https://checkout.stripe.test/c/ai" });
    expect(opened[0]).toMatchObject({ guildId: GUILD_ID, kind: "topup", id: "small", successUrl: expect.stringContaining(`/g/${GUILD_ID}/ai?credits=1`) });

    // A plan of the reader's on another server shows as movable, and moves here.
    const { AiCreditStore } = await import("../src/ai/credits.js");
    const credits = new AiCreditStore(db);
    credits.saveAddon({ externalId: "sub_ai", userId: opened[0].userId, guildId: "300000000000000077", tier: "starter", status: "active", periodStart: 1 });
    credits.saveAddon({ externalId: "sub_other", userId: "200000000000000099", guildId: "300000000000000077", tier: "starter", status: "active", periodStart: 1 });
    expect((await send(cookies, "GET", `${base}/credits`)).json().elsewhere).toEqual([{ externalId: "sub_ai", tier: "starter", guildId: "300000000000000077", credits: 1000, used: 0 }]);
    expect((await send(cookies, "POST", `${base}/plans/sub_other/move`, {})).statusCode).toBe(404);
    expect((await send(cookies, "POST", `${base}/plans/sub_ai/move`, {})).json()).toEqual({ moved: true });
    const after = (await send(cookies, "GET", `${base}/credits`)).json();
    expect(after).toMatchObject({ monthly: 1000, left: 1025, elsewhere: [] });
    expect(after.plans).toMatchObject([{ tier: "starter", credits: 1000, used: 0, mine: true }]);
    expect(JSON.stringify(after)).not.toContain(opened[0].userId);
  });

  it("adds, changes, searches and deletes knowledge base articles", async () => {
    await build(undefined);
    const cookies = await login();
    expect((await send(cookies, "POST", `${base}/articles`, { title: "", body: "x" })).statusCode).toBe(400);
    const added = (await send(cookies, "POST", `${base}/articles`, { title: " Refunds ", body: "Refunds take 5 days.\r\nAsk in #billing." })).json().article;
    expect(added).toMatchObject({ title: "Refunds", body: "Refunds take 5 days.\nAsk in #billing.", updatedBy: USER_ID });
    await send(cookies, "POST", `${base}/articles`, { title: "Reset password", body: "Use the Forgot password link on the login page." });
    await guildSettings.set(GUILD_ID, Setting.TAGS, [{ name: "password", content: "Passwords are reset from the website." }]);

    const changed = await send(cookies, "PUT", `${base}/articles/${added.id}`, { title: "Refunds", body: "Refunds take 7 days." });
    expect(changed.json().article.body).toBe("Refunds take 7 days.");
    expect((await send(cookies, "PUT", `${base}/articles/999`, { title: "a", body: "b" })).statusCode).toBe(404);

    const found = (await send(cookies, "POST", `${base}/search`, { text: "I forgot my password" })).json().matches;
    expect(found.map((match) => match.title)).toEqual(expect.arrayContaining(["Reset password", "/tag password"]));
    expect(found.find((match) => match.title === "/tag password").kind).toBe("tag");
    await send(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { [Setting.TICKET_AI]: { enabled: true, useTags: false } });
    expect((await send(cookies, "POST", `${base}/search`, { text: "I forgot my password" })).json().matches.map((match) => match.kind)).toEqual(["article"]);

    expect((await send(cookies, "DELETE", `${base}/articles/${added.id}`)).json()).toEqual({ deleted: added.id });
    expect((await send(cookies, "DELETE", `${base}/articles/${added.id}`)).statusCode).toBe(404);
    expect((await send(cookies, "GET", base)).json().articles.map((article) => article.title)).toEqual(["Reset password"]);
  });

  it("stops at the article limit", async () => {
    await build(undefined);
    const cookies = await login();
    const knowledge = new KnowledgeStore(db);
    for (let index = 0; index < MAX_ARTICLES; index += 1) {
      knowledge.add(GUILD_ID, { title: `Article ${index}`, body: "text" }, { by: USER_ID });
    }
    expect((await send(cookies, "POST", `${base}/articles`, { title: "One more", body: "text" })).statusCode).toBe(409);
  });

  it("saves the assistant's settings and refuses bad ones", async () => {
    await build(undefined);
    const cookies = await login();
    const settings = `/api/guilds/${GUILD_ID}/settings`;
    const saved = await send(cookies, "PUT", settings, { [Setting.TICKET_AI]: { enabled: true, closeSummary: false, monthlyLimit: 50, panelIds: ["main"] } });
    expect(saved.statusCode).toBe(200);
    expect(guildSettings.get(GUILD_ID, Setting.TICKET_AI)).toMatchObject({ enabled: true, closeSummary: false, monthlyLimit: 50, panelIds: ["main"] });
    expect(saved.json().settings[Setting.TICKET_AI]).toMatchObject({ enabled: true, triage: true });
    expect((await send(cookies, "PUT", settings, { [Setting.TICKET_AI]: { monthlyLimit: 0 } })).statusCode).toBe(400);
    expect((await send(cookies, "PUT", settings, { [Setting.TICKET_AI]: { model: "gpt" } })).statusCode).toBe(400);
    expect((await send(cookies, "PUT", settings, { [Setting.TICKET_AI]: { enabled: false } })).statusCode).toBe(200);
    expect(guildSettings.get(GUILD_ID, Setting.TICKET_AI)).toBeUndefined();
  });

  it("saves every customization and refuses ones that would break the rules", async () => {
    await build(undefined);
    const cookies = await login();
    const settings = `/api/guilds/${GUILD_ID}/settings`;
    const full = {
      enabled: true,
      persona: { name: "Pip", tone: "playful", toneNotes: "Call members adventurers.", emoji: "few" },
      replies: { length: "long", language: "member", greeting: "Hi {member}!", signOff: "{staff}", format: "plain", knowledge: "general", placeholders: false, disclosure: "assisted" },
      triageRules: { priorities: { urgent: "Payments", low: "", normal: "", high: "" }, urgentWords: ["Hacked", "hacked"], highWords: [], suggestCategory: false, maxArticles: 0, summaryLanguage: "server" },
      summaries: { style: "paragraph", maxPoints: 3, closeDetail: "detailed", closeLanguage: "server" },
      instructions: "Refunds within 14 days.",
      avoidTopics: ["Ban appeals"],
      privacy: { redactEmails: false, redactPhones: true, redactIps: true, fileNames: false },
      access: { roleIds: [BOT_ROLE], cooldownSeconds: 20, messageLimit: 50 },
      panels: { main: { tone: "formal", triage: false, instructions: "Main panel only." } },
    };
    expect((await send(cookies, "PUT", settings, { [Setting.TICKET_AI]: full })).statusCode).toBe(200);
    expect(guildSettings.get(GUILD_ID, Setting.TICKET_AI)).toMatchObject({
      persona: full.persona,
      replies: full.replies,
      triageRules: { urgentWords: ["hacked"], maxArticles: 0 },
      avoidTopics: ["ban appeals"],
      access: { roleIds: [BOT_ROLE], cooldownSeconds: 20 },
      panels: { main: { tone: "formal", triage: false, instructions: "Main panel only." } },
    });
    const refused = async (value) => (await send(cookies, "PUT", settings, { [Setting.TICKET_AI]: value })).json().message;
    expect(await refused({ persona: { name: "Discord Support" } })).toMatch(/pass it off/);
    expect(await refused({ persona: { name: "Head Moderator" } })).toMatch(/pass it off/);
    expect(await refused({ replies: { greeting: "Hi {password}" } })).toMatch(/\{member\}/);
    expect(await refused({ replies: { signOff: "ping @everyone" } })).toMatch(/can't mention/);
    expect(await refused({ replies: { disclosure: "none" } })).toMatch(/AI label/);
    expect(await refused({ instructions: "x".repeat(2001) })).toMatch(/2000/);
    expect(await refused({ access: { roleIds: ["700000000000000999"] } })).toMatch(/roles from this server/);
    expect(await refused({ access: { cooldownSeconds: 1 } })).toMatch(/cooldown/);
    expect(await refused({ panels: { main: { apiKey: "x" } } })).toMatch(/Unknown panel option/);
  });

  it("shows what the AI is told, with unsaved settings, without asking the AI", async () => {
    const ask = vi.fn();
    await build({ apiKey: "sk-test", monthlyLimit: 100 }, { available: true, model: "m", ask });
    const cookies = await login();
    await send(cookies, "POST", `${base}/articles`, { title: "Refunds", body: "Refunds take 5 days." });
    const shown = (await send(cookies, "POST", `${base}/preview`, { settings: { persona: { name: "Pip" }, instructions: "Be <b>brief</b>.", avoidTopics: ["ban appeals"] }, text: "I want a refund" })).json();
    expect(shown.name).toBe("Pip");
    expect(shown.system).toContain("Rules you always follow");
    expect(shown.system).toContain("Your name is Pip.");
    // The admins' words come after the rules, escaped, and marked as theirs.
    expect(shown.system.indexOf("<admin_guidance>")).toBeGreaterThan(shown.system.indexOf("Rules you always follow"));
    expect(shown.system).toContain("Be &lt;b&gt;brief&lt;/b&gt;.");
    expect(shown.suggestReply).toContain("Refunds take 5 days.");
    expect(shown.suggestReply).toContain("<avoid>\nban appeals\n</avoid>");
    expect(shown.triage).toContain("Triage this new ticket");
    expect(ask).not.toHaveBeenCalled();
    expect((await send(cookies, "POST", `${base}/preview`, { settings: { persona: { name: "Anthropic" } } })).statusCode).toBe(400);
  });

  it("tries the assistant on a sample ticket with unsaved settings, counting it", async () => {
    const ask = vi.fn(async ({ schema }) =>
      schema
        ? { text: "{}", json: { priority: "normal", summary: "Wants a refund.", categoryId: "", articleIds: [], needsStaff: true }, usage: { inputTokens: 5, outputTokens: 5 } }
        : { text: "Refunds take 5 days.", usage: { inputTokens: 5, outputTokens: 5 } },
    );
    await build({ apiKey: "sk-test", monthlyLimit: 100 }, { available: true, model: "m", ask });
    const cookies = await login();
    // Works while the assistant is still off, so admins can try before turning it on.
    const reply = (await send(cookies, "POST", `${base}/try`, { kind: "reply", text: "refund please", settings: { replies: { greeting: "Hey {member},", signOff: "" } } })).json();
    expect(reply.text).toBe("Hey Member,\n\nRefunds take 5 days.");
    expect(reply.status.requests).toBe(1);
    const triage = (await send(cookies, "POST", `${base}/try`, { kind: "triage", text: "my account was hacked", settings: { triageRules: { urgentWords: ["hacked"] } } })).json();
    expect(triage.triage).toMatchObject({ priority: "urgent", raisedBy: "hacked" });
    expect((await send(cookies, "POST", `${base}/try`, { kind: "nope", text: "x" })).statusCode).toBe(400);
    expect((await send(cookies, "POST", `${base}/try`, { kind: "reply", text: "  " })).statusCode).toBe(400);
    expect(new AiUsageStore(db).get(GUILD_ID).requests).toBe(2);
  });

  it("tries an answer to a member, which stays quiet when no article matches", async () => {
    const ask = vi.fn(async () => ({ text: "{}", json: { reply: "Refunds take 5 days.", handoff: true, urgent: false }, usage: { inputTokens: 5, outputTokens: 5 } }));
    await build({ apiKey: "sk-test", monthlyLimit: 100 }, { available: true, model: "m", ask });
    const cookies = await login();
    const quiet = (await send(cookies, "POST", `${base}/try`, { kind: "member", text: "refund please" })).json();
    expect(quiet.member).toBeNull();
    expect(ask).not.toHaveBeenCalled();
    const answered = (await send(cookies, "POST", `${base}/try`, { kind: "member", text: "refund please", settings: { memberReplies: { onlyWhenKnown: false } } })).json();
    expect(answered.member).toMatchObject({ text: "Refunds take 5 days.", handoff: true, urgent: false });
    expect(ask.mock.calls[0][0].system).toContain("You are answering the member yourself");
  });

  it("is Coming soon, with every AI route refused, until the bot's AI_ASSISTANT is on", async () => {
    const ask = vi.fn();
    await build(undefined, { available: true, model: "m", ask }, { aiReady: false });
    const cookies = await login();
    expect((await send(cookies, "GET", "/api/me")).json().aiReady).toBe(false);
    expect((await send(cookies, "GET", `/api/guilds/${GUILD_ID}`)).json().aiReady).toBe(false);
    for (const [method, url, payload] of [
      ["GET", base],
      ["POST", `${base}/articles`, { title: "Refunds", body: "Five days." }],
      ["POST", `${base}/search`, { text: "refund" }],
      ["POST", `${base}/preview`, {}],
      ["POST", `${base}/try`, { kind: "reply", text: "refund" }],
    ]) {
      const response = await send(cookies, method, url, payload);
      expect(response.statusCode, url).toBe(404);
      expect(response.json().error).toBe("coming-soon");
    }
    expect(ask).not.toHaveBeenCalled();
  });

  it("says when Try it can't run", async () => {
    await build(undefined);
    const cookies = await login();
    const response = await send(cookies, "POST", `${base}/try`, { kind: "reply", text: "hello" });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: "ai-failed", code: "off" });
  });
});
