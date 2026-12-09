import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createChannelToolCommands, isLocked, MAX_SLOWMODE_SECONDS } from "../src/commands/channelTools.js";
import { createMemberToolCommands, roleProblem } from "../src/commands/memberTools.js";
import { Status } from "../src/logs/actionLog.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { discordError, fakeLogger } from "./helpers/fakes.js";
import { openDatabase } from "../src/storage/database.js";
import { ChannelTimerKind, ChannelTimerStore, createChannelTimerScheduler } from "../src/moderation/channelTimers.js";
import { unlockChannel } from "../src/commands/channelTools.js";
import { GUILD_ID, MOD_ID, OWNER_ID, STAFF_ROLE_ID, TARGET_ID, fakeGuild, fakeMember } from "./helpers/moderationFakes.js";

const CHANNEL_ID = "800000000000000001";
const ROLE_ID = "700000000000000005";

// A text channel whose @everyone overwrite can be edited.
function fakeChannel() {
  const deny = new Set();
  const channel = {
    id: CHANNEL_ID,
    send: vi.fn(async () => {}),
    setRateLimitPerUser: vi.fn(async () => {}),
    permissionOverwrites: {
      cache: new Map([[GUILD_ID, { deny: { has: (bit) => deny.has(bit) } }]]),
      edit: vi.fn(async (_id, changes) => {
        if (changes.SendMessages === false) {
          deny.add(PermissionFlagsBits.SendMessages);
        } else {
          deny.delete(PermissionFlagsBits.SendMessages);
        }
      }),
    },
  };
  return channel;
}

function fakeInteraction(guild, { subcommand, channel, options = {}, target, role, roles, permissions = [], roleIds = [], moderator } = {}) {
  const member = moderator ?? fakeMember(MOD_ID, { position: 10, roleIds });
  return {
    locale: "en-US",
    guildId: GUILD_ID,
    guild,
    channel,
    user: member.user,
    member,
    deferred: false,
    replied: false,
    inCachedGuild: () => true,
    memberPermissions: { has: (bit) => permissions.includes(bit) },
    options: {
      getSubcommand: () => subcommand,
      getChannel: () => null,
      getString: (name) => options[name] ?? null,
      getMember: () => target ?? null,
      getUser: () => target?.user,
      getRole: (name) => roles?.[name] ?? role,
    },
    reply: vi.fn(async () => {}),
  };
}

const answerOf = (interaction) => interaction.reply.mock.calls.at(-1)[0].content;

