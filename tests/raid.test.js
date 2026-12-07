import { ChannelType, PermissionFlagsBits, PermissionsBitField } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { buildRaidCommandData, createRaidCommand } from "../src/commands/raid.js";
import { Status } from "../src/logs/actionLog.js";
import {
  applyLockdown,
  checkJoinGate,
  createLockdowns,
  createRaidGuard,
  DEFAULT_JOIN_GATE,
  InvalidJoinGate,
  liftLockdown,
  normalizeJoinGate,
  planLockdown,
} from "../src/raid/raid.js";
import { RaidEvent, RaidStore, REQUEST_TTL_MS } from "../src/raid/raidStore.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";

const GUILD_ID = "900000000000000001";
const MEMBERS_ROLE = "700000000000000001";
const MODS_ROLE = "700000000000000002";
const BOT_ROLE = "700000000000000003";
const ADMIN_ID = "300000000000000001";
const NEW_ID = "300000000000000002";
const DAY = 24 * 60 * 60 * 1000;
const { SendMessages, ViewChannel, ManageChannels, ManageRoles, ManageMessages } = PermissionFlagsBits;

const bits = (...flags) => new PermissionsBitField(flags);
const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() };

// A channel whose overwrites can be read and edited like discord.js's.
// `posting` lists the role IDs that can post there; `botCanEdit` whether the bot may change it.
function fakeChannel(id, { type = ChannelType.GuildText, posting = [], overwrites = {}, botCanEdit = true, failEdits = false } = {}) {
  const cache = new Map(Object.entries(overwrites).map(([target, { allow = [], deny = [] }]) => [target, { allow: bits(...allow), deny: bits(...deny) }]));
  const channel = {
    id,
    type,
    permissionOverwrites: {
      cache,
      edit: vi.fn(async (target, changes) => {
        if (failEdits) {
          throw Object.assign(new Error("Missing Permissions"), { code: 50013 });
        }
        const current = cache.get(target) ?? { allow: bits(), deny: bits() };
        const allow = new PermissionsBitField(current.allow);
        const deny = new PermissionsBitField(current.deny);
        for (const [name, value] of Object.entries(changes)) {
          const bit = PermissionFlagsBits[name];
          allow.remove(bit);
          deny.remove(bit);
          if (value === true) allow.add(bit);
          if (value === false) deny.add(bit);
        }
        cache.set(target, { allow, deny });
      }),
    },
    permissionsFor: (who) => {
      if (who.id === "bot") {
        return botCanEdit ? bits(ManageChannels, ManageRoles, ViewChannel, SendMessages) : bits(ViewChannel);
      }
      return posting.includes(who.id) ? bits(ViewChannel, SendMessages) : bits(ViewChannel);
    },
  };
  return channel;
}

function fakeGuild(channels) {
  const roles = [
    { id: GUILD_ID, managed: false, permissions: bits(SendMessages) },
    { id: MEMBERS_ROLE, managed: false, permissions: bits(SendMessages) },
    { id: MODS_ROLE, managed: false, permissions: bits(ManageMessages) },
    { id: BOT_ROLE, managed: true, permissions: bits(ManageChannels) },
  ];
  const guild = {
    id: GUILD_ID,
    preferredLocale: "en-US",
    roles: { cache: new Map(roles.map((role) => [role.id, role])) },
    channels: { cache: new Map(channels.map((channel) => [channel.id, channel])) },
    members: { me: { id: "bot" } },
    systemChannel: null,
    client: { user: { id: "100000000000000001", tag: "Rumble Bot" } },
  };
  return guild;
}

