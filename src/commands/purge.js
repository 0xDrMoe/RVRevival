// The /purge command: delete recent messages in the current channel, the way
// Dyno and other popular bots do, with one subcommand per kind of clean-up.
//
//   /purge any amount:50                 the last 50 messages
//   /purge user member:@someone          that member's messages
//   /purge bots | humans | links | invites | images | files | embeds | mentions | text
//                                        only messages of that kind
//   /purge match | not | startswith | endswith text:free
//                                        by their text (any case)
//   /purge after message:<ID or link>    everything sent after a message
//   /purge before message:<ID or link>   messages sent before a message
//   /purge between start:<…> end:<…>     everything between two messages
//   /purge duplicates                    repeated messages (the first copy stays)
//   /purge reactions                     removes the reactions, keeps the messages
//   /purge everywhere member:@someone    that member's newest messages in every
//                                        channel at once (found with Discord's
//                                        message search)
//
// Every kind but `any` takes an optional `amount` (default 100; `after` and
// `between` default to everything, up to 500) and an optional `member`. Filtered purges look through up to the last 1,000
// messages. Pinned messages are always kept, and Discord can only bulk-delete
// messages from the last 14 days. The mod-log channel gets an entry with a
// transcript of what was deleted. Needs Manage Messages (or the staff role),
// and the bot needs Manage Messages and Read Message History in the channel.

import {
  AttachmentBuilder,
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { ceilingFor } from "../dashboard/public/planLimits.js";
import { limitOf, limitValues } from "../plans/plans.js";
import { authorOf, result, Status } from "../logs/actionLog.js";
import { deletedMessagesPage } from "../transcripts/deletedPage.js";
import { isModerator } from "../moderation/checks.js";
import { createMessageSearch, isSearchTimeout } from "../moderation/messageSearch.js";
import { noModLog } from "../moderation/modLog.js";
import { DAY_MS } from "../utils/duration.js";
import { isPermissionError } from "../utils/discordErrors.js";
import { parseMessageLink } from "../messages/embedMessage.js";
import { withDescription } from "./moderation.js";
import { LogRoute } from "../logs/logRoutes.js";

const COMMAND_NAME = "purge";
// The most any plan allows (the option's own maximum); each server's limit is
// limitOf(guildId, "purgeMessages") (plans/plans.js).
export const MAX_AMOUNT = ceilingFor("purgeMessages");
export const DEFAULT_AMOUNT = 100;
const MAX_REACTION_MESSAGES = 100;
const DEFAULT_REACTION_MESSAGES = 25;
// Discord returns at most 100 messages per request and deletes at most 100 at once.
const PAGE_SIZE = 100;
// How many messages a filtered purge looks through, in pages of 100.
const MAX_SCANNED_PAGES = 10;
const MAX_TEXT_LENGTH = 100;
const LINK = /https?:\/\/\S/i;
const INVITE = /(?:discord(?:app)?\.com\/invite|discord\.gg)\/\S/i;
const IMAGE_FILE = /\.(?:png|jpe?g|gif|webp|avif|bmp)(?:\?|$)/i;
// Discord refuses to bulk-delete older messages. Keep a margin for clock drift.
const BULK_DELETE_MAX_AGE_MS = 14 * DAY_MS - 60_000;

const isImage = (attachment) => attachment?.contentType?.startsWith("image/") || IMAGE_FILE.test(attachment?.name ?? "");

// Subcommands that keep one kind of message, and what each keeps.
export const PURGE_KINDS = Object.freeze({
  bots: (message) => Boolean(message.author?.bot) || Boolean(message.webhookId),
  humans: (message) => !message.author?.bot && !message.webhookId,
  links: (message) => LINK.test(message.content ?? ""),
  invites: (message) => INVITE.test(message.content ?? ""),
  images: (message) =>
    [...(message.attachments?.values?.() ?? [])].some(isImage) || (message.embeds ?? []).some((embed) => ["image", "gifv"].includes(embed?.data?.type ?? embed?.type)),
  files: (message) => (message.attachments?.size ?? 0) > 0 || (message.stickers?.size ?? 0) > 0,
  embeds: (message) => (message.embeds?.length ?? 0) > 0,
  mentions: (message) =>
    Boolean(message.mentions?.everyone) || (message.mentions?.users?.size ?? 0) > 0 || (message.mentions?.roles?.size ?? 0) > 0,
  text: (message) =>
    Boolean(message.content?.trim()) && (message.attachments?.size ?? 0) === 0 && (message.embeds?.length ?? 0) === 0 && (message.stickers?.size ?? 0) === 0,
});

// Subcommands that look at the message's text (compared in any case).
export const PURGE_TEXT_MATCHES = Object.freeze({
  match: (content, text) => content.includes(text),
  not: (content, text) => !content.includes(text),
  startswith: (content, text) => content.startsWith(text),
  endswith: (content, text) => content.endsWith(text),
});

// Every subcommand, in the order Discord shows them.
export const PURGE_SUBCOMMANDS = Object.freeze([
  "any",
  "user",
  ...Object.keys(PURGE_KINDS),
  ...Object.keys(PURGE_TEXT_MATCHES),
  "after",
  "before",
  "between",
  "duplicates",
  "reactions",
  "everywhere",
]);

// /purge everywhere: what the bot needs in a channel to clean it, how many
// transcripts fit on one mod-log entry, and how many channels it lists.
const CLEAN_PERMISSIONS = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages];
const MAX_TRANSCRIPTS = 10;
const MAX_LISTED_CHANNELS = 40;