describe("/lock, /unlock and /slowmode", () => {
  let guild;
  let channel;
  let modLog;
  let commands;
  const MANAGE_CHANNELS = [PermissionFlagsBits.ManageChannels];

  beforeEach(() => {
    guild = fakeGuild();
    channel = fakeChannel();
    modLog = { post: vi.fn(async () => {}) };
    commands = new Map(
      createChannelToolCommands({ guildSettings: new GuildSettings(), modLog }).map((command) => [command.name, command]),
    );
  });

  it("locks the channel, posting the notice first, and refuses to lock it twice", async () => {
    const lock = fakeInteraction(guild, { channel, permissions: MANAGE_CHANNELS, options: { reason: "raid" } });
    expect(await commands.get("lock").execute(lock)).toMatchObject({ status: Status.SUCCESS, key: "lockDone" });
    expect(channel.permissionOverwrites.edit).toHaveBeenCalledWith(
      GUILD_ID,
      { SendMessages: false, SendMessagesInThreads: false, CreatePublicThreads: false, CreatePrivateThreads: false },
      { reason: "raid (by user-10)" },
    );
    expect(channel.send.mock.invocationCallOrder[0]).toBeLessThan(channel.permissionOverwrites.edit.mock.invocationCallOrder[0]);
    expect(isLocked(channel, GUILD_ID)).toBe(true);
    expect(modLog.post).toHaveBeenCalledTimes(1);

    const again = fakeInteraction(guild, { channel, permissions: MANAGE_CHANNELS });
    expect(await commands.get("lock").execute(again)).toMatchObject({ status: Status.REFUSED, key: "lockAlready" });
  });

  it("unlocks a locked channel, resetting the permissions", async () => {
    const notLocked = fakeInteraction(guild, { channel, permissions: MANAGE_CHANNELS });
    expect(await commands.get("unlock").execute(notLocked)).toMatchObject({ key: "unlockNotLocked" });

    await commands.get("lock").execute(fakeInteraction(guild, { channel, permissions: MANAGE_CHANNELS }));
    const unlock = fakeInteraction(guild, { channel, permissions: MANAGE_CHANNELS });
    expect(await commands.get("unlock").execute(unlock)).toMatchObject({ status: Status.SUCCESS, key: "unlockDone" });
    expect(channel.permissionOverwrites.edit).toHaveBeenLastCalledWith(
      GUILD_ID,
      { SendMessages: null, SendMessagesInThreads: null, CreatePublicThreads: null, CreatePrivateThreads: null },
      expect.anything(),
    );
    expect(isLocked(channel, GUILD_ID)).toBe(false);
  });

  it("reports a missing bot permission", async () => {
    channel.permissionOverwrites.edit.mockRejectedValue(discordError(50013));
    const lock = fakeInteraction(guild, { channel, permissions: MANAGE_CHANNELS });
    expect(await commands.get("lock").execute(lock)).toMatchObject({ status: Status.FAILED, key: "lockBotMissingPermission" });
  });

  it("refuses members without Manage Channels or the mod role", async () => {
    const lock = fakeInteraction(guild, { channel });
    expect(await commands.get("lock").execute(lock)).toMatchObject({ status: Status.REFUSED, key: "modNoPermission" });
    expect(answerOf(lock)).toContain("Manage Channels");
    expect(channel.permissionOverwrites.edit).not.toHaveBeenCalled();
  });

  it("sets and turns off slowmode, within Discord's limit", async () => {
    const set = fakeInteraction(guild, { channel, permissions: MANAGE_CHANNELS, options: { duration: "30s" } });
    expect(await commands.get("slowmode").execute(set)).toMatchObject({ status: Status.SUCCESS, key: "slowmodeSet" });
    expect(channel.setRateLimitPerUser).toHaveBeenLastCalledWith(30, expect.any(String));

    const off = fakeInteraction(guild, { channel, permissions: MANAGE_CHANNELS, options: { duration: "Off" } });
    expect(await commands.get("slowmode").execute(off)).toMatchObject({ key: "slowmodeOff" });
    expect(channel.setRateLimitPerUser).toHaveBeenLastCalledWith(0, expect.any(String));

    for (const duration of ["7h", "soon"]) {
      const bad = fakeInteraction(guild, { channel, permissions: MANAGE_CHANNELS, options: { duration } });
      expect(await commands.get("slowmode").execute(bad)).toMatchObject({ status: Status.REFUSED, key: "modInvalidDuration" });
    }
    expect(channel.setRateLimitPerUser).toHaveBeenCalledTimes(2);
    expect(MAX_SLOWMODE_SECONDS).toBe(21_600);
  });
});

