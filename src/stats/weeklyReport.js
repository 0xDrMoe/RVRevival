// The weekly server report: every Monday (UTC) the bot posts last week's
// numbers in the staff channel picked on the dashboard's Logging page
// (Setting.WEEKLY_REPORT_CHANNEL): who joined and left, moderation cases,
// tickets and the most used commands, with a button to the dashboard.
//
// It gives staff a reason to look in once a week without opening the
// dashboard, and shows what the bot did for them. Counts only, all from what
// the bot already keeps (member joins and leaves, cases, tickets, command
// counts); nothing new is stored but the week of the last post.
//
// Like the weekly leaderboard: the first check after a channel is picked only
// remembers the current week, so the first report is the next Monday's, and
// each week is marked before posting, so a restart never posts twice. A week
// with nothing to say isn't posted.

import { EmbedBuilder } from "discord.js";
import { accentColor, withBrandFooter } from "../branding/branding.js";
import { dashboardButtonRow } from "../commands/dashboard.js";
import { BRAND_COLOR } from "../guilds/guildJoin.js";
import { servedGuilds } from "../guilds/guildScope.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { weekNumber, weekStartDay } from "../leveling/weeklyBoard.js";
import { MemberEvent } from "../members/memberEventStore.js";
import { ProFeature } from "../dashboard/public/proFeatures.js";
import { hasFeature } from "../plans/plans.js";
import { Setting } from "../settings/guildSettings.js";
import { openDatabase } from "../storage/database.js";

export const CHECK_EVERY_MS = 10 * 60 * 1000;
export const TOP_COMMANDS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

export class WeeklyReportStore {
  #statements;

  constructor(database = ":memory:") {
    const db = typeof database === "string" ? openDatabase(database) : database;
    this.#statements = {
      get: db.prepare("SELECT week FROM weekly_report_posts WHERE guild_id = ?"),
      set: db.prepare("INSERT INTO weekly_report_posts (guild_id, week) VALUES (?, ?) ON CONFLICT (guild_id) DO UPDATE SET week = excluded.week"),
    };
  }

  // The last week reported (or remembered), or undefined.
  get(guildId) {
    const row = this.#statements.get.get(guildId);
    return row ? Number(row.week) : undefined;
  }

  set(guildId, week) {
    this.#statements.set.run(guildId, week);
  }
}

// One week's numbers for a server, from `from` up to (not including) `to`.
export function weekNumbers({ guildId, from, to, memberEvents, cases, tickets, commandUsage }) {
  // Days are counted from 1 January 1970 (UTC); only the week's own seven.
  const lastDay = Math.floor((to - 1) / DAY_MS);
  const perDay = cases.caseStats(guildId, { since: from }).perDay.filter((entry) => entry.day <= lastDay);
  const byAction = new Map();
  for (const { action, total } of perDay) {
    byAction.set(action, (byAction.get(action) ?? 0) + total);
  }
  const ticketStats = tickets.stats(guildId, from);
  const commands = commandUsage.top(guildId, { days: 7, limit: TOP_COMMANDS, now: to - 1 });
  return {
    joins: memberEvents.countBetween(guildId, MemberEvent.JOIN, from, to),
    leaves: memberEvents.countBetween(guildId, MemberEvent.LEAVE, from, to),
    cases: [...byAction.values()].reduce((sum, total) => sum + total, 0),
    caseActions: [...byAction.entries()].sort((a, b) => b[1] - a[1]),
    ticketsOpened: ticketStats.opened,
    ticketsClosed: ticketStats.closed,
    ticketRating: ticketStats.averageRating,
    commandsRun: commands.total,
    topCommands: commands.top,
  };
}

// Whether a week has anything worth a post.
export const isQuietWeek = (numbers) => numbers.joins + numbers.leaves + numbers.cases + numbers.ticketsOpened + numbers.ticketsClosed + numbers.commandsRun === 0;

const count = (value) => value.toLocaleString("en-US");
const signed = (value) => (value > 0 ? `+${count(value)}` : count(value));

