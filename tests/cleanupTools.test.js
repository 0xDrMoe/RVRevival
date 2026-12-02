import { ChannelType, PermissionFlagsBits } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { createCleanupCommands, MASS_BAN_PREFIX, NUKE_PREFIX, parseUserIds } from "../src/commands/cleanupTools.js";
import { Status } from "../src/logs/actionLog.js";
import { CaseStore } from "../src/moderation/caseStore.js";
import { createChannelRemap, replaceId } from "../src/moderation/channelReset.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { openDatabase } from "../src/storage/database.js";
import { BOT_ID, GUILD_ID, MOD_ID, OWNER_ID, fakeMember } from "./helpers/moderationFakes.js";

const A = "400000000000000001";
const B = "400000000000000002";
const OLD = "500000000000000001";
const NEW = "500000000000000002";

describe("parseUserIds", () => {
  it("finds IDs and mentions once each, whatever separates them", () => {
    expect(parseUserIds(`<@${A}>, ${B}\n${A} nonsense 123`)).toEqual([A, B]);
    expect(parseUserIds("")).toEqual([]);
  });
});

describe("replaceId", () => {
  it("swaps the ID in values, arrays and keys, at any depth", () => {
    expect(replaceId({ x: OLD, list: [OLD, "1"], [OLD]: { y: OLD } }, OLD, NEW)).toEqual({ x: NEW, list: [NEW, "1"], [NEW]: { y: NEW } });
    expect(replaceId("other", OLD, NEW)).toBe("other");
  });
});

describe("createChannelRemap", () => {
  it("moves settings and stored rows to the new channel", async () => {
    const db = openDatabase(":memory:");
    const guildSettings = new GuildSettings(db);
    await guildSettings.set(GUILD_ID, Setting.MOD_LOG_CHANNEL, OLD);
    await guildSettings.set(GUILD_ID, Setting.WELCOME_CHANNEL, "500000000000000009");
    db.prepare("INSERT INTO stickies (guild_id, channel_id, content, message_id, created_by, updated_at) VALUES (?, ?, 'hi', '1', '1', 0)").run(GUILD_ID, OLD);
    const remap = createChannelRemap({ database: db, guildSettings });
    expect(await remap(GUILD_ID, OLD, NEW)).toBe(1);
    expect(guildSettings.get(GUILD_ID, Setting.MOD_LOG_CHANNEL)).toBe(NEW);
    expect(guildSettings.get(GUILD_ID, Setting.WELCOME_CHANNEL)).toBe("500000000000000009");
    expect(db.prepare("SELECT channel_id, message_id FROM stickies").get()).toEqual({ channel_id: NEW, message_id: null });
  });
});

function interaction({ command, options = {}, customId, guild, permissions = [PermissionFlagsBits.BanMembers, PermissionFlagsBits.ManageChannels] }) {
  const member = fakeMember(MOD_ID, { position: 20, permissions });
  return {
    commandName: command,
    customId,
    locale: "en-US",
    guild,
    guildId: GUILD_ID,
    user: member.user,
    member,
    memberPermissions: { has: (bits) => [bits].flat().every((bit) => permissions.includes(bit)) },
    channel: guild.channels.cache.get(OLD),
    inCachedGuild: () => true,
    isButton: () => Boolean(customId),
    options: {
      getString: (name) => options[name] ?? null,
      getInteger: (name) => options[name] ?? null,
      getChannel: (name) => options[name] ?? null,
    },
    reply: vi.fn(async () => {}),
    deferReply: vi.fn(async function () {
      this.deferred = true;
    }),
    editReply: vi.fn(async () => {}),
    update: vi.fn(async function () {
      this.replied = true;
    }),
  };
}

function fakeGuild() {
  const bot = fakeMember(BOT_ID, { position: 50, permissions: [PermissionFlagsBits.BanMembers] });
  const copy = { id: NEW, send: vi.fn(async () => {}), setPosition: vi.fn(async () => {}), delete: vi.fn(async () => {}) };
  const channel = {
    id: OLD,
    name: "memes",
    type: ChannelType.GuildText,
    position: 4,
    permissionsFor: () => ({ has: () => true }),
    clone: vi.fn(async () => copy),
    delete: vi.fn(async () => {}),
  };
  const insider = fakeMember(A, { position: 1 });
  return {
    id: GUILD_ID,
    ownerId: OWNER_ID,
    members: { me: bot, cache: new Map(), fetch: vi.fn(async () => new Map([[A, insider]])) },
    channels: { cache: new Map([[OLD, channel]]) },
    channel,
    copy,
  };
}

const tokenFrom = (call) => call.components[0].components[0].data.custom_id.split(":")[1];