describe("timed /lock and /slowmode", () => {
  const NOW = 1_700_000_000_000;
  const MANAGE_CHANNELS = [PermissionFlagsBits.ManageChannels];
  let guild;
  let channel;
  let timers;
  let commands;

  beforeEach(() => {
    guild = fakeGuild();
    channel = fakeChannel();
    channel.guild = guild;
    channel.rateLimitPerUser = 5;
    timers = new ChannelTimerStore(openDatabase(":memory:"));
    commands = new Map(
      createChannelToolCommands({ guildSettings: new GuildSettings(), modLog: { post: vi.fn() }, channelTimers: timers, now: () => NOW }).map((command) => [command.name, command]),
    );
  });

  it("locks for a while, moves the end when locked again, and a manual unlock clears it", async () => {
    const lock = fakeInteraction(guild, { channel, permissions: MANAGE_CHANNELS, options: { duration: "30m" } });
    expect(await commands.get("lock").execute(lock)).toMatchObject({ status: Status.SUCCESS, key: "lockDoneUntil" });
    expect(timers.get(CHANNEL_ID, ChannelTimerKind.UNLOCK)).toMatchObject({ dueAt: NOW + 30 * 60_000, moderatorId: MOD_ID });

    const longer = fakeInteraction(guild, { channel, permissions: MANAGE_CHANNELS, options: { duration: "2h" } });
    expect(await commands.get("lock").execute(longer)).toMatchObject({ key: "lockTimerMoved" });
    expect(timers.get(CHANNEL_ID, ChannelTimerKind.UNLOCK).dueAt).toBe(NOW + 2 * 3_600_000);

    await commands.get("unlock").execute(fakeInteraction(guild, { channel, permissions: MANAGE_CHANNELS }));
    expect(timers.get(CHANNEL_ID, ChannelTimerKind.UNLOCK)).toBeUndefined();
  });

  it("refuses lengths under a minute, over 30 days or unreadable", async () => {
    for (const duration of ["10s", "31d", "later"]) {
      const lock = fakeInteraction(guild, { channel, permissions: MANAGE_CHANNELS, options: { duration } });
      expect(await commands.get("lock").execute(lock)).toMatchObject({ status: Status.REFUSED, key: "channelTimerInvalid" });
    }
    expect(channel.permissionOverwrites.edit).not.toHaveBeenCalled();
  });

  it("remembers the slowmode from before the first timed change", async () => {
    const first = fakeInteraction(guild, { channel, permissions: MANAGE_CHANNELS, options: { duration: "1m", for: "1h" } });
    expect(await commands.get("slowmode").execute(first)).toMatchObject({ key: "slowmodeSetUntil" });
    channel.rateLimitPerUser = 60;
    await commands.get("slowmode").execute(fakeInteraction(guild, { channel, permissions: MANAGE_CHANNELS, options: { duration: "2m", for: "2h" } }));
    expect(timers.get(CHANNEL_ID, ChannelTimerKind.SLOWMODE)).toMatchObject({ restore: 5, dueAt: NOW + 2 * 3_600_000 });

    await commands.get("slowmode").execute(fakeInteraction(guild, { channel, permissions: MANAGE_CHANNELS, options: { duration: "off" } }));
    expect(timers.get(CHANNEL_ID, ChannelTimerKind.SLOWMODE)).toBeUndefined();
  });

  it("undoes ended timers once, and forgets channels that are gone", async () => {
    await commands.get("lock").execute(fakeInteraction(guild, { channel, permissions: MANAGE_CHANNELS, options: { duration: "1m" } }));
    timers.set({ guildId: GUILD_ID, channelId: CHANNEL_ID, kind: ChannelTimerKind.SLOWMODE, dueAt: NOW, restore: 5 });
    timers.set({ guildId: GUILD_ID, channelId: "800000000000000099", kind: ChannelTimerKind.UNLOCK, dueAt: NOW });
    const modLog = { post: vi.fn(async (_guild, build) => build()) };
    const client = { user: { id: "1", tag: "Rabble" }, guilds: { cache: new Map([[GUILD_ID, { ...guild, channels: { cache: new Map([[CHANNEL_ID, channel]]) } }]]) } };
    const scheduler = createChannelTimerScheduler({ client, store: timers, unlock: unlockChannel, modLog, logger: fakeLogger(), now: () => NOW + 60_000 });

    await scheduler.sweep();
    expect(isLocked(channel, GUILD_ID)).toBe(false);
    expect(channel.setRateLimitPerUser).toHaveBeenLastCalledWith(5, "Timed slowmode ended");
    expect(modLog.post).toHaveBeenCalledTimes(2);
    expect(timers.due(NOW + 60_000)).toEqual([]);
    await scheduler.sweep();
    expect(modLog.post).toHaveBeenCalledTimes(2);
  });
});

