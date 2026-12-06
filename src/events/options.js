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

// Each theme: whether it's Pro, the picture's background (three colours,
// corner to corner), soft glows of colour on it ([x, y, size, colour,
// strength], x/y/size as shares of the width), the objects behind the days
// (calendarDecor.js) and their colours, a day's box and how see-through it
// is, a day outside the month, text, muted text, the lines, the accent
// (today's ring, the title bar) and the event chip colours.
export const CALENDAR_THEMES = Object.freeze({
  rabble: {
    pro: false,
    bg: ["#3a1470", "#5b1a8a", "#8a1f7a"],
    glows: [[0.12, 0.1, 0.5, "#a855f7", 0.55], [0.92, 0.75, 0.55, "#ff4fa3", 0.45], [0.55, 0.35, 0.4, "#6366f1", 0.3]],
    decor: "butterflies",
    decorColors: ["#f0abfc", "#c4b5fd", "#ff9bd2", "#ffffff"],
    cell: "#241046",
    cellOpacity: 0.8,
    dim: "#1a0b33",
    text: "#ffffff",
    muted: "#e3d0ff",
    line: "#8b5cf6",
    accent: "#c084fc",
    chips: ["#b14dff", "#ff3d9a", "#5b6cff", "#11c5b0"],
  },
  light: {
    pro: false,
    bg: ["#e8f1ff", "#f6ecff", "#ffeef5"],
    glows: [[0.1, 0.12, 0.45, "#7dd3fc", 0.55], [0.9, 0.2, 0.45, "#f9a8d4", 0.5], [0.6, 0.95, 0.5, "#fde68a", 0.5]],
    decor: "confetti",
    decorColors: ["#7c3aed", "#ec4899", "#0ea5e9", "#f59e0b", "#10b981"],
    decorStrength: 0.85,
    cell: "#ffffff",
    cellOpacity: 0.86,
    dim: "#f1edfb",
    text: "#1c1f2b",
    muted: "#5b607a",
    line: "#cdbdf5",
    accent: "#7c3aed",
    chips: ["#7c3aed", "#e11d74", "#2563eb", "#0d9488"],
  },
  midnight: {
    pro: false,
    bg: ["#0a1445", "#101c66", "#1b0f4d"],
    glows: [[0.85, 0.08, 0.5, "#3b82f6", 0.5], [0.1, 0.85, 0.5, "#7c3aed", 0.4], [0.5, 0.5, 0.35, "#06b6d4", 0.2]],
    decor: "night",
    decorColors: ["#fde68a", "#ffffff", "#93c5fd", "#c4b5fd"],
    cell: "#0d1638",
    cellOpacity: 0.8,
    dim: "#090f29",
    text: "#eef2ff",
    muted: "#b3c1f0",
    line: "#3b55b5",
    accent: "#60a5fa",
    chips: ["#2f7dff", "#9b5cff", "#06b6d4", "#f59e0b"],
  },
  aurora: {
    pro: true,
    bg: ["#05304a", "#0a5a5c", "#2b2f8f"],
    glows: [[0.15, 0.15, 0.5, "#2dd4bf", 0.5], [0.85, 0.3, 0.5, "#818cf8", 0.45], [0.5, 0.95, 0.5, "#34d399", 0.4]],
    decor: "aurora",
    decorColors: ["#5eead4", "#a5b4fc", "#86efac", "#ffffff"],
    cell: "#0a2a3a",
    cellOpacity: 0.78,
    dim: "#07202c",
    text: "#effffb",
    muted: "#b6efe4",
    line: "#2f8f8a",
    accent: "#5eead4",
    chips: ["#10c7ae", "#6f73ff", "#22c55e", "#22b8f0"],
  },
  sunset: {
    pro: true,
    bg: ["#5b1a6e", "#c2305a", "#ff8a3d"],
    glows: [[0.9, 0.95, 0.6, "#ffb347", 0.55], [0.1, 0.1, 0.5, "#a21caf", 0.45], [0.5, 0.55, 0.4, "#fb7185", 0.3]],
    decor: "sunset",
    decorColors: ["#ffd166", "#ff9e6d", "#fff1c9", "#ffc2d6"],
    cell: "#3d1233",
    cellOpacity: 0.78,
    dim: "#2c0d26",
    text: "#fff6ec",
    muted: "#ffd3bd",
    line: "#e0567a",
    accent: "#ffb347",
    chips: ["#ff7a1a", "#ff3d6e", "#f2b705", "#b14dff"],
  },
  neon: {
    pro: true,
    bg: ["#12003a", "#2a0066", "#00224d"],
    glows: [[0.1, 0.9, 0.5, "#ff2bd6", 0.45], [0.9, 0.1, 0.5, "#00e5ff", 0.45], [0.5, 0.4, 0.35, "#8b5cf6", 0.35]],
    decor: "neon",
    decorColors: ["#ff2bd6", "#00e5ff", "#b4ff39", "#ffe600"],
    cell: "#12042e",
    cellOpacity: 0.8,
    dim: "#0b021d",
    text: "#ffffff",
    muted: "#d6c6ff",
    line: "#a33dff",
    accent: "#00e5ff",
    chips: ["#ff2bd6", "#00c2e0", "#8b5cf6", "#22c55e"],
  },
  sakura: {
    pro: true,
    bg: ["#ffd9e8", "#ffe9f1", "#e9dcff"],
    glows: [[0.1, 0.1, 0.5, "#ff9ec4", 0.6], [0.9, 0.85, 0.5, "#c4b5fd", 0.55], [0.75, 0.1, 0.35, "#fecdd3", 0.6]],
    decor: "petals",
    decorColors: ["#ff6fa8", "#ff9ec4", "#e879f9", "#fb7185"],
    decorStrength: 1.1,
    cell: "#ffffff",
    cellOpacity: 0.84,
    dim: "#ffeaf3",
    text: "#4a1730",
    muted: "#99476d",
    line: "#f5a8c8",
    accent: "#ec4899",
    chips: ["#ec4899", "#a855f7", "#f97316", "#0ea5e9"],
  },
  forest: {
    pro: true,
    bg: ["#0b4a2a", "#127a45", "#0b5a5a"],
    glows: [[0.15, 0.1, 0.5, "#84cc16", 0.4], [0.9, 0.85, 0.55, "#14b8a6", 0.4], [0.55, 0.4, 0.35, "#facc15", 0.2]],
    decor: "leaves",
    decorColors: ["#86efac", "#bef264", "#5eead4", "#fde047"],
    cell: "#0d3320",
    cellOpacity: 0.8,
    dim: "#092618",
    text: "#f1fff5",
    muted: "#bfe8cb",
    line: "#2f9a5c",
    accent: "#4ade80",
    chips: ["#22c55e", "#84cc16", "#14b8a6", "#f59e0b"],
  },
  monarch: {
    pro: true,
    bg: ["#2a0f4d", "#5a1a6b", "#8a3a12"],
    glows: [[0.9, 0.1, 0.5, "#f5b83d", 0.45], [0.1, 0.9, 0.5, "#a855f7", 0.45], [0.5, 0.5, 0.35, "#fb7185", 0.25]],
    decor: "monarch",
    decorColors: ["#ffd166", "#ff9f1c", "#ffe9a8", "#ffffff"],
    cell: "#241038",
    cellOpacity: 0.8,
    dim: "#190a29",
    text: "#fff7e6",
    muted: "#f0d9a8",
    line: "#c98a2b",
    accent: "#f5b83d",
    chips: ["#f5b83d", "#b14dff", "#fb7185", "#38bdf8"],
  },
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