describe("raid settings", () => {
  it("normalizes and checks the join gate", () => {
    expect(normalizeJoinGate(undefined)).toEqual(DEFAULT_JOIN_GATE);
    // Settings saved before the new options keep working.
    expect(normalizeJoinGate({ minAgeDays: 7, action: "kick", alertJoins: 10 })).toEqual({ ...DEFAULT_JOIN_GATE, minAgeDays: 7, alertJoins: 10 });
    expect(normalizeJoinGate({ minAgeDays: 9999, action: "nuke", alertJoins: 2, windowSeconds: 5, pauseHours: 99, lockdownMinutes: 1 })).toEqual(DEFAULT_JOIN_GATE);
    expect(normalizeJoinGate({ lockdownMinutes: null }).lockdownMinutes).toBeNull();
    expect(checkJoinGate({ minAgeDays: 7, action: "alert", alertJoins: null })).toEqual({ ...DEFAULT_JOIN_GATE, minAgeDays: 7, action: "alert" });
    expect(checkJoinGate({ minAgeDays: null, action: "ban", alertJoins: null, noAvatar: true })).toMatchObject({ noAvatar: true, action: "ban" });
    expect(
      checkJoinGate({ minAgeDays: null, action: "kick", alertJoins: 8, windowSeconds: 30, autoLockdown: true, lockdownMinutes: null, pauseInvites: true, pauseHours: 6, kickRaiders: true }),
    ).toMatchObject({ alertJoins: 8, windowSeconds: 30, autoLockdown: true, lockdownMinutes: null, pauseInvites: true, pauseHours: 6, kickRaiders: true });
    expect(checkJoinGate({ minAgeDays: null, action: "kick", alertJoins: null })).toBeNull();
    // Automatic responses alone don't turn anything on.
    expect(checkJoinGate({ minAgeDays: null, action: "kick", alertJoins: null, autoLockdown: true })).toBeNull();
    expect(() => checkJoinGate({ minAgeDays: 0, action: "kick", alertJoins: null })).toThrow(InvalidJoinGate);
    expect(() => checkJoinGate({ minAgeDays: 3, action: "nuke", alertJoins: null })).toThrow(InvalidJoinGate);
    expect(() => checkJoinGate({ minAgeDays: null, action: "kick", alertJoins: 1 })).toThrow(InvalidJoinGate);
    expect(() => checkJoinGate({ minAgeDays: null, action: "kick", alertJoins: 5, windowSeconds: 1000 })).toThrow(InvalidJoinGate);
    expect(() => checkJoinGate({ minAgeDays: null, action: "kick", alertJoins: 5, lockdownMinutes: 2 })).toThrow(InvalidJoinGate);
    expect(() => checkJoinGate({ minAgeDays: null, action: "kick", alertJoins: 5, pauseHours: 25 })).toThrow(InvalidJoinGate);
    expect(() => checkJoinGate({ minAgeDays: null, action: "kick", alertJoins: 5, kickRaiders: "yes" })).toThrow(InvalidJoinGate);
  });
});

describe("raid store", () => {
  it("keeps events newest first and counts them", () => {
    const store = new RaidStore();
    store.record(GUILD_ID, RaidEvent.SPIKE, { detail: { joins: 12 }, at: 1000 });
    store.record(GUILD_ID, RaidEvent.FLAGGED, { userId: NEW_ID, detail: { reason: "age", action: "kicked" }, at: 2000 });
    store.record("900000000000000009", RaidEvent.SPIKE, { at: 3000 });
    expect(store.list(GUILD_ID).map((event) => event.kind)).toEqual([RaidEvent.FLAGGED, RaidEvent.SPIKE]);
    expect(store.list(GUILD_ID)[0]).toMatchObject({ userId: NEW_ID, detail: { reason: "age", action: "kicked" }, at: 2000 });
    expect(store.countsSince(GUILD_ID, 1500)).toEqual({ [RaidEvent.FLAGGED]: 1 });
    expect(() => store.record(GUILD_ID, "nope")).toThrow();
  });

  it("takes one dashboard request per server at a time, and expires old ones", () => {
    const store = new RaidStore();
    const first = store.request(GUILD_ID, "lockdown", { userId: ADMIN_ID, minutes: 30, at: 1000 });
    expect(first).toMatchObject({ action: "lockdown", userId: ADMIN_ID, minutes: 30, doneAt: null });
    expect(store.request(GUILD_ID, "end", { userId: ADMIN_ID, at: 2000 })).toBeNull();
    expect(store.claimPending(2000).map((request) => request.id)).toEqual([first.id]);
    expect(store.finish(first.id, { status: "done" }, 3000)).toBe(true);
    expect(store.finish(first.id, { status: "done" }, 3000)).toBe(false);
    expect(store.lastFor(GUILD_ID)).toMatchObject({ doneAt: 3000, result: { status: "done" } });

    const late = store.request(GUILD_ID, "end", { userId: ADMIN_ID, at: 4000 });
    expect(store.claimPending(4000 + REQUEST_TTL_MS)).toEqual([]);
    expect(store.get(late.id).result).toEqual({ status: "expired" });
  });
});

