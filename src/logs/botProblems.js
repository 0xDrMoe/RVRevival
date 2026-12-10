// What the bot couldn't do in a server, for the dashboard's Problems page.
//
// When a feature skips something because the bot lacks a permission
// (permissions/botAccess.js), staff are warned in the logs channel once a
// day. That message scrolls away, and a server with no logs channel never
// sees it. So each skip is also kept here: which feature, which permissions,
// in which channel, when it first happened and when it last did.
//
// One row per problem, not per skip: the same problem only moves its "last
// seen" time, at most once every NOTE_EVERY_MS (automod can skip on every
// message). Rows not seen for KEEP_DAYS are deleted.

import { openDatabase } from "../storage/database.js";

export const KEEP_DAYS = 30;
export const NOTE_EVERY_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
// Most a server's page lists.
export const MAX_PROBLEMS = 100;

export class BotProblemStore {
  #statements;
  // "<guild>:<feature>:<channel>:<permissions>" -> when it was last written
  #noted = new Map();

  constructor(database = ":memory:") {
    const db = typeof database === "string" ? openDatabase(database) : database;
    this.#statements = {
      note: db.prepare(`
        INSERT INTO bot_problems (guild_id, feature, channel_id, permissions, first_at, last_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (guild_id, feature, channel_id, permissions) DO UPDATE SET last_at = excluded.last_at`),
      list: db.prepare("SELECT feature, channel_id, permissions, first_at, last_at FROM bot_problems WHERE guild_id = ? AND last_at >= ? ORDER BY last_at DESC, feature LIMIT ?"),
      clear: db.prepare("DELETE FROM bot_problems WHERE guild_id = ?"),
      prune: db.prepare("DELETE FROM bot_problems WHERE last_at < ?"),
    };
  }

  // A feature skipped something. `permissions`: the names the bot lacks.
  // Returns whether it was written this time.
  note({ guildId, feature, channelId = null, permissions }, now = Date.now()) {
    const names = [...new Set(permissions)].sort().join(",");
    if (!guildId || !feature || !names) {
      return false;
    }
    const key = `${guildId}:${feature}:${channelId ?? ""}:${names}`;
    const last = this.#noted.get(key);
    if (last !== undefined && now - last < NOTE_EVERY_MS) {
      return false;
    }
    this.#noted.set(key, now);
    if (this.#noted.size > 5000) {
      this.#noted.delete(this.#noted.keys().next().value);
    }
    this.#statements.note.run(guildId, feature, channelId ?? "", names, now, now);
    return true;
  }

  // A server's problems, the latest first: [{ feature, channelId, permissions, firstAt, lastAt }].
  list(guildId, now = Date.now()) {
    return this.#statements.list.all(guildId, now - KEEP_DAYS * DAY_MS, MAX_PROBLEMS).map((row) => ({
      feature: row.feature,
      channelId: row.channel_id || null,
      permissions: row.permissions.split(","),
      firstAt: row.first_at,
      lastAt: row.last_at,
    }));
  }

  // Staff cleared the list (after fixing things). Returns how many went.
  clear(guildId) {
    for (const key of this.#noted.keys()) {
      if (key.startsWith(`${guildId}:`)) {
        this.#noted.delete(key);
      }
    }
    return Number(this.#statements.clear.run(guildId).changes);
  }

  prune(now = Date.now()) {
    return Number(this.#statements.prune.run(now - KEEP_DAYS * DAY_MS).changes);
  }
}
