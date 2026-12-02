// Stores reminders (/remind) in the bot's SQLite database. A sent reminder is
// kept for SNOOZE_WINDOW_MS (marked delivered) so its Snooze buttons can set it
// again, then forgotten.

import { openDatabase } from "../storage/database.js";

export const SNOOZE_WINDOW_MS = 24 * 60 * 60 * 1000;

// How often a reminder can repeat.
export const REMINDER_REPEATS = Object.freeze(["daily", "weekly", "monthly"]);

// The first time after `now` a reminder due at `dueAt` comes back. Monthly
// keeps the day of the month (the 31st falls on the last day of short months)
// and the time of day, in UTC.
export function nextRepeat(dueAt, repeat, now = dueAt) {
  const DAY = 24 * 60 * 60 * 1000;
  if (repeat === "daily" || repeat === "weekly") {
    const step = repeat === "daily" ? DAY : 7 * DAY;
    const steps = Math.max(1, Math.floor((now - dueAt) / step) + 1);
    return dueAt + steps * step;
  }
  if (repeat === "monthly") {
    const start = new Date(dueAt);
    const day = start.getUTCDate();
    for (let months = 1; months < 1200; months += 1) {
      const candidate = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months, 1, start.getUTCHours(), start.getUTCMinutes(), start.getUTCSeconds()));
      const lastDay = new Date(Date.UTC(candidate.getUTCFullYear(), candidate.getUTCMonth() + 1, 0)).getUTCDate();
      candidate.setUTCDate(Math.min(day, lastDay));
      if (candidate.getTime() > now) {
        return candidate.getTime();
      }
    }
  }
  return null;
}

function toReminder(row) {
  return row
    ? {
        id: row.id,
        guildId: row.guild_id,
        channelId: row.channel_id,
        userId: row.user_id,
        text: row.text,
        private: row.private === 1,
        createdAt: row.created_at,
        dueAt: row.due_at,
        repeat: REMINDER_REPEATS.includes(row.repeat) ? row.repeat : null,
      }
    : undefined;
}

export class ReminderStore {
  #statements;

  // `database` is an open database, or a file name (":memory:" for tests).
  constructor(database = ":memory:") {
    const db = typeof database === "string" ? openDatabase(database) : database;
    this.#statements = {
      insert: db.prepare(`
        INSERT INTO reminders (guild_id, channel_id, user_id, text, private, created_at, due_at, repeat)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`),
      reschedule: db.prepare("UPDATE reminders SET due_at = ? WHERE id = ?"),
      stopRepeating: db.prepare("DELETE FROM reminders WHERE id = ? AND user_id = ? AND repeat IS NOT NULL"),
      due: db.prepare("SELECT * FROM reminders WHERE delivered_at IS NULL AND due_at <= ? ORDER BY due_at LIMIT ?"),
      listForUser: db.prepare("SELECT * FROM reminders WHERE guild_id = ? AND user_id = ? AND delivered_at IS NULL ORDER BY due_at"),
      countForUser: db.prepare("SELECT COUNT(*) AS total FROM reminders WHERE guild_id = ? AND user_id = ? AND delivered_at IS NULL"),
      deleteForUser: db.prepare("DELETE FROM reminders WHERE id = ? AND guild_id = ? AND user_id = ? AND delivered_at IS NULL"),
      delete: db.prepare("DELETE FROM reminders WHERE id = ?"),
      markDelivered: db.prepare("UPDATE reminders SET delivered_at = ? WHERE id = ?"),
      snooze: db.prepare("UPDATE reminders SET due_at = ?, delivered_at = NULL WHERE id = ? AND user_id = ? AND delivered_at IS NOT NULL AND delivered_at >= ? RETURNING *"),
      forgetDelivered: db.prepare("DELETE FROM reminders WHERE delivered_at IS NOT NULL AND delivered_at < ?"),
      countAllForUser: db.prepare("SELECT COUNT(*) AS total FROM reminders WHERE user_id = ? AND delivered_at IS NULL"),
    };
  }

  add({ guildId, channelId, userId, text, private: isPrivate = false, createdAt, dueAt, repeat = null }) {
    return toReminder(
      this.#statements.insert.get(guildId, channelId, userId, text, isPrivate ? 1 : 0, createdAt, dueAt, REMINDER_REPEATS.includes(repeat) ? repeat : null),
    );
  }

  // Moves a repeating reminder to its next time.
  reschedule(id, dueAt) {
    this.#statements.reschedule.run(dueAt, id);
  }

  // The Stop button under a repeating reminder: only its owner can. Returns whether it existed.
  stopRepeating(id, userId) {
    return this.#statements.stopRepeating.run(id, userId).changes > 0;
  }

  // Reminders whose time has come, oldest first.
  due(now, limit = 100) {
    return this.#statements.due.all(now, limit).map(toReminder);
  }

  listForUser(guildId, userId) {
    return this.#statements.listForUser.all(guildId, userId).map(toReminder);
  }

  countForUser(guildId, userId) {
    return this.#statements.countForUser.get(guildId, userId).total;
  }

  // Deletes one of a member's own reminders. Returns whether it existed.
  deleteForUser(id, guildId, userId) {
    return this.#statements.deleteForUser.run(id, guildId, userId).changes > 0;
  }

  delete(id) {
    this.#statements.delete.run(id);
  }

  // Marks a reminder sent; it stays a while so it can be snoozed.
  markDelivered(id, at) {
    this.#statements.markDelivered.run(at, id);
  }

  // Sets a sent reminder again for `dueAt`. Only its owner can, and only
  // within SNOOZE_WINDOW_MS of it being sent. Returns the reminder, or undefined.
  snooze(id, userId, dueAt, now) {
    return toReminder(this.#statements.snooze.get(dueAt, id, userId, now - SNOOZE_WINDOW_MS));
  }

  // Forgets reminders sent before `before`. Returns how many.
  forgetDeliveredBefore(before) {
    return Number(this.#statements.forgetDelivered.run(before).changes);
  }

  // Every server's waiting reminders of one member.
  countAllForUser(userId) {
    return Number(this.#statements.countAllForUser.get(userId).total);
  }
}
