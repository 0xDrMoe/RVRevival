// /pro: the server's plan in a private reply (free, a trial and when it ends,
// or Pro and who gives it), with what Pro does and buttons to get it:
//
//   Try Pro free     the server owner starts the server's one 7-day trial
//                    right here (plans/plans.js startTrial), as on the
//                    dashboard's Overview
//   Put my Pro here  the Pro page for this server: a manager picks it there,
//                    a member backs it with their own subscription
//                    (/pro?back=<id>, routes/billing.js), unless its managers
//                    turned member backing off (Setting.MEMBER_BACKING)
//   Compare plans    the Free vs Pro table
//
// `upsell(interaction, outcome)` is the same offer after a command or button
// that was refused for a free plan's limit (its values carry a Pro `note`,
// plans.js limitValues). The interaction handler calls it; each person sees it
// at most once per UPSELL_EVERY_MS in a server, and never on a Pro server.
// Every feature stays free: this only ever offers more room.

import { ActionRowBuilder, ButtonBuilder, ButtonStyle, InteractionContextType, MessageFlags, SlashCommandBuilder } from "discord.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { Plan, ProSource, TRIAL_DAYS, TrialUnavailable } from "../plans/plans.js";
import { SERVERS_PER_SUBSCRIPTION } from "../plans/subscriptions.js";
import { PRO_PRICES } from "../dashboard/public/planLimits.js";
import { Setting } from "../settings/guildSettings.js";
import { withDescription } from "./moderation.js";

const COMMAND_NAME = "pro";
export const PRO_TRIAL_PREFIX = "protrial";
export const UPSELL_EVERY_MS = 10 * 60 * 1000;
// Remembered upsells (person and server) before the oldest are forgotten.
const MAX_UPSELLS_REMEMBERED = 5000;
const timestamp = (at, style) => `<t:${Math.floor(at / 1000)}:${style}>`;

export function buildProCommandData() {
  return withDescription(new SlashCommandBuilder().setName(COMMAND_NAME).setContexts(InteractionContextType.Guild), "proCommandDescription").toJSON();
}

