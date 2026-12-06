// Tells whoever started a server's free Pro trial when it is about to end,
// and again when it has ended, by DM with a link to the Pro page.
//
// A trial that ends without a word is easy to miss: the server quietly drops
// back to the free limits and nothing prompts a decision. Two short messages
// (TRIAL_SOON_MS before the end, and at the end) say what stays, what drops
// back and where to keep Pro. Each goes out once (guild_plans.trial_notice);
// someone with closed DMs simply doesn't get it. Nothing is sent when the
// server already has Pro another way (a subscription or a grant), or when the
// person has left the server.
//
// Only the main bot runs this: a DM is about the person's account with
// Rabble, not about one server's custom bot.

import { ButtonBuilder, ButtonStyle, ActionRowBuilder, EmbedBuilder } from "discord.js";
import { BRAND_COLOR } from "../guilds/guildJoin.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { sendDm } from "../utils/dms.js";
import { Plan, ProSource, TrialNotice } from "./plans.js";

export const TRIAL_REMINDER_EVERY_MS = 30 * 60 * 1000;

// The DM for one reminder: an embed and, with a dashboard, a button to the Pro page.
export function trialReminderMessage({ kind, guildName, guildId, expiresAt, language, dashboardUrl }) {
  const ended = kind === TrialNotice.ENDED;
  const values = { server: guildName, date: `<t:${Math.floor(expiresAt / 1000)}:F>` };
  const embed = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(translate(language, ended ? "trialEndedTitle" : "trialSoonTitle", values))
    .setDescription(translate(language, ended ? "trialEndedText" : "trialSoonText", values));
  const components = dashboardUrl
    ? [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`${dashboardUrl}/pro?server=${guildId}`).setLabel(translate(language, "trialKeepPro")).setEmoji("🦋"),
        ),
      ]
    : [];
  return { embeds: [embed], components };
}

// Options: send (tests)
export function createTrialReminders({ client, plans, logger, dashboardUrl, forcedLanguage, send = sendDm }) {
  let running = false;

  async function remind(row) {
    // Pro another way now (they subscribed, or a developer granted it): the
    // end of the trial changes nothing for them.
    const state = plans.get(row.guildId);
    const keptPro = state.plan === Plan.PRO && state.source !== ProSource.TRIAL;
    const guild = client.guilds.cache.get(row.guildId);
    if (row.late || keptPro || !guild || !row.startedBy) {
      return false;
    }
    const member = await guild.members.fetch(row.startedBy).catch(() => null);
    if (!member) {
      return false;
    }
    await send(
      member.user,
      trialReminderMessage({
        kind: row.kind,
        guildName: guild.name,
        guildId: guild.id,
        expiresAt: row.expiresAt,
        language: pickLanguage(guild.preferredLocale, forcedLanguage),
        dashboardUrl,
      }),
    );
    return true;
  }

  // One pass: every reminder that's due. Returns how many DMs went out.
  async function sweep() {
    if (running) {
      return 0;
    }
    running = true;
    let sent = 0;
    try {
      for (const row of plans.trialReminders()) {
        // Marked first: a reminder is never worth sending twice.
        plans.noteTrialReminder(row.guildId, row.kind);
        try {
          if (await remind(row)) {
            sent += 1;
            logger.info("Trial reminder sent", { guildId: row.guildId, kind: row.kind });
          }
        } catch (error) {
          // Closed DMs are the usual reason; the dashboard's Plan card says it too.
          logger.debug?.("Couldn't send a trial reminder", { guildId: row.guildId, kind: row.kind, error });
        }
      }
    } finally {
      running = false;
    }
    return sent;
  }

  let timer = null;
  return {
    sweep,
    start() {
      clearInterval(timer);
      timer = setInterval(() => sweep().catch((error) => logger.error("Couldn't check trial reminders", { error })), TRIAL_REMINDER_EVERY_MS);
      timer.unref();
      sweep().catch((error) => logger.error("Couldn't check trial reminders", { error }));
    },
    stop: () => clearInterval(timer),
  };
}
