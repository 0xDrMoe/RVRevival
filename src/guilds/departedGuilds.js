// Deletes the data of servers that removed the bot, after a grace period.
//
// When the bot is removed from a server (or was removed while it was offline),
// the server is noted in departed_guilds with the time. If the bot is added
// back within DEPARTED_GRACE_DAYS, the note is dropped and nothing is lost.
// After that, every row with that server's guild_id is deleted, in every
// table (found by looking at the tables, so new features are covered without
// changing this file), except the few listed in KEEP_TABLES.
//
// A guard stops a mistake (a different bot token pointed at this database, a
// login that sees no servers) from marking most servers as gone at once.

import { inTransaction } from "../storage/database.js";
import { PERSONAL_SCOPE } from "./guildScope.js";

export const DEPARTED_GRACE_DAYS = 30;
export const PURGE_CHECK_MS = 6 * 60 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;
// settings_changes: tells the other process (the dashboard) which server's
//   settings changed, so it must see the deletes; it holds no data.
// dev_actions: the developers' own audit log, kept 90 days.
// bot_guilds: the bot's current server list (the row goes on leave already).
// departed_guilds: this file's own list.
// guild_plans, pro_servers: a server keeps its Pro if it adds the bot back
//   later, and a subscriber's choice of servers is theirs to change.
// legacy_guilds, kept_features: a grandfathered server stays so, and keeps
//   the Pro extras it had, if it adds the bot back.
// ai_credits, ai_addons, ai_payments: credits and AI plans are paid for, and
//   the free credits are given once.
const KEEP_TABLES = new Set(["settings_changes", "dev_actions", "bot_guilds", "departed_guilds", "guild_plans", "pro_servers", "legacy_guilds", "kept_features", "ai_credits", "ai_addons", "ai_payments"]);
// Rows that belong to a server through another table instead of a guild_id.
const CHILD_TABLES = [{ parent: "giveaways", sql: "DELETE FROM giveaway_entries WHERE giveaway_id IN (SELECT id FROM giveaways WHERE guild_id = ?)" }];
// Stop marking servers as gone when more than this share of the known ones
// would be marked at once (and more than a handful).
const MAX_SHARE_AT_ONCE = 0.5;
const SMALL_COUNT = 5;

export class DepartedGuilds {
  #db;
  #statements;
  #tables;

  constructor(db) {
    this.#db = db;
    this.#statements = {
      mark: db.prepare("INSERT INTO departed_guilds (guild_id, left_at) VALUES (?, ?) ON CONFLICT (guild_id) DO NOTHING"),
      unmark: db.prepare("DELETE FROM departed_guilds WHERE guild_id = ?"),
      all: db.prepare("SELECT guild_id, left_at FROM departed_guilds ORDER BY left_at"),
      due: db.prepare("SELECT guild_id, left_at FROM departed_guilds WHERE left_at <= ? ORDER BY left_at"),
    };
  }

  // The tables with a guild_id column, minus KEEP_TABLES.
  guildTables() {
    if (!this.#tables) {
      const names = this.#db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
        .all()
        .map((row) => row.name);
      this.#tables = names.filter(
        (name) => !KEEP_TABLES.has(name) && /^[a-z_][a-z0-9_]*$/.test(name) && this.#db.prepare(`PRAGMA table_info(${name})`).all().some((column) => column.name === "guild_id"),
      );
    }
    return this.#tables;
  }

  // Every server that has any data stored.
  guildsWithData() {
    const ids = new Set();
    for (const table of this.guildTables()) {
      for (const row of this.#db.prepare(`SELECT DISTINCT guild_id FROM ${table}`).all()) {
        if (row.guild_id && String(row.guild_id) !== PERSONAL_SCOPE) {
          ids.add(String(row.guild_id));
        }
      }
    }
    return ids;
  }

  markLeft(guildId, now = Date.now()) {
    this.#statements.mark.run(guildId, now);
  }

  markBack(guildId) {
    this.#statements.unmark.run(guildId);
  }

  list() {
    return this.#statements.all.all().map((row) => ({ guildId: row.guild_id, leftAt: row.left_at }));
  }

  // Brings the list in line with the servers the bot is in now: those it's in
  // are dropped from the list; those with data that it isn't in are added
  // (it was removed while offline). Returns { marked, back, skipped }.
  reconcile(currentIds, now = Date.now()) {
    const current = new Set(currentIds);
    let back = 0;
    for (const { guildId } of this.list()) {
      if (current.has(guildId)) {
        this.markBack(guildId);
        back += 1;
      }
    }
    const listed = new Set(this.list().map((entry) => entry.guildId));
    const known = this.guildsWithData();
    const missing = [...known].filter((id) => !current.has(id) && !listed.has(id));
    if (current.size === 0 || (missing.length > SMALL_COUNT && missing.length > known.size * MAX_SHARE_AT_ONCE)) {
      return { marked: 0, back, skipped: missing.length };
    }
    for (const guildId of missing) {
      this.markLeft(guildId, now);
    }
    return { marked: missing.length, back, skipped: 0 };
  }

  // Deletes one server's data everywhere. Returns the number of rows deleted.
  purgeGuild(guildId) {
    return inTransaction(this.#db, () => {
      let rows = 0;
      for (const child of CHILD_TABLES) {
        if (this.guildTables().includes(child.parent)) {
          rows += Number(this.#db.prepare(child.sql).run(guildId).changes);
        }
      }
      for (const table of this.guildTables()) {
        rows += Number(this.#db.prepare(`DELETE FROM ${table} WHERE guild_id = ?`).run(guildId).changes);
      }
      this.#statements.unmark.run(guildId);
      return rows;
    });
  }

  // Deletes the data of every server gone longer than `graceDays`, skipping
  // any in `currentIds` (back already). Returns [{ guildId, leftAt, rows }].
  purgeExpired({ now = Date.now(), graceDays = DEPARTED_GRACE_DAYS, currentIds = [] } = {}) {
    const current = new Set(currentIds);
    const purged = [];
    for (const row of this.#statements.due.all(now - graceDays * DAY_MS)) {
      if (current.has(row.guild_id)) {
        this.markBack(row.guild_id);
        continue;
      }
      purged.push({ guildId: row.guild_id, leftAt: row.left_at, rows: this.purgeGuild(row.guild_id) });
    }
    return purged;
  }
}

