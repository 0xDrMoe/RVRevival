// The dashboard's Staff statistics page: what each staff member did over a
// time range, from what the bot already keeps. Moderation actions (cases,
// minus automod's), ticket claims and closes (tickets/ticketStore.js), message
// reports handled (moderation/reports.js) and ban appeals decided
// (appeals/). Nothing here is stored: it only reads.

import { openDatabase } from "../storage/database.js";

export const DAY_MS = 24 * 60 * 60 * 1000;
// The time ranges offered (0 = all time): 7 days, 2 weeks, 1 month, 3 months,
// 6 months, 1 year.
export const STAFF_STATS_DAYS = Object.freeze([7, 14, 30, 90, 180, 365, 0]);
// The activity chart has at most this many bars.
export const MAX_BUCKETS = 60;
// The activity chart's kinds, in the order they stack.
export const ACTIVITY_KINDS = Object.freeze(["cases", "claimed", "closed", "reports", "appeals"]);

// How long one bar of the activity chart covers for a range of `spanMs`: a
// day, a week or four weeks, the smallest that fits in MAX_BUCKETS bars.
export function bucketSize(spanMs) {
  for (const size of [DAY_MS, 7 * DAY_MS, 28 * DAY_MS]) {
    if (Math.ceil(spanMs / size) <= MAX_BUCKETS) {
      return size;
    }
  }
  return Math.ceil(spanMs / MAX_BUCKETS / DAY_MS) * DAY_MS;
}

export class StaffStatsStore {
  #statements;

