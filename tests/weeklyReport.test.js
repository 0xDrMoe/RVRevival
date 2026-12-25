import { describe, expect, it, vi } from "vitest";
import { weekNumber, weekStartDay } from "../src/leveling/weeklyBoard.js";
import { MemberEvent, MemberEventStore } from "../src/members/memberEventStore.js";
import { featureNeeds } from "../src/permissions/featureNeeds.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { buildWeeklyReport, createWeeklyReport, isQuietWeek, weekNumbers, WeeklyReportStore } from "../src/stats/weeklyReport.js";
import { Plan, usePlanStore } from "../src/plans/plans.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";

const DAY = 24 * 60 * 60 * 1000;
const GUILD = "900000000000000001";
const CHANNEL = "800000000000000001";
// A Wednesday; its week started Monday 30 November 2026.
const NOW = Date.UTC(2026, 11, 2, 12);
const THIS_WEEK = weekNumber(NOW);
const WEEK_START = weekStartDay(THIS_WEEK) * DAY;

function setup({ plan = Plan.PRO } = {}) {
  // The report comes with Pro (public/proFeatures.js).
  usePlanStore({ plan: () => plan });
  const db = openDatabase();
  const guildSettings = new GuildSettings(db);
  const memberEvents = new MemberEventStore(db);
  const clock = { now: NOW };
  const cases = { caseStats: vi.fn(() => ({ perDay: [] })) };
  const tickets = { stats: vi.fn(() => ({ opened: 0, closed: 0, averageRating: null })) };
  const commandUsage = { top: vi.fn(() => ({ total: 0, top: [] })) };
  const channel = { isTextBased: () => true, send: vi.fn(async () => {}) };
  const guild = { id: GUILD, name: "Butterfly Garden", preferredLocale: "en-US", memberCount: 1234, channels: { cache: new Map([[CHANNEL, channel]]) } };
  const client = { guilds: { cache: new Map([[GUILD, guild]]) } };
  const report = createWeeklyReport({
    client,
    guildSettings,
    store: new WeeklyReportStore(db),
    memberEvents,
    cases,
    tickets,
    commandUsage,
    logger: fakeLogger(),
    dashboardUrl: "https://rabble.example",
    now: () => clock.now,
  });
  return { db, guildSettings, memberEvents, clock, cases, tickets, commandUsage, channel, report };
}

