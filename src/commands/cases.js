// Looking up and correcting moderation cases:
//
//   /case view number:12                 show one case
//   /case reason number:12 reason:…      change its reason (the mod-log post is updated too)
//   /case delete number:12               delete it (Manage Server only)
//   /modlogs user:@someone               a member's case history, newest first
//   /clearwarns user:@someone            delete all their warnings (Manage Server only)
//   /modstats [period] [moderator]       how many actions each moderator took
//
// Usable by members with Moderate Members or the mod role from /settings.

import {
  EmbedBuilder,
  escapeMarkdown,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  time,
  TimestampStyles,
} from "discord.js";
import { discordLocalizations, pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { isModerator } from "../moderation/checks.js";
import { CaseAction } from "../moderation/caseStore.js";
import { actionName, buildActionLogEmbed, buildCaseEmbed, noModLog } from "../moderation/modLog.js";
import { withDescription } from "./moderation.js";
import { LogRoute } from "../logs/logRoutes.js";

const MAX_REASON_LENGTH = 512;
// Cases listed by /modlogs; an embed holds 4096 characters.
const MODLOGS_LIMIT = 20;

const numberOption = (option) =>
  withDescription(option.setName("number"), "caseNumberOptionDescription").setRequired(true).setMinValue(1);

export function buildCaseCommandData() {
  const command = new SlashCommandBuilder()
    .setName("case")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers);
  return withDescription(command, "caseCommandDescription")
    .addSubcommand((sub) => withDescription(sub.setName("view"), "caseViewDescription").addIntegerOption(numberOption))
    .addSubcommand((sub) =>
      withDescription(sub.setName("reason"), "caseReasonDescription")
        .addIntegerOption(numberOption)
        .addStringOption((option) =>
          withDescription(option.setName("reason"), "caseReasonOptionDescription")
            .setRequired(true)
            .setMaxLength(MAX_REASON_LENGTH),
        ),
    )
    .addSubcommand((sub) => withDescription(sub.setName("delete"), "caseDeleteDescription").addIntegerOption(numberOption))
    .toJSON();
}

export function buildModlogsCommandData() {
  const command = new SlashCommandBuilder()
    .setName("modlogs")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers);
  return withDescription(command, "modlogsCommandDescription")
    .addUserOption((option) => withDescription(option.setName("user"), "modlogsUserOptionDescription").setRequired(true))
    .addStringOption((option) =>
      withDescription(option.setName("type"), "modlogsTypeOptionDescription").addChoices(
        ...Object.values(CaseAction).map((action) => ({
          name: translate("en", ACTION_KEYS[action]),
          name_localizations: discordLocalizations(ACTION_KEYS[action]),
          value: action,
        })),
      ),
    )
    .toJSON();
}

// Choice names for /modlogs type, the same words cases use.
const ACTION_KEYS = {
  [CaseAction.BAN]: "caseActionBan",
  [CaseAction.SOFTBAN]: "caseActionSoftban",
  [CaseAction.UNBAN]: "caseActionUnban",
  [CaseAction.KICK]: "caseActionKick",
  [CaseAction.TIMEOUT]: "caseActionTimeout",
  [CaseAction.UNTIMEOUT]: "caseActionUntimeout",
  [CaseAction.WARN]: "caseActionWarn",
  [CaseAction.NOTE]: "caseActionNote",
};

// One line per case: "**#12** Ban · 3 days ago · reason".
export function buildModlogsEmbed(user, cases, total, language) {
  const text = (key, values) => translate(language, key, values);
  const lines = cases.map((moderationCase) => {
    const when = time(Math.floor(moderationCase.createdAt / 1000), TimestampStyles.RelativeTime);
    let reason = moderationCase.reason ?? text("caseNoReason");
    if (reason.length > 80) {
      reason = `${reason.slice(0, 79)}…`;
    }
    return `**#${moderationCase.number}** ${actionName(language, moderationCase)} · ${when} · ${escapeMarkdown(reason.replace(/\s+/g, " "))}`;
  });
  const footer = [text("caseFooter", { id: user.id })];
  if (total > cases.length) {
    footer.unshift(text("modlogsMore", { shown: cases.length, total }));
  }
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(text("modlogsTitle", { user: user.tag ?? user.username ?? user.id }))
    .setDescription(lines.join("\n"))
    .setFooter({ text: footer.join(" · ") });
}

