import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CUSTOM_BOT_LIVE_MS, CustomBotStore } from "../src/customBots/customBotStore.js";
import { InvalidBotToken, checkBotToken, looksLikeBotToken } from "../src/customBots/discordCheck.js";
import { routeDiscordByGuild } from "../src/customBots/discordRouter.js";
import { createRunner, wantedBots } from "../src/customBots/runner.js";
import { openSecret, parseVaultKey, sealSecret, VaultError } from "../src/customBots/vault.js";
import { createDepartedGuildCleanup, DepartedGuilds } from "../src/guilds/departedGuilds.js";
import { guildIdOf, scopeClientEvents, servedGuilds, servesGuild, useGuildScope } from "../src/guilds/guildScope.js";
import { Plan, PlanStore } from "../src/plans/plans.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";
import { G1, proDashboard, USER } from "./helpers/proDashboard.js";

const KEY = parseVaultKey("ab".repeat(32));
const TOKEN = ["M".repeat(26), "G".repeat(6), "x".repeat(38)].join(".");
const GUILD = "900000000000000021";
const OTHER = "900000000000000022";
const APP = "100000000000000077";

afterEach(() => useGuildScope(null));

describe("the token vault", () => {
  it("encrypts so only the same key and server read it back", () => {
    expect(parseVaultKey("")).toBeNull();
    expect(parseVaultKey(Buffer.alloc(32, 7).toString("base64"))).toHaveLength(32);
    expect(() => parseVaultKey("short")).toThrow(VaultError);
    const sealed = sealSecret(KEY, TOKEN, GUILD);
    expect(sealed).not.toContain(TOKEN);
    expect(sealed).not.toBe(sealSecret(KEY, TOKEN, GUILD));
    expect(openSecret(KEY, sealed, GUILD)).toBe(TOKEN);
    expect(() => openSecret(KEY, sealed, OTHER)).toThrow(VaultError);
    expect(() => openSecret(parseVaultKey("cd".repeat(32)), sealed, GUILD)).toThrow(VaultError);
    expect(() => openSecret(KEY, "nonsense", GUILD)).toThrow(VaultError);
  });
});

describe("the custom bot store", () => {
  it("saves encrypted tokens and knows which bots are live", () => {
    let time = 1_000_000;
    const db = openDatabase();
    try {
      const store = new CustomBotStore(db, { key: KEY, now: () => time });
      expect(store.available).toBe(true);
      expect(new CustomBotStore(db).available).toBe(false);
      store.save(GUILD, { ownerId: USER, appId: APP, botUserId: APP, name: "Butterfly", token: TOKEN });
      expect(db.prepare("SELECT token FROM custom_bots").get().token).not.toContain(TOKEN);
      expect(store.token(GUILD)).toBe(TOKEN);
      expect(store.guildOfApp(APP)).toBe(GUILD);
      expect(store.liveGuildIds().size).toBe(0);
      store.heartbeat(GUILD, { inGuild: false });
      expect(store.liveGuildIds().size).toBe(0);
      store.heartbeat(GUILD, { inGuild: true, name: "Butterfly 2" });
      expect([...store.liveGuildIds()]).toEqual([GUILD]);
      expect(store.get(GUILD)).toMatchObject({ name: "Butterfly 2", inGuild: true, enabled: true });
      time += CUSTOM_BOT_LIVE_MS + 1;
      expect(store.liveGuildIds().size).toBe(0);
      store.heartbeat(GUILD, { inGuild: true });
      store.setEnabled(GUILD, false);
      expect(store.liveGuildIds().size).toBe(0);
      expect(store.guildIds()).toEqual(new Set([GUILD]));
      expect(store.remove(GUILD)).toBe(true);
      expect(store.get(GUILD)).toBeNull();
    } finally {
      closeDatabase(db);
    }
  });
});

