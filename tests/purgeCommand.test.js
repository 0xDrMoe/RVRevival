import { Collection, PermissionFlagsBits } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { buildPurgeCommandData, createPurgeCommand, findDuplicates, parseMessageReference, pickMessagesToPurge, PURGE_SUBCOMMANDS } from "../src/commands/purge.js";
import { Status } from "../src/logs/actionLog.js";
import { RecentIds } from "../src/logs/recentIds.js";
import { deletedMessagesPage } from "../src/transcripts/deletedPage.js";
import { GuildSettings } from "../src/settings/guildSettings.js";
import { usePlanStore } from "../src/plans/plans.js";
import { GUILD_ID, MOD_ID, TARGET_ID, fakeMember } from "./helpers/moderationFakes.js";

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;

function message(id, { authorId = TARGET_ID, ageMs = 1000, pinned = false, content = `message ${id}` } = {}) {
  return {
    id,
    pinned,
    content,
    createdTimestamp: NOW - ageMs,
    author: { id: authorId, tag: `user-${authorId.slice(-2)}` },
    attachments: new Map(),
  };
}

describe("pickMessagesToPurge", () => {
  const messages = [
    message("1"),
    message("2", { pinned: true }),
    message("3", { authorId: MOD_ID }),
    message("4", { ageMs: 15 * DAY }),
    message("5"),
    message("6"),
  ];

  it("skips pinned and old messages and stops at the amount", () => {
    expect(pickMessagesToPurge(messages, { amount: 3, now: NOW }).map((entry) => entry.id)).toEqual(["1", "3", "5"]);
  });

  it("can keep to one member", () => {
    expect(pickMessagesToPurge(messages, { subcommand: "user", amount: 10, userId: MOD_ID, now: NOW }).map((entry) => entry.id)).toEqual(["3"]);
  });
});

describe("purge kinds", () => {
  const kinds = [
    { ...message("1"), author: { id: "1", bot: true } },
    message("2", { content: "see https://example.com" }),
    message("3", { content: "join discord.gg/abc" }),
    { ...message("4"), attachments: new Map([["a", { name: "notes.txt", contentType: "text/plain" }]]) },
    { ...message("5"), embeds: [{}] },
    { ...message("6", { content: "hi <@1>" }), mentions: { users: new Map([["1", {}]]), roles: new Map(), everyone: false } },
    message("7", { content: "Free NITRO here" }),
    { ...message("8", { content: "" }), attachments: new Map([["b", { name: "cat.PNG" }]]) },
  ];
  const ids = (subcommand, options) => pickMessagesToPurge(kinds, { subcommand, amount: 10, now: NOW, ...options }).map((entry) => entry.id);

  it("keeps to one kind of message", () => {
    expect(ids("bots")).toEqual(["1"]);
    expect(ids("humans")).not.toContain("1");
    expect(ids("links")).toEqual(["2"]);
    expect(ids("invites")).toEqual(["3"]);
    expect(ids("images")).toEqual(["8"]);
    expect(ids("files")).toEqual(["4", "8"]);
    expect(ids("embeds")).toEqual(["5"]);
    expect(ids("mentions")).toEqual(["6"]);
    expect(ids("text")).toEqual(["1", "2", "3", "6", "7"]);
  });

  it("matches text in any case, and adds up with a member", () => {
    expect(ids("match", { text: "free nitro" })).toEqual(["7"]);
    expect(ids("startswith", { text: "join" })).toEqual(["3"]);
    expect(ids("endswith", { text: "HERE" })).toEqual(["7"]);
    expect(ids("not", { text: "message" })).toEqual(["2", "3", "6", "7", "8"]);
    expect(ids("links", { userId: "1" })).toEqual([]);
  });

  it("finds repeats from the same person, keeping the first copy", () => {
    const spam = [
      message("9", { content: "BUY NOW" }),
      message("8", { content: "buy  now" }),
      message("7", { content: "buy now", authorId: MOD_ID }),
      message("6", { content: "hello" }),
      message("5", { content: "buy now" }),
    ];
    expect(findDuplicates(spam).map((entry) => entry.id)).toEqual(["9", "8"]);
    expect(pickMessagesToPurge(spam, { subcommand: "duplicates", now: NOW }).map((entry) => entry.id)).toEqual(["9", "8"]);
  });
});