// Wires the store to the bot: marks on leave, unmarks on join, reconciles on
// connect and purges every PURGE_CHECK_MS.
// `onPurged(guildId)` runs after a server's data is deleted (the bot's
// settings cache drops it).
// `keepIds()` → servers to treat as current although the bot isn't in them
// (servers that run their own custom bot instead).
export function createDepartedGuildCleanup({ store, logger, graceDays = DEPARTED_GRACE_DAYS, now = Date.now, onPurged = () => {}, keepIds = () => [] }) {
  let timer;
  let client;
  const kept = () => {
    try {
      return [...keepIds()];
    } catch (error) {
      logger.warn("Couldn't read the servers to keep", { error });
      return [];
    }
  };
  const currentIds = () => [...new Set([...(client?.guilds.cache.keys() ?? []), ...kept()])];

  const purge = () => {
    try {
      for (const entry of store.purgeExpired({ now: now(), graceDays, currentIds: currentIds() })) {
        onPurged(entry.guildId);
        logger.info("Deleted the data of a server that removed the bot", { guildId: entry.guildId, leftAt: new Date(entry.leftAt).toISOString(), rows: entry.rows });
      }
    } catch (error) {
      logger.error("Couldn't delete the data of servers that removed the bot", { error });
    }
  };

  return {
    start(readyClient) {
      client = readyClient;
      try {
        const result = store.reconcile(currentIds(), now());
        if (result.skipped > 0) {
          logger.warn("Not marking servers as gone: too many at once. Is this the right bot token for this database?", { servers: result.skipped });
        } else if (result.marked > 0) {
          logger.info("Servers removed the bot while it was offline; their data will be deleted after the grace period", { servers: result.marked, graceDays });
        }
      } catch (error) {
        logger.error("Couldn't check for servers that removed the bot", { error });
      }
      clearInterval(timer);
      purge();
      timer = setInterval(purge, PURGE_CHECK_MS);
      timer.unref?.();
    },
    stop() {
      clearInterval(timer);
    },
    // Events.GuildDelete. An outage (guild.available false) isn't a removal.
    guildLeft(guild) {
      if (guild?.available === false || kept().includes(guild.id)) {
        return;
      }
      store.markLeft(guild.id, now());
    },
    // Events.GuildCreate.
    guildJoined(guild) {
      store.markBack(guild.id);
    },
    purge,
  };
}
