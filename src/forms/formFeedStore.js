// Form feeds (the dashboard's Form feeds page) in data/bot.db, table
// form_feeds. Each one is a Google Form (or anything else that can send a web
// request) whose responses Rabble posts in a channel. `secret` is the key the
// form's script sends with every response; anyone who has it can post, so it
// can be replaced at any time. Responses are never stored here.

import { randomBytes } from "node:crypto";
import { openDatabase } from "../storage/database.js";
import { ceilingFor } from "../dashboard/public/planLimits.js";
import { parseRoleIds, pingRoleIds, roleColumn } from "../utils/pingRoles.js";

// The most any plan allows; each server's own limit is limitOf(guildId, "formFeeds") (plans/plans.js).
export const MAX_FORM_FEEDS = ceilingFor("formFeeds");
export const MAX_FORM_NAME_LENGTH = 80;

// 32 URL-safe characters (192 bits).
export const newFormSecret = () => randomBytes(24).toString("base64url");

const toFormFeed = (row) =>
  row
    ? {
        id: row.id,
        guildId: row.guild_id,
        name: row.name,
        channelId: row.channel_id,
        // The roles each response pings (saved before lists: the one role).
        roleIds: parseRoleIds(row.role_ids, row.role_id),
        color: row.color ?? null,
        showEmail: row.show_email === 1,
        secret: row.secret,
        formTitle: row.form_title ?? null,
        posts: row.posts,
        lastPostAt: row.last_post_at ?? null,
        lastError: row.last_error ?? null,
        createdBy: row.created_by,
        createdAt: row.created_at,
      }
    : undefined;

export class FormFeedStore {
  #db;
  #statements;

  constructor(database = ":memory:") {
    this.#db = typeof database === "string" ? openDatabase(database) : database;
    this.#statements = {
      insert: this.#db.prepare(`
        INSERT INTO form_feeds (guild_id, name, channel_id, role_id, role_ids, color, show_email, secret, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`),
      get: this.#db.prepare("SELECT * FROM form_feeds WHERE id = ?"),
      list: this.#db.prepare("SELECT * FROM form_feeds WHERE guild_id = ? ORDER BY id"),
      count: this.#db.prepare("SELECT COUNT(*) AS total FROM form_feeds WHERE guild_id = ?"),
      update: this.#db.prepare(`
        UPDATE form_feeds SET name = ?, channel_id = ?, role_id = ?, role_ids = ?, color = ?, show_email = ?
        WHERE guild_id = ? AND id = ? RETURNING *`),
      secret: this.#db.prepare("UPDATE form_feeds SET secret = ? WHERE guild_id = ? AND id = ? RETURNING *"),
      posted: this.#db.prepare("UPDATE form_feeds SET posts = posts + 1, last_post_at = ?, last_error = NULL, form_title = COALESCE(?, form_title) WHERE id = ? RETURNING posts"),
      failed: this.#db.prepare("UPDATE form_feeds SET last_error = ? WHERE id = ?"),
      delete: this.#db.prepare("DELETE FROM form_feeds WHERE guild_id = ? AND id = ?"),
    };
  }

  // `roleIds` (or the older `roleId`): the roles each response pings.
  add({ guildId, name, channelId, roleIds, roleId, color = null, showEmail = false, createdBy, createdAt = Date.now(), secret = newFormSecret() }) {
    const roles = pingRoleIds({ roleIds, roleId });
    return toFormFeed(this.#statements.insert.get(guildId, name, channelId, roles[0] ?? null, roleColumn(roles), color, showEmail ? 1 : 0, secret, createdBy, createdAt));
  }

  get(id) {
    return toFormFeed(this.#statements.get.get(id));
  }

  list(guildId) {
    return this.#statements.list.all(guildId).map(toFormFeed);
  }

  count(guildId) {
    return Number(this.#statements.count.get(guildId).total);
  }

  // Returns the changed feed, or undefined when it isn't this server's.
  update(guildId, id, { name, channelId, roleIds, roleId, color = null, showEmail = false }) {
    const roles = pingRoleIds({ roleIds, roleId });
    return toFormFeed(this.#statements.update.get(name, channelId, roles[0] ?? null, roleColumn(roles), color, showEmail ? 1 : 0, guildId, id));
  }

  // A new key: the old one stops working at once.
  replaceSecret(guildId, id, secret = newFormSecret()) {
    return toFormFeed(this.#statements.secret.get(secret, guildId, id));
  }

  // A response was posted. Returns its number (1 for the first).
  posted(id, { at = Date.now(), formTitle = null } = {}) {
    return Number(this.#statements.posted.get(at, formTitle, id)?.posts ?? 0);
  }

  failed(id, error) {
    this.#statements.failed.run(String(error).slice(0, 300), id);
  }

  delete(guildId, id) {
    return this.#statements.delete.run(guildId, id).changes > 0;
  }
}
