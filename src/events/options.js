// Event calendars, saved under Setting.CALENDARS and changed with /calendar
// or on the dashboard's Events page:
//
//   managerRoleIds  roles that may add, edit and delete events (on top of
//                   Manage Server, Manage Events and the staff role)
//   calendars       [{ id, name, channelId, reminderChannelId, timeZone, look }]
//     id                 8 hex characters, made when the calendar is created
//     channelId          where the calendar's picture is kept (one message
//                        the bot edits in place)
//     reminderChannelId  where event reminders go; null = the calendar's channel
//     timeZone           the zone the grid and typed dates use
//     look               { theme, accent, title, weekStart, clock }
//
// Where the message is (and what it shows) is the bot's own state, kept in
// the calendar_posts table (eventStore.js), so the dashboard saving a look
// never overwrites a message ID the bot just stored.
//
// Free and Pro: a server's calendars are counted against the "calendars"
// plan limit. Pro themes and a custom accent colour are Pro extras: a server
// that loses Pro keeps what it picked, drawn in the default theme until it
// has Pro again (lookFor).

import { randomBytes } from "node:crypto";
import { isValidTimeZone } from "../birthdays/birthdays.js";
import { ceilingFor } from "../dashboard/public/planLimits.js";
import { Plan, planOf } from "../plans/plans.js";
import { derivedSetting, Setting } from "../settings/guildSettings.js";

export const MAX_MANAGER_ROLES = 10;
export const MAX_CALENDAR_NAME = 40;
export const MAX_CALENDAR_TITLE = 40;
export const DEFAULT_THEME = "rabble";
export const DEFAULT_TIME_ZONE = "UTC";

export const WeekStart = Object.freeze({ SUNDAY: "sunday", MONDAY: "monday" });
export const Clock = Object.freeze({ H12: "12", H24: "24" });

// Each theme: whether it's Pro, the picture's background (two colours, top
// to bottom), a day's box, a day outside the month, text, muted text, the
// lines, the accent (today's ring, the title bar) and the event chip colours.
export const CALENDAR_THEMES = Object.freeze({
  rabble: { pro: false, bg: ["#1b1230", "#120c22"], cell: "#251a40", dim: "#1a1230", text: "#ffffff", muted: "#b9a8dc", line: "#3a2a5e", accent: "#c084fc", chips: ["#a855f7", "#ec4899", "#6366f1", "#14b8a6"] },
  light: { pro: false, bg: ["#f6f7fb", "#eceef5"], cell: "#ffffff", dim: "#eef0f6", text: "#1c1f2b", muted: "#6b7285", line: "#d9dde8", accent: "#7c3aed", chips: ["#7c3aed", "#db2777", "#2563eb", "#0d9488"] },
  midnight: { pro: false, bg: ["#0b0f1a", "#05070d"], cell: "#131a2b", dim: "#0c111d", text: "#e6ebff", muted: "#8b97b8", line: "#222c45", accent: "#60a5fa", chips: ["#3b82f6", "#8b5cf6", "#06b6d4", "#f59e0b"] },
  aurora: { pro: true, bg: ["#0b1f2a", "#0d1530"], cell: "#12303a", dim: "#0d222c", text: "#effffb", muted: "#9fd3c9", line: "#1f4a54", accent: "#5eead4", chips: ["#14b8a6", "#6366f1", "#22c55e", "#38bdf8"] },
  sunset: { pro: true, bg: ["#3a1420", "#22101c"], cell: "#4a1d28", dim: "#2f1420", text: "#fff3ea", muted: "#f3b9a6", line: "#6b2c38", accent: "#fb923c", chips: ["#f97316", "#f43f5e", "#eab308", "#a855f7"] },
  neon: { pro: true, bg: ["#0a0014", "#12002a"], cell: "#1a0736", dim: "#10031f", text: "#ffffff", muted: "#c9b6ff", line: "#3b1670", accent: "#00e5ff", chips: ["#ff2bd6", "#00c2e0", "#8b5cf6", "#22c55e"] },
  sakura: { pro: true, bg: ["#fff1f6", "#ffe3ee"], cell: "#ffffff", dim: "#ffeaf2", text: "#4a1730", muted: "#a35a7a", line: "#f6c6d9", accent: "#ec4899", chips: ["#ec4899", "#a855f7", "#f97316", "#0ea5e9"] },
  forest: { pro: true, bg: ["#0f2418", "#0a1710"], cell: "#173524", dim: "#102619", text: "#f1fff5", muted: "#9cc7ab", line: "#24513a", accent: "#4ade80", chips: ["#22c55e", "#84cc16", "#14b8a6", "#f59e0b"] },
  monarch: { pro: true, bg: ["#1a0f2e", "#0f0820"], cell: "#27173f", dim: "#1a0f2e", text: "#fff7e6", muted: "#e0c9a0", line: "#4a3466", accent: "#f5b83d", chips: ["#f5b83d", "#a855f7", "#fb7185", "#38bdf8"] },
});
export const THEME_NAMES = Object.freeze(Object.keys(CALENDAR_THEMES));
export const PRO_THEMES = Object.freeze(THEME_NAMES.filter((name) => CALENDAR_THEMES[name].pro));

