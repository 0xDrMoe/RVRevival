import { describe, expect, it } from "vitest";
import { AppealStore } from "../src/appeals/appealStore.js";
import { CaseStore } from "../src/moderation/caseStore.js";
import { ReportStatus, ReportStore } from "../src/moderation/reports.js";
import { bucketSize, buildStaffStats, DAY_MS, MAX_BUCKETS, StaffStatsStore } from "../src/stats/staffStats.js";
import { openDatabase } from "../src/storage/database.js";
import { TicketStore } from "../src/tickets/ticketStore.js";

const GUILD_ID = "900000000000000001";
const OTHER_GUILD_ID = "900000000000000002";
const MOD_A = "300000000000000011";
const MOD_B = "300000000000000012";
const MEMBER = "300000000000000099";
const HOUR = 60 * 60 * 1000;
// Noon UTC on a day, so days in UTC are easy to follow.
const NOW = Date.UTC(2026, 11, 2, 12);

function setup() {
  const db = openDatabase();
  const stores = {
    db,
    cases: new CaseStore(db),
    tickets: new TicketStore(db),
    reports: new ReportStore(db),
    appeals: new AppealStore(db),
    store: new StaffStatsStore(db),
  };
  stores.addCase = (moderatorId, action, createdAt, guildId = GUILD_ID) =>
    stores.cases.createCase({ guildId, action, userId: MEMBER, userTag: "member", moderatorId, moderatorTag: moderatorId === MOD_A ? "alice" : "bob", reason: null, createdAt });
  stores.claimTicket = (staffId, openedAt, claimedAt, { closedBy = null, closedAt = null } = {}) => {
    const ticket = stores.tickets.open({ guildId: GUILD_ID, userId: `4000000000000${String(openedAt).slice(-5).padStart(5, "0")}`, subject: "Help", createdAt: openedAt });
    stores.tickets.claim(ticket.id, staffId, claimedAt);
    stores.tickets.addEvent(ticket, { event: "claimed", actorId: staffId, createdAt: claimedAt });
    if (closedBy) {
      stores.tickets.close(ticket.id, { closedBy, closedAt });
    }
    return ticket;
  };
  stores.report = (handledBy, status, at) => {
    const report = stores.reports.add({ guildId: GUILD_ID, channelId: "800000000000000001", messageId: String(at), authorId: MEMBER, reporterId: "300000000000000050", createdAt: at - HOUR });
    stores.reports.resolve(report.id, status, handledBy, at);
  };
  stores.appeal = (decidedBy, status, at) => {
    const appeal = stores.appeals.add({ guildId: GUILD_ID, userId: MEMBER, answers: ["sorry"], createdAt: at - HOUR });
    stores.appeals.decide(GUILD_ID, appeal.number, { status, decidedBy, decidedAt: at });
  };
  stores.build = (days, extra = {}) => buildStaffStats({ store: stores.store, tickets: stores.tickets, guildId: GUILD_ID, days, now: NOW, ...extra });
  return stores;
}

