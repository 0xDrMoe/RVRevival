// Raid protection's history, and lockdowns asked for on the dashboard
// (data/bot.db, migration 42).
//
// Events are what raid protection saw and did, for the dashboard's Raid
// protection page and /raid history. Requests are how the dashboard (another
// process) asks the bot to lock the server down or end a lockdown: the bot
// picks them up within seconds (claimPending), and a request the bot didn't
// get to in REQUEST_TTL_MS expires instead of running late.

import { openDatabase } from "../storage/database.js";

export const RaidEvent = Object.freeze({
  SPIKE: "spike", // many joins at once: { joins, seconds, actions: [...] }
  FLAGGED: "flagged", // a new account caught by the gate: { reason: age|avatar, ageDays, action: kicked|banned|alerted|failed }
  RAID_KICK: "raidKick", // members kicked for joining during a raid: { count }
  LOCKDOWN: "lockdown", // { by, auto, count, skipped, reason, endsAt }
  END: "end", // { by, auto, restored, failed, reason }
  INVITES: "invites", // invites paused or resumed: { by, auto, until }
});
export const RAID_EVENTS = Object.values(RaidEvent);

export const RequestAction = Object.freeze({ LOCKDOWN: "lockdown", END: "end" });
export const REQUEST_ACTIONS = Object.values(RequestAction);

// The newest events kept per server.
export const RAID_EVENTS_KEPT = 200;
// A dashboard request the bot hasn't picked up by then (it was offline) expires.
export const REQUEST_TTL_MS = 2 * 60 * 1000;
// Requests are kept this long after they ran, so the page can show the result.
const REQUEST_KEPT_MS = 24 * 60 * 60 * 1000;

const parse = (text) => {
  if (!text) {
    return {};
  }
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
};

const eventRow = (row) => ({ id: Number(row.id), kind: row.kind, userId: row.user_id ?? null, detail: parse(row.detail), at: Number(row.at) });
const requestRow = (row) =>
  row && {
    id: Number(row.id),
    guildId: row.guild_id,
    action: row.action,
    userId: row.user_id,
    reason: row.reason ?? null,
    minutes: row.minutes === null ? null : Number(row.minutes),
    at: Number(row.at),
    doneAt: row.done_at === null ? null : Number(row.done_at),
    result: row.result ? parse(row.result) : null,
  };

export class RaidStore {
  #statements;

  // `database` is an open database, or a file name (":memory:" for tests).
  constructor(database = ":memory:") {
    const db = typeof database === "string" ? openDatabase(database) : database;
    this.#statements = {
      insert: db.prepare("INSERT INTO raid_events (guild_id, kind, user_id, detail, at) VALUES (?, ?, ?, ?, ?)"),
      trim: db.prepare(`
        DELETE FROM raid_events WHERE guild_id = ? AND id NOT IN (
          SELECT id FROM raid_events WHERE guild_id = ? ORDER BY at DESC, id DESC LIMIT ?)`),
      list: db.prepare("SELECT * FROM raid_events WHERE guild_id = ? ORDER BY at DESC, id DESC LIMIT ?"),
      countSince: db.prepare("SELECT kind, COUNT(*) AS total FROM raid_events WHERE guild_id = ? AND at >= ? GROUP BY kind"),
      request: db.prepare("INSERT INTO raid_requests (guild_id, action, user_id, reason, minutes, at) VALUES (?, ?, ?, ?, ?, ?)"),
      getRequest: db.prepare("SELECT * FROM raid_requests WHERE id = ?"),
      pendingFor: db.prepare("SELECT * FROM raid_requests WHERE guild_id = ? AND done_at IS NULL ORDER BY id LIMIT 1"),
      lastFor: db.prepare("SELECT * FROM raid_requests WHERE guild_id = ? ORDER BY id DESC LIMIT 1"),
      pending: db.prepare("SELECT * FROM raid_requests WHERE done_at IS NULL ORDER BY id LIMIT ?"),
      finish: db.prepare("UPDATE raid_requests SET done_at = ?, result = ? WHERE id = ? AND done_at IS NULL"),
      prune: db.prepare("DELETE FROM raid_requests WHERE done_at IS NOT NULL AND done_at < ?"),
    };
  }

  record(guildId, kind, { userId = null, detail = {}, at = Date.now() } = {}) {
    if (!RAID_EVENTS.includes(kind)) {
      throw new Error(`Unknown raid event: ${kind}`);
    }
    this.#statements.insert.run(guildId, kind, userId, JSON.stringify(detail), at);
    this.#statements.trim.run(guildId, guildId, RAID_EVENTS_KEPT);
  }

  // [{ id, kind, userId, detail, at }], newest first.
  list(guildId, limit = 50) {
    return this.#statements.list.all(guildId, Math.max(1, Math.min(limit, RAID_EVENTS_KEPT))).map(eventRow);
  }

  // { [kind]: count } since `since`.
  countsSince(guildId, since) {
    return Object.fromEntries(this.#statements.countSince.all(guildId, since).map((row) => [row.kind, Number(row.total)]));
  }

  // --- Dashboard requests -------------------------------------------------------

  // Saves a request and returns it. One waiting request per server at most:
  // returns null when one is already waiting.
  request(guildId, action, { userId, reason = null, minutes = null, at = Date.now() }) {
    if (!REQUEST_ACTIONS.includes(action)) {
      throw new Error(`Unknown raid request: ${action}`);
    }
    if (this.pendingFor(guildId, at)) {
      return null;
    }
    const { lastInsertRowid } = this.#statements.request.run(guildId, action, userId, reason, minutes, at);
    return this.get(Number(lastInsertRowid));
  }

  get(id) {
    return requestRow(this.#statements.getRequest.get(id)) ?? null;
  }

  // The request waiting for this server (not yet expired), or null.
  pendingFor(guildId, now = Date.now()) {
    const row = requestRow(this.#statements.pendingFor.get(guildId));
    return row && now - row.at < REQUEST_TTL_MS ? row : null;
  }

  // The newest request for this server, done or not.
  lastFor(guildId) {
    return requestRow(this.#statements.lastFor.get(guildId)) ?? null;
  }

  // Requests the bot should run now. Expired ones are closed on the way.
  claimPending(now = Date.now(), limit = 20) {
    const ready = [];
    for (const row of this.#statements.pending.all(limit).map(requestRow)) {
      if (now - row.at >= REQUEST_TTL_MS) {
        this.finish(row.id, { status: "expired" }, now);
      } else {
        ready.push(row);
      }
    }
    return ready;
  }

  // Marks a request done. Returns false when it already was.
  finish(id, result, now = Date.now()) {
    this.#statements.prune.run(now - REQUEST_KEPT_MS);
    return this.#statements.finish.run(now, JSON.stringify(result), id).changes > 0;
  }
}