export const DEFAULT_LOOK = Object.freeze({ theme: DEFAULT_THEME, accent: null, title: null, weekStart: WeekStart.SUNDAY, clock: Clock.H12 });

export class InvalidCalendars extends Error {
  name = "InvalidCalendars";
}

const SNOWFLAKE = /^\d{17,20}$/;
const HEX = /^#[0-9a-f]{6}$/i;
const CALENDAR_ID = /^[0-9a-f]{8}$/;
const isId = (value) => typeof value === "string" && SNOWFLAKE.test(value);
const cleanText = (value, max) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

export const newCalendarId = () => randomBytes(4).toString("hex");

export function normalizeLook(saved) {
  const value = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  return {
    theme: THEME_NAMES.includes(value.theme) ? value.theme : DEFAULT_THEME,
    accent: typeof value.accent === "string" && HEX.test(value.accent) ? value.accent.toLowerCase() : null,
    title: cleanText(value.title, MAX_CALENDAR_TITLE) || null,
    weekStart: value.weekStart === WeekStart.MONDAY ? WeekStart.MONDAY : WeekStart.SUNDAY,
    clock: value.clock === Clock.H24 ? Clock.H24 : Clock.H12,
  };
}

function normalizeCalendar(saved) {
  if (!saved || typeof saved !== "object" || !CALENDAR_ID.test(saved.id ?? "") || !isId(saved.channelId)) {
    return null;
  }
  return {
    id: saved.id,
    name: cleanText(saved.name, MAX_CALENDAR_NAME) || "Events",
    channelId: saved.channelId,
    reminderChannelId: isId(saved.reminderChannelId) ? saved.reminderChannelId : null,
    timeZone: isValidTimeZone(saved.timeZone) ? saved.timeZone : DEFAULT_TIME_ZONE,
    look: normalizeLook(saved.look),
  };
}

// The saved setting with every default filled in. Never throws.
export function normalizeCalendars(saved) {
  const value = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  const seen = new Set();
  const calendars = (Array.isArray(value.calendars) ? value.calendars : [])
    .map(normalizeCalendar)
    .filter((calendar) => calendar && !seen.has(calendar.id) && seen.add(calendar.id))
    .slice(0, ceilingFor("calendars"));
  const managerRoleIds = [...new Set((Array.isArray(value.managerRoleIds) ? value.managerRoleIds : []).filter(isId))].slice(0, MAX_MANAGER_ROLES);
  return { managerRoleIds, calendars };
}

export const calendarsOf = (guildSettings, guildId) => derivedSetting(guildSettings, guildId, Setting.CALENDARS, normalizeCalendars);

export const findCalendar = (options, id) => options.calendars.find((calendar) => calendar.id === id);

// The look a calendar is drawn with: Pro themes and custom accents only
// while the server has Pro.
export function lookFor(calendar, guildId, plan = planOf(guildId)) {
  const look = calendar.look;
  if (plan === Plan.PRO) {
    return look;
  }
  return { ...look, theme: CALENDAR_THEMES[look.theme].pro ? DEFAULT_THEME : look.theme, accent: null };
}