describe("lockdown", () => {
  it("locks channels members can post in, including roles with their own allow, and leaves staff alone", async () => {
    const general = fakeChannel("800000000000000001", { posting: [GUILD_ID, MEMBERS_ROLE] });
    // A members-only channel: @everyone can't see it, the Members role is allowed.
    const chat = fakeChannel("800000000000000002", {
      posting: [MEMBERS_ROLE, MODS_ROLE],
      overwrites: { [GUILD_ID]: { deny: [ViewChannel] }, [MEMBERS_ROLE]: { allow: [ViewChannel, SendMessages] }, [MODS_ROLE]: { allow: [SendMessages] } },
    });
    const staffOnly = fakeChannel("800000000000000003", { posting: [MODS_ROLE] });
    const voice = fakeChannel("800000000000000004", { type: ChannelType.GuildVoice, posting: [GUILD_ID] });
    const locked = fakeChannel("800000000000000005", { posting: [GUILD_ID], botCanEdit: false });
    const guild = fakeGuild([general, chat, staffOnly, voice, locked]);
    const guildSettings = new GuildSettings();

    const plan = planLockdown(guild, guildSettings);
    expect(plan.skipped).toBe(1);
    expect(plan.channels.map((entry) => entry.id)).toEqual([general.id, chat.id]);
    expect(plan.channels[1].targets.map((target) => target.id)).toEqual([GUILD_ID, MEMBERS_ROLE]);
    expect(plan.channels[1].targets[1].previous).toEqual({ SendMessages: true, SendMessagesInThreads: null, CreatePublicThreads: null, CreatePrivateThreads: null });

    const steps = [];
    const done = await applyLockdown(guild, plan.channels, "test", async (count, total) => steps.push([count, total]));
    expect(done).toHaveLength(2);
    // Progress after each channel, for the reply.
    expect(steps).toEqual([
      [1, 2],
      [2, 2],
    ]);
    expect(chat.permissionOverwrites.cache.get(MEMBERS_ROLE).deny.has(SendMessages)).toBe(true);
    // Its view permission is untouched.
    expect(chat.permissionOverwrites.cache.get(MEMBERS_ROLE).allow.has(ViewChannel)).toBe(true);
    expect(chat.permissionOverwrites.cache.get(MODS_ROLE).allow.has(SendMessages)).toBe(true);

    // Ending puts everything back exactly.
    expect(await liftLockdown(guild, { channels: done }, "test")).toEqual({ restored: 2, failed: 0 });
    expect(chat.permissionOverwrites.cache.get(MEMBERS_ROLE).allow.has(SendMessages)).toBe(true);
    expect(chat.permissionOverwrites.cache.get(MEMBERS_ROLE).deny.has(SendMessages)).toBe(false);
    expect(general.permissionOverwrites.cache.get(GUILD_ID).deny.has(SendMessages)).toBe(false);
  });

  it("treats the mod role as staff even without staff permissions", () => {
    const guild = fakeGuild([fakeChannel("800000000000000001", { posting: [MEMBERS_ROLE], overwrites: { [MEMBERS_ROLE]: { allow: [SendMessages] } } })]);
    const guildSettings = new GuildSettings();
    guildSettings.set(GUILD_ID, Setting.MOD_ROLES, MEMBERS_ROLE);
    expect(planLockdown(guild, guildSettings).channels).toEqual([]);
  });

  it("skips a channel whose edit fails, and skips deleted channels when lifting", async () => {
    const good = fakeChannel("800000000000000001", { posting: [GUILD_ID] });
    const bad = fakeChannel("800000000000000002", { posting: [GUILD_ID], failEdits: true });
    const guild = fakeGuild([good, bad]);
    const plan = planLockdown(guild, new GuildSettings());
    const done = await applyLockdown(guild, plan.channels, "test");
    expect(done.map((entry) => entry.id)).toEqual([good.id]);
    guild.channels.cache.delete(good.id);
    expect(await liftLockdown(guild, { channels: done }, "test")).toEqual({ restored: 0, failed: 0 });
  });
});

