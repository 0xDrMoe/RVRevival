// Two heavy clean-up commands, each confirmed with a button first:
//
//   /massban users [reason] [delete-messages]   ban up to 200 accounts at once, by ID or mention
//   /nuke [channel] [reason]                    swap a channel for an empty copy
//
// /massban is for raids: paste the raid accounts' IDs (from the join log or
// /raid history) and they're banned with Discord's bulk ban, each with a case,
// and one summary in the mod log. Members you couldn't ban one by one (you,
// the owner, the bot, anyone at or above your top role or the bot's) are
// skipped. Needs Ban Members (or the mod role); the bot needs Ban Members.
//
// /nuke clears a channel completely, older messages too (Discord can't
// bulk-delete messages over 14 days old): an empty copy with the same name,
// topic, permissions, category, position and slowmode replaces it, and every
// bot setting that pointed at the old channel moves to the copy
// (moderation/channelReset.js). Needs Manage Channels, for the member and the bot.

import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { randomBytes } from "node:crypto";
import { discordLocalizations, pickLanguage, translate } from "../i18n/i18n.js";
import { ceilingFor } from "../dashboard/public/planLimits.js";
import { limitOf, limitValues } from "../plans/plans.js";
import { authorOf, result, Status } from "../logs/actionLog.js";
import { LogRoute } from "../logs/logRoutes.js";
import { hierarchyProblem, isModerator, outsiderProblem } from "../moderation/checks.js";
import { noModLog } from "../moderation/modLog.js";
import { auditReason } from "../moderation/moderationService.js";
import { noChannelRemap } from "../moderation/channelReset.js";
import { isPermissionError } from "../utils/discordErrors.js";
import { MAX_REASON_LENGTH, withDescription } from "./moderation.js";

// The most any plan allows; each server's own limit is limitOf(guildId, "massBan") (plans/plans.js).
export const MAX_MASS_BAN = ceilingFor("massBan");
export const MASS_BAN_PREFIX = "mban:";
export const NUKE_PREFIX = "nuke:";
// How long the Confirm button works.
const CONFIRM_MS = 5 * 60_000;
const DELETE_CHOICES = [
  { value: 0, key: "massbanDelete_none" },
  { value: 3600, key: "massbanDelete_hour" },
  { value: 86_400, key: "massbanDelete_day" },
  { value: 604_800, key: "massbanDelete_week" },
];
const NUKABLE = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement]);

// Every distinct user ID in `text` (mentions, IDs, separated by anything).
export function parseUserIds(text) {
  return [...new Set(String(text ?? "").match(/\d{17,20}/g) ?? [])];
}

export function buildMassBanCommandData() {
  const command = new SlashCommandBuilder()
    .setName("massban")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers);
  return withDescription(command, "massbanCommandDescription")
    .addStringOption((option) => withDescription(option.setName("users"), "massbanUsersOptionDescription").setRequired(true).setMaxLength(6000))
    .addStringOption((option) => withDescription(option.setName("reason"), "massbanReasonOptionDescription").setMaxLength(MAX_REASON_LENGTH))
    .addIntegerOption((option) =>
      withDescription(option.setName("delete-messages"), "massbanDeleteOptionDescription").addChoices(
        ...DELETE_CHOICES.map(({ value, key }) => ({ name: translate("en", key), name_localizations: discordLocalizations(key), value })),
      ),
    )
    .toJSON();
}

export function buildNukeCommandData() {
  const command = new SlashCommandBuilder()
    .setName("nuke")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels);
  return withDescription(command, "nukeCommandDescription")
    .addChannelOption((option) =>
      withDescription(option.setName("channel"), "nukeChannelOptionDescription").addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
    )
    .addStringOption((option) => withDescription(option.setName("reason"), "nukeReasonOptionDescription").setMaxLength(MAX_REASON_LENGTH))
    .toJSON();
}

