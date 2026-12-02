// The /purge command: delete recent messages in the current channel.
//
//   /purge amount:50                  the last 50 messages
//   /purge amount:20 member:@someone  that member's messages
//   /purge amount:30 filter:links     only messages of one kind (bots, people, links,
//                                     invites, files, embeds, mentions)
//   /purge amount:10 contains:free    only messages with this text (any case)
//
// With a member, filter or text, up to the last 500 messages are searched.
// Pinned messages are kept, and Discord can only bulk-delete messages from the
// last 14 days. The mod-log channel gets an entry with a transcript of what was
// deleted. Needs Manage Messages (or the staff role), and the bot needs Manage
// Messages and Read Message History in the channel.

import {
  AttachmentBuilder,
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { discordLocalizations, pickLanguage, translate } from "../i18n/i18n.js";
import { authorOf, result, Status } from "../logs/actionLog.js";
import { deletedMessagesPage } from "../transcripts/deletedPage.js";
import { isModerator } from "../moderation/checks.js";
import { noModLog } from "../moderation/modLog.js";
import { DAY_MS } from "../utils/duration.js";
import { isPermissionError } from "../utils/discordErrors.js";
import { withDescription } from "./moderation.js";
import { LogRoute } from "../logs/logRoutes.js";

const COMMAND_NAME = "purge";
const MAX_AMOUNT = 100;
// How many messages a filtered purge looks through, in pages of 100.
const MAX_SCANNED_PAGES = 5;
const LINK = /https?:\/\/\S/i;
const INVITE = /(?:discord(?:app)?\.com\/invite|discord\.gg)\/\S/i;

// What each `filter` choice keeps.
export const PURGE_FILTERS = Object.freeze({
  bots: (message) => Boolean(message.author?.bot),
  humans: (message) => !message.author?.bot,
  links: (message) => LINK.test(message.content ?? ""),
  invites: (message) => INVITE.test(message.content ?? ""),
  files: (message) => (message.attachments?.size ?? 0) > 0 || (message.stickers?.size ?? 0) > 0,
  embeds: (message) => (message.embeds?.length ?? 0) > 0,
  mentions: (message) =>
    Boolean(message.mentions?.everyone) || (message.mentions?.users?.size ?? 0) > 0 || (message.mentions?.roles?.size ?? 0) > 0,
});
// Discord refuses to bulk-delete older messages. Keep a margin for clock drift.
const BULK_DELETE_MAX_AGE_MS = 14 * DAY_MS - 60_000;

export function buildPurgeCommandData() {
  const command = new SlashCommandBuilder()
    .setName(COMMAND_NAME)
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages);
  return withDescription(command, "purgeCommandDescription")
    .addIntegerOption((option) =>
      withDescription(option.setName("amount"), "purgeAmountOptionDescription")
        .setRequired(true)
        .setMinValue(1)
        .setMaxValue(MAX_AMOUNT),
    )
    .addUserOption((option) => withDescription(option.setName("member"), "purgeMemberOptionDescription"))
    .addStringOption((option) =>
      withDescription(option.setName("filter"), "purgeFilterOptionDescription").addChoices(
        ...Object.keys(PURGE_FILTERS).map((value) => ({
          name: translate("en", `purgeFilter_${value}`),
          name_localizations: discordLocalizations(`purgeFilter_${value}`),
          value,
        })),
      ),
    )
    .addStringOption((option) =>
      withDescription(option.setName("contains"), "purgeContainsOptionDescription").setMinLength(1).setMaxLength(100),
    )
    .toJSON();
}

// Which of the fetched messages (newest first) to delete.
export function pickMessagesToPurge(messages, { amount, userId, filter, contains, now = Date.now() }) {
  const kind = filter ? PURGE_FILTERS[filter] : null;
  const text = contains?.trim().toLowerCase();
  return messages
    .filter((message) => !message.pinned)
    .filter((message) => now - message.createdTimestamp < BULK_DELETE_MAX_AGE_MS)
    .filter((message) => !userId || message.author?.id === userId)
    .filter((message) => !kind || kind(message))
    .filter((message) => !text || (message.content ?? "").toLowerCase().includes(text))
    .slice(0, amount);
}

// The newest messages, newest first: one page of 100, or with a filter up to
// MAX_SCANNED_PAGES pages, stopping at messages too old to bulk-delete.
async function fetchRecent(channel, { filtered, now }) {
  const messages = [];
  let before;
  for (let page = 0; page < (filtered ? MAX_SCANNED_PAGES : 1); page += 1) {
    const batch = [...(await channel.messages.fetch({ limit: MAX_AMOUNT, ...(before ? { before } : {}) })).values()];
    messages.push(...batch);
    const oldest = batch.at(-1);
    if (batch.length < MAX_AMOUNT || !oldest || now - oldest.createdTimestamp >= BULK_DELETE_MAX_AGE_MS) {
      break;
    }
    before = oldest.id;
  }
  return messages;
}

function buildPurgeLogEmbed({ moderator, channelId, count, userId, filter, contains }) {
  const lines = [`**Purged ${count} message${count === 1 ? "" : "s"}** in <#${channelId}>`];
  if (userId) {
    lines.push(`From <@${userId}> only`);
  }
  if (filter) {
    lines.push(`Only: ${translate("en", `purgeFilter_${filter}`)}`);
  }
  if (contains) {
    lines.push(`Containing: \`${contains.replace(/`/g, "'")}\``);
  }
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setAuthor(authorOf(moderator))
    .setDescription(lines.join("\n"))
    .setFooter({ text: `Moderator ID ${moderator.id}` })
    .setTimestamp();
}

// Options:
//   guildSettings    for the staff role (GuildSettings)
//   modLog           posts the purge in the mod-log channel (see moderation/modLog.js)
//   botDeletions     remembers what the bot deleted, so the server log skips it (RecentIds)
//   forcedLanguage   reply in this language for everyone (BOT_LANGUAGE)
export function createPurgeCommand({ guildSettings, modLog = noModLog, botDeletions, forcedLanguage, now = Date.now }) {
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
    const channel = interaction.channel;
    if (!channel?.isTextBased() || !channel.messages) {
      return answer(Status.REFUSED, "purgeWrongChannel");
    }

    const amount = interaction.options.getInteger("amount", true);
    const userId = interaction.options.getUser("member")?.id;
    const filter = interaction.options.getString("filter") ?? undefined;
    const contains = interaction.options.getString("contains")?.trim() || undefined;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    let deleted;
    try {
      const recent = await fetchRecent(channel, { filtered: Boolean(userId || filter || contains), now: now() });
      const chosen = pickMessagesToPurge(recent, { amount, userId, filter, contains, now: now() });
      if (chosen.length === 0) {
        return answer(Status.REFUSED, userId || filter || contains ? "purgeNothingMatched" : "purgeNothing");
      }
      botDeletions?.add(chosen.map((message) => message.id));
      deleted = await channel.bulkDelete(chosen, true);
      // Keep the transcript to the messages that were really deleted.
      deleted = chosen.filter((message) => deleted.has(message.id));
    } catch (error) {
      if (!isPermissionError(error)) {
        throw error;
      }
      return answer(Status.FAILED, "purgeBotMissingPermission");
    }

    await modLog.post(interaction.guild, ({ canAttach }) => ({
      embed: buildPurgeLogEmbed({ moderator: interaction.user, channelId: channel.id, count: deleted.length, userId, filter, contains }),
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

  return { name: COMMAND_NAME, data: buildPurgeCommandData(), execute };
}
