// Error tracking without an outside service: every error the bot or the
// dashboard logs is counted under its message, so the Developer page can show
// which errors happen, how often, and since when, across restarts (the
// in-memory counter in stats/botHealth.js starts again each time).
//
// Only the message is kept, never the details: those can hold names and
// message text. IDs and numbers in a message are blanked, so "Couldn't post
// in 8001…" and "Couldn't post in 8002…" are one group.
//
// ERROR_WEBHOOK_URL (a Discord webhook in a private channel) also gets a
// short note the first time a new error appears and when a process crashes.

export const KEEP_DAYS = 30;
export const MAX_GROUPS = 500;
// Counts are gathered in memory and written this often.
export const FLUSH_MS = 30 * 1000;
// At most this many alerts per ALERT_WINDOW_MS; the rest are on the Developer page.
export const MAX_ALERTS = 5;
export const ALERT_WINDOW_MS = 10 * 60 * 1000;
export const SOURCES = ["bot", "dashboard", "custom"];

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_MESSAGE = 200;
const WEBHOOK = /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/webhooks\/\d{17,20}\/[\w-]{40,100}$/;

// The message as its group's name: numbers and IDs blanked, tidied, cut short.
export function groupKey(message) {
  return String(message ?? "")
    .replace(/\b(?:E-)?[0-9A-F]{6,}\b/g, "#")
    .replace(/\d+/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_MESSAGE);
}

// ERROR_WEBHOOK_URL from .env, or null. Throws when it isn't a Discord webhook.
export function errorWebhookUrl(env = process.env) {
  const url = env.ERROR_WEBHOOK_URL?.trim();
  if (!url) {
    return null;
  }
  if (!WEBHOOK.test(url)) {
    throw new Error("ERROR_WEBHOOK_URL should be a Discord webhook address (https://discord.com/api/webhooks/…), or empty.");
  }
  return url;
}

export class ErrorGroupStore {
  #statements;

  constructor(db) {
    this.#statements = {
      add: db.prepare(`
        INSERT INTO error_groups (source, message, count, first_at, last_at) VALUES (:source, :message, :count, :firstAt, :lastAt)
        ON CONFLICT (source, message) DO UPDATE SET count = count + excluded.count, last_at = MAX(last_at, excluded.last_at)
        RETURNING count`),
      list: db.prepare("SELECT source, message, count, first_at, last_at FROM error_groups ORDER BY last_at DESC, message LIMIT ?"),
      prune: db.prepare("DELETE FROM error_groups WHERE last_at < ?"),
      trim: db.prepare("DELETE FROM error_groups WHERE rowid IN (SELECT rowid FROM error_groups ORDER BY last_at DESC LIMIT -1 OFFSET ?)"),
      clear: db.prepare("DELETE FROM error_groups"),
    };
  }

  // Adds `count` sightings of a group. Returns whether the group is new.
  add({ source, message, count = 1, firstAt, lastAt }) {
    const row = this.#statements.add.get({ source, message, count, firstAt, lastAt });
    return Number(row.count) === count;
  }

  // The groups seen most recently first: [{ source, message, count, firstAt, lastAt }].
  list(limit = 50) {
    return this.#statements.list.all(limit).map((row) => ({ source: row.source, message: row.message, count: Number(row.count), firstAt: Number(row.first_at), lastAt: Number(row.last_at) }));
  }

  // Forgets groups not seen for KEEP_DAYS and keeps the table small.
  prune(now = Date.now()) {
    return Number(this.#statements.prune.run(now - KEEP_DAYS * DAY_MS).changes) + Number(this.#statements.trim.run(MAX_GROUPS).changes);
  }

  clear() {
    return Number(this.#statements.clear.run().changes);
  }
}

// Gathers one process's errors and writes them to the store every FLUSH_MS.
//   store: an ErrorGroupStore; source: one of SOURCES
//   alert(text): sends a note to the developers (createErrorAlerts), optional
export function createErrorTracker({ store, source, alert = null, now = Date.now, flushMs = FLUSH_MS }) {
  const waiting = new Map();
  let timer;

  const flush = () => {
    const batch = [...waiting.entries()];
    waiting.clear();
    for (const [message, seen] of batch) {
      try {
        if (store.add({ source, message, ...seen })) {
          alert?.(`New error in the ${source}: ${message}`);
        }
      } catch {
        // The database is busy or closed: tracking errors must never cause one.
      }
    }
  };

  return {
    // For utils/logger.js onProblem: counts errors, ignores warnings.
    record(level, message) {
      if (level !== "error") {
        return;
      }
      const key = groupKey(message);
      if (!key) {
        return;
      }
      const at = now();
      const seen = waiting.get(key);
      if (seen) {
        seen.count += 1;
        seen.lastAt = at;
      } else if (waiting.size < MAX_GROUPS) {
        waiting.set(key, { count: 1, firstAt: at, lastAt: at });
      }
    },
    flush,
    start() {
      clearInterval(timer);
      timer = setInterval(flush, flushMs);
      timer.unref?.();
    },
    stop() {
      clearInterval(timer);
      flush();
    },
  };
}

// Posts short notes to a Discord webhook, at most MAX_ALERTS per
// ALERT_WINDOW_MS. send(text) never throws and never logs an error (that
// would count as one); it resolves to whether the note went out.
export function createErrorAlerts({ url, fetch: fetchImpl = fetch, now = Date.now, timeoutMs = 3000 }) {
  let sent = [];
  return {
    async send(text) {
      const at = now();
      sent = sent.filter((time) => at - time < ALERT_WINDOW_MS);
      if (!url || sent.length >= MAX_ALERTS) {
        return false;
      }
      sent.push(at);
      try {
        const response = await fetchImpl(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ content: String(text).slice(0, 1800), allowed_mentions: { parse: [] } }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        return response.ok;
      } catch {
        return false;
      }
    },
  };
}