// The post itself.
export function buildWeeklyReport({ numbers, language, from, to, color, memberCount = null, guildName }) {
  const text = (key, values) => translate(language, key, values);
  const net = numbers.joins - numbers.leaves;
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(text("weeklyReportTitle", { server: guildName }))
    .setDescription(text("weeklyReportIntro", { from: `<t:${Math.floor(from / 1000)}:D>`, to: `<t:${Math.floor((to - DAY_MS) / 1000)}:D>` }))
    .addFields({
      name: text("weeklyReportMembers"),
      value: [
        text("weeklyReportJoined", { joined: count(numbers.joins), left: count(numbers.leaves), net: signed(net) }),
        memberCount === null ? null : text("weeklyReportMemberCount", { count: count(memberCount) }),
      ]
        .filter(Boolean)
        .join("\n"),
      inline: true,
    });
  embed.addFields({
    name: text("weeklyReportModeration"),
    value:
      numbers.cases === 0
        ? text("weeklyReportNoCases")
        : [text("weeklyReportCases", { count: count(numbers.cases) }), numbers.caseActions.map(([action, total]) => `${action} ${count(total)}`).join(" · ")].join("\n"),
    inline: true,
  });
  if (numbers.ticketsOpened + numbers.ticketsClosed > 0) {
    embed.addFields({
      name: text("weeklyReportTickets"),
      value: [
        text("weeklyReportTicketCounts", { opened: count(numbers.ticketsOpened), closed: count(numbers.ticketsClosed) }),
        numbers.ticketRating === null ? null : text("weeklyReportTicketRating", { rating: numbers.ticketRating.toFixed(1) }),
      ]
        .filter(Boolean)
        .join("\n"),
      inline: true,
    });
  }
  if (numbers.commandsRun > 0) {
    embed.addFields({
      name: text("weeklyReportCommands"),
      value: [text("weeklyReportCommandCount", { count: count(numbers.commandsRun) }), numbers.topCommands.map(({ command, uses }) => `\`/${command}\` ${count(uses)}`).join(" · ")].join("\n"),
    });
  }
  return embed.setFooter({ text: text("weeklyReportFooter") });
}

export function createWeeklyReport({ client, guildSettings, store, memberEvents, cases, tickets, commandUsage, logger, dashboardUrl, forcedLanguage, intervalMs = CHECK_EVERY_MS, now = Date.now }) {
  let timer;
  let running = false;

  async function postFor(guild, week) {
    const channelId = guildSettings.get(guild.id, Setting.WEEKLY_REPORT_CHANNEL);
    // The report comes with Pro (a server that had it before 3.67.0 keeps
    // it). Without it the week isn't marked, so the first report after
    // getting Pro is the next Monday's, as after picking a channel.
    if (!channelId || !hasFeature(guild.id, ProFeature.WEEKLY_REPORT)) {
      return false;
    }
    const saved = store.get(guild.id);
    if (saved === undefined) {
      store.set(guild.id, week);
      return false;
    }
    if (saved >= week) {
      return false;
    }
    // Marked first, so a crash can't post the same week twice.
    store.set(guild.id, week);
    const from = weekStartDay(week - 1) * DAY_MS;
    const to = from + 7 * DAY_MS;
    const numbers = weekNumbers({ guildId: guild.id, from, to, memberEvents, cases, tickets, commandUsage });
    const channel = guild.channels.cache.get(channelId);
    if (isQuietWeek(numbers) || !channel?.isTextBased?.()) {
      return false;
    }
    const language = pickLanguage(guild.preferredLocale, forcedLanguage);
    const embed = buildWeeklyReport({ numbers, language, from, to, color: accentColor(guildSettings, guild.id, BRAND_COLOR), memberCount: guild.memberCount ?? null, guildName: guild.name });
    await channel.send({
      embeds: [withBrandFooter(embed, guildSettings, guild.id)],
      components: dashboardUrl ? [dashboardButtonRow(`${dashboardUrl}/g/${guild.id}`, translate(language, "dashboardOpen"))] : [],
      allowedMentions: { parse: [] },
    });
    return true;
  }

  // Checks every server. Never runs twice at once. Returns how many reports went out.
  async function sweep() {
    if (running) {
      return 0;
    }
    running = true;
    let posted = 0;
    try {
      const week = weekNumber(now());
      for (const guild of servedGuilds(client)) {
        try {
          if (await postFor(guild, week)) {
            posted += 1;
          }
        } catch (error) {
          logger.warn("Couldn't post the weekly report; check the bot's permissions in that channel", { guildId: guild.id, error });
        }
      }
    } finally {
      running = false;
    }
    return posted;
  }

  return {
    sweep,
    start() {
      clearInterval(timer);
      timer = setInterval(() => sweep().catch((error) => logger.error("Couldn't check the weekly reports", { error })), intervalMs);
      timer.unref();
      sweep().catch((error) => logger.error("Couldn't check the weekly reports", { error }));
    },
    stop: () => clearInterval(timer),
  };
}
