// How long each member has spent in voice channels, per server (data/bot.db,
// table voice_time). The tracker in voice/voiceTime.js adds to it; the
// commands and the dashboard read it.

import { openDatabase } from "../storage/database.js";

const toEntry = (row) =>
  row ? { guildId: row.guild_id, userId: row.user_id, userTag: row.user_tag ?? null, totalMs: Number(row.total_ms), updatedAt: Number(row.updated_at) } : undefined;

export class VoiceTimeStore {
  #statements;

  // `database` is an open database, or a file name (":memory:" for tests).
  constructor(database = ":memory:") {
    const db = typeof database === "string" ? openDatabase(database) : database;
    this.#statements = {
      add: db.prepare(`
        INSERT INTO voice_time (guild_id, user_id, user_tag, total_ms, updated_at) VALUES (:guildId, :userId, :userTag, :ms, :now)
        ON CONFLICT (guild_id, user_id) DO UPDATE SET
          total_ms = total_ms + excluded.total_ms, updated_at = excluded.updated_at, user_tag = COALESCE(excluded.user_tag, user_tag)
        RETURNING total_ms`),
      get: db.prepare("SELECT * FROM voice_time WHERE guild_id = ? AND user_id = ?"),
      top: db.prepare("SELECT * FROM voice_time WHERE guild_id = ? AND total_ms > 0 ORDER BY total_ms DESC, user_id LIMIT ? OFFSET ?"),
      ahead: db.prepare("SELECT COUNT(*) AS total FROM voice_time WHERE guild_id = ? AND total_ms > ?"),
      count: db.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(total_ms), 0) AS ms FROM voice_time WHERE guild_id = ? AND total_ms > 0"),
      all: db.prepare("SELECT user_id, total_ms FROM voice_time WHERE guild_id = ? AND total_ms > 0"),
      delete: db.prepare("DELETE FROM voice_time WHERE guild_id = ? AND user_id = ?"),
    };
  }

  // Adds `ms` to the member's total and returns the new total.
  add({ guildId, userId, userTag = null, ms, now = Date.now() }) {
    const whole = Math.floor(ms);
    if (!(whole > 0)) {
      return this.totalFor(guildId, userId);
    }
    return Number(this.#statements.add.get({ guildId, userId, userTag, ms: whole, now }).total_ms);
  }

  get(guildId, userId) {
    return toEntry(this.#statements.get.get(guildId, userId));
  }

  // The member's saved total in milliseconds (0 when nothing is saved).
  totalFor(guildId, userId) {
    return this.get(guildId, userId)?.totalMs ?? 0;
  }

  // The longest totals first.
  top(guildId, { limit = 10, offset = 0 } = {}) {
    return this.#statements.top.all(guildId, limit, offset).map(toEntry);
  }

  // The member's place (1 = most time), or undefined with no time saved.
  rank(guildId, userId) {
    const total = this.totalFor(guildId, userId);
    return total > 0 ? Number(this.#statements.ahead.get(guildId, total).total) + 1 : undefined;
  }

  // { members, totalMs }: how many members have any time, and the server's sum.
  summary(guildId) {
    const row = this.#statements.count.get(guildId);
    return { members: Number(row.total), totalMs: Number(row.ms) };
  }

  // Every member's total, as a Map of user ID -> milliseconds (for the dashboard's member list).
  totals(guildId) {
    return new Map(this.#statements.all.all(guildId).map((row) => [row.user_id, Number(row.total_ms)]));
  }

  reset(guildId, userId) {
    return this.#statements.delete.run(guildId, userId).changes > 0;
  }
}