describe("guild scope", () => {
  it("drops events and scheduler rows of servers this process doesn't serve", () => {
    expect(servesGuild(GUILD)).toBe(true);
    useGuildScope((id) => id === GUILD);
    expect(servesGuild(GUILD)).toBe(true);
    expect(servesGuild(OTHER)).toBe(false);
    expect(servesGuild(null)).toBe(true);
    expect(guildIdOf([{ guildId: OTHER }])).toBe(OTHER);
    expect(guildIdOf([{ guild: { id: OTHER } }])).toBe(OTHER);
    expect(guildIdOf([{ message: { guildId: OTHER } }, { id: USER }])).toBe(OTHER);
    expect(guildIdOf([{ first: () => ({ guildId: OTHER }) }])).toBe(OTHER);
    expect(guildIdOf([{ id: USER }])).toBeNull();

    const client = scopeClientEvents(new EventEmitter());
    const seen = vi.fn();
    client.on("messageCreate", seen);
    client.on("error", seen);
    client.emit("messageCreate", { guildId: OTHER });
    client.emit("messageCreate", { guildId: GUILD });
    client.emit("messageCreate", { channelId: "1" }); // a DM
    client.emit("error", new Error("x"));
    expect(seen).toHaveBeenCalledTimes(3);
    const cache = new Map([[GUILD, { id: GUILD }], [OTHER, { id: OTHER }]]);
    expect(servedGuilds({ guilds: { cache } }).map((guild) => guild.id)).toEqual([GUILD]);
  });

  it("never marks a server with a custom bot as gone", () => {
    const db = openDatabase();
    try {
      const store = new DepartedGuilds(db);
      const cleanup = createDepartedGuildCleanup({ store, logger: fakeLogger(), keepIds: () => [GUILD] });
      cleanup.guildLeft({ id: GUILD });
      cleanup.guildLeft({ id: OTHER });
      expect(store.list().map((entry) => entry.guildId)).toEqual([OTHER]);
    } finally {
      closeDatabase(db);
    }
  });
});

describe("the dashboard's Discord routing", () => {
  it("sends a live custom bot's server and channels to that bot", async () => {
    const main = { clientId: "1", guild: vi.fn(async () => "main"), postMessage: vi.fn(async () => "main"), botGuildIds: async () => new Set([OTHER]), user: vi.fn(async () => "main") };
    const custom = { guild: vi.fn(async () => "custom"), channels: vi.fn(async () => [{ id: "55" }]), postMessage: vi.fn(async () => "custom") };
    const store = { available: true, liveGuildIds: () => new Set([GUILD]), get: () => ({ guildId: GUILD, updatedAt: 1, appId: APP }), token: () => TOKEN };
    const create = vi.fn(() => custom);
    const routed = routeDiscordByGuild(main, { store, create });
    expect(await routed.guild(GUILD)).toBe("custom");
    expect(await routed.guild(OTHER)).toBe("main");
    expect(await routed.postMessage("55", {})).toBe("custom");
    expect(await routed.postMessage("66", {})).toBe("main");
    expect(await routed.user(USER)).toBe("main");
    expect(await routed.botGuildIds()).toEqual(new Set([OTHER, GUILD]));
    expect(routed.clientIdFor(GUILD)).toBe(APP);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(TOKEN);
    // Without the key nothing is routed.
    expect(routeDiscordByGuild(main, { store: { available: false } })).toBe(main);
  });
});

describe("checking a bot token", () => {
  it("reads the bot and warns about missing intents", async () => {
    expect(looksLikeBotToken(TOKEN)).toBe(true);
    expect(looksLikeBotToken(`Bot ${TOKEN}`)).toBe(false);
    await expect(checkBotToken("nope")).rejects.toThrow(InvalidBotToken);
    const answers = { "/users/@me": { id: APP, username: "Butterfly", avatar: "abc", bot: true }, "/applications/@me": { id: APP, flags: 1 << 18 } };
    const fetchImpl = vi.fn(async (url) => ({ ok: true, status: 200, json: async () => answers[new URL(url).pathname.replace("/api/v10", "")] }));
    expect(await checkBotToken(TOKEN, { fetchImpl })).toEqual({ appId: APP, botUserId: APP, name: "Butterfly", avatar: "abc", missingIntents: ["members"] });
    const refused = vi.fn(async () => ({ ok: false, status: 401 }));
    await expect(checkBotToken(TOKEN, { fetchImpl: refused })).rejects.toThrow(/refused/);
  });
});

describe("the custom bot runner", () => {
  it("runs enabled bots of Pro servers, stops the rest, and retries crashes later", () => {
    let time = 0;
    const bots = [
      { guildId: GUILD, enabled: true, name: "A", updatedAt: 1 },
      { guildId: OTHER, enabled: true, name: "B", updatedAt: 1 },
    ];
    const plans = { [GUILD]: Plan.PRO, [OTHER]: Plan.FREE };
    const store = { all: () => bots, get: (id) => bots.find((bot) => bot.guildId === id), stopped: vi.fn() };
    const children = [];
    const spawn = vi.fn((guildId) => {
      const child = new EventEmitter();
      child.guildId = guildId;
      child.kill = vi.fn(() => child.emit("exit", null, "SIGTERM"));
      children.push(child);
      return child;
    });
    expect(wantedBots(store, (id) => plans[id]).map((bot) => bot.guildId)).toEqual([GUILD]);
    const runner = createRunner({ store, planOf: (id) => plans[id], spawn, log: fakeLogger(), now: () => time });
    runner.check();
    expect([...runner.running()]).toEqual([GUILD]);
    // A crash waits before the next try.
    children[0].emit("exit", 1, null);
    expect(store.stopped).toHaveBeenCalledWith(GUILD, expect.stringContaining("trying again"));
    runner.check();
    expect(spawn).toHaveBeenCalledTimes(1);
    time += 20_000;
    runner.check();
    expect(spawn).toHaveBeenCalledTimes(2);
    // Pro ends: stopped on purpose.
    plans[GUILD] = Plan.FREE;
    runner.check();
    expect(children[1].kill).toHaveBeenCalled();
    expect(runner.running().size).toBe(0);
  });
});