export function buildPurgeCommandData() {
  const command = new SlashCommandBuilder()
    .setName(COMMAND_NAME)
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages);
  withDescription(command, "purgeCommandDescription");

  const amount = (required, key = "purgeAmountOptionDescription", max = MAX_AMOUNT) => (option) =>
    withDescription(option.setName("amount"), key).setRequired(required).setMinValue(1).setMaxValue(max);
  const member = (required) => (option) =>
    withDescription(option.setName("member"), required ? "purgeUserOptionDescription" : "purgeMemberOptionDescription").setRequired(required);
  const messageOption = (name, key) => (option) =>
    withDescription(option.setName(name), key).setRequired(true).setMinLength(17).setMaxLength(200);
  const sub = (name, build) => command.addSubcommand((subcommand) => build(withDescription(subcommand.setName(name), `purgeSub_${name}`)));

  sub("any", (subcommand) => subcommand.addIntegerOption(amount(true)));
  sub("user", (subcommand) => subcommand.addUserOption(member(true)).addIntegerOption(amount(false)));
  for (const name of Object.keys(PURGE_KINDS)) {
    sub(name, (subcommand) => subcommand.addIntegerOption(amount(false)).addUserOption(member(false)));
  }
  for (const name of Object.keys(PURGE_TEXT_MATCHES)) {
    sub(name, (subcommand) =>
      subcommand
        .addStringOption((option) =>
          withDescription(option.setName("text"), "purgeTextOptionDescription").setRequired(true).setMinLength(1).setMaxLength(MAX_TEXT_LENGTH),
        )
        .addIntegerOption(amount(false))
        .addUserOption(member(false)),
    );
  }
  sub("after", (subcommand) =>
    subcommand.addStringOption(messageOption("message", "purgeAfterMessageOptionDescription")).addIntegerOption(amount(false)).addUserOption(member(false)),
  );
  sub("before", (subcommand) =>
    subcommand.addStringOption(messageOption("message", "purgeBeforeMessageOptionDescription")).addIntegerOption(amount(false)).addUserOption(member(false)),
  );
  sub("between", (subcommand) =>
    subcommand
      .addStringOption(messageOption("start", "purgeStartOptionDescription"))
      .addStringOption(messageOption("end", "purgeEndOptionDescription"))
      .addUserOption(member(false)),
  );
  sub("duplicates", (subcommand) => subcommand.addIntegerOption(amount(false, "purgeCheckOptionDescription")).addUserOption(member(false)));
  sub("reactions", (subcommand) =>
    subcommand.addIntegerOption(amount(false, "purgeReactionsAmountOptionDescription", MAX_REACTION_MESSAGES)).addUserOption(member(false)),
  );
  sub("everywhere", (subcommand) => subcommand.addUserOption(member(true)).addIntegerOption(amount(false, "purgeEverywhereAmountOptionDescription")));
  return command.toJSON();
}

// A message ID, or a link to a message in this channel → its ID.
export function parseMessageReference(value, channelId) {
  const trimmed = String(value ?? "").trim();
  if (/^\d{17,20}$/.test(trimmed)) {
    return trimmed;
  }
  const link = parseMessageLink(trimmed);
  return link && link.channelId === channelId ? link.messageId : null;
}