describe("/massban", () => {
  it("asks first, then bans everyone at once and logs one summary", async () => {
    const guild = fakeGuild();
    const moderation = { massBan: vi.fn(async ({ userIds }) => ({ banned: userIds, failed: [], cases: [{ number: 1 }, { number: 2 }] })) };
    const modLog = { post: vi.fn(async () => {}) };
    const [massban] = createCleanupCommands({ guildSettings: new GuildSettings(), moderation, modLog });
    const ask = interaction({ command: "massban", guild, options: { users: `${A} ${B}`, reason: "Raid" } });
    expect((await massban.execute(ask)).status).toBe(Status.SUCCESS);
    expect(moderation.massBan).not.toHaveBeenCalled();
    const token = tokenFrom(ask.editReply.mock.calls[0][0]);

    const go = interaction({ guild, customId: `${MASS_BAN_PREFIX}${token}:go` });
    await massban.componentPrefixes[MASS_BAN_PREFIX].handle(go);
    expect(moderation.massBan).toHaveBeenCalledWith(expect.objectContaining({ userIds: [A, B], reason: "Raid" }));
    expect(modLog.post).toHaveBeenCalledTimes(1);

    // The same button can't run twice.
    const again = interaction({ guild, customId: `${MASS_BAN_PREFIX}${token}:go` });
    expect((await massban.componentPrefixes[MASS_BAN_PREFIX].handle(again)).key).toBe("cleanupExpired");
  });

  it("refuses too many accounts and does nothing on Cancel", async () => {
    const guild = fakeGuild();
    const moderation = { massBan: vi.fn() };
    const [massban] = createCleanupCommands({ guildSettings: new GuildSettings(), moderation });
    const many = Array.from({ length: 201 }, (_, index) => String(400000000000000100n + BigInt(index))).join(" ");
    expect((await massban.execute(interaction({ command: "massban", guild, options: { users: many } }))).key).toBe("massbanTooMany");
    const ask = interaction({ command: "massban", guild, options: { users: A } });
    await massban.execute(ask);
    const cancel = interaction({ guild, customId: `${MASS_BAN_PREFIX}${tokenFrom(ask.editReply.mock.calls[0][0])}:cancel` });
    expect((await massban.componentPrefixes[MASS_BAN_PREFIX].handle(cancel)).key).toBe("cleanupCancelled");
    expect(moderation.massBan).not.toHaveBeenCalled();
  });

  it("refuses without Ban Members", async () => {
    const [massban] = createCleanupCommands({ guildSettings: new GuildSettings(), moderation: {} });
    expect((await massban.execute(interaction({ command: "massban", guild: fakeGuild(), options: { users: A }, permissions: [] }))).status).toBe(Status.REFUSED);
  });
});

describe("/nuke", () => {
  it("clones, moves settings, then deletes the old channel", async () => {
    const guild = fakeGuild();
    const order = [];
    guild.channel.clone.mockImplementation(async () => (order.push("clone"), guild.copy));
    guild.channel.delete.mockImplementation(async () => order.push("delete"));
    const remapChannel = vi.fn(async () => (order.push("remap"), 2));
    const [, nuke] = createCleanupCommands({ guildSettings: new GuildSettings(), moderation: {}, remapChannel });
    const ask = interaction({ command: "nuke", guild });
    await nuke.execute(ask);
    const go = interaction({ guild, customId: `${NUKE_PREFIX}${tokenFrom(ask.reply.mock.calls[0][0])}:go` });
    expect((await nuke.componentPrefixes[NUKE_PREFIX].handle(go)).key).toBe("nukeDone");
    expect(order).toEqual(["clone", "remap", "delete"]);
    expect(remapChannel).toHaveBeenCalledWith(GUILD_ID, OLD, NEW);
    expect(guild.copy.setPosition).toHaveBeenCalledWith(4);
  });

  it("refuses the rules channel", async () => {
    const guild = { ...fakeGuild(), rulesChannelId: OLD };
    const [, nuke] = createCleanupCommands({ guildSettings: new GuildSettings(), moderation: {} });
    expect((await nuke.execute(interaction({ command: "nuke", guild }))).key).toBe("nukeCommunityChannel");
  });

  it("removes the copy again when deleting the old channel fails", async () => {
    const guild = fakeGuild();
    guild.channel.delete.mockRejectedValue(Object.assign(new Error("Missing Permissions"), { code: 50013 }));
    const remapChannel = vi.fn(async () => 0);
    const [, nuke] = createCleanupCommands({ guildSettings: new GuildSettings(), moderation: {}, remapChannel });
    const ask = interaction({ command: "nuke", guild });
    await nuke.execute(ask);
    const go = interaction({ guild, customId: `${NUKE_PREFIX}${tokenFrom(ask.reply.mock.calls[0][0])}:go` });
    expect((await nuke.componentPrefixes[NUKE_PREFIX].handle(go)).status).toBe(Status.FAILED);
    expect(remapChannel).toHaveBeenLastCalledWith(GUILD_ID, NEW, OLD);
    expect(guild.copy.delete).toHaveBeenCalled();
  });
});

describe("CaseStore.listCases by type", () => {
  it("keeps to one action", () => {
    const store = new CaseStore();
    store.createCase({ guildId: GUILD_ID, action: "warn", userId: A, moderatorId: MOD_ID });
    store.createCase({ guildId: GUILD_ID, action: "ban", userId: A, moderatorId: MOD_ID });
    expect(store.listCases(GUILD_ID, A, 20, "warn").map((entry) => entry.action)).toEqual(["warn"]);
    expect(store.listCases(GUILD_ID, A, 20)).toHaveLength(2);
  });
});
