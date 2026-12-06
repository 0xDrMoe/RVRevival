// Incidents: every time the bot (or part of the service) is down, what
// happened and where it stands, for the public /status page and the banner
// across the site (data/bot.db, tables incidents and incident_updates).
//
// An incident is a title, the cause (why it happened, in plain words) and a
// timeline of updates. Each update moves the incident to a stage:
//
//   investigating → identified → fixing → monitoring → resolved
//
// Two ways one starts:
//   - by itself: watch() opens one when the bot has missed its heartbeats,
//     moves it to monitoring when the heartbeats come back, and resolves it
//     once the bot has stayed up for STABLE_MS. Those updates carry no words,
//     only `auto` (which automatic step it was); the page writes the sentence
//     in the reader's language.
//   - by hand: a developer reports one on the Developer page, and writes the
//     updates and the cause (dashboard/routes/incidents.js).
//
// Nothing here is about one server or one person.

import { inTransaction } from "../storage/database.js";

export const IncidentStatus = Object.freeze({
  INVESTIGATING: "investigating",
  IDENTIFIED: "identified",
  FIXING: "fixing",
  MONITORING: "monitoring",
  RESOLVED: "resolved",
});
// In the order an incident moves through them.
export const INCIDENT_STATUSES = Object.freeze(Object.values(IncidentStatus));

// What an automatic update says (the page has a sentence for each).
export const AutoUpdate = Object.freeze({
  // The bot stopped answering.
  DETECTED: "detected",
  // It stopped again before the incident was over.
  DOWN_AGAIN: "down-again",
  // It is answering again.
  BACK: "back",
  // It has stayed up since.
  STABLE: "stable",
});
export const AUTO_UPDATES = Object.freeze(Object.values(AutoUpdate));

// How long the bot must stay up after an outage before the incident resolves by itself.
export const STABLE_MS = 30 * 60 * 1000;
// The public page shows resolved incidents this far back.
export const INCIDENT_HISTORY_DAYS = 90;
export const MAX_INCIDENT_TITLE = 120;
export const MAX_INCIDENT_TEXT = 1000;
export const MAX_INCIDENT_UPDATES = 50;

const DAY_MS = 24 * 60 * 60 * 1000;
const stage = (status) => INCIDENT_STATUSES.indexOf(status);

export class IncidentStore {
  #db;
  #statements;

