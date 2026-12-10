// How the bot is growing, for the Developer page: each week, how many servers
// added it, how many of those got set up within a week, and how many removed it.
//
// Two tables:
//   - server_growth_weeks: one row of counts per week. No server is named, so
//     the history stays after a server's own data is deleted.
//   - server_arrivals: when each server added the bot and when it was first
//     set up. It has a guild_id, so it is deleted with the rest of a server's
//     data after it removes the bot (guilds/departedGuilds.js).
//
// "Set up" means the first change saved on the dashboard, or the first use of
// one of the SETUP_COMMANDS in Discord. Only servers that added the bot after
// this was built have an arrival, so older servers are never counted.

import { openDatabase } from "../storage/database.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
// A server counts as set up if that happens within this long of adding the bot.
export const SETUP_WINDOW_MS = WEEK_MS;
// Weeks begin on Monday, 00:00 UTC. 1 January 1970 was a Thursday.
const FIRST_MONDAY = 4 * DAY_MS;
export const weekOf = (time) => Math.floor((time - FIRST_MONDAY) / WEEK_MS) * WEEK_MS + FIRST_MONDAY;

// Commands that configure a feature. Running one counts as setting the server up.
export const SETUP_COMMANDS = new Set([
  "settings", "welcome", "tickets", "rolepanel", "automod", "antinuke", "raid", "starboard", "birthday", "levels",
  "feed", "autoresponder", "tag", "schedule", "sticky", "color", "country-staff", "events", "voice", "quote",
]);
// "/welcome channel" → "welcome" (see commandUsageName).
export const isSetupCommand = (usageName) => SETUP_COMMANDS.has(String(usageName ?? "").replace(/^\//, "").split(" ")[0]);

export class ServerGrowthStore {
  #statements;

  constructor(database = ":memory:") {
    const db = typeof database === "string" ? openDatabase(database) : database;
    const bump = (column) =>
      db.prepare(`
        INSERT INTO server_growth_weeks (week, ${column}) VALUES (?, 1)
        ON CONFLICT (week) DO UPDATE SET ${column} = ${column} + 1`);
    this.#statements = {
      added: bump("added"),
      setUp: bump("set_up"),
      removed: bump("removed"),
      arrive: db.prepare(`
        INSERT INTO server_arrivals (guild_id, joined_at, set_up_at) VALUES (?, ?, NULL)
        ON CONFLICT (guild_id) DO UPDATE SET joined_at = excluded.joined_at, set_up_at = NULL`),
      arrival: db.prepare("SELECT joined_at, set_up_at FROM server_arrivals WHERE guild_id = ?"),
      markSetUp: db.prepare("UPDATE server_arrivals SET set_up_at = ? WHERE guild_id = ? AND set_up_at IS NULL"),
      weeks: db.prepare("SELECT week, added, set_up, removed FROM server_growth_weeks WHERE week >= ? ORDER BY week"),
      waiting: db.prepare("SELECT COUNT(*) AS count FROM server_arrivals WHERE set_up_at IS NULL AND joined_at > ?"),
    };
  }

  // The bot was added to a server.
  joined(guildId, now = Date.now()) {
    this.#statements.arrive.run(guildId, now);
    this.#statements.added.run(weekOf(now));
  }

  // The bot was removed from a server.
  left(_guildId, now = Date.now()) {
    this.#statements.removed.run(weekOf(now));
  }

  // Someone changed a setting. Counts once per arrival, and only inside the
  // window; true when this was the server's first. Cheap enough to call on
  // every change: one indexed read when there is nothing to do.
  setUp(guildId, now = Date.now()) {
    const arrival = this.#statements.arrival.get(guildId);
    if (!arrival || arrival.set_up_at !== null) {
      return false;
    }
    this.#statements.markSetUp.run(now, guildId);
    if (now - arrival.joined_at <= SETUP_WINDOW_MS) {
      // Counted in the week the server arrived, so each week's share is its own.
      this.#statements.setUp.run(weekOf(arrival.joined_at));
    }
    return true;
  }

  // The last `weeks` weeks, oldest first, this week included, with empty
  // weeks filled in: [{ week, added, setUp, removed }]. `waiting`: servers
  // that arrived in the last week and haven't been set up yet.
  report({ weeks = 12, now = Date.now() } = {}) {
    const current = weekOf(now);
    const first = current - (weeks - 1) * WEEK_MS;
    const saved = new Map(this.#statements.weeks.all(first).map((row) => [row.week, row]));
    const rows = [];
    for (let week = first; week <= current; week += WEEK_MS) {
      const row = saved.get(week);
      rows.push({ week, added: row?.added ?? 0, setUp: row?.set_up ?? 0, removed: row?.removed ?? 0 });
    }
    return { weeks: rows, waiting: this.#statements.waiting.get(now - SETUP_WINDOW_MS).count, setupDays: SETUP_WINDOW_MS / DAY_MS };
  }
}
