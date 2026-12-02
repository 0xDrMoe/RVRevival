// The Accept and Deny buttons under a ban appeal's staff message
// (appealMessage.js). Pressing one asks for an optional reason, then decides
// the appeal like the dashboard does: accepting lifts the ban and records an
// unban case, and the person is DMed either way. The message then shows who
// decided and loses its buttons.
//
// Only people who manage the server, or have a role picked on the dashboard's
// Ban appeals page, may decide; anyone else is told so privately.

import { LabelBuilder, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle } from "discord.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { CaseAction } from "../moderation/caseStore.js";
import { Setting } from "../settings/guildSettings.js";
import { sendDm } from "../utils/dms.js";
import { AppealStatus } from "./appealStore.js";
import {
  acceptedCaseReason,
  APPEAL_BUTTON_PREFIX,
  APPEAL_FORM_PREFIX,
  APPEAL_REASON_INPUT,
  appealFormId,
  appealMessage,
  canDecideAppeals,
  decideAppeal,
  Decision,
  decisionDm,
  parseAppealId,
} from "./appealMessage.js";
import { normalizeAppeals } from "./config.js";

export const MAX_DECISION_REASON = 512;

// Options:
//   appeals        the AppealStore
//   guildSettings  for the Ban appeals settings (roles that may decide)
//   moderation     the moderation service: lifts the ban and records the case
//   forcedLanguage BOT_LANGUAGE
//   dashboardUrl   for the "Open on dashboard" button
//   logger
//   dm             sends a DM (tests)
// Returns { componentPrefixes } to add to a command (see commands/index.js).
export function createAppealButtons({ appeals, guildSettings, moderation, forcedLanguage, dashboardUrl, logger, dm = sendDm }) {
  const privately = async (interaction, key, values = {}, status = Status.REFUSED) => {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const payload = { content: translate(language, key, values), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
    await (interaction.deferred || interaction.replied ? interaction.followUp(payload) : interaction.reply(payload));
    return result(status, key, values);
  };

  const serverLanguage = (guild) => pickLanguage(guild.preferredLocale, forcedLanguage);

  // The pressed appeal, or a refusal already sent: { appeal, decision } | { outcome }.
  async function checkPress(interaction) {
    if (!interaction.inCachedGuild()) {
      return { outcome: await privately(interaction, "guildOnly") };
    }
    const parsed = parseAppealId(interaction.customId);
    const appeal = parsed && appeals.get(interaction.guildId, parsed.number);
    if (!appeal) {
      return { outcome: await privately(interaction, "appealButtonGone") };
    }
    const config = normalizeAppeals(guildSettings.get(interaction.guildId, Setting.APPEALS));
    const allowed = canDecideAppeals({ permissions: interaction.memberPermissions, roleIds: interaction.member.roles.cache.keys(), config });
    if (!allowed) {
      return { outcome: await privately(interaction, "appealButtonNotAllowed", { number: appeal.number }) };
    }
    if (appeal.status !== AppealStatus.OPEN) {
      // The message may be from before someone decided on the dashboard: fix it.
      await interaction.message?.edit(appealMessage(appeal, { language: serverLanguage(interaction.guild), dashboardUrl })).catch(() => {});
      return { outcome: await privately(interaction, "appealButtonDecided", { number: appeal.number, who: appeal.decidedBy ? `<@${appeal.decidedBy}>` : "—" }) };
    }
    return { appeal, decision: parsed.decision };
  }

  // A button: asks for the reason (optional).
  async function pressed(interaction) {
    const { appeal, decision, outcome } = await checkPress(interaction);
    if (outcome) {
      return outcome;
    }
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const accept = decision === Decision.ACCEPT;
    const input = new TextInputBuilder()
      .setCustomId(APPEAL_REASON_INPUT)
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(false)
      .setMaxLength(MAX_DECISION_REASON)
      .setPlaceholder(translate(language, "appealFormReasonPlaceholder").slice(0, 100));
    const form = new ModalBuilder()
      .setCustomId(appealFormId(appeal.number, decision))
      .setTitle(translate(language, accept ? "appealFormAcceptTitle" : "appealFormDenyTitle", { number: appeal.number }).slice(0, 45))
      .addLabelComponents(
        new LabelBuilder()
          .setLabel(translate(language, "appealFormReasonLabel").slice(0, 45))
          .setDescription(translate(language, accept ? "appealFormAcceptHelp" : "appealFormDenyHelp").slice(0, 100))
          .setTextInputComponent(input),
      );
    await interaction.showModal(form);
    return undefined;
  }

  // The reason form: decides the appeal and updates the message.
  async function submitted(interaction) {
    const { appeal, decision, outcome } = await checkPress(interaction);
    if (outcome) {
      return outcome;
    }
    const reason = (interaction.fields.getTextInputValue(APPEAL_REASON_INPUT) ?? "").trim().slice(0, MAX_DECISION_REASON) || null;
    const fromMessage = interaction.isFromMessage?.() ?? false;
    // Lifting the ban and DMing can take longer than Discord's 3 seconds.
    if (fromMessage) {
      await interaction.deferUpdate();
    } else {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    }

    const { guild } = interaction;
    const language = serverLanguage(guild);
    const fetched = await interaction.client.users.fetch(appeal.userId).catch(() => null);
    const user = fetched ?? { id: appeal.userId, tag: appeal.userTag ?? appeal.userId, username: appeal.userTag ?? appeal.userId, bot: false };
    const moderator = interaction.user;
    const caseReason = acceptedCaseReason(appeal.number, reason);

    const done = await decideAppeal({
      appeals,
      guildId: guild.id,
      number: appeal.number,
      decision,
      reason,
      decidedBy: moderator.id,
      liftBan: () => moderation.unban({ guild, user, moderator, reason: caseReason }),
      recordCase: () => moderation.recordCase({ guild, action: CaseAction.UNBAN, user, moderator, reason: caseReason }),
      // Closed DMs are normal; someone who shares no server with the bot can't be DMed.
      notify: () => (fetched ? dm(fetched, { content: decisionDm(language, decision, guild.name, reason), allowedMentions: { parse: [] } }) : undefined),
      refresh: async (decided) => {
        const payload = appealMessage(decided, { language, dashboardUrl });
        if (fromMessage && interaction.message?.id === decided.messageId) {
          await interaction.editReply(payload);
          return;
        }
        // Pressed on a copy of the message (or an old one): update the one on record.
        const channel = decided.channelId ? await guild.channels.fetch(decided.channelId).catch(() => null) : null;
        const message = channel?.isTextBased() ? await channel.messages.fetch(decided.messageId).catch(() => null) : null;
        await message?.edit(payload);
        if (fromMessage && interaction.message && interaction.message.id !== decided.messageId) {
          await interaction.editReply(payload);
        }
      },
      logger,
    });

    const values = { number: appeal.number };
    switch (done.error) {
      case "not-found":
        return privately(interaction, "appealButtonGone");
      case "already-decided":
        return privately(interaction, "appealButtonDecided", { number: appeal.number, who: done.appeal?.decidedBy ? `<@${done.appeal.decidedBy}>` : "—" });
      case "unban-failed":
        return privately(interaction, "appealButtonUnbanFailed", values, Status.FAILED);
      default:
        break;
    }
    const key = decision === Decision.ACCEPT ? "appealButtonAccepted" : "appealButtonDenied";
    if (!fromMessage) {
      return privately(interaction, key, values, Status.SUCCESS);
    }
    return result(Status.SUCCESS, key, values);
  }

  return {
    componentPrefixes: {
      [APPEAL_BUTTON_PREFIX]: { label: "Ban appeal button", handle: pressed },
      [APPEAL_FORM_PREFIX]: { label: "Ban appeal decision", handle: submitted },
    },
  };
}
