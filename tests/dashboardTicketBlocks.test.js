// The Tickets page's block list: the same list as /tickets block, unblock and
// blocked, read by anyone who can see the tickets and changed by managers.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDashboard } from "../src/dashboard/app.js";
import { CaseStore } from "../src/moderation/caseStore.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { MAX_BLOCK_REASON_LENGTH, MAX_TICKET_BLOCKS, TicketStore } from "../src/tickets/ticketStore.js";
import { fakeLogger } from "./helpers/fakes.js";

const URL_ORIGIN = "https://dash.example.com";
const GUILD_ID = "900000000000000001";
const VIEW_GUILD_ID = "900000000000000002";
const USER_ID = "300000000000000001";
const MEMBER_ID = "300000000000000002";
const LEFT_ID = "300000000000000003";
const BOT_ID = "300000000000000004";
const GHOST_ID = "300000000000000005";
const ROLE_ID = "700000000000000001";
const LOGS_ID = "800000000000000002";
const MANAGE_GUILD = String(1 << 5);

const config = {
  token: ["a".repeat(24), "b".repeat(6), "c".repeat(27)].join("."),
  clientId: "100000000000000001",
  clientSecret: "client-secret",
  url: URL_ORIGIN,
  port: 3080,
  sessionSecret: "x".repeat(40),
};

const USERS = {
  [MEMBER_ID]: { id: MEMBER_ID, username: "rowdy", global_name: "Rowdy" },
  [LEFT_ID]: { id: LEFT_ID, username: "gone", global_name: null },
  [BOT_ID]: { id: BOT_ID, username: "helper", global_name: null, bot: true },
};

function fakeDiscord() {
  return {
    clientId: config.clientId,
    authorizeUrl: (state) => `https://discord.com/oauth2/authorize?state=${state}`,
    exchangeCode: vi.fn(async () => ({ accessToken: "user-access-token", expiresInSeconds: 604800 })),
    revokeToken: vi.fn(async () => {}),
    fetchUser: vi.fn(async () => ({ id: USER_ID, username: "moe", global_name: "Moe", avatar: null })),
    fetchUserGuilds: vi.fn(async () => [
      { id: GUILD_ID, name: "Test", icon: null, owner: false, permissions: MANAGE_GUILD },
      { id: VIEW_GUILD_ID, name: "Viewer", icon: null, owner: false, permissions: "0" },
    ]),
    botGuildIds: vi.fn(async () => new Set([GUILD_ID, VIEW_GUILD_ID])),
    botReach: vi.fn(async () => ({ servers: 2, members: 10 })),
    guild: vi.fn(async (id) => ({ id, name: "Test", icon: null, roles: [{ id, name: "@everyone", color: 0, position: 0, managed: false }], emojis: [] })),
    channels: vi.fn(async () => []),
    // Only MEMBER_ID is in the server; the rest are known to Discord or not at all.
    member: vi.fn(async (guildId, userId) => (userId === MEMBER_ID ? { nick: "Rowdy Nick", user: USERS[MEMBER_ID], roles: [] } : null)),
    user: vi.fn(async (userId) => USERS[userId] ?? null),
    botMember: vi.fn(async () => ({ nick: null, avatar: null, banner: null, roles: [] })),
    postMessage: vi.fn(async () => ({})),
  };
}

