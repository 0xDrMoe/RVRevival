import { ChannelType, PermissionFlagsBits } from "discord.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfigError, developerIds } from "../src/config.js";
import { buildDashboard } from "../src/dashboard/app.js";
import {
  applicationDevelopers,
  botCanInvite,
  createDeveloperCheck,
  createViewNotes,
  DevAction,
  DevActionStore,
  featuresOn,
  inviteChannels,
  InviteRefused,
  inviteToGuild,
} from "../src/dashboard/developer.js";
import { BotHealthStore, createProblemCounter, guildRow, healthReport } from "../src/stats/botHealth.js";
import { BotStatsStore } from "../src/stats/botStats.js";
import { CommandUsageStore } from "../src/stats/commandUsage.js";
import { CaseStore } from "../src/moderation/caseStore.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { onProblem } from "../src/utils/logger.js";
import { createLogger } from "../src/utils/logger.js";
import { fakeLogger } from "./helpers/fakes.js";

const URL_ORIGIN = "https://dash.example.com";
const MANAGED = "900000000000000001";
const MEMBER_ONLY = "900000000000000002";
const NOT_IN = "900000000000000004";
const DEV_ID = "300000000000000001";
const OTHER_ID = "300000000000000009";
const OWNER_ID = "300000000000000050";
const CHANNEL_A = "800000000000000001";
const CHANNEL_B = "800000000000000002";
const BOT_ROLE = "700000000000000099";

const config = {
  token: ["a".repeat(24), "b".repeat(6), "c".repeat(27)].join("."),
  clientId: "100000000000000001",
  clientSecret: "client-secret",
  url: URL_ORIGIN,
  port: 3080,
  sessionSecret: "x".repeat(40),
};

const discordError = (code, status = 403) => Object.assign(new Error("Discord API error"), { code, status });

describe("who is a developer", () => {
  it("takes the owner of an app without a team", () => {
    expect([...applicationDevelopers({ owner: { id: "1" } })]).toEqual(["1"]);
  });

  it("takes a team's owner and its accepted admins and developers, not read-only members or invites", () => {
    const ids = applicationDevelopers({
      owner: { id: "team-user" },
      team: {
        owner_user_id: "10",
        members: [
          { user: { id: "11" }, membership_state: 2, role: "admin" },
          { user: { id: "12" }, membership_state: 2, role: "developer" },
          { user: { id: "13" }, membership_state: 2, role: "read_only" },
          { user: { id: "14" }, membership_state: 1, role: "developer" },
          { user: { id: "15" }, membership_state: 2 },
        ],
      },
    });
    expect([...ids].sort()).toEqual(["10", "11", "12", "15"]);
  });

  it("checks DEVELOPER_IDS, then the team (cached), and fails closed when Discord can't be asked", async () => {
    let clock = 0;
    const discord = { application: vi.fn(async () => ({ owner: { id: OWNER_ID } })) };
    const check = createDeveloperCheck({ discord, developerIds: [DEV_ID], logger: fakeLogger(), now: () => clock });
    expect(await check.isDeveloper(DEV_ID)).toBe(true);
    expect(await check.isDeveloper(OWNER_ID)).toBe(true);
    expect(await check.isDeveloper(OTHER_ID)).toBe(false);
    expect(await check.isDeveloper("not-an-id")).toBe(false);
    expect(await check.isDeveloper(undefined)).toBe(false);
    expect(discord.application).toHaveBeenCalledTimes(1);

    const failing = { application: vi.fn(async () => Promise.reject(new Error("down"))) };
    const logger = fakeLogger();
    const closed = createDeveloperCheck({ discord: failing, developerIds: [DEV_ID], logger, now: () => clock });
    expect(await closed.isDeveloper(OWNER_ID)).toBe(false);
    expect(await closed.isDeveloper(DEV_ID)).toBe(true);
    expect(logger.warn).toHaveBeenCalled();
    clock += 61_000;
    failing.application.mockResolvedValueOnce({ owner: { id: OWNER_ID } });
    expect(await closed.isDeveloper(OWNER_ID)).toBe(true);
  });

  it("reads DEVELOPER_IDS from .env", () => {
    expect(developerIds({})).toEqual([]);
    expect(developerIds({ DEVELOPER_IDS: ` ${DEV_ID}, ${OTHER_ID} ${DEV_ID}` })).toEqual([DEV_ID, OTHER_ID]);
    expect(() => developerIds({ DEVELOPER_IDS: "moe" })).toThrow(ConfigError);
  });
});