  constructor(db) {
    this.#db = db;
    this.#statements = {
      insert: db.prepare(
        "INSERT INTO incidents (title, cause, status, auto, started_at, back_at, resolved_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)",
      ),
      get: db.prepare("SELECT * FROM incidents WHERE id = ?"),
      open: db.prepare("SELECT * FROM incidents WHERE resolved_at IS NULL ORDER BY started_at DESC, id DESC"),
      past: db.prepare("SELECT * FROM incidents WHERE resolved_at IS NOT NULL AND resolved_at >= ? ORDER BY started_at DESC, id DESC LIMIT ?"),
      all: db.prepare("SELECT * FROM incidents ORDER BY (resolved_at IS NULL) DESC, started_at DESC, id DESC LIMIT ?"),
      coveredSince: db.prepare("SELECT 1 FROM incidents WHERE auto = 1 AND started_at >= ? LIMIT 1"),
      edit: db.prepare("UPDATE incidents SET title = ?, cause = ?, started_at = ?, updated_at = ? WHERE id = ?"),
      setState: db.prepare("UPDATE incidents SET status = ?, resolved_at = ?, updated_at = ? WHERE id = ?"),
      setBack: db.prepare("UPDATE incidents SET back_at = ? WHERE id = ?"),
      remove: db.prepare("DELETE FROM incidents WHERE id = ?"),
      removeUpdates: db.prepare("DELETE FROM incident_updates WHERE incident_id = ?"),
      addUpdate: db.prepare("INSERT INTO incident_updates (incident_id, status, note, auto, at) VALUES (?, ?, ?, ?, ?)"),
      updates: db.prepare("SELECT * FROM incident_updates WHERE incident_id = ? ORDER BY at, id"),
      getUpdate: db.prepare("SELECT * FROM incident_updates WHERE id = ? AND incident_id = ?"),
      editUpdate: db.prepare("UPDATE incident_updates SET note = ?, auto = ?, at = ? WHERE id = ?"),
      removeUpdate: db.prepare("DELETE FROM incident_updates WHERE id = ?"),
    };
  }

  #incident(row) {
    return {
      id: row.id,
      title: row.title,
      cause: row.cause,
      status: row.status,
      auto: row.auto === 1,
      startedAt: row.started_at,
      backAt: row.back_at,
      resolvedAt: row.resolved_at,
      updatedAt: row.updated_at,
      // Oldest first.
      updates: this.#statements.updates.all(row.id).map((update) => ({
        id: update.id,
        status: update.status,
        note: update.note,
        auto: update.auto,
        at: update.at,
      })),
    };
  }

  // The incident's stage is its latest update's; it is over from the moment
  // of an update that resolved it.
  #refresh(id, now) {
    const latest = this.#statements.updates.all(id).at(-1);
    if (!latest) {
      return;
    }
    this.#statements.setState.run(latest.status, latest.status === IncidentStatus.RESOLVED ? latest.at : null, now, id);
  }

  get(id) {
    const row = this.#statements.get.get(id);
    return row ? this.#incident(row) : null;
  }

  // Not resolved yet, newest first.
  active() {
    return this.#statements.open.all().map((row) => this.#incident(row));
  }

  // Resolved in the last INCIDENT_HISTORY_DAYS days, newest first.
  past({ now = Date.now(), limit = 30 } = {}) {
    return this.#statements.past.all(now - INCIDENT_HISTORY_DAYS * DAY_MS, limit).map((row) => this.#incident(row));
  }

  // For the Developer page: open ones first, then newest first.
  list({ limit = 100 } = {}) {
    return this.#statements.all.all(limit).map((row) => this.#incident(row));
  }

  // A developer reports an incident, with its first update.
  create({ title, cause = null, status = IncidentStatus.INVESTIGATING, note, startedAt, now = Date.now() }) {
    return inTransaction(this.#db, () => {
      const started = startedAt ?? now;
      const { lastInsertRowid } = this.#statements.insert.run(title, cause, status, 0, started, null, now, now);
      const id = Number(lastInsertRowid);
      this.#statements.addUpdate.run(id, status, note, null, now);
      this.#refresh(id, now);
      return this.get(id);
    });
  }

  // Changes the title, the cause or when it began (only what is given).
  edit(id, { title, cause, startedAt }, now = Date.now()) {
    const row = this.#statements.get.get(id);
    if (!row) {
      return null;
    }
    this.#statements.edit.run(
      title === undefined ? row.title : title,
      cause === undefined ? row.cause : cause,
      startedAt === undefined ? row.started_at : startedAt,
      now,
      id,
    );
    return this.get(id);
  }

  // A developer's update: the stage the incident is at now, and what's happening.
  addUpdate(id, { status, note, at, now = Date.now() }) {
    return inTransaction(this.#db, () => {
      if (!this.#statements.get.get(id)) {
        return null;
      }
      this.#statements.addUpdate.run(id, status, note, null, at ?? now);
      this.#refresh(id, now);
      return this.get(id);
    });
  }

  // Rewords an update or moves its time. Words given to an automatic update
  // make it a written one.
  editUpdate(id, updateId, { note, at }, now = Date.now()) {
    return inTransaction(this.#db, () => {
      const update = this.#statements.getUpdate.get(updateId, id);
      if (!update) {
        return null;
      }
      const words = note === undefined ? update.note : note;
      this.#statements.editUpdate.run(words, words ? null : update.auto, at === undefined ? update.at : at, updateId);
      this.#refresh(id, now);
      return this.get(id);
    });
  }

  // Takes an update away; the first one left can't be (false when refused or unknown).
  removeUpdate(id, updateId, now = Date.now()) {
    return inTransaction(this.#db, () => {
      if (!this.#statements.getUpdate.get(updateId, id) || this.#statements.updates.all(id).length < 2) {
        return false;
      }
      this.#statements.removeUpdate.run(updateId);
      this.#refresh(id, now);
      return true;
    });
  }

  remove(id) {
    return inTransaction(this.#db, () => {
      this.#statements.removeUpdates.run(id);
      return this.#statements.remove.run(id).changes > 0;
    });
  }

  // The automatic part. `online` is whether the bot's heartbeats are arriving
  // and `lastHeartbeat` when the last one did (undefined if it never ran).
  // Called by the bot with each heartbeat and by the dashboard every minute;
  // calling it twice changes nothing the second time. Returns what it did:
  // "opened", "down-again", "back", "resolved", or null.
  watch({ online, lastHeartbeat, now = Date.now() }) {
    return inTransaction(this.#db, () => {
      const open = this.#statements.open.all();
      const outages = open.filter((row) => row.auto === 1);
      if (!online) {
        if (lastHeartbeat === undefined || lastHeartbeat === null) {
          return null;
        }
        const returned = outages.find((row) => row.back_at !== null);
        if (returned) {
          // It came back and stopped again: the same incident goes on. A
          // stage a developer set (the cause is known, a fix is on the way) is kept.
          const kept = [IncidentStatus.IDENTIFIED, IncidentStatus.FIXING].includes(returned.status) ? returned.status : IncidentStatus.INVESTIGATING;
          this.#statements.setBack.run(null, returned.id);
          this.#statements.addUpdate.run(returned.id, kept, "", AutoUpdate.DOWN_AGAIN, now);
          this.#refresh(returned.id, now);
          return "down-again";
        }
        // One incident per outage: not while any is open (a developer may have
        // reported it first), and not again for an outage that already has one.
        if (open.length > 0 || this.#statements.coveredSince.get(lastHeartbeat)) {
          return null;
        }
        const { lastInsertRowid } = this.#statements.insert.run(null, null, IncidentStatus.INVESTIGATING, 1, lastHeartbeat, null, now, now);
        this.#statements.addUpdate.run(Number(lastInsertRowid), IncidentStatus.INVESTIGATING, "", AutoUpdate.DETECTED, now);
        return "opened";
      }

      let did = null;
      for (const row of outages) {
        if (row.back_at === null) {
          this.#statements.setBack.run(now, row.id);
          this.#statements.addUpdate.run(row.id, IncidentStatus.MONITORING, "", AutoUpdate.BACK, now);
          this.#refresh(row.id, now);
          did = "back";
        } else if (row.status === IncidentStatus.MONITORING) {
          const latest = this.#statements.updates.all(row.id).at(-1);
          if (now - Math.max(row.back_at, latest?.at ?? 0) >= STABLE_MS) {
            this.#statements.addUpdate.run(row.id, IncidentStatus.RESOLVED, "", AutoUpdate.STABLE, now);
            this.#refresh(row.id, now);
            did ??= "resolved";
          }
        }
      }
      return did;
    });
  }
}

// What the public page gets: no `backAt` or `updatedAt` bookkeeping, and how
// far each incident got through the stages.
export function publicIncident(incident) {
  return {
    id: incident.id,
    title: incident.title,
    cause: incident.cause,
    status: incident.status,
    auto: incident.auto,
    startedAt: incident.startedAt,
    resolvedAt: incident.resolvedAt,
    updates: incident.updates,
  };
}

// Resolved without anyone having said why: the Developer page asks for it.
export const needsCause = (incident) => incident.status === IncidentStatus.RESOLVED && !incident.cause;

export const isLaterStage = (from, to) => stage(to) > stage(from);