const confirmRow = (prefix, token, language, confirmKey) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`${prefix}${token}:go`).setStyle(ButtonStyle.Danger).setLabel(translate(language, confirmKey)),
    new ButtonBuilder().setCustomId(`${prefix}${token}:cancel`).setStyle(ButtonStyle.Secondary).setLabel(translate(language, "cleanupCancel")),
  );

// Pending confirmations, by token. Each is forgotten after CONFIRM_MS.
function createPending(now) {
  const waiting = new Map();
  return {
    add(entry) {
      for (const [token, old] of waiting) {
        if (now() - old.createdAt > CONFIRM_MS) {
          waiting.delete(token);
        }
      }
      const token = randomBytes(6).toString("hex");
      waiting.set(token, { ...entry, createdAt: now() });
      return token;
    },
    // The entry for a button press, removed so it can only run once; undefined when expired.
    take(token) {
      const entry = waiting.get(token);
      waiting.delete(token);
      return entry && now() - entry.createdAt <= CONFIRM_MS ? entry : undefined;
    },
  };
}

const parseButton = (customId, prefix) => {
  const match = new RegExp(`^${prefix}([0-9a-f]{12}):(go|cancel)$`).exec(customId ?? "");
  return match ? { token: match[1], go: match[2] === "go" } : undefined;
};