describe("features a server has on", () => {
  it("lists only switched-on features, by page", () => {
    expect(featuresOn({})).toEqual([]);
    expect(
      featuresOn(
        {
          [Setting.AUTOMOD]: { enabled: true },
          [Setting.LEVELING]: { enabled: false },
          [Setting.TICKET_PANELS]: [{ id: "a" }],
          [Setting.LOGS_CHANNEL]: CHANNEL_A,
          [Setting.TAGS]: [{ name: "rules" }],
        },
        { feeds: 2 },
      ),
    ).toEqual(["automod", "logging", "tickets", "tags", "feeds"]);
  });
});

describe("developer invites", () => {
  const guildWith = (permissions, extra = {}) => ({
    id: MANAGED,
    system_channel_id: CHANNEL_B,
    roles: [
      { id: MANAGED, permissions: "0" },
      { id: BOT_ROLE, permissions: String(permissions) },
    ],
    ...extra,
  });
  const channels = [
    { id: CHANNEL_A, name: "general", type: ChannelType.GuildText, position: 0 },
    { id: CHANNEL_B, name: "welcome", type: ChannelType.GuildText, position: 4 },
    { id: "800000000000000003", name: "Voice", type: ChannelType.GuildVoice, position: 1 },
    { id: "800000000000000004", name: "Info", type: ChannelType.GuildCategory, position: 0 },
  ];
  const fake = (guild, createInvite) => ({
    guild: vi.fn(async () => guild),
    channels: vi.fn(async () => channels),
    botMember: vi.fn(async () => ({ roles: [BOT_ROLE] })),
    createInvite: vi.fn(createInvite),
  });

  it("tries the system channel first, then text channels from the top, voice last", () => {
    expect(inviteChannels(guildWith(0), channels).map((channel) => channel.name)).toEqual(["welcome", "general", "Voice"]);
  });

  it("checks Create Invite or Administrator", () => {
    expect(botCanInvite(guildWith(PermissionFlagsBits.CreateInstantInvite), { roles: [BOT_ROLE] })).toBe(true);
    expect(botCanInvite(guildWith(PermissionFlagsBits.Administrator), { roles: [BOT_ROLE] })).toBe(true);
    expect(botCanInvite(guildWith(PermissionFlagsBits.SendMessages), { roles: [BOT_ROLE] })).toBe(false);
  });

  it("uses the server's vanity link without asking Discord for an invite", async () => {
    const discord = fake(guildWith(0, { vanity_url_code: "rabble" }), async () => ({}));
    expect(await inviteToGuild(discord, MANAGED, "why")).toMatchObject({ url: "https://discord.gg/rabble", vanity: true });
    expect(discord.createInvite).not.toHaveBeenCalled();
  });

  it("makes a reusable week-long invite, moving on from channels that refuse", async () => {
    const discord = fake(guildWith(PermissionFlagsBits.CreateInstantInvite), async (channelId) => {
      if (channelId === CHANNEL_B) {
        throw discordError(50013);
      }
      return { code: "abc123", expires_at: "2026-12-09T00:00:00.000Z" };
    });
    const invite = await inviteToGuild(discord, MANAGED, "Asked for by Moe");
    expect(invite).toEqual({
      url: "https://discord.gg/abc123",
      code: "abc123",
      vanity: false,
      expiresAt: Date.parse("2026-12-09T00:00:00.000Z"),
      channelId: CHANNEL_A,
      channelName: "general",
    });
    expect(discord.createInvite).toHaveBeenLastCalledWith(CHANNEL_A, { max_age: 604800, max_uses: 0, temporary: false, unique: false }, "Asked for by Moe");
  });

  it("refuses without Create Invite, or when every channel refuses, and passes other errors on", async () => {
    const noPerm = fake(guildWith(0), async () => ({ code: "x" }));
    await expect(inviteToGuild(noPerm, MANAGED, "r")).rejects.toMatchObject({ name: "InviteRefused", reason: "no-permission" });
    expect(noPerm.createInvite).not.toHaveBeenCalled();

    const refusing = fake(guildWith(PermissionFlagsBits.CreateInstantInvite), async () => {
      throw discordError(50001);
    });
    await expect(inviteToGuild(refusing, MANAGED, "r")).rejects.toBeInstanceOf(InviteRefused);
    expect(refusing.createInvite).toHaveBeenCalledTimes(3);

    const broken = fake(guildWith(PermissionFlagsBits.CreateInstantInvite), async () => {
      throw discordError(0, 500);
    });
    await expect(inviteToGuild(broken, MANAGED, "r")).rejects.toMatchObject({ status: 500 });
  });
});