// Shared checks and reply helpers for both commands.
function begin(interaction, { guildSettings, forcedLanguage }) {
  const language = pickLanguage(interaction.locale, forcedLanguage);
  const text = (key, values) => translate(language, key, values);
  const answer = async (status, key, values = {}) => {
    await interaction.reply({ content: text(key, values), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    return result(status, key, values);
  };
  let refusal;
  if (!interaction.inCachedGuild()) {
    refusal = () => answer(Status.REFUSED, "guildOnly");
  } else if (!isModerator(interaction, PermissionFlagsBits.ModerateMembers, guildSettings)) {
    refusal = () => answer(Status.REFUSED, "modNoPermission", { permission: text("permModerateMembers") });
  }
  return { language, text, answer, refusal };
}

// Options:
//   guildSettings    for the staff role (GuildSettings)
//   moderation       the moderation service (see moderation/moderationService.js)
//   forcedLanguage   reply in this language for everyone (BOT_LANGUAGE)
export function createCaseCommand({ guildSettings, moderation, forcedLanguage }) {
  async function execute(interaction) {
    const { language, answer, refusal } = begin(interaction, { guildSettings, forcedLanguage });
    if (refusal) {
      return refusal();
    }
    const guild = interaction.guild;
    const number = interaction.options.getInteger("number", true);
    const values = { number };

    switch (interaction.options.getSubcommand()) {
      case "view": {
        const moderationCase = moderation.store.getCase(guild.id, number);
        if (!moderationCase) {
          return answer(Status.REFUSED, "caseNotFound", values);
        }
        await interaction.reply({
          embeds: [buildCaseEmbed(moderationCase, language)],
          flags: MessageFlags.Ephemeral,
          allowedMentions: { parse: [] },
        });
        return result(Status.SUCCESS);
      }
      case "reason": {
        const reason = interaction.options.getString("reason", true).trim();
        const updated = await moderation.updateReason(guild, number, reason);
        if (!updated) {
          return answer(Status.REFUSED, "caseNotFound", values);
        }
        return answer(Status.SUCCESS, "caseReasonUpdated", values);
      }
      case "delete": {
        // Deleting erases history, so only admins can do it.
        if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
          return answer(Status.REFUSED, "caseDeleteNoPermission");
        }
        if (!moderation.store.deleteCase(guild.id, number)) {
          return answer(Status.REFUSED, "caseNotFound", values);
        }
        return answer(Status.SUCCESS, "caseDeleted", values);
      }
    }
    return answer(Status.FAILED, "unexpected");
  }

  return { name: "case", data: buildCaseCommandData(), execute };
}

export function createModlogsCommand({ guildSettings, moderation, forcedLanguage }) {
  async function execute(interaction) {
    const { language, answer, refusal } = begin(interaction, { guildSettings, forcedLanguage });
    if (refusal) {
      return refusal();
    }
    const user = interaction.options.getUser("user", true);
    const type = Object.values(CaseAction).includes(interaction.options.getString?.("type")) ? interaction.options.getString("type") : undefined;
    const counts = moderation.store.countCases(interaction.guildId, user.id);
    const total = type ? (counts[type] ?? 0) : Object.values(counts).reduce((sum, count) => sum + count, 0);
    if (total === 0) {
      return type
        ? answer(Status.SUCCESS, "modlogsNoneOfType", { user: `<@${user.id}>`, type: translate(language, ACTION_KEYS[type]) })
        : answer(Status.SUCCESS, "modlogsNone", { user: `<@${user.id}>` });
    }
    const cases = moderation.store.listCases(interaction.guildId, user.id, MODLOGS_LIMIT, type);
    await interaction.reply({
      embeds: [buildModlogsEmbed(user, cases, total, language)],
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
    return result(Status.SUCCESS);
  }

  return { name: "modlogs", data: buildModlogsCommandData(), execute };
}

export function buildClearWarnsCommandData() {
  const command = new SlashCommandBuilder()
    .setName("clearwarns")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);
  return withDescription(command, "clearwarnsCommandDescription")
    .addUserOption((option) => withDescription(option.setName("user"), "modlogsUserOptionDescription").setRequired(true))
    .toJSON();
}

// /clearwarns user:@someone deletes all of a member's warnings (Manage Server
// only, since it erases history). Other cases are kept.
export function createClearWarnsCommand({ moderation, modLog = noModLog, forcedLanguage }) {
  async function execute(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const answer = async (status, key, values = {}) => {
      await interaction.reply({
        content: translate(language, key, values),
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });
      return result(status, key, values);
    };
    if (!interaction.inCachedGuild()) {
      return answer(Status.REFUSED, "guildOnly");
    }
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
      return answer(Status.REFUSED, "caseDeleteNoPermission");
    }
    const user = interaction.options.getUser("user", true);
    const values = { user: `<@${user.id}>` };
    const count = moderation.store.deleteCasesOfUser(interaction.guildId, user.id, CaseAction.WARN);
    if (count === 0) {
      return answer(Status.REFUSED, "clearwarnsNone", values);
    }
    await modLog.post(interaction.guild, () => ({
      embed: buildActionLogEmbed({
        moderator: interaction.user,
        summary: `**Warnings cleared** · ${count} for <@${user.id}>`,
        color: 0x99aab5,
      }),
    }), { route: LogRoute.WARNINGS_CLEARED });
    return answer(Status.SUCCESS, "clearwarnsDone", { ...values, count });
  }

  return { name: "clearwarns", data: buildClearWarnsCommandData(), execute };
}

// /modstats periods, in days ("all" for every case).
export const MODSTATS_PERIODS = Object.freeze(["7", "30", "90", "all"]);
// Moderators listed without `moderator`; an embed holds 4096 characters.
const MODSTATS_LIMIT = 15;
// The order actions are listed in.
const ACTION_ORDER = [
  CaseAction.WARN,
  CaseAction.TIMEOUT,
  CaseAction.KICK,
  CaseAction.SOFTBAN,
  CaseAction.BAN,
  CaseAction.UNBAN,
  CaseAction.UNTIMEOUT,
  CaseAction.NOTE,
];

export function buildModstatsCommandData() {
  const command = new SlashCommandBuilder()
    .setName("modstats")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers);
  return withDescription(command, "modstatsCommandDescription")
    .addStringOption((option) =>
      withDescription(option.setName("period"), "modstatsPeriodOptionDescription").addChoices(
        ...MODSTATS_PERIODS.map((value) => ({
          name: translate("en", `modstatsPeriod_${value}`),
          name_localizations: discordLocalizations(`modstatsPeriod_${value}`),
          value,
        })),
      ),
    )
    .addUserOption((option) => withDescription(option.setName("moderator"), "modstatsModeratorOptionDescription"))
    .toJSON();
}