// Options: guildSettings, moderation (moderationService), modLog, remapChannel
// (moderation/channelReset.js), forcedLanguage, now
export function createCleanupCommands({ guildSettings, moderation, modLog = noModLog, remapChannel = noChannelRemap, forcedLanguage, now = Date.now }) {
  const pending = createPending(now);

  function replier(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const text = (key, values) => translate(language, key, values);
    const answer = async (status, key, values = {}) => {
      const payload = { content: text(key, values), components: [], allowedMentions: { parse: [] } };
      if (interaction.isButton?.()) {
        await (interaction.deferred || interaction.replied ? interaction.editReply(payload) : interaction.update(payload));
      } else if (interaction.deferred || interaction.replied) {
        await interaction.editReply(payload);
      } else {
        await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
      }
      return result(status, key, values);
    };
    return { language, text, answer };
  }

  // --- /massban -------------------------------------------------------------------

  async function executeMassBan(interaction) {
    const { language, text, answer } = replier(interaction);
    if (!interaction.inCachedGuild()) {
      return answer(Status.REFUSED, "guildOnly");
    }
    if (!isModerator(interaction, PermissionFlagsBits.BanMembers, guildSettings)) {
      return answer(Status.REFUSED, "modNoPermission", { permission: text("permBanMembers") });
    }
    const guild = interaction.guild;
    const me = guild.members.me;
    if (!me?.permissions?.has(PermissionFlagsBits.BanMembers)) {
      return answer(Status.FAILED, "massbanBotNoPermission");
    }
    const ids = parseUserIds(interaction.options.getString("users", true));
    if (ids.length === 0) {
      return answer(Status.REFUSED, "massbanNoneFound");
    }
    if (ids.length > limitOf(interaction.guildId, "massBan")) {
      return answer(Status.REFUSED, "massbanTooMany", limitValues(language, interaction.guildId, "massBan", { count: ids.length }));
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    // Members get the same checks as /ban; accounts outside the server only the basic ones.
    const members = new Map();
    for (let index = 0; index < ids.length; index += 100) {
      const found = await guild.members.fetch({ user: ids.slice(index, index + 100) }).catch(() => null);
      found?.forEach((member, id) => members.set(id, member));
    }
    const targets = [];
    let skipped = 0;
    for (const id of ids) {
      const member = members.get(id) ?? guild.members.cache.get(id);
      const problem = member
        ? hierarchyProblem({ moderator: interaction.member, target: member, bot: me, ownerId: guild.ownerId })
        : outsiderProblem({ moderator: interaction.member, userId: id, botId: me.id });
      if (problem) {
        skipped += 1;
      } else {
        targets.push(id);
      }
    }
    if (targets.length === 0) {
      return answer(Status.REFUSED, "massbanAllSkipped", { skipped });
    }
    const reason = interaction.options.getString("reason")?.trim() || "";
    const deleteMessageSeconds = interaction.options.getInteger("delete-messages") ?? 0;
    const token = pending.add({ guildId: guild.id, userId: interaction.user.id, targets, reason, deleteMessageSeconds, inServer: targets.filter((id) => members.has(id)).length });
    const lines = [text("massbanConfirm", { count: targets.length, members: targets.filter((id) => members.has(id)).length })];
    if (skipped > 0) {
      lines.push(text("massbanSkipped", { skipped }));
    }
    lines.push(reason ? text("massbanReasonLine", { reason }) : text("massbanNoReason"));
    await interaction.editReply({ content: lines.join("\n"), components: [confirmRow(MASS_BAN_PREFIX, token, language, "massbanConfirmButton")], allowedMentions: { parse: [] } });
    return result(Status.SUCCESS, "massbanConfirm", { count: targets.length });
  }

  async function handleMassBanButton(interaction) {
    const { text, answer } = replier(interaction);
    const button = parseButton(interaction.customId, MASS_BAN_PREFIX);
    const entry = button && pending.take(button.token);
    if (!button?.go) {
      return answer(Status.SUCCESS, "cleanupCancelled");
    }
    if (!entry || entry.guildId !== interaction.guildId || entry.userId !== interaction.user.id) {
      return answer(Status.REFUSED, "cleanupExpired");
    }
    await interaction.update({ content: text("massbanWorking", { count: entry.targets.length }), components: [] });
    let outcome;
    try {
      outcome = await moderation.massBan({
        guild: interaction.guild,
        userIds: entry.targets,
        moderator: interaction.user,
        reason: entry.reason,
        deleteMessageSeconds: entry.deleteMessageSeconds,
      });
    } catch (error) {
      if (!isPermissionError(error)) {
        throw error;
      }
      return answer(Status.FAILED, "massbanBotNoPermission");
    }
    const { banned, failed, cases } = outcome;
    await modLog.post(
      interaction.guild,
      () => ({
        embed: new EmbedBuilder()
          .setColor(0xed4245)
          .setAuthor(authorOf(interaction.user))
          .setDescription(
            [
              `**Mass ban: ${banned.length} account${banned.length === 1 ? "" : "s"} banned**${failed.length > 0 ? `, ${failed.length} not (already banned or unknown)` : ""}`,
              cases.length > 0 ? `Cases #${cases[0].number}–#${cases.at(-1).number}` : null,
              `Reason: ${entry.reason || "No reason given"}`,
              banned.length > 0 ? `\`${banned.join(" ")}\``.slice(0, 3500) : null,
            ]
              .filter(Boolean)
              .join("\n"),
          )
          .setFooter({ text: `Moderator ID ${interaction.user.id}` })
          .setTimestamp(),
      }),
      { route: LogRoute.CASE_BAN },
    );
    return answer(Status.SUCCESS, failed.length > 0 ? "massbanDoneSome" : "massbanDone", { banned: banned.length, failed: failed.length });
  }

  // --- /nuke --------------------------------------------------------------------

  async function executeNuke(interaction) {
    const { language, text, answer } = replier(interaction);
    if (!interaction.inCachedGuild()) {
      return answer(Status.REFUSED, "guildOnly");
    }
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
      return answer(Status.REFUSED, "modNoPermission", { permission: text("permManageChannels") });
    }
    const guild = interaction.guild;
    const channel = interaction.options.getChannel("channel") ?? interaction.channel;
    if (!channel || !NUKABLE.has(channel.type)) {
      return answer(Status.REFUSED, "nukeWrongChannel");
    }
    if ([guild.rulesChannelId, guild.publicUpdatesChannelId, guild.safetyAlertsChannelId].includes(channel.id)) {
      return answer(Status.REFUSED, "nukeCommunityChannel", { channel: `<#${channel.id}>` });
    }
    const me = guild.members.me;
    if (!channel.permissionsFor?.(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageChannels])) {
      return answer(Status.FAILED, "nukeBotNoPermission", { channel: `<#${channel.id}>` });
    }
    const reason = interaction.options.getString("reason")?.trim() || "";
    const token = pending.add({ guildId: guild.id, userId: interaction.user.id, channelId: channel.id, reason });
    await interaction.reply({
      content: text("nukeConfirm", { channel: `<#${channel.id}>` }),
      components: [confirmRow(NUKE_PREFIX, token, language, "nukeConfirmButton")],
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
    return result(Status.SUCCESS, "nukeConfirm", { channel: `<#${channel.id}>` });
  }

  async function handleNukeButton(interaction) {
    const { text, answer } = replier(interaction);
    const button = parseButton(interaction.customId, NUKE_PREFIX);
    const entry = button && pending.take(button.token);
    if (!button?.go) {
      return answer(Status.SUCCESS, "cleanupCancelled");
    }
    if (!entry || entry.guildId !== interaction.guildId || entry.userId !== interaction.user.id) {
      return answer(Status.REFUSED, "cleanupExpired");
    }
    const guild = interaction.guild;
    const channel = guild.channels.cache.get(entry.channelId);
    if (!channel) {
      return answer(Status.REFUSED, "nukeGone");
    }
    // The answer is edited before the old channel goes, in case it was asked there.
    await interaction.update({ content: text("nukeWorking", { channel: `#${channel.name}` }), components: [] });
    const audit = auditReason(interaction.user, entry.reason || "Channel reset with /nuke");
    let copy;
    try {
      copy = await channel.clone({ reason: audit });
      await copy.setPosition(channel.position).catch(() => {});
      const moved = await remapChannel(guild.id, channel.id, copy.id);
      await channel.delete(audit);
      await copy
        .send({ content: text("nukeNotice", { moderator: `<@${interaction.user.id}>` }), allowedMentions: { parse: [] } })
        .catch(() => {});
      await modLog.post(guild, () => ({
        embed: new EmbedBuilder()
          .setColor(0xed4245)
          .setAuthor(authorOf(interaction.user))
          .setDescription(
            [`**Channel reset (/nuke)**: #${channel.name} is now <#${copy.id}>, empty`, `Reason: ${entry.reason || "No reason given"}`, moved > 0 ? `${moved} bot setting${moved === 1 ? "" : "s"} moved to the new channel` : null]
              .filter(Boolean)
              .join("\n"),
          )
          .setFooter({ text: `Moderator ID ${interaction.user.id}` })
          .setTimestamp(),
      }));
    } catch (error) {
      if (!isPermissionError(error)) {
        throw error;
      }
      // A copy made before the failure would leave two channels; take it away again.
      if (copy && guild.channels.cache.has(channel.id)) {
        await remapChannel(guild.id, copy.id, channel.id).catch(() => {});
        await copy.delete(audit).catch(() => {});
      }
      return answer(Status.FAILED, "nukeBotNoPermission", { channel: `<#${channel.id}>` });
    }
    await interaction.editReply({ content: text("nukeDone", { channel: `<#${copy.id}>` }), components: [] }).catch(() => {});
    return result(Status.SUCCESS, "nukeDone", { channel: `<#${copy.id}>` });
  }

  return [
    {
      name: "massban",
      data: buildMassBanCommandData(),
      execute: executeMassBan,
      componentPrefixes: { [MASS_BAN_PREFIX]: { label: "Mass ban confirmation", handle: handleMassBanButton } },
    },
    {
      name: "nuke",
      data: buildNukeCommandData(),
      execute: executeNuke,
      componentPrefixes: { [NUKE_PREFIX]: { label: "Channel reset confirmation", handle: handleNukeButton } },
    },
  ];
}
