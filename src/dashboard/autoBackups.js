// Automatic settings backups, a Pro extra. A server picks daily or weekly on
// the Backup page; the dashboard then saves a backup file (the same one the
// Download button gives, see backup.js) on that schedule and keeps the newest
// AUTO_BACKUP_KEEP. Any of them can be restored with one click, through the
// same checks as an uploaded file.
//
// Backups are only made while the server has Pro. A server that loses Pro
// keeps the ones it has and can still download or restore them (nothing is
// deleted); its schedule just waits until it has Pro again.

import { Plan } from "../plans/plans.js";
import { buildBackup } from "./backup.js";

export const AUTO_BACKUP_KEEP = 10;
const HOUR_MS = 60 * 60 * 1000;
export const AUTO_BACKUP_EVERY = Object.freeze({ daily: 24 * HOUR_MS, weekly: 7 * 24 * HOUR_MS });
// How often the dashboard looks for servers that are due.
export const AUTO_BACKUP_CHECK_MS = HOUR_MS;
// A run that comes a little early (the hourly check drifting) still counts.
const SLACK_MS = 5 * 60 * 1000;

export class InvalidAutoBackup extends Error {
  name = "InvalidAutoBackup";
}

const toBackup = (row) => ({ id: row.id, createdAt: row.created_at, settings: row.settings });

export class AutoBackupStore {
  #statements;
  #now;

  constructor(db, { now = Date.now } = {}) {
    this.#now = now;
    this.#statements = {
      schedule: db.prepare("SELECT every, updated_at, last_run_at FROM auto_backup_schedules WHERE guild_id = ?"),
      setSchedule: db.prepare(
        `INSERT INTO auto_backup_schedules (guild_id, every, updated_by, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (guild_id) DO UPDATE SET every = excluded.every, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      ),
      removeSchedule: db.prepare("DELETE FROM auto_backup_schedules WHERE guild_id = ?"),
      schedules: db.prepare("SELECT guild_id, every, last_run_at FROM auto_backup_schedules"),
      ran: db.prepare("UPDATE auto_backup_schedules SET last_run_at = ? WHERE guild_id = ?"),
      insert: db.prepare("INSERT INTO auto_backups (guild_id, created_at, settings, body) VALUES (?, ?, ?, ?) RETURNING id, created_at, settings"),
      list: db.prepare("SELECT id, created_at, settings FROM auto_backups WHERE guild_id = ? ORDER BY id DESC"),
      latest: db.prepare("SELECT body FROM auto_backups WHERE guild_id = ? ORDER BY id DESC LIMIT 1"),
      get: db.prepare("SELECT id, created_at, settings, body FROM auto_backups WHERE guild_id = ? AND id = ?"),
      prune: db.prepare(`
        DELETE FROM auto_backups WHERE guild_id = ? AND id <= (
          SELECT id FROM auto_backups WHERE guild_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?
        )`),
    };
  }

  // { every, lastRunAt } or null when the server has none.
  schedule(guildId) {
    const row = this.#statements.schedule.get(String(guildId));
    return row ? { every: row.every, lastRunAt: row.last_run_at ?? null } : null;
  }

  // `every` is "daily", "weekly", or null to stop.
  setSchedule(guildId, every, { by = null } = {}) {
    if (every === null) {
      this.#statements.removeSchedule.run(String(guildId));
      return null;
    }
    if (!Object.hasOwn(AUTO_BACKUP_EVERY, every)) {
      throw new InvalidAutoBackup("Pick daily or weekly.");
    }
    this.#statements.setSchedule.run(String(guildId), every, by, this.#now());
    return this.schedule(guildId);
  }

  // Newest first: [{ id, createdAt, settings }] (settings = how many).
  list(guildId) {
    return this.#statements.list.all(String(guildId)).map(toBackup);
  }

  // { id, createdAt, settings, backup } (backup = the parsed file) or null.
  get(guildId, id) {
    const row = Number.isSafeInteger(id) ? this.#statements.get.get(String(guildId), id) : undefined;
    if (!row) {
      return null;
    }
    try {
      return { ...toBackup(row), backup: JSON.parse(row.body) };
    } catch {
      return null;
    }
  }

  // Saves a backup file and drops the oldest beyond AUTO_BACKUP_KEEP.
  // Returns the new entry, or null when the settings are the same as in the
  // newest one (nothing to keep twice).
  save(guildId, backup) {
    const id = String(guildId);
    const latest = this.#statements.latest.get(id);
    if (latest) {
      try {
        if (JSON.stringify(JSON.parse(latest.body).settings) === JSON.stringify(backup.settings)) {
          return null;
        }
      } catch {
        // A damaged row is replaced by a fresh backup.
      }
    }
    const row = this.#statements.insert.get(id, this.#now(), Object.keys(backup.settings ?? {}).length, JSON.stringify(backup));
    this.#statements.prune.run(id, id, AUTO_BACKUP_KEEP);
    return toBackup(row);
  }

  markRan(guildId, at = this.#now()) {
    this.#statements.ran.run(at, String(guildId));
  }

  // [{ guildId, every }] whose next backup is due by `now`.
  due(now = this.#now()) {
    return this.#statements.schedules
      .all()
      .filter((row) => Object.hasOwn(AUTO_BACKUP_EVERY, row.every) && (row.last_run_at === null || now - row.last_run_at >= AUTO_BACKUP_EVERY[row.every] - SLACK_MS))
      .map((row) => ({ guildId: row.guild_id, every: row.every }));
  }
}

// Backs up one server now. Returns the new entry or null (unchanged).
export function backUpNow({ store, guildSettings, guildId, guildName, secret, now = Date.now() }) {
  const backup = buildBackup({ guildId, guildName, settings: guildSettings.all(guildId), secret, now });
  const saved = store.save(guildId, backup);
  store.markRan(guildId, now);
  return saved;
}

// Runs every due backup for servers that have Pro. `planOf(guildId)` and
// `guildName(guildId)` (may be async, may return undefined) come from the
// dashboard. Returns how many backups were saved.
export async function runDueBackups({ store, guildSettings, planOf, guildName = async () => undefined, secret, logger, now = Date.now() }) {
  let saved = 0;
  for (const { guildId } of store.due(now)) {
    if (planOf(guildId) !== Plan.PRO) {
      continue;
    }
    try {
      const name = await Promise.resolve(guildName(guildId)).catch(() => undefined);
      if (backUpNow({ store, guildSettings, guildId, guildName: name, secret, now })) {
        saved += 1;
      }
    } catch (error) {
      logger?.warn?.("Automatic backup failed", { guildId, error: error.message });
    }
  }
  return saved;
}

// Starts the hourly check. Returns a function that stops it.
export function startAutoBackups(options) {
  const run = () => runDueBackups({ ...options, now: Date.now() }).catch((error) => options.logger?.warn?.("Automatic backups failed", { error: error.message }));
  const first = setTimeout(run, 60 * 1000);
  const timer = setInterval(run, AUTO_BACKUP_CHECK_MS);
  first.unref?.();
  timer.unref?.();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
