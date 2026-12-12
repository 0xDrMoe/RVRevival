// /vote: a private reply with the bot's voting page on each bot list it is on
// (VOTE_URL, DBL_VOTE_URL), when the person last voted and when they can vote
// again, and a "Remind me" button. With more than one list, each gets a
// button named after its site; the times are for the person's last vote on
// any of them.
//
// The reminder is only ever set by the person pressing that button: the bot
// never messages anyone about voting on its own. It is an ordinary private
// reminder (reminders/reminderStore.js), so it shows in /remind list, can be
// cancelled there and counts toward the server's reminders-per-member limit.
// Voting stays cosmetic (stats/votes.js): a badge on the rank card.

import { ActionRowBuilder, ButtonBuilder, ButtonStyle, InteractionContextType, MessageFlags, SlashCommandBuilder } from "discord.js";
import { voteUrls } from "../config.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { limitOf, limitValues } from "../plans/plans.js";
import { VOTER_BADGE_MS } from "../stats/votes.js";
import { withDescription } from "./moderation.js";

const COMMAND_NAME = "vote";
export const VOTE_REMIND_PREFIX = "voteremind";
// A bot list lets a person vote again this long after their last vote.
export const VOTE_EVERY_MS = 12 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const timestamp = (at, style) => `<t:${Math.floor(at / 1000)}:${style}>`;

// A voting page that isn't an address is reported by the config check at
// start; here it only means there is nowhere to vote.
function safeVoteUrls() {
  try {
    return voteUrls();
  } catch {
    return [];
  }
}

// A list's name for its button: its site, like "top.gg".
function siteOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").slice(0, 80);
  } catch {
    return null;
  }
}

export function buildVoteCommandData() {
  return withDescription(new SlashCommandBuilder().setName(COMMAND_NAME).setContexts(InteractionContextType.Guild), "voteCommandDescription").toJSON();
}

// When the person can vote next: now if they never voted or their 12 hours are up.
export function nextVoteAt(vote, now) {
  return vote ? Math.max(now, vote.lastVoteAt + VOTE_EVERY_MS) : now;
}

// Options: votes (VoteStore), reminders (ReminderStore), forcedLanguage,
// voteLinks (the voting pages, main one first), now
export function createVoteCommand({ votes, reminders, forcedLanguage, voteLinks = safeVoteUrls(), now = Date.now }) {
  // Discord takes 5 buttons a row, and one is Remind me.
  const links = voteLinks.filter(Boolean).slice(0, 4);
  // The one a reminder points at.
  const voteLink = links[0] ?? null;
  const respond = async (interaction, status, key, values = {}, components = []) => {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    await interaction.reply({ content: translate(language, key, values), components, allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
    return result(status, key, values);
  };

  async function execute(interaction) {
    if (!interaction.inGuild()) {
      return respond(interaction, Status.REFUSED, "guildOnly");
    }
    if (!voteLink) {
      return respond(interaction, Status.FAILED, "voteNotSetUp");
    }
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const text = (key, values) => translate(language, key, values);
    const at = now();
    const vote = votes?.get(interaction.user.id) ?? null;
    const next = nextVoteAt(vote, at);
    const lines = [text("voteIntro")];
    if (vote) {
      lines.push(text("voteLast", { when: timestamp(vote.lastVoteAt, "R"), count: new Intl.NumberFormat(language).format(vote.votes) }));
      lines.push(next > at ? text("voteNext", { when: timestamp(next, "R") }) : text("voteReady"));
    }
    lines.push(`-# ${text("voteThanks", { days: Math.round(VOTER_BADGE_MS / (24 * HOUR_MS)) })}`);
    const row = new ActionRowBuilder().addComponents(
      ...links.map((link) =>
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setURL(link)
          .setLabel((links.length > 1 && siteOf(link)) || text("voteOpen"))
          .setEmoji("⭐"),
      ),
      new ButtonBuilder().setStyle(ButtonStyle.Secondary).setCustomId(`${VOTE_REMIND_PREFIX}:go`).setLabel(text("voteRemindMe")).setEmoji("⏰"),
    );
    await interaction.reply({ content: lines.join("\n"), components: [row], allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
    return result(Status.SUCCESS);
  }

  // The Remind me button: one private reminder for when the person can vote
  // again (12 hours from now when they can vote already, as they are about to).
  async function remind(interaction) {
    if (!interaction.inGuild() || !voteLink) {
      return respond(interaction, Status.REFUSED, voteLink ? "guildOnly" : "voteNotSetUp");
    }
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const { guildId } = interaction;
    const userId = interaction.user.id;
    const about = translate(language, "voteReminderText", { url: voteLink });
    // Pressing twice doesn't set two.
    const waiting = reminders.listForUser(guildId, userId).find((reminder) => reminder.text === about);
    if (waiting) {
      return respond(interaction, Status.REFUSED, "voteRemindAlready", { when: timestamp(waiting.dueAt, "R") });
    }
    if (reminders.countForUser(guildId, userId) >= limitOf(guildId, "remindersPerMember")) {
      return respond(interaction, Status.REFUSED, "remindFull", limitValues(language, guildId, "remindersPerMember"));
    }
    const at = now();
    const next = nextVoteAt(votes?.get(userId) ?? null, at);
    const dueAt = next > at ? next : at + VOTE_EVERY_MS;
    reminders.add({ guildId, channelId: interaction.channelId, userId, text: about, private: true, createdAt: at, dueAt });
    return respond(interaction, Status.SUCCESS, "voteRemindSet", { when: timestamp(dueAt, "R") });
  }

  return {
    name: COMMAND_NAME,
    data: buildVoteCommandData(),
    execute,
    componentPrefixes: { [VOTE_REMIND_PREFIX]: { label: "Vote reminder button", handle: remind } },
  };
}