describe("parseMessageReference", () => {
  const CHANNEL = "800000000000000001";
  it("takes an ID or a link to this channel", () => {
    expect(parseMessageReference(" 900000000000000001 ", CHANNEL)).toBe("900000000000000001");
    expect(parseMessageReference(`https://discord.com/channels/${GUILD_ID}/${CHANNEL}/900000000000000002`, CHANNEL)).toBe("900000000000000002");
    expect(parseMessageReference(`https://discord.com/channels/${GUILD_ID}/800000000000000009/900000000000000002`, CHANNEL)).toBeNull();
    expect(parseMessageReference("hello", CHANNEL)).toBeNull();
  });
});

describe("/purge command data", () => {
  it("has a subcommand for every kind, each with a description", () => {
    const data = buildPurgeCommandData();
    expect(data.options.map((option) => option.name)).toEqual([...PURGE_SUBCOMMANDS]);
    expect(data.options.length).toBeLessThanOrEqual(25);
    expect(data.options.every((option) => option.description.length > 0 && option.description.length <= 100)).toBe(true);
  });
});

describe("deletedMessagesPage", () => {
  it("shows the messages oldest first as a page", () => {
    const page = deletedMessagesPage({ channel: { id: "1", name: "general" }, messages: [message("2", { ageMs: 1000 }), message("1", { ageMs: 5000 })], title: "Messages purged" });
    expect(page).toMatch(/^<!doctype html>/);
    expect(page).toContain("#general");
    expect(page.indexOf("message 1")).toBeLessThan(page.indexOf("message 2"));
  });
});