describe("/role and /nick", () => {
  let guild;
  let guildSettings;
  let modLog;
  let commands;
  const MANAGE_ROLES = [PermissionFlagsBits.ManageRoles];
  const role = (overrides = {}) => ({ id: ROLE_ID, position: 5, managed: false, ...overrides });

  // A member whose roles and nickname can be changed.
  const target = (options = {}) => {
    const member = fakeMember(TARGET_ID, { position: 2, ...options });
    member.roles.add = vi.fn(async () => {});
    member.roles.remove = vi.fn(async () => {});
    member.nickname = null;
    member.setNickname = vi.fn(async () => {});
    return member;
  };

  beforeEach(() => {
    guild = fakeGuild();
    guildSettings = new GuildSettings();
    modLog = { post: vi.fn(async () => {}) };
    commands = new Map(createMemberToolCommands({ guildSettings, modLog }).map((command) => [command.name, command]));
  });

  it("gives and takes a role", async () => {
    const member = target();
    const add = fakeInteraction(guild, { subcommand: "add", target: member, role: role(), permissions: MANAGE_ROLES });
    expect(await commands.get("role").execute(add)).toMatchObject({ status: Status.SUCCESS, key: "roleAdded" });
    expect(member.roles.add).toHaveBeenCalledWith(ROLE_ID, "No reason given (by user-10)");
    expect(modLog.post).toHaveBeenCalledTimes(1);

    const holder = target({ roleIds: [ROLE_ID] });
    const remove = fakeInteraction(guild, { subcommand: "remove", target: holder, role: role(), permissions: MANAGE_ROLES });
    expect(await commands.get("role").execute(remove)).toMatchObject({ status: Status.SUCCESS, key: "roleRemoved" });
    expect(holder.roles.remove).toHaveBeenCalled();
  });

  it("refuses roles the member already has, or doesn't have", async () => {
    const holder = target({ roleIds: [ROLE_ID] });
    const add = fakeInteraction(guild, { subcommand: "add", target: holder, role: role(), permissions: MANAGE_ROLES });
    expect(await commands.get("role").execute(add)).toMatchObject({ key: "roleAlreadyHas" });
    const remove = fakeInteraction(guild, { subcommand: "remove", target: target(), role: role(), permissions: MANAGE_ROLES });
    expect(await commands.get("role").execute(remove)).toMatchObject({ key: "roleNotHas" });
  });

  describe("/role change", () => {
    const OLD_ROLE_ID = "700000000000000006";
    const change = (member, overrides = {}) =>
      fakeInteraction(guild, {
        subcommand: "change",
        target: member,
        roles: { add: role(), remove: role({ id: OLD_ROLE_ID }) },
        permissions: MANAGE_ROLES,
        ...overrides,
      });

    it("gives one role and takes the other, with one mod-log entry", async () => {
      const member = target({ roleIds: [OLD_ROLE_ID] });
      const outcome = await commands.get("role").execute(change(member, { options: { reason: "Passed trial" } }));
      expect(outcome).toMatchObject({ status: Status.SUCCESS, key: "roleChanged" });
      expect(member.roles.add).toHaveBeenCalledWith(ROLE_ID, expect.stringContaining("Passed trial"));
      expect(member.roles.remove).toHaveBeenCalledWith(OLD_ROLE_ID, expect.stringContaining("Passed trial"));
      expect(modLog.post).toHaveBeenCalledTimes(1);
    });

    it("does the half that's left, and refuses when there's nothing to do", async () => {
      const fresh = target();
      expect(await commands.get("role").execute(change(fresh))).toMatchObject({ key: "roleChangedOnlyAdded" });
      expect(fresh.roles.remove).not.toHaveBeenCalled();
      const both = target({ roleIds: [ROLE_ID, OLD_ROLE_ID] });
      expect(await commands.get("role").execute(change(both))).toMatchObject({ key: "roleChangedOnlyRemoved" });
      expect(both.roles.add).not.toHaveBeenCalled();
      const done = target({ roleIds: [ROLE_ID] });
      expect(await commands.get("role").execute(change(done))).toMatchObject({ status: Status.REFUSED, key: "roleChangeNothing" });
    });

    it("refuses the same role twice and roles nobody may hand out", async () => {
      const member = target({ roleIds: [OLD_ROLE_ID] });
      const same = change(member, { roles: { add: role(), remove: role() } });
      expect(await commands.get("role").execute(same)).toMatchObject({ key: "roleTwoDifferent" });
      const managed = change(member, { roles: { add: role(), remove: role({ id: OLD_ROLE_ID, managed: true }) } });
      expect(await commands.get("role").execute(managed)).toMatchObject({ key: "roleManaged" });
      const high = change(member, { roles: { add: role({ position: 10 }), remove: role({ id: OLD_ROLE_ID }) } });
      expect(await commands.get("role").execute(high)).toMatchObject({ key: "roleAboveYou" });
      const everyone = change(member, { roles: { add: role({ id: GUILD_ID }), remove: role({ id: OLD_ROLE_ID }) } });
      expect(await commands.get("role").execute(everyone)).toMatchObject({ key: "roleEveryone" });
      expect(await commands.get("role").execute(change(member, { permissions: [] }))).toMatchObject({ key: "modNoPermission" });
      expect(member.roles.add).not.toHaveBeenCalled();
    });

    it("takes the new role back when the old one can't be removed", async () => {
      const member = target({ roleIds: [OLD_ROLE_ID] });
      member.roles.remove = vi.fn(async (roleId) => {
        if (roleId === OLD_ROLE_ID) {
          throw discordError(50013);
        }
      });
      expect(await commands.get("role").execute(change(member))).toMatchObject({ status: Status.FAILED, key: "roleBotMissingPermission" });
      expect(member.roles.remove).toHaveBeenLastCalledWith(ROLE_ID, expect.any(String));
      expect(modLog.post).not.toHaveBeenCalled();
    });
  });

  it("hands /role in to the mass role command", async () => {
    const massRole = { roleIn: vi.fn(async () => "asked") };
    const withMass = new Map(createMemberToolCommands({ guildSettings, modLog, massRole }).map((command) => [command.name, command]));
    const interaction = fakeInteraction(guild, { subcommand: "in", permissions: MANAGE_ROLES });
    expect(await withMass.get("role").execute(interaction)).toBe("asked");
    expect(massRole.roleIn).toHaveBeenCalledWith(interaction);
    const data = withMass.get("role").data;
    expect(data.options.slice(0, 4).map((option) => option.name)).toEqual(["add", "remove", "change", "in"]);
    // Discord allows 25 subcommands.
    expect(data.options.length).toBeLessThanOrEqual(25);
    expect(data.options[3].options.map((option) => option.name)).toEqual(["in-role", "role", "action"]);
  });

  it("only lets the owner or an administrator give a role with admin or moderator permissions", async () => {
    const powerful = () => role({ permissions: new PermissionsBitField([PermissionFlagsBits.KickMembers]) });
    const give = (options) => fakeInteraction(guild, { subcommand: "add", target: target(), role: powerful(), permissions: MANAGE_ROLES, ...options });
    expect(await commands.get("role").execute(give())).toMatchObject({ status: Status.REFUSED, key: "roleDangerous" });
    const admin = fakeMember(MOD_ID, { position: 10, permissions: [PermissionFlagsBits.Administrator] });
    expect(await commands.get("role").execute(give({ moderator: admin }))).toMatchObject({ key: "roleAdded" });
    const owner = fakeMember(OWNER_ID, { position: 10 });
    expect(await commands.get("role").execute(give({ moderator: owner }))).toMatchObject({ key: "roleAdded" });

    // Taking one away is fine for any moderator.
    const holder = target({ roleIds: [ROLE_ID] });
    const take = fakeInteraction(guild, { subcommand: "remove", target: holder, role: powerful(), permissions: MANAGE_ROLES });
    expect(await commands.get("role").execute(take)).toMatchObject({ key: "roleRemoved" });

    // /role change: refused as the role to give, fine as the role to take.
    const swapIn = fakeInteraction(guild, { subcommand: "change", target: target(), roles: { add: powerful(), remove: role({ id: "700000000000000006" }) }, permissions: MANAGE_ROLES });
    expect(await commands.get("role").execute(swapIn)).toMatchObject({ key: "roleDangerous" });
    const demoted = target({ roleIds: [ROLE_ID] });
    const swapOut = fakeInteraction(guild, { subcommand: "change", target: demoted, roles: { add: role({ id: "700000000000000006" }), remove: powerful() }, permissions: MANAGE_ROLES });
    expect(await commands.get("role").execute(swapOut)).toMatchObject({ key: "roleChanged" });
  });

  it("lets moderators give themselves a role below their own", async () => {
    const moderator = target();
    moderator.id = MOD_ID;
    const interaction = fakeInteraction(guild, {
      subcommand: "add",
      target: moderator,
      moderator: fakeMember(MOD_ID, { position: 10 }),
      role: role(),
      permissions: MANAGE_ROLES,
    });
    expect(await commands.get("role").execute(interaction)).toMatchObject({ status: Status.SUCCESS });
  });

  it("refuses roles at or above the moderator or the bot, managed roles and @everyone", () => {
    const moderator = fakeMember(MOD_ID, { position: 10 });
    const bot = fakeMember("1", { position: 20 });
    const check = (overrides, by = moderator) => roleProblem({ role: role(overrides), moderator: by, bot, guild });
    expect(check({})).toBeUndefined();
    expect(check({ id: GUILD_ID })).toBe("roleEveryone");
    expect(check({ managed: true })).toBe("roleManaged");
    expect(check({ position: 10 })).toBe("roleAboveYou");
    expect(check({ position: 25 }, fakeMember(OWNER_ID, { position: 1 }))).toBe("roleAboveBot");
  });

  it("lets the mod role use /role without Manage Roles", async () => {
    await guildSettings.set(GUILD_ID, Setting.MOD_ROLES, STAFF_ROLE_ID);
    const member = target();
    const interaction = fakeInteraction(guild, { subcommand: "add", target: member, role: role(), roleIds: [STAFF_ROLE_ID] });
    expect(await commands.get("role").execute(interaction)).toMatchObject({ status: Status.SUCCESS });
  });

  it("sets and resets a nickname", async () => {
    const member = target();
    const set = fakeInteraction(guild, {
      target: member,
      options: { nickname: " Rumbler " },
      permissions: [PermissionFlagsBits.ManageNicknames],
    });
    expect(await commands.get("nick").execute(set)).toMatchObject({ status: Status.SUCCESS, key: "nickSet" });
    expect(member.setNickname).toHaveBeenCalledWith("Rumbler", expect.any(String));

    const reset = fakeInteraction(guild, { target: member, permissions: [PermissionFlagsBits.ManageNicknames] });
    expect(await commands.get("nick").execute(reset)).toMatchObject({ key: "nickReset" });
    expect(member.setNickname).toHaveBeenLastCalledWith(null, expect.any(String));
  });

  it("refuses renaming someone at or above the moderator", async () => {
    const member = target({ position: 10 });
    const interaction = fakeInteraction(guild, { target: member, permissions: [PermissionFlagsBits.ManageNicknames] });
    expect(await commands.get("nick").execute(interaction)).toMatchObject({ status: Status.REFUSED, key: "modTargetHigher" });
    expect(member.setNickname).not.toHaveBeenCalled();
  });
});
