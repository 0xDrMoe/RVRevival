// Each person's own time zone, set with /time set. It's one per person (not
// per server), so /time shows their local time anywhere, /remind set at reads
// "18:30" in it, /timestamp uses it by default and /userinfo shows it.

import { isValidTimeZone } from "../birthdays/birthdays.js";
import { openDatabase } from "../storage/database.js";

export const TIME_ZONES = Object.freeze(["UTC", ...Intl.supportedValuesOf("timeZone").filter((zone) => zone !== "UTC")]);

export class TimeZoneStore {
  #statements;

  constructor(database = ":memory:", { now = Date.now } = {}) {
    const db = typeof database === "string" ? openDatabase(database) : database;
    this.now = now;
    this.#statements = {
      get: db.prepare("SELECT time_zone FROM user_time_zones WHERE user_id = ?"),
      set: db.prepare(`
        INSERT INTO user_time_zones (user_id, time_zone, updated_at) VALUES (?, ?, ?)
        ON CONFLICT (user_id) DO UPDATE SET time_zone = excluded.time_zone, updated_at = excluded.updated_at`),
      clear: db.prepare("DELETE FROM user_time_zones WHERE user_id = ?"),
    };
  }

  // Their time zone, or null when they haven't set one (or it no longer exists).
  get(userId) {
    const zone = this.#statements.get.get(userId)?.time_zone ?? null;
    return zone && isValidTimeZone(zone) ? zone : null;
  }

  set(userId, timeZone) {
    this.#statements.set.run(userId, timeZone, this.now());
  }

  clear(userId) {
    return this.#statements.clear.run(userId).changes > 0;
  }
}

// A store that remembers nothing (tests and commands built without one).
export const noTimeZones = Object.freeze({ get: () => null, set() {}, clear: () => false });

// The zone name as written, matched case-insensitively ("europe/berlin",
// "Europe/Berlin "), or null.
export function findTimeZone(typed) {
  const wanted = String(typed ?? "").trim().replace(/\s+/g, "_").toLowerCase();
  return TIME_ZONES.find((zone) => zone.toLowerCase() === wanted) ?? null;
}

// Up to 25 zones for autocomplete: the start of a zone or city name first, then anywhere.
export function suggestTimeZones(typed, limit = 25) {
  const wanted = String(typed ?? "").trim().replace(/\s+/g, "_").toLowerCase();
  if (!wanted) {
    return TIME_ZONES.slice(0, limit);
  }
  const city = (zone) => zone.split("/").at(-1).toLowerCase();
  const starts = TIME_ZONES.filter((zone) => zone.toLowerCase().startsWith(wanted) || city(zone).startsWith(wanted));
  const rest = TIME_ZONES.filter((zone) => !starts.includes(zone) && zone.toLowerCase().includes(wanted));
  return [...starts, ...rest].slice(0, limit);
}

// "UTC-05:00" for `timeZone` at `ms`.
export function utcOffsetLabel(timeZone, ms = Date.now()) {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(new Date(ms)).find((part) => part.type === "timeZoneName")?.value;
  return name === "GMT" ? "UTC+00:00" : (name ?? "UTC").replace("GMT", "UTC");
}

// "Wed 3:52 PM" in `timeZone`, written the way `language` writes times.
export function localTime(timeZone, ms = Date.now(), language = "en") {
  return new Intl.DateTimeFormat(language, { timeZone, weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(ms));
}
