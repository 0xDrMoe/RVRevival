// Polls: a message with one button per option. Members vote by clicking, and
// the message shows the results as they come in (or only once the poll has
// ended, for polls that hide them).
//
// Shared by /poll (commands/poll.js) and the scheduler that ends polls on
// time (pollScheduler.js).

import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, RESTJSONErrorCodes } from "discord.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { getDiscordErrorCode } from "../utils/discordErrors.js";

export const BUTTON_PREFIX = "poll:";
export const MIN_OPTIONS = 2;
// Two rows of five buttons.
export const MAX_OPTIONS = 10;
export const MAX_QUESTION_LENGTH = 250;
// A button's label can hold 80 characters; the number in front takes a few.
export const MAX_OPTION_LENGTH = 70;
export const MIN_POLL_MS = 60 * 1000;
export const MAX_POLL_MS = 90 * 24 * 60 * 60 * 1000;
// Ended polls can be read and reopened for this long, then they're forgotten.
export const KEEP_ENDED_MS = 30 * 24 * 60 * 60 * 1000;
const BUTTONS_PER_ROW = 5;
const BAR_LENGTH = 10;

const COLOR_OPEN = 0x5865f2;
const COLOR_ENDED = 0x95a5a6;

export const PollState = Object.freeze({ OPEN: "open", ENDED: "ended" });

export const buttonId = (pollId, optionId) => `${BUTTON_PREFIX}${pollId}:${optionId}`;

// { pollId, optionId } from a vote button's custom ID, or undefined.
export function parseButtonId(customId) {
  const match = /^poll:(\d+):(\d+)$/.exec(customId);
  return match ? { pollId: Number(match[1]), optionId: Number(match[2]) } : undefined;
}

const timestamp = (ms, style) => `<t:${Math.floor(ms / 1000)}:${style}>`;

// The language polls are posted in: the server's.
export const pollLanguage = (guild, forcedLanguage) => pickLanguage(guild?.preferredLocale, forcedLanguage);

export const stateOf = (poll) => (poll.endedAt === null ? PollState.OPEN : PollState.ENDED);

// Whether the poll's message shows the votes right now.
export const showsResults = (poll) => !poll.hideResults || poll.endedAt !== null;

// Each option with its votes and share: [{ id, number, label, votes, percent, leading }].
// The shares are of all votes cast, so they add up to 100 even when members
// can pick several options.
export function countResults(poll, tally) {
  const votes = poll.options.map((option) => tally.get(option.id) ?? 0);
  const total = votes.reduce((sum, count) => sum + count, 0);
  const most = Math.max(0, ...votes);
  return poll.options.map((option, index) => ({
    id: option.id,
    number: index + 1,
    label: option.label,
    votes: votes[index],
    percent: total > 0 ? Math.round((votes[index] / total) * 100) : 0,
    leading: most > 0 && votes[index] === most,
  }));
}

const bar = (percent) => {
  const filled = Math.round((percent / 100) * BAR_LENGTH);
  return "▰".repeat(filled) + "▱".repeat(BAR_LENGTH - filled);
};