const olderOrSame = (id, than) => BigInt(id) <= BigInt(than);

// Which messages (newest first) a subcommand wants deleted, before `amount`
// is applied. `scope.text` is already lower case.
export function purgeMatcher(subcommand, { userId, text } = {}) {
  const kind = PURGE_KINDS[subcommand];
  const textMatch = PURGE_TEXT_MATCHES[subcommand];
  return (message) => {
    if (userId && message.author?.id !== userId) {
      return false;
    }
    if (kind) {
      return kind(message);
    }
    if (textMatch) {
      return textMatch((message.content ?? "").toLowerCase(), text);
    }
    return true;
  };
}

// Repeated messages among `messages` (newest first): the same person posting
// the same text or files again. The oldest copy stays.
export function findDuplicates(messages) {
  const seen = new Set();
  const repeats = [];
  for (const message of [...messages].reverse()) {
    const files = [...(message.attachments?.values?.() ?? [])].map((attachment) => `${attachment.name}:${attachment.size}`).join("|");
    const body = (message.content ?? "").trim().toLowerCase().replace(/\s+/g, " ");
    if (!body && !files) {
      continue;
    }
    const key = `${message.author?.id}\n${body}\n${files}`;
    if (seen.has(key)) {
      repeats.push(message);
    } else {
      seen.add(key);
    }
  }
  return repeats.reverse();
}

// Which of the fetched messages (newest first) to delete.
export function pickMessagesToPurge(messages, { subcommand = "any", amount, userId, text, now = Date.now() }) {
  const deletable = messages.filter((message) => !message.pinned && now - message.createdTimestamp < BULK_DELETE_MAX_AGE_MS);
  if (subcommand === "duplicates") {
    return findDuplicates(deletable.filter((message) => !userId || message.author?.id === userId));
  }
  return deletable.filter(purgeMatcher(subcommand, { userId, text: text?.toLowerCase() })).slice(0, amount);
}

// The newest messages, newest first, starting before `before` and stopping at
// `stopAt` (not included), at messages too old to bulk-delete, after
// `maxPages` pages, or once `enough(messages)` says so.
async function fetchMessages(channel, { before, stopAt, maxPages, now, enough = () => false, keepOld = false }) {
  const messages = [];
  let cursor = before;
  for (let page = 0; page < maxPages; page += 1) {
    const batch = [...(await channel.messages.fetch({ limit: PAGE_SIZE, ...(cursor ? { before: cursor } : {}) })).values()];
    let done = batch.length < PAGE_SIZE;
    for (const message of batch) {
      if ((stopAt && olderOrSame(message.id, stopAt)) || (!keepOld && now - message.createdTimestamp >= BULK_DELETE_MAX_AGE_MS)) {
        done = true;
        break;
      }
      messages.push(message);
    }
    if (done || enough(messages) || batch.length === 0) {
      break;
    }
    cursor = batch.at(-1).id;
  }
  return messages;
}

// How the mod log names each kind (log entries are in English).
const LOG_KINDS = Object.freeze({
  user: "One member's messages",
  bots: "From bots",
  humans: "From people (not bots)",
  links: "With links",
  invites: "With server invites",
  images: "With images",
  files: "With files or stickers",
  embeds: "With embeds",
  mentions: "That mention someone",
  text: "Text only (no files or embeds)",
  match: "Containing the text",
  not: "Not containing the text",
  startswith: "Starting with the text",
  endswith: "Ending with the text",
  after: "After a message",
  before: "Before a message",
  between: "Between two messages",
  duplicates: "Repeated messages",
  reactions: "Reactions",
});

// What the mod-log entry says about how the messages were picked.
function describePurge({ subcommand, userId, text, afterId, beforeId }) {
  const lines = [];
  if (subcommand !== "any") {
    lines.push(`Kind: ${LOG_KINDS[subcommand]}`);
  }
  if (userId) {
    lines.push(`From <@${userId}> only`);
  }
  if (text) {
    lines.push(`Text: \`${text.replace(/`/g, "'")}\``);
  }
  if (afterId) {
    lines.push(`After message ${afterId}`);
  }
  if (beforeId) {
    lines.push(`Before message ${beforeId}`);
  }
  return lines;
}