// "$4.99" in the reader's language.
function monthlyPrice(language) {
  const { amount, currency } = PRO_PRICES.month;
  try {
    return new Intl.NumberFormat(language, { style: "currency", currency: currency.toUpperCase() }).format(amount / 100);
  } catch {
    return `${(amount / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

// Options: plans (PlanStore; without it every server reads as free and no
// trial can start), guildSettings, forcedLanguage, dashboardUrl, logger, now
export function createProCommand({ plans = null, guildSettings, forcedLanguage, dashboardUrl, logger, now = Date.now }) {
  const lastUpsell = new Map();

  const stateOf = (guildId) => plans?.get(guildId) ?? { plan: Plan.FREE, source: null, expiresAt: null, trialAvailable: false, subscriber: null };
  const isOwner = (interaction) => Boolean(interaction.guild?.ownerId) && interaction.guild.ownerId === interaction.user.id;
  const backingAllowed = (guildId) => guildSettings?.get(guildId, Setting.MEMBER_BACKING) !== false;

  // The buttons under the reply: only what this person can use.
  function buttons(interaction, state, text) {
    const { guildId } = interaction;
    const row = new ActionRowBuilder();
    if (plans && state.plan !== Plan.PRO && state.trialAvailable && isOwner(interaction)) {
      row.addComponents(
        new ButtonBuilder().setStyle(ButtonStyle.Primary).setCustomId(`${PRO_TRIAL_PREFIX}:go`).setLabel(text("proTryFree", { days: TRIAL_DAYS })).setEmoji("✨"),
      );
    }
    if (dashboardUrl && state.plan !== Plan.PRO && backingAllowed(guildId)) {
      row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`${dashboardUrl}/pro?back=${guildId}`).setLabel(text("proPutMine")));
    }
    if (dashboardUrl) {
      row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`${dashboardUrl}/pro?section=compare`).setLabel(text("proCompare")));
    }
    return row.components.length > 0 ? [row] : [];
  }

  // What the free plan's people can do about it, as a line.
  function offerLine(interaction, state, text) {
    if (state.trialAvailable && plans) {
      return isOwner(interaction) ? text("proTrialOwner", { days: TRIAL_DAYS }) : text("proTrialAskOwner", { days: TRIAL_DAYS });
    }
    return backingAllowed(interaction.guildId) ? text("proBackAnyone", { count: SERVERS_PER_SUBSCRIPTION }) : "";
  }

  async function execute(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const text = (key, values) => translate(language, key, values);
    if (!interaction.inGuild()) {
      await interaction.reply({ content: text("guildOnly"), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      return result(Status.REFUSED, "guildOnly");
    }
    const state = stateOf(interaction.guildId);
    const name = interaction.guild?.name ?? "";
    const lines = [];
    if (state.plan === Plan.PRO && state.source === ProSource.TRIAL && state.expiresAt) {
      lines.push(text("proStatusTrial", { server: name, date: timestamp(state.expiresAt, "D"), when: timestamp(state.expiresAt, "R") }));
      lines.push(text("proAfterTrial", { price: monthlyPrice(language), count: SERVERS_PER_SUBSCRIPTION }));
    } else if (state.plan === Plan.PRO) {
      lines.push(state.subscriber ? text("proStatusFrom", { server: name, user: `<@${state.subscriber}>` }) : text("proStatusPro", { server: name }));
      lines.push(text("proThanks"));
    } else {
      lines.push(text("proStatusFree", { server: name }));
      lines.push(text("proWhat", { price: monthlyPrice(language), count: SERVERS_PER_SUBSCRIPTION }));
      const offer = offerLine(interaction, state, text);
      if (offer) {
        lines.push(offer);
      }
    }
    lines.push(`-# ${text("proPromise")}`);
    await interaction.reply({ content: lines.join("\n"), components: buttons(interaction, state, text), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    return result(Status.SUCCESS);
  }

  // Try Pro free: the owner starts the server's one trial.
  async function startTrial(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const respond = async (status, key, values = {}) => {
      await interaction.reply({ content: translate(language, key, values), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      return result(status, key, values);
    };
    if (!interaction.inGuild() || !plans) {
      return respond(Status.REFUSED, "guildOnly");
    }
    if (!isOwner(interaction)) {
      return respond(Status.REFUSED, "proTrialOwnerOnly");
    }
    let state;
    try {
      state = plans.startTrial(interaction.guildId, { by: interaction.user.id });
    } catch (error) {
      if (error instanceof TrialUnavailable) {
        return respond(Status.REFUSED, error.reason === "used" ? "proTrialUsed" : "proTrialHasPro");
      }
      throw error;
    }
    logger?.info("Pro trial started", { guildId: interaction.guildId, userId: interaction.user.id, from: "discord" });
    return respond(Status.SUCCESS, "proTrialStarted", { date: timestamp(state.expiresAt, "D"), when: timestamp(state.expiresAt, "R"), days: TRIAL_DAYS });
  }

  // After a refusal for a free plan's limit: the offer, privately, now and
  // then. Never throws.
  async function upsell(interaction, outcome) {
    try {
      if (outcome?.status !== Status.REFUSED || !outcome.values?.note || !interaction.inCachedGuild?.() || !(interaction.replied || interaction.deferred)) {
        return false;
      }
      const state = stateOf(interaction.guildId);
      if (state.plan === Plan.PRO) {
        return false;
      }
      const key = `${interaction.guildId}:${interaction.user.id}`;
      const at = now();
      if (at - (lastUpsell.get(key) ?? -Infinity) < UPSELL_EVERY_MS) {
        return false;
      }
      lastUpsell.delete(key);
      lastUpsell.set(key, at);
      if (lastUpsell.size > MAX_UPSELLS_REMEMBERED) {
        lastUpsell.delete(lastUpsell.keys().next().value);
      }
      const language = pickLanguage(interaction.locale, forcedLanguage);
      const text = (name, values) => translate(language, name, values);
      const lines = [text("proUpsell", { count: SERVERS_PER_SUBSCRIPTION })];
      const offer = offerLine(interaction, state, text);
      if (offer) {
        lines.push(offer);
      }
      const components = buttons(interaction, state, text);
      if (components.length === 0) {
        return false;
      }
      await interaction.followUp({ content: lines.join("\n"), components, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      return true;
    } catch (error) {
      logger?.debug("Couldn't offer Pro after a limit", { error });
      return false;
    }
  }

  return {
    name: COMMAND_NAME,
    data: buildProCommandData(),
    execute,
    upsell,
    componentPrefixes: { [PRO_TRIAL_PREFIX]: { label: "Pro trial button", handle: startTrial } },
  };
}
