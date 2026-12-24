// Custom bots (Pro): a server runs Rabble's features under its own bot
// application, with its own name, avatar and profile everywhere in Discord.
//
// The server's owner pastes the bot's token on the dashboard (Custom bot
// page). It is checked with Discord, encrypted (vault.js) and saved here. The
// custom bot runner (runner.js, pm2 app rabble-custom) starts one bot process per
// enabled row whose server has Pro; that process reports in every minute
// (heartbeat). While it is running and in its server, it looks after that
// server and Rabble steps back there (guilds/guildScope.js); if it stops,
// Rabble takes over again by itself.

import { openSecret, sealSecret } from "./vault.js";

// A bot that reported in this recently is running.
export const CUSTOM_BOT_LIVE_MS = 3 * 60 * 1000;
export const CUSTOM_BOT_HEARTBEAT_MS = 60 * 1000;

const toBot = (row) =>
  row && {
    guildId: row.guild_id,
    ownerId: row.owner_id,
    appId: row.app_id,
    botUserId: row.bot_user_id,
    name: row.bot_name,
    avatar: row.bot_avatar ?? null,
    enabled: row.enabled === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    heartbeatAt: row.heartbeat_at ?? null,
    inGuild: row.in_guild === 1,
    lastError: row.last_error ?? null,
    // Set up while custom bots came with Pro: it keeps running on Pro alone.
    kept: row.kept === 1,
  };

export class CustomBotStore {
  #statements;
  #key;
  #now;

  // `key`: the vault key (parseVaultKey), or null when custom bots are off.
  constructor(db, { key = null, now = Date.now } = {}) {
    this.#key = key;
    this.#now = now;
    this.#statements = {
      get: db.prepare("SELECT * FROM custom_bots WHERE guild_id = ?"),
      all: db.prepare("SELECT * FROM custom_bots ORDER BY created_at"),
      ids: db.prepare("SELECT guild_id FROM custom_bots"),
      live: db.prepare("SELECT guild_id FROM custom_bots WHERE enabled = 1 AND in_guild = 1 AND heartbeat_at >= ?"),
      byApp: db.prepare("SELECT guild_id FROM custom_bots WHERE app_id = ?"),
      save: db.prepare(
        `INSERT INTO custom_bots (guild_id, owner_id, app_id, bot_user_id, bot_name, bot_avatar, token, enabled, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
         ON CONFLICT (guild_id) DO UPDATE SET owner_id = excluded.owner_id, app_id = excluded.app_id, bot_user_id = excluded.bot_user_id,
           bot_name = excluded.bot_name, bot_avatar = excluded.bot_avatar, token = excluded.token, enabled = 1, updated_at = excluded.updated_at,
           heartbeat_at = NULL, in_guild = 0, last_error = NULL`,
      ),
      enabled: db.prepare("UPDATE custom_bots SET enabled = ?, updated_at = ? WHERE guild_id = ?"),
      heartbeat: db.prepare("UPDATE custom_bots SET heartbeat_at = ?, in_guild = ?, last_error = ?, bot_name = COALESCE(?, bot_name), bot_avatar = COALESCE(?, bot_avatar) WHERE guild_id = ?"),
      stopped: db.prepare("UPDATE custom_bots SET heartbeat_at = NULL, in_guild = 0, last_error = ? WHERE guild_id = ?"),
      remove: db.prepare("DELETE FROM custom_bots WHERE guild_id = ?"),
    };
  }

  get available() {
    return this.#key !== null;
  }

  get(guildId) {
    return toBot(this.#statements.get.get(String(guildId))) ?? null;
  }

  all() {
    return this.#statements.all.all().map(toBot);
  }

  // Every server with a custom bot set up (running or not).
  guildIds() {
    return new Set(this.#statements.ids.all().map((row) => row.guild_id));
  }

  // Servers whose custom bot is running and in the server right now.
  liveGuildIds(now = this.#now()) {
    return new Set(this.#statements.live.all(now - CUSTOM_BOT_LIVE_MS).map((row) => row.guild_id));
  }

  isLive(bot, now = this.#now()) {
    return Boolean(bot?.enabled && bot.inGuild && bot.heartbeatAt !== null && bot.heartbeatAt >= now - CUSTOM_BOT_LIVE_MS);
  }

  // The server an application is already set up for, or null.
  guildOfApp(appId) {
    return this.#statements.byApp.get(String(appId))?.guild_id ?? null;
  }

  // Saves (or replaces) a server's bot. `token` is encrypted here.
  save(guildId, { ownerId, appId, botUserId, name, avatar = null, token }) {
    if (!this.#key) {
      throw new Error("Custom bots are off: CUSTOM_BOT_KEY isn't set.");
    }
    const at = this.#now();
    const id = String(guildId);
    this.#statements.save.run(id, String(ownerId), String(appId), String(botUserId), String(name).slice(0, 100), avatar, sealSecret(this.#key, token, id), at, at);
    return this.get(id);
  }

  // The bot's token, for its own process only.
  token(guildId) {
    const row = this.#statements.get.get(String(guildId));
    if (!row || !this.#key) {
      return null;
    }
    return openSecret(this.#key, row.token, row.guild_id);
  }

  setEnabled(guildId, enabled) {
    this.#statements.enabled.run(enabled ? 1 : 0, this.#now(), String(guildId));
    return this.get(guildId);
  }

  // From the bot's process: it is running, whether it is in its server, and
  // its current name and avatar.
  heartbeat(guildId, { inGuild, error = null, name = null, avatar = null }) {
    this.#statements.heartbeat.run(this.#now(), inGuild ? 1 : 0, error ? String(error).slice(0, 300) : null, name, avatar, String(guildId));
  }

  // From the runner: the bot stopped (with why, if it failed).
  stopped(guildId, error = null) {
    this.#statements.stopped.run(error ? String(error).slice(0, 300) : null, String(guildId));
  }

  remove(guildId) {
    return Number(this.#statements.remove.run(String(guildId)).changes) > 0;
  }
}