  // `database` is an open database, or a file name (":memory:" for tests).
  constructor(database = ":memory:") {
    const db = typeof database === "string" ? openDatabase(database) : database;
    // Every timed thing a staff member did, as (kind, staff_id, at). Ticket
    // claims count once per person per ticket, at their first claim, like
    // TicketStore.staffStats; ticket closes leave out members closing their own.
    const events = `
      SELECT 'cases' AS kind, moderator_id AS staff_id, created_at AS at FROM cases
      WHERE guild_id = :guildId AND moderator_id != '0' AND created_at >= :since
      UNION ALL
      SELECT 'claimed', staff_id, at FROM (
        SELECT ticket_id, staff_id, MIN(at) AS at FROM (
          SELECT ticket_id, actor_id AS staff_id, created_at AS at FROM ticket_events
          WHERE guild_id = :guildId AND event = 'claimed' AND actor_id IS NOT NULL
          UNION ALL
          SELECT id, claimed_by, claimed_at FROM tickets
          WHERE guild_id = :guildId AND claimed_by IS NOT NULL AND claimed_at IS NOT NULL
        ) GROUP BY ticket_id, staff_id
      ) WHERE at >= :since
      UNION ALL
      SELECT 'closed', closed_by, closed_at FROM tickets
      WHERE guild_id = :guildId AND closed_at >= :since AND closed_by IS NOT NULL AND closed_by <> user_id
      UNION ALL
      SELECT 'reports', handled_by, COALESCE(handled_at, created_at) FROM message_reports
      WHERE guild_id = :guildId AND status <> 'open' AND handled_by IS NOT NULL AND COALESCE(handled_at, created_at) >= :since
      UNION ALL
      SELECT 'appeals', decided_by, decided_at FROM ban_appeals
      WHERE guild_id = :guildId AND decided_at >= :since AND decided_by IS NOT NULL AND status IN ('accepted', 'denied')`;
    this.#statements = {
      // Bars of the activity chart: bucket numbers counted from :start.
      timeline: db.prepare(`
        SELECT kind, CAST((at - :start) / :size AS INTEGER) AS bucket, COUNT(*) AS total FROM (${events})
        GROUP BY kind, bucket`),
      // When the first thing happened, for "all time".
      first: db.prepare(`SELECT MIN(at) AS at FROM (${events})`),
      people: db.prepare(`SELECT COUNT(DISTINCT staff_id) AS total FROM (${events})`),
      cases: db.prepare(`
        SELECT moderator_id AS staff_id, MAX(moderator_tag) AS tag, action, COUNT(*) AS total FROM cases
        WHERE guild_id = :guildId AND moderator_id != '0' AND created_at >= :since
        GROUP BY moderator_id, action`),
      reports: db.prepare(`
        SELECT handled_by AS staff_id, status, COUNT(*) AS total FROM message_reports
        WHERE guild_id = :guildId AND status <> 'open' AND handled_by IS NOT NULL AND COALESCE(handled_at, created_at) >= :since
        GROUP BY handled_by, status`),
      appeals: db.prepare(`
        SELECT decided_by AS staff_id, status, COUNT(*) AS total FROM ban_appeals
        WHERE guild_id = :guildId AND decided_at >= :since AND decided_by IS NOT NULL AND status IN ('accepted', 'denied')
        GROUP BY decided_by, status`),
      // The average time from a ticket opening to its first claim, for first claims in the range.
      claimWait: db.prepare(`
        SELECT AVG(MAX(first_at - tickets.created_at, 0)) AS wait FROM (
          SELECT ticket_id, MIN(at) AS first_at FROM (
            SELECT ticket_id, created_at AS at FROM ticket_events
            WHERE guild_id = :guildId AND event = 'claimed' AND actor_id IS NOT NULL
            UNION ALL
            SELECT id, claimed_at FROM tickets WHERE guild_id = :guildId AND claimed_by IS NOT NULL AND claimed_at IS NOT NULL
          ) GROUP BY ticket_id
        ) AS firsts JOIN tickets ON tickets.id = firsts.ticket_id
        WHERE first_at >= :since`),
      // Server-wide ticket figures for the range: closed by anyone, and their ratings.
      ticketTotals: db.prepare(`
        SELECT
          SUM(CASE WHEN rating IS NOT NULL THEN 1 ELSE 0 END) AS ratings,
          AVG(rating) AS rating
        FROM tickets WHERE guild_id = :guildId AND closed_at >= :since`),
    };
  }

  // The first moment anything counted here happened in the server, or null.
  firstActivity(guildId) {
    const row = this.#statements.first.get({ guildId, since: 0 });
    return row.at === null ? null : Number(row.at);
  }

  // Counts per bar of the activity chart, from `start` in bars of `size` ms:
  // { cases: [..], claimed: [..], … }, each `count` long.
  timeline(guildId, { start, size, count }) {
    const series = Object.fromEntries(ACTIVITY_KINDS.map((kind) => [kind, Array.from({ length: count }, () => 0)]));
    for (const row of this.#statements.timeline.all({ guildId, since: start, start, size })) {
      const bucket = Number(row.bucket);
      if (series[row.kind] && bucket >= 0 && bucket < count) {
        series[row.kind][bucket] = Number(row.total);
      }
    }
    return series;
  }

  // Per staff member since `since`: { cases: { total, actions, tag }, reports:
  // { handled, outcomes }, appeals: { accepted, denied } }, keyed by user ID,
  // plus how many people did anything at all.
  people(guildId, since) {
    const params = { guildId, since };
    const people = new Map();
    const person = (staffId) => {
      if (!people.has(staffId)) {
        people.set(staffId, {
          cases: { total: 0, actions: {}, tag: null },
          reports: { handled: 0, outcomes: {} },
          appeals: { accepted: 0, denied: 0 },
        });
      }
      return people.get(staffId);
    };
    for (const row of this.#statements.cases.all(params)) {
      const entry = person(row.staff_id);
      entry.cases.actions[row.action] = Number(row.total);
      entry.cases.total += Number(row.total);
      entry.cases.tag = entry.cases.tag ?? row.tag ?? null;
    }
    for (const row of this.#statements.reports.all(params)) {
      const entry = person(row.staff_id);
      entry.reports.outcomes[row.status] = Number(row.total);
      entry.reports.handled += Number(row.total);
    }
    for (const row of this.#statements.appeals.all(params)) {
      person(row.staff_id).appeals[row.status] = Number(row.total);
    }
    return { people, active: Number(this.#statements.people.get(params).total) };
  }

  ticketTotals(guildId, since) {
    const row = this.#statements.ticketTotals.get({ guildId, since });
    const { wait } = this.#statements.claimWait.get({ guildId, since });
    return {
      averageClaimMs: wait === null ? null : Math.round(wait),
      ratings: Number(row.ratings ?? 0),
      averageRating: row.rating === null ? null : Math.round(row.rating * 10) / 10,
    };
  }
}

// Everything the Staff statistics page shows for the last `days` (0 = all
// time), with days split in the viewer's time zone (`dayOffsetMs`, as
// getTimezoneOffset() in ms). `tickets` is the TicketStore; `limit` caps
// the list of people (busiest first), `total` says how many there were.
export function buildStaffStats({ store, tickets, guildId, days, now = Date.now(), dayOffsetMs = 0, limit = 50 }) {
  const today = Math.floor((now - dayOffsetMs) / DAY_MS);
  const dayStart = (day) => day * DAY_MS + dayOffsetMs;
  // All time counts everything; its chart starts on the day of the first thing done.
  const first = days === 0 ? store.firstActivity(guildId) : null;
  const chartStart = days !== 0 ? dayStart(today - (days - 1)) : first === null ? dayStart(today - 6) : dayStart(Math.floor((first - dayOffsetMs) / DAY_MS));
  const since = days === 0 ? 0 : chartStart;
  const size = bucketSize(now - chartStart);
  // The last bar holds now, and may be a part of one.
  const count = Math.max(1, Math.ceil((now - chartStart + 1) / size));

  const series = store.timeline(guildId, { start: chartStart, size, count });
  const { people, active } = store.people(guildId, since);
  const ticketStaff = tickets.staffStats(guildId, since, Number.MAX_SAFE_INTEGER).staff;
  const ticketTotals = store.ticketTotals(guildId, since);

  const blank = (userId) => ({
    userId,
    tag: null,
    total: 0,
    cases: { total: 0, actions: {} },
    tickets: { claimed: 0, closed: 0, averageClaimMs: null, averageRating: null, ratings: 0 },
    reports: { handled: 0, outcomes: {} },
    appeals: { accepted: 0, denied: 0 },
  });
  const staff = new Map();
  for (const [userId, entry] of people) {
    staff.set(userId, { ...blank(userId), tag: entry.cases.tag, cases: { total: entry.cases.total, actions: entry.cases.actions }, reports: entry.reports, appeals: entry.appeals });
  }
  for (const { userId, ...figures } of ticketStaff) {
    const row = staff.get(userId) ?? blank(userId);
    row.tickets = figures;
    staff.set(userId, row);
  }
  const totals = { cases: 0, claimed: 0, closed: 0, reports: 0, appeals: 0 };
  for (const row of staff.values()) {
    const appeals = row.appeals.accepted + row.appeals.denied;
    row.total = row.cases.total + row.tickets.claimed + row.tickets.closed + row.reports.handled + appeals;
    totals.cases += row.cases.total;
    totals.claimed += row.tickets.claimed;
    totals.closed += row.tickets.closed;
    totals.reports += row.reports.handled;
    totals.appeals += appeals;
  }
  const sorted = [...staff.values()].filter((row) => row.total > 0).sort((a, b) => b.total - a.total || (a.userId < b.userId ? -1 : 1));
  return {
    days,
    since,
    totals: { ...totals, staff: active, ...ticketTotals },
    timeline: { size, starts: Array.from({ length: count }, (_, index) => chartStart + index * size), series },
    total: sorted.length,
    staff: sorted.slice(0, limit),
  };
}
