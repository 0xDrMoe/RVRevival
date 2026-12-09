import { describe, expect, it } from "vitest";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { TicketStore } from "../src/tickets/ticketStore.js";

describe("ticket lists on busy servers", () => {
  const GUILD = "900000000000000001";
  const OTHER_GUILD = "900000000000000002";
  const member = (index) => `3${String(index).padStart(17, "0")}`;

  it("pages, filters and counts with the transcript left out of the rows", () => {
    const store = new TicketStore();
    for (let index = 1; index <= 60; index += 1) {
      const ticket = store.open({ guildId: GUILD, userId: member(index % 20), subject: `Ticket ${index}`, createdAt: index * 1000 });
      if (index <= 55) {
        store.setTranscript(ticket.id, "x".repeat(50_000), 12);
        store.close(ticket.id, { closedBy: member(99), closedAt: index * 1000 + 500 });
      }
    }
    store.open({ guildId: OTHER_GUILD, userId: member(1), subject: "Elsewhere", createdAt: 1 });

    expect(store.count(GUILD)).toBe(60);
    expect(store.count(GUILD, { status: "open" })).toBe(5);
    expect(store.count(GUILD, { status: "closed" })).toBe(55);
    expect(store.count(GUILD, { userId: member(3) })).toBe(3);
    expect(store.count(GUILD, { status: "closed", userId: member(3) })).toBe(3);

    const first = store.search(GUILD, { limit: 25 });
    expect(first.map((ticket) => ticket.number)).toEqual(Array.from({ length: 25 }, (_, index) => 60 - index));
    expect(store.search(GUILD, { before: first.at(-1).number, limit: 3 }).map((ticket) => ticket.number)).toEqual([35, 34, 33]);
    expect(store.search(GUILD, { status: "open" }).map((ticket) => ticket.number)).toEqual([60, 59, 58, 57, 56]);
    expect(store.search(GUILD, { status: "closed", userId: member(3), before: 40 }).map((ticket) => ticket.number)).toEqual([23, 3]);
    // Rows say whether a transcript is saved without carrying its text.
    expect(first.at(-1)).toMatchObject({ hasTranscript: true, messageCount: 12 });
    expect(first[0]).toMatchObject({ hasTranscript: false });
    expect(first.at(-1).transcript).toBeUndefined();
    expect(store.byNumber(GUILD, 1).hasTranscript).toBe(true);
    expect(store.transcript(GUILD, 1)).toHaveLength(50_000);
  });

  it("works out the 30-day figures from tickets opened or closed in that time", () => {
    const store = new TicketStore();
    const old = store.open({ guildId: GUILD, userId: member(1), subject: "Old", createdAt: 100 });
    store.noteActivity(old.id, member(99), 400);
    store.close(old.id, { closedAt: 5000 });
    store.rate(old.id, member(1), 5);
    const recent = store.open({ guildId: GUILD, userId: member(2), subject: "Recent", createdAt: 4000 });
    store.noteActivity(recent.id, member(99), 4600);
    store.open({ guildId: GUILD, userId: member(3), subject: "Unanswered", createdAt: 4500 });
    expect(store.stats(GUILD, 3000)).toEqual({ opened: 2, closed: 1, averageFirstResponseMs: 600, averageRating: 5, ratings: 1 });
    expect(store.stats(GUILD, 9000)).toEqual({ opened: 0, closed: 0, averageFirstResponseMs: null, averageRating: null, ratings: 0 });
  });

  it("uses an index for each list the Tickets page asks for", () => {
    const db = openDatabase();
    const plan = (sql) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map((row) => row.detail).join(" | ");
    expect(plan("SELECT id FROM tickets WHERE guild_id = '1' AND closed_at IS NULL ORDER BY number DESC LIMIT 26")).toContain("tickets_open_by_number");
    expect(plan("SELECT id FROM tickets WHERE guild_id = '1' AND user_id = '2' ORDER BY number DESC LIMIT 26")).toContain("tickets_by_user");
    expect(plan("SELECT COUNT(*), AVG(first_response_at - created_at) FROM tickets WHERE guild_id = '1' AND created_at >= 5")).toContain("COVERING INDEX tickets_opened_at");
    expect(plan("SELECT COUNT(*), AVG(rating) FROM tickets WHERE guild_id = '1' AND closed_at IS NOT NULL AND closed_at >= 5")).toContain("COVERING INDEX tickets_closed_at");
    closeDatabase(db);
  });
});
