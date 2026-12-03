// What the bot process tells the dashboard's Developer section (data/bot.db),
// since the dashboard runs as its own process and can't ask the bot directly:
//
//   - bot_guilds: every server the bot is in, as the bot last saw it (name,
//     icon, owner, member count, when the bot joined, which shard). The bot
//     rewrites the whole list when it connects and every GUILD_SYNC_MS, and
//     changes single rows when it joins, leaves or a server is renamed.
//   - bot_health: one health report, written with each heartbeat: memory,
//     uptime, shards and their ping, versions, and how many warnings and
//     errors were logged (messages only, never their details).
//
// Only the bot's developers can see any of it (dashboard/developer.js).

import { Status, version as discordJsVersion } from "discord.js";
import { inTransaction, openDatabase } from "../storage/database.js";

export const GUILD_SYNC_MS = 10 * 60 * 1000;
export const HEALTH_REPORT = "process";
// Other reports in bot_health: the nightly backups (storage/backups.js) and
// the slash command registration (commands/registration.js).
export const BACKUP_REPORT = "backup";
export const COMMANDS_REPORT = "commands";

const HOUR_MS = 60 * 60 * 1000;
// Problem counts cover the last day, an hour at a time.
const PROBLEM_HOURS = 24;
// The latest errors kept for the Developer page, and how long each message may be.
const RECENT_ERRORS = 20;
const MAX_MESSAGE = 200;

// A discord.js Guild as a bot_guilds row.
export function guildRow(guild) {
  return {
    id: guild.id,
    name: String(guild.name ?? "").slice(0, 100),
    icon: guild.icon ?? null,
    ownerId: guild.ownerId ?? null,
    memberCount: Number.isFinite(guild.memberCount) ? guild.memberCount : null,
    joinedAt: Number.isFinite(guild.joinedTimestamp) ? guild.joinedTimestamp : null,
    shardId: Number.isInteger(guild.shardId) ? guild.shardId : null,
  };
}

const fromRow = (row) => ({
  id: row.guild_id,
  name: row.name,
  icon: row.icon ?? null,
  ownerId: row.owner_id ?? null,
  memberCount: row.member_count ?? null,
  joinedAt: row.joined_at ?? null,
  shardId: row.shard_id ?? null,
  updatedAt: row.updated_at,
});

export class BotHealthStore {
  #db;
  #statements;

