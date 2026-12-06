// Checks what staff enter for an event, for /event and the dashboard's Events
// page alike. Dates and times are typed as they read on the calendar ("2026-12-24"
// and "18:30" or "6:30pm") and are in the calendar's time zone.

import { zonedToUtc } from "../utils/timestamps.js";
import { partsIn, Repeat, REPEATS } from "./time.js";

export const MAX_TITLE = 100;
export const MAX_DESCRIPTION = 1000;
export const MAX_LOCATION = 100;
export const MIN_DURATION_MS = 5 * 60_000;
export const MAX_DURATION_MS = 7 * 24 * 60 * 60_000;
export const DEFAULT_DURATION_MS = 60 * 60_000;
export const MIN_REMIND_MINUTES = 5;
export const MAX_REMIND_MINUTES = 7 * 24 * 60;
export const MAX_CAPACITY = 10_000;
export const MAX_EVENT_PING_ROLES = 5;
// How far ahead an event can be planned.
export const MAX_AHEAD_MS = 2 * 366 * 24 * 60 * 60_000;

const DATE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
// "18:30", "6:30pm", "6pm", "6 pm".
const TIME = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i;
const SNOWFLAKE = /^\d{17,20}$/;

// What's wrong, as a code: "title", "when", "past", "duration", "reminder",
// "capacity", "text", "repeat" or "roles". The bot's message is
// `eventBad_<code>`, the dashboard's `api_eventBad_<code>`.
export class InvalidEvent extends Error {
  name = "InvalidEvent";
  constructor(code) {
    super(`The event's ${code} isn't valid.`);
    this.code = code;
  }
}

// { year, month, day } from "2026-12-24", or undefined.
export function parseDate(text) {
  const match = DATE.exec(String(text ?? "").trim());
  return match ? { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) } : undefined;
}

// { hour, minute } from "18:30", "6:30pm" or "6pm", or undefined.
export function parseTime(text) {
  const match = TIME.exec(String(text ?? "").trim());
  if (!match || (!match[2] && !match[3])) {
    return undefined;
  }
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  if (match[3]) {
    if (hour < 1 || hour > 12) {
      return undefined;
    }
    hour = (hour % 12) + (match[3].toLowerCase() === "pm" ? 12 : 0);
  }
  return hour <= 23 && minute <= 59 ? { hour, minute } : undefined;
}

const cleanLine = (value, max, code) => {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (text.length > max) {
    throw new InvalidEvent(code);
  }
  return text || null;
};

// Checks `input` and returns the fields to save:
//   { title, description, location, startsAt, durationMs, repeat, repeatDay,
//     capacity, remindMinutes, pingRoleIds, discordSync }
// Anything left out (undefined) keeps `before`'s value (an edit) or the
// default (a new event). Throws InvalidEvent.
//   input   { title, date, time, durationMs, description, location,
//             remindMinutes, pingRoleIds, repeat, capacity, discordSync }
//   isRole  (id) => whether it's a role of the server that may be pinged
export function checkEvent(input, { timeZone = "UTC", now = Date.now(), before = null, isRole = () => true } = {}) {
  const value = input && typeof input === "object" ? input : {};
  const pick = (key, fallback) => (value[key] === undefined ? (before ? before[key] : fallback) : value[key]);

  const title = typeof pick("title", "") === "string" ? pick("title", "").replace(/\s+/g, " ").trim() : "";
  if (!title || title.length > MAX_TITLE) {
    throw new InvalidEvent("title");
  }
  const rawDescription = pick("description", null);
  const description = typeof rawDescription === "string" ? rawDescription.replace(/\r\n?/g, "\n").trim() : "";
  if (description.length > MAX_DESCRIPTION) {
    throw new InvalidEvent("text");
  }
  const location = cleanLine(pick("location", null), MAX_LOCATION, "text");

  let startsAt = before?.startsAt;
  if (value.date !== undefined || value.time !== undefined || !before) {
    const old = before ? partsIn(before.startsAt, timeZone) : null;
    const date = value.date === undefined && old ? old : parseDate(value.date);
    const time = value.time === undefined && old ? old : parseTime(value.time);
    startsAt = date && time ? zonedToUtc({ year: date.year, month: date.month, day: date.day, hour: time.hour, minute: time.minute }, timeZone) : undefined;
    if (startsAt === undefined) {
      throw new InvalidEvent("when");
    }
    if (startsAt !== before?.startsAt && (startsAt <= now || startsAt > now + MAX_AHEAD_MS)) {
      throw new InvalidEvent("past");
    }
  }

  const durationMs = pick("durationMs", DEFAULT_DURATION_MS);
  if (!Number.isSafeInteger(durationMs) || durationMs < MIN_DURATION_MS || durationMs > MAX_DURATION_MS) {
    throw new InvalidEvent("duration");
  }
  const remindMinutes = pick("remindMinutes", null);
  if (remindMinutes !== null && (!Number.isSafeInteger(remindMinutes) || remindMinutes < MIN_REMIND_MINUTES || remindMinutes > MAX_REMIND_MINUTES)) {
    throw new InvalidEvent("reminder");
  }
  const capacity = pick("capacity", null);
  if (capacity !== null && (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > MAX_CAPACITY)) {
    throw new InvalidEvent("capacity");
  }
  const repeat = pick("repeat", Repeat.NONE);
  if (!REPEATS.includes(repeat)) {
    throw new InvalidEvent("repeat");
  }
  const roles = pick("pingRoleIds", []);
  if (!Array.isArray(roles) || roles.length > MAX_EVENT_PING_ROLES || !roles.every((id) => typeof id === "string" && SNOWFLAKE.test(id) && isRole(id))) {
    throw new InvalidEvent("roles");
  }
  return {
    title,
    description: description || null,
    location,
    startsAt,
    durationMs,
    repeat,
    // A monthly event keeps the day it was planned for (the 31st stays the
    // 31st after a short month).
    repeatDay: repeat !== Repeat.MONTHLY ? null : before?.repeat === Repeat.MONTHLY && before.startsAt === startsAt ? before.repeatDay : partsIn(startsAt, timeZone).day,
    capacity,
    remindMinutes,
    pingRoleIds: [...new Set(roles)],
    discordSync: pick("discordSync", false) === true,
  };
}