// "3 warnings · 1 ban" in `language`.
function actionSummary(actions, language) {
  return ACTION_ORDER.filter((action) => actions[action])
    .map((action) => `${actions[action]} × ${actionName(language, { action })}`)
    .join(" · ");
}

export function buildModstatsEmbed(stats, { language, period, moderator }) {
  const text = (key, values) => translate(language, key, values);
  const periodName = text(`modstatsPeriod_${period}`);
  const embed = new EmbedBuilder().setColor(0x5865f2);
  if (moderator) {
    const person = stats[0];
    embed
      .setTitle(text("modstatsTitleOne", { moderator: moderator.tag ?? moderator.username ?? moderator.id }))
      .setDescription(
        person
          ? [text("modstatsTotal", { count: person.total }), "", ...ACTION_ORDER.filter((action) => person.actions[action]).map(
              (action) => `**${actionName(language, { action })}:** ${person.actions[action]}`,
            )].join("\n")
          : text("modstatsNoneOne"),
      );
  } else {
    const shown = stats.slice(0, MODSTATS_LIMIT);
    const total = stats.reduce((sum, person) => sum + person.total, 0);
    embed
      .setTitle(text("modstatsTitle"))
      .setDescription(
        [
          text("modstatsTotal", { count: total }),
          "",
          ...shown.map((person, index) => `**${index + 1}.** <@${person.id}> · **${person.total}**\n-# ${actionSummary(person.actions, language)}`),
        ].join("\n"),
      );
    if (stats.length > shown.length) {
      embed.setFooter({ text: text("modstatsMore", { shown: shown.length, total: stats.length }) + ` · ${periodName}` });
      return embed;
    }
  }
  return embed.setFooter({ text: periodName });
}

// /modstats: how many actions each moderator (or one) took, for staff reviews.
export function createModstatsCommand({ guildSettings, moderation, forcedLanguage, now = Date.now }) {
  async function execute(interaction) {
    const { language, answer, refusal } = begin(interaction, { guildSettings, forcedLanguage });
    if (refusal) {
      return refusal();
    }
    const period = interaction.options.getString("period") ?? "30";
    const moderator = interaction.options.getUser("moderator") ?? null;
    const since = period === "all" ? 0 : now() - Number(period) * 24 * 60 * 60 * 1000;
    const stats = moderation.store.moderatorStats(interaction.guildId, { since, moderatorId: moderator?.id ?? null });
    if (!moderator && stats.length === 0) {
      return answer(Status.SUCCESS, "modstatsNone", { period: translate(language, `modstatsPeriod_${period}`) });
    }
    await interaction.reply({
      embeds: [buildModstatsEmbed(stats, { language, period, moderator })],
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
    return result(Status.SUCCESS);
  }

  return { name: "modstats", data: buildModstatsCommandData(), execute };
}