describe("/raid", () => {
  function setup(channels = [fakeChannel("800000000000000001", { posting: [GUILD_ID] })]) {
    const guild = fakeGuild(channels);
    const guildSettings = new GuildSettings();
    const posts = [];
    const modLog = { post: vi.fn(async (_guild, build) => posts.push(build({ canAttach: true }))) };
    const raidStore = new RaidStore();
    const command = createRaidCommand({ guildSettings, modLog, raidStore, logger, forcedLanguage: undefined, now: () => 5_000_000 });
    const run = async (subcommand, { options = {}, manageChannels = true, manageGuild = false } = {}) => {
      const permissions = new Set([manageChannels && ManageChannels, manageGuild && PermissionFlagsBits.ManageGuild]);
      const interaction = {
        locale: "en-US",
        guildId: GUILD_ID,
        guild,
        user: { id: ADMIN_ID, tag: "moe" },
        member: { roles: { cache: new Map() } },
        memberPermissions: { has: (bit) => permissions.has(bit) },
        inCachedGuild: () => true,
        deferred: false,
        replied: false,
        options: {
          getSubcommand: () => subcommand,
          getString: (name) => options[name] ?? null,
          getInteger: (name) => options[name] ?? null,
          getBoolean: (name) => options[name] ?? null,
        },
        reply: vi.fn(async () => {}),
        deferReply: vi.fn(async () => {
          interaction.deferred = true;
        }),
        editReply: vi.fn(async () => {}),
      };
      const outcome = await command.execute(interaction);
      const text = (interaction.editReply.mock.calls.at(-1) ?? interaction.reply.mock.calls.at(-1))[0].content;
      return { outcome, text };
    };
    return { guild, guildSettings, posts, run, channels, raidStore, command };
  }

  it("registers for people who can manage channels", () => {
    const data = buildRaidCommandData();
    expect(data.default_member_permissions).toBe(String(ManageChannels));
    expect(data.options.map((option) => option.name)).toEqual(["lockdown", "end", "status", "history", "gate", "gate-off", "alert", "invites"]);
  });

  it("locks down, refuses a second lockdown, and ends it", async () => {
    const t = setup();
    const locked = await t.run("lockdown", { options: { reason: "Bot raid" } });
    expect(locked.outcome).toMatchObject({ status: Status.SUCCESS, key: "raidLockdownDone" });
    expect(locked.text).toContain("1 channels locked");
    expect(t.guildSettings.get(GUILD_ID, Setting.LOCKDOWN)).toMatchObject({ by: ADMIN_ID, reason: "Bot raid", channels: [{ id: "800000000000000001" }] });
    expect(t.posts[0].embed.data.description).toContain("Raid lockdown");

    expect((await t.run("lockdown")).outcome.key).toBe("raidLockdownAlready");
    expect((await t.run("status")).text).toContain("on since");

    const ended = await t.run("end");
    expect(ended.outcome.key).toBe("raidEndDone");
    expect(t.guildSettings.get(GUILD_ID, Setting.LOCKDOWN)).toBeUndefined();
    expect((await t.run("end")).outcome.key).toBe("raidNotLocked");
  });

  it("says when there's nothing to lock or the bot can't", async () => {
    expect((await setup([fakeChannel("800000000000000001", { posting: [MODS_ROLE] })]).run("lockdown")).outcome.key).toBe("raidNothingToLock");
    expect((await setup([fakeChannel("800000000000000001", { posting: [GUILD_ID], botCanEdit: false })]).run("lockdown")).outcome.key).toBe(
      "raidLockdownBotMissingPermission",
    );
  });

  it("needs Manage Server for the gate and alerts, and saves them", async () => {
    const t = setup();
    expect((await t.run("gate", { options: { "min-age": 7 } })).outcome.key).toBe("raidNeedsManageGuild");
    const gate = await t.run("gate", { options: { "min-age": 7, action: "ban", "no-avatar": true }, manageGuild: true });
    expect(gate.outcome.key).toBe("raidGateSaved");
    expect(gate.text).toContain("bans accounts younger than 7 days; bans accounts with no profile picture");
    expect((await t.run("alert", { options: { joins: 2 }, manageGuild: true })).outcome.key).toBe("raidAlertTooLow");
    expect((await t.run("alert", { options: { joins: 10, "lockdown-minutes": 2 }, manageGuild: true })).outcome.key).toBe("raidLockdownMinutesTooLow");
    const alert = await t.run("alert", { options: { joins: 10, seconds: 30, lockdown: true, "lockdown-minutes": 0, "kick-joiners": true }, manageGuild: true });
    expect(alert.outcome.key).toBe("raidAlertSaved");
    expect(alert.text).toContain("10 joins within 30 seconds, then: lock down until ended by hand, kick the joiners");
    expect(t.guildSettings.get(GUILD_ID, Setting.JOIN_GATE)).toEqual({
      ...DEFAULT_JOIN_GATE,
      minAgeDays: 7,
      noAvatar: true,
      action: "ban",
      alertJoins: 10,
      windowSeconds: 30,
      autoLockdown: true,
      lockdownMinutes: null,
      kickRaiders: true,
    });
    const status = await t.run("status");
    expect(status.text).toContain("bans accounts younger than 7 days");
    expect(status.text).toContain("**Invites:** open");
    // 0 days keeps only the profile picture check.
    await t.run("gate", { options: { "min-age": 0, action: "kick" }, manageGuild: true });
    expect(t.guildSettings.get(GUILD_ID, Setting.JOIN_GATE)).toMatchObject({ minAgeDays: null, noAvatar: true });
    await t.run("gate-off", { manageGuild: true });
    await t.run("alert", { options: { joins: 0 }, manageGuild: true });
    expect(t.guildSettings.get(GUILD_ID, Setting.JOIN_GATE)).toBeUndefined();
  });

  it("locks down for a while, records it, and the sweep ends it when time is up", async () => {
    const t = setup();
    const locked = await t.run("lockdown", { options: { minutes: 10 } });
    expect(locked.outcome.key).toBe("raidLockdownDoneTimed");
    expect(t.guildSettings.get(GUILD_ID, Setting.LOCKDOWN)).toMatchObject({ endsAt: 5_000_000 + 10 * 60_000, auto: false });
    const history = await t.run("history");
    expect(history.text).toContain("lockdown by <@300000000000000001>, 1 channels");

    let clock = 5_000_000 + 10 * 60_000;
    const lockdowns = createLockdowns({ guildSettings: t.guildSettings, raidStore: t.raidStore, logger, now: () => clock });
    const client = { guilds: { cache: new Map([[GUILD_ID, t.guild]]) } };
    clock -= 1;
    await lockdowns.sweep(client);
    expect(t.guildSettings.get(GUILD_ID, Setting.LOCKDOWN)).toBeDefined();
    clock += 1;
    await lockdowns.sweep(client);
    expect(t.guildSettings.get(GUILD_ID, Setting.LOCKDOWN)).toBeUndefined();
    expect(t.raidStore.list(GUILD_ID)[0]).toMatchObject({ kind: RaidEvent.END, detail: { auto: true, restored: 1 } });
  });

  it("runs lockdowns asked for on the dashboard", async () => {
    const t = setup();
    t.guild.members.fetch = vi.fn(async () => ({ user: { id: ADMIN_ID, tag: "moe" } }));
    const lockdowns = createLockdowns({ guildSettings: t.guildSettings, raidStore: t.raidStore, logger, now: () => 1000 });
    const client = { guilds: { cache: new Map([[GUILD_ID, t.guild]]) } };
    const request = t.raidStore.request(GUILD_ID, "lockdown", { userId: ADMIN_ID, reason: "Spam wave", at: 900 });
    await lockdowns.sweep(client);
    expect(t.guildSettings.get(GUILD_ID, Setting.LOCKDOWN)).toMatchObject({ by: ADMIN_ID, reason: "Spam wave (dashboard)" });
    expect(t.raidStore.get(request.id).result).toMatchObject({ status: "done", count: 1 });
    // Asking twice is answered, not run twice.
    const again = t.raidStore.request(GUILD_ID, "lockdown", { userId: ADMIN_ID, at: 950 });
    await lockdowns.sweep(client);
    expect(t.raidStore.get(again.id).result).toEqual({ status: "already" });
    const end = t.raidStore.request(GUILD_ID, "end", { userId: ADMIN_ID, at: 960 });
    await lockdowns.sweep(client);
    expect(t.raidStore.get(end.id).result).toMatchObject({ status: "done", restored: 1 });
  });

  it("pauses and resumes invites, when the bot has Manage Server", async () => {
    const t = setup();
    t.guild.members.me.permissions = { has: () => false };
    expect((await t.run("invites", { options: { hours: 2 }, manageGuild: true })).outcome.key).toBe("raidInvitesBotMissingPermission");
    t.guild.members.me.permissions = { has: () => true };
    t.guild.setIncidentActions = vi.fn(async () => ({}));
    expect((await t.run("invites", { options: { hours: 2 }, manageGuild: true })).outcome.key).toBe("raidInvitesPaused");
    expect(t.guild.setIncidentActions).toHaveBeenCalledWith({ invitesDisabledUntil: 5_000_000 + 2 * 3600_000, dmsDisabledUntil: null });
    expect((await t.run("invites", { options: { hours: 0 }, manageGuild: true })).outcome.key).toBe("raidInvitesResumed");
    expect(t.guild.setIncidentActions).toHaveBeenLastCalledWith({ invitesDisabledUntil: null, dmsDisabledUntil: null });
    expect(t.raidStore.list(GUILD_ID).map((event) => event.kind)).toEqual([RaidEvent.INVITES, RaidEvent.INVITES]);
  });

  it("refuses lockdown without Manage Channels or the mod role", async () => {
    const t = setup();
    expect((await t.run("lockdown", { manageChannels: false })).outcome.key).toBe("modNoPermission");
  });
});

