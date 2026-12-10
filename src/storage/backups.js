// Nightly copies of data/bot.db, kept for BACKUP_KEEP_DAYS days in
// data/backups/ (or BACKUP_DIR). Each copy is made with SQLite's online
// backup while the bot keeps running, written under a temporary name, checked
// (PRAGMA quick_check) and only then renamed to bot-YYYY-MM-DD.db, so a
// half-written or broken copy never looks like a good one.
//
// These copies sit on the same disk as the database: they undo a bad
// migration or a mistaken delete, not a lost server. With the BACKUP_S3_*
// keys set, each one is also uploaded to storage elsewhere (storage/offsite.js).

import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { backup as sqliteBackup, DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { BACKUP_REPORT } from "../stats/botHealth.js";

export const DEFAULT_BACKUP_DIR = fileURLToPath(new URL("../../data/backups", import.meta.url));
export const DEFAULT_KEEP_DAYS = 14;
// How often the scheduler looks for a missing backup. One is made per UTC day.
export const BACKUP_CHECK_MS = 60 * 60 * 1000;
// How long after a failed off-site upload the next try waits.
export const OFFSITE_RETRY_MS = 3 * 60 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;
const FILE = /^bot-(\d{4}-\d{2}-\d{2})\.db$/;

const dayOf = (time) => new Date(time).toISOString().slice(0, 10);

// BACKUP_DIR and BACKUP_KEEP_DAYS from .env; BACKUP_KEEP_DAYS=0 turns
// backups off.
export function backupSettings(env = process.env) {
  const keepText = env.BACKUP_KEEP_DAYS?.trim();
  const keepDays = keepText ? Number(keepText) : DEFAULT_KEEP_DAYS;
  if (!Number.isInteger(keepDays) || keepDays < 0 || keepDays > 365) {
    throw new Error("BACKUP_KEEP_DAYS should be a whole number of days from 0 (off) to 365.");
  }
  return { dir: env.BACKUP_DIR?.trim() || DEFAULT_BACKUP_DIR, keepDays };
}

// The backups in `dir`, newest first: [{ file, day, bytes }].
export async function listBackups(dir) {
  const names = await readdir(dir).catch((error) => {
    if (error.code === "ENOENT") {
      return [];
    }
    throw error;
  });
  const found = [];
  for (const name of names) {
    const day = name.match(FILE)?.[1];
    if (day) {
      const { size } = await stat(join(dir, name));
      found.push({ file: join(dir, name), day, bytes: size });
    }
  }
  return found.sort((a, b) => b.day.localeCompare(a.day));
}

// Turns the copy into one self-contained file (the original uses WAL, which
// keeps extra -wal and -shm files next to it) and checks it.
function finishCopy(file) {
  const copy = new DatabaseSync(file);
  try {
    copy.exec("PRAGMA journal_mode = DELETE");
    // Recent messages (logs/messageStore.js) are only for the server log and
    // kept 7 days at most: backups never hold them. secure_delete overwrites
    // the deleted rows instead of leaving them in free pages.
    if (copy.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'recent_messages'").get()) {
      copy.exec("PRAGMA secure_delete = ON; DELETE FROM recent_messages;");
    }
    const rows = copy.prepare("PRAGMA quick_check").all();
    const result = rows.map((row) => Object.values(row)[0]).join("; ");
    if (result !== "ok") {
      throw new Error(`The backup failed its check: ${result.slice(0, 200)}`);
    }
  } finally {
    copy.close();
  }
}

// Copies `db` to `dir`/bot-<day>.db and deletes backups older than
// `keepDays`. Returns { file, day, bytes, removed }.
export async function backupDatabase(db, { dir = DEFAULT_BACKUP_DIR, keepDays = DEFAULT_KEEP_DAYS, now = Date.now(), backupImpl = sqliteBackup } = {}) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const day = dayOf(now);
  const file = join(dir, `bot-${day}.db`);
  const temporary = join(dir, `.bot-${day}-${process.pid}.tmp`);
  await rm(temporary, { force: true });
  try {
    await backupImpl(db, temporary);
    finishCopy(temporary);
    await rename(temporary, file);
  } catch (error) {
    await Promise.all([temporary, `${temporary}-wal`, `${temporary}-shm`].map((path) => rm(path, { force: true })));
    throw error;
  }
  const { size } = await stat(file);
  const oldest = dayOf(now - (keepDays - 1) * DAY_MS);
  const removed = [];
  for (const old of await listBackups(dir)) {
    if (old.day < oldest) {
      await rm(old.file, { force: true });
      removed.push(old.day);
    }
  }
  return { file, day, bytes: size, removed };
}

