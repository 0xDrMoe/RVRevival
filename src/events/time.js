// Dates for event calendars: wall-clock time in a calendar's time zone, the
// month grid, and when a repeating event happens next.

import { zonedToUtc } from "../utils/timestamps.js";

export const Repeat = Object.freeze({ NONE: "none", DAILY: "daily", WEEKLY: "weekly", BIWEEKLY: "biweekly", MONTHLY: "monthly" });
export const REPEATS = Object.freeze(Object.values(Repeat));

const DAY_MS = 24 * 60 * 60 * 1000;
// How many dates of one repeating event are worked out at most (a daily
// event, a year ahead).
const MAX_STEPS = 400;

const formatters = new Map();
function formatterFor(timeZone) {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

// The wall-clock time in `timeZone` at `ms`: { year, month, day, hour, minute }.
export function partsIn(ms, timeZone = "UTC") {
  const parts = Object.fromEntries(formatterFor(timeZone).formatToParts(new Date(ms)).map((part) => [part.type, Number(part.value)]));
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour % 24, minute: parts.minute };
}

const pad = (value, length = 2) => String(value).padStart(length, "0");
export const monthKey = ({ year, month }) => `${pad(year, 4)}-${pad(month)}`;
export const dayKey = ({ year, month, day }) => `${monthKey({ year, month })}-${pad(day)}`;
export const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

// "2026-12" → { year, month }, or undefined.
export function parseMonthKey(text) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(text ?? ""));
  if (!match) {
    return undefined;
  }
  const month = Number(match[2]);
  return month >= 1 && month <= 12 ? { year: Number(match[1]), month } : undefined;
}

// The month `delta` months from { year, month }.
export function addMonths({ year, month }, delta) {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12 + 12) % 12 + 1 };
}

export const monthsBetween = (from, to) => to.year * 12 + to.month - (from.year * 12 + from.month);

// The month's first moment and the next month's, in `timeZone`.
export function monthRange({ year, month }, timeZone) {
  const next = addMonths({ year, month }, 1);
  return { start: zonedToUtc({ year, month, day: 1 }, timeZone), end: zonedToUtc({ year: next.year, month: next.month, day: 1 }, timeZone) };
}

// The weeks of a month for the grid: rows of 7 { year, month, day, inMonth },
// starting on Sunday or Monday, with the days of the months around it.
export function monthGrid({ year, month }, weekStartsMonday = false) {
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const lead = (firstWeekday - (weekStartsMonday ? 1 : 0) + 7) % 7;
  const total = Math.ceil((lead + daysInMonth(year, month)) / 7) * 7;
  const weeks = [];
  for (let index = 0; index < total; index += 1) {
    const date = new Date(Date.UTC(year, month - 1, 1 - lead + index));
    const cell = { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
    if (index % 7 === 0) {
      weeks.push([]);
    }
    weeks.at(-1).push({ ...cell, inMonth: cell.month === month && cell.year === year });
  }
  return weeks;
}

// When a repeating event happens after `startsAt`, at the same wall-clock
// time in `timeZone` (so 18:00 stays 18:00 across daylight saving). Monthly
// events keep their day of the month (`repeatDay`), moved to the month's last
// day when it's shorter. Undefined for an event that doesn't repeat.
export function nextOccurrence(startsAt, repeat, timeZone = "UTC", repeatDay = null) {
  if (!REPEATS.includes(repeat) || repeat === Repeat.NONE) {
    return undefined;
  }
  const parts = partsIn(startsAt, timeZone);
  if (repeat === Repeat.MONTHLY) {
    const next = addMonths(parts, 1);
    const day = Math.min(repeatDay ?? parts.day, daysInMonth(next.year, next.month));
    return zonedToUtc({ ...next, day, hour: parts.hour, minute: parts.minute }, timeZone);
  }
  const days = repeat === Repeat.DAILY ? 1 : repeat === Repeat.WEEKLY ? 7 : 14;
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return zonedToUtc({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), hour: parts.hour, minute: parts.minute }, timeZone);
}

// Every start of `event` ({ startsAt, repeat, repeatDay }) from `from` up to
// (not including) `to`, oldest first. A repeating event's earlier dates are
// gone (its row moved on), so nothing before its startsAt is listed.
export function occurrencesBetween(event, from, to, timeZone = "UTC") {
  const starts = [];
  let at = event.startsAt;
  for (let step = 0; step < MAX_STEPS && at !== undefined && at < to; step += 1) {
    if (at >= from) {
      starts.push(at);
    }
    at = nextOccurrence(at, event.repeat, timeZone, event.repeatDay);
  }
  return starts;
}

// The first start of a repeating event that ends after `now`, or undefined
// when it doesn't repeat (or is too far behind to catch up).
export function catchUp(event, now, timeZone = "UTC") {
  let at = event.startsAt;
  for (let step = 0; step < MAX_STEPS && at !== undefined; step += 1) {
    if (at + event.durationMs > now) {
      return at;
    }
    at = nextOccurrence(at, event.repeat, timeZone, event.repeatDay);
  }
  // A daily event left alone for more than a year: jump to today's.
  if (at !== undefined && event.repeat === Repeat.DAILY) {
    const today = partsIn(now, timeZone);
    const time = partsIn(event.startsAt, timeZone);
    const todays = zonedToUtc({ ...today, hour: time.hour, minute: time.minute }, timeZone);
    return todays + event.durationMs > now ? todays : todays + DAY_MS;
  }
  return at;
}

// "18:30" or "6:30 PM" for the picture, in the calendar's zone.
export function clockText(ms, timeZone, hour12) {
  const { hour, minute } = partsIn(ms, timeZone);
  if (!hour12) {
    return `${pad(hour)}:${pad(minute)}`;
  }
  const shown = hour % 12 === 0 ? 12 : hour % 12;
  return `${shown}${minute === 0 ? "" : `:${pad(minute)}`}${hour < 12 ? "am" : "pm"}`;
}