// Checks a look from /calendar look or the dashboard. Pro themes and an
// accent need Pro, unless the calendar already had them saved.
export function checkLook(value, { plan = Plan.FREE, saved = null } = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new InvalidCalendars("A calendar's look is { theme, accent, title, weekStart, clock }.");
  }
  const before = normalizeLook(saved);
  const theme = value.theme ?? DEFAULT_THEME;
  if (!THEME_NAMES.includes(theme)) {
    throw new InvalidCalendars(`"${theme}" isn't a calendar theme.`);
  }
  if (CALENDAR_THEMES[theme].pro && plan !== Plan.PRO && before.theme !== theme) {
    throw new InvalidCalendars(`The ${theme} theme is a Pro extra.`);
  }
  const accent = value.accent ?? null;
  if (accent !== null && !(typeof accent === "string" && HEX.test(accent))) {
    throw new InvalidCalendars("The accent colour is a hex colour like #a855f7, or none.");
  }
  if (accent !== null && plan !== Plan.PRO && before.accent !== accent.toLowerCase()) {
    throw new InvalidCalendars("A custom accent colour is a Pro extra.");
  }
  if (value.title !== undefined && value.title !== null && (typeof value.title !== "string" || value.title.trim().length > MAX_CALENDAR_TITLE)) {
    throw new InvalidCalendars(`The title is up to ${MAX_CALENDAR_TITLE} characters.`);
  }
  if (value.weekStart !== undefined && !Object.values(WeekStart).includes(value.weekStart)) {
    throw new InvalidCalendars("The week starts on sunday or monday.");
  }
  if (value.clock !== undefined && !Object.values(Clock).includes(value.clock)) {
    throw new InvalidCalendars("The clock is 12 or 24.");
  }
  return normalizeLook({ ...value, theme, accent });
}

// Checks the whole setting sent by the dashboard. `isRole(id)` and
// `isChannel(id)` say whether an ID is a role (not @everyone) or a text
// channel of the server; `limit` is the plan's number of calendars. Returns
// what to save, or null when there's nothing to keep.
export function checkCalendars(value, { isRole, isChannel, plan = Plan.FREE, limit, saved = null }) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new InvalidCalendars("Event calendars are { managerRoleIds, calendars }.");
  }
  const before = normalizeCalendars(saved);
  const roles = value.managerRoleIds ?? [];
  if (!Array.isArray(roles) || roles.length > MAX_MANAGER_ROLES || !roles.every((id) => typeof id === "string" && isRole(id))) {
    throw new InvalidCalendars(`Pick up to ${MAX_MANAGER_ROLES} event manager roles from this server (not @everyone).`);
  }
  const list = value.calendars ?? [];
  if (!Array.isArray(list)) {
    throw new InvalidCalendars("calendars is a list.");
  }
  if (list.length > limit && list.length > before.calendars.length) {
    throw new InvalidCalendars(`This server can have up to ${limit} calendar${limit === 1 ? "" : "s"}.`);
  }
  const seen = new Set();
  const calendars = list.map((entry) => {
    if (!entry || typeof entry !== "object" || !CALENDAR_ID.test(entry.id ?? "") || seen.has(entry.id)) {
      throw new InvalidCalendars("Each calendar needs its own id.");
    }
    seen.add(entry.id);
    const old = findCalendar(before, entry.id);
    const name = cleanText(entry.name, MAX_CALENDAR_NAME + 1);
    if (!name || name.length > MAX_CALENDAR_NAME) {
      throw new InvalidCalendars(`A calendar's name is 1 to ${MAX_CALENDAR_NAME} characters.`);
    }
    if (!(typeof entry.channelId === "string" && isChannel(entry.channelId))) {
      throw new InvalidCalendars("Pick a text channel from this server for the calendar.");
    }
    const reminderChannelId = entry.reminderChannelId ?? null;
    if (reminderChannelId !== null && !(typeof reminderChannelId === "string" && isChannel(reminderChannelId))) {
      throw new InvalidCalendars("Pick a text channel from this server for reminders, or none.");
    }
    if (!isValidTimeZone(entry.timeZone ?? DEFAULT_TIME_ZONE)) {
      throw new InvalidCalendars(`"${entry.timeZone}" isn't a time zone. Use one like Europe/Berlin.`);
    }
    return {
      id: entry.id,
      name,
      channelId: entry.channelId,
      reminderChannelId,
      timeZone: entry.timeZone ?? DEFAULT_TIME_ZONE,
      look: checkLook(entry.look ?? {}, { plan, saved: old?.look }),
    };
  });
  const clean = { managerRoleIds: [...new Set(roles)], calendars };
  return clean.managerRoleIds.length === 0 && clean.calendars.length === 0 ? null : clean;
}

// For the logs: "2 calendars (#events, #raids) · managers <@&1>".
export function describeCalendars(value) {
  const options = normalizeCalendars(value);
  const count = options.calendars.length;
  return [
    count === 0 ? "no calendars" : `${count} calendar${count === 1 ? "" : "s"} (${options.calendars.map((calendar) => `${calendar.name} in <#${calendar.channelId}>, ${calendar.look.theme}, ${calendar.timeZone}`).join("; ")})`,
    options.managerRoleIds.length > 0 ? `event managers ${options.managerRoleIds.map((id) => `<@&${id}>`).join(", ")}` : "no event manager roles",
  ].join(" · ");
}
