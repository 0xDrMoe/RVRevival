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
    const { command, interaction, channel } = setup({ subcommand: "any", amount: 250 });
    pagedChannel(channel);
    expect(await command.execute(interaction)).toMatchObject({ status: Status.SUCCESS, values: { count: 250 } });
    expect(channel.messages.fetch).toHaveBeenCalledTimes(3);
    expect(channel.bulkDelete.mock.calls.map(([chunk]) => chunk.length)).toEqual([100, 100, 50]);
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