describe("/purge", () => {
  function setup({ permissions = [PermissionFlagsBits.ManageMessages], member, strings = {}, subcommand = "any", amount = 10 } = {}) {
    const fetched = [message("1"), message("2", { pinned: true }), message("3")];
    const channel = {
      id: "800000000000000001",
      isTextBased: () => true,
      messages: { fetch: vi.fn(async () => new Collection(fetched.map((entry) => [entry.id, entry]))) },
      bulkDelete: vi.fn(async (chosen) => new Collection(chosen.map((entry) => [entry.id, entry]))),
    };
    const modLog = { post: vi.fn(async (guild, build) => build({ canAttach: true })) };
    const botDeletions = new RecentIds();
    const command = createPurgeCommand({ guildSettings: new GuildSettings(), modLog, botDeletions, now: () => NOW });
    const moderator = fakeMember(MOD_ID);
    const interaction = {
      locale: "en-US",
      guildId: GUILD_ID,
      guild: { id: GUILD_ID },
      channel,
      user: moderator.user,
      member: moderator,
      deferred: false,
      inCachedGuild: () => true,
      memberPermissions: { has: (bit) => permissions.includes(bit) },
      options: { getSubcommand: () => subcommand, getInteger: () => amount, getUser: () => member ?? null, getString: (name) => strings[name] ?? null },
      reply: vi.fn(async () => {}),
      deferReply: vi.fn(async () => {
        interaction.deferred = true;
      }),
      editReply: vi.fn(async () => {}),
    };
    return { command, interaction, channel, modLog, botDeletions };
  }

  it("deletes unpinned messages, logs a transcript and skips them in the server log", async () => {
    const { command, interaction, channel, modLog, botDeletions } = setup();
    const outcome = await command.execute(interaction);

    expect(channel.bulkDelete.mock.calls[0][0].map((entry) => entry.id)).toEqual(["1", "3"]);
    expect(outcome).toMatchObject({ status: Status.SUCCESS, key: "purgeDone", values: { count: 2 } });
    expect(interaction.editReply).toHaveBeenCalledWith({ content: "Deleted 2 messages." });
    expect(botDeletions.has("1")).toBe(true);
    const built = await modLog.post.mock.results[0].value;
    expect(built.embed.toJSON().description).toContain("Purged 2 messages");
    expect(built.files).toHaveLength(1);
    expect(built.files[0].name).toMatch(/\.html$/);
  });

  it("refuses without Manage Messages", async () => {
    const { command, interaction, channel } = setup({ permissions: [] });
    expect(await command.execute(interaction)).toMatchObject({ status: Status.REFUSED, key: "modNoPermission" });
    expect(channel.bulkDelete).not.toHaveBeenCalled();
  });

  it("says when there's nothing to delete", async () => {
    const { command, interaction } = setup({ subcommand: "user", member: { id: "300000000000000077" } });
    expect(await command.execute(interaction)).toMatchObject({ status: Status.REFUSED, key: "purgeNothingMatched" });
  });

  // Pages of 100 messages, newest first, with IDs counting down from 2000.
  function pagedChannel(channel, content = () => "plain") {
    channel.messages.fetch = vi.fn(async ({ before }) => {
      const top = before ? Number(before) - 1 : 2000;
      return new Collection(Array.from({ length: 100 }, (_, index) => {
        const id = String(top - index);
        return [id, message(id, { content: content(id) })];
      }));
    });
  }

  it("searches up to 1,000 messages for a kind, and logs the kind", async () => {
    const { command, interaction, channel, modLog } = setup({ subcommand: "links", amount: null });
    pagedChannel(channel, (id) => (id === "1450" ? "https://x.test" : "plain"));
    expect(await command.execute(interaction)).toMatchObject({ status: Status.SUCCESS, values: { count: 1 } });
    expect(channel.messages.fetch).toHaveBeenCalledTimes(10);
    const built = await modLog.post.mock.results[0].value;
    expect(built.embed.toJSON().description).toContain("Kind: With links");
  });

  it("deletes up to the server plan's limit at once", async () => {
    const { command, interaction, channel } = setup({ subcommand: "any", amount: 250 });
    pagedChannel(channel);
    expect(await command.execute(interaction)).toMatchObject({ status: Status.REFUSED, key: "purgeTooMany", values: { max: 100 } });
    expect(channel.bulkDelete).not.toHaveBeenCalled();
  });

  it("stops reading once it has enough, and deletes in batches of 100", async () => {
    usePlanStore({ plan: () => "pro" });
    const { command, interaction, channel } = setup({ subcommand: "any", amount: 150 });
    pagedChannel(channel);
    expect(await command.execute(interaction)).toMatchObject({ status: Status.SUCCESS, values: { count: 150 } });
    expect(channel.messages.fetch).toHaveBeenCalledTimes(2);
    expect(channel.bulkDelete.mock.calls.map(([chunk]) => chunk.length)).toEqual([100, 50]);
  });

  it("deletes only messages after one, or between two, keeping those", async () => {
    // Test IDs are small numbers; a zero-padded ID sorts the same way.
    const after = setup({ subcommand: "after", amount: null, strings: { message: "000000000000001990" } });
    pagedChannel(after.channel);
    expect(await after.command.execute(after.interaction)).toMatchObject({ values: { count: 10 } });
    expect(after.channel.bulkDelete.mock.calls[0][0].map((entry) => entry.id)).toEqual(Array.from({ length: 10 }, (_, index) => String(2000 - index)));

    const between = setup({ subcommand: "between", amount: null });
    pagedChannel(between.channel);
    between.interaction.options.getString = (name) => (name === "start" ? "000000000000001994" : "000000000000001990");
    expect(await between.command.execute(between.interaction)).toMatchObject({ values: { count: 3 } });
    expect(between.channel.messages.fetch.mock.calls[0][0]).toMatchObject({ before: "000000000000001994" });
    expect(between.channel.bulkDelete.mock.calls[0][0].map((entry) => entry.id)).toEqual(["1993", "1992", "1991"]);
  });

  it("refuses a link to another channel", async () => {
    const { command, interaction, channel } = setup({ subcommand: "after", strings: { message: `https://discord.com/channels/${GUILD_ID}/800000000000000009/900000000000000002` } });
    expect(await command.execute(interaction)).toMatchObject({ status: Status.REFUSED, key: "purgeBadMessage" });
    expect(channel.messages.fetch).not.toHaveBeenCalled();
  });

  it("removes reactions without deleting anything", async () => {
    const { command, interaction, channel, modLog } = setup({ subcommand: "reactions", amount: null });
    const removeAll = vi.fn(async () => {});
    const withReactions = (id, size) => ({ ...message(id), reactions: { cache: { size }, removeAll } });
    channel.messages.fetch = vi.fn(async () => new Collection([["1", withReactions("1", 2)], ["2", withReactions("2", 0)], ["3", withReactions("3", 1)]]));
    expect(await command.execute(interaction)).toMatchObject({ status: Status.SUCCESS, key: "purgeReactionsDone", values: { count: 2 } });
    expect(removeAll).toHaveBeenCalledTimes(2);
    expect(channel.bulkDelete).not.toHaveBeenCalled();
    const built = await modLog.post.mock.results[0].value;
    expect(built.embed.toJSON().description).toContain("Removed reactions from 2 messages");
  });

  it("reports missing permissions", async () => {
    const { command, interaction, channel } = setup();
    channel.bulkDelete.mockRejectedValue(Object.assign(new Error("Missing Permissions"), { code: 50013 }));
    expect(await command.execute(interaction)).toMatchObject({ status: Status.FAILED, key: "purgeBotMissingPermission" });
  });
});