// Makes today's backup if there isn't one yet: once at start, then every
// BACKUP_CHECK_MS. Each result (or failure) is saved as a health report for
// the Developer page. `health` is a BotHealthStore. `offsite` (an uploader
// from storage/offsite.js, or null) also sends each day's backup off this
// server; a failed upload is tried again OFFSITE_RETRY_MS later.
export function createBackupScheduler({ db, health, logger, dir = DEFAULT_BACKUP_DIR, keepDays = DEFAULT_KEEP_DAYS, now = Date.now, backupImpl, offsite = null } = {}) {
  let timer;
  let running = false;
  let lastError = null;
  // The last upload: { day, bytes, at } when it worked, { error, at } when not.
  let sent = health?.readHealth(BACKUP_REPORT)?.report?.offsite ?? null;
  let triedAt = 0;

  const sendOffsite = async (backup) => {
    if (!offsite || sent?.day === backup.day || now() - triedAt < OFFSITE_RETRY_MS) {
      return false;
    }
    triedAt = now();
    try {
      const { bytes } = await offsite.upload(backup.file, backup.day);
      sent = { day: backup.day, bytes, at: now() };
      logger.info("Database backup copied off-site", { day: backup.day, bytes });
    } catch (error) {
      sent = { ...(sent?.day ? { day: sent.day, bytes: sent.bytes } : {}), at: now(), error: String(error?.message ?? error).slice(0, 200) };
      logger.error("Couldn't copy the database backup off-site", { error });
    }
    return true;
  };

  const report = async (extra = {}) => {
    try {
      const backups = await listBackups(dir);
      health?.writeHealth(
        {
          keepDays,
          count: backups.length,
          latest: backups[0] ? { day: backups[0].day, bytes: backups[0].bytes } : null,
          totalBytes: backups.reduce((sum, entry) => sum + entry.bytes, 0),
          lastError,
          // null = off-site copies aren't set up.
          offsite: offsite ? (sent ?? {}) : null,
          ...extra,
        },
        now(),
        BACKUP_REPORT,
      );
    } catch (error) {
      logger.warn("Couldn't record the backup status", { error });
    }
  };

  const check = async () => {
    if (running || keepDays === 0) {
      return undefined;
    }
    running = true;
    try {
      const today = dayOf(now());
      const existing = await listBackups(dir);
      const made = existing.find((entry) => entry.day === today);
      if (made) {
        // Today's is made; its off-site copy may still be owed (a failed
        // upload, or storage set up since).
        if (await sendOffsite(made)) {
          await report();
        }
        return undefined;
      }
      const result = await backupDatabase(db, { dir, keepDays, now: now(), backupImpl });
      lastError = null;
      logger.info("Database backed up", { file: result.file, bytes: result.bytes, removed: result.removed.length });
      await sendOffsite(result);
      await report({ lastRunAt: now() });
      return result;
    } catch (error) {
      lastError = { at: now(), message: String(error?.message ?? error).slice(0, 200) };
      logger.error("Couldn't back up the database", { error });
      await report({ lastRunAt: now() });
      return undefined;
    } finally {
      running = false;
    }
  };

  return {
    check,
    start() {
      if (keepDays === 0) {
        logger.warn("Database backups are off (BACKUP_KEEP_DAYS=0)");
        health?.writeHealth({ keepDays: 0, count: 0, latest: null, totalBytes: 0, lastError: null, offsite: null }, now(), BACKUP_REPORT);
        return;
      }
      clearInterval(timer);
      check();
      timer = setInterval(check, BACKUP_CHECK_MS);
      timer.unref?.();
    },
    stop() {
      clearInterval(timer);
    },
  };
}
