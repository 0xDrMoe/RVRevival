// Remembers when members joined and left a server (data/bot.db), so the
// dashboard can show someone's history, including rejoins.

import { openDatabase } from "../storage/database.js";

export const MemberEvent = Object.freeze({ JOIN: "join", LEAVE: "leave" });

// The newest events kept per member; older ones are dropped as new ones come in.
export const MAX_EVENTS_PER_MEMBER = 50;

export class MemberEventStore {
  #statements;

  // `database` is an open database, or a file name (":memory:" for tests).
  constructor(database = ":memory:") {
    const db = typeof database === "string" ? openDatabase(database) : database;
    this.#statements = {
      insert: db.prepare("INSERT INTO member_events (guild_id, user_id, kind, at) VALUES (?, ?, ?, ?)"),
      trim: db.prepare(`
        DELETE FROM member_events WHERE guild_id = ? AND user_id = ? AND id NOT IN (
          SELECT id FROM member_events WHERE guild_id = ? AND user_id = ? ORDER BY at DESC, id DESC LIMIT ?)`),
      list: db.prepare("SELECT kind, at FROM member_events WHERE guild_id = ? AND user_id = ? ORDER BY at DESC, id DESC LIMIT ?"),
      // Whose newest event is a leave (SQLite takes `kind` from the row with MAX(at)).
      left: db.prepare(`
        SELECT user_id, at FROM (
          SELECT user_id, kind, MAX(at) AS at FROM member_events WHERE guild_id = ? GROUP BY user_id)
        WHERE kind = 'leave' ORDER BY at DESC LIMIT ?`),
      count: db.prepare("SELECT COUNT(*) AS total FROM member_events WHERE guild_id = ? AND user_id = ? AND kind = ?"),
      perHour: db.prepare(`
        SELECT CAST((at - ?) / 3600000 AS INTEGER) AS hour, COUNT(*) AS total FROM member_events
        WHERE guild_id = ? AND kind = ? AND at >= ? GROUP BY hour`),
      between: db.prepare("SELECT COUNT(*) AS total FROM member_events WHERE guild_id = ? AND kind = ? AND at >= ? AND at < ?"),
      latest: db.prepare("SELECT user_id, at FROM member_events WHERE guild_id = ? AND kind = ? ORDER BY at DESC, id DESC LIMIT ?"),
    };
  }

  record(guildId, userId, kind, at = Date.now()) {
    if (!Object.values(MemberEvent).includes(kind)) {
      throw new Error(`Unknown member event: ${kind}`);
    }
    this.#statements.insert.run(guildId, userId, kind, at);
    this.#statements.trim.run(guildId, userId, guildId, userId, MAX_EVENTS_PER_MEMBER);
  }

  // [{ kind, at }], newest first.
  list(guildId, userId, limit = MAX_EVENTS_PER_MEMBER) {
    return this.#statements.list.all(guildId, userId, limit).map(({ kind, at }) => ({ kind, at }));
  }

  // How many joins (or leaves) from `from` up to, not including, `to`.
  countBetween(guildId, kind, from, to) {
    return Number(this.#statements.between.get(guildId, kind, from, to).total);
  }

  // [{ userId, leftAt }] for people whose last recorded event is leaving, newest first.
  listLeft(guildId, limit = 5000) {
    return this.#statements.left.all(guildId, limit).map((row) => ({ userId: row.user_id, leftAt: row.at }));
  }

  // Joins per hour over the last `hours` hours up to `now`, oldest first.
  joinsPerHour(guildId, { hours = 24, now = Date.now() } = {}) {
    const start = now - hours * 3600000;
    const counts = Array.from({ length: hours }, () => 0);
    for (const { hour, total } of this.#statements.perHour.all(start, guildId, MemberEvent.JOIN, start)) {
      const index = Math.floor(Number(hour));
      if (index >= 0 && index < hours) {
        counts[index] += Number(total);
      }
    }
    return counts;
  }

  // The newest joins in the server: [{ userId, at }], newest first.
  latestJoins(guildId, limit = 10) {
    return this.#statements.latest.all(guildId, MemberEvent.JOIN, limit).map((row) => ({ userId: row.user_id, at: Number(row.at) }));
  }

  // How many times the member joined.
  countJoins(guildId, userId) {
    return Number(this.#statements.count.get(guildId, userId, MemberEvent.JOIN).total);
  }
}