describe("weekly server report", () => {
  it("counts a week's joins, leaves, cases, tickets and commands", () => {
    const db = openDatabase();
    const memberEvents = new MemberEventStore(db);
    const from = WEEK_START;
    const to = from + 7 * DAY;
    memberEvents.record(GUILD, "300000000000000001", MemberEvent.JOIN, from);
    memberEvents.record(GUILD, "300000000000000002", MemberEvent.JOIN, to - 1);
    memberEvents.record(GUILD, "300000000000000002", MemberEvent.LEAVE, to - 1);
    memberEvents.record(GUILD, "300000000000000003", MemberEvent.JOIN, to);
    memberEvents.record(GUILD, "300000000000000004", MemberEvent.JOIN, from - 1);
    const firstDay = from / DAY;
    const numbers = weekNumbers({
      guildId: GUILD,
      from,
      to,
      memberEvents,
      cases: { caseStats: () => ({ perDay: [{ day: firstDay, action: "warn", total: 3 }, { day: firstDay + 6, action: "ban", total: 1 }, { day: firstDay + 6, action: "warn", total: 1 }, { day: firstDay + 7, action: "ban", total: 9 }] }) },
      tickets: { stats: () => ({ opened: 4, closed: 3, averageRating: 4.5 }) },
      commandUsage: { top: () => ({ total: 120, top: [{ command: "play", uses: 60 }] }) },
    });
    expect(numbers).toEqual({
      joins: 2,
      leaves: 1,
      cases: 5,
      caseActions: [["warn", 4], ["ban", 1]],
      ticketsOpened: 4,
      ticketsClosed: 3,
      ticketRating: 4.5,
      commandsRun: 120,
      topCommands: [{ command: "play", uses: 60 }],
    });
    expect(isQuietWeek(numbers)).toBe(false);
    const embed = buildWeeklyReport({ numbers, language: "en", from, to, color: 0x7c5cff, memberCount: 1234, guildName: "Butterfly Garden" }).toJSON();
    expect(embed.title).toBe("📊 Butterfly Garden: last week");
    expect(embed.fields.map((field) => field.name)).toEqual(["Members", "Moderation", "Tickets", "Commands"]);
    expect(embed.fields[0].value).toBe("2 joined · 1 left · net +1\n1,234 members now");
    expect(embed.fields[1].value).toBe("5 cases\nwarn 4 · ban 1");
    expect(embed.fields[2].value).toBe("4 opened · 3 closed\nAverage rating 4.5 of 5");
    expect(embed.fields[3].value).toBe("120 commands run\n`/play` 60");
    closeDatabase(db);
  });

  it("posts nothing without Pro, and remembers no week", async () => {
    const { db, guildSettings, memberEvents, clock, channel, report } = setup({ plan: Plan.FREE });
    await guildSettings.set(GUILD, Setting.WEEKLY_REPORT_CHANNEL, CHANNEL);
    expect(await report.sweep()).toBe(0);
    memberEvents.record(GUILD, "300000000000000001", MemberEvent.JOIN, clock.now);
    clock.now = WEEK_START + 7 * DAY + 60_000;
    expect(await report.sweep()).toBe(0);
    expect(channel.send).not.toHaveBeenCalled();
    expect(new WeeklyReportStore(db).get(GUILD)).toBeUndefined();
    // A server that had the report before it moved to Pro keeps it.
    usePlanStore({ plan: () => Plan.FREE, kept: (guildId, feature) => guildId === GUILD && feature === "weeklyReport" });
    expect(await report.sweep()).toBe(0); // remembers the week
    clock.now += 7 * DAY;
    memberEvents.record(GUILD, "300000000000000002", MemberEvent.JOIN, clock.now - DAY);
    expect(await report.sweep()).toBe(1);
    closeDatabase(db);
  });

  it("posts each Monday's report once, starting the week after a channel is picked", async () => {
    const { db, guildSettings, memberEvents, clock, channel, report, cases } = setup();
    // No channel: nothing, and nothing remembered.
    expect(await report.sweep()).toBe(0);
    await guildSettings.set(GUILD, Setting.WEEKLY_REPORT_CHANNEL, CHANNEL);
    // The first check only remembers the week.
    expect(await report.sweep()).toBe(0);
    memberEvents.record(GUILD, "300000000000000001", MemberEvent.JOIN, clock.now);
    clock.now = WEEK_START + 7 * DAY + 60_000;
    expect(await report.sweep()).toBe(1);
    expect(cases.caseStats).toHaveBeenCalledWith(GUILD, { since: WEEK_START });
    const message = channel.send.mock.calls[0][0];
    expect(message.embeds[0].toJSON().fields[0].value).toContain("1 joined · 0 left · net +1");
    expect(message.components[0].components[0].data.url).toBe(`https://rabble.example/g/${GUILD}`);
    expect(message.allowedMentions).toEqual({ parse: [] });
    expect(await report.sweep()).toBe(0);
    expect(channel.send).toHaveBeenCalledOnce();
    closeDatabase(db);
  });

  it("skips a week with nothing to report", async () => {
    const { db, guildSettings, clock, channel, report } = setup();
    await guildSettings.set(GUILD, Setting.WEEKLY_REPORT_CHANNEL, CHANNEL);
    await report.sweep();
    clock.now = WEEK_START + 7 * DAY + 60_000;
    expect(await report.sweep()).toBe(0);
    expect(channel.send).not.toHaveBeenCalled();
    closeDatabase(db);
  });

  it("asks for permission to post in the report channel", () => {
    const needs = featureNeeds({ [Setting.WEEKLY_REPORT_CHANNEL]: CHANNEL });
    expect(needs.some((need) => need.feature === "logging" && need.channelId === CHANNEL)).toBe(true);
    expect(featureNeeds({}).some((need) => need.channelId === CHANNEL)).toBe(false);
  });
});