describe("staff statistics", () => {
  it("picks a day, a week or four weeks per bar so the chart stays readable", () => {
    expect(bucketSize(7 * DAY_MS)).toBe(DAY_MS);
    expect(bucketSize(60 * DAY_MS)).toBe(DAY_MS);
    expect(bucketSize(90 * DAY_MS)).toBe(7 * DAY_MS);
    expect(bucketSize(365 * DAY_MS)).toBe(7 * DAY_MS);
    expect(bucketSize(3 * 365 * DAY_MS)).toBe(28 * DAY_MS);
    expect(Math.ceil((20 * 365 * DAY_MS) / bucketSize(20 * 365 * DAY_MS))).toBeLessThanOrEqual(MAX_BUCKETS);
  });

  it("puts each person's cases, tickets, reports and appeals together, busiest first", () => {
    const t = setup();
    t.addCase(MOD_A, "warn", NOW - HOUR);
    t.addCase(MOD_A, "warn", NOW - 2 * HOUR);
    t.addCase(MOD_A, "ban", NOW - 3 * HOUR);
    // Automod (moderator "0") and other servers don't count.
    t.addCase("0", "timeout", NOW - HOUR);
    t.addCase(MOD_B, "kick", NOW - HOUR, OTHER_GUILD_ID);
    t.claimTicket(MOD_B, NOW - 5 * HOUR, NOW - 4 * HOUR, { closedBy: MOD_B, closedAt: NOW - 3 * HOUR });
    t.report(MOD_B, ReportStatus.DISMISSED, NOW - HOUR);
    t.report(MOD_A, ReportStatus.DELETED, NOW - HOUR);
    t.appeal(MOD_B, "denied", NOW - HOUR);

    const stats = t.build(7);
    expect(stats.totals).toMatchObject({ cases: 3, claimed: 1, closed: 1, reports: 2, appeals: 1, staff: 2, averageClaimMs: HOUR });
    expect(stats.staff.map((entry) => [entry.userId, entry.total])).toEqual([
      [MOD_A, 4],
      [MOD_B, 4],
    ]);
    expect(stats.staff[0]).toMatchObject({ tag: "alice", cases: { total: 3, actions: { warn: 2, ban: 1 } }, reports: { handled: 1, outcomes: { deleted: 1 } } });
    expect(stats.staff[1]).toMatchObject({
      tickets: { claimed: 1, closed: 1, averageClaimMs: HOUR },
      reports: { handled: 1, outcomes: { dismissed: 1 } },
      appeals: { accepted: 0, denied: 1 },
    });
  });

  it("keeps to the time range, and all time counts everything", () => {
    const t = setup();
    t.addCase(MOD_A, "warn", NOW - HOUR);
    t.addCase(MOD_A, "warn", NOW - 10 * DAY_MS);
    t.addCase(MOD_B, "note", NOW - 400 * DAY_MS);
    expect(t.build(7).totals.cases).toBe(1);
    expect(t.build(14).totals.cases).toBe(2);
    expect(t.build(365).totals.cases).toBe(2);
    const all = t.build(0);
    expect(all.totals.cases).toBe(3);
    expect(all.since).toBe(0);
    // The chart starts on the day of the first case; 400 days fit in weekly bars.
    expect(all.timeline.size).toBe(7 * DAY_MS);
    expect(all.timeline.starts[0]).toBe(Date.UTC(2025, 9, 28));
    expect(all.timeline.series.cases.reduce((sum, count) => sum + count, 0)).toBe(3);
  });

  it("charts a bar per day from the start of the range, in the viewer's time zone", () => {
    const t = setup();
    t.addCase(MOD_A, "warn", NOW - HOUR);
    t.addCase(MOD_A, "warn", NOW - DAY_MS);
    t.claimTicket(MOD_B, NOW - DAY_MS - HOUR, NOW - DAY_MS);
    const week = t.build(7);
    expect(week.timeline.size).toBe(DAY_MS);
    expect(week.timeline.starts).toHaveLength(7);
    expect(week.timeline.starts[0]).toBe(Date.UTC(2026, 10, 26));
    expect(week.timeline.series.cases).toEqual([0, 0, 0, 0, 0, 1, 1]);
    expect(week.timeline.series.claimed).toEqual([0, 0, 0, 0, 0, 1, 0]);
    // Toronto (UTC-5): days start at 05:00 UTC.
    const toronto = t.build(7, { dayOffsetMs: 300 * 60 * 1000 });
    expect(toronto.timeline.starts[0]).toBe(Date.UTC(2026, 10, 26, 5));
    expect(toronto.since).toBe(Date.UTC(2026, 10, 26, 5));
  });

  it("counts reports from when they were handled, or sent for ones handled before that was saved", () => {
    const t = setup();
    t.report(MOD_A, ReportStatus.TIMED_OUT, NOW - 20 * DAY_MS);
    const old = t.reports.add({ guildId: GUILD_ID, channelId: "800000000000000001", messageId: "1", authorId: MEMBER, reporterId: MOD_B, createdAt: NOW - 2 * DAY_MS });
    t.db.prepare("UPDATE message_reports SET status = 'deleted', handled_by = ? WHERE id = ?").run(MOD_B, old.id);
    // Still open: not handled by anyone.
    t.reports.add({ guildId: GUILD_ID, channelId: "800000000000000001", messageId: "2", authorId: MEMBER, reporterId: MOD_B, createdAt: NOW - HOUR });
    expect(t.build(7).staff.map((entry) => entry.userId)).toEqual([MOD_B]);
    expect(t.build(30).totals.reports).toBe(2);
  });

  it("is empty, not broken, for a server with nothing yet", () => {
    const t = setup();
    for (const days of [7, 0]) {
      const stats = t.build(days);
      expect(stats).toMatchObject({ total: 0, staff: [], totals: { cases: 0, claimed: 0, staff: 0, averageClaimMs: null, averageRating: null } });
      expect(stats.timeline.starts).toHaveLength(7);
    }
  });

  it("keeps to the limit and says how many people there were", () => {
    const t = setup();
    for (let index = 0; index < 4; index += 1) {
      t.addCase(`3000000000000001${index}0`, "warn", NOW - HOUR);
    }
    const stats = t.build(30, { limit: 3 });
    expect(stats.total).toBe(4);
    expect(stats.staff).toHaveLength(3);
  });
});