function buildPurgeLogEmbed({ moderator, channelId, count, reactions = false, ...scope }) {
  const head = reactions
    ? `**Removed reactions from ${count} message${count === 1 ? "" : "s"}** in <#${channelId}>`
    : `**Purged ${count} message${count === 1 ? "" : "s"}** in <#${channelId}>`;
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setAuthor(authorOf(moderator))
    .setDescription([head, ...describePurge(scope)].join("\n"))
    .setFooter({ text: `Moderator ID ${moderator.id}` })
    .setTimestamp();
}

// The mod-log entry for /purge everywhere. `deleted` is a list of
// { channel, messages }, the channel with the most messages first.
function buildEverywhereLogEmbed({ moderator, userId, deleted }) {
  const count = deleted.reduce((sum, entry) => sum + entry.messages.length, 0);
  const listed = deleted.slice(0, MAX_LISTED_CHANNELS).map(({ channel, messages }) => `<#${channel.id}>: ${messages.length}`);
  const more = deleted.length - listed.length;
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setAuthor(authorOf(moderator))
    .setDescription(
      [
        `**Purged ${count} message${count === 1 ? "" : "s"}** from <@${userId}> in ${deleted.length} channel${deleted.length === 1 ? "" : "s"}`,
        ...listed,
        more > 0 ? `And ${more} more channel${more === 1 ? "" : "s"}.` : null,
        deleted.length > MAX_TRANSCRIPTS ? `Transcripts are attached for the ${MAX_TRANSCRIPTS} channels with the most messages.` : null,
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .setFooter({ text: `Moderator ID ${moderator.id} · User ID ${userId}` })
    .setTimestamp();
}

// Options:
//   guildSettings    for the staff role (GuildSettings)
//   messageSearch    finds a member's messages in every channel (moderation/messageSearch.js)
//   modLog           posts the purge in the mod-log channel (see moderation/modLog.js)
//   botDeletions     remembers what the bot deleted, so the server log skips it (RecentIds)
//   forcedLanguage   reply in this language for everyone (BOT_LANGUAGE)
export function createPurgeCommand({ guildSettings, modLog = noModLog, botDeletions, forcedLanguage, now = Date.now, messageSearch = createMessageSearch({ now }) }) {
  async function execute(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const text = (key, values) => translate(language, key, values);
    const answer = async (status, key, values) => {
      const content = text(key, values);
      if (interaction.deferred) {
        await interaction.editReply({ content });
      } else {
        await interaction.reply({ content, flags: MessageFlags.Ephemeral });
      }
      return result(status, key, values);
    };

    if (!interaction.inCachedGuild()) {
      return answer(Status.REFUSED, "guildOnly");
    }
    if (!isModerator(interaction, PermissionFlagsBits.ManageMessages, guildSettings)) {
      return answer(Status.REFUSED, "modNoPermission", { permission: text("permManageMessages") });
    }
    if (interaction.options.getSubcommand() === "everywhere") {
      return purgeEverywhere(interaction, { language, answer });
    }
    const channel = interaction.channel;
    if (!channel?.isTextBased() || !channel.messages) {
      return answer(Status.REFUSED, "purgeWrongChannel");
    }

    const options = interaction.options;
    const subcommand = options.getSubcommand();
    const userId = options.getUser("member")?.id;
    const matchText = options.getString("text")?.trim() || undefined;
    if (PURGE_TEXT_MATCHES[subcommand] && !matchText) {
      return answer(Status.REFUSED, "purgeNeedsText");
    }

    // Message bounds for after / before / between.
    let afterId;
    let beforeId;
    if (subcommand === "after" || subcommand === "before") {
      const id = parseMessageReference(options.getString("message"), channel.id);
      if (!id) {
        return answer(Status.REFUSED, "purgeBadMessage");
      }
      [afterId, beforeId] = subcommand === "after" ? [id, undefined] : [undefined, id];
    } else if (subcommand === "between") {
      const start = parseMessageReference(options.getString("start"), channel.id);
      const end = parseMessageReference(options.getString("end"), channel.id);
      if (!start || !end) {
        return answer(Status.REFUSED, "purgeBadMessage");
      }
      [afterId, beforeId] = olderOrSame(start, end) ? [start, end] : [end, start];
    }

    const reactions = subcommand === "reactions";
    const most = limitOf(interaction.guildId, "purgeMessages");
    const fallback = reactions ? DEFAULT_REACTION_MESSAGES : ["after", "between"].includes(subcommand) ? most : Math.min(DEFAULT_AMOUNT, most);
    const amount = options.getInteger("amount") ?? fallback;
    if (!reactions && amount > most) {
      return answer(Status.REFUSED, "purgeTooMany", limitValues(language, interaction.guildId, "purgeMessages"));
    }
    const scope = { subcommand, userId, text: matchText, afterId, beforeId };
    const filtered = subcommand !== "any" || Boolean(userId);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (reactions) {
      return removeReactions({ interaction, channel, amount, scope, answer });
    }

    let deleted;
    try {
      const startedAt = now();
      const isWanted = purgeMatcher(subcommand, { userId, text: matchText?.toLowerCase() });
      const recent = await fetchMessages(channel, {
        before: beforeId,
        stopAt: afterId,
        now: startedAt,
        // `duplicates` checks the last `amount` messages; the rest stop once they have enough.
        maxPages: subcommand === "duplicates" ? Math.ceil(amount / PAGE_SIZE) : filtered ? MAX_SCANNED_PAGES : Math.ceil(amount / PAGE_SIZE) + 1,
        enough: (messages) =>
          subcommand === "duplicates"
            ? messages.length >= amount
            : messages.filter((message) => !message.pinned && isWanted(message)).length >= amount,
      });
      const checked = subcommand === "duplicates" ? recent.slice(0, amount) : recent;
      const chosen = pickMessagesToPurge(checked, { ...scope, amount, now: startedAt });
      if (chosen.length === 0) {
        return answer(Status.REFUSED, filtered || afterId || beforeId ? "purgeNothingMatched" : "purgeNothing");
      }
      botDeletions?.add(chosen.map((message) => message.id));
      const removed = new Set();
      for (let index = 0; index < chosen.length; index += PAGE_SIZE) {
        // discord.js deletes a lone message on its own.
        for (const id of (await channel.bulkDelete(chosen.slice(index, index + PAGE_SIZE), true)).keys()) {
          removed.add(id);
        }
      }
      // Keep the transcript to the messages that were really deleted.
      deleted = chosen.filter((message) => removed.has(message.id));
    } catch (error) {
      if (!isPermissionError(error)) {
        throw error;
      }
      return answer(Status.FAILED, "purgeBotMissingPermission");
    }

    await modLog.post(interaction.guild, ({ canAttach }) => ({
      embed: buildPurgeLogEmbed({ moderator: interaction.user, channelId: channel.id, count: deleted.length, ...scope }),
      files: canAttach
        ? [
            new AttachmentBuilder(
              Buffer.from(
                deletedMessagesPage({ guild: interaction.guild, channel, messages: deleted, title: "Messages purged", by: interaction.user.tag ?? interaction.user.username }),
                "utf8",
              ),
              { name: `purge-${channel.id}.html` },
            ),
          ]
        : [],
    }), { route: LogRoute.PURGE });

    return answer(Status.SUCCESS, "purgeDone", { count: deleted.length });
  }

  // /purge everywhere: deletes a member's newest messages in every channel,
  // found with Discord's message search. For cleaning up after a hacked
  // account or a spammer without banning them. Only channels the moderator
  // can see are touched, and only where the bot may delete messages.
  async function purgeEverywhere(interaction, { language, answer }) {
    const user = interaction.options.getUser("member", true);
    const mention = `<@${user.id}>`;
    const most = limitOf(interaction.guildId, "purgeMessages");
    const amount = interaction.options.getInteger("amount") ?? Math.min(DEFAULT_AMOUNT, most);
    if (amount > most) {
      return answer(Status.REFUSED, "purgeTooMany", limitValues(language, interaction.guildId, "purgeMessages"));
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    let found;
    try {
      found = await messageSearch.recentFrom(interaction.guild, user.id, { amount, newerThan: now() - BULK_DELETE_MAX_AGE_MS });
    } catch (error) {
      if (isPermissionError(error)) {
        return answer(Status.FAILED, "purgeEverywhereBotMissingPermission");
      }
      if (isSearchTimeout(error)) {
        return answer(Status.FAILED, "purgeEverywhereSlow");
      }
      throw error;
    }
    if (found.indexing) {
      return answer(Status.FAILED, "purgeEverywhereIndexing");
    }

    const me = interaction.guild.members.me;
    const allowed = (channel) =>
      typeof channel?.bulkDelete === "function" &&
      Boolean(channel.permissionsFor(me)?.has(CLEAN_PERMISSIONS)) &&
      Boolean(channel.permissionsFor(interaction.member)?.has(PermissionFlagsBits.ViewChannel));
    const byChannel = new Map();
    const skipped = new Set();
    for (const message of found.messages) {
      // Search is trusted to return this member's unpinned messages, and checked anyway.
      if (message.pinned || message.author?.id !== user.id) {
        continue;
      }
      const channel = message.channel;
      if (!allowed(channel)) {
        skipped.add(message.channelId);
        continue;
      }
      if (!byChannel.has(channel.id)) {
        byChannel.set(channel.id, { channel, messages: [] });
      }
      byChannel.get(channel.id).messages.push(message);
    }
    if (byChannel.size === 0) {
      return answer(Status.REFUSED, skipped.size > 0 ? "purgeEverywhereNoAccess" : "purgeEverywhereNothing", { user: mention });
    }

    const deleted = [];
    let unexpected = null;
    for (const { channel, messages } of byChannel.values()) {
      botDeletions?.add(messages.map((message) => message.id));
      try {
        const removed = new Set();
        for (let index = 0; index < messages.length; index += PAGE_SIZE) {
          for (const id of (await channel.bulkDelete(messages.slice(index, index + PAGE_SIZE), true)).keys()) {
            removed.add(id);
          }
        }
        const gone = messages.filter((message) => removed.has(message.id));
        if (gone.length > 0) {
          deleted.push({ channel, messages: gone });
        }
      } catch (error) {
        // What was deleted so far is still logged; anything but a missing
        // permission is passed on after that.
        if (!isPermissionError(error)) {
          unexpected = error;
          break;
        }
        skipped.add(channel.id);
      }
    }
    deleted.sort((a, b) => b.messages.length - a.messages.length);
    const count = deleted.reduce((sum, entry) => sum + entry.messages.length, 0);

    if (count > 0) {
      const by = interaction.user.tag ?? interaction.user.username;
      await modLog.post(interaction.guild, ({ canAttach }) => ({
        embed: buildEverywhereLogEmbed({ moderator: interaction.user, userId: user.id, deleted }),
        files: canAttach
          ? deleted.slice(0, MAX_TRANSCRIPTS).map(
              ({ channel, messages }) =>
                new AttachmentBuilder(Buffer.from(deletedMessagesPage({ guild: interaction.guild, channel, messages, title: "Messages purged", by }), "utf8"), {
                  name: `purge-${channel.id}.html`,
                }),
            )
          : [],
      }), { route: LogRoute.PURGE });
    }
    if (unexpected) {
      throw unexpected;
    }
    if (count === 0) {
      return answer(Status.REFUSED, skipped.size > 0 ? "purgeEverywhereNoAccess" : "purgeEverywhereNothing", { user: mention });
    }
    const values = { count, user: mention, channels: deleted.length, skipped: skipped.size };
    return answer(Status.SUCCESS, skipped.size > 0 ? "purgeEverywhereDoneSkipped" : "purgeEverywhereDone", values);
  }

  // /purge reactions: clears every reaction on the last `amount` messages,
  // one request per message that has any.
  async function removeReactions({ interaction, channel, amount, scope, answer }) {
    let cleared = 0;
    try {
      const recent = await fetchMessages(channel, { maxPages: 1, now: now(), keepOld: true });
      const targets = recent
        .slice(0, amount)
        .filter((message) => (!scope.userId || message.author?.id === scope.userId) && (message.reactions?.cache?.size ?? 0) > 0);
      if (targets.length === 0) {
        return answer(Status.REFUSED, "purgeNoReactions");
      }
      for (const message of targets) {
        await message.reactions.removeAll();
        cleared += 1;
      }
    } catch (error) {
      if (!isPermissionError(error)) {
        throw error;
      }
      if (cleared === 0) {
        return answer(Status.FAILED, "purgeBotMissingPermission");
      }
    }
    await modLog.post(interaction.guild, () => ({
      embed: buildPurgeLogEmbed({ moderator: interaction.user, channelId: channel.id, count: cleared, reactions: true, ...scope }),
      files: [],
    }), { route: LogRoute.PURGE });
    return answer(Status.SUCCESS, "purgeReactionsDone", { count: cleared });
  }

  return { name: COMMAND_NAME, data: buildPurgeCommandData(), execute };
}