describe("/purge everywhere", () => {
  const VIEW = PermissionFlagsBits.ViewChannel;
  const CLEAN = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages];
  const has = (granted) => ({ has: (wanted) => [wanted].flat().every((bit) => granted.includes(bit)) });
  const target = { id: TARGET_ID };

  // A channel the bot may clean (`bot`) and the moderator may see (`mod`).
  function channelOf(id, { bot = CLEAN, mod = [VIEW] } = {}) {
    return {
      id,
      name: `channel-${id.slice(-1)}`,
      permissionsFor: (member) => has(member.id === MOD_ID ? mod : bot),
      bulkDelete: vi.fn(async (chosen) => new Collection(chosen.map((entry) => [entry.id, entry]))),
    };
  }
  const inChannel = (channel, id, options) => ({ ...message(id, options), channelId: channel.id, channel });

  function setup({ messages = [], indexing = false, recentFrom, amount = null, permissions = [PermissionFlagsBits.ManageMessages] } = {}) {
    const messageSearch = { recentFrom: vi.fn(recentFrom ?? (async () => ({ messages, indexing }))) };
    const modLog = { post: vi.fn(async (guild, build) => build({ canAttach: true })) };
    const botDeletions = new RecentIds();
    const command = createPurgeCommand({ guildSettings: new GuildSettings(), modLog, botDeletions, messageSearch, now: () => NOW });
    const moderator = fakeMember(MOD_ID);
    const interaction = {
      locale: "en-US",
      guildId: GUILD_ID,
      guild: { id: GUILD_ID, members: { me: { id: "bot" } } },
      // Run from a place without messages of its own: the channel doesn't matter here.
      channel: null,
      user: moderator.user,
      member: moderator,
      deferred: false,
      inCachedGuild: () => true,
      memberPermissions: { has: (bit) => permissions.includes(bit) },
      options: { getSubcommand: () => "everywhere", getInteger: () => amount, getUser: () => target, getString: () => null },
      reply: vi.fn(async () => {}),
      deferReply: vi.fn(async () => {
        interaction.deferred = true;
      }),
      editReply: vi.fn(async () => {}),
    };
    return { command, interaction, messageSearch, modLog, botDeletions };
  }
  const lastReply = (interaction) => (interaction.editReply.mock.calls.at(-1) ?? interaction.reply.mock.calls.at(-1))[0].content;

  it("deletes the member's messages channel by channel and logs a transcript for each", async () => {
    const general = channelOf("800000000000000001");
    const media = channelOf("800000000000000002");
    const messages = [inChannel(general, "1"), inChannel(media, "2"), inChannel(general, "3"), inChannel(general, "4", { pinned: true }), inChannel(general, "5", { authorId: MOD_ID })];
    const { command, interaction, messageSearch, modLog, botDeletions } = setup({ messages });
    const outcome = await command.execute(interaction);

    expect(messageSearch.recentFrom).toHaveBeenCalledWith(interaction.guild, TARGET_ID, { amount: 100, newerThan: NOW - (14 * DAY - 60_000) });
    expect(general.bulkDelete.mock.calls[0][0].map((entry) => entry.id)).toEqual(["1", "3"]);
    expect(general.bulkDelete.mock.calls[0][1]).toBe(true);
    expect(media.bulkDelete.mock.calls[0][0].map((entry) => entry.id)).toEqual(["2"]);
    expect(outcome).toMatchObject({ status: Status.SUCCESS, key: "purgeEverywhereDone", values: { count: 3, channels: 2 } });
    expect(lastReply(interaction)).toBe(`Deleted 3 messages from <@${TARGET_ID}> in 2 channels.`);
    expect(["1", "2", "3"].every((id) => botDeletions.has(id))).toBe(true);
    expect(botDeletions.has("4")).toBe(false);

    const built = await modLog.post.mock.results[0].value;
    expect(built.embed.toJSON().description).toBe(`**Purged 3 messages** from <@${TARGET_ID}> in 2 channels\n<#${general.id}>: 2\n<#${media.id}>: 1`);
    expect(built.embed.toJSON().footer.text).toBe(`Moderator ID ${MOD_ID} · User ID ${TARGET_ID}`);
    expect(built.files.map((file) => file.name)).toEqual([`purge-${general.id}.html`, `purge-${media.id}.html`]);
  });

  it("leaves channels alone that the moderator can't see or the bot can't clean", async () => {
    const open = channelOf("800000000000000001");
    const staffOnly = channelOf("800000000000000002", { mod: [] });
    const readOnly = channelOf("800000000000000003", { bot: [VIEW, PermissionFlagsBits.ReadMessageHistory] });
    const gone = { ...message("9"), channelId: "800000000000000004", channel: null };
    const { command, interaction } = setup({ messages: [inChannel(open, "1"), inChannel(staffOnly, "2"), inChannel(readOnly, "3"), gone] });
    const outcome = await command.execute(interaction);
    expect(staffOnly.bulkDelete).not.toHaveBeenCalled();
    expect(readOnly.bulkDelete).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ status: Status.SUCCESS, key: "purgeEverywhereDoneSkipped", values: { count: 1, channels: 1, skipped: 3 } });
    expect(lastReply(interaction)).toContain("Skipped 3 channels");

    const none = setup({ messages: [inChannel(staffOnly, "2")] });
    expect(await none.command.execute(none.interaction)).toMatchObject({ status: Status.REFUSED, key: "purgeEverywhereNoAccess" });
    expect(none.modLog.post).not.toHaveBeenCalled();
  });

  it("carries on when one channel refuses, and logs what was deleted", async () => {
    const refusing = channelOf("800000000000000001");
    refusing.bulkDelete.mockRejectedValue(Object.assign(new Error("Missing Permissions"), { code: 50013 }));
    const fine = channelOf("800000000000000002");
    const { command, interaction, modLog } = setup({ messages: [inChannel(refusing, "1"), inChannel(fine, "2")] });
    expect(await command.execute(interaction)).toMatchObject({ key: "purgeEverywhereDoneSkipped", values: { count: 1, skipped: 1 } });
    expect((await modLog.post.mock.results[0].value).embed.toJSON().description).toContain("Purged 1 message** from");
  });

  it("logs what was deleted before passing an unexpected failure on", async () => {
    const fine = channelOf("800000000000000001");
    const broken = channelOf("800000000000000002");
    broken.bulkDelete.mockRejectedValue(new Error("Discord is down"));
    const { command, interaction, modLog } = setup({ messages: [inChannel(fine, "1"), inChannel(broken, "2")] });
    await expect(command.execute(interaction)).rejects.toThrow("Discord is down");
    expect(modLog.post).toHaveBeenCalledTimes(1);
  });

  it("only counts messages Discord really deleted", async () => {
    const channel = channelOf("800000000000000001");
    channel.bulkDelete.mockImplementation(async (chosen) => new Collection(chosen.slice(0, 1).map((entry) => [entry.id, entry])));
    const { command, interaction } = setup({ messages: [inChannel(channel, "1"), inChannel(channel, "2")] });
    expect(await command.execute(interaction)).toMatchObject({ key: "purgeEverywhereDone", values: { count: 1, channels: 1 } });
  });

  it("deletes in batches of 100, and lists at most ten transcripts", async () => {
    const big = channelOf("800000000000000099");
    const small = Array.from({ length: 11 }, (_, index) => channelOf(`8000000000000001${String(index).padStart(2, "0")}`));
    const messages = [
      ...Array.from({ length: 150 }, (_, index) => inChannel(big, `b${index}`)),
      ...small.map((channel, index) => inChannel(channel, `s${index}`)),
    ];
    const { command, interaction, modLog } = setup({ messages, amount: 200 });
    usePlanStore({ plan: () => "pro" });
    expect(await command.execute(interaction)).toMatchObject({ key: "purgeEverywhereDone", values: { count: 161, channels: 12 } });
    expect(big.bulkDelete.mock.calls.map(([chosen]) => chosen.length)).toEqual([100, 50]);
    const built = await modLog.post.mock.results[0].value;
    expect(built.files).toHaveLength(10);
    // The channel with the most messages comes first.
    expect(built.files[0].name).toBe(`purge-${big.id}.html`);
    expect(built.embed.toJSON().description).toContain("Transcripts are attached for the 10 channels with the most messages.");
  });

  it("says when there is nothing, when Discord is indexing, slow or refuses", async () => {
    const nothing = setup();
    expect(await nothing.command.execute(nothing.interaction)).toMatchObject({ status: Status.REFUSED, key: "purgeEverywhereNothing" });
    expect(lastReply(nothing.interaction)).toContain(`<@${TARGET_ID}> has no messages from the last 14 days`);

    const indexing = setup({ indexing: true });
    expect(await indexing.command.execute(indexing.interaction)).toMatchObject({ status: Status.FAILED, key: "purgeEverywhereIndexing" });

    const slow = setup({ recentFrom: async () => Promise.reject(Object.assign(new Error("timed out"), { name: "TimeoutError" })) });
    expect(await slow.command.execute(slow.interaction)).toMatchObject({ status: Status.FAILED, key: "purgeEverywhereSlow" });

    const refused = setup({ recentFrom: async () => Promise.reject(Object.assign(new Error("Missing Access"), { code: 50001 })) });
    expect(await refused.command.execute(refused.interaction)).toMatchObject({ status: Status.FAILED, key: "purgeEverywhereBotMissingPermission" });
  });

  it("needs Manage Messages, and keeps to the server plan's limit", async () => {
    const noPermission = setup({ permissions: [] });
    expect(await noPermission.command.execute(noPermission.interaction)).toMatchObject({ status: Status.REFUSED, key: "modNoPermission" });
    expect(noPermission.messageSearch.recentFrom).not.toHaveBeenCalled();

    const tooMany = setup({ amount: 500 });
    expect(await tooMany.command.execute(tooMany.interaction)).toMatchObject({ status: Status.REFUSED, key: "purgeTooMany" });
    expect(tooMany.messageSearch.recentFrom).not.toHaveBeenCalled();
  });
});