  // `database` is an open database, or a file name (":memory:" for tests).
  constructor(database = ":memory:") {
    this.#db = typeof database === "string" ? openDatabase(database) : database;
    this.#statements = {
      upsert: this.#db.prepare(`
        INSERT INTO bot_guilds (guild_id, name, icon, owner_id, member_count, joined_at, shard_id, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (guild_id) DO UPDATE SET
          name = excluded.name, icon = excluded.icon, owner_id = excluded.owner_id,
          member_count = excluded.member_count, joined_at = COALESCE(excluded.joined_at, joined_at),
          shard_id = excluded.shard_id, updated_at = excluded.updated_at`),
      remove: this.#db.prepare("DELETE FROM bot_guilds WHERE guild_id = ?"),
      removeOlder: this.#db.prepare("DELETE FROM bot_guilds WHERE updated_at < ?"),
      all: this.#db.prepare("SELECT * FROM bot_guilds ORDER BY member_count DESC, guild_id"),
      one: this.#db.prepare("SELECT * FROM bot_guilds WHERE guild_id = ?"),
      writeHealth: this.#db.prepare(`
        INSERT INTO bot_health (name, value, updated_at) VALUES (?, ?, ?)
        ON CONFLICT (name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`),
      readHealth: this.#db.prepare("SELECT value, updated_at FROM bot_health WHERE name = ?"),
    };
  }

  // Saves one server (joined, renamed, new owner...).
  saveGuild(row, now = Date.now()) {
    this.#statements.upsert.run(row.id, row.name, row.icon, row.ownerId, row.memberCount, row.joinedAt, row.shardId, now);
  }

  removeGuild(guildId) {
    this.#statements.remove.run(guildId);
  }

  // Replaces the whole list with `rows`: servers not in it are gone.
  syncGuilds(rows, now = Date.now()) {
    inTransaction(this.#db, () => {
      for (const row of rows) {
        this.saveGuild(row, now);
      }
      this.#statements.removeOlder.run(now);
    });
  }

  guilds() {
    return this.#statements.all.all().map(fromRow);
  }

  guild(guildId) {
    const row = this.#statements.one.get(guildId);
    return row ? fromRow(row) : null;
  }

  writeHealth(report, now = Date.now(), name = HEALTH_REPORT) {
    this.#statements.writeHealth.run(name, JSON.stringify(report), now);
  }

  // { report, updatedAt } or null.
  readHealth(name = HEALTH_REPORT) {
    const row = this.#statements.readHealth.get(name);
    if (!row) {
      return null;
    }
    try {
      return { report: JSON.parse(row.value), updatedAt: row.updated_at };
    } catch {
      return null;
    }
  }
}

// Counts the warnings and errors the bot logs (utils/logger.js onProblem), an
// hour at a time over the last day, and keeps the latest error messages.
// In memory only: the counts start again when the bot restarts.
export function createProblemCounter({ now = () => Date.now() } = {}) {
  const hours = new Map();
  const recent = [];
  let errorsSinceStart = 0;
  let warningsSinceStart = 0;

  const prune = (hour) => {
    for (const key of hours.keys()) {
      if (key <= hour - PROBLEM_HOURS) {
        hours.delete(key);
      }
    }
  };

  return {
    record(level, message) {
      const at = now();
      const hour = Math.floor(at / HOUR_MS);
      const bucket = hours.get(hour) ?? { errors: 0, warnings: 0 };
      if (level === "error") {
        bucket.errors += 1;
        errorsSinceStart += 1;
        recent.unshift({ at, message: String(message).slice(0, MAX_MESSAGE) });
        recent.length = Math.min(recent.length, RECENT_ERRORS);
      } else {
        bucket.warnings += 1;
        warningsSinceStart += 1;
      }
      hours.set(hour, bucket);
      prune(hour);
    },

    // { errors24h, warnings24h, errorsSinceStart, warningsSinceStart, perHour: [{ hour, errors, warnings }] (oldest first), recent }
    snapshot() {
      const hour = Math.floor(now() / HOUR_MS);
      prune(hour);
      const perHour = Array.from({ length: PROBLEM_HOURS }, (_, index) => {
        const at = hour - (PROBLEM_HOURS - 1) + index;
        const bucket = hours.get(at) ?? { errors: 0, warnings: 0 };
        return { hour: at * HOUR_MS, ...bucket };
      });
      return {
        errors24h: perHour.reduce((sum, entry) => sum + entry.errors, 0),
        warnings24h: perHour.reduce((sum, entry) => sum + entry.warnings, 0),
        errorsSinceStart,
        warningsSinceStart,
        perHour,
        recent: [...recent],
      };
    },
  };
}

const statusName = (status) => (typeof Status[status] === "string" ? Status[status] : String(status ?? "Unknown"));

// The health report for bot_health, from the discord.js client (null before
// it exists) and the problem counter.
export function healthReport({ client, problems, startedAt, at = Date.now() }) {
  const memory = process.memoryUsage();
  const guilds = client?.guilds?.cache;
  let members = 0;
  guilds?.forEach((guild) => {
    members += Number.isFinite(guild.memberCount) ? guild.memberCount : 0;
  });
  const shards = [];
  client?.ws?.shards?.forEach((shard) => {
    shards.push({
      id: shard.id,
      status: statusName(shard.status),
      ping: Number.isFinite(shard.ping) && shard.ping >= 0 ? Math.round(shard.ping) : null,
      guilds: guilds ? guilds.filter((guild) => guild.shardId === shard.id).size : 0,
    });
  });
  return {
    at,
    pid: process.pid,
    node: process.version,
    discordJs: discordJsVersion,
    platform: `${process.platform} ${process.arch}`,
    startedAt,
    processUptimeMs: Math.round(process.uptime() * 1000),
    memory: { rss: memory.rss, heapUsed: memory.heapUsed, heapTotal: memory.heapTotal, external: memory.external },
    guilds: guilds?.size ?? 0,
    members,
    cachedUsers: client?.users?.cache?.size ?? 0,
    ping: Number.isFinite(client?.ws?.ping) && client.ws.ping >= 0 ? Math.round(client.ws.ping) : null,
    shards,
    problems: problems?.snapshot() ?? null,
  };
}