describe("the Custom bot page", () => {
  it("lets the owner of a Pro server save a checked token", async () => {
    const checkBotToken = vi.fn(async () => ({ appId: APP, botUserId: APP, name: "Butterfly", avatar: null, missingIntents: ["content"] }));
    const dash = await proDashboardWith({ customBotKey: KEY }, { checkBotToken });
    try {
      const cookies = await dash.login();
      const { send } = dash;
      expect((await send(cookies, "GET", `/api/guilds/${G1}/custom-bot`)).json()).toEqual({ available: true, pro: false, isOwner: true, bot: null });
      expect((await send(cookies, "PUT", `/api/guilds/${G1}/custom-bot`, { token: TOKEN })).statusCode).toBe(403);
      new PlanStore(dash.db).grant(G1, Plan.PRO);
      const saved = await send(cookies, "PUT", `/api/guilds/${G1}/custom-bot`, { token: TOKEN });
      expect(saved.statusCode).toBe(200);
      expect(saved.json()).toMatchObject({ missingIntents: ["content"], bot: { name: "Butterfly", enabled: true, live: false, inviteUrl: expect.stringContaining(`client_id=${APP}`) } });
      expect(JSON.stringify(saved.json())).not.toContain(TOKEN);
      expect(new CustomBotStore(dash.db, { key: KEY }).token(G1)).toBe(TOKEN);

      // Rabble's own token, and a bot another server already uses, are refused.
      checkBotToken.mockResolvedValueOnce({ appId: "100000000000000001", botUserId: "1", name: "Rabble", avatar: null, missingIntents: [] });
      expect((await send(cookies, "PUT", `/api/guilds/${G1}/custom-bot`, { token: TOKEN })).json()).toMatchObject({ key: "api_customBotIsRabble" });
      new CustomBotStore(dash.db, { key: KEY }).save(OTHER, { ownerId: USER, appId: "100000000000000099", botUserId: "2", name: "X", token: TOKEN });
      checkBotToken.mockResolvedValueOnce({ appId: "100000000000000099", botUserId: "2", name: "X", avatar: null, missingIntents: [] });
      expect((await send(cookies, "PUT", `/api/guilds/${G1}/custom-bot`, { token: TOKEN })).statusCode).toBe(409);
      checkBotToken.mockRejectedValueOnce(new InvalidBotToken("Discord refused that token."));
      expect((await send(cookies, "PUT", `/api/guilds/${G1}/custom-bot`, { token: TOKEN })).json()).toMatchObject({ message: "Discord refused that token." });

      expect((await send(cookies, "PATCH", `/api/guilds/${G1}/custom-bot`, { enabled: false })).json().bot.enabled).toBe(false);
      expect((await send(cookies, "DELETE", `/api/guilds/${G1}/custom-bot`)).json().bot).toBeNull();
    } finally {
      await dash.app.close();
      closeDatabase(dash.db);
    }
  });

  it("is for the server's owner only, and says when custom bots are off", async () => {
    const dash = await proDashboardWith({}, { discordExtra: { guild: vi.fn(async (id) => ({ id, name: "A", owner_id: "300000000000000099", roles: [{ id, name: "@everyone", permissions: "0", position: 0 }] })) } });
    try {
      const cookies = await dash.login();
      expect((await dash.send(cookies, "GET", `/api/guilds/${G1}/custom-bot`)).json()).toMatchObject({ available: false, isOwner: false });
      expect((await dash.send(cookies, "PUT", `/api/guilds/${G1}/custom-bot`, { token: TOKEN })).json()).toMatchObject({ key: "api_ownerOnly" });
    } finally {
      await dash.app.close();
      closeDatabase(dash.db);
    }
  });
});

// The Pro test dashboard with custom bot options.
async function proDashboardWith(config, { checkBotToken, discordExtra } = {}) {
  return proDashboard({ config, discordExtra, dashboardExtra: { checkBotToken } });
}