describe("dashboard ticket block list", () => {
  let db;
  let discord;
  let guildSettings;
  let tickets;
  let app;

  beforeEach(async () => {
    db = openDatabase();
    discord = fakeDiscord();
    guildSettings = new GuildSettings(db);
    tickets = new TicketStore(db);
    app = await buildDashboard({ config, db, discord, guildSettings, store: new CaseStore(db), logger: fakeLogger() });
  });

  afterEach(async () => {
    await app.close();
    closeDatabase(db);
  });

  async function login() {
    const start = await app.inject({ method: "GET", url: "/auth/login" });
    const stateCookie = start.cookies.find((cookie) => cookie.name === "rabble_oauth_state");
    const state = new URL(start.headers.location).searchParams.get("state");
    const callback = await app.inject({ method: "GET", url: `/auth/callback?code=abc&state=${state}`, cookies: { rabble_oauth_state: stateCookie.value } });
    return { rabble_session: callback.cookies.find((cookie) => cookie.name === "rabble_session").value };
  }

  const blocksUrl = (guildId = GUILD_ID) => `/api/guilds/${guildId}/tickets/blocks`;
  const write = (cookies, method, url, payload) => app.inject({ method, url, cookies, payload, headers: { origin: URL_ORIGIN } });

  it("needs a login", async () => {
    expect((await app.inject({ method: "GET", url: blocksUrl() })).statusCode).toBe(401);
    expect((await write({}, "POST", blocksUrl(), { userId: MEMBER_ID })).statusCode).toBe(401);
  });

  it("lists who is blocked, newest first, with who blocked them and why", async () => {
    tickets.block(GUILD_ID, LEFT_ID, { moderatorId: USER_ID, reason: null, createdAt: 1_000 });
    tickets.block(GUILD_ID, MEMBER_ID, { moderatorId: USER_ID, reason: "Spam tickets", createdAt: 2_000 });
    tickets.block(VIEW_GUILD_ID, GHOST_ID, { moderatorId: USER_ID, createdAt: 3_000 });
    const cookies = await login();
    const body = (await app.inject({ method: "GET", url: blocksUrl(), cookies })).json();
    expect(body).toMatchObject({ total: 2, max: MAX_TICKET_BLOCKS });
    expect(body.blocks.map((block) => block.userId)).toEqual([MEMBER_ID, LEFT_ID]);
    expect(body.blocks[0]).toEqual({ userId: MEMBER_ID, userName: null, moderatorId: USER_ID, moderatorName: null, reason: "Spam tickets", createdAt: 2_000 });
    // The list never waits for Discord: the page asks for the names afterwards.
    expect([...body.unnamed].sort()).toEqual([USER_ID, MEMBER_ID, LEFT_ID].sort());
    expect(discord.member).not.toHaveBeenCalledWith(GUILD_ID, MEMBER_ID);
    const { names } = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/people?ids=${MEMBER_ID},${LEFT_ID}`, cookies })).json();
    expect(names).toEqual({ [MEMBER_ID]: "Rowdy Nick", [LEFT_ID]: "gone" });
  });

  it("blocks a member, with a tidied reason, and notes it in the activity log", async () => {
    await guildSettings.set(GUILD_ID, Setting.LOGS_CHANNEL, LOGS_ID);
    const cookies = await login();
    const response = await write(cookies, "POST", blocksUrl(), { userId: MEMBER_ID, reason: "  Opens   joke tickets \n" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      block: { userId: MEMBER_ID, userName: "Rowdy Nick", moderatorId: USER_ID, reason: "Opens joke tickets" },
      total: 1,
      max: MAX_TICKET_BLOCKS,
    });
    expect(tickets.blockOf(GUILD_ID, MEMBER_ID)).toMatchObject({ moderatorId: USER_ID, reason: "Opens joke tickets" });
    expect(discord.postMessage).toHaveBeenCalledTimes(1);
    expect(discord.postMessage.mock.calls[0][0]).toBe(LOGS_ID);
    expect(discord.postMessage.mock.calls[0][1].embeds[0]).toMatchObject({ title: "Blocked from tickets", description: `<@${MEMBER_ID}>\nReason: Opens joke tickets` });
  });

  it("blocks someone who left the server by their user ID", async () => {
    const cookies = await login();
    const response = await write(cookies, "POST", blocksUrl(), { userId: LEFT_ID });
    expect(response.statusCode).toBe(200);
    expect(response.json().block).toMatchObject({ userId: LEFT_ID, userName: "gone", reason: null });
  });

  it("refuses the same things /tickets block refuses", async () => {
    const cookies = await login();
    const refused = async (payload, status, error) => {
      const response = await write(cookies, "POST", blocksUrl(), payload);
      expect(response.statusCode, error).toBe(status);
      expect(response.json().error).toBe(error);
    };
    await refused({}, 400, "bad-user");
    await refused({ userId: "nope" }, 400, "bad-user");
    await refused({ userId: MEMBER_ID, reason: 5 }, 400, "bad-reason");
    await refused({ userId: MEMBER_ID, reason: "x".repeat(MAX_BLOCK_REASON_LENGTH + 1) }, 400, "bad-reason");
    await refused({ userId: USER_ID }, 400, "block-self");
    await refused({ userId: BOT_ID }, 400, "block-bot");
    await refused({ userId: GHOST_ID }, 404, "unknown-user");
    expect(tickets.countBlocks(GUILD_ID)).toBe(0);

    tickets.block(GUILD_ID, MEMBER_ID, { moderatorId: USER_ID, reason: "First", createdAt: 1 });
    await refused({ userId: MEMBER_ID, reason: "Second" }, 409, "blocked-already");
    // The first block, with its reason, stands.
    expect(tickets.blockOf(GUILD_ID, MEMBER_ID).reason).toBe("First");
  });

  it("stops at the most members a server can keep blocked", async () => {
    for (let index = 0; index < MAX_TICKET_BLOCKS; index += 1) {
      tickets.block(GUILD_ID, String(400000000000000000n + BigInt(index)), { moderatorId: USER_ID, createdAt: index });
    }
    const cookies = await login();
    const response = await write(cookies, "POST", blocksUrl(), { userId: MEMBER_ID });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: "block-list-full", key: "api_ticketBlockFull" });
    const body = (await app.inject({ method: "GET", url: blocksUrl(), cookies })).json();
    expect(body.blocks).toHaveLength(MAX_TICKET_BLOCKS);
    expect(body.total).toBe(MAX_TICKET_BLOCKS);
  });

  it("unblocks, once", async () => {
    tickets.block(GUILD_ID, MEMBER_ID, { moderatorId: USER_ID, createdAt: 1 });
    const cookies = await login();
    const first = await write(cookies, "DELETE", `${blocksUrl()}/${MEMBER_ID}`);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ ok: true, total: 0, max: MAX_TICKET_BLOCKS });
    expect(tickets.blockOf(GUILD_ID, MEMBER_ID)).toBeUndefined();
    const again = await write(cookies, "DELETE", `${blocksUrl()}/${MEMBER_ID}`);
    expect(again.statusCode).toBe(404);
    expect(again.json().error).toBe("not-blocked");
    expect((await write(cookies, "DELETE", `${blocksUrl()}/nope`)).statusCode).toBe(400);
  });

  it("lets a dashboard-role viewer read the list but not change it", async () => {
    await guildSettings.set(VIEW_GUILD_ID, Setting.DASHBOARD_ROLES, [ROLE_ID]);
    discord.member.mockImplementation(async (guildId, userId) => (userId === USER_ID ? { roles: [ROLE_ID] } : null));
    tickets.block(VIEW_GUILD_ID, MEMBER_ID, { moderatorId: LEFT_ID, createdAt: 1 });
    const cookies = await login();
    const list = await app.inject({ method: "GET", url: blocksUrl(VIEW_GUILD_ID), cookies });
    expect(list.statusCode).toBe(200);
    expect(list.json().blocks).toHaveLength(1);
    expect((await write(cookies, "POST", blocksUrl(VIEW_GUILD_ID), { userId: LEFT_ID })).statusCode).toBe(403);
    expect((await write(cookies, "DELETE", `${blocksUrl(VIEW_GUILD_ID)}/${MEMBER_ID}`)).statusCode).toBe(403);
    expect(tickets.countBlocks(VIEW_GUILD_ID)).toBe(1);
  });

  it("refuses a change that doesn't come from the dashboard itself", async () => {
    const cookies = await login();
    const response = await app.inject({ method: "POST", url: blocksUrl(), cookies, payload: { userId: MEMBER_ID }, headers: { origin: "https://evil.example.com" } });
    expect(response.statusCode).toBe(403);
    expect(tickets.countBlocks(GUILD_ID)).toBe(0);
  });
});