describe("the bot's health report and server list", () => {
  let db;
  beforeEach(() => {
    db = openDatabase();
  });
  afterEach(() => closeDatabase(db));

  it("keeps the server list in step with the bot", () => {
    const store = new BotHealthStore(db);
    const row = (id, name, memberCount) => ({ id, name, icon: null, ownerId: OWNER_ID, memberCount, joinedAt: 5, shardId: 0 });
    store.syncGuilds([row(MANAGED, "A", 10), row(MEMBER_ONLY, "B", 50)], 100);
    expect(store.guilds().map((guild) => guild.name)).toEqual(["B", "A"]);
    store.saveGuild({ ...row(NOT_IN, "C", 5), joinedAt: null }, 150);
    store.removeGuild(MEMBER_ONLY);
    expect(store.guilds().map((guild) => guild.id)).toEqual([MANAGED, NOT_IN]);
    store.syncGuilds([row(NOT_IN, "C2", 6)], 200);
    expect(store.guilds()).toEqual([{ id: NOT_IN, name: "C2", icon: null, ownerId: OWNER_ID, memberCount: 6, joinedAt: 5, shardId: 0, updatedAt: 200 }]);
  });

  it("saves and reads the health report", () => {
    const store = new BotHealthStore(db);
    expect(store.readHealth()).toBeNull();
    store.writeHealth({ guilds: 3 }, 1000);
    expect(store.readHealth()).toEqual({ report: { guilds: 3 }, updatedAt: 1000 });
  });

  it("turns a discord.js guild into a row", () => {
    expect(guildRow({ id: MANAGED, name: "x".repeat(150), icon: "abc", ownerId: OWNER_ID, memberCount: 7, joinedTimestamp: 99, shardId: 1 })).toEqual({
      id: MANAGED,
      name: "x".repeat(100),
      icon: "abc",
      ownerId: OWNER_ID,
      memberCount: 7,
      joinedAt: 99,
      shardId: 1,
    });
  });

  it("counts warnings and errors by hour and keeps the latest error messages", () => {
    let clock = Date.UTC(2026, 11, 2, 10, 30);
    const counter = createProblemCounter({ now: () => clock });
    counter.record("error", "Couldn't post a log");
    counter.record("warn", "Slow");
    clock += 25 * 60 * 60 * 1000;
    counter.record("error", "x".repeat(500));
    const snapshot = counter.snapshot();
    expect(snapshot).toMatchObject({ errors24h: 1, warnings24h: 0, errorsSinceStart: 2, warningsSinceStart: 1 });
    expect(snapshot.perHour).toHaveLength(24);
    expect(snapshot.perHour.at(-1)).toMatchObject({ errors: 1 });
    expect(snapshot.recent.map((entry) => entry.message.length)).toEqual([200, "Couldn't post a log".length]);
  });

  it("hears the logger's warnings and errors, without their details", () => {
    const heard = [];
    const stop = onProblem((level, message) => heard.push([level, message]));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const logger = createLogger("debug");
    logger.info("fine");
    logger.error("Broke", { userId: "123" });
    stop();
    logger.error("Not heard");
    errors.mockRestore();
    expect(heard).toEqual([["error", "Broke"]]);
  });

  it("reports memory, versions, shards and members", () => {
    const guilds = new Map([
      [MANAGED, { memberCount: 10, shardId: 0 }],
      [MEMBER_ONLY, { memberCount: 5, shardId: 0 }],
    ]);
    guilds.filter = (test) => new Map([...guilds].filter(([, guild]) => test(guild)));
    const client = {
      guilds: { cache: guilds },
      users: { cache: { size: 12 } },
      ws: { ping: 42.4, shards: new Map([[0, { id: 0, status: 0, ping: 41 }]]) },
    };
    const report = healthReport({ client, problems: createProblemCounter(), startedAt: 1 });
    expect(report).toMatchObject({ guilds: 2, members: 15, cachedUsers: 12, ping: 42, startedAt: 1, shards: [{ id: 0, status: "Ready", ping: 41, guilds: 2 }] });
    expect(report.memory.rss).toBeGreaterThan(0);
    expect(healthReport({ client: null, problems: null, startedAt: 1 })).toMatchObject({ guilds: 0, shards: [], problems: null, ping: null });
  });

  it("adds up command use across servers", () => {
    const usage = new CommandUsageStore(db);
    const now = Date.UTC(2026, 11, 2, 12);
    usage.count(MANAGED, "/ban", now);
    usage.count(MANAGED, "/ban", now);
    usage.count(MEMBER_ONLY, "/rank", now - 86_400_000);
    const overall = usage.overall({ days: 7, now });
    expect(overall.total).toBe(3);
    expect(overall.top).toEqual([
      { command: "/ban", uses: 2 },
      { command: "/rank", uses: 1 },
    ]);
    expect(overall.perDay.slice(-2)).toEqual([1, 2]);
    expect(usage.perGuild({ days: 7, now })).toEqual(new Map([[MANAGED, 2], [MEMBER_ONLY, 1]]));
  });

  it("remembers developer actions for 90 days and notes repeat views once", () => {
    const actions = new DevActionStore(db);
    let clock = 1_000_000;
    const note = createViewNotes(actions, { now: () => clock });
    const session = { userId: DEV_ID, username: "Moe" };
    note(session, MANAGED);
    note(session, MANAGED);
    clock += 31 * 60 * 1000;
    note(session, MANAGED);
    note(session, MEMBER_ONLY);
    expect(actions.page().map((entry) => [entry.action, entry.guildId])).toEqual([
      [DevAction.VIEW_SERVER, MEMBER_ONLY],
      [DevAction.VIEW_SERVER, MANAGED],
      [DevAction.VIEW_SERVER, MANAGED],
    ]);
    expect(actions.prune(clock + 91 * 86_400_000)).toBe(3);
  });
});