// The poll's message. `tally` is the store's Map of option ID -> votes, and
// `voters` how many different members voted.
export function buildPollMessage(poll, { language, tally = new Map(), voters = 0 }) {
  const text = (key, values) => translate(language, key, values);
  const open = poll.endedAt === null;
  const results = countResults(poll, tally);
  const visible = showsResults(poll);

  const lines = results.map((option) => {
    const title = `**${option.number}.** ${option.label}`;
    if (!visible) {
      return title;
    }
    const winner = !open && option.leading ? " 🏆" : "";
    return `${title}${winner}\n${bar(option.percent)} ${text("pollEmbedVotes", { percent: option.percent, count: option.votes })}`;
  });

  const details = [];
  if (open) {
    details.push(poll.endsAt === null ? text("pollEmbedNoEnd") : text("pollEmbedEnds", { when: timestamp(poll.endsAt, "R"), date: timestamp(poll.endsAt, "f") }));
    details.push(poll.maxChoices > 1 ? text("pollEmbedChoices", { count: poll.maxChoices }) : text("pollEmbedOneChoice"));
    if (poll.requiredRoleId) {
      details.push(text("pollEmbedRole", { role: `<@&${poll.requiredRoleId}>` }));
    }
    if (poll.hideResults) {
      details.push(text("pollEmbedHidden"));
    }
  } else {
    details.push(text("pollEmbedEnded", { when: timestamp(poll.endedAt, "R") }));
  }
  if (poll.anonymous) {
    details.push(text("pollEmbedAnonymous"));
  }
  details.push(text("pollEmbedVoters", { count: voters }));

  const embed = new EmbedBuilder()
    .setColor(open ? COLOR_OPEN : COLOR_ENDED)
    .setTitle(`📊 ${poll.question}`.slice(0, 256))
    .setDescription([lines.join("\n\n"), details.join("\n")].join("\n\n").slice(0, 4096))
    .setFooter({ text: text("pollEmbedFooter", { id: poll.id }) });

  const buttons = results.map((option) =>
    new ButtonBuilder()
      .setCustomId(buttonId(poll.id, option.id))
      .setStyle(open ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setLabel(`${option.number}. ${option.label}`.slice(0, 80))
      .setDisabled(!open),
  );
  const rows = [];
  for (let index = 0; index < buttons.length; index += BUTTONS_PER_ROW) {
    rows.push(new ActionRowBuilder().addComponents(buttons.slice(index, index + BUTTONS_PER_ROW)));
  }
  return { embeds: [embed], components: rows, allowedMentions: { parse: [] } };
}

// The poll's message built from what the store holds now.
export const currentPollMessage = (poll, store, language) =>
  buildPollMessage(poll, { language, tally: store.tally(poll.id), voters: store.countVoters(poll.id) });

// One line with the outcome: the option (or tied options) with the most votes.
export function resultLine(poll, tally, language) {
  const results = countResults(poll, tally);
  const leaders = results.filter((option) => option.leading);
  if (leaders.length === 0) {
    return translate(language, "pollResultNoVotes", { question: poll.question });
  }
  const values = { question: poll.question, options: leaders.map((option) => `**${option.label}**`).join(", "), count: leaders[0].votes, percent: leaders[0].percent };
  return translate(language, leaders.length > 1 ? "pollResultTie" : "pollResultWinner", values);
}

// Who voted for what, as plain text for a file (never for an anonymous poll).
export function votersText(poll, votersByOption) {
  return poll.options
    .map((option, index) => {
      const ids = votersByOption.get(option.id) ?? [];
      return [`${index + 1}. ${option.label} (${ids.length})`, ...ids.map((id) => `  ${id}`)].join("\n");
    })
    .join("\n\n");
}

// Discord's answer when the poll's message (or its channel) was deleted.
const GONE_CODES = new Set([RESTJSONErrorCodes.UnknownMessage, RESTJSONErrorCodes.UnknownChannel]);

// The poll's channel and message. `gone` is true only when Discord says the
// message or channel was deleted, not when fetching failed for another reason.
export async function fetchPollMessage(guild, poll) {
  const channel = guild?.channels.cache.get(poll.channelId);
  if (!channel) {
    return { gone: Boolean(guild) };
  }
  if (!channel.isTextBased?.() || !poll.messageId) {
    return { channel, gone: false };
  }
  let gone = false;
  const message = await channel.messages.fetch(poll.messageId).catch((error) => {
    gone = GONE_CODES.has(getDiscordErrorCode(error));
    return undefined;
  });
  return { channel, message, gone };
}

// Re-draws the poll's message from the store. Returns { message, gone }.
export async function refreshPollMessage({ poll, guild, store, forcedLanguage }) {
  const found = await fetchPollMessage(guild, poll);
  await found.message?.edit(currentPollMessage(poll, store, pollLanguage(guild, forcedLanguage)));
  return found;
}

// Ends a poll: closes its buttons, shows the final results and posts the
// outcome under it. Returns the ended poll, or undefined if it had already ended.
export async function endPoll({ poll, guild, store, logger, forcedLanguage, now = Date.now }) {
  const endedAt = now();
  if (!store.markEnded(poll.id, endedAt)) {
    return undefined;
  }
  const ended = { ...poll, endedAt };
  if (!guild) {
    return ended;
  }
  const { channel, message, gone } = await fetchPollMessage(guild, poll);
  if (gone || !message) {
    // The poll's message was deleted (or can't be read): nothing to close, and
    // a result posted on its own would make no sense to anyone.
    logger.info("A poll ended without its message; not announcing it", { guildId: guild.id, poll: poll.id });
    return ended;
  }
  const language = pollLanguage(guild, forcedLanguage);
  try {
    const tally = store.tally(poll.id);
    await message.edit(buildPollMessage(ended, { language, tally, voters: store.countVoters(poll.id) }));
    await channel.send({
      content: resultLine(ended, tally, language).slice(0, 2000),
      allowedMentions: { parse: [] },
      reply: { messageReference: message.id, failIfNotExists: false },
    });
  } catch (error) {
    logger.warn("Couldn't post a poll's results", { guildId: guild.id, poll: poll.id, error });
  }
  return ended;
}

// A message was deleted: if it was a poll's message, the poll is forgotten
// with its votes, the same as /poll delete. Returns the poll, or undefined.
export function deletePollForDeletedMessage({ store, messageId, logger }) {
  const poll = messageId ? store.byMessage(messageId) : undefined;
  if (!poll) {
    return undefined;
  }
  store.delete(poll.id);
  logger?.info("Poll deleted because its message was deleted", { guildId: poll.guildId, poll: poll.id });
  return poll;
}
