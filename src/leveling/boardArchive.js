// The leaderboard archive, which comes with Pro: at the start of each month
// (UTC) the members who earned the most XP the month before are saved, and
// stay for good. The dashboard's Leveling page lists them under "Past months".
//
// Daily XP is only kept for 30 or 90 days (levelStore.js), so without this a
// month's board is gone for good once it has passed.
//
// A server is looked at once per month (board_archive_marks). The first time,
// right after it gets Pro, the month before is saved from the daily XP still
// there. A month in which a server didn't have Pro isn't saved later. What was
// saved stays when Pro ends, and shows again when Pro is back.

import { ProFeature } from "../dashboard/public/proFeatures.js";
import { servedGuilds } from "../guilds/guildScope.js";
import { hasFeature } from "../plans/plans.js";
import { Setting } from "../settings/guildSettings.js";
import { inTransaction, openDatabase } from "../storage/database.js";
import { normalizeLeveling } from "./config.js";

export const ARCHIVE_SIZE = 10;
export const MONTHS_SHOWN = 24;
export const CHECK_EVERY_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// Months are counted from January of year 0 (UTC): 2026-12 is 2026 * 12 + 11.
export function monthNumber(time) {
  const date = new Date(time);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}
// The first day of a month, as a day number (days since 1 January 1970).
export const monthStartDay = (month) => Math.floor(Date.UTC(Math.floor(month / 12), month % 12, 1) / DAY_MS);
// "2026-12".
export const monthLabel = (month) => `${Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, "0")}`;

export class BoardArchiveStore {
  #db;
  #statements;

  constructor(database = ":memory:") {
    this.#db = typeof database === "string" ? openDatabase(database) : database;
    this.#statements = {
      mark: this.#db.prepare("SELECT month FROM board_archive_marks WHERE guild_id = ?"),
      setMark: this.#db.prepare("INSERT INTO board_archive_marks (guild_id, month) VALUES (?, ?) ON CONFLICT (guild_id) DO UPDATE SET month = excluded.month"),
      add: this.#db.prepare("INSERT OR IGNORE INTO board_archives (guild_id, month, place, user_id, user_tag, xp) VALUES (?, ?, ?, ?, ?, ?)"),
      months: this.#db.prepare("SELECT DISTINCT month FROM board_archives WHERE guild_id = ? ORDER BY month DESC LIMIT ?"),
      rows: this.#db.prepare("SELECT month, place, user_id, user_tag, xp FROM board_archives WHERE guild_id = ? AND month >= ? ORDER BY month DESC, place"),
    };
  }

  // The last month looked at for this server, or undefined.
  mark(guildId) {
    const row = this.#statements.mark.get(guildId);
    return row ? Number(row.month) : undefined;
  }

  // Saves a month's board (`top` is levelStore.topBetween's rows) and marks
  // the server as looked at up to `mark`, together.
  save(guildId, month, top, mark = month) {
    inTransaction(this.#db, () => {
      top.forEach((entry, index) => this.#statements.add.run(guildId, month, index + 1, entry.userId, entry.userTag ?? null, entry.gained));
      this.#statements.setMark.run(guildId, mark);
    });
  }

  // The newest months first: [{ month, label, top: [{ place, userId, userTag, xp }] }].
  list(guildId, limit = MONTHS_SHOWN) {
    const months = this.#statements.months.all(guildId, limit).map((row) => Number(row.month));
    if (months.length === 0) {
      return [];
    }
    const byMonth = new Map(months.map((month) => [month, []]));
    for (const row of this.#statements.rows.all(guildId, months.at(-1))) {
      byMonth.get(Number(row.month))?.push({ place: Number(row.place), userId: row.user_id, userTag: row.user_tag ?? null, xp: Number(row.xp) });
    }
    return months.map((month) => ({ month, label: monthLabel(month), top: byMonth.get(month) }));
  }
}

export function createBoardArchive({ client, guildSettings, levels, store, logger, intervalMs = CHECK_EVERY_MS, now = Date.now }) {
  let timer;

  // Saves last month's board for one server, once. Returns whether it did.
  function archive(guildId, month) {
    if (!hasFeature(guildId, ProFeature.BOARD_ARCHIVE) || !normalizeLeveling(guildSettings.get(guildId, Setting.LEVELING)).enabled) {
      return false;
    }
    const last = month - 1;
    if ((store.mark(guildId) ?? -1) >= last) {
      return false;
    }
    const top = levels.topBetween(guildId, monthStartDay(last), monthStartDay(month), ARCHIVE_SIZE);
    store.save(guildId, last, top);
    return top.length > 0;
  }

  // Checks every server. Returns how many boards were saved.
  function sweep() {
    const month = monthNumber(now());
    let saved = 0;
    for (const guild of servedGuilds(client)) {
      try {
        saved += archive(guild.id, month) ? 1 : 0;
      } catch (error) {
        logger.warn("Couldn't save last month's leaderboard", { guildId: guild.id, error });
      }
    }
    return saved;
  }

  return {
    sweep,
    start() {
      if (timer) {
        return;
      }
      sweep();
      timer = setInterval(sweep, intervalMs);
      timer.unref?.();
    },
    stop() {
      clearInterval(timer);
      timer = undefined;
    },
  };
}