describe("the Developer section of the dashboard", () => {
  let db;
  let app;
  let discord;
  let guildSettings;

  function fakeDiscord() {
    return {
      clientId: config.clientId,
      authorizeUrl: (state) => `https://discord.com/oauth2/authorize?state=${state}`,
      exchangeCode: vi.fn(async () => ({ accessToken: "token", expiresInSeconds: 604800 })),
      revokeToken: vi.fn(async () => {}),
      fetchUser: vi.fn(async () => ({ id: DEV_ID, username: "moe", global_name: "Moe", avatar: null })),
      fetchUserGuilds: vi.fn(async () => [
        { id: MANAGED, name: "Managed", icon: null, owner: false, permissions: String(1 << 5) },
        { id: MEMBER_ONLY, name: "Member only", icon: null, owner: false, permissions: "0" },
      ]),
      botGuildIds: vi.fn(async () => new Set([MANAGED, MEMBER_ONLY, NOT_IN])),
      botGuildList: vi.fn(async () => [
        { id: MANAGED, name: "Managed", icon: null, memberCount: 20, onlineCount: 3, features: ["COMMUNITY"] },
        { id: MEMBER_ONLY, name: "Member only", icon: null, memberCount: 300, onlineCount: 9, features: [] },
        { id: NOT_IN, name: "Elsewhere", icon: "abc", memberCount: 5, onlineCount: 1, features: ["VERIFIED"] },
      ]),
      botReach: vi.fn(async () => ({ servers: 3, members: 325 })),
      application: vi.fn(async () => ({ owner: { id: OWNER_ID } })),
      guild: vi.fn(async (id) => ({
        id,
        name: "A server",
        icon: null,
        owner_id: OWNER_ID,
        system_channel_id: CHANNEL_A,
        roles: [
          { id, name: "@everyone", permissions: String(PermissionFlagsBits.CreateInstantInvite), color: 0, position: 0, managed: false },
        ],
      })),
      channels: vi.fn(async () => [{ id: CHANNEL_A, name: "general", type: ChannelType.GuildText, position: 0 }]),
      member: vi.fn(async () => null),
      botMember: vi.fn(async () => ({ roles: [] })),
      user: vi.fn(async (id) => (id === OWNER_ID ? { id, username: "owner", global_name: "The Owner" } : null)),
      createInvite: vi.fn(async () => ({ code: "dev123", expires_at: null })),
      postMessage: vi.fn(async () => ({})),
    };
  }

  async function start(developerList) {
    db = openDatabase();
    discord = fakeDiscord();
    guildSettings = new GuildSettings(db);
    app = await buildDashboard({
      config: { ...config, developerIds: developerList },
      db,
      discord,
      guildSettings,
      store: new CaseStore(db),
      logger: fakeLogger(),
    });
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

  const get = (cookies, url) => app.inject({ method: "GET", url, cookies });
  const send = (cookies, method, url, payload = {}) => app.inject({ method, url, cookies, payload, headers: { origin: URL_ORIGIN } });

  const DEV_ROUTES = [
    ["GET", "/api/dev/overview"],
    ["GET", "/api/dev/guilds"],
    ["GET", "/api/dev/actions"],
    ["POST", `/api/dev/guilds/${MANAGED}/invite`],
  ];

  it("hides every developer route from everyone else", async () => {
    await start([]);
    for (const [method, url] of DEV_ROUTES) {
      expect((await send({}, method, url)).statusCode, url).toBe(401);
    }
    const cookies = await login();
    for (const [method, url] of DEV_ROUTES) {
      const response = await send(cookies, method, url);
      expect(response.statusCode, url).toBe(404);
      expect(response.json()).toEqual({ error: "not-found" });
    }
    expect((await get(cookies, "/api/me")).json().developer).toBe(false);
    expect(discord.createInvite).not.toHaveBeenCalled();
    // And no read-only look at servers they don't manage.
    expect((await get(cookies, `/api/guilds/${NOT_IN}`)).statusCode).toBe(403);
  });

  it("lets the application's owner in too", async () => {
    await start([]);
    discord.fetchUser.mockResolvedValue({ id: OWNER_ID, username: "owner", avatar: null });
    const cookies = await login();
    expect((await get(cookies, "/api/me")).json().developer).toBe(true);
    expect((await get(cookies, "/api/dev/overview")).statusCode).toBe(200);
  });

  it("shows bot-wide numbers and every server to a developer", async () => {
    await start([DEV_ID]);
    const health = new BotHealthStore(db);
    health.syncGuilds([
      { id: MANAGED, name: "Managed", icon: null, ownerId: OWNER_ID, memberCount: 20, joinedAt: Date.now() - 2 * 86_400_000, shardId: 0 },
      { id: NOT_IN, name: "Elsewhere", icon: "abc", ownerId: OWNER_ID, memberCount: 5, joinedAt: Date.now() - 20 * 86_400_000, shardId: 0 },
    ]);
    health.writeHealth({ memory: { rss: 1, heapUsed: 1, heapTotal: 2 }, shards: [], problems: null });
    new BotStatsStore(db).started();
    new CommandUsageStore(db).count(MANAGED, "/ban");
    await guildSettings.set(MANAGED, Setting.AUTOMOD, { enabled: true });
    const cookies = await login();

    expect((await get(cookies, "/api/me")).json().developer).toBe(true);
    const overview = (await get(cookies, "/api/dev/overview")).json();
    expect(overview).toMatchObject({ servers: 3, members: 325, joined7d: 1, joined30d: 2, featureUse: [{ id: "automod", count: 1 }] });
    expect(overview.commands.total).toBe(1);
    expect(overview).toMatchObject({ proServers: 0, pendingRequests: 0, incidents: [], news: { subscribers: 0, onSite: 0, sending: false, latest: [] } });
    expect(overview.bot.fresh).toBe(true);
    expect(overview.stats.online).toBe(true);
    expect(overview.dashboard.memory.rss).toBeGreaterThan(0);
    // Nothing secret is ever in it.
    expect(JSON.stringify(overview)).not.toContain(config.token);
    expect(JSON.stringify(overview)).not.toContain(config.clientSecret);

    const { guilds } = (await get(cookies, "/api/dev/guilds")).json();
    expect(guilds.map((guild) => guild.id)).toEqual([MANAGED, MEMBER_ONLY, NOT_IN]);
    expect(guilds[0]).toMatchObject({ community: true, features: ["automod"], commands30d: 1, owner: { id: OWNER_ID, name: "The Owner" } });
    expect(guilds[1]).toMatchObject({ ownerId: null, owner: null, joinedAt: null });
    expect(guilds[2]).toMatchObject({ partner: true });
  });

  it("makes an invite only when asked, and records it", async () => {
    await start([DEV_ID]);
    const cookies = await login();
    expect(discord.createInvite).not.toHaveBeenCalled();
    expect((await send(cookies, "POST", `/api/dev/guilds/${NOT_IN}/invite`, {})).json()).toMatchObject({ url: "https://discord.gg/dev123", channelName: "general" });
    expect(discord.createInvite.mock.calls[0][2]).toContain("Moe");
    expect((await send(cookies, "POST", "/api/dev/guilds/900000000000000777/invite")).statusCode).toBe(404);

    discord.createInvite.mockRejectedValue(discordError(50013));
    const refused = await send(cookies, "POST", `/api/dev/guilds/${MANAGED}/invite`);
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toEqual({ error: "no-invite-permission", reason: "no-permission" });

    const { actions } = (await get(cookies, "/api/dev/actions")).json();
    expect(actions.map((action) => [action.action, action.guildId, action.userId])).toEqual([
      [DevAction.INVITE_REFUSED, MANAGED, DEV_ID],
      [DevAction.INVITE, NOT_IN, DEV_ID],
    ]);
  });

  it("opens any server's dashboard read only, and records it", async () => {
    await start([DEV_ID]);
    const cookies = await login();
    for (const guildId of [NOT_IN, MEMBER_ONLY]) {
      const response = await get(cookies, `/api/guilds/${guildId}`);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ access: "manage", devView: true, settings: expect.any(Object) });
      const change = await send(cookies, "PUT", `/api/guilds/${guildId}/settings`, { welcomeChannelId: CHANNEL_A });
      expect(change.statusCode).toBe(403);
    }
    expect(guildSettings.get(NOT_IN, Setting.WELCOME_CHANNEL)).toBeUndefined();
    // Their own server is theirs as usual.
    expect((await get(cookies, `/api/guilds/${MANAGED}`)).json()).toMatchObject({ access: "manage", devView: false });
    // Servers the bot isn't in stay closed.
    expect((await get(cookies, "/api/guilds/900000000000000777")).statusCode).toBe(403);

    await get(cookies, `/api/guilds/${NOT_IN}/stats`);
    const { actions } = (await get(cookies, "/api/dev/actions")).json();
    expect(actions.map((action) => [action.action, action.guildId])).toEqual([
      [DevAction.VIEW_SERVER, MEMBER_ONLY],
      [DevAction.VIEW_SERVER, NOT_IN],
    ]);
  });

  it("gives a server Pro, with an end date and a note, and takes it away", async () => {
    await start([DEV_ID]);
    const cookies = await login();
    const plan = (body) => send(cookies, "POST", `/api/dev/guilds/${MANAGED}/plan`, body);
    expect((await plan({ plan: "gold" })).json()).toMatchObject({ error: "bad-plan", key: "api_badPlan" });
    expect((await plan({ plan: "pro", days: 0 })).statusCode).toBe(400);
    expect((await plan({ plan: "pro", days: 1.5 })).statusCode).toBe(400);
    expect((await plan({ plan: "pro", note: 5 })).statusCode).toBe(400);
    expect((await send(cookies, "POST", "/api/dev/guilds/nope/plan", { plan: "pro" })).statusCode).toBe(404);

    const before = Date.now();
    const granted = (await plan({ plan: "pro", days: 30, note: "Partner" })).json();
    expect(granted).toMatchObject({ plan: "pro", source: "grant", note: "Partner", updatedBy: DEV_ID });
    expect(granted.expiresAt).toBeGreaterThanOrEqual(before + 30 * 86_400_000);
    const { guilds } = (await get(cookies, "/api/dev/guilds")).json();
    expect(guilds.find((guild) => guild.id === MANAGED).plan).toBe("pro");
    expect(guilds.find((guild) => guild.id === NOT_IN).plan).toBe("free");
    // The server's own dashboard reads it, with Pro's limits.
    expect((await get(cookies, `/api/guilds/${MANAGED}`)).json().plan).toMatchObject({ id: "pro", source: "grant", limits: { feeds: 50 }, trialAvailable: false });

    expect((await plan({ plan: "free" })).json()).toMatchObject({ plan: "free", trialAvailable: true });
    expect((await get(cookies, `/api/guilds/${MANAGED}`)).json().plan).toMatchObject({ id: "free", limits: { feeds: 10 } });
    const { actions } = (await get(cookies, "/api/dev/actions")).json();
    expect(actions.filter((action) => action.action === DevAction.PLAN).map((action) => action.details.to)).toEqual(["free", "pro"]);
  });

  it("lets only the server owner start the one free trial", async () => {
    await start([]);
    const notOwner = await login();
    expect((await send(notOwner, "POST", `/api/guilds/${MANAGED}/plan/trial`)).json()).toMatchObject({ error: "owner-only", key: "api_trialOwnerOnly" });

    discord.fetchUser.mockResolvedValue({ id: OWNER_ID, username: "owner", avatar: null });
    const owner = await login();
    const started = await send(owner, "POST", `/api/guilds/${MANAGED}/plan/trial`);
    expect(started.statusCode).toBe(200);
    expect(started.json().plan).toMatchObject({ id: "pro", source: "trial", trialAvailable: false, trialDays: 7 });
    const again = await send(owner, "POST", `/api/guilds/${MANAGED}/plan/trial`);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ error: "trial-has-pro", key: "api_trialHasPro" });
  });

  it("keeps the Developer pages out of search engines", async () => {
    await start([]);
    expect((await get({}, "/robots.txt")).body).toContain("Disallow: /dev");
    for (const path of ["/dev", "/dev/servers", "/dev/log"]) {
      const page = await get({}, path);
      expect(page.statusCode).toBe(200);
      expect(page.body).toContain("noindex");
    }
  });
});