describe("raid guard", () => {
  function setup(gate, { channels = [] } = {}) {
    let clock = 100 * DAY;
    const guildSettings = new GuildSettings();
    if (gate) {
      guildSettings.set(GUILD_ID, Setting.JOIN_GATE, gate);
    }
    const posts = [];
    const modLog = { post: vi.fn(async (_guild, build) => posts.push(build({ canAttach: true }))) };
    const moderation = { kick: vi.fn(async () => ({})), ban: vi.fn(async () => ({})) };
    const raidStore = new RaidStore();
    const lockdowns = createLockdowns({ guildSettings, raidStore, logger, now: () => clock });
    const guard = createRaidGuard({ guildSettings, moderation, modLog, lockdowns, raidStore, logger, now: () => clock });
    const guild = fakeGuild(channels);
    guild.setIncidentActions = vi.fn(async () => ({}));
    const member = (ageDays, { id = NEW_ID, kickable = true, bot = false, avatar = "abc" } = {}) => ({
      id,
      guild,
      kickable,
      bannable: kickable,
      client: guild.client,
      user: { id, tag: "newbie", bot, avatar, createdTimestamp: clock - ageDays * DAY },
    });
    return { guard, posts, moderation, member, raidStore, guildSettings, guild, advance: (ms) => (clock += ms) };
  }

  it("kicks accounts younger than the minimum, with a reason, and leaves older ones", async () => {
    const t = setup({ minAgeDays: 7, action: "kick" });
    await t.guard.memberJoined(t.member(2));
    expect(t.moderation.kick).toHaveBeenCalledWith(expect.objectContaining({ reason: "Join gate: account is 2 days old (minimum 7)" }));
    await t.guard.memberJoined(t.member(30));
    await t.guard.memberJoined(t.member(0, { bot: true }));
    expect(t.moderation.kick).toHaveBeenCalledTimes(1);
    expect(t.raidStore.list(GUILD_ID)).toEqual([expect.objectContaining({ kind: RaidEvent.FLAGGED, userId: NEW_ID, detail: { reason: "age", ageDays: 2, action: "kicked" } })]);
  });

  it("says who it removed, so the bot doesn't welcome them or announce their leave", async () => {
    const t = setup({ minAgeDays: 7, action: "kick" });
    expect(await t.guard.memberJoined(t.member(2))).toBe(true);
    expect(t.guard.removedByGate(GUILD_ID, NEW_ID)).toBe(true);
    expect(await t.guard.memberJoined(t.member(30, { id: "300000000000000009" }))).toBe(false);
    expect(t.guard.removedByGate(GUILD_ID, "300000000000000009")).toBe(false);
    // A kick that fails doesn't count as removed.
    const f = setup({ minAgeDays: 7, action: "kick" });
    f.moderation.kick.mockRejectedValueOnce(new Error("Missing Permissions"));
    expect(await f.guard.memberJoined(f.member(2))).toBe(false);
    expect(f.guard.removedByGate(GUILD_ID, NEW_ID)).toBe(false);
  });

  it("bans accounts with no profile picture when asked to", async () => {
    const t = setup({ minAgeDays: null, noAvatar: true, action: "ban" });
    await t.guard.memberJoined(t.member(400));
    expect(t.moderation.ban).not.toHaveBeenCalled();
    await t.guard.memberJoined(t.member(400, { avatar: null }));
    expect(t.moderation.ban).toHaveBeenCalledWith(expect.objectContaining({ reason: "Join gate: account has no profile picture" }));
    expect(t.raidStore.list(GUILD_ID)[0].detail).toMatchObject({ reason: "avatar", action: "banned" });
  });

  it("only alerts in alert mode, or when the member can't be removed", async () => {
    const t = setup({ minAgeDays: 7, action: "alert" });
    await t.guard.memberJoined(t.member(1));
    expect(t.moderation.kick).not.toHaveBeenCalled();
    expect(t.posts[0].embed.data.description).toContain("New account joined");
    expect(t.raidStore.list(GUILD_ID)[0].detail.action).toBe("alerted");
    const k = setup({ minAgeDays: 7, action: "kick" });
    await k.guard.memberJoined(k.member(1, { kickable: false }));
    expect(k.posts[0].embed.data.description).toContain("couldn't be removed");
    expect(k.raidStore.list(GUILD_ID)[0].detail.action).toBe("failed");
  });

  it("alerts once when many join within the window", async () => {
    const t = setup({ alertJoins: 3 });
    for (let index = 0; index < 5; index += 1) {
      await t.guard.memberJoined(t.member(400, { id: `30000000000000010${index}` }));
      t.advance(1000);
    }
    expect(t.posts).toHaveLength(1);
    expect(t.posts[0].embed.data.description).toContain("3 members joined in 60 seconds");
    expect(t.raidStore.list(GUILD_ID)[0]).toMatchObject({ kind: RaidEvent.SPIKE, detail: { joins: 3, seconds: 60, actions: [] } });
    // Slow joins never alert.
    const slow = setup({ alertJoins: 3 });
    for (let index = 0; index < 5; index += 1) {
      await slow.guard.memberJoined(slow.member(400));
      slow.advance(40_000);
    }
    expect(slow.posts).toHaveLength(0);
    // A longer window catches them.
    const wide = setup({ alertJoins: 3, windowSeconds: 120 });
    for (let index = 0; index < 3; index += 1) {
      await wide.guard.memberJoined(wide.member(400));
      wide.advance(40_000);
    }
    expect(wide.posts).toHaveLength(1);
  });

  it("locks down, pauses invites and kicks the raid's accounts when set to", async () => {
    const t = setup(
      { alertJoins: 3, autoLockdown: true, lockdownMinutes: 15, pauseInvites: true, pauseHours: 4, kickRaiders: true },
      { channels: [fakeChannel("800000000000000001", { posting: [GUILD_ID] })] },
    );
    for (let index = 0; index < 3; index += 1) {
      await t.guard.memberJoined(t.member(400, { id: `30000000000000010${index}` }));
    }
    expect(t.moderation.kick).toHaveBeenCalledTimes(3);
    expect(t.guildSettings.get(GUILD_ID, Setting.LOCKDOWN)).toMatchObject({ auto: true, by: null, endsAt: 100 * DAY + 15 * 60_000 });
    expect(t.guild.setIncidentActions).toHaveBeenCalledWith({ invitesDisabledUntil: 100 * DAY + 4 * 3600_000, dmsDisabledUntil: null });
    const alert = t.posts.at(-1).embed.data.description;
    expect(alert).toContain("Kicked 3 accounts");
    expect(alert).toContain("Locked 1 channel");
    expect(alert).toContain("Paused invites");
    // Raid mode: the next joiner is kicked too, without another alert.
    const before = t.posts.length;
    t.advance(60_000);
    await t.guard.memberJoined(t.member(400, { id: "300000000000000199" }));
    expect(t.moderation.kick).toHaveBeenCalledTimes(4);
    expect(t.posts).toHaveLength(before);
    expect(t.raidStore.list(GUILD_ID).map((event) => event.kind)).toEqual(
      expect.arrayContaining([RaidEvent.SPIKE, RaidEvent.RAID_KICK, RaidEvent.LOCKDOWN, RaidEvent.INVITES]),
    );
    // After raid mode, joins are normal again.
    t.advance(10 * 60_000);
    await t.guard.memberJoined(t.member(400, { id: "300000000000000200" }));
    expect(t.moderation.kick).toHaveBeenCalledTimes(4);
  });

  it("says when invites couldn't be paused", async () => {
    const t = setup({ alertJoins: 3, pauseInvites: true });
    t.guild.setIncidentActions = vi.fn(async () => {
      throw Object.assign(new Error("Missing Permissions"), { code: 50013 });
    });
    for (let index = 0; index < 3; index += 1) {
      await t.guard.memberJoined(t.member(400, { id: `30000000000000010${index}` }));
    }
    expect(t.posts[0].embed.data.description).toContain("Manage Server");
  });
});
