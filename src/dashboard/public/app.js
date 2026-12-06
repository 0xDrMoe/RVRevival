// The dashboard page. Plain JavaScript, no build step. Pages are picked by the
// part of the address after "#":
//
//   /                     your servers
//   /g/<id>/overview      a server's numbers at a glance, and which features are on
//   /g/<id>/guide         how to use the bot and every feature (?part=, or ?topic=)
//   /guide                the same guide for everyone, no login (also /guide)
//   /g/<id>/activity      every change made on the dashboard (?before=)
//   /g/<id>/cases         moderation cases (?q=&action=&user=&moderator=&from=&to=)
//   /g/<id>/members       find a member (?q=), or one member's history (?user=)
//   /g/<id>/tickets       support tickets (?status=&user=), or one ticket's history and transcript (?ticket=)
//   /g/<id>/automod       automod rules, punishments and exemptions
//   /g/<id>/antinuke      anti-nuke limits, punishment and trusted people (owner only)
//   /g/<id>/raid          the new-account gate, join alerts and a running lockdown
//   /g/<id>/welcome       welcome and leave messages
//   /g/<id>/roles         autoroles, roles on rejoin, role panels (made and edited here)
//   /g/<id>/starboard     the starboard
//   /g/<id>/birthdays     birthday greetings and role
//   /g/<id>/levels        leveling: XP, level-up messages, reward roles, the leaderboard (?page=)
//   /g/<id>/country       the /country channel
//   /g/<id>/tags          custom commands (saved answers for /tag)
//   /g/<id>/responders    auto-responders
//   /g/<id>/scheduled     scheduled messages
//   /g/<id>/moderation    staff and mod roles, the mod log
//   /g/<id>/logging       log channels, events and ignored channels
//   /g/<id>/access        permissions: premade setups (Simple), or roles, command
//                          rules and log channels per kind (?tab=advanced)
//
// Everything shown comes from the JSON API in ../app.js. Text from Discord
// (names, reasons) is always set as text, never as HTML.

import {
  applyPreset as applyAutomodPreset,
  AUTOMOD_PRESETS,
  CUSTOM_PRESET as CUSTOM_AUTOMOD,
  matchingPreset as matchingAutomodPreset,
  RECOMMENDED_PRESET as RECOMMENDED_AUTOMOD,
} from "./automodPresets.js";
import { butterfly, foundSecrets, initFun, loader, markLogos, notePage, reducedMotion, SECRET_STYLES, SECRETS, setFunText } from "./fun.js";
import { PAGE_ALIASES, pageMeta, usePageContent } from "./pageMeta.js";
import { barDays, barForKey, incidentsOnDay } from "./uptimeDays.js";
import { PARTNERS } from "./partners.js";
import { limitFor, Plan, PLAN_LIMITS, PRO_PRICES, proRaises } from "./planLimits.js";
import { RESPONDER_TEMPLATES, TAG_TEMPLATES, responderFromTemplate, tagFromTemplate } from "./customCommandTemplates.js";
import { buildCurve, CURVE_PRESETS, MAX_FORMULA_LENGTH, STANDARD_FORMULA, standardCurve as standardLevelCurve, tryBuildCurve } from "./levelCurve.js";
import { contextsUsing, exampleValues, fillVariables, findVariableProblems, variablesFor } from "./variables.js";
import { h, icon, iconChip, ICONS, svg } from "./ui.js";

const LANGUAGES = { en: "English", es: "Español", de: "Deutsch", fr: "Français", pt: "Português", it: "Italiano", ar: "العربية" };
// What the server log records, by group (logs/logEvents.js).
const LOG_EVENT_GROUPS = [
  { id: "serverMessages", events: ["messageEdit", "messageDelete", "bulkDelete", "messagePin"] },
  { id: "serverMembers", events: ["memberJoin", "memberLeave", "memberUpdate", "memberProfile", "memberBoost"] },
  { id: "serverVoice", events: ["voiceJoin", "voiceLeave", "voiceMove", "voiceModeration"] },
  {
    id: "serverChanges",
    events: [
      "channelCreate",
      "channelUpdate",
      "channelDelete",
      "roleCreate",
      "roleUpdate",
      "roleDelete",
      "serverUpdate",
      "emojiUpdate",
      "inviteUpdate",
      "webhookUpdate",
      "threadUpdate",
      "eventUpdate",
      "integrationUpdate",
      "automodRuleUpdate",
    ],
  },
];
const LOG_EVENTS = LOG_EVENT_GROUPS.flatMap((group) => group.events);
// How server-log entries look and what they include, with their defaults (logs/logEvents.js).
const LOG_OPTION_DEFAULTS = { compact: false, showIds: true, logBots: false, editDiff: true, whoDidIt: true, invites: true, keepMessages: true };
// What the ticket log records (tickets/ticketLog.js).
const TICKET_EVENTS = ["opened", "closed", "reopened", "memberAdded", "memberRemoved", "renamed", "deleted", "claimed", "unclaimed", "rated", "aiTriaged", "aiUsed"];
const CASE_ACTIONS = ["ban", "softban", "unban", "kick", "timeout", "untimeout", "warn", "note"];
const AUTOMOD_RULES = ["scamLinks", "bannedWords", "invites", "links", "mentions", "spam", "duplicates", "caps", "emojis", "lines", "zalgo"];
const AUTOMOD_ACTIONS = ["delete", "warn", "timeout", "log"];
// The numbers each rule uses: where they live in the automod settings, and their range.
const AUTOMOD_NUMBERS = {
  mentions: [{ path: "rules.mentions.limit", key: "amMentionsLimit", min: 2, max: 50 }],
  spam: [
    { path: "rules.spam.messages", key: "amSpamMessages", min: 3, max: 20 },
    { path: "rules.spam.seconds", key: "amSpamSeconds", min: 2, max: 60 },
  ],
  duplicates: [{ path: "rules.duplicates.count", key: "amDuplicatesCount", min: 2, max: 10 }],
  caps: [
    { path: "rules.caps.percent", key: "amCapsPercent", min: 50, max: 100 },
    { path: "rules.caps.minLength", key: "amCapsMinLength", min: 5, max: 200 },
  ],
  emojis: [{ path: "rules.emojis.limit", key: "amEmojisLimit", min: 3, max: 100 }],
  lines: [{ path: "rules.lines.limit", key: "amLinesLimit", min: 3, max: 100 }],
};
const MAX_MESSAGE_LENGTH = 1000;
// Leveling limits, the same as src/leveling/config.js.
const MAX_LEVEL = 500;
const MAX_LEVEL_MESSAGE_LENGTH = 500;
const LEVEL_ANNOUNCE = ["here", "channel", "dm", "off"];
// The ranges servers may pick XP rates from (XP_LIMITS in leveling/config.js).
const XP_LIMITS = {
  xpPerMessage: { min: 1, max: 100 },
  cooldownSeconds: { min: 10, max: 600 },
  voiceXpPerMinute: { min: 1, max: 50 },
};
const MAX_TAG_LENGTH = 2000;
// Auto-responders (community/autoResponders.js).
const MAX_TRIGGER_LENGTH = 60;
const RESPONDER_MATCHES = ["contains", "word", "exact", "starts"];
// Scheduled messages (scheduled/scheduler.js). The repeat choices on the page.
const MAX_SCHEDULED_LENGTH = 2000;
const HOUR_MS = 60 * 60 * 1000;
// `pro`: only on Pro servers (scheduler.js PRO_MIN_INTERVAL_MS).
const REPEATS = [
  { key: "scheduledRepeat_none", ms: null },
  { key: "scheduledRepeat_15min", ms: HOUR_MS / 4, pro: true },
  { key: "scheduledRepeat_30min", ms: HOUR_MS / 2, pro: true },
  { key: "scheduledRepeat_hour", ms: HOUR_MS },
  { key: "scheduledRepeat_3h", ms: 3 * HOUR_MS },
  { key: "scheduledRepeat_6h", ms: 6 * HOUR_MS },
  { key: "scheduledRepeat_day", ms: 24 * HOUR_MS },
  { key: "scheduledRepeat_week", ms: 7 * 24 * HOUR_MS },
  { key: "scheduledRepeat_2weeks", ms: 14 * 24 * HOUR_MS },
  { key: "scheduledRepeat_30days", ms: 30 * 24 * HOUR_MS },
];
// The starboard's limits and defaults (community/starboard.js).
const STARBOARD_DEFAULTS = { threshold: 3, emoji: "⭐" };
const MAX_STARBOARD_THRESHOLD = 50;
// Moderator permissions (as in permissions/moderatorPermissions.js): roles with
// any of them can't be autoroles, level rewards or the birthday role.
const MODERATOR_PERMISSION_BITS = [3n, 5n, 28n, 4n, 13n, 29n, 27n, 30n, 33n, 34n, 2n, 1n, 40n, 17n, 7n].reduce((bits, bit) => bits | (1n << bit), 0n);
const AUTOROLE_FORBIDDEN = MODERATOR_PERMISSION_BITS;
const BIRTHDAY_ROLE_FORBIDDEN = MODERATOR_PERMISSION_BITS;
const MAX_BIRTHDAY_MESSAGE_LENGTH = 1000;
// Leveling XP boosts (leveling/config.js).
const MAX_MULTIPLIER = 5;
const MAX_ROLE_MULTIPLIERS = 10;
const CHANNEL = { TEXT: 0, VOICE: 2, CATEGORY: 4, ANNOUNCEMENT: 5, FORUM: 15 };
const DAY_MS = 24 * 60 * 60 * 1000;

// Look and feel, remembered per browser.
const THEMES = ["auto", "light", "dark"];
const ACCENTS = ["blurple", "violet", "pink", "orange", "gold", "green", "cyan", "red"];
const DENSITIES = ["comfortable", "compact"];
// "rumble" is the game-style look: chunky headings, bold outlines and comic shadows.
const STYLES = ["clean", "rumble", "glass", "soft", "neon"];
// Pro styles: a thank-you for people who have Pro (their own subscription, or
// a server they manage has Pro). Listed for everyone, locked without Pro.
const PRO_STYLES = ["regal", "aurora"];
// Whether the signed-in person may use the Pro styles. Unknown (not signed in
// yet) counts as yes, so a saved Pro style doesn't flash away while /api/me loads.
const proStylesUnlocked = () => !state.me || state.me.supporter?.active === true || (state.me.guilds ?? []).some((guild) => guild.plan === Plan.PRO || guild.plan === "trial");
// Listed once their easter egg is found (fun.js SECRET_STYLES).
const unlockedStyles = () => {
  const found = foundSecrets();
  return [...STYLES, ...PRO_STYLES, ...Object.keys(SECRET_STYLES).filter((style) => found.includes(SECRET_STYLES[style]))];
};
const FONTS = ["default", "system", "friendly", "serif", "mono"];
const TEXT_SIZES = ["small", "normal", "large", "xlarge"];
const CORNERS = ["default", "sharp", "round"];
const BACKGROUNDS = ["default", "plain", "dots", "mesh"];
const HEADERS = ["soft", "bold"];
const MOTIONS = ["auto", "reduce"];
const CUSTOM_ACCENT = "custom";
const DEFAULT_CUSTOM_ACCENT = "#7c5cff";
const DEFAULT_APPEARANCE = {
  theme: "auto",
  accent: "blurple",
  customAccent: DEFAULT_CUSTOM_ACCENT,
  density: "comfortable",
  style: "clean",
  font: "default",
  textSize: "normal",
  corners: "default",
  background: "default",
  headers: "soft",
  motion: "auto",
};

// The pages of one server, in sidebar groups. `manage` pages need Manage
// Server; the others are also open to dashboard roles. `on` says whether the
// feature is switched on, for the dot in the sidebar and the overview.
const NAV = [
  {
    group: "general",
    pages: [
      { id: "overview", icon: "home", tone: "blue" },
      { id: "guide", icon: "book", tone: "green" },
      { id: "activity", icon: "activity", tone: "purple", manage: true },
    ],
  },
  {
    group: "moderation",
    pages: [
      { id: "cases", icon: "folder", tone: "pink" },
      { id: "members", icon: "users", tone: "purple" },
      { id: "moderation", icon: "sliders", tone: "red", manage: true },
      { id: "appeals", icon: "inbox", tone: "amber", manage: true, on: (s) => Boolean(s.appeals?.enabled) },
      { id: "staff", icon: "trophy", tone: "amber" },
    ],
  },
  {
    group: "tickets",
    pages: [
      { id: "tickets", icon: "ticket", tone: "cyan" },
      { id: "ai", icon: "sparkles", tone: "purple", manage: true, on: (s) => Boolean(s.ticketAi?.enabled), soon: () => !aiReady() },
    ],
  },
  {
    group: "protection",
    pages: [
      { id: "automod", icon: "bot", tone: "blue", manage: true, on: (s) => Boolean(s.automod?.enabled) },
      { id: "raid", icon: "shield", tone: "red", manage: true, on: (s) => Boolean(s.joinGate?.minAgeDays || s.joinGate?.noAvatar || s.joinGate?.alertJoins) },
      { id: "antinuke", icon: "shieldCheck", tone: "purple", manage: true, on: (s) => Boolean(s.antiNuke?.enabled) },
    ],
  },
  {
    group: "community",
    pages: [
      { id: "welcome", icon: "userPlus", tone: "pink", manage: true, on: (s) => Boolean(s.welcomeChannelId || s.welcomeDm || s.welcomeDmEmbed || s.leaveChannelId) },
      { id: "roles", icon: "layers", tone: "green", manage: true, on: (s) => Boolean(s.rolePersist?.enabled) || (s.autoroleIds ?? []).length > 0 || (s.rolePanels ?? []).length > 0 },
      { id: "colors", icon: "palette", tone: "purple", manage: true, on: (s) => (s.colorRoles ?? []).length > 0 },
      { id: "country", icon: "globe", tone: "cyan", manage: true, on: (s) => Boolean(s.countryChannelId) },
      { id: "levels", icon: "trophy", tone: "green", manage: true, on: (s) => Boolean(s.leveling?.enabled) },
      { id: "birthdays", icon: "cake", tone: "pink", manage: true, on: (s) => Boolean(s.birthdays) },
    ],
  },
  {
    group: "fun",
    pages: [
      { id: "music", icon: "music", tone: "pink", manage: true },
      { id: "starboard", icon: "star", tone: "amber", manage: true, on: (s) => Boolean(s.starboard?.channelId) },
      { id: "quotes", icon: "message", tone: "blue", manage: true, on: (s) => s.quotes?.enabled !== false },
      { id: "counters", icon: "chart", tone: "blue", manage: true },
      { id: "events", icon: "calendar", tone: "purple", manage: true, on: (s) => (s.eventCalendars?.calendars ?? []).length > 0 },
    ],
  },
  {
    group: "messages",
    pages: [
      { id: "embeds", icon: "edit", tone: "purple", manage: true },
      { id: "scheduled", icon: "calendar", tone: "blue", manage: true },
      { id: "tags", icon: "tag", tone: "amber", manage: true, on: (s) => (s.tags ?? []).length > 0 },
      { id: "responders", icon: "repeat", tone: "cyan", manage: true, on: (s) => (s.autoResponders ?? []).length > 0 },
      { id: "sticky", icon: "pin", tone: "pink", manage: true },
      { id: "automation", icon: "zap", tone: "amber", manage: true, on: (s) => automationOn(s.channelAutomation) || s.linkPreviews === true },
    ],
  },
  {
    group: "feeds",
    pages: [
      { id: "feeds", icon: "rss", tone: "amber", manage: true },
      { id: "forms", icon: "file", tone: "green", manage: true },
    ],
  },
  {
    group: "settings",
    pages: [
      { id: "logging", icon: "list", tone: "amber", manage: true, on: (s) => Boolean(s.logsChannelId || s.serverLogChannelId) },
      { id: "access", icon: "key", tone: "purple", manage: true },
      { id: "branding", icon: "palette", tone: "pink", manage: true },
      { id: "custombot", icon: "bot", tone: "purple", manage: true },
      { id: "backup", icon: "archive", tone: "cyan", manage: true },
    ],
  },
];
const PAGES = NAV.flatMap((section) => section.pages.map((page) => ({ ...page, group: section.group })));

// Permission bits shown as badges on the roles page. Administrator includes
// all the others, so it's shown alone.
const ADMINISTRATOR = 3n;
const PERMISSIONS = [
  { key: "permManageServer", bit: 5n },
  { key: "permManageRoles", bit: 28n },
  { key: "permManageChannels", bit: 4n },
  { key: "permBan", bit: 2n },
  { key: "permKick", bit: 1n },
  { key: "permTimeout", bit: 40n },
  { key: "permManageMessages", bit: 13n },
];

// The page's address without the origin: "/g/<id>/cases?user=1".
function currentUrl() {
  return `${location.pathname}${location.search}`;
}

const state = {
  language: "en",
  strings: {},
  english: {},
  me: null,
  guild: null,
  appearance: { ...DEFAULT_APPEARANCE },
  // Set while a settings page has unsaved changes.
  unsaved: false,
  // The address of the page shown, to go back to if leaving is cancelled.
  lastUrl: currentUrl(),
  // The last server loaded, reused for a few seconds so moving between pages is instant.
  cache: null,
  // The sidebar and content area of the server shown, kept between its pages.
  shell: null,
};
// How long a loaded server is reused before asking again.
const GUILD_CACHE_MS = 15_000;
const main = document.getElementById("main");
const topnav = document.getElementById("topnav");

// --- Storage -------------------------------------------------------------------

// Private windows may refuse storage; choices then just aren't remembered.
function remember(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Not remembered.
  }
}

function recall(key) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

// Pages pinned to the top of the sidebar (the same for every server), and the
// pages visited lately per server, newest first, for the search box.
const MAX_PINNED_PAGES = 8;
const MAX_RECENT_PAGES = 6;
const pinnedPages = () => (Array.isArray(recall("pinnedPages")) ? recall("pinnedPages").filter((id) => typeof id === "string") : []);

function togglePinned(pageId) {
  const pins = pinnedPages();
  const next = pins.includes(pageId) ? pins.filter((id) => id !== pageId) : [...pins, pageId].slice(-MAX_PINNED_PAGES);
  remember("pinnedPages", next);
  return next.includes(pageId);
}

function recentPages(guildId) {
  const all = recall("recentPages");
  return Array.isArray(all?.[guildId]) ? all[guildId].filter((id) => typeof id === "string") : [];
}

function noteRecentPage(guildId, pageId) {
  const all = recall("recentPages");
  const saved = all && typeof all === "object" && !Array.isArray(all) ? all : {};
  saved[guildId] = [pageId, ...recentPages(guildId).filter((id) => id !== pageId)].slice(0, MAX_RECENT_PAGES);
  // Only the 20 servers visited last are kept.
  const kept = Object.fromEntries(Object.entries(saved).slice(-20));
  remember("recentPages", kept);
}

// --- Text --------------------------------------------------------------------

function t(key, values = {}) {
  const text = state.strings[key] ?? state.english[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (match, name) => (name in values ? String(values[name]) : match));
}

async function loadLanguage(language) {
  const load = async (code) => (await fetch(`/locales/${code}.json`)).json();
  state.english = Object.keys(state.english).length > 0 ? state.english : await load("en");
  state.strings = language === "en" ? state.english : await load(language);
  state.language = language;
  document.documentElement.lang = language;
  document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  remember("language", language);
  setFunText(funText());
}

// The loader's lines and the easter eggs' messages (fun.js), in this language.
const FUN_TIPS = 9;
const FUN_KEYS = ["secretFound", ...SECRETS.filter((id) => id !== "season").map((id) => `secret_${id}`), "season_birthday", "season_spooky", "season_winter", "season_newyear"];
function funText() {
  const strings = { loading: t("loading"), loadingStill: t("fun_loadingStill"), loadingSlow: t("fun_loadingSlow") };
  strings.tips = Array.from({ length: FUN_TIPS }, (_, i) => t(`fun_tip${i + 1}`));
  for (const key of FUN_KEYS) {
    // Placeholders stay for fun.js to fill.
    strings[key] = state.strings[`fun_${key}`] ?? state.english[`fun_${key}`];
  }
  return strings;
}

function preferredLanguage() {
  const saved = recall("language");
  const browser = (navigator.language ?? "en").slice(0, 2).toLowerCase();
  return [saved, browser].find((code) => code && code in LANGUAGES) ?? "en";
}

const formatNumber = (value) => new Intl.NumberFormat(state.language).format(value);
const formatDate = (ms) =>
  new Intl.DateTimeFormat(state.language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
const formatDay = (ms) => new Intl.DateTimeFormat(state.language, { month: "short", day: "numeric" }).format(new Date(ms));

// "2 hr", "3 days" for case durations.
function formatDuration(ms) {
  const units = [
    ["day", DAY_MS],
    ["hour", 60 * 60 * 1000],
    ["minute", 60 * 1000],
  ];
  const [unit, size] = units.find(([, length]) => ms >= length) ?? units.at(-1);
  return new Intl.NumberFormat(state.language, { style: "unit", unit, unitDisplay: "short" }).format(Math.round(ms / size));
}

// --- Building the page ---------------------------------------------------------

function show(...children) {
  // The section links in the top bar belong to the landing page, and search to the dashboard.
  const landing = Boolean(children[0]?.classList?.contains("landing"));
  if (!landing) {
    topnav.hidden = true;
  }
  document.getElementById("searchButton").hidden = landing || !state.me;
  if (!(children.length === 1 && children[0] === state.shell?.element)) {
    document.body.classList.remove("in-guild");
  }
  if (children.length === 1 && main.firstChild === children[0] && main.childElementCount === 1) {
    return;
  }
  main.replaceChildren(...children);
}

let toastTimer;
// Marks a button as waiting on a request: disabled, with aria-busy so the
// progress cursor shows only then. A button that is simply unavailable (at a
// limit, no permission, nothing to save) stays disabled without the spinner.
function setBusy(button, busy) {
  button.disabled = busy;
  if (busy) {
    button.setAttribute("aria-busy", "true");
  } else {
    button.removeAttribute("aria-busy");
  }
}

function toast(message, kind = "ok") {
  const element = document.getElementById("toast");
  element.textContent = message;
  element.className = `toast ${kind}`;
  element.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (element.hidden = true), 4000);
}

const avatarUrl = (user) =>
  user.avatar ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64` : null;
const iconUrl = (guild) => (guild.icon ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=128` : null);
const initials = (name) =>
  name
    .split(/\s+/)
    .map((word) => word[0])
    .join("")
    .slice(0, 3);

function guildIcon(guild, size = "md") {
  const url = iconUrl(guild);
  return url
    ? h("img", { class: `guild-icon ${size}`, src: url, alt: "" })
    : h("span", { class: `guild-icon ${size} placeholder`, "aria-hidden": "true" }, initials(guild.name));
}

// One of eight colorful gradients, always the same for a server.
const bannerFor = (id) => `banner-${Number(BigInt(id) % 8n)}`;

// A small dot in the role's color (gray for roles without one).
function roleDot(role) {
  const dot = h("span", { class: "role-dot", "aria-hidden": "true" });
  if (role.color) {
    dot.style.setProperty("--role-color", `#${role.color.toString(16).padStart(6, "0")}`);
  }
  return dot;
}

// A meter or progress bar filled to `fraction` (0 to 1).
function fillBar(className, fraction) {
  const fill = h("span", { class: className });
  fill.style.setProperty("--fill", `${Math.round(fraction * 1000) / 10}%`);
  return fill;
}

// The title of a page: its icon, name and what it's for. `extra` goes on the right (a status, buttons).
// `lead` replaces the icon (the overview shows the server's own icon); `banner`
// paints the header in one of the server gradients from bannerFor.
// `eyebrow` is a small line above the title (the page's sidebar group); `facts`
// is a row of glance chips under the intro (see heroFacts).
// A Pro server's Overview header: a gold-violet edge and a butterfly that flutters.
const proHero = (header) => {
  if (guildPlan() === Plan.PRO) {
    header.classList.add("hero-pro");
  }
  return header;
};

function hero(title, intro, tone, { iconName, extra, lead, banner, eyebrow, facts } = {}) {
  return h(
    "header",
    { class: `hero tone-${tone}${banner ? ` hero-banner ${banner}` : ""}` },
    lead ?? (iconName ? iconChip(iconName, tone, "lg") : null),
    h(
      "div",
      { class: "hero-text" },
      eyebrow ? h("span", { class: "hero-eyebrow" }, eyebrow) : null,
      h("h1", {}, title),
      intro ? h("p", {}, intro) : null,
      facts?.length ? h("ul", { class: "hero-facts", "aria-label": t("pageFactsLabel") }, facts) : null,
    ),
    extra ? h("div", { class: "hero-extra" }, extra) : null,
  );
}

// --- Page facts: a glance at how a page is set up, in its header -------------------
//
// Each entry reads the saved settings and returns [{ icon, label, value, state }],
// where state is "on", "off" or "unset" (shown muted). They're rebuilt after every
// save, so they always match what's saved. Pages redesigned on their own (the
// overview, members, protection pages and so on) keep their own headers.

const factChannel = (data, id) => (id ? channelName(data, id) : null);
const factRole = (data, id) => (id ? roleName(data, id) : null);
const factOnOff = (on) => ({ value: t(on ? "featureOn" : "featureOff"), state: on ? "on" : "off" });
const factCount = (count, max) => ({ value: max ? `${formatNumber(count)}/${formatNumber(max)}` : formatNumber(count), state: count > 0 ? "on" : "unset" });
// --- Plans (public/planLimits.js) -----------------------------------------------
// The open server's plan, "free" or "pro", from GET /api/guilds/:id.
const guildPlan = () => state.guild?.plan?.id ?? Plan.FREE;
// One of the open server's limits.
const planLimit = (key) => state.guild?.plan?.limits?.[key] ?? limitFor(guildPlan(), key);
// The line under a full (or over-full) list: what the free plan allows and
// what Pro raises it to. Null below the limit, and on Pro.
function planNoteText(key, count) {
  const limit = planLimit(key);
  if (count < limit || !proRaises(guildPlan(), key)) {
    return "";
  }
  const values = { limit: formatNumber(limit), pro: formatNumber(PLAN_LIMITS[key].pro) };
  return t(count > limit ? "planOverNote" : "planLimitNote", values);
}
// Sets a list's count pill ("3/25") and, once the list is full on the free
// plan, puts a note after the pill's toolbar saying what Pro allows.
const limitNotes = new WeakMap();
const limitHints = new WeakMap();
function showLimitCount(pill, key, count, max = planLimit(key)) {
  pill.textContent = t("tagsCount", { count, max });
  // "Free: 25 · Pro: 50" beside the count, on servers Pro would give more.
  const hintText = t("planLimitHint", { free: formatNumber(PLAN_LIMITS[key].free), pro: formatNumber(PLAN_LIMITS[key].pro) });
  pill.title = hintText;
  if (!limitHints.has(pill)) {
    limitHints.set(pill, h("a", { class: "plan-hint", href: "/pro?section=compare" }));
  }
  const hint = limitHints.get(pill);
  hint.textContent = hintText;
  hint.hidden = !proRaises(guildPlan(), key) || count >= max;
  if (pill.isConnected && hint.previousElementSibling !== pill) {
    pill.after(hint);
  } else if (!pill.isConnected) {
    requestAnimationFrame(() => pill.isConnected && hint.previousElementSibling !== pill && pill.after(hint));
  }
  if (!limitNotes.has(pill)) {
    limitNotes.set(pill, h("p", { class: "help plan-note", hidden: true }));
  }
  const note = limitNotes.get(pill);
  const text = planNoteText(key, count);
  note.textContent = text;
  note.hidden = !text;
  const place = () => {
    const anchor = pill.closest(".toolbar") ?? pill;
    if (anchor.isConnected && note.previousElementSibling !== anchor) {
      anchor.after(note);
    }
  };
  place();
  if (!note.isConnected && text) {
    requestAnimationFrame(place);
  }
}
// "Pro" next to a server's name.
const proBadge = () => h("span", { class: "pro-badge", title: t("planProTitle") }, icon("sparkles", "icon small"), t("planBadgePro"));
// A server's plan as a small badge: "pro", "trial" or "free".
const planChip = (plan) =>
  plan === "pro"
    ? proBadge()
    : plan === "trial"
      ? h("span", { class: "pro-badge trial", title: t("planTrialTitle") }, icon("sparkles", "icon small"), t("planBadgeTrial"))
      : h("span", { class: "plan-free-chip", title: t("planFreeTitle") }, t("planBadgeFree"));
// The open server's plan as a badge.
const guildPlanChip = (plan) => planChip(plan?.id === Plan.PRO ? (plan.source === "trial" ? "trial" : "pro") : "free");

const factValue = (value, emptyKey = "notSet") => (value ? { value } : { value: t(emptyKey), state: "unset" });

const PAGE_FACTS = {
  welcome: (s, data) => [
    { icon: "userPlus", label: t("factWelcomeChannel"), ...factValue(factChannel(data, s.welcomeChannelId), "featureOff") },
    { icon: "send", label: t("factWelcomeDm"), ...factOnOff(Boolean(s.welcomeDm || s.welcomeDmEmbed)) },
    { icon: "userX", label: t("factLeaveChannel"), ...factValue(factChannel(data, s.leaveChannelId), "featureOff") },
  ],
  roles: (s) => [
    { icon: "userPlus", label: t("factAutoroles"), ...factCount((s.autoroleIds ?? []).length, planLimit("autoroles")) },
    { icon: "layers", label: t("factRolePanels"), ...factCount((s.rolePanels ?? []).length, planLimit("rolePanels")) },
    { icon: "repeat", label: t("factRolePersist"), ...factOnOff(Boolean(s.rolePersist?.enabled)) },
  ],
  colors: (s, data) => [
    { icon: "palette", label: t("factColorRoles"), ...factCount((s.colorRoles ?? []).length) },
    { icon: "image", label: t("factColorPicture"), ...factOnOff(s.colorOptions?.image !== false) },
    { icon: "hash", label: t("factChannel"), ...factValue(factChannel(data, s.colorOptions?.channelId), "factAnyChannel") },
  ],
  starboard: (s, data) => [
    { icon: "hash", label: t("factChannel"), ...factValue(factChannel(data, s.starboard?.channelId), "featureOff") },
    { icon: "star", label: t("factStarsNeeded"), value: formatNumber(s.starboard?.threshold ?? STARBOARD_DEFAULTS.threshold) },
    { icon: "smile", label: t("factEmoji"), value: s.starboard?.emoji || STARBOARD_DEFAULTS.emoji },
  ],
  quotes: (s, data) => [
    { icon: "message", label: t("factQuoteBook"), ...factOnOff(s.quotes?.enabled !== false) },
    { icon: "hash", label: t("factChannel"), ...factValue(factChannel(data, s.quotes?.channelId), "factQuoteHere") },
  ],
  birthdays: (s, data) => [
    { icon: "hash", label: t("factChannel"), ...factValue(factChannel(data, s.birthdays?.channelId), "featureOff") },
    { icon: "cake", label: t("factBirthdayRole"), ...factValue(factRole(data, s.birthdays?.roleId), "factNone") },
    { icon: "clock", label: t("factTimeZone"), ...factValue(s.birthdays?.timezone ?? null, "factUtc") },
  ],
  levels: (s) => [
    { icon: "trophy", label: t("factLeveling"), ...factOnOff(Boolean(s.leveling?.enabled)) },
    { icon: "gift", label: t("factLevelRewards"), ...factCount((s.leveling?.rewards ?? []).length, planLimit("levelRewards")) },
    { icon: "zap", label: t("factXpBoosts"), ...factCount((s.leveling?.roleMultipliers ?? []).length, MAX_ROLE_MULTIPLIERS) },
  ],
  counters: (s) => [{ icon: "chart", label: t("factCounters"), ...factCount((s.statsCounters ?? []).length) }],
  tags: (s) => [{ icon: "tag", label: t("factSavedAnswers"), ...factCount((s.tags ?? []).length, planLimit("tags")) }],
  responders: (s) => [{ icon: "repeat", label: t("factResponders"), ...factCount((s.autoResponders ?? []).length, planLimit("autoResponders")) }],
  automation: (s) => [
    { icon: "zap", label: t("factAutomationRules"), ...factCount(AUTOMATION_LISTS.reduce((total, key) => total + (s.channelAutomation?.[key] ?? []).length, 0)) },
    { icon: "hash", label: t("factCounting"), ...factOnOff(Boolean(s.channelAutomation?.countingChannelId)) },
    { icon: "bell", label: t("factBump"), ...factOnOff(Boolean(s.channelAutomation?.bump)) },
  ],
  moderation: (s, data) => [
    { icon: "shield", label: t("factModRole"), ...factValue(factRole(data, s.modRoleId)) },
    { icon: "alert", label: t("factWarnSteps"), ...factCount((s.warnThresholds ?? []).length, MAX_WARN_THRESHOLDS) },
    { icon: "list", label: t("factModLog"), ...factValue(factChannel(data, s.modLogChannelId ?? s.logsChannelId)) },
  ],
  logging: (s, data) => [
    { icon: "list", label: t("factLogsChannel"), ...factValue(factChannel(data, s.logsChannelId)) },
    { icon: "activity", label: t("factServerLog"), ...factValue(factChannel(data, s.serverLogChannelId), "featureOff") },
    { icon: "eyeOff", label: t("factEventsOff"), value: formatNumber((s.disabledLogEvents ?? []).length) },
  ],
  automod: (s) => [
    { icon: "bot", label: t("factAutomod"), ...factOnOff(Boolean(s.automod?.enabled)) },
    { icon: "check", label: t("factRulesOn"), ...factCount(AUTOMOD_RULES.filter((rule) => s.automod?.rules?.[rule]?.enabled).length, AUTOMOD_RULES.length) },
  ],
  access: (s) => [
    { icon: "key", label: t("factDashboardRoles"), ...factCount((s.dashboardRoleIds ?? []).length, planLimit("dashboardRoles")) },
    { icon: "sliders", label: t("factPreset"), ...factValue(s.permissionPreset ? presetName(s.permissionPreset) : null, "permPresetNone") },
  ],
  tickets: (s) => [
    { icon: "layers", label: t("factTicketPanels"), value: formatNumber(1 + (s.ticketPanels ?? []).length) },
    { icon: "ticket", label: t("factTicketTypes"), ...factCount((s.ticketCategories ?? []).length + (s.ticketPanels ?? []).reduce((total, panel) => total + (panel.categories ?? []).length, 0)) },
    { icon: "clock", label: t("factAutoClose"), ...(s.ticketSupport?.autoCloseHours ? { value: t("factHours", { count: formatNumber(s.ticketSupport.autoCloseHours) }) } : factOnOff(false)) },
  ],
};

// Pages redesigned on their own keep their layout: no extra side card there.
const OWN_LAYOUT_PAGES = new Set(["overview", "members", "antinuke", "raid", "country", "appeals", "music", "ai"]);
const GUIDE_CARD_COMMANDS = 4;
const GUIDE_CARD_TIPS = 3;

// "Good to know": the page's Guide topic in short (its Discord commands and a
// few tips) at the end of a settings page, with a link to the whole topic.
function guideSideCard(pageId, data) {
  const topic = OWN_LAYOUT_PAGES.has(pageId) ? null : GUIDE_TOPICS.find((entry) => entry.page === pageId);
  if (!topic || (!topic.commands?.length && !topic.tips?.length)) {
    return null;
  }
  const page = PAGES.find((entry) => entry.id === pageId);
  const commands = (topic.commands ?? []).slice(0, GUIDE_CARD_COMMANDS);
  const tips = (topic.tips ?? []).slice(0, GUIDE_CARD_TIPS);
  return h(
    "section",
    { class: `card toned guide-side tone-${page?.tone ?? "accent"}` },
    h("h2", { class: "card-title" }, iconChip("book", page?.tone ?? "accent"), t("guideCardTitle")),
    guideEnglishNote(),
    commands.length > 0
      ? h(
          "div",
          { class: "guide-side-block" },
          h("h3", {}, icon("hash", "icon small"), t("guideCardCommands")),
          guideEnglish(
            "ul",
            { class: "guide-side-commands" },
            commands.map(([usage, what]) => h("li", {}, h("code", {}, usage), h("span", {}, guideText(what)))),
          ),
        )
      : null,
    tips.length > 0
      ? h(
          "div",
          { class: "guide-side-block" },
          h("h3", {}, icon("sparkles", "icon small"), t("guideCardTips")),
          guideEnglish("ul", { class: "guide-side-tips" }, tips.map((tip) => h("li", {}, guideText(tip)))),
        )
      : null,
    h("a", { class: "button ghost small", href: guideLink(data.guild.id, topic.id) }, icon("book", "icon small"), t("guideCardMore")),
  );
}

// A page's cards with its "Good to know" card beside them on wide screens
// (under them on narrow ones). Without a guide topic the cards keep the width.
function withGuide(pageId, data, ...cards) {
  const side = guideSideCard(pageId, data);
  return side ? h("div", { class: "page-columns" }, h("div", { class: "page-main" }, cards), h("aside", { class: "page-side" }, side)) : cards;
}

function heroFacts(pageId, data) {
  const build = PAGE_FACTS[pageId];
  if (!build || !data?.settings || !canManageGuild(data)) {
    return [];
  }
  try {
    return build(data.settings, data).map((fact) =>
      h(
        "li",
        { class: `hero-fact${fact.state ? ` is-${fact.state}` : ""}` },
        h("span", { class: "hero-fact-icon", "aria-hidden": "true" }, icon(fact.icon, "icon small")),
        h("span", { class: "hero-fact-text" }, h("span", { class: "hero-fact-label" }, fact.label), h("strong", { class: "hero-fact-value" }, fact.value)),
      ),
    );
  } catch {
    // A fact that can't be read never breaks the page.
    return [];
  }
}

// The header of a server page, from its entry in NAV.
function pageHero(pageId, intro, data, extra) {
  const page = PAGES.find((entry) => entry.id === pageId);
  const soon = page?.soon?.() === true;
  const on = !soon && page?.on && data?.settings ? page.on(data.settings) : undefined;
  const status = soon
    ? h("span", { class: "status soon" }, t("comingSoon"))
    : on === undefined
      ? null
      : h("span", { class: `status ${on ? "on" : "off"}` }, t(on ? "featureOn" : "featureOff"));
  const topic = pageId === "guide" ? undefined : GUIDE_TOPICS.find((entry) => entry.page === pageId);
  const help = topic && data?.guild ? h("a", { class: "button ghost small", href: guideLink(data.guild.id, topic.id) }, icon("book", "icon small"), t("guideHowTo")) : null;
  return hero(t(`page_${pageId}`), intro, page?.tone ?? "blue", {
    iconName: page?.icon,
    extra: [status, help, page && data?.guild ? pinButton(pageId, data) : null, extra].flat().filter(Boolean),
    eyebrow: page?.group ? t(`navGroup_${page.group}`) : null,
    facts: heroFacts(pageId, data),
  });
}

// "Pin to sidebar": the page is also listed at the top of the sidebar.
function pinButton(pageId, data) {
  const label = () => t(pinnedPages().includes(pageId) ? "unpinPage" : "pinPage");
  const button = h(
    "button",
    {
      type: "button",
      class: "ghost small pin-page",
      "aria-pressed": String(pinnedPages().includes(pageId)),
      onclick: () => {
        const pinned = togglePinned(pageId);
        button.setAttribute("aria-pressed", String(pinned));
        button.replaceChildren(icon("pin", "icon small"), label());
        toast(t(pinned ? "pagePinned" : "pageUnpinned"));
        state.shell?.nav.replaceChildren(...navLinks(data, pageId).filter(Boolean));
      },
    },
    icon("pin", "icon small"),
    label(),
  );
  return button;
}

function card(title, iconName, tone, ...children) {
  return h("section", { class: `card toned tone-${tone}` }, h("h2", { class: "card-title" }, iconChip(iconName, tone), title), ...children);
}

// A number tile with a label, linking somewhere when `href` is given.
function tile(iconName, tone, value, label, sub, href) {
  return h(
    href ? "a" : "div",
    { class: `stat card tone-${tone}`, href },
    h("span", { class: "stat-head" }, h("span", { class: "stat-label" }, label), iconChip(iconName, tone, "sm")),
    h("span", { class: "stat-value" }, value),
    sub ? h("span", { class: "stat-sub" }, sub) : null,
  );
}

// What shows while a page loads: a flapping butterfly, with playful lines and
// tips once it takes more than a few seconds (fun.js).
const skeleton = () => loader({ label: t("loading") });

function field(labelKey, helpKey, control) {
  return h(
    "label",
    { class: "field" },
    h("span", { class: "field-label" }, t(labelKey)),
    control,
    helpKey ? h("span", { class: "help" }, t(helpKey)) : null,
  );
}
// Options written "Name: what it does" or "Name (detail)" show just the name, so
// a phone doesn't cut the chosen one off mid-word. The whole text stays in the
// tooltip and, with `hint`, in that element under the box for the chosen option.
function shortOptions(select, hint) {
  for (const option of select.options) {
    const full = option.textContent;
    const parts = full.match(/^(.+?)(?:\s?:\s|\s\()/s);
    if (parts) {
      option.textContent = parts[1];
      option.title = full;
      option.dataset.full = full;
    }
  }
  const sync = () => {
    const full = select.selectedOptions[0]?.dataset.full ?? "";
    select.title = full;
    if (hint) {
      hint.textContent = full;
      hint.hidden = !full;
    }
  };
  // "input" too, which code that sets the value can send without acting as a pick.
  select.addEventListener("change", sync);
  select.addEventListener("input", sync);
  sync();
  return select;
}

// --- Emoji picker --------------------------------------------------------------------

// A custom emoji as Discord writes it: <:name:id>, or <a:name:id> when animated.
const CUSTOM_EMOJI = /^<(a?):(\w{2,32}):(\d{17,20})>$/;
const customEmojiCode = (emoji) => `<${emoji.animated ? "a" : ""}:${emoji.name}:${emoji.id}>`;
const customEmojiUrl = (id, animated) => `https://cdn.discordapp.com/emojis/${id}.${animated ? "gif" : "webp"}?size=48`;

// The standard emojis (emojiData.js, about 40 KB), loaded the first time a picker opens.
let standardEmojis;
function loadStandardEmojis() {
  standardEmojis ??= import("./emojiData.js")
    .then(({ EMOJI_GROUPS }) =>
      EMOJI_GROUPS.map((group) => ({
        id: group.id,
        emojis: group.emojis.split("|").map((entry) => {
          const space = entry.indexOf(" ");
          return { value: entry.slice(0, space), name: entry.slice(space + 1) };
        }),
      })),
    )
    .catch((error) => {
      standardEmojis = undefined;
      throw error;
    });
  return standardEmojis;
}

// How an emoji setting looks: a custom emoji as its image, anything else as text.
function emojiGlyph(value) {
  const custom = CUSTOM_EMOJI.exec(value ?? "");
  return custom
    ? h("img", { class: "emoji-img", src: customEmojiUrl(custom[3], custom[1] === "a"), alt: `:${custom[2]}:`, title: `:${custom[2]}:` })
    : h("span", { class: "emoji-char" }, value ?? "");
}

// A text box for one emoji, with a button that opens a picker: this server's
// own emojis first, then the standard ones by group, and a search over both.
// Typing or pasting an emoji still works. `id` is the text box's id, which is
// what the page's save reads. Works inside field()'s <label>.
function emojiInput(data, { id, value = "", placeholder = "", maxLength = 64 }) {
  const serverEmojis = data.emojis ?? [];
  const input = h("input", { id, type: "text", class: "emoji-value", maxLength, value, placeholder, autocomplete: "off", spellcheck: false });
  const shown = h("span", { class: "emoji-shown", "aria-hidden": "true" });
  const trigger = h("button", {
    class: "emoji-trigger",
    type: "button",
    title: t("emojiPickerOpen"),
    "aria-label": t("emojiPickerOpen"),
    "aria-haspopup": "dialog",
    "aria-expanded": "false",
  });
  const search = h("input", { type: "search", class: "emoji-search", placeholder: t("emojiPickerSearch"), "aria-label": t("emojiPickerSearch"), autocomplete: "off" });
  const tabs = h("div", { class: "emoji-tabs", role: "toolbar", "aria-label": t("emojiPickerGroups") });
  const list = h("div", { class: "emoji-list" });
  const hint = h("div", { class: "emoji-hint", "aria-live": "polite" }, t("emojiPickerHint"));
  const panel = h("div", { class: "emoji-picker", role: "dialog", "aria-label": t("emojiPickerOpen"), hidden: true }, search, tabs, list, hint);
  const wrap = h("div", { class: "emoji-input" }, input, trigger, panel);

  const showValue = () => {
    const current = input.value.trim();
    shown.replaceChildren(current ? emojiGlyph(current) : icon("smile", "icon small"));
    trigger.replaceChildren(shown);
  };
  showValue();
  input.addEventListener("input", showValue);

  const pick = (code) => {
    input.value = code;
    // The page's save bar listens for input on the form.
    input.dispatchEvent(new Event("input", { bubbles: true }));
    close();
    input.focus();
  };

  const emojiButton = ({ value: code, label, glyph, disabled = false }) =>
    h(
      "button",
      {
        class: "emoji-option",
        type: "button",
        tabindex: "-1",
        title: label,
        "aria-label": label,
        "aria-disabled": disabled ? "true" : undefined,
        "data-code": code,
        onclick: () => (disabled ? null : pick(code)),
        onmouseenter: () => (hint.textContent = label),
        onfocus: () => (hint.textContent = label),
      },
      glyph,
    );

  // The server's emojis and the standard groups as sections; `query` filters by name.
  const render = (groups, query = "") => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const matches = (name) => words.every((word) => name.toLowerCase().includes(word));
    const sections = [];
    const server = serverEmojis.filter((emoji) => matches(emoji.name));
    if (!words.length || server.length > 0) {
      sections.push({
        id: "server",
        tab: guildIcon(data.guild, "xs"),
        buttons: server.map((emoji) =>
          emojiButton({
            value: customEmojiCode(emoji),
            label: emoji.available ? `:${emoji.name}:` : `:${emoji.name}: · ${t("emojiPickerUnavailable")}`,
            glyph: h("img", { class: "emoji-img", src: customEmojiUrl(emoji.id, emoji.animated), alt: "", loading: "lazy" }),
            disabled: !emoji.available,
          }),
        ),
        empty: words.length ? null : t("emojiPickerServerEmpty"),
      });
    }
    for (const group of groups) {
      const found = group.emojis.filter((emoji) => matches(emoji.name));
      if (found.length > 0) {
        sections.push({
          id: group.id,
          tab: h("span", { class: "emoji-char" }, group.emojis[0].value),
          buttons: found.map((emoji) => emojiButton({ value: emoji.value, label: emoji.name, glyph: h("span", { class: "emoji-char" }, emoji.value) })),
        });
      }
    }
    list.replaceChildren(
      ...sections.map((section) =>
        h(
          "section",
          { class: "emoji-section", "data-group": section.id },
          h("h3", { class: "emoji-section-title" }, t(section.id === "server" ? "emojiPickerServer" : `emojiGroup_${section.id}`)),
          section.buttons.length > 0
            ? h("div", { class: "emoji-grid", role: "group", "aria-label": t(section.id === "server" ? "emojiPickerServer" : `emojiGroup_${section.id}`) }, section.buttons)
            : h("p", { class: "help" }, section.empty),
        ),
      ),
      sections.length === 0 ? h("p", { class: "help emoji-none" }, t("emojiPickerNone")) : null,
    );
    // Search results show without tabs; the tabs jump to a group.
    tabs.hidden = words.length > 0;
    tabs.replaceChildren(
      ...sections.map((section) =>
        h(
          "button",
          {
            class: "emoji-tab",
            type: "button",
            title: t(section.id === "server" ? "emojiPickerServer" : `emojiGroup_${section.id}`),
            "aria-label": t(section.id === "server" ? "emojiPickerServer" : `emojiGroup_${section.id}`),
            onclick: () => {
              const target = list.querySelector(`[data-group="${section.id}"]`);
              list.scrollTop = target ? target.offsetTop - list.offsetTop : 0;
            },
          },
          section.tab,
        ),
      ),
    );
    list.scrollTop = 0;
  };

  const options = () => [...list.querySelectorAll(".emoji-option")];
  // Arrow keys move through the emojis; up and down go a row at a time.
  list.addEventListener("keydown", (event) => {
    const all = options();
    const index = all.indexOf(document.activeElement);
    if (index < 0) {
      return;
    }
    const grid = document.activeElement.parentElement;
    const columns = getComputedStyle(grid).gridTemplateColumns.split(" ").length || 1;
    const rtl = document.documentElement.dir === "rtl";
    const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: columns, ArrowUp: -columns }[event.key];
    if (step === undefined) {
      return;
    }
    event.preventDefault();
    if (index + step < 0) {
      search.focus();
      return;
    }
    all[Math.min(all.length - 1, index + step)]?.focus();
  });
  search.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      // Not the page's save: pick the first match instead.
      event.preventDefault();
      options().find((option) => option.getAttribute("aria-disabled") !== "true")?.click();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      options()[0]?.focus();
    }
  });
  let groups = [];
  search.addEventListener("input", (event) => {
    // The page's save bar doesn't need to hear about searches.
    event.stopPropagation();
    render(groups, search.value);
  });
  // Clicks on the picker's empty space mustn't reach the <label> around it.
  panel.addEventListener("click", (event) => {
    if (!event.target.closest("button, input")) {
      event.preventDefault();
    }
  });

  const onOutside = (event) => {
    if (!wrap.isConnected || !wrap.contains(event.target)) {
      close();
    }
  };
  const onKey = (event) => {
    if (event.key === "Escape" && !panel.hidden) {
      event.preventDefault();
      event.stopPropagation();
      close();
      trigger.focus();
    }
  };
  function close() {
    panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", onOutside, true);
    wrap.removeEventListener("keydown", onKey);
  }
  async function open() {
    panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    document.addEventListener("pointerdown", onOutside, true);
    wrap.addEventListener("keydown", onKey);
    search.value = "";
    hint.textContent = t("emojiPickerHint");
    render(groups);
    search.focus();
    if (groups.length === 0) {
      try {
        groups = await loadStandardEmojis();
        if (!panel.hidden) {
          render(groups, search.value);
        }
      } catch {
        hint.textContent = t("emojiPickerLoadFailed");
      }
    }
  }
  trigger.addEventListener("click", (event) => {
    event.preventDefault();
    if (panel.hidden) {
      open();
    } else {
      close();
    }
  });
  return wrap;
}

// --- Look and feel ---------------------------------------------------------------

// A custom accent's second color (used in gradients): the same color turned
// 40° round the color wheel, so gradients stay in the family of the pick.
function accentPair(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) => channel / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const light = (max + min) / 2;
  const delta = max - min;
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * light - 1));
  let hue = 0;
  if (delta !== 0) {
    hue = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  }
  const shifted = (hue * 60 + 40 + 360) % 360;
  const second = `hsl(${Math.round(shifted)} ${Math.round(saturation * 100)}% ${Math.round(light * 100)}%)`;
  // Text on the accent: dark on light colors, white on the rest (WCAG relative luminance).
  const linear = (channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  return { second, text: luminance > 0.45 ? "#111827" : "#ffffff" };
}

const HEX_ACCENT = /^#[0-9a-f]{6}$/i;

function applyAppearance() {
  const root = document.documentElement;
  const { theme, accent, customAccent, density, style, font, textSize, corners, background, headers, motion } = state.appearance;
  if (theme === "auto") {
    delete root.dataset.theme;
  } else {
    root.dataset.theme = theme;
  }
  root.dataset.accent = accent;
  root.dataset.density = density;
  // A Pro style stays saved when Pro ends, and shows again when Pro is back.
  root.dataset.style = PRO_STYLES.includes(style) && !proStylesUnlocked() ? DEFAULT_APPEARANCE.style : style;
  root.dataset.font = font;
  root.dataset.text = textSize;
  root.dataset.corners = corners;
  root.dataset.bg = background;
  root.dataset.headers = headers;
  root.dataset.motion = motion;
  // A picked color goes on <html> through the CSSOM (allowed by the page's CSP).
  if (accent === CUSTOM_ACCENT && HEX_ACCENT.test(customAccent)) {
    const { second, text } = accentPair(customAccent);
    root.style.setProperty("--accent", customAccent);
    root.style.setProperty("--accent-2", second);
    root.style.setProperty("--accent-text", text);
  } else {
    ["--accent", "--accent-2", "--accent-text"].forEach((name) => root.style.removeProperty(name));
  }
}

// Anything saved that isn't a known choice falls back to the default.
const oneOf = (list, value, fallback) => (list.includes(value) ? value : fallback);

function loadAppearance() {
  const saved = recall("appearance") ?? {};
  const fallback = DEFAULT_APPEARANCE;
  state.appearance = {
    theme: oneOf(THEMES, saved.theme, fallback.theme),
    accent: oneOf([...ACCENTS, CUSTOM_ACCENT], saved.accent, fallback.accent),
    customAccent: typeof saved.customAccent === "string" && HEX_ACCENT.test(saved.customAccent) ? saved.customAccent.toLowerCase() : fallback.customAccent,
    density: oneOf(DENSITIES, saved.density, fallback.density),
    style: oneOf(unlockedStyles(), saved.style, fallback.style),
    font: oneOf(FONTS, saved.font, fallback.font),
    textSize: oneOf(TEXT_SIZES, saved.textSize, fallback.textSize),
    corners: oneOf(CORNERS, saved.corners, fallback.corners),
    background: oneOf(BACKGROUNDS, saved.background, fallback.background),
    headers: oneOf(HEADERS, saved.headers, fallback.headers),
    motion: oneOf(MOTIONS, saved.motion, fallback.motion),
  };
  applyAppearance();
}

function setAppearance(change) {
  Object.assign(state.appearance, change);
  applyAppearance();
  remember("appearance", state.appearance);
}

// Buttons where exactly one is pressed.
function pickOne(buttons, pressed) {
  buttons.forEach((button) => button.setAttribute("aria-pressed", String(button === pressed)));
}

function segmented(label, options, current, onPick) {
  const buttons = options.map(({ value, text }) =>
    h(
      "button",
      {
        type: "button",
        class: "segment",
        "aria-pressed": String(value === current),
        onclick: (event) => {
          pickOne(buttons, event.currentTarget);
          onPick(value);
        },
      },
      text,
    ),
  );
  return h("div", { class: "segmented", role: "group", "aria-label": label }, buttons);
}

// One row of the Appearance menu: the name on the left, the buttons on the right.
// The hint, if any, shows when hovering the name.
function appearanceChoice(key, values, labelPrefix, helpKey = null) {
  return h(
    "div",
    { class: "appearance-row" },
    h("span", { class: "appearance-label", title: helpKey ? t(helpKey) : null }, t(`appearance_${key}`)),
    segmented(
      t(`appearance_${key}`),
      values.map((value) => ({ value, text: t(`${labelPrefix}_${value}`) })),
      state.appearance[key],
      (value) => setAppearance({ [key]: value }),
    ),
  );
}

// The rarely changed choices start folded; the menu remembers if they were opened.
const APPEARANCE_MORE_KEY = "appearanceMoreOpen";

function openAppearance() {
  const customInput = h("input", {
    type: "color",
    value: state.appearance.customAccent,
    "aria-label": t("accent_custom"),
  });
  const customSwatch = h(
    "label",
    {
      class: "swatch swatch-custom",
      title: t("accent_custom"),
      "aria-pressed": String(state.appearance.accent === CUSTOM_ACCENT),
    },
    icon("pipette", "icon small"),
    customInput,
  );
  const swatches = ACCENTS.map((accent) =>
    h("button", {
      type: "button",
      class: `swatch accent-${accent}`,
      title: t(`accent_${accent}`),
      "aria-label": t(`accent_${accent}`),
      "aria-pressed": String(accent === state.appearance.accent),
      onclick: (event) => {
        pickOne([...swatches, customSwatch], event.currentTarget);
        setAppearance({ accent });
      },
    }),
  );
  const pickCustom = () => {
    pickOne([...swatches, customSwatch], customSwatch);
    customSwatch.style.setProperty("--swatch", customInput.value);
    setAppearance({ accent: CUSTOM_ACCENT, customAccent: customInput.value.toLowerCase() });
  };
  customSwatch.style.setProperty("--swatch", state.appearance.customAccent);
  customInput.addEventListener("input", pickCustom);
  customInput.addEventListener("click", pickCustom);

  // Small tiles: a drawing of the style and its name. The longer description is the tooltip.
  const styleCards = unlockedStyles().map((value) => {
    const pro = PRO_STYLES.includes(value);
    const locked = pro && !proStylesUnlocked();
    return h(
      "button",
      {
        type: "button",
        class: `style-card style-${value}${STYLES.includes(value) ? "" : pro ? " style-pro" : " style-secret"}`,
        title: locked ? `${t(`styleAbout_${value}`)} ${t("styleProLocked")}` : t(`styleAbout_${value}`),
        "aria-pressed": String(value === state.appearance.style),
        "aria-disabled": locked ? "true" : null,
        onclick: (event) => {
          if (locked) {
            toast(t("styleProLocked"));
            return;
          }
          pickOne(styleCards, event.currentTarget);
          setAppearance({ style: value });
        },
      },
      h("span", { class: "style-sample", "aria-hidden": "true" }, h("span"), h("span"), h("span")),
      h("strong", {}, t(`style_${value}`), pro ? h("span", { class: "pro-badge mini" }, locked ? icon("lock", "icon small") : icon("sparkles", "icon small"), "Pro") : null),
    );
  });

  const more = h(
    "details",
    { class: "appearance-more", open: recall(APPEARANCE_MORE_KEY) === true },
    h("summary", {}, t("appearanceMore")),
    h(
      "div",
      { class: "appearance-rows" },
      appearanceChoice("density", DENSITIES, "density"),
      appearanceChoice("corners", CORNERS, "corners"),
      appearanceChoice("background", BACKGROUNDS, "background"),
      appearanceChoice("headers", HEADERS, "headers", "appearanceHeadersHelp"),
      appearanceChoice("motion", MOTIONS, "motion", "appearanceMotionHelp"),
    ),
  );
  more.addEventListener("toggle", () => remember(APPEARANCE_MORE_KEY, more.open));

  const dialog = h(
    "dialog",
    {
      class: "card appearance",
      "aria-label": t("appearanceTitle"),
      // The form fills the dialog, so a click on the dialog itself is a click on the backdrop.
      onclick: (event) => event.target === dialog && dialog.close(),
    },
    h(
      "form",
      { method: "dialog" },
      h(
        "div",
        { class: "appearance-top" },
        h("h2", {}, t("appearanceTitle")),
        h("button", { class: "ghost small icon-button", value: "close", "aria-label": t("appearanceClose"), title: t("appearanceClose") }, icon("x", "icon small")),
      ),
      h("div", { class: "style-cards", role: "group", "aria-label": t("appearanceStyle") }, styleCards),
      h(
        "div",
        { class: "appearance-rows" },
        appearanceChoice("theme", THEMES, "theme"),
        h(
          "div",
          { class: "appearance-row" },
          h("span", { class: "appearance-label" }, t("appearanceAccent")),
          h("div", { class: "swatches", role: "group", "aria-label": t("appearanceAccent") }, swatches, customSwatch),
        ),
        appearanceChoice("font", FONTS, "font"),
        appearanceChoice("textSize", TEXT_SIZES, "textSize"),
      ),
      more,
      h(
        "div",
        { class: "actions" },
        h(
          "button",
          {
            type: "button",
            class: "ghost",
            onclick: () => {
              setAppearance({ ...DEFAULT_APPEARANCE });
              dialog.close();
            },
          },
          t("appearanceReset"),
        ),
        h("button", { class: "primary", value: "done" }, t("done")),
      ),
    ),
  );
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

// --- Talking to the server -----------------------------------------------------

class ApiError extends Error {
  constructor(status, body) {
    super(body?.message ?? `Request failed (${status})`);
    this.status = status;
    this.body = body;
  }
}

async function api(path, { method = "GET", body } = {}) {
  // A developer's look at someone else's server never changes it (the server refuses too).
  if (method !== "GET" && state.guild?.devView && path.startsWith(`/api/guilds/${state.guild.guild.id}/`)) {
    throw new ApiError(403, { error: "dev-read-only", message: t("devReadOnly") });
  }
  const response = await fetch(path, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    translateApiMessage(data);
  }
  if (response.status === 401) {
    state.me = null;
    state.shell = null;
    renderChrome();
    showLogin();
    throw new ApiError(401, data);
  }
  if (!response.ok) {
    throw new ApiError(response.status, data);
  }
  if (method !== "GET") {
    noteGuildChange(path);
  }
  return data;
}

// An API error names its message by key ("api_ownerOnly", with values) next to
// the English text (src/dashboard/apiMessages.js): show it in the reader's
// language when these strings have it, otherwise keep the English.
function translateApiMessage(data) {
  if (data && typeof data.key === "string" && data.key.startsWith("api_") && Object.hasOwn(state.strings, data.key)) {
    const values = data.values && typeof data.values === "object" ? data.values : {};
    data.message = t(data.key, values);
  }
}

// Shows a friendly message for anything that went wrong, except a logged-out session.
function failed(error) {
  if (error instanceof ApiError && error.status === 401) {
    return;
  }
  const messages = { 403: t("errorForbidden"), 404: t("errorNotFound"), 429: t("errorTooFast") };
  const message = error instanceof ApiError && error.body?.message ? error.body.message : messages[error.status];
  // A server error carries a code that matches the dashboard's log line.
  const ref = error instanceof ApiError && typeof error.body?.ref === "string" ? error.body.ref : null;
  toast(message ?? (ref ? t("errorGenericRef", { ref }) : t("errorGeneric")), "error");
}

// --- Account -----------------------------------------------------------------

// The language menu. Changing it redraws everything in the new language.
function languageSelect() {
  return h(
    "select",
    {
      class: "language",
      "aria-label": t("language"),
      onchange: async (event) => {
        await loadLanguage(event.currentTarget.value);
        state.shell = null;
        renderChrome();
        route();
      },
    },
    Object.entries(LANGUAGES).map(([code, name]) => h("option", { value: code, selected: code === state.language }, name)),
  );
}

// The account button in the top bar and its menu: appearance, language, log out.
// Logged out, only the language menu is shown.
function renderAccount() {
  const account = document.getElementById("account");
  if (!state.me) {
    account.replaceChildren(
      languageSelect(),
      h(
        "button",
        { class: "icon-button", type: "button", "aria-label": t("appearanceTitle"), title: t("appearanceTitle"), onclick: openAppearance },
        icon("palette"),
      ),
      h("a", { class: "button ghost small topbar-login", href: "/auth/login" }, t("topLogin")),
    );
    return;
  }
  const { user } = state.me;
  const url = avatarUrl(user);
  const avatar = () =>
    url
      ? h("img", { class: "avatar", src: url, alt: "" })
      : h("span", { class: "avatar placeholder", "aria-hidden": "true" }, initials(user.username).slice(0, 2));
  const menu = h(
    "div",
    { class: "menu", role: "menu", hidden: true },
    h("div", { class: "menu-user" }, avatar(), h("strong", {}, user.username)),
    h("a", { class: "menu-item", role: "menuitem", href: "/servers" }, icon("layers"), t("allServers")),
    h("a", { class: "menu-item", role: "menuitem", href: "/pro" }, icon("sparkles"), t("proMenu")),
    state.me.developer ? h("a", { class: "menu-item", role: "menuitem", href: "/dev" }, icon("key"), t("devMenu")) : null,
    h("a", { class: "menu-item", role: "menuitem", href: "/" }, icon("home"), t("topHome")),
    h(
      "button",
      { class: "menu-item", type: "button", role: "menuitem", onclick: () => (closeMenus(), openAppearance()) },
      icon("palette"),
      t("appearanceTitle"),
    ),
    h("label", { class: "menu-item" }, icon("globe"), languageSelect()),
    h("button", { class: "menu-item danger-text", type: "button", role: "menuitem", onclick: logout }, icon("logout"), t("logout")),
  );
  const button = h(
    "button",
    {
      class: "account-button",
      type: "button",
      "aria-haspopup": "menu",
      "aria-expanded": "false",
      "aria-label": t("accountMenu"),
      onclick: (event) => {
        event.stopPropagation();
        const open = menu.hidden;
        closeMenus();
        menu.hidden = !open;
        button.setAttribute("aria-expanded", String(open));
      },
    },
    avatar(),
    h("span", { class: "account-name" }, user.username),
    icon("chevronDown", "icon small"),
  );
  account.replaceChildren(h("div", { class: "account" }, button, menu));
}

// Closes any open dropdown (account menu, server switcher).
function closeMenus() {
  document.querySelectorAll(".menu").forEach((menu) => (menu.hidden = true));
  document.querySelectorAll("[aria-haspopup][aria-expanded=true]").forEach((button) => button.setAttribute("aria-expanded", "false"));
}

// The top bar: the menu button (phones), the search button and the account.
function renderChrome() {
  applyAppearance();
  const toggle = document.getElementById("menuToggle");
  toggle.replaceChildren(icon("menu"));
  toggle.setAttribute("aria-label", t("menu"));
  const search = document.getElementById("searchButton");
  search.replaceChildren(icon("search"), h("span", { class: "search-label" }, t("searchButton")), h("kbd", {}, isMac() ? "⌘K" : "Ctrl K"));
  search.setAttribute("aria-label", t("searchButton"));
  search.hidden = !state.me;
  renderAccount();
}

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform ?? "");

async function logout() {
  await fetch("/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => {});
  state.me = null;
  state.cache = null;
  state.shell = null;
  renderChrome();
  navigate("/");
}

// Logged out: the landing page, or a plain login card for someone appealing a ban.
function showLogin() {
  const failedLogin = new URLSearchParams(location.search).get("login") === "failed";
  const appealing = APPEAL_PATH.test(location.pathname);
  if (!appealing) {
    showLanding(failedLogin);
    return;
  }
  rememberReturn(location.pathname);
  show(
    h(
      "section",
      { class: "login card" },
      h("div", { class: "login-art" }, h("img", { src: "/favicon.svg", alt: "", width: 72, height: 72 })),
      h("h1", {}, t("loginTitle")),
      h("p", { class: "muted" }, t(appealing ? "appealLoginIntro" : "loginIntro")),
      failedLogin ? h("p", { class: "error-text" }, t("loginFailed")) : null,
      h("a", { class: "button primary big", href: "/auth/login" }, t("loginButton")),
    ),
  );
}

// --- Landing page ----------------------------------------------------------------

// What the bot does, for the landing page: [icon, tone, string key, guide
// page]. The guide page is a topic id, or a part id for cards that cover
// several topics. tests/dashboardGuide.test.js checks every icon and guide
// page is a real one.
const LANDING_FEATURES = [
  ["gavel", "red", "landingModeration", "moderation"],
  ["shield", "amber", "landingAutomod", "automod"],
  ["shieldCheck", "purple", "landingProtection", "raid"],
  ["ticket", "cyan", "landingTickets", "tickets"],
  ["trophy", "green", "landingLeveling", "levels"],
  ["users", "pink", "landingCommunity", "community"],
  ["list", "blue", "landingLogs", "logs"],
  ["calendar", "accent", "landingMessages", "messages"],
  ["gift", "amber", "landingGiveaways", "giveaways"],
  ["tag", "purple", "landingTags", "tags"],
  ["volume", "cyan", "landingVoice", "voice"],
  ["bell", "pink", "landingTools", "reminders"],
];

// The three steps from invite to a working setup: [icon, string key].
const LANDING_STEPS = [
  ["plus", "landingStepAdd"],
  ["key", "landingStepLogin"],
  ["sliders", "landingStepSetup"],
];

const LANDING_FAQ = ["landingFaqNative", "landingFaqAccess", "landingFaqCommands", "landingFaqPermissions"];

// What Rabble stands for, in the strip under the numbers: [icon, tone, string key].
const LANDING_WHY = [
  ["gift", "green", "landingWhyFree"],
  ["sparkles", "accent", "landingWhyNative"],
  ["key", "amber", "landingWhyNoAdmin"],
  ["eyeOff", "pink", "landingWhyPrivacy"],
];

// Every permission the invite link asks for, grouped by what it's for:
// [icon, tone, string key, Discord permission names]. The invite asks for
// exactly these (tests/dashboardGuide.test.js checks the two match), never Administrator.
const LANDING_PERMISSIONS = [
  ["gavel", "red", "landingPermModeration", ["KickMembers", "BanMembers", "ModerateMembers", "ManageMessages", "ManageNicknames"]],
  ["users", "pink", "landingPermRoles", ["ManageRoles"]],
  ["hash", "blue", "landingPermChannels", ["ManageChannels"]],
  ["list", "amber", "landingPermLogs", ["ViewAuditLog", "ManageWebhooks"]],
  ["message", "accent", "landingPermMessages", ["ViewChannel", "SendMessages", "EmbedLinks", "AttachFiles", "ReadMessageHistory", "AddReactions"]],
  ["ticket", "cyan", "landingPermThreads", ["ManageThreads", "CreatePublicThreads", "CreatePrivateThreads", "SendMessagesInThreads"]],
  ["volume", "green", "landingPermVoice", ["Connect", "MoveMembers", "Speak"]],
  ["calendar", "purple", "landingPermEvents", ["ManageEvents", "CreateEvents"]],
  ["smile", "amber", "landingPermExpressions", ["CreateGuildExpressions"]],
];

// Big numbers shortened (12.4K), small ones in full.
const formatCount = (value) =>
  value === null || value === undefined
    ? "–"
    : new Intl.NumberFormat(state.language, value >= 10_000 ? { notation: "compact", maximumFractionDigits: 1 } : {}).format(value);

// A public count the server rounded down to the nearest 100: "12,300+".
// Under 100 it comes exact and shows as it is. Compact numbers ("12.3K+")
// round down too, so the page never claims more than there is.
const formatRoundedCount = (value) => {
  if (typeof value !== "number" || value < 100) {
    return formatCount(value);
  }
  const text = new Intl.NumberFormat(state.language, value >= 10_000 ? { notation: "compact", maximumFractionDigits: 1, roundingMode: "floor" } : {}).format(value);
  return `${text}+`;
};

// The public numbers, from /api/public/stats. No login needed, and a failure
// only hides the numbers.
// Several parts of a page ask at once (the numbers, the uptime bars, the top
// bar's status): they share one request, and an answer stays good for 10 s.
let publicStatsRequest = null;
function loadPublicStats() {
  if (!publicStatsRequest || Date.now() - publicStatsRequest.at > 10_000) {
    const request = fetch("/api/public/stats", { credentials: "same-origin" }).then((response) => {
      if (!response.ok) {
        throw new ApiError(response.status, {});
      }
      return response.json();
    });
    publicStatsRequest = { at: Date.now(), request };
    request.catch(() => {
      if (publicStatsRequest?.request === request) {
        publicStatsRequest = null;
      }
    });
  }
  return publicStatsRequest.request;
}

// 99.96 → "99.9%": rounded down, so the page never claims more uptime than there was.
const formatUptime = (percent) =>
  percent === null || percent === undefined
    ? "–"
    : new Intl.NumberFormat(state.language, { style: "percent", maximumFractionDigits: 1 }).format(Math.floor(percent * 10) / 1000);

// Runs `run` once, the first time `element` scrolls into view. Without
// IntersectionObserver (or with less motion asked for) it runs at once.
function whenSeen(element, run, { threshold = 0.2 } = {}) {
  if (reducedMotion() || typeof IntersectionObserver !== "function") {
    run();
    return;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        run();
      }
    },
    { threshold },
  );
  observer.observe(element);
}

// Fades and lifts the landing page's blocks in as they scroll into view.
// Each element carries .reveal; --reveal-delay staggers cards in a grid.
// The CSS only hides them under .landing.motion, which is set only when
// motion is allowed, so nothing stays hidden if this never runs.
function revealOnScroll(root) {
  const items = root.querySelectorAll(".reveal");
  if (reducedMotion() || typeof IntersectionObserver !== "function") {
    return;
  }
  root.classList.add("motion");
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("seen");
          observer.unobserve(entry.target);
        }
      }
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
  );
  for (const item of items) {
    observer.observe(item);
  }
}

// Counts a number up from zero when it first scrolls into view, unless the
// person asked for less motion. `format` turns the number into its text.
function countUp(element, value, format) {
  element.textContent = format(value);
  if (typeof value !== "number" || value <= 0 || reducedMotion()) {
    return;
  }
  element.textContent = format(0);
  whenSeen(element, () => {
    const started = performance.now();
    const step = (now) => {
      const progress = Math.min(1, (now - started) / 1100);
      // Ease out, so it slows into the real number.
      const shown = value * (1 - (1 - progress) ** 3);
      element.textContent = format(progress < 1 ? (Number.isInteger(value) ? Math.floor(shown) : shown) : value);
      if (progress < 1) {
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
  });
}

function landingStat(iconName, tone, value, label, format = formatCount) {
  const number = h("strong", {});
  countUp(number, value, format);
  return h("div", { class: `landing-stat tone-${tone}` }, iconChip(iconName, tone, "sm"), number, h("span", {}, label));
}

// Each strip's details panel gets its own id (a page can show two strips).
let uptimePanels = 0;

// How a day's bar is colored: [class, tone].
const uptimeLevel = (percent) =>
  percent === null ? "none" : percent >= 99 ? "up" : percent >= 95 ? "dip" : "down";

// One bar a day for the last 30 days, oldest first, like a status page. Each
// bar is a button: choosing a day opens its uptime and the incidents that
// touched it under the bars (uptimeDays.js). Left and right move between
// days, so the row is one stop for the Tab key. The chosen day is remembered
// while the page stays open, since these numbers redraw every minute.
let uptimeChosenDay = null;
function landingUptimeStrip(stats) {
  const days = stats.uptime?.days ?? [];
  const starts = barDays(days.length);
  const dateFormat = new Intl.DateTimeFormat(state.language, { month: "short", day: "numeric", timeZone: "UTC" });
  const longDate = new Intl.DateTimeFormat(state.language, { dateStyle: "full", timeZone: "UTC" });
  const panel = h("div", { class: "uptime-day", role: "region", "aria-live": "polite", hidden: true });
  panel.id = `uptimeDay${(uptimePanels += 1)}`;
  const percentText = (percent) => (percent === null ? t("landingNoData") : formatUptime(percent));

  const showDay = async (index) => {
    const percent = days[index];
    const head = h(
      "div",
      { class: "uptime-day-head" },
      h("strong", {}, longDate.format(starts[index])),
      h("span", { class: `badge ${{ up: "badge-green", dip: "badge-amber", down: "badge-red", none: "" }[uptimeLevel(percent)]}` }, percent === null ? t("landingNoData") : t("landingUptimeBadge", { percent: formatUptime(percent) })),
      h("button", { class: "icon-button uptime-day-close", type: "button", "aria-label": t("uptimeDayClose"), onclick: () => choose(index) }, icon("x", "icon small")),
    );
    const list = h("div", { class: "uptime-day-incidents" }, h("p", { class: "muted" }, t("loading")));
    panel.replaceChildren(head, list);
    panel.hidden = false;
    // The strip under the top bar has usually loaded them already.
    incidentStripData ??= await loadIncidents();
    if (uptimeChosenDay !== starts[index] || !panel.isConnected) {
      return;
    }
    const found = incidentsOnDay(incidentStripData, starts[index]);
    list.replaceChildren(
      ...(found.length === 0
        ? [h("p", { class: "muted" }, t(incidentStripData ? (percent === null ? "uptimeDayNoData" : "uptimeDayNoIncidents") : "uptimeDayUnknown"))]
        : found.map((incident) =>
            h(
              "a",
              { class: `uptime-day-incident tone-${INCIDENT_TONES[incident.status]}`, href: `/status#incident-${incident.id}` },
              h("span", { class: "incident-head" }, h("strong", {}, incidentTitle(incident)), incidentBadge(incident.status)),
              h("span", { class: "muted" }, incidentWhen(incident)),
              incident.cause ? h("span", { class: "uptime-day-cause" }, incident.cause) : null,
              h("span", { class: "incident-strip-more" }, t("incidentSeeTimeline")),
            ),
          )),
    );
  };

  function choose(index) {
    const open = uptimeChosenDay !== starts[index];
    uptimeChosenDay = open ? starts[index] : null;
    bars.forEach((bar, at) => {
      bar.setAttribute("aria-expanded", String(open && at === index));
      bar.classList.toggle("chosen", open && at === index);
    });
    if (open) {
      showDay(index);
    } else {
      panel.hidden = true;
      panel.replaceChildren();
    }
  }

  const bars = days.map((percent, index) => {
    const label = t("landingDayUptime", { date: dateFormat.format(starts[index]), percent: percentText(percent) });
    return h("button", {
      class: `uptime-bar ${uptimeLevel(percent)}`,
      type: "button",
      title: label,
      "aria-label": label,
      "aria-expanded": "false",
      "aria-controls": panel.id,
      // One Tab stop for the row: the chosen day, else today.
      tabIndex: (uptimeChosenDay === null ? index === days.length - 1 : starts[index] === uptimeChosenDay) ? 0 : -1,
      onclick: () => choose(index),
      onkeydown: (event) => {
        const next = barForKey(event.key, index, bars.length, { rtl: document.documentElement.dir === "rtl" });
        if (next === null) {
          return;
        }
        event.preventDefault();
        bars.forEach((bar, at) => (bar.tabIndex = at === next ? 0 : -1));
        bars[next].focus();
      },
    });
  });
  // Redrawn with a day still chosen: open it again.
  const kept = starts.indexOf(uptimeChosenDay);
  if (kept !== -1 && bars[kept]) {
    bars[kept].setAttribute("aria-expanded", "true");
    bars[kept].classList.add("chosen");
    showDay(kept);
  }
  const live = stats.online
    ? [
        stats.upSince ? t("landingUpFor", { time: formatDuration(Date.now() - stats.upSince) }) : t("landingOnline"),
        stats.ping === null || stats.ping === undefined ? null : t("landingPing", { ms: formatNumber(stats.ping) }),
      ]
    : [t("landingOffline")];
  return h(
    "div",
    { class: "landing-uptime" },
    h(
      "div",
      { class: "landing-uptime-head" },
      h("strong", {}, t("landingUptimeDays")),
      h("span", { class: `landing-uptime-live ${stats.online ? "on" : "off"}` }, live.filter(Boolean).join(" · ")),
    ),
    h("div", { class: "uptime-bars", role: "group", "aria-label": t("landingUptimeDays") }, bars),
    h(
      "div",
      { class: "landing-uptime-scale" },
      h("span", {}, t("landingDaysAgo", { count: formatNumber(days.length) })),
      h("span", { class: "uptime-hint" }, t("uptimeDayHint")),
      h("span", {}, t("landingToday")),
    ),
    panel,
  );
}

// The numbers band under the hero, filled in once the numbers arrive.
function landingStats(stats) {
  const uptime = stats.uptime?.percent ?? null;
  return [
    landingStat("layers", "accent", stats.servers, t("landingServers")),
    landingStat("users", "pink", stats.members, t("landingMembers"), formatRoundedCount),
    landingStat("zap", "amber", stats.commandsRun, t("landingCommands"), formatRoundedCount),
    landingStat("gavel", "red", stats.cases, t("landingCases"), formatRoundedCount),
    landingStat("ticket", "cyan", stats.tickets, t("landingTickets_title"), formatRoundedCount),
    landingStat("activity", stats.online ? "green" : "gray", uptime, t("landingUptimeShort"), formatUptime),
    landingUptimeStrip(stats),
  ];
}

// The bot's online dot in the hero.
function landingStatus(stats) {
  return h(
    "span",
    { class: `landing-status ${stats.online ? "on" : "off"}` },
    stats.online && stats.upSince ? t("landingUpFor", { time: formatDuration(Date.now() - stats.upSince) }) : t(stats.online ? "landingOnline" : "landingOffline"),
    stats.uptime?.percent === null || stats.uptime?.percent === undefined
      ? null
      : h("span", { class: "landing-status-uptime" }, t("landingUptimeBadge", { percent: formatUptime(stats.uptime.percent) })),
  );
}

// A made-up Discord message from the bot, for the hero's chat window. They
// pop in one after another (--reveal-delay), like a chat filling up.
function landingDemo(index, tone, iconName, title, text) {
  return h(
    "div",
    { class: `landing-demo tone-${tone}`, style: `--reveal-delay: ${0.35 + index * 0.55}s` },
    h("img", { src: "/favicon.svg", alt: "", width: 36, height: 36 }),
    h(
      "div",
      {},
      h("span", { class: "landing-demo-name" }, "Rabble", h("span", { class: "landing-demo-bot" }, t("landingBot"))),
      h("div", { class: "landing-demo-embed" }, h("strong", {}, icon(iconName), title), h("span", {}, text)),
    ),
  );
}

// The colors the background butterflies are painted in (Rabble's violet,
// pink and gold, like the logo).
const LANDING_FLY_COLORS = [
  ["#7c5cff", "#d9469f"],
  ["#d9469f", "#ffd166"],
  ["#a78bfa", "#f472b6"],
  ["#ff8fcf", "#7c5cff"],
  ["#60a5fa", "#a78bfa"],
  ["#ffd166", "#d9469f"],
];

// A few butterflies drifting about, for the page background and the closing
// band. Pure decoration: hidden from screen readers, never clickable, and
// still when the person asked for less motion (the CSS stops them).
function landingButterflies(count, className) {
  return Array.from({ length: count }, (_, index) => {
    const [a, b] = LANDING_FLY_COLORS[index % LANDING_FLY_COLORS.length];
    const wrap = h("span", { class: `${className} ${className}-${index + 1}`, "aria-hidden": "true" }, butterfly());
    wrap.style.setProperty("--fly-a", a);
    wrap.style.setProperty("--fly-b", b);
    return wrap;
  });
}

// The page's background: slow drifting color clouds, a faint dot grid and a
// few butterflies. Fixed behind everything, so it doesn't add to the layout.
function landingBackground() {
  return h(
    "div",
    { class: "landing-bg", "aria-hidden": "true" },
    h("span", { class: "landing-aurora landing-aurora-1" }),
    h("span", { class: "landing-aurora landing-aurora-2" }),
    h("span", { class: "landing-aurora landing-aurora-3" }),
    h("span", { class: "landing-dots" }),
    ...landingButterflies(6, "landing-bg-fly"),
  );
}

// A section of the landing page with its heading. The id lets the top bar jump to it.
function landingSection(id, title, intro, ...children) {
  return h(
    "section",
    { class: "landing-section", id: `landing-${id}`, "aria-labelledby": `landing-${id}-title` },
    h("div", { class: "landing-section-head reveal" }, h("h2", { id: `landing-${id}-title` }, title), intro ? h("p", { class: "landing-intro" }, intro) : null),
    ...children,
  );
}

// Limits the landing page's Pro section shows, free -> Pro.
const LANDING_PRO_LIMITS = ["feeds", "tags", "ticketPanels", "colorRoles", "quotes", "playlists"];

// The landing page's Free and Pro section: every feature is free, Pro raises
// how much a server can keep, for a small price.
function landingPricing(stagger) {
  const money = (period) => formatMoney(PRO_PRICES[period].amount, PRO_PRICES[period].currency);
  const saving = yearlySaving(PRO_PRICES);
  const proHref = "/pro";
  const compareHref = "/pro?section=compare";
  const list = (keys) => h("ul", { class: "landing-plan-list" }, keys.map(([key, values]) => h("li", {}, icon("check"), t(key, values))));
  return landingSection(
    "pricing",
    t("landingPricingTitle"),
    t("landingPricingIntro"),
    h(
      "div",
      { class: "landing-plans" },
      h(
        "article",
        { class: "landing-plan reveal", style: stagger(0) },
        h("h3", {}, t("planCompareFree")),
        h("p", { class: "landing-plan-price" }, h("strong", {}, formatMoney(0, PRO_PRICES.month.currency)), h("span", {}, t("landingPlanForever"))),
        h("p", { class: "landing-plan-for" }, t("landingPlanFreeFor")),
        list([["landingPlanFree1"], ["landingPlanFree2"], ["landingPlanFree3"], ["landingPlanFree4"]]),
      ),
      h(
        "article",
        { class: "landing-plan pro reveal", style: stagger(1) },
        ...landingButterflies(2, "landing-plan-fly"),
        h("h3", {}, "Rabble ", proBadge()),
        h("p", { class: "landing-plan-price" }, h("strong", {}, money("month")), h("span", {}, t("proPerMonth"))),
        h("p", { class: "landing-plan-for" }, t("landingPlanYearly", { price: money("year"), percent: saving })),
        list([["landingPlanPro1"], ["landingPlanPro2", { count: 3 }], ["landingPlanPro3"], ["landingPlanPro4", { days: 7 }]]),
        h(
          "div",
          { class: "landing-plan-limits" },
          LANDING_PRO_LIMITS.map((key) =>
            h(
              "span",
              {},
              h("span", { class: "muted" }, PLAN_LIMITS[key].label.replace(/ \(.*\)$/, "")),
              h("span", {}, formatNumber(PLAN_LIMITS[key].free), " → ", h("strong", {}, formatNumber(PLAN_LIMITS[key].pro))),
            ),
          ),
        ),
        h(
          "div",
          { class: "landing-actions" },
          h("a", { class: "button primary big", href: proHref }, icon("sparkles"), t("landingGetPro")),
          h("a", { class: "button ghost big", href: compareHref }, icon("list"), t("planCompare")),
        ),
      ),
    ),
    h("p", { class: "landing-plan-note reveal" }, t("landingPricingNote")),
  );
}

// --- Partners: communities that fly with Rabble (partners.js). ------------
// The home page shows a compact card per partner; /partners shows the full
// card with every link and how to become one.
const PARTNER_LINK_ICONS = { website: "globe", discord: "message", twitch: "tv", youtube: "play", tiktok: "music" };

// "2026-12" as "December 2026" in the reader's language.
const partnerSince = (since) => {
  const [year, month] = since.split("-").map(Number);
  return new Intl.DateTimeFormat(state.language, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
};

function partnerCard(partner, { full = false, style } = {}) {
  const [main, ...more] = partner.links;
  const linkButton = (link, className) =>
    h(
      "a",
      { class: className, href: link.url, target: "_blank", rel: "noopener", dir: "auto" },
      icon(PARTNER_LINK_ICONS[link.kind] ?? "external", "icon small"),
      t(`partnerLink_${link.kind}`),
    );
  return h(
    "article",
    { class: `partner-card tone-${partner.tone} reveal${full ? " full" : ""}`, id: full ? `partner-${partner.id}` : null, style },
    h(
      "div",
      { class: "partner-head" },
      h("img", { class: "partner-logo", src: partner.logo, alt: "", width: 64, height: 64, loading: "lazy", decoding: "async" }),
      h(
        "div",
        { class: "partner-name" },
        h("h3", { dir: "auto" }, partner.name),
        partner.by ? h("span", { class: "muted", dir: "auto" }, t("partnerBy", { name: partner.by })) : null,
      ),
    ),
    h("p", { class: "partner-tagline" }, t(`partner_${partner.id}_tagline`)),
    full ? h("p", { class: "partner-text" }, t(`partner_${partner.id}_text`)) : null,
    h(
      "div",
      { class: "partner-links" },
      linkButton(main, "button primary small"),
      ...(full ? more : more.slice(0, 1)).map((link) => linkButton(link, "button ghost small")),
    ),
    full ? h("p", { class: "partner-since muted" }, t("partnerSince", { date: partnerSince(partner.since) })) : null,
  );
}

// The home page's partners section. Nothing shows while there are none.
function landingPartners(stagger) {
  if (!PARTNERS.length) {
    return null;
  }
  return landingSection(
    "partners",
    t("landingPartnersTitle"),
    t("landingPartnersIntro"),
    h("div", { class: "partner-grid" }, PARTNERS.map((partner, index) => partnerCard(partner, { style: stagger(index) }))),
    h(
      "p",
      { class: "landing-partners-more reveal" },
      h("a", { class: "button ghost", href: "/partners" }, icon("handshake"), t("landingPartnersAll")),
    ),
  );
}

// Where "Become a partner" goes: PARTNER_APPLY_URL, else the contact address,
// sent with the public stats. Null hides the button and keeps the text.
function partnerApplyLink(stats) {
  const url = stats?.partnerApply;
  return typeof url === "string" && /^(https:\/\/|mailto:)/.test(url) ? url : null;
}

// /partners: every partner in full, then how to become one.
async function showPartners() {
  await loadMeQuietly();
  const applyButton = h("a", { class: "button primary", href: "/", hidden: true, rel: "noopener" }, icon("send"), t("partnersApply"));
  const page = h(
    "div",
    { class: "public-page partners-page" },
    publicBar(),
    h("h1", {}, t("partnersTitle")),
    h("p", { class: "landing-intro" }, t("partnersIntro")),
    PARTNERS.length
      ? h("div", { class: "partner-grid full" }, PARTNERS.map((partner) => partnerCard(partner, { full: true })))
      : h("p", { class: "muted empty" }, t("partnersEmpty")),
    h(
      "section",
      { class: "card partners-join tone-purple", "aria-labelledby": "partners-join-title" },
      iconChip("handshake", "purple", "lg"),
      h(
        "div",
        {},
        h("h2", { id: "partners-join-title" }, t("partnersJoinTitle")),
        h("p", {}, t("partnersJoinText")),
        h("ul", { class: "landing-plan-list" }, ["partnersPerkListed", "partnersPerkRole", "partnersPerkTeam"].map((key) => h("li", {}, icon("check"), t(key)))),
        h("div", { class: "landing-actions" }, applyButton),
      ),
    ),
    siteFooter(),
  );
  show(page);
  // The cards fade in on the home page; here they're simply there.
  page.querySelectorAll(".reveal").forEach((element) => element.classList.remove("reveal"));
  const link = partnerApplyLink(await loadPublicStats().catch(() => null));
  if (link) {
    applyButton.href = link;
    if (link.startsWith("https://")) {
      applyButton.target = "_blank";
    }
    applyButton.hidden = false;
  }
}

// Jumps to a section without touching the URL hash, which is the router's.
const landingJump = (id, label) =>
  h(
    "button",
    {
      type: "button",
      class: "link-button",
      onclick: () => document.getElementById(`landing-${id}`)?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" }),
    },
    label,
  );

// A feature card's page in the public guide: a topic, or a whole part (the
// guide opens either from ?topic=). The landing page doesn't load the guide, so
// tests/dashboardGuide.test.js checks every id is real.
const landingGuideHref = (id) => guideLink(null, id);

// The public stats, fetched once per page load for the footer.
let footerStats = null;

// The footer on every public page: the landing page, the guide, status and
// the changelog. "Support server" (/discord) shows once the public stats say
// it leads somewhere.
function siteFooter() {
  const supportLink = h("a", { href: "/discord", hidden: true, rel: "noopener" }, t("footerSupportServer"));
  // Shown once the stats say /vote leads somewhere (VOTE_URL).
  const voteLink = h("a", { href: "/vote", hidden: true, rel: "noopener" }, t("footerVote"));
  footerStats ??= loadPublicStats().catch(() => null);
  footerStats.then((stats) => {
    supportLink.hidden = !stats?.supportServer;
    voteLink.hidden = !stats?.voteLink;
  });
  const column = (title, ...links) => h("div", { class: "site-footer-column" }, h("h3", {}, title), ...links);
  return h(
    "footer",
    { class: "landing-footer site-footer" },
    h(
      "div",
      { class: "site-footer-about" },
      h("span", { class: "landing-footer-brand" }, h("img", { src: "/favicon.svg", alt: "", width: 24, height: 24 }), "Rabble"),
      h("p", {}, t("footerAbout")),
    ),
    h(
      "nav",
      { class: "site-footer-columns", "aria-label": t("footerNav") },
      column(
        t("footerProduct"),
        h("a", { href: "/" }, t("topHome")),
        h("a", { href: state.me ? "/servers" : "/auth/login" }, t("landingDashboard")),
        h("a", { href: "/changelog" }, t("navChangelog")),
        h("a", { href: "/partners" }, t("navPartners")),
        voteLink,
      ),
      column(
        t("footerHelp"),
        h("a", { href: "/guide" }, t("page_guide")),
        h("a", { href: "/pro" }, t("footerPricing")),
        h("a", { href: "/status" }, t("navStatus")),
        supportLink,
      ),
      column(t("footerLegal"), h("a", { href: "/terms" }, t("landingTerms")), h("a", { href: "/privacy" }, t("landingPrivacy"))),
    ),
  );
}

// A small top bar for the public pages that aren't the landing page.
function publicBar() {
  return h(
    "div",
    { class: "public-guide-bar" },
    h("a", { class: "button ghost small", href: "/" }, icon("chevronLeft", "icon small"), t("guideBackHome")),
    h("a", { class: "button ghost small", href: state.me ? "/servers" : "/auth/login" }, icon("home", "icon small"), t("landingDashboard")),
  );
}

// --- Incidents -------------------------------------------------------------------

// An incident is an outage or a problem, why it happened and its timeline
// (src/stats/incidents.js). /status shows them in full; a strip under the top
// bar says on every page that one is open; developers write them on
// /dev/incidents.
const INCIDENT_STAGES = ["investigating", "identified", "fixing", "monitoring", "resolved"];
const INCIDENT_TONES = { investigating: "red", identified: "amber", fixing: "amber", monitoring: "cyan", resolved: "green" };
const INCIDENT_AUTO_KEYS = { detected: "incidentAutoDetected", "down-again": "incidentAutoDownAgain", back: "incidentAutoBack", stable: "incidentAutoStable" };
// The strip asks again this often while a page is open.
const INCIDENT_REFRESH_MS = 60 * 1000;

const incidentStageName = (status) => t(`incidentStage_${status}`);
// An outage the system opened has no title until a developer gives it one.
const incidentTitle = (incident) => incident.title || t("incidentAutoTitle");
// An automatic update has no words of its own: the page writes them.
const incidentUpdateText = (update) => update.note || t(INCIDENT_AUTO_KEYS[update.auto] ?? "incidentAutoDetected");
const incidentBadge = (status) => h("span", { class: `badge badge-${INCIDENT_TONES[status] ?? "amber"}` }, incidentStageName(status));

// Open incidents and the recent ones, or null when they can't be read.
async function loadIncidents() {
  try {
    const response = await fetch("/api/public/incidents", { credentials: "same-origin" });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

// The stages in order, each with when the incident reached it. A stage it
// passed without an update (an outage that mended before anyone wrote) is dimmed.
function incidentSteps(incident) {
  const current = INCIDENT_STAGES.indexOf(incident.status);
  return h(
    "ol",
    { class: "incident-steps", "aria-label": t("incidentStepsLabel") },
    INCIDENT_STAGES.map((stage, index) => {
      const reached = incident.updates.find((update) => update.status === stage);
      const place = index === current ? "current" : index < current ? (reached ? "done" : "skipped") : "todo";
      return h(
        "li",
        { class: `incident-step ${place} tone-${INCIDENT_TONES[stage]}`, "aria-current": index === current ? "step" : null },
        h("span", { class: "incident-step-dot", "aria-hidden": "true" }, place === "done" || (place === "current" && stage === "resolved") ? icon("check", "icon small") : null),
        h("strong", {}, incidentStageName(stage)),
        h("time", { class: "muted" }, reached && place !== "todo" ? formatDate(reached.at) : "–"),
      );
    }),
  );
}

// Why it happened. Until someone has written it, the page says so.
function incidentCause(incident) {
  return h(
    "div",
    { class: "incident-cause" },
    h("strong", {}, t("incidentCauseTitle")),
    incident.cause ? h("p", {}, incident.cause) : h("p", { class: "muted" }, t(incident.status === "resolved" ? "incidentCausePending" : "incidentCauseLooking")),
  );
}

// Every update, newest first.
function incidentTimeline(incident) {
  return h(
    "ol",
    { class: "incident-timeline", "aria-label": t("incidentTimelineLabel") },
    [...incident.updates].reverse().map((update) =>
      h("li", {}, h("div", { class: "incident-update-head" }, incidentBadge(update.status), h("time", { class: "muted" }, formatDate(update.at))), h("p", {}, incidentUpdateText(update))),
    ),
  );
}

const incidentWhen = (incident) =>
  incident.resolvedAt
    ? t("incidentLasted", { date: formatDate(incident.startedAt), time: formatDuration(Math.max(60_000, incident.resolvedAt - incident.startedAt)) })
    : t("incidentSince", { date: formatDate(incident.startedAt) });

function incidentBody(incident) {
  return [incidentSteps(incident), incidentCause(incident), incidentTimeline(incident)];
}

// An open incident on /status, in full.
function incidentCard(incident) {
  return h(
    "section",
    { class: `card incident-card tone-${INCIDENT_TONES[incident.status]}`, id: `incident-${incident.id}` },
    h("div", { class: "incident-head" }, h("h2", {}, incidentTitle(incident)), incidentBadge(incident.status)),
    h("p", { class: "muted incident-when" }, incidentWhen(incident)),
    ...incidentBody(incident),
  );
}

// The incidents that are over, each folded to one line.
function incidentHistory(data) {
  return h(
    "section",
    { class: "card incident-history" },
    h("h2", {}, t("incidentHistoryTitle")),
    h("p", { class: "help" }, t("incidentHistoryHelp", { days: formatNumber(data.historyDays) })),
    data.past.length === 0
      ? h("p", { class: "muted empty" }, t("incidentHistoryEmpty", { days: formatNumber(data.historyDays) }))
      : data.past.map((incident) =>
          h(
            "details",
            { class: "incident-past", id: `incident-${incident.id}` },
            h("summary", {}, h("strong", {}, incidentTitle(incident)), h("span", { class: "muted" }, incidentWhen(incident)), incidentBadge(incident.status)),
            ...incidentBody(incident),
          ),
        ),
  );
}

// The strip under the top bar on every page but /status, while an incident is open.
let incidentStrip;
let incidentStripTimer;
let incidentStripData = null;
function drawIncidentStrip() {
  const incident = location.pathname === "/status" ? null : incidentStripData?.active?.[0];
  if (!incident) {
    incidentStrip?.remove();
    incidentStrip = null;
    return;
  }
  const latest = incident.updates.at(-1);
  const strip = h(
    "a",
    { class: `incident-strip tone-${INCIDENT_TONES[incident.status]}`, href: "/status", role: "status" },
    icon(incident.status === "monitoring" ? "eye" : "alert", "icon small"),
    h("strong", {}, incidentTitle(incident)),
    incidentBadge(incident.status),
    latest ? h("span", { class: "incident-strip-text" }, incidentUpdateText(latest)) : null,
    h("span", { class: "incident-strip-more" }, t("incidentSeeTimeline")),
  );
  if (incidentStrip) {
    incidentStrip.replaceWith(strip);
  } else {
    main.before(strip);
  }
  incidentStrip = strip;
}
async function refreshIncidentStrip() {
  clearTimeout(incidentStripTimer);
  if (!document.hidden) {
    incidentStripData = (await loadIncidents()) ?? incidentStripData;
    drawIncidentStrip();
  }
  incidentStripTimer = setTimeout(refreshIncidentStrip, INCIDENT_REFRESH_MS);
}

// /status: is the bot up, its ping and the last 30 days. Refreshes every
// minute while it's open.
const STATUS_REFRESH_MS = 60 * 1000;
async function showStatus() {
  await loadMeQuietly();
  const body = h("div", { class: "status-body", "aria-busy": "true" }, h("span", { class: "sk sk-stat" }));
  const page = h(
    "div",
    { class: "public-page status-page" },
    publicBar(),
    h("h1", {}, t("statusTitle")),
    h("p", { class: "landing-intro" }, t("statusIntro")),
    body,
    siteFooter(),
  );
  show(page);
  let jumped = false;
  const refresh = async () => {
    if (!page.isConnected) {
      return;
    }
    let data;
    let incidents;
    try {
      [data, incidents] = await Promise.all([loadPublicStats(), loadIncidents()]);
    } catch {
      body.replaceChildren(h("div", { class: "status-banner down" }, icon("alert"), t("statusUnknown")));
      return;
    }
    body.removeAttribute("aria-busy");
    // Kept open across the minute's redraw: the past incidents someone unfolded.
    const unfolded = new Set([...body.querySelectorAll(".incident-past[open]")].map((element) => element.id));
    body.replaceChildren(...statusContent(data, incidents));
    unfolded.forEach((id) => document.getElementById(id)?.setAttribute("open", ""));
    // A link to one incident (/status#incident-12, from a day's uptime bar): unfold it and go there, once.
    const linked = !jumped && /^#incident-\d+$/.test(location.hash) ? document.getElementById(location.hash.slice(1)) : null;
    jumped = true;
    if (linked) {
      linked.setAttribute("open", "");
      linked.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
    }
    setTimeout(refresh, STATUS_REFRESH_MS);
  };
  await refresh();
}

// `incidents` is what /api/public/incidents gave, or null when it couldn't be read.
function statusContent(data, incidents = null) {
  const open = incidents?.active ?? [];
  const checked = new Intl.DateTimeFormat(state.language, { timeStyle: "short" }).format(new Date());
  const component = (name, ok, detail) =>
    h(
      "div",
      { class: `status-component ${ok ? "up" : "down"}` },
      h("span", { class: "status-dot", "aria-hidden": "true" }),
      h("strong", {}, name),
      h("span", { class: "muted" }, detail),
      h("span", { class: `badge ${ok ? "badge-green" : "badge-red"}` }, t(ok ? "statusWorking" : "statusDown")),
    );
  const botDetail = data.online
    ? [data.upSince ? t("landingUpFor", { time: formatDuration(Date.now() - data.upSince) }) : null, data.ping === null || data.ping === undefined ? null : t("landingPing", { ms: formatNumber(data.ping) })]
        .filter(Boolean)
        .join(" · ")
    : t("landingOffline");
  const monitorUrl = `${location.origin}/healthz/bot`;
  return [
    h(
      "div",
      { class: `status-banner ${!data.online ? "down" : open.length > 0 ? "warn" : "up"}`, role: "status" },
      icon(data.online && open.length === 0 ? "check" : "alert"),
      h("strong", {}, t(!data.online ? "statusBotDown" : open.length > 0 ? "statusIncidentOpen" : "statusAllGood")),
      h("span", { class: "muted" }, t("statusChecked", { time: checked })),
    ),
    ...open.map(incidentCard),
    h(
      "div",
      { class: "card status-components" },
      component(t("statusBot"), data.online, botDetail),
      component(t("statusDashboard"), true, t("statusDashboardOk")),
      component(t("statusCommands"), data.online, t("statusCommandsRun", { count: formatRoundedCount(data.commandsRun) })),
    ),
    h(
      "div",
      { class: "card status-uptime" },
      data.uptime?.percent === null || data.uptime?.percent === undefined
        ? null
        : h("p", { class: "status-uptime-total" }, h("strong", {}, formatUptime(data.uptime.percent)), " ", t("landingUptimeShort")),
      landingUptimeStrip(data),
    ),
    incidents ? incidentHistory(incidents) : null,
    h(
      "div",
      { class: "card status-monitor" },
      h("h2", {}, t("statusMonitorTitle")),
      h("p", {}, t("statusMonitorText")),
      h("code", { dir: "ltr" }, monitorUrl),
    ),
  ].filter(Boolean);
}

// /changelog: every release since 1.0.0, newest first. The versions live in
// public/changelog.js, in English like the guide. The newest few are open;
// older ones fold into one line each (their first item) so the page stays
// short on phones, and "Show all" opens them for reading straight through.
// Each version groups its items under Added, Changed, Fixed and Security.
const CHANGELOG_OPEN = 3;
async function showChangelog() {
  // changelog.js only matters here, so it loads with the page.
  const [, { CHANGELOG }] = await Promise.all([loadMeQuietly(), import("./changelog.js")]);
  usePageContent({ changelog: CHANGELOG });
  const dateFormat = new Intl.DateTimeFormat(state.language, { dateStyle: "long", timeZone: "UTC" });
  const anchor = (version) => `v${version}`;
  // A same-page #link would fire popstate and re-render the page, so the
  // version tag moves the address and scrolls by itself.
  const goTo = (event, version) => {
    event.preventDefault();
    history.replaceState(null, "", `${location.pathname}${location.search}#${anchor(version)}`);
    document.getElementById(anchor(version))?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const head = (entry) =>
    h(
      "div",
      { class: "changelog-head" },
      h("a", { class: "changelog-tag", href: `#${anchor(entry.version)}`, dir: "ltr", "aria-label": t("changelogVersion", { version: entry.version }), onclick: (event) => goTo(event, entry.version) }, `v${entry.version}`),
      h("time", { datetime: entry.date, class: "muted" }, dateFormat.format(new Date(`${entry.date}T00:00:00Z`))),
    );
  const body = (entry) =>
    entry.changes.map((change) => h("section", { class: "changelog-change" }, h("h3", {}, change.title), h("ul", {}, change.items.map((item) => h("li", {}, item)))));
  const versions = CHANGELOG.map((entry, index) =>
    index < CHANGELOG_OPEN
      ? h("li", { class: "card changelog-entry", id: anchor(entry.version) }, h("h2", {}, head(entry)), body(entry))
      : h(
          "li",
          { id: anchor(entry.version) },
          h(
            "details",
            { class: "card changelog-entry" },
            h("summary", {}, h("h2", {}, head(entry)), h("span", { class: "changelog-titles muted" }, entry.changes[0].items[0])),
            body(entry),
          ),
        ),
  );
  const showAll = h(
    "button",
    { class: "button ghost small", type: "button", onclick: () => {
      for (const details of document.querySelectorAll(".changelog details")) {
        details.open = true;
      }
      showAll.hidden = true;
    } },
    t("changelogShowAll", { count: CHANGELOG.length }),
  );
  show(
    h(
      "div",
      { class: "public-page changelog-page" },
      publicBar(),
      h("h1", {}, t("navChangelog")),
      h("p", { class: "landing-intro" }, t("changelogIntro")),
      h("ol", { class: "changelog" }, versions.slice(0, CHANGELOG_OPEN)),
      versions.length > CHANGELOG_OPEN
        ? h("div", { class: "changelog-older-head" }, h("h2", {}, t("changelogOlder")), showAll)
        : null,
      h("ol", { class: "changelog" }, versions.slice(CHANGELOG_OPEN)),
      siteFooter(),
    ),
  );
  // /changelog#v2.4.0 opens and shows that version.
  const linked = location.hash.length > 1 ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
  if (linked?.closest(".changelog")) {
    const details = linked.querySelector("details");
    if (details) {
      details.open = true;
    }
    linked.scrollIntoView({ block: "start" });
  }
}

function showLanding(failedLogin = false) {
  const inviteLink = (className, ...content) =>
    h("a", { class: className, href: "https://discord.com/oauth2/authorize", target: "_blank", rel: "noopener", hidden: true }, ...content);
  // Hidden until the stats call returns the real invite address.
  const invites = [
    inviteLink("button landing-invite big", icon("plus"), t("landingAdd")),
    inviteLink("button landing-invite big", icon("plus"), t("landingAdd")),
    inviteLink("button landing-invite big landing-step-action", icon("plus"), t("landingAdd")),
    inviteLink("button primary small topnav-invite", icon("plus"), t("landingAdd")),
  ];
  topnav.setAttribute("aria-label", t("landingFooterNav"));
  topnav.replaceChildren(
    h(
      "div",
      { class: "topnav-links" },
      landingJump("features", t("landingNavFeatures")),
      landingJump("steps", t("landingNavSteps")),
      landingJump("pricing", t("landingNavPricing")),
      landingJump("faq", t("landingNavFaq")),
      h("a", { class: "link-button topnav-guide", href: "/guide" }, t("page_guide")),
      h("a", { class: "link-button topnav-guide", href: "/status" }, t("navStatus")),
      h("a", { class: "link-button topnav-guide", href: "/changelog" }, t("navChangelog")),
    ),
    invites[3],
    // replaceChildren would print a null as "null", so only add the button when logged in.
    ...(state.me ? [h("a", { class: "button ghost small topnav-dashboard", href: "/servers" }, icon("layers"), t("landingDashboard"))] : []),
  );
  topnav.hidden = false;
  const dashboardHref = state.me ? "/servers" : "/auth/login";
  const login = () => h("a", { class: "button landing-login big", href: dashboardHref }, icon("home"), t("landingDashboard"));
  // Step 1 invites the bot, step 2 opens the dashboard, step 3 the public guide.
  const stepActions = [
    invites[2],
    h("a", { class: "button big landing-step-action", href: dashboardHref }, icon("home"), t("landingDashboard")),
    h("a", { class: "button big landing-step-action", href: "/guide" }, icon("book"), t("landingOpenGuide")),
  ];
  const status = h("span", { class: "landing-status" }, t("loading"));
  const stats = h("div", { class: "landing-stats", "aria-busy": "true" }, Array.from({ length: 6 }, () => h("span", { class: "sk sk-stat" })));
  const statsBand = h("section", { class: "landing-stats-band reveal", "aria-label": t("landingStatsTitle") }, stats);
  // Cards in a grid come in one after another, a beat apart.
  const stagger = (index) => `--reveal-delay: ${(index % 4) * 0.07}s`;

  const page = h(
    "div",
    { class: "landing" },
    landingBackground(),
    h(
      "header",
      { class: "landing-hero" },
      h(
        "div",
        { class: "landing-copy" },
        status,
        h("h1", {}, h("span", { class: "landing-wordmark" }, "Rabble")),
        h("p", { class: "landing-lead" }, t("landingLead")),
        h("p", { class: "landing-tagline" }, t("landingTagline")),
        failedLogin ? h("p", { class: "landing-error", role: "alert" }, t("loginFailed")) : null,
        h("div", { class: "landing-actions" }, invites[0], login()),
        h(
          "ul",
          { class: "landing-points" },
          ["landingPointCommands", "landingPointPick", "landingPointLanguages"].map((key) => h("li", {}, icon("check"), t(key))),
        ),
      ),
      h(
        "div",
        { class: "landing-art", "aria-hidden": "true" },
        h(
          "div",
          { class: "landing-chat" },
          h("div", { class: "landing-chat-bar" }, h("span", { class: "landing-chat-dots" }), h("span", {}, "# general")),
          h(
            "div",
            { class: "landing-chat-body" },
            landingDemo(0, "red", "gavel", t("landingDemoCase_title"), t("landingDemoCase_text")),
            landingDemo(1, "green", "trophy", t("landingDemoLevel_title"), t("landingDemoLevel_text")),
            landingDemo(2, "cyan", "ticket", t("landingDemoTicket_title"), t("landingDemoTicket_text")),
          ),
        ),
      ),
    ),
    statsBand,
    h(
      "ul",
      { class: "landing-promises" },
      LANDING_WHY.map(([iconName, tone, key], index) =>
        h(
          "li",
          { class: "landing-promise reveal", style: stagger(index) },
          iconChip(iconName, tone, "sm"),
          h("div", {}, h("strong", {}, t(`${key}_title`)), h("span", {}, t(`${key}_text`))),
        ),
      ),
    ),
    // The no-sale promise gets its own banner so nobody has to dig for it.
    h(
      "aside",
      { class: "landing-nosale tone-green reveal", "aria-label": t("landingNoSale_title") },
      iconChip("lock", "green", "lg"),
      h("div", {}, h("strong", {}, t("landingNoSale_title")), h("span", {}, t("landingNoSale_text"))),
    ),
    landingSection(
      "features",
      t("landingFeaturesTitle"),
      t("landingFeaturesIntro"),
      h(
        "div",
        { class: "landing-features" },
        LANDING_FEATURES.map(([iconName, tone, key, guidePage], index) =>
          h(
            "article",
            { class: `landing-feature tone-${tone} reveal`, style: stagger(index) },
            iconChip(iconName, tone),
            // The title's link covers the whole card.
            h("h3", {}, h("a", { class: "landing-feature-link", href: landingGuideHref(guidePage) }, t(`${key}_title`))),
            h("p", {}, t(`${key}_text`)),
          ),
        ),
      ),
    ),
    landingSection(
      "steps",
      t("landingStepsTitle"),
      t("landingStepsIntro"),
      h(
        "ol",
        { class: "landing-steps" },
        LANDING_STEPS.map(([iconName, key], index) =>
          h(
            "li",
            { class: "landing-step reveal", style: stagger(index) },
            h("span", { class: "landing-step-number" }, formatNumber(index + 1)),
            h("h3", {}, icon(iconName), t(`${key}_title`)),
            h("p", {}, t(`${key}_text`)),
            stepActions[index],
          ),
        ),
      ),
    ),
    landingPricing(stagger),
    landingPartners(stagger),
    landingSection(
      "faq",
      t("landingFaqTitle"),
      null,
      h(
        "div",
        { class: "landing-faq" },
        LANDING_FAQ.map((key) => h("details", { class: "reveal" }, h("summary", {}, t(`${key}_q`)), h("p", {}, t(`${key}_a`)))),
        // Every permission the invite asks for, folded so the page stays short.
        h(
          "details",
          { class: "landing-faq-perms reveal" },
          h("summary", {}, t("landingPermsTitle")),
          h("p", {}, t("landingPermsIntro")),
          h(
            "div",
            { class: "landing-perms" },
            LANDING_PERMISSIONS.map(([iconName, tone, key, permissions]) =>
              h(
                "article",
                { class: `landing-perm tone-${tone}` },
                h("h3", {}, iconChip(iconName, tone, "sm"), t(`${key}_title`)),
                h("p", {}, t(`${key}_text`)),
                h("div", { class: "landing-perm-list" }, permissions.map((name) => h("span", { class: "badge" }, t(`permBit_${name}`)))),
              ),
            ),
          ),
        ),
      ),
    ),
    h(
      "section",
      { class: "landing-cta reveal" },
      ...landingButterflies(3, "landing-cta-fly"),
      h("div", {}, h("h2", {}, t("landingCtaTitle")), h("p", {}, t("landingCtaText"))),
      h("div", { class: "landing-actions" }, invites[1], login()),
    ),
    siteFooter(),
  );
  show(page);
  revealOnScroll(page);

  loadPublicStats()
    .then((data) => {
      for (const link of invites) {
        link.href = data.inviteUrl;
        link.hidden = false;
      }
      status.replaceWith(landingStatus(data));
      stats.replaceChildren(...landingStats(data));
      stats.removeAttribute("aria-busy");
    })
    .catch(() => {
      status.remove();
      statsBand.remove();
    });
}

// --- Servers -----------------------------------------------------------------

async function showServers({ refresh = false } = {}) {
  state.me = await api(`/api/me${refresh ? "?refresh=1" : ""}`);
  renderChrome();
  const ready = state.me.guilds.filter((guild) => guild.botPresent);
  const invitable = state.me.guilds.filter((guild) => !guild.botPresent);

  const serverCard = (guild, { href, banner, badge, extra = {} }) =>
    h(
      "a",
      { class: `server card${guild.botPresent ? "" : " faded"}`, href, "data-name": guild.name.toLowerCase(), ...extra },
      h("span", { class: `server-banner ${banner}` }),
      h("span", { class: "server-body" }, guildIcon(guild), h("span", { class: "server-name" }, guild.name), badge),
    );
  const readyCards = ready.map((guild) =>
    serverCard(guild, {
      href: `/g/${guild.id}/overview`,
      banner: bannerFor(guild.id),
      badge: h(
        "span",
        { class: "server-badges" },
        h("span", { class: `badge ${guild.access === "manage" ? "badge-accent" : "badge-pink"}` }, t(guild.access === "manage" ? "accessManage" : "accessCases")),
        guild.plan ? planChip(guild.plan) : null,
      ),
    }),
  );
  const inviteCards = invitable.map((guild) =>
    serverCard(guild, {
      href: `${state.me.inviteUrl}${state.me.inviteUrl.includes("?") ? "&guild_id=" : "?guild="}${guild.id}`,
      banner: "banner-muted",
      badge: h("span", { class: "badge" }, icon("plus", "icon small"), t("serversInvite")),
      extra: { target: "_blank", rel: "noopener" },
    }),
  );

  const cards = [...readyCards, ...inviteCards];
  const noMatch = h("p", { class: "muted empty", hidden: true }, t("serversNoMatch"));
  const search = h("input", {
    type: "search",
    class: "grow",
    placeholder: t("serversSearch"),
    "aria-label": t("serversSearch"),
    oninput: () => {
      const words = searchWords(search.value);
      cards.forEach((element) => (element.hidden = !matchesWords(searchable(element.dataset.name), words)));
      noMatch.hidden = cards.length === 0 || cards.some((element) => !element.hidden);
    },
  });

  show(
    hero(t("serversWelcome", { name: state.me.user.username }), t("serversIntro"), "accent", { iconName: "layers" }),
    h(
      "div",
      { class: "toolbar" },
      search,
      h(
        "button",
        { class: "ghost", type: "button", onclick: () => showServers({ refresh: true }).catch(failed) },
        icon("refresh", "icon small"), t("serversRefresh"),
      ),
    ),
    noMatch,
    readyCards.length > 0 ? h("div", { class: "server-grid" }, readyCards) : h("p", { class: "muted empty" }, t("serversNone")),
    // show() would print a null as "null", so the invite part is left out when empty.
    ...(inviteCards.length > 0 ? [h("h2", { class: "section-title" }, t("serversWithoutBot")), h("div", { class: "server-grid" }, inviteCards)] : []),
  );
}

// --- Pro ---------------------------------------------------------------------------
// /pro: the signed-in person's Pro. Buying it (in Discord, or with a card through
// Stripe), the billing portal, and which of their servers get it: each
// subscription covers a few servers (routes/billing.js, plans/subscriptions.js).

// What a visitor sees at /pro: the prices, the comparison and the billing
// questions, with buttons that log them in and bring them back here.
async function showProVisitor() {
  const pro = await fetch("/api/public/pro", { credentials: "same-origin" }).then((response) => (response.ok ? response.json() : Promise.reject(new ApiError(response.status, {}))));
  const params = new URLSearchParams(location.search);
  // A referral or gift link is remembered through the login.
  const ref = params.get("ref");
  if (ref && /^[a-z2-9]{8}$/.test(ref)) {
    remember("proRef", ref);
  }
  const gift = params.get("gift");
  if (gift && /^[A-Za-z0-9-]{12,24}$/.test(gift)) {
    remember("proGiftCode", gift);
  }
  const body = h("div", { class: "pro-page" }, ...proContent(pro, null, () => {}));
  show(h("div", { class: "public-guide" }, publicBar(), h("div", { class: "pro-wrap" }, hero(t("proTitle"), t("proIntro"), "purple", { iconName: "sparkles" }), body), siteFooter()));
  if (params.get("section") === "compare") {
    requestAnimationFrame(() => document.getElementById("pro-compare")?.scrollIntoView({ block: "start" }));
  }
}

async function showPro() {
  await loadMeQuietly();
  if (!state.me) {
    await showProVisitor();
    return;
  }
  const [me, pro] = await Promise.all([api("/api/me"), api("/api/pro")]);
  state.me = me;
  renderChrome();
  const params = new URLSearchParams(location.search);
  const wanted = params.get("server");
  if (params.get("paid") === "1") {
    toast(t("proPaidThanks"));
    remember("proRef", null);
    history.replaceState(null, "", "/pro");
  }
  // A referral link: remembered so it counts when they subscribe later.
  const ref = params.get("ref");
  if (ref && /^[a-z2-9]{8}$/.test(ref)) {
    remember("proRef", ref);
  }
  const gift = params.get("gift");
  if (gift === "paid") {
    toast(t("proGiftPaid"));
  } else if (gift && /^[A-Za-z0-9-]{12,24}$/.test(gift)) {
    remember("proGiftCode", gift);
  }
  if (ref || gift) {
    history.replaceState(null, "", "/pro");
  }
  const body = h("div", { class: "pro-page" });
  const draw = (data) => body.replaceChildren(...proContent(data, wanted, draw));
  draw(pro);
  show(h("div", { class: "pro-wrap" }, hero(t("proTitle"), t("proIntro"), "purple", { iconName: "sparkles" }), body));
  // "Compare Free and Pro" links open the page at the table.
  if (params.get("section") === "compare") {
    requestAnimationFrame(() => document.getElementById("pro-compare")?.scrollIntoView({ block: "start" }));
  }
}

// Money in the currency's smallest unit (cents) as "$4.99".
function formatMoney(amount, currency) {
  if (!Number.isInteger(amount) || typeof currency !== "string") {
    return "";
  }
  const code = currency.toUpperCase();
  const digits = new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits;
  return new Intl.NumberFormat(state.language, { style: "currency", currency: code }).format(amount / 10 ** digits);
}

// How much the yearly price saves against twelve months, in whole percent.
function yearlySaving(prices) {
  const { month, year } = prices ?? {};
  if (!month || !year || month.currency !== year.currency || month.amount <= 0) {
    return 0;
  }
  return Math.max(0, Math.round((1 - year.amount / (month.amount * 12)) * 100));
}

// The Free vs Pro table: what both plans share, then every limit by group.
function planComparison(prices) {
  const yes = () => h("span", { class: "plan-yes" }, icon("check", "icon small"), h("span", { class: "visually-hidden" }, t("planCompareYes")));
  const row = (label, free, pro, className = "") => h("tr", { class: className }, h("th", { scope: "row" }, label), h("td", {}, free), h("td", { class: "plan-pro-col" }, pro));
  const groups = new Map();
  for (const entry of Object.values(PLAN_LIMITS)) {
    groups.set(entry.group, [...(groups.get(entry.group) ?? []), entry]);
  }
  const value = (entry, amount) => (entry.label.endsWith("(hours)") ? t("planCompareDays", { count: formatNumber(amount / 24) }) : formatNumber(amount));
  const label = (entry) => entry.label.replace(" (hours)", "");
  const fromPrice = prices?.month ? t("planComparePrice", { price: formatMoney(prices.month.amount, prices.month.currency) }) : t("planBadgePro");
  const head = () =>
    h("thead", {}, h("tr", {}, h("th", { scope: "col" }, h("span", { class: "visually-hidden" }, t("planCompareWhat"))), h("th", { scope: "col" }, t("planCompareFree")), h("th", { scope: "col", class: "plan-pro-col" }, proBadge())));
  const groupRows = ([group, entries]) => [
    h("tr", { class: "plan-compare-group" }, h("th", { scope: "rowgroup", colspan: "3" }, group)),
    ...entries.map((entry) => row(label(entry), value(entry, entry.free), h("strong", {}, value(entry, entry.pro)))),
  ];
  const [first, ...rest] = [...groups];
  // Two tables side by side on wide screens, one after the other on narrow ones.
  return h(
    "div",
    { class: "plan-compare-wrap" },
    h(
      "table",
      { class: "plan-compare" },
      head(),
      h(
        "tbody",
        {},
        row(t("planComparePriceRow"), t("planCompareFreePrice"), fromPrice),
        row(t("planCompareFeatures"), yes(), yes()),
        row(t("planCompareSafety"), t("planCompareSame"), t("planCompareSame")),
        row(t("planCompareAds"), yes(), yes()),
        ...(first ? groupRows(first) : []),
      ),
    ),
    rest.length ? h("table", { class: "plan-compare" }, head(), h("tbody", {}, ...rest.flatMap(groupRows))) : null,
  );
}

function proContent(data, wanted, draw) {
  const used = data.picks.filter((pick) => pick.counted).length;
  const room = data.servers - used;
  const prices = data.prices ?? {};
  const busyButton = (label, iconName, className, run) =>
    h(
      "button",
      {
        class: className,
        type: "button",
        onclick: async (event) => {
          const button = event.currentTarget;
          setBusy(button, true);
          try {
            await run();
          } catch (error) {
            failed(error);
          } finally {
            setBusy(button, false);
          }
        },
      },
      iconName ? icon(iconName, "icon small") : null,
      label,
    );
  const openStripe = (path, body = {}) => async () => {
    const { url } = await api(path, { method: "POST", body });
    location.href = url;
  };
  // A referral link's code (/pro?ref=...), remembered until they subscribe.
  // A visitor logs in first and comes back to this page to pay.
  const checkout = (period) =>
    data.visitor
      ? async () => {
          location.href = "/auth/login?next=%2Fpro";
        }
      : openStripe("/api/pro/checkout", { period, ref: recall("proRef") ?? undefined });
  const periodPrice = (period) => (prices[period] ? formatMoney(prices[period].amount, prices[period].currency) : "");
  const saving = yearlySaving(prices);
  const active = data.subscriptions.filter((entry) => entry.active);
  const subscribed = active.length > 0;
  const canBuy = data.buy.card || data.buy.discord;

  // One plan to choose: its price, what it includes and its button.
  const planOption = (period, featured) => {
    const price = prices[period];
    const perMonth = period === "year" && price ? formatMoney(Math.round(price.amount / 12), price.currency) : null;
    return h(
      "article",
      { class: `pro-option${featured ? " featured" : ""}` },
      h(
        "div",
        { class: "pro-option-head" },
        h("h3", {}, t(period === "year" ? "proYearly" : "proMonthly")),
        period === "year" && saving > 0 ? h("span", { class: "badge badge-accent" }, t("proSave", { percent: saving })) : null,
      ),
      price
        ? h("p", { class: "pro-price" }, h("strong", {}, periodPrice(period)), h("span", { class: "muted" }, t(period === "year" ? "proPerYear" : "proPerMonth")))
        : null,
      h("p", { class: "help" }, period === "year" ? (perMonth ? t("proYearlyNote", { price: perMonth }) : t("proYearlyNoteShort")) : t("proMonthlyNote")),
      h(
        "ul",
        { class: "pro-option-list" },
        [t("proIncludesServers", { count: data.perSubscription }), t("proIncludesLimits"), t("proIncludesMove"), t("proIncludesCancel")].map((text) => h("li", {}, icon("check", "icon small"), text)),
      ),
      busyButton(
        subscribed ? t(period === "year" ? "proAddYearly" : "proAddMonthly") : t(period === "year" ? "proSubscribeYearly" : "proSubscribeMonthly"),
        "creditCard",
        featured && !subscribed ? "primary" : "ghost",
        checkout(period),
      ),
    );
  };
  // A visitor sees every price there is, even before card payments are set up.
  const periods = data.visitor ? Object.keys(prices).filter((period) => period === "month" || period === "year") : data.buy.card ? (data.buy.yearly ? ["month", "year"] : ["month"]) : [];
  const options = periods.length
    ? h("div", { class: "pro-options" }, periods.map((period) => planOption(period, period === "year" || periods.length === 1)))
    : null;
  const discordBuy = data.buy.discord
    ? h("a", { class: "button ghost", href: data.buy.discord, target: "_blank", rel: "noopener" }, icon("external", "icon small"), t("proBuyDiscord"))
    : null;
  const priceNote = data.buy.card ? h("p", { class: "help" }, icon("lock", "icon small"), " ", t("proPriceNote")) : null;

  // One subscription the person has: which plan, its price and what happens next.
  const subscriptionItem = (entry) => {
    const name =
      entry.provider === "discord"
        ? t("proFromDiscord")
        : entry.provider === "gift"
          ? t("proFromGift")
          : entry.provider === "reward"
            ? t("proFromReward")
            : entry.period === "year"
          ? t("proPlanYearly")
          : entry.period === "month"
            ? t("proPlanMonthly")
            : t("proFromCard");
    const price = entry.amount !== null && entry.currency ? `${formatMoney(entry.amount, entry.currency)} ${t(entry.period === "year" ? "proPerYear" : "proPerMonth")}` : null;
    const day = (ms) => formatShortDate(ms);
    let status;
    let line;
    if (!entry.active && entry.startsAt && entry.startsAt > Date.now()) {
      status = h("span", { class: "badge" }, t("proStartsLater"));
      line = t("proStartsLine", { start: day(entry.startsAt), end: day(entry.endsAt) });
    } else if (!entry.active) {
      status = h("span", { class: "badge" }, t("proEnded"));
      line = entry.endsAt ? t("proEndedOn", { date: day(entry.endsAt) }) : null;
    } else if (entry.paymentIssue) {
      status = h("span", { class: "badge badge-danger" }, t("proPaymentIssue"));
      line = t("proPaymentIssueLine");
    } else if (entry.cancels && entry.renewsAt) {
      status = h("span", { class: "badge badge-warn" }, t("proCancels"));
      line = t("proCancelsLine", { date: day(entry.renewsAt) });
    } else if (entry.renewsAt) {
      status = h("span", { class: "badge badge-accent" }, t("proActive"));
      line = price ? t("proRenewsLine", { date: day(entry.renewsAt), price }) : t("proRenewsLineNoPrice", { date: day(entry.renewsAt) });
    } else {
      status = h("span", { class: "badge badge-accent" }, t("proActive"));
      line = entry.endsAt ? t("proCancelsLine", { date: day(entry.endsAt) }) : entry.provider === "discord" ? t("proDiscordLine") : null;
    }
    return h(
      "li",
      { class: `pro-subscription${entry.active ? "" : " ended"}` },
      h(
        "div",
        { class: "pro-subscription-main" },
        h("strong", {}, name),
        status,
        price ? h("span", { class: "pro-subscription-price" }, price) : null,
      ),
      h("div", { class: "pro-subscription-meta" }, line ? h("span", {}, line) : null, h("span", { class: "muted" }, t("proSubscriptionServers", { count: entry.servers }))),
    );
  };

  const portal = data.billingPortal ? busyButton(t("proManageBilling"), "sliders", "primary", openStripe("/api/pro/portal")) : null;
  const yours = subscribed
    ? card(
        t("proYourPlanTitle"),
        "sparkles",
        "purple",
        h("p", { class: "pro-lead" }, t("proYouHave", { count: active.length, servers: data.servers })),
        h("ul", { class: "pro-subscriptions" }, data.subscriptions.map(subscriptionItem)),
        portal || discordBuy ? h("div", { class: "toolbar" }, portal, active.some((entry) => entry.provider === "discord") ? discordBuy : null) : null,
        portal ? h("p", { class: "help" }, t("proManageHelp")) : null,
        options
          ? h(
              "details",
              { class: "pro-more" },
              h("summary", {}, icon("plus", "icon small"), t("proMoreServers", { count: data.perSubscription })),
              h("p", { class: "help" }, t("proMoreServersHelp", { count: data.perSubscription })),
              options,
              priceNote,
            )
          : null,
      )
    : card(
        t("proChooseTitle"),
        "sparkles",
        "purple",
        h("p", { class: "pro-lead" }, data.visitor ? t("proVisitorLead", { days: data.trialDays ?? 7 }) : data.subscriptions.length ? t("proNoActive") : t("proOnFree")),
        canBuy || data.visitor ? options : h("p", { class: "help" }, t("planBuySoon")),
        discordBuy ? h("div", { class: "toolbar" }, discordBuy) : null,
        priceNote,
        data.subscriptions.length ? h("ul", { class: "pro-subscriptions" }, data.subscriptions.map(subscriptionItem)) : null,
      );

  const picked = new Map(data.picks.map((pick) => [pick.guildId, pick]));
  const manageable = (state.me?.guilds ?? []).filter((guild) => guild.botPresent && guild.access === "manage");
  const rows = [
    ...manageable.map((guild) => ({ guild, pick: picked.get(guild.id) })),
    ...data.picks.filter((pick) => !manageable.some((guild) => guild.id === pick.guildId)).map((pick) => ({ guild: { id: pick.guildId, name: pick.name ?? pick.guildId, icon: pick.icon }, pick })),
  ];
  const serverRow = ({ guild, pick }) => {
    const status = pick
      ? pick.counted
        ? proBadge()
        : h("span", { class: "badge badge-warn", title: t("proWaitingHelp") }, t("proWaiting"))
      : guild.plan === "pro" || guild.plan === "trial"
        ? h("span", { class: "badge" }, t(guild.plan === "trial" ? "planBadgeTrial" : "proProOther"))
        : h("span", { class: "badge plan-free-badge" }, t("planBadgeFree"));
    const action = pick
      ? busyButton(t("proRemove"), null, "ghost small", async () => draw(await api(`/api/pro/servers/${guild.id}`, { method: "DELETE" })))
      : room > 0 && manageable.some((entry) => entry.id === guild.id)
        ? busyButton(t("proUseHere"), "sparkles", guild.plan === "pro" ? "ghost small" : "primary small", async () => {
            await api(`/api/guilds/${guild.id}/pro`, { method: "POST", body: {} });
            toast(t("proAdded", { name: guild.name }));
            draw(await api("/api/pro"));
          })
        : null;
    return h(
      "li",
      { class: `pro-server${guild.id === wanted ? " wanted" : ""}` },
      guildIcon(guild, "sm"),
      h("span", { class: "pro-server-name" }, guild.name),
      status,
      action,
    );
  };
  const meter =
    data.servers > 0
      ? h(
          "div",
          { class: "pro-meter" },
          h("div", { class: "pro-meter-text" }, h("strong", {}, t("proSlotsUsed", { used, total: data.servers })), h("span", { class: "muted" }, room > 0 ? t("proSlotsLeft", { count: room }) : t("proSlotsFull"))),
          h("div", { class: "pro-meter-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(data.servers), "aria-valuenow": String(used) }, h("span", { style: `width: ${Math.min(100, (used / data.servers) * 100)}%` })),
        )
      : h("p", { class: "help" }, t("proServersNoSub", { count: data.perSubscription, days: data.trialDays ?? 7 }));
  const servers = card(
    t("proServersTitle"),
    "layers",
    "accent",
    meter,
    data.servers > 0 ? h("p", { class: "help" }, t("proServersHelp")) : null,
    rows.length > 0 ? h("ul", { class: "pro-servers" }, rows.map(serverRow)) : h("p", { class: "muted empty" }, t("proNoServers")),
  );

  const compare = card(t("proCompareTitle"), "list", "cyan", h("p", { class: "help" }, t("proCompareIntro")), planComparison(prices));
  compare.id = "pro-compare";

  const faq = [
    ["proFaqServers", { count: data.perSubscription }],
    ["proFaqMore", { count: data.perSubscription }],
    ["proFaqBilling", {}],
    ["proFaqSwitch", {}],
    ["proFaqCancel", {}],
    ["proFaqFailed", {}],
    ["proFaqTrial", { days: data.trialDays ?? 7 }],
    ...(data.buy.discord ? [["proFaqDiscord", {}]] : []),
  ];
  const howItWorks = card(
    t("proHowTitle"),
    "book",
    "green",
    h(
      "div",
      { class: "pro-faq" },
      faq.map(([key, values], index) => h("details", index < 2 ? { open: true } : {}, h("summary", {}, t(`${key}_q`)), h("p", {}, t(`${key}_a`, values)))),
      h(
        "details",
        {},
        h("summary", {}, t("proFaqRefund_q")),
        h("p", {}, t("proFaqRefund_a"), " ", h("a", { href: "/terms" }, t("landingTerms")), "."),
      ),
    ),
  );
  // Wide screens: the plan and the servers side by side once subscribed (the
  // price cards need the full width before that, and the servers then run in
  // columns across the page).
  if (!subscribed) {
    yours.classList.add("pro-span");
    servers.classList.add("pro-span");
  }
  compare.classList.add("pro-span");
  howItWorks.classList.add("pro-span");
  const extras = proExtras(data, draw, busyButton, openStripe);
  for (const extra of extras) {
    extra.classList.add("pro-span");
  }
  if (data.visitor) {
    return [...(data.launch && canBuy ? [launchBanner(data.launch)] : []), yours, compare, howItWorks];
  }
  return [...(data.launch && canBuy ? [launchBanner(data.launch)] : []), yours, servers, ...extras, compare, howItWorks];
}

// The launch offer, above everything while it's on.
function launchBanner(launch) {
  const banner = h("div", { class: "pro-launch pro-span", role: "note" }, icon("gift", "icon"), h("div", {}, h("strong", {}, t("proLaunchTitle")), h("p", {}, t("proLaunchText", { date: formatShortDate(launch.endsAt - 1) }))));
  return banner;
}

// Gifts, referrals, the early-supporter badge and the free Pro program.
function proExtras(data, draw, busyButton, openStripe) {
  const cards = [];
  const copyButton = (text) => busyButton(t("appealsCopyLink"), "copy", "ghost small", async () => {
    await navigator.clipboard.writeText(text);
    toast(t("appealsLinkCopied"));
  });

  // Gifts: buy a code for someone, and redeem one.
  const codeInput = h("input", { id: "giftCode", type: "text", autocomplete: "off", spellcheck: "false", placeholder: "RBL-XXXX-XXXX-XXXX", maxlength: 24, value: recall("proGiftCode") ?? "" });
  const redeem = h(
    "div",
    { class: "pro-redeem" },
    field("proRedeemLabel", "proRedeemHelp", codeInput),
    busyButton(t("proRedeem"), "gift", "primary small", async () => {
      const next = await api("/api/pro/redeem", { method: "POST", body: { code: codeInput.value } });
      remember("proGiftCode", null);
      toast(t("proRedeemed"));
      draw(next);
    }),
  );
  const giftButtons = (data.buy.gifts ?? []).map((period) =>
    busyButton(t(period === "year" ? "proGiftYear" : "proGiftMonth"), "gift", "ghost", openStripe("/api/pro/gift-checkout", { period })),
  );
  const bought = (data.gifts ?? []).map((gift) =>
    h(
      "li",
      { class: "pro-gift" },
      h("code", {}, gift.code),
      h("span", { class: "muted" }, t(gift.period === "year" ? "proGiftYearShort" : "proGiftMonthShort")),
      gift.redeemed ? h("span", { class: "badge" }, t("proGiftRedeemed")) : h("span", { class: "badge badge-accent" }, t("proGiftReady")),
      gift.redeemed ? null : copyButton(`${location.origin}/pro?gift=${gift.code}`),
    ),
  );
  cards.push(
    card(
      t("proGiftsTitle"),
      "gift",
      "pink",
      h("p", { class: "help" }, t("proGiftsIntro", { count: data.perSubscription })),
      giftButtons.length ? h("div", { class: "toolbar" }, giftButtons) : h("p", { class: "help" }, t("proGiftsSoon")),
      bought.length ? h("ul", { class: "pro-gifts" }, bought) : null,
      redeem,
    ),
  );

  // Referrals: a free month for each new subscriber their link brings.
  if (data.referral && (data.buy.card || data.buy.discord)) {
    cards.push(
      card(
        t("proReferTitle"),
        "users",
        "green",
        h("p", { class: "help" }, t("proReferIntro")),
        h("div", { class: "pro-refer" }, h("input", { type: "text", readonly: true, value: data.referral.link, "aria-label": t("proReferTitle"), onfocus: (event) => event.currentTarget.select() }), copyButton(data.referral.link)),
        h("p", { class: "muted" }, t("proReferCounts", { total: formatNumber(data.referral.total), rewarded: formatNumber(data.referral.rewarded) })),
      ),
    );
  }

  // Early supporters keep their badge for life.
  if (data.earlySupporter) {
    cards.unshift(h("div", { class: "pro-early", role: "note" }, h("span", { class: "pro-badge" }, icon("sparkles", "icon small"), t("proEarlyBadge")), h("span", {}, t("proEarlyText"))));
  }

  cards.push(freeProProgram());
  return cards;
}

// The free Pro program: non-profit, education, partner and community servers ask for Pro.
function freeProProgram() {
  const manageable = (state.me?.guilds ?? []).filter((guild) => guild.botPresent && guild.access === "manage" && guild.plan !== Plan.PRO);
  const status = h("p", { class: "help", "aria-live": "polite" });
  const server = h("select", { id: "programServer" }, manageable.map((guild) => h("option", { value: guild.id }, guild.name)));
  const kind = h("select", { id: "programKind" }, ["nonprofit", "education", "partner", "community"].map((value) => h("option", { value }, t(`programKind_${value}`))));
  const about = h("textarea", { id: "programAbout", rows: 4, maxlength: 1000, placeholder: t("programAboutPlaceholder") });
  const link = h("input", { id: "programLink", type: "url", placeholder: "https://", maxlength: 300 });
  const showLatest = async () => {
    if (!server.value) {
      return;
    }
    try {
      const { application } = await api(`/api/guilds/${server.value}/pro-application`);
      status.textContent = application ? t(`programStatus_${application.status}`, { date: formatShortDate(application.decidedAt ?? application.createdAt) }) : "";
    } catch {
      status.textContent = "";
    }
  };
  server.addEventListener("change", showLatest);
  showLatest();
  const send = h(
    "button",
    {
      type: "button",
      class: "primary small",
      disabled: manageable.length === 0,
      onclick: async (event) => {
        const button = event.currentTarget;
        setBusy(button, true);
        try {
          await api(`/api/guilds/${server.value}/pro-application`, { method: "POST", body: { kind: kind.value, about: about.value, link: link.value.trim() || null } });
          about.value = "";
          link.value = "";
          toast(t("programSent"));
          await showLatest();
        } catch (error) {
          failed(error);
        } finally {
          setBusy(button, false);
        }
      },
    },
    icon("send", "icon small"),
    t("programSend"),
  );
  return card(
    t("programTitle"),
    "globe",
    "blue",
    h("p", { class: "help" }, t("programIntro")),
    manageable.length === 0
      ? h("p", { class: "muted" }, t("programNoServers"))
      : h(
          "div",
          { class: "pro-program" },
          field("programServer", null, server),
          field("programKind", null, kind),
          field("programAbout", "programAboutHelp", about),
          field("programLink", "programLinkHelp", link),
          h("div", { class: "toolbar" }, send),
          status,
        ),
  );
}

// --- Developer section -----------------------------------------------------------
// For the bot's own developers (owner, Developer Portal team, DEVELOPER_IDS):
// /dev the master dashboard, /dev/servers every server with invites, /dev/log
// what developers did. The server checks every request (src/dashboard/developer.js);
// the account menu only shows the link to people it says are developers.

const DEV_TABS = [
  { path: "/dev", key: "devTabOverview", iconName: "chart" },
  { path: "/dev/servers", key: "devTabServers", iconName: "layers" },
  { path: "/dev/incidents", key: "devTabIncidents", iconName: "alert" },
  { path: "/dev/log", key: "devTabLog", iconName: "list" },
];
// The master dashboard reloads its numbers this often while it's open.
const DEV_REFRESH_MS = 60_000;
// Servers shown at first, and added by each "Show more".
const DEV_SERVERS_PAGE = 60;

const formatBytes = (bytes) =>
  new Intl.NumberFormat(state.language, { style: "unit", unit: "megabyte", unitDisplay: "short", maximumFractionDigits: 0 }).format(bytes / (1024 * 1024));
const formatMs = (ms) => new Intl.NumberFormat(state.language, { style: "unit", unit: "millisecond", unitDisplay: "short" }).format(ms);
const formatShortDate = (ms) => new Intl.DateTimeFormat(state.language, { dateStyle: "medium" }).format(new Date(ms));

// The page's header and its tabs.
function devHeader(activePath, intro) {
  return [
    hero(t("devTitle"), intro, "purple", { iconName: "key" }),
    h(
      "nav",
      { class: "segmented dev-tabs", "aria-label": t("devTitle") },
      DEV_TABS.map((tab) =>
        h(
          "a",
          { class: "segment", href: tab.path, "aria-current": tab.path === activePath ? "page" : null },
          icon(tab.iconName, "icon small"),
          t(tab.key),
        ),
      ),
    ),
  ];
}

// Loads who is logged in first, so a developer link in the menu and a 401 both work.
async function devPage(activePath, intro, load) {
  if (!state.me) {
    state.me = await api("/api/me");
    renderChrome();
  }
  if (!state.me.developer) {
    throw new ApiError(404, {});
  }
  const body = h("div", { class: "dev-body", "aria-busy": "true" }, skeleton());
  const page = h("div", { class: "dev-page" }, ...devHeader(activePath, intro), body);
  show(page);
  await load(body, page);
}

async function showDevOverview() {
  await devPage("/dev", t("devOverviewIntro"), async (body, page) => {
    // The free Pro program's requests, under the numbers (not refreshed with them).
    const requests = h("div", { class: "dev-requests" });
    page.append(requests);
    devApplications(requests);
    const refresh = async () => {
      if (!page.isConnected) {
        return;
      }
      try {
        const data = await api("/api/dev/overview");
        body.removeAttribute("aria-busy");
        body.replaceChildren(...devOverviewContent(data));
      } catch (error) {
        failed(error);
      }
      setTimeout(refresh, DEV_REFRESH_MS);
    };
    await refresh();
  });
}

// Free Pro requests (plans/proApplications.js): approve gives the server Pro with no end date.
async function devApplications(box) {
  let data;
  try {
    data = await api("/api/dev/pro-applications");
  } catch (error) {
    failed(error);
    return;
  }
  const row = (entry, decided) =>
    h(
      "li",
      { class: "dev-request" },
      h(
        "div",
        { class: "dev-request-head" },
        h("strong", {}, entry.guildName ?? entry.guildId),
        h("span", { class: "badge" }, t(`programKind_${entry.kind}`)),
        decided ? h("span", { class: `badge ${entry.status === "approved" ? "badge-accent" : ""}` }, t(`devRequest_${entry.status}`)) : null,
        h("span", { class: "muted" }, formatShortDate(entry.createdAt)),
      ),
      h("p", { class: "dev-request-about" }, entry.about),
      entry.link ? h("a", { href: entry.link, target: "_blank", rel: "noopener noreferrer" }, entry.link) : null,
      decided
        ? null
        : h(
            "div",
            { class: "toolbar" },
            ...["approved", "declined"].map((decision) =>
              h(
                "button",
                {
                  type: "button",
                  class: decision === "approved" ? "primary small" : "ghost small",
                  onclick: async (event) => {
                    setBusy(event.currentTarget, true);
                    try {
                      await api(`/api/dev/pro-applications/${entry.id}`, { method: "POST", body: { decision } });
                      toast(t(decision === "approved" ? "devRequestApproved" : "devRequestDeclined"));
                      devApplications(box);
                    } catch (error) {
                      failed(error);
                    }
                  },
                },
                t(decision === "approved" ? "devRequestApprove" : "devRequestDecline"),
              ),
            ),
          ),
    );
  box.replaceChildren(
    card(
      t("devRequestsTitle", { count: formatNumber(data.pending.length) }),
      "inbox",
      "blue",
      h("p", { class: "help" }, t("devRequestsHelp")),
      data.pending.length ? h("ul", { class: "dev-requests-list" }, data.pending.map((entry) => row(entry, false))) : h("p", { class: "muted" }, t("devRequestsNone")),
      data.decided.length
        ? h("details", {}, h("summary", {}, t("devRequestsDecided")), h("ul", { class: "dev-requests-list" }, data.decided.map((entry) => row(entry, true))))
        : null,
    ),
  );
}

function devOverviewContent(data) {
  const { stats, bot, commands } = data;
  const online = stats.online;
  const problems = bot?.problems ?? null;
  const shardsDown = (bot?.shards ?? []).filter((shard) => shard.status !== "Ready").length;
  const tiles = h(
    "div",
    { class: "stats dev-stats" },
    tile(
      online ? "check" : "alert",
      online ? "green" : "red",
      t(online ? "devOnline" : "devOffline"),
      t("devBotStatus"),
      online && stats.upSince ? t("landingUpFor", { time: formatDuration(Date.now() - stats.upSince) }) : null,
    ),
    tile("layers", "purple", formatNumber(data.servers), t("devServers"), t("devJoinedRecently", { week: formatNumber(data.joined7d), month: formatNumber(data.joined30d) }), "/dev/servers"),
    tile("users", "blue", formatNumber(data.members), t("devMembers"), bot ? t("devCachedUsers", { count: formatNumber(bot.cachedUsers) }) : null),
    tile("activity", "cyan", stats.ping === null ? "–" : formatMs(stats.ping), t("devPing"), shardsDown > 0 ? t("devShardsDown", { count: shardsDown }) : null),
    tile("clock", "green", stats.uptime?.percent === null || stats.uptime?.percent === undefined ? "–" : formatUptime(stats.uptime.percent), t("devUptime30")),
    tile("zap", "amber", formatNumber(commands.total), t("devCommands30"), t("devCommandsAllTime", { count: formatCount(stats.commandsRun) })),
    tile("alert", problems?.errors24h > 0 ? "red" : "green", problems ? formatNumber(problems.errors24h) : "–", t("devErrors24"), problems ? t("devWarnings24", { count: formatNumber(problems.warnings24h) }) : null),
    tile("archive", "pink", bot ? formatBytes(bot.memory.rss) : "–", t("devMemory"), bot ? t("devHeap", { used: formatBytes(bot.memory.heapUsed), total: formatBytes(bot.memory.heapTotal) }) : null),
  );

  const staleNote =
    bot && !bot.fresh
      ? h("div", { class: "dev-note warn", role: "status" }, icon("alert", "icon small"), t("devReportStale", { time: formatDate(bot.reportedAt) }))
      : !bot
        ? h("div", { class: "dev-note", role: "status" }, icon("alert", "icon small"), t("devNoReport"))
        : null;

  const uptimeCard = card(t("devUptimeTitle"), "clock", "green", landingUptimeStrip(stats));

  const commandsCard = card(
    t("devCommandsTitle"),
    "zap",
    "amber",
    devBars(commands.perDay, commands.firstDay, t("devCommandsPerDay")),
    commands.top.length === 0 ? h("p", { class: "muted empty" }, t("commandsNone")) : devMeters(commands.top.map((entry) => ({ label: h("code", {}, entry.command), value: entry.uses }))),
  );

  const row = (label, value) => h("div", { class: "dev-kv" }, h("dt", {}, label), h("dd", {}, value));
  const processCard = card(
    t("devProcessTitle"),
    "bot",
    "blue",
    bot
      ? h(
          "dl",
          { class: "dev-kvs" },
          row(t("devProcessUptime"), formatDuration(bot.processUptimeMs)),
          row(t("devMemoryRss"), formatBytes(bot.memory.rss)),
          row(t("devMemoryHeap"), `${formatBytes(bot.memory.heapUsed)} / ${formatBytes(bot.memory.heapTotal)}`),
          row(t("devVersions"), h("code", { dir: "ltr" }, `Node ${bot.node} · discord.js ${bot.discordJs}`)),
          row(t("devPlatform"), h("code", { dir: "ltr" }, `${bot.platform} · pid ${bot.pid}`)),
          row(t("devReported"), formatDate(bot.reportedAt)),
        )
      : h("p", { class: "muted empty" }, t("devNoReport")),
    h("h3", { class: "dev-subtitle" }, t("devShards")),
    (bot?.shards ?? []).length === 0
      ? h("p", { class: "muted" }, t("devNoShards"))
      : h(
          "div",
          { class: "table-wrap" },
          h(
            "table",
            { class: "table dev-shards" },
            h("thead", {}, h("tr", {}, h("th", {}, t("devShard")), h("th", {}, t("devShardStatus")), h("th", {}, t("devPing")), h("th", {}, t("devServers")))),
            h(
              "tbody",
              {},
              bot.shards.map((shard) =>
                h(
                  "tr",
                  {},
                  h("td", {}, `#${shard.id}`),
                  h("td", {}, h("span", { class: `badge ${shard.status === "Ready" ? "badge-green" : "badge-red"}` }, shard.status)),
                  h("td", {}, shard.ping === null ? "–" : formatMs(shard.ping)),
                  h("td", {}, formatNumber(shard.guilds)),
                ),
              ),
            ),
          ),
        ),
    h("h3", { class: "dev-subtitle" }, t("devDashboardProcess")),
    h(
      "dl",
      { class: "dev-kvs" },
      row(t("devProcessUptime"), formatDuration(data.dashboard.uptimeMs)),
      row(t("devMemoryRss"), formatBytes(data.dashboard.memory.rss)),
      row(t("devVersions"), h("code", { dir: "ltr" }, `Node ${data.dashboard.node} · pid ${data.dashboard.pid}`)),
    ),
  );

  const errorsCard = card(
    t("devErrorsTitle"),
    "alert",
    "red",
    problems
      ? [
          devBars(
            problems.perHour.map((entry) => entry.errors),
            problems.perHour[0]?.hour,
            t("devErrorsPerHour"),
            { hourly: true, tone: "red" },
          ),
          h("p", { class: "help" }, t("devErrorsSinceStart", { errors: formatNumber(problems.errorsSinceStart), warnings: formatNumber(problems.warningsSinceStart) })),
          problems.recent.length === 0
            ? h("p", { class: "muted empty" }, t("devNoErrors"))
            : h(
                "ol",
                { class: "dev-errors" },
                problems.recent.map((entry) => h("li", {}, h("time", { class: "muted" }, formatDate(entry.at)), h("code", { dir: "ltr" }, entry.message))),
              ),
        ]
      : h("p", { class: "muted empty" }, t("devNoReport")),
  );

  const maintenanceCard = devMaintenanceCard(data, row);

  const featureCard = card(
    t("devFeaturesTitle"),
    "sparkles",
    "purple",
    data.featureUse.length === 0
      ? h("p", { class: "muted empty" }, t("devNoFeatures"))
      : devMeters(data.featureUse.map((entry) => ({ label: t(`page_${entry.id}`), value: entry.count })), data.servers),
  );

  const biggestCard = card(
    t("devBiggestTitle"),
    "trophy",
    "amber",
    h(
      "ol",
      { class: "dev-list" },
      data.biggest.map((guild) =>
        h(
          "li",
          {},
          h("a", { class: "dev-guild-link", href: `/g/${guild.id}/overview` }, guildIcon(guild, "xs"), h("span", { class: "grow" }, guild.name)),
          h("span", { class: "muted" }, guild.memberCount === null ? "–" : formatNumber(guild.memberCount)),
        ),
      ),
    ),
  );

  const actionsCard = card(
    t("devActionsTitle"),
    "list",
    "cyan",
    data.actions.length === 0 ? h("p", { class: "muted empty" }, t("devNoActions")) : h("ol", { class: "dev-list" }, data.actions.map(devActionItem)),
    h("a", { class: "button ghost small", href: "/dev/log" }, t("devSeeAll")),
  );

  // Open incidents, and resolved ones still waiting for their cause.
  const incidentNote =
    (data.incidents ?? []).length === 0
      ? null
      : h(
          "div",
          { class: "dev-incident-note", role: "note" },
          icon("alert", "icon small"),
          h(
            "span",
            { class: "grow" },
            data.incidents.map((incident) => h("span", {}, h("strong", {}, incidentTitle(incident)), " ", incident.needsCause ? h("span", { class: "badge badge-red" }, t("devIncidentNeedsCause")) : incidentBadge(incident.status))),
          ),
          h("a", { class: "button ghost small", href: "/dev/incidents" }, t("devIncidentsOpen")),
        );

  return [
    incidentNote,
    staleNote,
    tiles,
    h("div", { class: "grid-2" }, uptimeCard, commandsCard, processCard, errorsCard, featureCard, h("div", { class: "dev-stack" }, maintenanceCard, biggestCard, actionsCard)),
  ].filter(Boolean);
}

// Nightly database backups and whether Discord has the current slash commands.
function devMaintenanceCard(data, row) {
  const { backup, commandSync } = data;
  const notes = [];
  const note = (text) => notes.push(h("div", { class: "dev-note warn", role: "status" }, icon("alert", "icon small"), text));

  let backupText;
  if (!backup) {
    backupText = t("devBackupNone");
  } else if (backup.keepDays === 0) {
    backupText = t("devBackupOff");
  } else if (!backup.latest) {
    backupText = t("devBackupNone");
  } else {
    const day = new Intl.DateTimeFormat(state.language, { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${backup.latest.day}T00:00:00Z`));
    backupText = t("devBackupLatest", { day, size: formatBytes(backup.latest.bytes) });
    if (Date.now() - Date.parse(`${backup.latest.day}T00:00:00Z`) > 2 * DAY_MS) {
      note(t("devBackupOld"));
    }
  }
  if (backup?.lastError) {
    note(t("devBackupFailed", { message: backup.lastError.message }));
  }

  const counts = commandSync?.counts;
  const syncText = {
    "up-to-date": t("devCommandsUpToDate"),
    registered: t("devCommandsRegistered"),
    stale: t("devCommandsStale"),
    failed: t("devCommandsFailed"),
  }[commandSync?.state] ?? t("devCommandsUnknown");
  if (commandSync?.state === "stale" || commandSync?.state === "failed") {
    note(commandSync.state === "failed" && commandSync.error ? `${syncText} ${commandSync.error}` : syncText);
  }

  return card(
    t("devMaintenanceTitle"),
    "archive",
    "green",
    notes,
    h(
      "dl",
      { class: "dev-kvs" },
      row(t("devBackups"), backupText),
      backup?.keepDays ? row(t("devBackupKept"), t("devBackupKeptValue", { count: formatNumber(backup.count), days: formatNumber(backup.keepDays), size: formatBytes(backup.totalBytes) })) : null,
      row(t("devCommandSync"), syncText),
      commandSync?.registeredAt ? row(t("devLastRegistered"), formatDate(commandSync.registeredAt)) : null,
      counts
        ? row(t("devCommandCounts"), t("devCommandCountsValue", { slash: formatNumber(counts.slash), user: formatNumber(counts.user), message: formatNumber(counts.message) }))
        : null,
    ),
  );
}

// Label + bar + number rows. The bars are a share of `max` (the largest value by default).
function devMeters(entries, max = Math.max(1, ...entries.map((entry) => entry.value))) {
  return h(
    "div",
    { class: "meters aligned" },
    entries.map((entry) =>
      h(
        "div",
        { class: "meter-row" },
        h("span", { class: "meter-label" }, entry.label),
        h("span", { class: "meter" }, fillBar("meter-fill command-fill", entry.value / Math.max(1, max))),
        h("span", { class: "meter-value" }, formatNumber(entry.value)),
      ),
    ),
  );
}

// A row of small bars, one per day (or hour), oldest first, each with its value as a tooltip.
function devBars(values, firstAt, label, { hourly = false, tone = "accent" } = {}) {
  const max = Math.max(1, ...values);
  const step = hourly ? 60 * 60 * 1000 : DAY_MS;
  const when = (index) =>
    hourly
      ? new Intl.DateTimeFormat(state.language, { hour: "numeric" }).format(new Date(firstAt + index * step))
      : formatDay(firstAt + index * step);
  return h(
    "div",
    { class: `dev-bars tone-${tone}`, role: "img", "aria-label": label },
    values.map((value, index) => {
      const bar = h("span", { class: `dev-bar${value === 0 ? " zero" : ""}`, title: `${when(index)}: ${formatNumber(value)}` });
      bar.style.setProperty("--fill", `${Math.max(value === 0 ? 0 : 4, Math.round((value / max) * 100))}%`);
      return bar;
    }),
  );
}

function devActionItem(action) {
  const who = action.userName ?? action.userId;
  const where = action.guildName ?? action.guildId;
  const text =
    action.action === "invite"
      ? t("devActionInvite", { who, server: where ?? "?" })
      : action.action === "invite-refused"
        ? t("devActionInviteRefused", { who, server: where ?? "?" })
        : action.action === "view-server"
          ? t("devActionView", { who, server: where ?? "?" })
          : action.action === "plan"
            ? t(action.details?.to === "pro" ? "devActionPlanPro" : "devActionPlanFree", { who, server: where ?? "?" })
            : action.action === "incident"
              ? t("devActionIncident", { who, title: action.details?.title ?? t("incidentAutoTitle") })
            : `${who}: ${action.action}`;
  return h(
    "li",
    {},
    action.guildId ? h("a", { class: "grow", href: `/g/${action.guildId}/overview` }, text) : h("span", { class: "grow" }, text),
    h("time", { class: "muted" }, formatDate(action.createdAt)),
  );
}

const DEV_SORTS = {
  members: (a, b) => (b.memberCount ?? 0) - (a.memberCount ?? 0),
  newest: (a, b) => (b.joinedAt ?? 0) - (a.joinedAt ?? 0),
  oldest: (a, b) => (a.joinedAt ?? Infinity) - (b.joinedAt ?? Infinity),
  commands: (a, b) => b.commands30d - a.commands30d,
  name: (a, b) => a.name.localeCompare(b.name, state.language),
};

async function showDevServers() {
  await devPage("/dev/servers", t("devServersIntro"), async (body) => {
    const data = await api("/api/dev/guilds");
    body.removeAttribute("aria-busy");
    let sort = "members";
    let shown = DEV_SERVERS_PAGE;
    const list = h("div", { class: "dev-servers" });
    const count = h("span", { class: "count-pill" });
    const more = h("button", { class: "ghost", type: "button", onclick: () => ((shown += DEV_SERVERS_PAGE), draw()) }, t("devShowMore"));
    const search = h("input", {
      type: "search",
      class: "grow",
      placeholder: t("devSearchServers"),
      "aria-label": t("devSearchServers"),
      oninput: () => ((shown = DEV_SERVERS_PAGE), draw()),
    });
    const sortSelect = h(
      "select",
      { "aria-label": t("devSortBy"), onchange: (event) => ((sort = event.currentTarget.value), draw()) },
      Object.keys(DEV_SORTS).map((key) => h("option", { value: key, selected: key === sort }, t(`devSort_${key}`))),
    );
    const draw = () => {
      const words = searchWords(search.value);
      const matching = data.guilds
        .filter((guild) => words.length === 0 || matchesWords(searchable(`${guild.name} ${guild.id} ${guild.owner?.name ?? ""} ${guild.owner?.username ?? ""} ${guild.ownerId ?? ""}`), words))
        .sort(DEV_SORTS[sort]);
      count.textContent = t("devServerCount", { count: formatNumber(matching.length), total: formatNumber(data.guilds.length) });
      list.replaceChildren(...(matching.length === 0 ? [h("p", { class: "muted empty" }, t("serversNoMatch"))] : matching.slice(0, shown).map(devServerRow)));
      more.hidden = matching.length <= shown;
    };
    body.replaceChildren(
      ...[
        h("div", { class: "toolbar dev-toolbar" }, search, sortSelect, count),
        data.savedAt ? null : h("div", { class: "dev-note", role: "status" }, icon("alert", "icon small"), t("devNoGuildList")),
        list,
        more,
      ].filter(Boolean),
    );
    draw();
  });
}

function devServerRow(guild) {
  const inviteArea = h("div", { class: "dev-invite" });
  const inviteButton = h(
    "button",
    {
      class: "ghost small",
      type: "button",
      onclick: async () => {
        setBusy(inviteButton, true);
        try {
          const invite = await api(`/api/dev/guilds/${guild.id}/invite`, { method: "POST", body: {} });
          inviteButton.remove();
          const link = h("input", { class: "dev-invite-link", readOnly: true, value: invite.url, "aria-label": t("devInviteLink"), dir: "ltr" });
          inviteArea.replaceChildren(
            link,
            h(
              "button",
              {
                class: "ghost small",
                type: "button",
                onclick: () => navigator.clipboard?.writeText(invite.url).then(() => toast(t("devInviteCopied")), () => link.select()),
              },
              icon("copy", "icon small"),
              t("devCopy"),
            ),
            h("a", { class: "button ghost small", href: invite.url, target: "_blank", rel: "noopener noreferrer" }, icon("external", "icon small"), t("devJoin")),
            h(
              "span",
              { class: "help" },
              invite.vanity
                ? t("devInviteVanity")
                : invite.expiresAt
                  ? t("devInviteExpires", { date: formatDate(invite.expiresAt), channel: invite.channelName ?? "?" })
                  : t("devInviteNoExpiry", { channel: invite.channelName ?? "?" }),
            ),
          );
        } catch (error) {
          setBusy(inviteButton, false);
          if (error instanceof ApiError && error.body?.error === "no-invite-permission") {
            inviteArea.replaceChildren(h("span", { class: "dev-note warn" }, icon("lock", "icon small"), t(error.body.reason === "no-channel" ? "devInviteNoChannel" : "devInviteNoPermission")));
          } else {
            failed(error);
          }
        }
      },
    },
    icon("userPlus", "icon small"),
    t("devGetInvite"),
  );
  inviteArea.append(inviteButton);

  const features = guild.features.map((id) => t(`page_${id}`));
  const owner = guild.owner
    ? h("span", {}, guild.owner.name ?? guild.owner.username ?? t("devUnknownUser"), " ", h("code", { class: "muted", dir: "ltr" }, guild.owner.id))
    : h("span", { class: "muted" }, "–");
  const fact = (label, value) => h("div", { class: "dev-fact" }, h("span", { class: "dev-fact-label" }, label), h("span", { class: "dev-fact-value" }, value));
  return h(
    "article",
    { class: "card dev-server" },
    h(
      "div",
      { class: "dev-server-head" },
      guildIcon(guild, "md"),
      h(
        "div",
        { class: "dev-server-name" },
        h("strong", {}, guild.name),
        h("code", { class: "muted", dir: "ltr" }, guild.id),
        guild.plan === Plan.PRO ? proBadge() : null,
        guild.partner ? h("span", { class: "badge badge-accent" }, t("devPartner")) : null,
        guild.community ? h("span", { class: "badge" }, t("devCommunity")) : null,
      ),
      h("a", { class: "button small", href: `/g/${guild.id}/overview` }, icon("eye", "icon small"), t("devOpenDashboard")),
    ),
    h(
      "div",
      { class: "dev-facts" },
      fact(t("devOwner"), owner),
      fact(t("devMembers"), guild.memberCount === null ? "–" : formatNumber(guild.memberCount)),
      fact(t("devJoined"), guild.joinedAt ? formatShortDate(guild.joinedAt) : "–"),
      fact(t("devCommands30"), formatNumber(guild.commands30d)),
      guild.shardId === null ? null : fact(t("devShard"), `#${guild.shardId}`),
    ),
    h(
      "div",
      { class: "dev-features" },
      features.length === 0 ? h("span", { class: "muted" }, t("devNoFeaturesOn")) : features.map((name) => h("span", { class: "badge" }, name)),
    ),
    h("div", { class: "toolbar" }, inviteArea, devPlanControls(guild)),
  );
}

// Give a server Pro (partner, small or non-profit servers), for a number of
// days or with no end, or take it away. POST /api/dev/guilds/:id/plan.
function devPlanControls(guild) {
  const days = h("input", { type: "number", min: 1, max: 3650, step: 1, placeholder: t("devPlanDaysPlaceholder"), "aria-label": t("devPlanDays"), class: "dev-plan-days" });
  const note = h("input", { type: "text", maxLength: 200, placeholder: t("devPlanNotePlaceholder"), "aria-label": t("devPlanNote") });
  const status = h("span", { class: "help" }, guild.plan === Plan.PRO ? t("devPlanIsPro") : t("devPlanIsFree"));
  const send = async (button, plan) => {
    setBusy(button, true);
    try {
      const body = plan === Plan.PRO ? { plan, days: days.value ? Number(days.value) : null, note: note.value.trim() || null } : { plan };
      const saved = await api(`/api/dev/guilds/${guild.id}/plan`, { method: "POST", body });
      guild.plan = saved.plan;
      status.textContent = saved.plan === Plan.PRO ? (saved.expiresAt ? t("devPlanProUntil", { date: formatDate(saved.expiresAt) }) : t("devPlanIsPro")) : t("devPlanIsFree");
      toast(t("devPlanSaved"));
    } catch (error) {
      failed(error);
    } finally {
      setBusy(button, false);
    }
  };
  const give = h("button", { class: "ghost small", type: "button", onclick: (event) => send(event.currentTarget, Plan.PRO) }, icon("sparkles", "icon small"), t("devPlanGive"));
  const take = h("button", { class: "ghost small", type: "button", onclick: (event) => send(event.currentTarget, Plan.FREE) }, t("devPlanTake"));
  return h(
    "details",
    { class: "dev-plan" },
    h("summary", {}, icon("sparkles", "icon small"), t("devPlanTitle")),
    h("div", { class: "dev-plan-fields" }, days, note),
    h("div", { class: "toolbar" }, give, take, status),
  );
}

async function showDevLog() {
  await devPage("/dev/log", t("devLogIntro"), async (body) => {
    const list = h("ol", { class: "dev-list dev-log" });
    const more = h("button", { class: "ghost", type: "button", hidden: true });
    let before;
    const load = async () => {
      setBusy(more, true);
      try {
        const page = await api(`/api/dev/actions${before ? `?before=${before}` : ""}`);
        list.append(...page.actions.map(devActionItem));
        before = page.actions.at(-1)?.id;
        more.hidden = !page.more;
        if (list.childElementCount === 0) {
          list.replaceWith(h("p", { class: "muted empty" }, t("devNoActions")));
        }
      } finally {
        setBusy(more, false);
      }
    };
    more.append(t("devShowMore"));
    more.addEventListener("click", () => load().catch(failed));
    body.removeAttribute("aria-busy");
    body.replaceChildren(h("section", { class: "card" }, h("p", { class: "help" }, t("devLogHelp")), list, more));
    await load();
  });
}

// /dev/incidents: report an incident, post its updates and say why it
// happened. The server checks everything again (src/dashboard/routes/incidents.js).

// <input type="datetime-local"> speaks local time without a zone.
const toLocalInput = (ms) => {
  const date = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return date.toISOString().slice(0, 16);
};
const fromLocalInput = (value) => (value ? new Date(value).getTime() : undefined);

// The time in a box, only if it was changed: the box drops the seconds, and
// sending an untouched time back could put two updates out of order.
const changedTime = (input, original) => (input.value && input.value !== toLocalInput(original) ? fromLocalInput(input.value) : undefined);

function devField(label, control, help) {
  return h("label", { class: "field" }, h("span", { class: "field-label" }, label), control, help ? h("span", { class: "help" }, help) : null);
}

function incidentStageSelect(selected) {
  return h(
    "select",
    {},
    INCIDENT_STAGES.map((stage) => h("option", { value: stage, selected: stage === selected }, incidentStageName(stage))),
  );
}

async function showDevIncidents() {
  await devPage("/dev/incidents", t("devIncidentsIntro"), async (body) => {
    let data = await api("/api/dev/incidents");
    const draw = () => {
      body.removeAttribute("aria-busy");
      body.replaceChildren(
        devIncidentReport(data, reload),
        ...(data.incidents.length === 0 ? [h("p", { class: "muted empty" }, t("devIncidentsNone"))] : data.incidents.map((incident) => devIncidentCard(incident, data, reload))),
      );
    };
    // After any change: the list again, and the strip under the top bar.
    async function reload() {
      data = await api("/api/dev/incidents");
      draw();
      refreshIncidentStrip();
    }
    draw();
  });
}

// Runs a change, then reloads the page's list.
async function devIncidentSend(button, reload, work) {
  setBusy(button, true);
  try {
    await work();
    toast(t("devIncidentSaved"));
    await reload();
  } catch (error) {
    failed(error);
    if (button.isConnected) {
      setBusy(button, false);
    }
  }
}

function devIncidentReport(data, reload) {
  const title = h("input", { type: "text", maxLength: data.max.title, placeholder: t("devIncidentTitlePlaceholder") });
  const stage = incidentStageSelect("investigating");
  const note = h("textarea", { rows: 3, maxLength: data.max.text, placeholder: t("devIncidentNotePlaceholder") });
  const cause = h("textarea", { rows: 2, maxLength: data.max.text, placeholder: t("devIncidentCausePlaceholder") });
  const started = h("input", { type: "datetime-local" });
  const send = h("button", { type: "button" }, icon("plus", "icon small"), t("devIncidentReport"));
  send.addEventListener("click", () =>
    devIncidentSend(send, reload, () =>
      api("/api/dev/incidents", {
        method: "POST",
        body: { title: title.value, status: stage.value, note: note.value, cause: cause.value || undefined, startedAt: fromLocalInput(started.value) },
      }),
    ),
  );
  return h(
    "details",
    { class: "card dev-incident-new" },
    h("summary", {}, icon("alert", "icon small"), h("strong", {}, t("devIncidentReportTitle"))),
    h("p", { class: "help" }, t("devIncidentReportHelp", { minutes: formatNumber(data.stableMinutes) })),
    h(
      "div",
      { class: "dev-incident-fields" },
      devField(t("devIncidentTitle"), title),
      devField(t("devIncidentStage"), stage),
      devField(t("devIncidentNote"), note),
      devField(t("devIncidentCause"), cause, t("devIncidentCauseHelp")),
      devField(t("devIncidentStarted"), started, t("devIncidentStartedHelp")),
    ),
    h("div", { class: "toolbar" }, send),
  );
}

function devIncidentCard(incident, data, reload) {
  const path = `/api/dev/incidents/${incident.id}`;
  const title = h("input", { type: "text", maxLength: data.max.title, value: incident.title ?? "", placeholder: t("incidentAutoTitle") });
  const cause = h("textarea", { rows: 3, maxLength: data.max.text, placeholder: t("devIncidentCausePlaceholder") }, incident.cause ?? "");
  const started = h("input", { type: "datetime-local", value: toLocalInput(incident.startedAt) });
  const save = h("button", { type: "button", class: "small" }, t("save"));
  save.addEventListener("click", () =>
    devIncidentSend(save, reload, () =>
      api(path, { method: "PATCH", body: { title: title.value, cause: cause.value, startedAt: changedTime(started, incident.startedAt) } }),
    ),
  );
  const remove = h("button", { type: "button", class: "ghost small danger" }, t("devIncidentDelete"));
  remove.addEventListener("click", () => {
    if (confirm(t("devIncidentDeleteConfirm", { title: incidentTitle(incident) }))) {
      devIncidentSend(remove, reload, () => api(path, { method: "DELETE" }));
    }
  });

  const updates = incident.updates.map((update) => {
    const words = h("textarea", { rows: 2, maxLength: data.max.text, placeholder: update.auto ? incidentUpdateText(update) : "" }, update.note);
    const at = h("input", { type: "datetime-local", value: toLocalInput(update.at), "aria-label": t("devIncidentTime") });
    const saveUpdate = h("button", { type: "button", class: "ghost small" }, t("save"));
    saveUpdate.addEventListener("click", () =>
      devIncidentSend(saveUpdate, reload, () =>
        api(`${path}/updates/${update.id}`, { method: "PATCH", body: { note: words.value, at: changedTime(at, update.at) } }),
      ),
    );
    const removeUpdate = h("button", { type: "button", class: "ghost small danger", disabled: incident.updates.length < 2 }, t("devIncidentUpdateDelete"));
    removeUpdate.addEventListener("click", () => devIncidentSend(removeUpdate, reload, () => api(`${path}/updates/${update.id}`, { method: "DELETE" })));
    return h(
      "li",
      { class: "dev-incident-update" },
      h("div", { class: "incident-update-head" }, incidentBadge(update.status), update.auto ? h("span", { class: "badge" }, t("devIncidentAutomatic")) : null, at),
      words,
      h("div", { class: "toolbar" }, saveUpdate, removeUpdate),
    );
  });

  // The next update: the stage after this one, unless it's already over.
  const nextStage = INCIDENT_STAGES[Math.min(INCIDENT_STAGES.indexOf(incident.status) + 1, INCIDENT_STAGES.length - 1)];
  const stage = incidentStageSelect(nextStage);
  const note = h("textarea", { rows: 2, maxLength: data.max.text, placeholder: t("devIncidentNotePlaceholder") });
  const when = h("input", { type: "datetime-local", "aria-label": t("devIncidentTime") });
  const post = h("button", { type: "button" }, icon("send", "icon small"), t("devIncidentPost"));
  post.addEventListener("click", () =>
    devIncidentSend(post, reload, () =>
      // The cause box above goes along, so "resolved" and the reason can be sent together.
      api(`${path}/updates`, { method: "POST", body: { status: stage.value, note: note.value, cause: cause.value || undefined, at: fromLocalInput(when.value) } }),
    ),
  );

  return h(
    "section",
    { class: `card dev-incident tone-${INCIDENT_TONES[incident.status]}` },
    h(
      "div",
      { class: "incident-head" },
      h("h2", {}, incidentTitle(incident)),
      incidentBadge(incident.status),
      incident.auto ? h("span", { class: "badge" }, t("devIncidentAutomatic")) : null,
      incident.needsCause ? h("span", { class: "badge badge-red" }, t("devIncidentNeedsCause")) : null,
    ),
    h("p", { class: "muted incident-when" }, incidentWhen(incident)),
    incidentSteps(incident),
    h(
      "div",
      { class: "dev-incident-fields" },
      devField(t("devIncidentTitle"), title),
      devField(t("devIncidentStarted"), started),
      devField(t("devIncidentCause"), cause, t("devIncidentCauseHelp")),
    ),
    h("div", { class: "toolbar" }, save, remove),
    h("h3", {}, t("devIncidentPostTitle")),
    h("div", { class: "dev-incident-fields" }, devField(t("devIncidentStage"), stage), devField(t("devIncidentTime"), when, t("devIncidentTimeHelp")), devField(t("devIncidentNote"), note)),
    h("div", { class: "toolbar" }, post),
    h("h3", {}, t("incidentTimelineLabel")),
    h("ol", { class: "dev-incident-updates" }, updates),
  );
}

// Above every page of a server a developer opened without managing it.
const devViewBanner = (data) =>
  h(
    "div",
    { class: "dev-view-banner", role: "note" },
    icon("eye", "icon small"),
    h("span", { class: "grow" }, t("devViewBanner", { server: data.guild.name })),
    h("a", { class: "button ghost small", href: "/dev/servers" }, t("devBackToServers")),
  );

// --- One server ----------------------------------------------------------------

async function loadGuild(guildId, { fresh = false } = {}) {
  if (!state.me) {
    state.me = await api("/api/me");
    renderChrome();
  }
  const cached = state.cache;
  if (!fresh && cached?.guildId === guildId && Date.now() - cached.at < GUILD_CACHE_MS) {
    await loadGuide();
    state.guild = cached.data;
    return cached.data;
  }
  // Every server page links to its guide topic, so the guide loads alongside.
  [state.guild] = await Promise.all([api(`/api/guilds/${guildId}`), loadGuide()]);
  state.cache = { guildId, data: state.guild, at: Date.now() };
  return state.guild;
}

const canManageGuild = (data) => data.access === "manage";
// Changing or deleting a case needs Manage Server, like /case delete. Viewers
// with a dashboard role only, and developers looking in, can't.
const canEditCases = () => Boolean(state.guild && canManageGuild(state.guild) && !state.guild.devView);

// The server for a settings page, or undefined (after moving on to the
// overview) for someone who only has a dashboard role. Settings pages always
// ask the server again, so they never show stale values.
async function loadManagedGuild(guildId) {
  const data = await loadGuild(guildId, { fresh: true });
  if (!canManageGuild(data)) {
    navigate(`/g/${guildId}/overview`, { replace: true });
    return undefined;
  }
  return data;
}

const visiblePages = (data) => PAGES.filter((page) => !page.manage || canManageGuild(data));

// The server switcher at the top of the sidebar: this server, and a menu of the others.
function guildSwitcher(data) {
  const { guild } = data;
  const others = (state.me?.guilds ?? []).filter((entry) => entry.botPresent && entry.id !== guild.id);
  const counts = [
    guild.memberCount === null ? null : t("membersCount", { count: formatNumber(guild.memberCount) }),
    guild.onlineCount === null ? null : t("onlineCount", { count: formatNumber(guild.onlineCount) }),
  ].filter(Boolean);
  const menu = h(
    "div",
    { class: "menu switcher-menu", role: "menu", hidden: true },
    others.map((entry) =>
      h("a", { class: "menu-item", role: "menuitem", href: `/g/${entry.id}/overview` }, guildIcon(entry, "xs"), h("span", { class: "grow" }, entry.name)),
    ),
    others.length > 0 ? h("hr") : null,
    h("a", { class: "menu-item", role: "menuitem", href: "/servers" }, icon("layers"), t("allServers")),
  );
  const button = h(
    "button",
    {
      class: "switcher",
      type: "button",
      "aria-haspopup": "menu",
      "aria-expanded": "false",
      title: t("switchServer"),
      onclick: (event) => {
        event.stopPropagation();
        const open = menu.hidden;
        closeMenus();
        menu.hidden = !open;
        button.setAttribute("aria-expanded", String(open));
      },
    },
    guildIcon(guild, "sm"),
    h("span", { class: "switcher-text" }, h("strong", {}, guild.name, guildPlanChip(data.plan)), h("span", { class: "muted" }, counts.join(" · "))),
    icon("chevronDown", "icon small"),
  );
  return h("div", { class: "switcher-wrap" }, button, menu);
}

// The sidebar's links, grouped, with a dot on features that are switched on.
// Whether the AI assistant is out of "Coming soon" on this bot (AI_ASSISTANT=on):
// from /api/me, or /api/public/stats for visitors. Unknown counts as not yet.
const aiReady = () => state.me?.aiReady ?? state.publicAiReady ?? false;

function navLinks(data, pageId) {
  const pages = visiblePages(data);
  const pinned = pinnedPages()
    .map((id) => PAGES.find((page) => page.id === id))
    .filter((page) => page && pages.some((entry) => entry.id === page.id));
  const sections = pinned.length > 0 ? [{ group: "pinned", pages: pinned, pinnedSection: true }, ...NAV] : NAV;
  return sections.map((section) => {
    const links = section.pages
      .filter((page) => pages.some((entry) => entry.id === page.id))
      .map((page) => {
        const soon = page.soon?.() === true;
        const on = !soon && page.on && data.settings ? page.on(data.settings) : undefined;
        return h(
          "a",
          {
            class: `nav-link${page.id === pageId ? " active" : ""}`,
            href: `/g/${data.guild.id}/${page.id}`,
            "data-page": page.id,
            "aria-current": page.id === pageId && !section.pinnedSection ? "page" : undefined,
          },
          h("span", { class: `nav-icon tone-${page.tone}` }, icon(page.icon)),
          h("span", { class: "grow" }, t(`page_${page.id}`)),
          on ? h("span", { class: "nav-dot", title: t("featureOn") }) : null,
          soon ? h("span", { class: "nav-soon" }, t("comingSoon")) : null,
        );
      });
    if (links.length === 0) {
      return null;
    }
    if (section.pinnedSection) {
      return h("div", { class: "nav-section nav-pinned" }, h("span", { class: "nav-heading" }, t("navGroup_pinned")), links);
    }
    // Groups fold away so the sidebar stays short: the current page's group is
    // always open, and others stay open once opened (remembered per browser).
    const current = section.pages.some((page) => page.id === pageId);
    const element = h("div", { class: "nav-section collapsible-nav", "data-group": section.group });
    const setOpen = (open) => {
      element.classList.toggle("collapsed", !open);
      heading.setAttribute("aria-expanded", String(open));
    };
    const heading = h(
      "button",
      {
        type: "button",
        class: "nav-heading nav-group-toggle",
        onclick: () => {
          const open = element.classList.contains("collapsed");
          setOpen(open || current);
          rememberNavGroup(section.group, open);
        },
      },
      h("span", { class: "grow" }, t(`navGroup_${section.group}`)),
      h("span", { class: "nav-count" }, formatNumber(links.length)),
      icon("chevronDown", "icon small nav-chevron"),
    );
    element.append(heading, ...links);
    setOpen(current || openNavGroups().includes(section.group));
    return element;
  });
}

// Which sidebar groups are open besides the current page's. Unknown: just General.
const openNavGroups = () => {
  const saved = recall("navOpenGroups");
  return Array.isArray(saved) ? saved : ["general"];
};
function rememberNavGroup(group, open) {
  const groups = new Set(openNavGroups());
  if (open) {
    groups.add(group);
  } else {
    groups.delete(group);
  }
  remember("navOpenGroups", [...groups]);
}

// The server's sidebar and the page next to it. The sidebar is kept while
// moving between this server's pages; only the content is replaced.
function guildLayout(data, pageId, ...content) {
  const key = `${data.guild.id}:${data.access}:${data.devView ? "dev" : ""}:${state.language}`;
  if (!state.shell || state.shell.key !== key || !state.shell.element.isConnected) {
    const nav = h("nav", { class: "nav", "aria-label": data.guild.name });
    const contentArea = h("div", { class: "content" });
    const sidebar = h(
      "aside",
      { class: "sidebar", id: "sidebar" },
      guildSwitcher(data),
      nav,
      canManageGuild(data) ? null : h("p", { class: "help sidebar-note" }, t("casesOnlyNote")),
    );
    const element = h(
      "div",
      { class: "guild-layout" },
      sidebar,
      h("button", { class: "nav-scrim", type: "button", "aria-label": t("closeMenu"), onclick: () => document.body.classList.remove("nav-open") }),
      contentArea,
    );
    state.shell = { key, element, nav, contentArea, guildId: data.guild.id };
  }
  state.shell.nav.replaceChildren(...navLinks(data, pageId).filter(Boolean));
  // The page's own color tints the top of the content area (see .content in style.css).
  state.shell.contentArea.className = `content tone-${PAGES.find((page) => page.id === pageId)?.tone ?? "accent"}`;
  state.shell.contentArea.dataset.page = pageId;
  delete state.shell.contentArea.dataset.view;
  // Under the page's header: what switched-on features here can't do for lack of a permission.
  const items = content.flat().filter(Boolean);
  const warnings = permissionSlot(data, pageId);
  if (warnings) {
    items.splice(Math.min(1, items.length), 0, warnings);
  }
  state.shell.contentArea.replaceChildren(...(data.devView ? [devViewBanner(data)] : []), ...items);
  document.body.classList.add("in-guild");
  document.body.classList.remove("nav-open");
  return state.shell.element;
}

// --- Search (Ctrl+K) -------------------------------------------------------------

// Lowercase, without accents, for matching what's typed.
const searchable = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// The words typed in a filter box. A line of text matches when it holds every
// word, in any order, ignoring case and accents: "mod team" finds "Team Moderators".
const searchWords = (query) => searchable(query).split(/\s+/).filter(Boolean);
const matchesWords = (text, words) => words.every((word) => text.includes(word));

// Filter boxes inside a settings form: Enter mustn't save the form, and Esc clears the box.
function filterKeys(input, onChange) {
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
    } else if (event.key === "Escape" && input.value !== "") {
      event.preventDefault();
      input.value = "";
      onChange();
    }
  });
}

// Everything the search box can jump to: this server's pages, then the servers.
function searchItems() {
  const items = [];
  const data = state.guild && state.shell?.guildId === state.guild.guild.id ? state.guild : null;
  if (data) {
    // Shown first while nothing is typed: the pages visited lately here.
    const here = location.pathname.split("/")[3];
    for (const id of recentPages(data.guild.id).filter((id) => id !== here)) {
      const page = visiblePages(data).find((entry) => entry.id === id);
      if (page) {
        items.push({ kind: "page", recent: true, icon: page.icon, tone: page.tone, title: t(`page_${page.id}`), sub: t("searchRecent"), text: "", href: `/g/${data.guild.id}/${page.id}` });
      }
    }
    for (const page of visiblePages(data)) {
      const intro = t(`${page.id}Intro`);
      items.push({
        kind: "page",
        icon: page.icon,
        tone: page.tone,
        title: t(`page_${page.id}`),
        sub: t(`navGroup_${page.group}`),
        text: searchable(`${t(`page_${page.id}`)} ${t(`navGroup_${page.group}`)} ${intro === `${page.id}Intro` ? "" : intro} ${t(`search_${page.id}`)}`),
        href: `/g/${data.guild.id}/${page.id}`,
      });
    }
    for (const part of GUIDE) {
      items.push({
        kind: "page",
        icon: part.icon,
        tone: part.tone,
        title: part.part,
        sub: t("page_guide"),
        text: searchable(`${part.part} ${t("page_guide")} ${part.about}`),
        href: guidePartLink(data.guild.id, part.id),
      });
    }
    for (const topic of GUIDE_TOPICS) {
      items.push({
        kind: "page",
        icon: topic.icon,
        tone: topic.tone,
        title: topic.title,
        sub: t("page_guide"),
        text: searchable(`${topic.title} ${t("page_guide")} ${topic.summary} ${(topic.commands ?? []).map(([usage]) => usage).join(" ")}`),
        href: guideLink(data.guild.id, topic.id),
      });
    }
  }
  for (const guild of (state.me?.guilds ?? []).filter((entry) => entry.botPresent)) {
    items.push({ kind: "server", guild, title: guild.name, sub: t("searchServers"), text: searchable(guild.name), href: `/g/${guild.id}/overview` });
  }
  return items;
}

function openSearch() {
  if (!state.me || document.querySelector("dialog.search")) {
    return;
  }
  const items = searchItems();
  let shown = [];
  let selected = 0;
  const input = h("input", { type: "search", class: "search-input", placeholder: t("searchPlaceholder"), "aria-label": t("searchPlaceholder"), autocomplete: "off" });
  const list = h("ul", { class: "search-results", role: "listbox" });
  const go = (item) => {
    dialog.close();
    navigate(item.href);
  };
  const paint = () => {
    list.replaceChildren(
      ...shown.map((item, index) =>
        h(
          "li",
          {
            role: "option",
            class: index === selected ? "selected" : "",
            "aria-selected": String(index === selected),
            onclick: () => go(item),
            onmousemove: () => {
              if (selected !== index) {
                selected = index;
                paint();
              }
            },
          },
          item.kind === "server" ? guildIcon(item.guild, "xs") : iconChip(item.icon, item.tone, "sm"),
          h("span", { class: "grow" }, h("strong", {}, item.title), h("span", { class: "muted" }, item.sub)),
          index === selected ? icon("chevronRight", "icon small") : null,
        ),
      ),
    );
    if (shown.length === 0) {
      list.append(h("li", { class: "muted empty" }, t("searchNoResults")));
    }
    list.querySelector(".selected")?.scrollIntoView({ block: "nearest" });
  };
  const filter = () => {
    const words = searchable(input.value).split(/\s+/).filter(Boolean);
    // Recent pages lead while nothing is typed; typing searches everything else.
    const recentHrefs = new Set(items.filter((item) => item.recent).map((item) => item.href));
    shown = (
      words.length === 0
        ? items.filter((item) => item.recent || !recentHrefs.has(item.href))
        : items.filter((item) => !item.recent && words.every((word) => item.text.includes(word)))
    ).slice(0, 30);
    selected = 0;
    paint();
  };
  input.addEventListener("input", filter);
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      selected = shown.length === 0 ? 0 : (selected + step + shown.length) % shown.length;
      paint();
    } else if (event.key === "Enter" && shown[selected]) {
      event.preventDefault();
      go(shown[selected]);
    }
  });
  const dialog = h(
    "dialog",
    { class: "search", onclick: (event) => event.target === dialog && dialog.close() },
    h("div", { class: "search-box" }, icon("search"), input, h("kbd", {}, "Esc")),
    list,
  );
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  filter();
  input.focus();
}

// The keyboard shortcuts, listed when "?" is pressed.
function openShortcuts() {
  if (document.querySelector("dialog.shortcuts")) {
    return;
  }
  const mod = isMac() ? "⌘" : "Ctrl";
  const rows = [
    [[`${mod} K`, "/"], "shortcutSearch"],
    [[`${mod} S`], "shortcutSave"],
    [["Esc"], "shortcutClose"],
    [["?"], "shortcutHelp"],
  ];
  const dialog = h(
    "dialog",
    { class: "shortcuts", "aria-label": t("shortcutsTitle"), onclick: (event) => event.target === dialog && dialog.close() },
    h("h2", {}, t("shortcutsTitle")),
    h(
      "dl",
      { class: "shortcut-list" },
      rows.flatMap(([keys, label]) => [h("dt", {}, keys.map((key) => h("kbd", {}, key))), h("dd", {}, t(label))]),
    ),
    h("button", { class: "ghost", type: "button", onclick: () => dialog.close() }, t("done")),
  );
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

// Ctrl+K (⌘K on a Mac) or "/" opens the search; "/" is ignored while typing.
function onShortcut(event) {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? "") || document.activeElement?.isContentEditable;
  const settingsForm = document.querySelector("form.settings");
  if ((event.key === "s" || event.key === "S") && (event.ctrlKey || event.metaKey) && !event.altKey && settingsForm) {
    // Ctrl+S (⌘S) saves the settings page instead of saving the web page.
    event.preventDefault();
    if (state.unsaved && !document.querySelector("dialog[open]")) {
      settingsForm.requestSubmit();
    }
  } else if (event.key === "?" && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    openShortcuts();
  } else if ((event.key === "k" || event.key === "K") && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    openSearch();
  } else if (event.key === "/" && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    openSearch();
  } else if (event.key === "Escape") {
    closeMenus();
    document.body.classList.remove("nav-open");
  }
}

// A <select> of roles or channels, with "Not set" first. A saved value that
// isn't in the list (a deleted channel) stays selected, so saving doesn't clear it.
// Options with a `group` go under that heading (a channel's category, or
// country and bot roles), after the ones without.
function picker({ id, options, value, emptyLabel }) {
  const missing = value && !options.some((option) => option.id === value);
  const option = (item) => h("option", { value: item.id, selected: item.id === value }, item.group ? (item.short ?? item.label) : item.label);
  const groups = new Map();
  for (const item of options.filter((item) => item.group)) {
    groups.set(item.group, [...(groups.get(item.group) ?? []), item]);
  }
  return h(
    "select",
    { id },
    h("option", { value: "" }, emptyLabel),
    missing ? h("option", { value, selected: true }, t("unknownOption", { id: value })) : null,
    options.filter((item) => !item.group).map(option),
    [...groups].map(([label, items]) => h("optgroup", { label }, items.map(option))),
  );
}

const channelPrefix = (channel) => (channel.type === CHANNEL.CATEGORY ? "▸ " : channel.type === CHANNEL.VOICE ? "🔊 " : "#");
const channelLabel = (channel, channels) => {
  const parent = channels.find((other) => other.id === channel.parentId);
  return parent ? `${channelPrefix(channel)}${channel.name} (${parent.name})` : `${channelPrefix(channel)}${channel.name}`;
};

// A channel as a picker or checklist item. Pickers group channels under their category.
const channelItem = (channel, channels) => ({
  id: channel.id,
  label: channelLabel(channel, channels),
  short: `${channelPrefix(channel)}${channel.name}`,
  group: channels.find((other) => other.id === channel.parentId)?.name,
});

// A role as a picker or checklist item. Roles keep the server's order (data.roles
// is highest first, like Server Settings > Roles); bot roles stay in their place
// with a "Bot" tag. Pickers put country roles under their own heading at the end,
// and checklists fold them away.
const roleItem = (role, { mention = true, dot = false } = {}) => ({
  id: role.id,
  label: `${mention ? `@${role.name}` : role.name}${role.managed ? ` (${t("roleBot")})` : ""}`,
  dot: dot ? roleDot(role) : undefined,
  group: role.country ? t("roleKind_country") : undefined,
  country: Boolean(role.country),
});

// Role ids sorted the way the server orders its roles (highest first), whatever
// order they were saved or picked in. `roles` is data.roles or a list of role
// items in that order; ids of deleted roles go last.
function inRoleOrder(ids, roles) {
  const rank = new Map(roles.map((role, index) => [role.id, index]));
  const at = (id) => rank.get(id) ?? roles.length;
  return [...ids].sort((a, b) => at(a) - at(b));
}

const roleOptions = (data) => data.roles.map((role) => roleItem(role));
const postableChannels = (data) =>
  data.channels
    .filter((channel) => [CHANNEL.TEXT, CHANNEL.ANNOUNCEMENT].includes(channel.type))
    .map((channel) => channelItem(channel, data.channels));

// Checkboxes with a filter box, a "ticked only" switch and a count. Country
// roles fold away behind their own switch (ticked ones and filter matches stay
// visible), so a server with dozens of them still gets a short list.
function checkList({ name, items, checked, filterKey }) {
  const ticked = new Set(checked);
  const boxes = items.map((item) => {
    const box = h(
      "label",
      { class: "check" },
      h("input", { type: "checkbox", name, value: item.id, checked: ticked.has(item.id) }),
      item.dot ?? null,
      h("span", {}, item.label),
    );
    box.dataset.search = searchable(item.label);
    box.dataset.country = item.country ? "true" : "";
    return box;
  });
  const countryCount = items.filter((item) => item.country).length;
  const count = h("span", { class: "count-pill" });
  const empty = h("p", { class: "muted empty", hidden: true }, t("nothingMatches"));
  const onlyTicked = h("input", { type: "checkbox" });
  const showCountries = h("input", { type: "checkbox" });
  const filter = h("input", { type: "search", class: "grow", placeholder: t(filterKey), "aria-label": t(filterKey) });
  const clear = h("button", { type: "button", class: "link-button", hidden: true }, t("untickAll"));
  const update = () => {
    const words = searchWords(filter.value);
    let shown = 0;
    let selected = 0;
    boxes.forEach((box) => {
      const isChecked = box.querySelector("input").checked;
      const folded = box.dataset.country && !showCountries.checked && !isChecked && words.length === 0;
      box.hidden = folded || !matchesWords(box.dataset.search, words) || (onlyTicked.checked && !isChecked);
      shown += box.hidden ? 0 : 1;
      selected += isChecked ? 1 : 0;
    });
    count.textContent = t("selectedCount", { count: selected });
    clear.hidden = selected === 0;
    empty.hidden = shown > 0;
  };
  filter.addEventListener("input", update);
  filterKeys(filter, update);
  const element = h(
    "div",
    { class: "check-list", onchange: update },
    h(
      "div",
      { class: "toolbar" },
      filter,
      h("label", { class: "switch" }, onlyTicked, h("span", {}, t("onlyTicked"))),
      countryCount > 0 ? h("label", { class: "switch" }, showCountries, h("span", {}, t("showCountryRoles", { count: countryCount }))) : null,
      count,
      clear,
    ),
    h("div", { class: "checks scroll" }, boxes, empty),
  );
  // Unticking everything counts as a change, so the save bar notices it.
  clear.addEventListener("click", () => {
    boxes.forEach((box) => (box.querySelector("input").checked = false));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
  update();
  return element;
}

// --- Settings pages -----------------------------------------------------------

// Compares values the way the server stores them: empty lists are "not set",
// and neither list order nor key order matters.
function normalized(value) {
  if (Array.isArray(value)) {
    return value.length > 0 ? `[${value.map(normalized).sort().join(",")}]` : "null";
  }
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${normalized(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

// --- Basic and Advanced -------------------------------------------------------------
//
// Busy pages show the settings most servers need first (Basic) and keep the
// rest one click away (Advanced). Everything stays on the page either way, only
// hidden, so the form still reads and saves every setting and switching never
// loses a change. Mark a block with onlyIn("advanced", element); a block for
// one view only (Automod's presets) uses onlyIn("basic", ...). The choice is
// remembered per page. Tickets use the same switch for its list and its setup.

const PAGE_VIEWS = ["basic", "advanced"];

function onlyIn(view, element) {
  element?.classList.add(`only-${view}`);
  return element;
}

// The Basic/Advanced switch of one page. `initial` is the view when none is
// remembered; `onChange(view)` runs after each switch (and on apply()).
function pageViews(pageId, { views = PAGE_VIEWS, initial = views[0], labelKey = "pageViewLabel", textKey = (view) => `pageView_${view}`, onChange } = {}) {
  const key = `pageView:${pageId}`;
  const saved = recall(key);
  let view = views.includes(saved) ? saved : initial;
  const control = segmented(
    t(labelKey),
    views.map((value) => ({ value, text: t(textKey(value)) })),
    view,
    (value) => set(value),
  );
  control.classList.add("page-view-switch");
  const apply = () => {
    const area = state.shell?.contentArea;
    if (area?.dataset.page === pageId) {
      area.dataset.view = view;
    }
    control.querySelectorAll(".segment").forEach((button, index) => button.setAttribute("aria-pressed", String(views[index] === view)));
    onChange?.(view);
  };
  function set(next, { save = true } = {}) {
    view = next;
    if (save) {
      remember(key, view);
    }
    apply();
  }
  return {
    control,
    apply,
    set,
    get view() {
      return view;
    },
  };
}

// Under the Basic cards: what Advanced adds, each name a link to its card.
function advancedHint(views, cards) {
  const hidden = cards.filter((element) => element?.classList?.contains("only-advanced"));
  if (hidden.length === 0) {
    return null;
  }
  const jump = (target) => () => {
    views.set("advanced");
    requestAnimationFrame(() => target.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  return onlyIn(
    "basic",
    h(
      "section",
      { class: "card advanced-hint span-all" },
      h(
        "div",
        { class: "advanced-hint-text" },
        h("strong", {}, icon("sliders", "icon small"), t("advancedHintTitle", { count: formatNumber(hidden.length) })),
        h(
          "div",
          { class: "advanced-hint-list" },
          hidden.map((element) =>
            h("button", { type: "button", class: "chip-link", onclick: jump(element) }, element.querySelector(".card-title")?.textContent.trim() || t("pageView_advanced")),
          ),
        ),
      ),
      h("button", { type: "button", class: "ghost small", onclick: () => views.set("advanced") }, t("advancedHintShow"), icon("chevronRight", "icon small")),
    ),
  );
}

// A required box hidden in Basic can't show the browser's "fill this in"
// bubble, so a save that trips one opens Advanced and points at it.
function revealInvalid(form, views) {
  form.addEventListener(
    "invalid",
    (event) => {
      if (views.view === "basic" && event.target.closest(".only-advanced")) {
        views.set("advanced", { save: false });
        requestAnimationFrame(() => event.target.reportValidity());
      }
    },
    true,
  );
}

// A settings page: cards of controls, and a save bar that appears when
// something changed. `fields` maps each setting to a function reading its
// value from the form. `after` goes below the form (it isn't saved).
// `heroExtra()` makes what goes on the right of the page title (tabs, say).
function settingsPage({ data, pageId, intro, cards, fields, after = null, heroExtra = () => undefined, views = null }) {
  const guildId = data.guild.id;
  const saved = { ...data.settings };
  const changes = () =>
    Object.fromEntries(
      Object.entries(fields)
        .map(([key, read]) => [key, read(form)])
        .filter(([key, value]) => normalized(value) !== normalized(saved[key])),
    );

  const saveButton = h("button", { class: "primary", type: "submit", title: `${t("save")} (${isMac() ? "⌘" : "Ctrl"} S)`, "aria-keyshortcuts": isMac() ? "Meta+S" : "Control+S" }, t("save"));
  const saveBar = h(
    "div",
    { class: "save-bar", hidden: true, role: "status" },
    h("span", { class: "grow" }, t("unsavedChanges")),
    h(
      "button",
      {
        class: "ghost",
        type: "button",
        onclick: () => {
          state.unsaved = false;
          route();
        },
      },
      t("reset"),
    ),
    saveButton,
  );
  const refresh = () => {
    state.unsaved = Object.keys(changes()).length > 0;
    saveBar.hidden = !state.unsaved;
  };
  const form = h(
    "form",
    {
      class: "settings",
      oninput: refresh,
      onchange: refresh,
      onsubmit: async (event) => {
        event.preventDefault();
        const pending = changes();
        if (Object.keys(pending).length === 0) {
          toast(t("noChanges"));
          return;
        }
        setBusy(saveButton, true);
        try {
          const result = await api(`/api/guilds/${guildId}/settings`, { method: "PUT", body: pending });
          Object.keys(saved).forEach((key) => delete saved[key]);
          Object.assign(saved, result.settings);
          data.settings = result.settings;
          state.cache = { guildId, data, at: Date.now() };
          toast(t("saved"));
          refresh();
          // The sidebar dots and the page's on/off badge follow what was saved.
          state.shell?.nav.replaceChildren(...navLinks(data, pageId).filter(Boolean));
          header.replaceWith((header = pageHero(pageId, intro, data, heroWith())));
        } catch (error) {
          failed(error);
        } finally {
          setBusy(saveButton, false);
        }
      },
    },
    h("div", { class: "settings-cards" }, cards, guideSideCard(pageId, data), views ? advancedHint(views, cards.flat()) : null),
    saveBar,
  );
  const heroWith = () => [views?.control, heroExtra()].filter(Boolean);
  let header = pageHero(pageId, intro, data, heroWith());
  show(guildLayout(data, pageId, header, form, after));
  if (views) {
    revealInvalid(form, views);
    views.apply();
  }
}

// --- Test messages -------------------------------------------------------------
//
// "Send test" buttons post a labelled sample of a message that otherwise only
// appears after a real event (someone joining, a level-up, a log entry), where
// the real one would go, with the person testing as the member. They use what's
// saved, so a page with unsaved changes asks to save first.

const testWhere = (data, entry) => {
  if (entry.dm) {
    return t("testYourDms");
  }
  const channel = data.channels.find((item) => item.id === entry.channelId);
  return channel ? `#${channel.name}` : t("unknownOption", { id: entry.channelId });
};

// Sends one test and says how it went. `extra` goes in the request ({ feedId }).
async function sendTest(guildId, data, kind, button, extra = {}) {
  if (state.unsaved) {
    toast(t("testSaveFirst"), "error");
    return;
  }
  setBusy(button, true);
  try {
    const result = await api(`/api/guilds/${guildId}/test`, { method: "POST", body: { kind, ...extra } });
    const parts = [];
    if (result.sent.length > 0) {
      parts.push(t("testSentTo", { where: result.sent.map((entry) => testWhere(data, entry)).join(", ") }));
    }
    for (const failure of result.failures) {
      parts.push(t(`testFail_${failure.reason}`, { where: testWhere(data, failure) }));
    }
    if (result.skipped > 0) {
      parts.push(t("testLogsSkipped", { count: result.skipped }));
    }
    if (result.nowhere?.length > 0) {
      parts.push(t("testLogsNowhere", { count: result.nowhere.length }));
    }
    toast(parts.join(" "), result.sent.length > 0 && result.failures.length === 0 ? "ok" : "error");
  } catch (error) {
    if (error instanceof ApiError && error.body?.error === "test-unavailable") {
      toast(t(`testReason_${error.body.reason}`), "error");
    } else if (error instanceof ApiError && error.body?.error === "test-cooldown") {
      toast(t("testCooldown", { seconds: Math.ceil((error.body.retryAfterMs ?? 1000) / 1000) }), "error");
    } else {
      failed(error);
    }
  } finally {
    setBusy(button, false);
  }
}

function testButton(guildId, data, kind, label = t("testSend"), extra = {}) {
  const button = h("button", { class: "ghost small test-button", type: "button" }, icon("send", "icon small"), label);
  button.addEventListener("click", () => sendTest(guildId, data, kind, button, extra));
  return button;
}

// A row at the bottom of a card: what the test does, and its button.
function testRow(guildId, data, kind, helpKey) {
  return h("div", { class: "toolbar test-row" }, h("p", { class: "help grow" }, t(helpKey)), testButton(guildId, data, kind));
}

const selectValue = (id) => (form) => form.querySelector(`#${id}`).value || null;
const checkedList = (name) => (form) => {
  const ids = [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((box) => box.value);
  return ids.length > 0 ? ids : null;
};

// The Raid protection page's settings, or null when everything is off
// (no account age, no profile picture check, no spike detection).
function readJoinGate(form) {
  const number = (id) => {
    const text = form.querySelector(`#${id}`).value.trim();
    return text === "" ? null : Number(text);
  };
  const checked = (id) => form.querySelector(`#${id}`).checked;
  const minutes = form.querySelector("#raidLockdownMinutes").value;
  const gate = {
    minAgeDays: number("gateMinAge"),
    noAvatar: checked("gateNoAvatar"),
    action: form.querySelector("#gateAction").value,
    alertJoins: number("gateAlertJoins"),
    windowSeconds: Number(form.querySelector("#raidWindow").value),
    autoLockdown: checked("raidAutoLockdown"),
    lockdownMinutes: minutes === "" ? null : Number(minutes),
    pauseInvites: checked("raidPauseInvites"),
    pauseHours: Number(form.querySelector("#raidPauseHours").value),
    kickRaiders: checked("raidKickRaiders"),
  };
  return gate.minAgeDays === null && !gate.noAvatar && gate.alertJoins === null ? null : gate;
}

// Warning steps, "Automatic punishments for warnings" (moderation/warnThresholds.js):
// one row per step, read as a sentence. They run after every warning,
// automod's included.
const MAX_WARN_THRESHOLDS = 5;
const MAX_STEP_MINUTES = 28 * 24 * 60;
const STEP_UNITS = [
  ["minute", 1],
  ["hour", 60],
  ["day", 24 * 60],
];
// What a server starts from when it has no steps yet.
const SUGGESTED_WARN_STEPS = [
  { count: 3, days: 1, action: "timeout", minutes: 60 },
  { count: 5, days: 30, action: "timeout", minutes: 24 * 60 },
  { count: 8, days: 90, action: "ban" },
];

// 90 -> "90 minutes", 120 -> "2 hours", 2880 -> "2 days", in the page's language.
function stepDuration(minutes) {
  const [unit, size] = [...STEP_UNITS].reverse().find(([, length]) => minutes % length === 0) ?? STEP_UNITS[0];
  return new Intl.NumberFormat(state.language, { style: "unit", unit, unitDisplay: "long" }).format(minutes / size);
}

// "3 warnings within 30 days: time out for 1 hour". A step for 1 warning acts
// on every warning, so its days don't matter.
function warnStepText({ count, days, action, minutes }) {
  const what = action === "timeout" ? t("stepAction_timeout", { duration: stepDuration(minutes) }) : t(`stepAction_${action}`);
  if (count === 1) {
    return t("stepEveryLine", { action: what });
  }
  const window = new Intl.NumberFormat(state.language, { style: "unit", unit: "day", unitDisplay: "long" }).format(days);
  return t("stepLine", { count, window, action: what });
}

function warnThresholdRow(entry, remove) {
  const number = (className, value, min, max, label) =>
    h("input", { class: className, type: "number", min, max, step: 1, required: true, value: String(value), inputMode: "numeric", "aria-label": label });
  const action = h(
    "select",
    { class: "threshold-action", "aria-label": t("thresholdAction") },
    ["timeout", "kick", "ban"].map((value) => h("option", { value, selected: (entry?.action ?? "timeout") === value }, t(`thresholdAction_${value}`))),
  );
  const minutes = entry?.minutes ?? 60;
  const [unitName, unitSize] = [...STEP_UNITS].reverse().find(([, size]) => minutes % size === 0) ?? STEP_UNITS[0];
  const length = number("threshold-length", minutes / unitSize, 1, MAX_STEP_MINUTES / unitSize, t("thresholdLength"));
  const unit = h(
    "select",
    { class: "threshold-unit", "aria-label": t("thresholdUnit") },
    STEP_UNITS.map(([name, size]) => h("option", { value: String(size), selected: name === unitName }, t(`thresholdUnit_${name}`))),
  );
  // Keep the timeout within Discord's 28 days whatever the unit.
  unit.addEventListener("change", () => (length.max = String(MAX_STEP_MINUTES / Number(unit.value))));
  const lengthWrap = h("span", { class: "threshold-part" }, h("span", {}, t("thresholdFor")), length, unit);
  const syncLength = () => (lengthWrap.hidden = action.value !== "timeout");
  action.addEventListener("change", syncLength);
  syncLength();
  const row = h(
    "div",
    { class: "reward-row threshold-row" },
    h(
      "span",
      { class: "threshold-sentence" },
      h("span", { class: "threshold-part" }, h("span", {}, t("thresholdWhen")), number("threshold-count", entry?.count ?? 3, 1, 20, t("thresholdCount"))),
      h("span", { class: "threshold-part" }, h("span", {}, t("thresholdWarningsWithin")), number("threshold-days", entry?.days ?? 30, 1, 365, t("thresholdDays")), h("span", {}, t("thresholdDaysArrow"))),
      h("span", { class: "threshold-part" }, action, lengthWrap),
    ),
    h("button", { class: "ghost small", type: "button", onclick: () => remove(row) }, t("tagRemove")),
  );
  return row;
}

// The rows as saved values. A row's timeout length is converted to minutes.
function readWarnThresholds(form) {
  const rows = [...form.querySelectorAll(".threshold-row")].map((row) => {
    const action = row.querySelector(".threshold-action").value;
    const entry = { count: Number(row.querySelector(".threshold-count").value), days: Number(row.querySelector(".threshold-days").value), action };
    if (action !== "timeout") {
      return entry;
    }
    return { ...entry, minutes: Number(row.querySelector(".threshold-length").value) * Number(row.querySelector(".threshold-unit").value) };
  });
  return rows.length > 0 ? rows.sort((a, b) => a.count - b.count) : null;
}

// "What this means": the steps as plain sentences, in order, with a note when
// two rows have the same number of warnings (the server refuses that).
function warnStepsPreview(form, box) {
  const steps = readWarnThresholds(form) ?? [];
  const valid = steps.filter(
    (step) =>
      Number.isInteger(step.count) && step.count >= 1 && step.count <= 20 && Number.isInteger(step.days) && step.days >= 1 && step.days <= 365 &&
      (step.action !== "timeout" || (Number.isInteger(step.minutes) && step.minutes >= 1 && step.minutes <= MAX_STEP_MINUTES)),
  );
  const counts = steps.map((step) => step.count);
  const duplicate = counts.find((count, index) => counts.indexOf(count) !== index);
  box.hidden = steps.length === 0;
  box.replaceChildren(
    ...[
      h("strong", {}, t("stepPreviewTitle")),
      h("ol", {}, valid.map((step) => h("li", {}, warnStepText(step)))),
      duplicate !== undefined ? h("p", { class: "step-problem" }, icon("alert"), t("stepDuplicate", { count: duplicate })) : null,
      valid.length < steps.length ? h("p", { class: "step-problem" }, icon("alert"), t("stepInvalid")) : null,
      h("p", { class: "help" }, t("stepPreviewNote")),
    ].filter(Boolean),
  );
}

// What counts as a warning, and what doesn't.
function warnStepCounts() {
  const column = (iconName, tone, titleKey, keys) =>
    h("div", { class: `step-counts-col step-counts-${tone}` }, h("strong", {}, icon(iconName), t(titleKey)), h("ul", {}, keys.map((key) => h("li", {}, t(key)))));
  return h(
    "div",
    { class: "step-counts" },
    column("check", "green", "stepCountsTitle", ["stepCounts_warn", "stepCounts_automod"]),
    column("x", "muted", "stepNotCountsTitle", ["stepNotCounts_other", "stepNotCounts_automod"]),
  );
}

async function showModeration(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const thresholds = editableList({
    items: data.settings.warnThresholds ?? [],
    max: MAX_WARN_THRESHOLDS,
    makeRow: warnThresholdRow,
    focus: ".threshold-count",
    emptyKey: "thresholdsNone",
    addKey: "thresholdsAdd",
  });
  const stepsPreview = h("div", { class: "step-preview", "aria-live": "polite" });
  const refreshSteps = () => {
    const form = stepsPreview.closest("form");
    if (form) {
      warnStepsPreview(form, stepsPreview);
    }
    suggestSteps.hidden = thresholds.list.children.length > 0;
  };
  // Offered while there are no steps: a sensible ladder to start from.
  const suggestSteps = h(
    "div",
    { class: "step-suggest" },
    h("p", { class: "help" }, t("thresholdsSuggestHelp", { steps: SUGGESTED_WARN_STEPS.map(warnStepText).join(" · ") })),
    h(
      "button",
      {
        class: "ghost small",
        type: "button",
        onclick: () => {
          thresholds.set(SUGGESTED_WARN_STEPS);
          thresholds.list.dispatchEvent(new Event("input", { bubbles: true }));
        },
      },
      t("thresholdsSuggest"),
    ),
  );
  for (const type of ["input", "change"]) {
    thresholds.list.addEventListener(type, () => queueMicrotask(refreshSteps));
  }
  thresholds.addButton.addEventListener("click", () => queueMicrotask(refreshSteps));
  // The form exists once the page is built.
  queueMicrotask(refreshSteps);
  const roles = roleOptions(data);
  const rolePicker = (key) => picker({ id: key, options: roles, value: data.settings[key], emptyLabel: t("notSet") });
  const views = pageViews("moderation");
  settingsPage({
    data,
    pageId: "moderation",
    views,
    intro: t("moderationIntro"),
    cards: [
      card(
        t("sectionRoles"),
        "shield",
        "red",
        field("staffRole", "staffRoleHelp", rolePicker("staffRoleId")),
        field("modRole", "modRoleHelp", rolePicker("modRoleId")),
      ),
      onlyIn("advanced", card(t("sectionQuarantine"), "lock", "amber", field("quarantineRole", "quarantineRoleHelp", rolePicker("quarantineRoleId")))),
      onlyIn("advanced", card(
        t("sectionDehoist"),
        "edit",
        "cyan",
        h(
          "label",
          { class: "switch-card" },
          h("span", { class: "switch-text" }, h("strong", {}, t("dehoistOn")), h("span", { class: "help" }, t("dehoistHelp"))),
          h("span", { class: "switch" }, h("input", { id: "dehoist", type: "checkbox", role: "switch", checked: data.settings.dehoist === true, "aria-label": t("dehoistOn") })),
        ),
      )),
      card(
        t("thresholdsTitle"),
        "alert",
        "red",
        h("p", { class: "help" }, t("thresholdsHelp")),
        warnStepCounts(),
        h("div", { class: "toolbar" }, thresholds.count, h("span", { class: "grow" }), thresholds.addButton),
        thresholds.empty,
        suggestSteps,
        thresholds.list,
        stepsPreview,
      ),
      card(
        t("sectionModLog"),
        "list",
        "blue",
        field(
          "modLogChannel",
          "modLogChannelHelp",
          picker({
            id: "modLogChannelId",
            options: postableChannels(data),
            value: data.settings.modLogChannelId,
            emptyLabel: t("useLogsChannel"),
          }),
        ),
      ),
    ],
    fields: {
      staffRoleId: selectValue("staffRoleId"),
      modRoleId: selectValue("modRoleId"),
      quarantineRoleId: selectValue("quarantineRoleId"),
      modLogChannelId: selectValue("modLogChannelId"),
      warnThresholds: readWarnThresholds,
      dehoist: (form) => form.querySelector("#dehoist").checked || null,
    },
  });
}

// --- Raid protection -------------------------------------------------------------

// Defaults the page shows when raid protection was never set up (raid/raid.js).
const RAID_DEFAULTS = {
  minAgeDays: null,
  noAvatar: false,
  action: "kick",
  alertJoins: null,
  windowSeconds: 60,
  autoLockdown: false,
  lockdownMinutes: 30,
  pauseInvites: false,
  pauseHours: 2,
  kickRaiders: false,
};
const RAID_WINDOWS = [10, 20, 30, 60, 120, 300];
const RAID_LOCKDOWN_MINUTES = [15, 30, 60, 120, 360, 720, 1440];
const RAID_PAUSE_HOURS = [1, 2, 4, 6, 12, 24];
// Discord's verification levels, 0-4, and the lowest one the page calls good.
const VERIFICATION_LEVELS = ["none", "low", "medium", "high", "highest"];
const GOOD_VERIFICATION = 2;
// How long the page waits for the bot to pick up a lockdown request.
const RAID_POLL_MS = 2000;
const RAID_EVENT_ICONS = { spike: ["zap", "red"], flagged: ["userX", "amber"], raidKick: ["userX", "red"], lockdown: ["lock", "red"], end: ["lock", "green"], invites: ["link", "blue"] };

const minutesLabel = (minutes) => formatDuration(minutes * 60 * 1000);
const raidName = (raid, userId) => (userId ? (raid.names?.[userId] ?? t("raidUnknownUser", { id: userId })) : null);

// "Stand-alone" (not part of the save form) buttons and pickers in the status card.
function raidStatusCard(guildId, data, raid, refresh) {
  const { lockdown, pending, native } = raid;
  const busy = Boolean(pending);
  const invitesPaused = native.invitesPausedUntil;
  const state = lockdown ? "locked" : busy ? "pending" : "calm";
  const headline = {
    locked: lockdown?.auto ? t("raidStateLockedAuto") : t("raidStateLocked"),
    pending: t(pending?.action === "end" ? "raidStateEnding" : "raidStateLocking"),
    calm: t("raidStateCalm"),
  }[state];
  const details = [];
  if (lockdown) {
    details.push(
      t(lockdown.auto ? "raidLockedSinceAuto" : "raidLockedSince", { date: formatDate(lockdown.startedAt), count: lockdown.count, user: raidName(raid, lockdown.by) ?? "" }),
    );
    details.push(lockdown.endsAt ? t("raidLockedEnds", { date: formatDate(lockdown.endsAt) }) : t("raidLockedNoEnd"));
    if (lockdown.reason) {
      details.push(t("raidLockedReason", { reason: lockdown.reason }));
    }
  } else if (!busy) {
    details.push(raid.on ? t("raidCalmOn") : t("raidCalmOff"));
  } else {
    details.push(t("raidWaitingForBot"));
  }
  if (invitesPaused) {
    details.push(t("raidInvitesPausedUntil", { date: formatDate(invitesPaused) }));
  }

  // Lock down: a reason and how long, then the button.
  const reason = h("input", { type: "text", maxlength: 300, placeholder: t("raidReasonPlaceholder"), "aria-label": t("raidReason") });
  const duration = h(
    "select",
    { "aria-label": t("raidLockFor") },
    h("option", { value: "" }, t("raidUntilEnded")),
    RAID_LOCKDOWN_MINUTES.map((minutes) => h("option", { value: minutes, selected: minutes === 60 }, t("raidFor", { time: minutesLabel(minutes) }))),
  );
  const ask = async (button, path, body) => {
    setBusy(button, true);
    try {
      const { request } = await api(`/api/guilds/${guildId}/raid/${path}`, { method: "POST", body });
      toast(t("raidRequestSent"));
      await refresh(request.id);
    } catch (error) {
      const code = error instanceof ApiError ? error.body?.error : null;
      if (code === "lockdown-running" || code === "not-locked" || code === "request-pending") {
        toast(t(`raidError_${code}`), "error");
        await refresh();
      } else {
        failed(error);
      }
    } finally {
      setBusy(button, false);
    }
  };
  const lockButton = h("button", { type: "button", class: "danger", disabled: busy }, icon("lock", "icon small"), t("raidLockNow"));
  lockButton.addEventListener("click", () => {
    if (!confirm(t("raidLockConfirm"))) {
      return;
    }
    ask(lockButton, "lockdown", { reason: reason.value.trim() || null, minutes: duration.value === "" ? null : Number(duration.value) });
  });
  const endButton = h("button", { type: "button", class: "primary", disabled: busy }, icon("check", "icon small"), t("raidEndNow"));
  endButton.addEventListener("click", () => ask(endButton, "end", {}));

  // Invites: Discord's own Security Actions, through the bot.
  const hours = h(
    "select",
    { "aria-label": t("raidPauseFor") },
    RAID_PAUSE_HOURS.map((value) => h("option", { value, selected: value === 2 }, t("raidFor", { time: formatDuration(value * 3600 * 1000) }))),
  );
  const setInvites = async (button, value) => {
    setBusy(button, true);
    try {
      await api(`/api/guilds/${guildId}/raid/invites`, { method: "POST", body: { hours: value } });
      toast(t(value > 0 ? "raidInvitesPausedToast" : "raidInvitesOpenToast"));
      await refresh();
    } catch (error) {
      if (error instanceof ApiError && error.body?.error === "bot-needs-manage-guild") {
        toast(t("raidInvitesNeedsManageGuild"), "error");
      } else {
        failed(error);
      }
    } finally {
      setBusy(button, false);
    }
  };
  const pauseButton = h("button", { type: "button", class: "ghost" }, icon("link", "icon small"), t("raidPauseInvites"));
  pauseButton.addEventListener("click", () => setInvites(pauseButton, Number(hours.value)));
  const openButton = h("button", { type: "button", class: "ghost" }, icon("link", "icon small"), t("raidOpenInvites"));
  openButton.addEventListener("click", () => setInvites(openButton, 0));
  const canPause = raid.bot?.manageGuild !== false;

  return h(
    "section",
    { class: `card span-all raid-status raid-${state}` },
    h(
      "div",
      { class: "raid-state" },
      iconChip(state === "calm" ? "shieldCheck" : "lock", state === "calm" ? "green" : state === "pending" ? "amber" : "red"),
      h("div", { class: "grow" }, h("h2", { class: "raid-headline" }, headline), details.map((line) => h("p", { class: "help" }, line))),
    ),
    h(
      "div",
      { class: "raid-actions" },
      lockdown
        ? h("div", { class: "raid-action" }, h("strong", {}, t("raidEndTitle")), h("p", { class: "help" }, t("raidEndHelp")), h("div", { class: "toolbar" }, endButton))
        : h(
            "div",
            { class: "raid-action" },
            h("strong", {}, t("raidLockTitle")),
            h("p", { class: "help" }, t("raidLockHelp")),
            h("div", { class: "toolbar raid-lock-row" }, reason, duration, lockButton),
          ),
      h(
        "div",
        { class: "raid-action" },
        h("strong", {}, t("raidInvitesTitle")),
        h("p", { class: "help" }, canPause ? t("raidInvitesHelp") : t("raidInvitesNoPermission")),
        invitesPaused || canPause ? h("div", { class: "toolbar" }, invitesPaused ? openButton : [hours, pauseButton]) : null,
      ),
    ),
    h(
      "div",
      { class: "stats raid-tiles" },
      tile("userPlus", "blue", formatNumber(raid.joins.lastHour), t("raidStatJoinsHour")),
      tile("users", "cyan", formatNumber(raid.joins.lastDay), t("raidStatJoinsDay")),
      tile("userX", "amber", formatNumber(raid.counts.flagged7d), t("raidStatCaught")),
      tile("zap", "red", formatNumber(raid.counts.spikes30d), t("raidStatSpikes")),
    ),
    pending || lockdown ? null : testRow(guildId, data, "raid", "raidTestHelp"),
  );
}

// Joins per hour for the last 24 hours, hours with a spike in red.
function raidJoinsChart(raid) {
  const counts = raid.joins.perHour;
  const max = Math.max(1, ...counts);
  const width = 10;
  const height = 100;
  const now = Date.now();
  const hourStart = (index) => now - (counts.length - index) * 3600 * 1000;
  const spikeHours = new Set(
    raid.events.filter((event) => event.kind === "spike" && now - event.at < counts.length * 3600 * 1000).map((event) => counts.length - 1 - Math.floor((now - event.at) / 3600_000)),
  );
  const threshold = raid.gate.alertJoins;
  const bars = counts.map((count, index) => {
    const size = (count / max) * (height - 4);
    return svg(
      "g",
      { class: "bar" },
      svg("title", {}, `${formatDate(hourStart(index))} · ${t("raidJoinsCount", { count: formatNumber(count) })}`),
      svg("rect", { x: index * width, y: 0, width, height, class: "bar-hit" }),
      count > 0 ? svg("rect", { x: index * width + 1.5, y: (height - size).toFixed(2), width: width - 3, height: size.toFixed(2), rx: 1.5, class: `seg ${spikeHours.has(index) ? "raid-spike" : "raid-join"}` }) : null,
    );
  });
  const grid = [0.25, 0.5, 0.75].map((fraction) => svg("line", { x1: 0, x2: counts.length * width, y1: height * fraction, y2: height * fraction, class: "grid" }));
  return card(
    t("raidJoinsTitle"),
    "chart",
    "blue",
    h("p", { class: "help" }, threshold ? t("raidJoinsHelpOn", { count: threshold, seconds: raid.gate.windowSeconds }) : t("raidJoinsHelpOff")),
    h(
      "div",
      { class: "chart raid-chart" },
      h("span", { class: "chart-max" }, formatNumber(max)),
      svg("svg", { viewBox: `0 0 ${counts.length * width} ${height}`, preserveAspectRatio: "none", role: "img", "aria-label": t("raidJoinsTitle") }, grid, bars),
      h("div", { class: "chart-axis" }, h("span", {}, t("raidHoursAgo", { count: 24 })), h("span", {}, t("raidHoursAgo", { count: 12 })), h("span", {}, t("raidNow"))),
    ),
  );
}

// The newest joins: who, when, how old the account is, and whether the gate would catch them.
function raidRecentJoins(guildId, raid) {
  const rows = raid.recentJoins.map((join) => {
    const name = raidName(raid, join.userId);
    const badges = [
      join.caught === "age" ? h("span", { class: "badge badge-amber" }, t("raidBadgeNew")) : null,
      join.noAvatar ? h("span", { class: "badge" }, t("raidBadgeNoAvatar")) : null,
      join.present === false ? h("span", { class: "badge" }, t("raidBadgeLeft")) : null,
    ].filter(Boolean);
    return h(
      "a",
      { class: "raid-join", href: memberLink(guildId, join.userId) },
      iconChip(join.caught ? "userX" : "user", join.caught ? "amber" : "blue", "sm"),
      h(
        "span",
        { class: "raid-join-who grow" },
        h("strong", {}, name ?? join.userId),
        h("span", { class: "help" }, t("raidJoinLine", { joined: formatAgo(join.at), age: formatAgo(join.createdAt) })),
      ),
      badges.length > 0 ? h("span", { class: "badges" }, badges) : null,
    );
  });
  return card(
    t("raidRecentTitle"),
    "userPlus",
    "cyan",
    h("p", { class: "help" }, t("raidRecentHelp")),
    rows.length > 0 ? h("div", { class: "raid-joins" }, rows) : h("p", { class: "muted empty" }, t("raidRecentEmpty")),
  );
}

// Discord's own protection, read from the server: what's set, and what we'd suggest.
function raidNativeCard(guildId, data, raid) {
  const { native } = raid;
  const level = native.verificationLevel;
  const alertsChannel = native.safetyAlertsChannelId ? data.channels.find((channel) => channel.id === native.safetyAlertsChannelId) : null;
  const row = (ok, title, value, help) =>
    h(
      "li",
      { class: `raid-check ${ok === null ? "info" : ok ? "ok" : "warn"}` },
      h("span", { class: "raid-check-icon", "aria-hidden": "true" }, icon(ok === null ? "shield" : ok ? "check" : "alert", "icon small")),
      h("span", { class: "grow" }, h("strong", {}, title), h("span", { class: "help" }, help)),
      h("span", { class: "raid-check-value" }, value),
    );
  return card(
    t("raidNativeTitle"),
    "shieldCheck",
    "purple",
    h("p", { class: "help" }, t("raidNativeHelp")),
    h(
      "ul",
      { class: "raid-checks" },
      level === null
        ? null
        : row(level >= GOOD_VERIFICATION, t("raidNativeVerification"), t(`verificationLevel_${VERIFICATION_LEVELS[level] ?? "none"}`), t("raidNativeVerificationHelp")),
      native.community
        ? row(Boolean(alertsChannel || native.safetyAlertsChannelId), t("raidNativeAlerts"), alertsChannel ? `#${alertsChannel.name}` : native.safetyAlertsChannelId ? t("raidNativeSet") : t("raidNativeNotSet"), t("raidNativeAlertsHelp"))
        : row(null, t("raidNativeAlerts"), t("raidNativeNeedsCommunity"), t("raidNativeAlertsHelp")),
      native.mfaLevel === null ? null : row(native.mfaLevel === 1, t("raidNative2fa"), t(native.mfaLevel === 1 ? "featureOn" : "featureOff"), t("raidNative2faHelp")),
      row(null, t("raidNativeInvites"), native.invitesPausedUntil ? t("raidNativePausedUntil", { date: formatDate(native.invitesPausedUntil) }) : t("raidNativeOpen"), t("raidNativeInvitesHelp")),
      native.raidDetectedAt && Date.now() - native.raidDetectedAt < 7 * DAY_MS
        ? row(false, t("raidNativeDetected"), formatAgo(native.raidDetectedAt), t("raidNativeDetectedHelp"))
        : null,
      native.community ? row(null, t("raidNativeOnboarding"), t("raidNativeOnboardingValue"), t("raidNativeOnboardingHelp")) : null,
    ),
  );
}

// What raid protection saw and did, newest first.
function raidHistoryCard(guildId, raid) {
  const describe = (event) => {
    const d = event.detail ?? {};
    const who = raidName(raid, event.userId ?? d.by) ?? t("raidAuto");
    switch (event.kind) {
      case "spike":
        return t("raidEvent_spike", { count: d.joins ?? 0, seconds: d.seconds ?? 60 }) + (d.actions?.length ? ` · ${d.actions.map((action) => t(`raidEventAction_${action}`)).join(", ")}` : "");
      case "flagged":
        return t(`raidEvent_flagged_${d.action ?? "alerted"}`, { user: who, why: d.reason === "avatar" ? t("raidWhyAvatar") : t("raidWhyAge", { days: d.ageDays ?? 0 }) });
      case "raidKick":
        return t("raidEvent_raidKick", { count: d.count ?? 1 });
      case "lockdown":
        return t(d.auto ? "raidEvent_lockdownAuto" : "raidEvent_lockdown", { user: who, count: d.count ?? 0 });
      case "end":
        return t(d.auto ? "raidEvent_endAuto" : "raidEvent_end", { user: who, count: d.restored ?? 0 });
      case "invites":
        return d.until ? t(d.auto ? "raidEvent_invitesAuto" : "raidEvent_invites", { user: who, date: formatDate(d.until) }) : t("raidEvent_invitesOpen", { user: who });
      default:
        return event.kind;
    }
  };
  const rows = raid.events.map((event) => {
    const [iconName, tone] = RAID_EVENT_ICONS[event.kind] ?? ["shield", "gray"];
    const userId = event.kind === "flagged" ? event.userId : null;
    return h(
      "li",
      { class: "raid-event" },
      iconChip(iconName, tone, "sm"),
      h("span", { class: "grow" }, userId ? h("a", { href: memberLink(guildId, userId) }, describe(event)) : describe(event)),
      h("time", { class: "help", datetime: new Date(event.at).toISOString(), title: formatDate(event.at) }, formatAgo(event.at)),
    );
  });
  const history = card(
    t("raidHistoryTitle"),
    "clock",
    "gray",
    h("p", { class: "help" }, t("raidHistoryHelp")),
    rows.length > 0 ? h("ol", { class: "raid-events" }, rows) : h("p", { class: "muted empty" }, t("raidHistoryEmpty")),
  );
  history.classList.add("span-all");
  return history;
}

async function showRaid(guildId) {
  const [data, raid] = await Promise.all([loadManagedGuild(guildId), api(`/api/guilds/${guildId}/raid`)]);
  if (!data) {
    return;
  }
  const gate = { ...RAID_DEFAULTS, ...(data.settings.joinGate ?? {}) };
  const alertChannel = raid.alertChannelId ? data.channels.find((channel) => channel.id === raid.alertChannelId) : null;
  const switchCard = (id, iconName, titleKey, helpKey, checked, extra = null) =>
    h(
      "div",
      { class: "raid-switch" },
      h(
        "label",
        { class: "switch-card" },
        iconChip(iconName, "red", "sm"),
        h("span", { class: "switch-text grow" }, h("strong", {}, t(titleKey)), h("span", { class: "help" }, t(helpKey))),
        h("span", { class: "switch" }, h("input", { id, type: "checkbox", role: "switch", checked, "aria-label": t(titleKey) })),
      ),
      extra,
    );

  // The status card is redrawn in place when the bot answers, so unsaved settings stay.
  let statusCard;
  let polling = 0;
  const refresh = async (requestId) => {
    const run = ++polling;
    const deadline = Date.now() + (raid.requestTtlMs ?? 120_000);
    for (;;) {
      const fresh = await api(`/api/guilds/${guildId}/raid`);
      if (run !== polling || !statusCard.isConnected) {
        return;
      }
      Object.assign(raid, fresh);
      const replacement = raidStatusCard(guildId, data, raid, refresh);
      statusCard.replaceWith(replacement);
      statusCard = replacement;
      const waiting = requestId && fresh.lastRequest?.id === requestId && !fresh.lastRequest.doneAt;
      if (requestId && fresh.lastRequest?.id === requestId && fresh.lastRequest.doneAt) {
        const status = fresh.lastRequest.result?.status ?? "failed";
        toast(t(`raidResult_${status}`, { count: fresh.lastRequest.result?.count ?? fresh.lastRequest.result?.restored ?? 0 }), status === "done" ? "ok" : "error");
      }
      if (!waiting || Date.now() > deadline) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, RAID_POLL_MS));
    }
  };
  statusCard = raidStatusCard(guildId, data, raid, refresh);

  const missing = raid.bot
    ? [
        !raid.bot.kick && (gate.action === "kick" || gate.kickRaiders) ? t("permKick") : null,
        !raid.bot.ban && gate.action === "ban" ? t("permBan") : null,
        !(raid.bot.manageChannels && raid.bot.manageRoles) ? `${t("permManageChannels")} + ${t("permManageRoles")}` : null,
      ].filter(Boolean)
    : [];

  const views = pageViews("raid");
  settingsPage({
    data,
    pageId: "raid",
    views,
    intro: t("raidIntro"),
    cards: [
      statusCard,
      missing.length > 0 ? h("p", { class: "tip danger span-all" }, icon("alert"), h("span", {}, t("raidBotMissing", { permissions: missing.join(", ") }))) : null,
      card(
        t("raidGateTitle"),
        "userX",
        "red",
        h("p", { class: "help" }, t("raidGateHelp")),
        h(
          "div",
          { class: "rule-body" },
          field("gateMinAge", "gateMinAgeHelp", h("input", { id: "gateMinAge", type: "number", min: 1, max: 365, step: 1, placeholder: t("off"), value: gate.minAgeDays ?? "" })),
          field(
            "gateAction",
            "gateActionHelp",
            h(
              "select",
              { id: "gateAction" },
              ["kick", "ban", "alert"].map((action) => h("option", { value: action, selected: gate.action === action }, t(`gateAction_${action}`))),
            ),
          ),
        ),
        switchCard("gateNoAvatar", "image", "gateNoAvatar", "gateNoAvatarHelp", gate.noAvatar),
        h("p", { class: "help" }, t("raidGateNote")),
      ),
      card(
        t("raidAlertTitle"),
        "zap",
        "amber",
        h("p", { class: "help" }, t("raidAlertHelp")),
        h(
          "div",
          { class: "rule-body" },
          field("gateAlertJoins", "gateAlertJoinsHelp", h("input", { id: "gateAlertJoins", type: "number", min: 3, max: 100, step: 1, placeholder: t("off"), value: gate.alertJoins ?? "" })),
          field(
            "raidWindow",
            "raidWindowHelp",
            h("select", { id: "raidWindow" }, RAID_WINDOWS.map((seconds) => h("option", { value: seconds, selected: gate.windowSeconds === seconds }, t("raidWithin", { time: formatDuration(seconds * 1000) })))),
          ),
        ),
        h("p", { class: "field-label raid-then" }, t("raidWhenSpike")),
        h(
          "div",
          { class: "raid-switches" },
          switchCard(
            "raidAutoLockdown",
            "lock",
            "raidAutoLockdown",
            "raidAutoLockdownHelp",
            gate.autoLockdown,
            field(
              "raidLockdownMinutes",
              null,
              h(
                "select",
                { id: "raidLockdownMinutes" },
                h("option", { value: "", selected: gate.lockdownMinutes === null }, t("raidUntilEnded")),
                RAID_LOCKDOWN_MINUTES.map((minutes) => h("option", { value: minutes, selected: gate.lockdownMinutes === minutes }, t("raidFor", { time: minutesLabel(minutes) }))),
              ),
            ),
          ),
          switchCard(
            "raidPauseInvites",
            "link",
            "raidAutoInvites",
            raid.bot?.manageGuild === false ? "raidAutoInvitesNoPermission" : "raidAutoInvitesHelp",
            gate.pauseInvites,
            field(
              "raidPauseHours",
              null,
              h("select", { id: "raidPauseHours" }, RAID_PAUSE_HOURS.map((value) => h("option", { value, selected: gate.pauseHours === value }, t("raidFor", { time: formatDuration(value * 3600 * 1000) })))),
            ),
          ),
          switchCard("raidKickRaiders", "userX", "raidAutoKick", "raidAutoKickHelp", gate.kickRaiders),
        ),
        h(
          "p",
          { class: "help raid-alert-where" },
          icon("bell", "icon small"),
          alertChannel ? t("raidAlertsGoTo", { channel: `#${alertChannel.name}` }) : t("raidAlertsNowhere"),
          " ",
          h("a", { href: `/g/${guildId}/logging` }, t("raidAlertsChange")),
        ),
      ),
      onlyIn("advanced", raidJoinsChart(raid)),
      onlyIn("advanced", raidRecentJoins(guildId, raid)),
      onlyIn("advanced", raidNativeCard(guildId, data, raid)),
      onlyIn("advanced", card(
        t("raidLockdownTitle"),
        "lock",
        "gray",
        h("p", { class: "help" }, t("raidLockdownHelp")),
        h("ul", { class: "raid-facts" }, ["raidFactWhat", "raidFactStaff", "raidFactRestore", "raidFactNotice", "raidFactCommands"].map((key) => h("li", {}, t(key)))),
      )),
      onlyIn("advanced", raidHistoryCard(guildId, raid)),
    ],
    fields: { joinGate: readJoinGate },
  });
  // Spike responses only matter with spike detection on.
  const form = document.querySelector(".content form.settings");
  const joins = form?.querySelector("#gateAlertJoins");
  const sync = () => {
    const off = joins.value.trim() === "";
    form.querySelectorAll(".raid-switches input, .raid-switches select, #raidWindow").forEach((control) => {
      control.disabled = off;
    });
    form.querySelector(".raid-switches")?.classList.toggle("is-off", off);
  };
  if (joins) {
    joins.addEventListener("input", sync);
    sync();
  }
}

// --- Anti-nuke ------------------------------------------------------------------

const NUKE_ACTIONS = ["channelDelete", "channelCreate", "roleDelete", "ban", "kick", "webhookCreate"];
const NUKE_ACTION_ICONS = { channelDelete: "hash", channelCreate: "plus", roleDelete: "layers", ban: "gavel", kick: "userX", webhookCreate: "zap" };
const MAX_TRUSTED = 25;

// One trusted person: their name (once known) over their user ID, and a remove button.
// Password managers are told to leave the ID box alone, so they don't put their
// own button inside it.
function trustedRow(userId, names, onRemove) {
  const known = userId && names[userId] ? names[userId] : "";
  const row = h(
    "div",
    { class: "trusted-row" },
    iconChip("user", "green", "sm"),
    h(
      "span",
      { class: "trusted-who" },
      h("span", { class: "trusted-name" }, known),
      h("input", {
        class: "trusted-id",
        type: "text",
        inputmode: "numeric",
        pattern: "\\d{17,20}",
        required: true,
        autocomplete: "off",
        "data-1p-ignore": "",
        "data-lpignore": "true",
        "data-bwignore": "",
        "data-form-type": "other",
        placeholder: t("antinukeUserId"),
        value: userId ?? "",
        "aria-label": known ? `${t("antinukeUserId")}: ${known}` : t("antinukeUserId"),
      }),
    ),
    h("button", { class: "ghost small icon-button", type: "button", title: t("tagRemove"), "aria-label": t("tagRemove"), onclick: () => onRemove(row) }, icon("x", "icon small")),
  );
  return row;
}

function readAntiNuke(form) {
  const number = (action) => Number(form.querySelector(`[data-limit="${action}"]`).value);
  return {
    enabled: form.querySelector("#antinukeEnabled").checked,
    punishment: form.querySelector("#antinukePunishment").value,
    limits: Object.fromEntries(NUKE_ACTIONS.map((action) => [action, number(action)])),
    trustedUserIds: [...new Set([...form.querySelectorAll(".trusted-id")].map((input) => input.value.trim()).filter(Boolean))],
  };
}

async function showAntiNuke(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const config = data.settings.antiNuke;
  const owner = data.isOwner;
  const trusted = editableList({
    items: config.trustedUserIds,
    max: MAX_TRUSTED,
    makeRow: (userId, remove) => trustedRow(userId, data.people ?? {}, remove),
    focus: ".trusted-id",
    emptyKey: "antinukeNoTrusted",
    addKey: "antinukeAddTrusted",
  });
  // A dashed "Add person" button under the list, and the count beside the card's title.
  trusted.addButton.className = "add-row";
  trusted.addButton.prepend(icon("plus", "icon small"));
  const trustedCard = card(t("antinukeTrusted"), "users", "green", h("p", { class: "help" }, t("antinukeTrustedHelp")), trusted.empty, trusted.list, trusted.addButton);
  trustedCard.querySelector(".card-title").append(trusted.count);
  // One wrapper, so the page lays out its own grid: the switch and what happens
  // across the top, then the limits and the trusted people side by side.
  const cards = h(
    "div",
    { class: "antinuke-layout" },
    owner ? null : h("p", { class: "tip antinuke-lock" }, icon("lock"), h("span", {}, t("antinukeOwnerOnly"))),
    h(
      "section",
      { class: "card antinuke-status" },
      h(
        "label",
        { class: "switch-card" },
        iconChip("shieldCheck", "purple"),
        h("span", { class: "switch-text grow" }, h("strong", {}, t("antinukeMaster")), h("span", { class: "help" }, t("antinukeMasterHelp"))),
        h("span", { class: "switch" }, h("input", { id: "antinukeEnabled", type: "checkbox", role: "switch", checked: config.enabled, "aria-label": t("antinukeMaster") })),
      ),
      field(
        "antinukePunishment",
        "antinukePunishmentHelp",
        h(
          "select",
          { id: "antinukePunishment" },
          ["strip", "kick", "ban"].map((value) => h("option", { value, selected: config.punishment === value }, t(`antinukePunishment_${value}`))),
        ),
      ),
    ),
    card(
      t("antinukeLimits"),
      "alert",
      "red",
      h("p", { class: "help" }, t("antinukeLimitsHelp")),
      h(
        "div",
        { class: "limit-grid" },
        NUKE_ACTIONS.map((action) =>
          h(
            "label",
            { class: "limit" },
            iconChip(NUKE_ACTION_ICONS[action], "red", "sm"),
            h("span", { class: "grow" }, t(`antinukeAction_${action}`)),
            h("input", { type: "number", min: 2, max: 50, step: 1, required: true, value: config.limits[action], "data-limit": action, "aria-label": t(`antinukeAction_${action}`) }),
          ),
        ),
      ),
    ),
    trustedCard,
  );
  settingsPage({ data, pageId: "antinuke", intro: t("antinukeIntro"), cards, fields: { antiNuke: readAntiNuke } });
  if (!owner) {
    document.querySelectorAll(".content form.settings :is(input, select, button)").forEach((control) => {
      control.disabled = true;
    });
  }
}

// Where each log goes (logs/logRoutes.js). Every kind of entry can have its own
// channel; groups ("All moderation cases") cover the kinds under them. Server
// and ticket events reuse the names of their on/off switches.
const ticketRouteOf = (event) => `ticket${event[0].toUpperCase()}${event.slice(1)}`;
const LOG_ROUTE_SECTIONS = [
  { section: "logs", items: [{ route: "commands" }, { route: "botDeletions" }, { route: "dashboard" }] },
  {
    section: "modLog",
    items: [
      { route: "cases", children: ["caseBan", "caseSoftban", "caseUnban", "caseKick", "caseTimeout", "caseUntimeout", "caseWarn", "caseNote"] },
      { route: "modActions", children: ["warningsCleared", "channelLock", "slowmode", "roleChange", "nicknameChange", "purge", "massRole", "tempRole", "quarantine"] },
      { route: "automod" },
      { route: "protection", children: ["raidAlert", "raidLockdown", "antiNuke"] },
    ],
  },
  { section: "serverLog", items: LOG_EVENT_GROUPS.map((group) => ({ route: group.id, children: group.events })) },
  { section: "ticketLog", items: TICKET_EVENTS.map((event) => ({ route: ticketRouteOf(event), label: `ticketEvent_${event}` })) },
];
const routeLabel = (item) => t(item.label ?? (LOG_EVENTS.includes(item.route) ? `logEvent_${item.route}` : `logRoute_${item.route}`));
// A field whose label is already translated text.
const labelled = (text, control) => h("label", { class: "field" }, h("span", { class: "field-label" }, text), control);

// The "Where each log goes" card. Each picker's empty choice says where that
// kind of entry goes when it's left alone, and follows the channels picked
// above as they change. Returns { element, read(form) }.
function logRoutesCard(data, settings) {
  const saved = settings.logRoutes ?? {};
  const postable = postableChannels(data);
  const channelName = (id) => {
    const channel = data.channels.find((entry) => entry.id === id);
    return channel ? `#${channel.name}` : t("unknownOption", { id });
  };
  const pickers = new Map(); // route -> select
  const routePicker = (route) => {
    const select = picker({ id: `route-${route}`, options: postable, value: saved[route], emptyLabel: "" });
    select.dataset.route = route;
    pickers.set(route, select);
    return select;
  };

  const counts = new Map(); // section -> element showing how many have their own channel
  const defaults = new Map(); // section -> element showing the section's channel
  const sections = LOG_ROUTE_SECTIONS.map(({ section, items }) => {
    const count = h("span", { class: "badge" });
    const where = h("span", { class: "help" });
    counts.set(section, count);
    defaults.set(section, where);
    const routes = items.flatMap((item) => [item.route, ...(item.children ?? [])]);
    const reset = h(
      "button",
      {
        class: "ghost small",
        type: "button",
        onclick: (event) => {
          routes.forEach((route) => (pickers.get(route).value = ""));
          event.currentTarget.dispatchEvent(new Event("change", { bubbles: true }));
        },
      },
      t("logRoutesReset"),
    );
    // Groups get their own block; the kinds between them share one grid.
    const body = [];
    let simple = [];
    const flush = () => {
      if (simple.length > 0) {
        body.push(h("div", { class: "route-grid" }, simple));
        simple = [];
      }
    };
    for (const item of items) {
      if (!item.children) {
        simple.push(labelled(routeLabel(item), routePicker(item.route)));
        continue;
      }
      flush();
      body.push(
        h(
          "div",
          { class: "route-group" },
          h("div", { class: "route-grid" }, labelled(t("logRouteAll", { group: routeLabel(item) }), routePicker(item.route))),
          h(
            "div",
            { class: "route-grid route-children" },
            item.children.map((route) => labelled(routeLabel({ route }), routePicker(route))),
          ),
        ),
      );
    }
    flush();
    return h(
      "details",
      { class: "route-section collapsible", open: routes.some((route) => saved[route]) },
      h(
        "summary",
        {},
        h("span", { class: "route-summary" }, h("strong", {}, t(`logRouteSection_${section}`)), where),
        count,
      ),
      h("div", { class: "toolbar" }, h("p", { class: "help grow" }, t(`logRouteSectionHelp_${section}`)), reset),
      body,
    );
  });

  // Where each section's entries go when nothing more specific is picked.
  const value = (form, id) => form.querySelector(`#${id}`)?.value || "";
  const sectionChannel = (form, section) => {
    const logs = value(form, "logsChannelId");
    const modLog = value(form, "modLogChannelId") || logs;
    if (section === "logs") {
      return logs;
    }
    if (section === "modLog") {
      return modLog;
    }
    if (section === "serverLog") {
      return value(form, "serverLogChannelId");
    }
    // Tickets: the ticket log channel, else "mod actions" if picked, else the mod-log channel.
    return value(form, "ticketLogChannelId") || pickers.get("modActions").value || modLog;
  };

  const element = h("div", { class: "route-sections" }, sections);
  const refresh = () => {
    const form = element.closest("form") ?? document;
    for (const { section, items } of LOG_ROUTE_SECTIONS) {
      const fallback = sectionChannel(form, section);
      defaults.get(section).textContent = fallback
        ? t("logRouteGoesTo", { channel: channelName(fallback) })
        : t("logRouteNowhereShort");
      // The first option says only "Default" (or "Same as group"), so it fits on a
      // phone; the section's summary names the channel, and so does the tooltip.
      const setDefault = (select, short, full) => {
        select.options[0].textContent = short;
        select.options[0].title = full;
        select.title = select.value ? "" : full;
      };
      const label = (channel) => (channel ? t("logRouteDefault", { channel: channelName(channel) }) : t("logRouteNowhere"));
      const short = (channel) => (channel ? t("logRouteDefaultShort") : t("logRouteNowhere"));
      let own = 0;
      for (const item of items) {
        const group = pickers.get(item.route);
        setDefault(group, short(fallback), label(fallback));
        own += group.value ? 1 : 0;
        for (const route of item.children ?? []) {
          const child = pickers.get(route);
          if (group.value) {
            setDefault(child, t("logRouteSameAsShort"), t("logRouteSameAs", { channel: channelName(group.value) }));
          } else {
            setDefault(child, short(fallback), label(fallback));
          }
          own += child.value ? 1 : 0;
        }
      }
      counts.get(section).textContent = own > 0 ? t("logRoutesOwn", { count: own }) : t("logRoutesAllDefault");
      counts.get(section).classList.toggle("badge-accent", own > 0);
    }
  };

  return {
    element,
    refresh,
    read: (form) => {
      const picked = [...form.querySelectorAll("select[data-route]")].filter((select) => select.value).map((select) => [select.dataset.route, select.value]);
      return picked.length > 0 ? Object.fromEntries(picked) : null;
    },
  };
}

async function showLogging(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const postable = postableChannels(data);
  const channelPicker = (key, emptyLabel = t("notSet")) => picker({ id: key, options: postable, value: data.settings[key], emptyLabel });
  const routes = logRoutesCard(data, data.settings);

  const disabled = new Set(data.settings.disabledLogEvents ?? []);
  const switchCard = ({ name, value, checked, title, help }) =>
    h(
      "label",
      { class: "switch-card" },
      h("span", { class: "switch-text" }, h("strong", {}, title), h("span", { class: "help" }, help)),
      h("span", { class: "switch" }, h("input", { type: "checkbox", name, value, checked, role: "switch" })),
    );
  const eventSwitches = [];
  // One block per group, with its own "all on/off", so a server can switch off
  // a whole kind of event (say, voice) in one go.
  const eventGroups = LOG_EVENT_GROUPS.map((group) => {
    const switches = group.events.map((event) =>
      switchCard({ name: "logEvent", value: event, checked: !disabled.has(event), title: t(`logEvent_${event}`), help: t(`logEventHelp_${event}`) }),
    );
    eventSwitches.push(...switches);
    const setGroup = (on) => (event) => {
      switches.forEach((element) => (element.querySelector("input").checked = on));
      event.currentTarget.dispatchEvent(new Event("change", { bubbles: true }));
    };
    return h(
      "section",
      { class: "log-event-group" },
      h(
        "div",
        { class: "toolbar" },
        h("h3", { class: "grow" }, t(`logRoute_${group.id}`)),
        h("button", { class: "ghost small", type: "button", onclick: setGroup(true) }, t("allOn")),
        h("button", { class: "ghost small", type: "button", onclick: setGroup(false) }, t("allOff")),
      ),
      h("p", { class: "help" }, t(`logGroupHelp_${group.id}`)),
      h("div", { class: "switch-grid" }, switches),
    );
  });
  const setAll = (on) => () => {
    eventSwitches.forEach((element) => (element.querySelector("input").checked = on));
    eventSwitches[0].dispatchEvent(new Event("change", { bubbles: true }));
  };

  const savedOptions = { ...LOG_OPTION_DEFAULTS, ...(data.settings.logOptions ?? {}) };
  const optionSwitches = Object.keys(LOG_OPTION_DEFAULTS).map((option) =>
    switchCard({ name: "logOption", value: option, checked: savedOptions[option], title: t(`logOption_${option}`), help: t(`logOptionHelp_${option}`) }),
  );
  const ignorableRoles = data.roles.map((role) => roleItem(role, { dot: true }));

  const ticketsOff = new Set(data.settings.disabledTicketLogEvents ?? []);
  const ticketSwitches = TICKET_EVENTS.map((event) =>
    h(
      "label",
      { class: "switch-card" },
      h("span", { class: "switch-text" }, h("strong", {}, t(`ticketEvent_${event}`)), h("span", { class: "help" }, t(`ticketEventHelp_${event}`))),
      h("span", { class: "switch" }, h("input", { type: "checkbox", name: "ticketLogEvent", value: event, checked: !ticketsOff.has(event), role: "switch" })),
    ),
  );

  // Basic: one switch per kind of event, written into the single-event
  // switches under Advanced. Half on shows as a dash until it's flipped.
  const quickGroups = [
    ...LOG_EVENT_GROUPS.map((group) => ({ id: group.id, title: t(`logRoute_${group.id}`), help: t(`logGroupHelp_${group.id}`), name: "logEvent", events: group.events })),
    { id: "tickets", title: t("sectionTicketLog"), help: t("logQuickTicketsHelp"), name: "ticketLogEvent", events: TICKET_EVENTS },
  ].map((group) => {
    const box = h("input", {
      type: "checkbox",
      role: "switch",
      "aria-label": group.title,
      onchange: (event) => {
        event.stopPropagation();
        targets(group).forEach((target) => (target.checked = box.checked));
        box.indeterminate = false;
        box.form.dispatchEvent(new Event("change", { bubbles: true }));
      },
    });
    const count = h("span", { class: "badge" });
    return {
      ...group,
      box,
      count,
      element: h(
        "label",
        { class: "switch-card" },
        h("span", { class: "switch-text" }, h("strong", {}, group.title, " ", count), h("span", { class: "help" }, group.help)),
        h("span", { class: "switch" }, box),
      ),
    };
  });
  const targets = (group) => group.events.map((event) => document.querySelector(`input[name="${group.name}"][value="${event}"]`)).filter(Boolean);
  const syncQuick = () => {
    for (const group of quickGroups) {
      const on = targets(group).filter((target) => target.checked).length;
      group.box.checked = on > 0;
      group.box.indeterminate = on > 0 && on < group.events.length;
      group.count.textContent = on === group.events.length || on === 0 ? "" : t("logQuickSome", { on: formatNumber(on), total: formatNumber(group.events.length) });
      group.count.hidden = group.count.textContent === "";
    }
  };

  const ignorable = data.channels
    .filter((channel) => [CHANNEL.TEXT, CHANNEL.ANNOUNCEMENT, CHANNEL.FORUM, CHANNEL.VOICE, CHANNEL.CATEGORY].includes(channel.type))
    .map((channel) => channelItem(channel, data.channels));

  const views = pageViews("logging");
  settingsPage({
    data,
    pageId: "logging",
    intro: t("loggingIntro"),
    views,
    cards: [
      card(
        t("logWhereTitle"),
        "hash",
        "amber",
        h("p", { class: "help" }, t("logChannelsHelp")),
        field("logsChannel", "logsChannelHelp", channelPicker("logsChannelId")),
        field("modLogChannel", "modLogChannelHelp", channelPicker("modLogChannelId", t("useLogsChannel"))),
        field("serverLogChannel", "serverLogChannelHelp", channelPicker("serverLogChannelId")),
        field("ticketLogChannel", "ticketLogChannelHelp", channelPicker("ticketLogChannelId")),
        testRow(guildId, data, "logs", "testLogsHelp"),
      ),
      card(
        t("weeklyReportTitle"),
        "chart",
        "green",
        h("p", { class: "help" }, t("weeklyReportHelp")),
        field("weeklyReportChannel", "weeklyReportChannelHelp", channelPicker("weeklyReportChannelId", t("weeklyReportOff"))),
      ),
      card(t("logQuickTitle"), "zap", "purple", h("p", { class: "help" }, t("logQuickHelp")), h("div", { class: "switch-grid" }, quickGroups.map((group) => group.element))),
      onlyIn("advanced", card(t("logRoutesTitle"), "list", "blue", h("p", { class: "help" }, t("logRoutesHelp")), routes.element)),
      onlyIn(
        "advanced",
        card(
          t("sectionServerLog"),
          "zap",
          "purple",
          h(
            "div",
            { class: "toolbar" },
            h("p", { class: "help grow" }, t("logEventsHelp")),
            h("button", { class: "ghost small", type: "button", onclick: setAll(true) }, t("allOn")),
            h("button", { class: "ghost small", type: "button", onclick: setAll(false) }, t("allOff")),
          ),
          eventGroups,
        ),
      ),
      onlyIn("advanced", card(t("logOptionsTitle"), "sliders", "blue", h("p", { class: "help" }, t("logOptionsHelp")), h("div", { class: "switch-grid" }, optionSwitches))),
      onlyIn(
        "advanced",
        card(
          t("sectionTicketLog"),
          "ticket",
          "cyan",
          h("p", { class: "help" }, t("ticketLogEventsHelp")),
          h("div", { class: "switch-grid" }, ticketSwitches),
          h(
            "label",
            { class: "switch-card" },
            h("span", { class: "switch-text" }, h("strong", {}, t("ticketTranscriptFile")), h("span", { class: "help" }, t("ticketTranscriptFileHelp"))),
            h(
              "span",
              { class: "switch" },
              h("input", { id: "ticketTranscriptFile", type: "checkbox", role: "switch", checked: data.settings.ticketTranscriptFile !== false, "aria-label": t("ticketTranscriptFile") }),
            ),
          ),
        ),
      ),
      onlyIn(
        "advanced",
        card(
          t("ignoredChannels"),
          "eyeOff",
          "gray",
          h("p", { class: "help" }, t("ignoredChannelsHelp")),
          checkList({ name: "ignore", items: ignorable, checked: data.settings.logIgnoredChannels ?? [], filterKey: "filterChannels" }),
        ),
      ),
      onlyIn(
        "advanced",
        card(
          t("ignoredRoles"),
          "eyeOff",
          "gray",
          h("p", { class: "help" }, t("ignoredRolesHelp")),
          checkList({ name: "ignoreRole", items: ignorableRoles, checked: data.settings.logIgnoredRoles ?? [], filterKey: "filterRoles" }),
        ),
      ),
    ],
    fields: {
      logsChannelId: selectValue("logsChannelId"),
      modLogChannelId: selectValue("modLogChannelId"),
      serverLogChannelId: selectValue("serverLogChannelId"),
      weeklyReportChannelId: selectValue("weeklyReportChannelId"),
      disabledLogEvents: (form) => {
        const off = [...form.querySelectorAll('input[name="logEvent"]')].filter((box) => !box.checked).map((box) => box.value);
        return off.length > 0 ? off : null;
      },
      logIgnoredChannels: checkedList("ignore"),
      logIgnoredRoles: checkedList("ignoreRole"),
      // Only what differs from the defaults is saved, the same as the server does.
      logOptions: (form) => {
        const changed = Object.fromEntries(
          [...form.querySelectorAll('input[name="logOption"]')]
            .filter((box) => box.checked !== LOG_OPTION_DEFAULTS[box.value])
            .map((box) => [box.value, box.checked]),
        );
        return Object.keys(changed).length > 0 ? changed : null;
      },
      ticketLogChannelId: selectValue("ticketLogChannelId"),
      disabledTicketLogEvents: (form) => {
        const off = [...form.querySelectorAll('input[name="ticketLogEvent"]')].filter((box) => !box.checked).map((box) => box.value);
        return off.length > 0 ? off : null;
      },
      ticketTranscriptFile: (form) => (form.querySelector("#ticketTranscriptFile").checked ? null : false),
      logRoutes: routes.read,
    },
  });
  // The "Default: #channel" choices follow the channels picked on the page.
  routes.element.closest("form")?.addEventListener("change", routes.refresh);
  routes.refresh();
  routes.element.closest("form")?.addEventListener("change", syncQuick);
  syncQuick();
}

// --- Automod ---------------------------------------------------------------------
//
// Two views of the same settings (pageViews). Basic: pick a preset, switch rules on or
// off, and edit the word and website lists. Advanced: every rule's action and
// numbers, plus per-rule fine-tuning (notice, own timeout, roles and channels
// it skips), and the punishments. The Advanced controls are always on the
// page (hidden in Simple) and are what gets saved; the Simple controls just
// write into them, so switching views never loses a change.

// "https://www.YouTube.com/x" -> "youtube.com", the way the bot saves websites.
const cleanSite = (text) =>
  text.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").split(/[/?#:]/)[0].replace(/^www\./, "").replace(/\.$/, "");
const lines = (text) => [...new Set(text.split("\n").map((line) => line.trim()).filter(Boolean))];
const readAt = (object, path) => path.split(".").reduce((value, part) => value?.[part], object);

// An on/off switch whose checkbox is read into the automod settings at `path`.
function automodSwitch(path, checked, label) {
  return h(
    "span",
    { class: "switch" },
    h("input", { type: "checkbox", role: "switch", checked, "data-path": path, "data-kind": "bool", "aria-label": label }),
  );
}

function automodNumber({ path, key, min, max }, config) {
  return field(key, null, h("input", { type: "number", min, max, step: 1, required: true, value: readAt(config, path), "data-path": path, "data-kind": "int" }));
}

// A rule's "What happens" menu, with a line saying what the choice puts on
// the member's record (and whether it counts toward the warning steps).
function automodActionField(rule, value) {
  const select = automodSelect(`rules.${rule}.action`, AUTOMOD_ACTIONS, value, "amAction_");
  const hint = h("span", { class: "help" });
  const sync = () => (hint.textContent = t(`amActionHint_${select.value}`));
  select.addEventListener("change", sync);
  sync();
  return h("label", { class: "field" }, h("span", { class: "field-label" }, t("amAction")), select, hint);
}

function automodSelect(path, options, value, labelPrefix) {
  return h(
    "select",
    { "data-path": path, "data-kind": "text" },
    options.map((option) => h("option", { value: option, selected: option === value }, t(`${labelPrefix}${option}`))),
  );
}

// A rule's extras: its own notice, timeout length, and roles and channels it skips.
function automodFineTune(rule, settings, { roles, channels }) {
  const changed =
    (settings.notify === false ? 1 : 0) +
    (settings.timeoutMinutes ? 1 : 0) +
    (settings.exemptRoleIds.length > 0 ? 1 : 0) +
    (settings.exemptChannelIds.length > 0 ? 1 : 0);
  return h(
    "details",
    { class: "am-fine-tune wide", open: changed > 0 },
    h(
      "summary",
      {},
      icon("sliders", "icon small"),
      h("span", {}, t("amFineTune")),
      changed > 0 ? h("span", { class: "badge badge-accent" }, t("amFineTuneChanged", { count: changed })) : null,
    ),
    h(
      "div",
      { class: "am-fine-tune-body" },
      h(
        "label",
        { class: "switch-card" },
        h("span", { class: "switch-text" }, h("strong", {}, t("amNotify")), h("span", { class: "help" }, t("amNotifyHelp"))),
        automodSwitch(`rules.${rule}.notify`, settings.notify, t("amNotify")),
      ),
      field(
        "amRuleTimeout",
        "amRuleTimeoutHelp",
        h("input", {
          type: "number",
          min: 1,
          max: 40320,
          step: 1,
          value: settings.timeoutMinutes ?? "",
          placeholder: t("amUseServerTimeout"),
          "data-path": `rules.${rule}.timeoutMinutes`,
          "data-kind": "intOrNull",
        }),
      ),
      h("p", { class: "field-label" }, t("amRuleSkipRoles")),
      checkList({ name: `amRuleRole_${rule}`, items: roles, checked: settings.exemptRoleIds, filterKey: "filterRoles" }),
      h("p", { class: "field-label" }, t("amRuleSkipChannels")),
      checkList({ name: `amRuleChannel_${rule}`, items: channels, checked: settings.exemptChannelIds, filterKey: "filterChannels" }),
      h("p", { class: "help" }, t("amRuleSkipHelp")),
    ),
  );
}

// One rule in the Advanced view: its switch, what it does, its numbers and fine-tuning.
function automodRule(rule, config, lists) {
  const settings = config.rules[rule];
  return h(
    "div",
    { class: "rule", "data-rule": rule },
    h(
      "label",
      { class: "rule-head" },
      h("span", { class: "switch-text" }, h("strong", {}, t(`amRule_${rule}`)), h("span", { class: "help" }, t(`amRuleHelp_${rule}`))),
      automodSwitch(`rules.${rule}.enabled`, settings.enabled, t(`amRule_${rule}`)),
    ),
    h(
      "div",
      { class: "rule-body" },
      automodActionField(rule, settings.action),
      (AUTOMOD_NUMBERS[rule] ?? []).map((number) => automodNumber(number, config)),
      automodFineTune(rule, settings, lists),
    ),
  );
}

// Reads the whole automod settings back from the page.
function readAutomod(form, saved) {
  const config = structuredClone(saved);
  for (const input of form.querySelectorAll("[data-path]")) {
    const parts = input.dataset.path.split(".");
    const parent = parts.slice(0, -1).reduce((object, part) => object[part], config);
    const kind = input.dataset.kind;
    const text = input.value;
    parent[parts.at(-1)] =
      kind === "bool"
        ? input.checked
        : kind === "int"
          ? Number.parseInt(text, 10)
          : kind === "intOrNull"
            ? text.trim() === ""
              ? null
              : Number.parseInt(text, 10)
            : kind === "words"
              ? lines(text.toLowerCase().replace(/[ \t]+/g, " "))
              : kind === "sites"
                ? [...new Set(lines(text.replace(/[,\s]+/g, "\n")).map(cleanSite).filter(Boolean))]
                : text;
  }
  const ticked = (name) => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((box) => box.value);
  config.exemptRoleIds = ticked("amRole");
  config.exemptChannelIds = ticked("amChannel");
  for (const rule of AUTOMOD_RULES) {
    config.rules[rule].exemptRoleIds = ticked(`amRuleRole_${rule}`);
    config.rules[rule].exemptChannelIds = ticked(`amRuleChannel_${rule}`);
  }
  return config;
}

// Puts `config` into the page's controls (a preset, or a rule switched in the Simple view).
function writeAutomod(form, config) {
  for (const input of form.querySelectorAll("[data-path]")) {
    const kind = input.dataset.kind;
    const value = readAt(config, input.dataset.path);
    if (kind === "bool") {
      input.checked = Boolean(value);
    } else if (kind === "words" || kind === "sites") {
      continue; // The lists are typed in one place, in both views.
    } else {
      input.value = value ?? "";
    }
  }
  const tick = (name, ids) => form.querySelectorAll(`input[name="${name}"]`).forEach((box) => (box.checked = ids.includes(box.value)));
  for (const rule of AUTOMOD_RULES) {
    tick(`amRuleRole_${rule}`, config.rules[rule].exemptRoleIds ?? []);
    tick(`amRuleChannel_${rule}`, config.rules[rule].exemptChannelIds ?? []);
  }
  // Check lists recount, and the save bar notices.
  form.querySelectorAll(".check-list").forEach((list) => list.dispatchEvent(new Event("change", { bubbles: false })));
  form.dispatchEvent(new Event("change", { bubbles: true }));
}

// "Delete and time out (10 min)" for one rule of a config.
function ruleOutcome(config, rule) {
  const settings = config.rules[rule];
  const label = t(`amAction_${settings.action}`);
  return settings.action === "timeout" ? `${label} (${formatDuration((settings.timeoutMinutes ?? config.timeoutMinutes) * 60_000)})` : label;
}

// Too many warnings: automod's warnings count toward the Moderation page's
// steps, so show those here with a link instead of a second setting.
function automodWarnSteps(guildId, steps) {
  return h(
    "div",
    { class: "step-preview am-warn-steps" },
    h("strong", {}, t("amWarnStepsTitle")),
    h("p", { class: "help" }, t("amWarnStepsHelp")),
    steps.length > 0 ? h("ol", {}, steps.map((step) => h("li", {}, warnStepText(step)))) : h("p", { class: "muted" }, t("amWarnStepsNone")),
    h("a", { class: "link-button", href: `/g/${guildId}/moderation` }, t("amWarnStepsEdit")),
  );
}

// The bullet points under a preset: what it switches on and how hard it punishes.
function presetPoints(config) {
  const on = AUTOMOD_RULES.filter((rule) => config.rules[rule].enabled);
  const off = AUTOMOD_RULES.filter((rule) => !config.rules[rule].enabled);
  return h(
    "ul",
    { class: "am-points" },
    on.map((rule) => h("li", {}, h("strong", {}, t(`amRule_${rule}`)), ": ", ruleOutcome(config, rule))),
    off.length > 0 ? h("li", { class: "muted" }, t("amPointOff", { rules: off.map((rule) => t(`amRule_${rule}`)).join(", ") })) : null,
    h("li", {}, t("amPointWarnSteps")),
  );
}

// "Try a message": which rules a message would break with the settings on the
// page (saved or not). Nothing is posted or deleted.
function automodTester(guildId, current) {
  const box = h("textarea", { id: "amTestText", rows: 3, maxLength: 2000, spellcheck: false, placeholder: t("amTestPlaceholder") });
  const results = h("ul", { class: "automod-test-results", "aria-live": "polite" });
  const button = h("button", { class: "ghost small", type: "button" }, icon("search", "icon small"), t("amTestCheck"));
  const line = (tone, text) => h("li", { class: `automod-test-line ${tone}` }, text);
  button.addEventListener("click", async () => {
    const text = box.value.trim();
    if (!text) {
      toast(t("amTestEmpty"), "error");
      return;
    }
    setBusy(button, true);
    try {
      const check = await api(`/api/guilds/${guildId}/automod/test`, { method: "POST", body: { text, config: current() } });
      const lines = [];
      if (!check.enabled) {
        lines.push(line("muted", t("amTestOff")));
      }
      if (check.hits.length === 0) {
        lines.push(line("ok", t("amTestClean")));
      }
      for (const hit of check.hits) {
        const values = { rule: t(`amRule_${hit.rule}`), detail: hit.detail, action: t(`amAction_${hit.action}`) };
        if (hit.rule === check.acted) {
          lines.push(line("danger", t("amTestActs", values)));
        } else if (hit.on) {
          lines.push(line("muted", t("amTestAlso", values)));
        } else {
          lines.push(line("muted", t(hit.ruleOn ? "amTestWould" : "amTestRuleOff", values)));
        }
        if (hit.maybeOwnServer) {
          lines.push(line("muted", t("amTestOwnInvite")));
        }
      }
      if (check.untested.length > 0) {
        lines.push(line("muted", t("amTestUntested", { rules: check.untested.map((rule) => t(`amRule_${rule}`)).join(", ") })));
      }
      results.replaceChildren(...lines);
    } catch (error) {
      failed(error);
    } finally {
      setBusy(button, false);
    }
  });
  return card(
    t("amTestTitle"),
    "search",
    "blue",
    h("p", { class: "help" }, t("amTestHelp")),
    h("label", { class: "field wide" }, h("span", { class: "field-label" }, t("amTestMessage")), box),
    h("div", { class: "toolbar" }, h("span", { class: "grow" }), button),
    results,
  );
}

async function showAutomod(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const config = data.settings.automod;
  const roles = data.roles.filter((role) => !role.managed).map((role) => roleItem(role, { mention: false, dot: true }));
  const mediaOnly = data.settings.mediaOnly ?? { channelIds: [], allowLinks: true };
  const channels = data.channels
    .filter((channel) => [CHANNEL.TEXT, CHANNEL.ANNOUNCEMENT, CHANNEL.FORUM, CHANNEL.VOICE, CHANNEL.CATEGORY].includes(channel.type))
    .map((channel) => channelItem(channel, data.channels));
  const anyRuleOn = (value) => AUTOMOD_RULES.some((rule) => value.rules[rule].enabled);
  // Older dashboards remembered "simple"/"advanced" under automodView.
  const older = recall("automodView");
  const views = pageViews("automod", {
    initial: older === "advanced" || (older !== "simple" && matchingAutomodPreset(config) === CUSTOM_AUTOMOD && anyRuleOn(config)) ? "advanced" : "basic",
    onChange: () => sync(),
  });
  let form;
  const current = () => (form ? readAutomod(form, data.settings.automod) : config);

  // Simple view: the presets.
  const presetButtons = [...AUTOMOD_PRESETS, CUSTOM_AUTOMOD].map((preset) => {
    const isCustom = preset === CUSTOM_AUTOMOD;
    const button = h(
      "button",
      {
        type: "button",
        class: "am-preset",
        "data-preset": preset,
        "aria-pressed": "false",
        onclick: () => {
          if (isCustom) {
            views.set("advanced");
            return;
          }
          const next = applyAutomodPreset(current(), preset);
          next.enabled = true;
          writeAutomod(form, next);
        },
      },
      h(
        "span",
        { class: "am-preset-title" },
        h("strong", {}, t(`amPreset_${preset}`)),
        preset === RECOMMENDED_AUTOMOD ? h("span", { class: "badge badge-green" }, t("amRecommended")) : null,
      ),
      h("span", { class: "help" }, t(`amPresetAbout_${preset}`)),
      isCustom ? null : presetPoints(applyAutomodPreset(config, preset)),
    );
    return button;
  });

  // Simple view: one switch per rule, written into the Advanced switch.
  const quickSwitches = AUTOMOD_RULES.map((rule) => {
    const box = h("input", {
      type: "checkbox",
      role: "switch",
      "aria-label": t(`amRule_${rule}`),
      onchange: (event) => {
        event.stopPropagation();
        const target = form.querySelector(`[data-path="rules.${rule}.enabled"]`);
        target.checked = box.checked;
        form.dispatchEvent(new Event("change", { bubbles: true }));
      },
    });
    const outcome = h("span", { class: "badge" });
    return {
      rule,
      box,
      outcome,
      element: h(
        "label",
        { class: "switch-card am-quick-rule" },
        h("span", { class: "switch-text" }, h("strong", {}, t(`amRule_${rule}`), outcome), h("span", { class: "help" }, t(`amRuleHelp_${rule}`))),
        h("span", { class: "switch" }, box),
      ),
    };
  });

  // Keeps the Simple view in step with the settings (and with Advanced edits).
  const sync = () => {
    if (!form) {
      return;
    }
    const value = current();
    const match = matchingAutomodPreset(value);
    presetButtons.forEach((button) => {
      const preset = button.dataset.preset;
      button.setAttribute("aria-pressed", String(preset === match && (preset !== CUSTOM_AUTOMOD || anyRuleOn(value))));
      if (preset === CUSTOM_AUTOMOD) {
        button.hidden = match !== CUSTOM_AUTOMOD || !anyRuleOn(value);
      }
    });
    for (const { rule, box, outcome } of quickSwitches) {
      box.checked = value.rules[rule].enabled;
      outcome.textContent = ruleOutcome(value, rule);
      outcome.hidden = !box.checked;
    }
  };

  const simpleCards = [
    card(
      t("amQuickTitle"),
      "sparkles",
      "pink",
      h("p", { class: "help" }, t("amQuickHelp")),
      h("div", { class: "am-presets", role: "group", "aria-label": t("amQuickTitle") }, presetButtons),
    ),
    card(t("amChecksTitle"), "list", "blue", h("p", { class: "help" }, t("amChecksHelp")), h("div", { class: "am-quick-rules" }, quickSwitches.map((entry) => entry.element))),
  ];
  const advancedCards = [
    card(
      t("amRulesTitle"),
      "sparkles",
      "pink",
      h("p", { class: "help" }, t("amRulesHelp")),
      h("div", { class: "rules" }, AUTOMOD_RULES.map((rule) => automodRule(rule, config, { roles, channels }))),
    ),
    card(
      t("amPunishTitle"),
      "gavel",
      "red",
      h(
        "div",
        { class: "rule-body" },
        field(
          "amTimeoutMinutes",
          "amTimeoutMinutesHelp",
          h("input", { type: "number", min: 1, max: 40320, step: 1, required: true, value: config.timeoutMinutes, "data-path": "timeoutMinutes", "data-kind": "int" }),
        ),
      ),
      automodWarnSteps(guildId, data.settings.warnThresholds ?? []),
    ),
  ];

  simpleCards.forEach((element) => onlyIn("basic", element));
  advancedCards.forEach((element) => onlyIn("advanced", element));

  const masterCard = card(
    t("amMaster"),
    "bot",
    "blue",
    h(
      "label",
      { class: "switch-card" },
      h("span", { class: "switch-text" }, h("strong", {}, t("amMaster")), h("span", { class: "help" }, t("amMasterHelp"))),
      automodSwitch("enabled", config.enabled, t("amMaster")),
    ),
    h("p", { class: "help" }, t("amAlwaysExempt")),
  );
  // The main switch and the presets read best across the whole width.
  masterCard.classList.add("span-all");
  simpleCards[0].classList.add("span-all");

  settingsPage({
    data,
    pageId: "automod",
    intro: t("automodIntro"),
    views,
    cards: [
      masterCard,
      ...simpleCards,
      ...advancedCards,
      card(
        t("amListsTitle"),
        "file",
        "amber",
        h(
          "label",
          { class: "field wide" },
          h("span", { class: "field-label" }, t("amWords")),
          h("textarea", { rows: 4, "data-path": "rules.bannedWords.words", "data-kind": "words", spellcheck: false }, config.rules.bannedWords.words.join("\n")),
          h("span", { class: "help" }, t("amWordsHelp")),
        ),
        h(
          "label",
          { class: "field wide" },
          h("span", { class: "field-label" }, t("amSites")),
          h("textarea", { rows: 3, "data-path": "rules.links.allowedDomains", "data-kind": "sites", spellcheck: false }, config.rules.links.allowedDomains.join("\n")),
          h("span", { class: "help" }, t("amSitesHelp")),
        ),
      ),
      automodTester(guildId, current),
      onlyIn("advanced", card(
        t("amExemptRoles"),
        "tag",
        "purple",
        h("p", { class: "help" }, t("amExemptRolesHelp")),
        checkList({ name: "amRole", items: roles, checked: config.exemptRoleIds, filterKey: "filterRoles" }),
      )),
      onlyIn("advanced", card(
        t("amExemptChannels"),
        "eyeOff",
        "gray",
        h("p", { class: "help" }, t("amExemptChannelsHelp")),
        checkList({ name: "amChannel", items: channels, checked: config.exemptChannelIds, filterKey: "filterChannels" }),
      )),
      onlyIn("advanced", card(
        t("mediaOnlyTitle"),
        "image",
        "green",
        h("p", { class: "help" }, t("mediaOnlyHelp")),
        data.guild.community ? h("p", { class: "tip" }, icon("sparkles"), h("span", {}, t("mediaOnlyNativeTip"))) : null,
        h(
          "label",
          { class: "switch-card" },
          h("span", { class: "switch-text" }, h("strong", {}, t("mediaOnlyLinks")), h("span", { class: "help" }, t("mediaOnlyLinksHelp"))),
          h("span", { class: "switch" }, h("input", { id: "mediaOnlyLinks", type: "checkbox", role: "switch", checked: mediaOnly.allowLinks, "aria-label": t("mediaOnlyLinks") })),
        ),
        h("p", { class: "help" }, t("mediaOnlyPick")),
        checkList({ name: "mediaOnly", items: postableChannels(data), checked: mediaOnly.channelIds, filterKey: "filterChannels" }),
      )),
    ],
    fields: {
      automod: (page) => readAutomod(page, data.settings.automod),
      mediaOnly: (page) => ({ channelIds: checkedList("mediaOnly")(page) ?? [], allowLinks: page.querySelector("#mediaOnlyLinks").checked }),
    },
  });
  form = main.querySelector("form.settings");
  form?.addEventListener("change", sync);
  form?.addEventListener("input", sync);
  sync();
}

// --- Community -------------------------------------------------------------------

// A message box with a character count. Empty means the default (or off, for the DM).
// `variables` names the place in variables.js, for the variable picker under it.
function messageBox(id, value, placeholder, max = MAX_MESSAGE_LENGTH, variables = null, variableOptions = {}) {
  const count = h("span", { class: "char-count" });
  const box = h("textarea", { id, rows: 3, maxLength: max, placeholder: placeholder ?? "" }, value ?? "");
  const update = () => {
    count.textContent = `${box.value.length}/${max}`;
  };
  box.addEventListener("input", update);
  update();
  const wrapped = h("span", { class: "message-box" }, box, count);
  return variables ? h("span", { class: "message-with-variables" }, wrapped, variableTools(box, variables, variableOptions)) : wrapped;
}

// --- Message variables -------------------------------------------------------------
// Every box that takes {variables} gets the same picker from the one list in
// variables.js: a button per variable this place can use (it adds the variable
// at the cursor), a warning for anything that isn't one, and a preview with
// example values. The bot refuses to save a message the warning complains about.

const variableAbout = (context, name) => {
  const note = `variable_${context}_${name}`;
  return state.english[note] ? t(note) : t(`variable_${name}`);
};

// Puts text where the cursor is (replacing a selection) and tells the form.
function insertAtCursor(box, text) {
  const start = box.selectionStart ?? box.value.length;
  const end = box.selectionEnd ?? box.value.length;
  if (box.maxLength > 0 && box.value.length - (end - start) + text.length > box.maxLength) {
    box.focus();
    return;
  }
  box.setRangeText(text, start, end, "end");
  box.focus();
  box.dispatchEvent(new Event("input", { bubbles: true }));
}

// What's wrong with a text's variables, as sentences for the dashboard's language.
function variableWarnings(text, context) {
  return findVariableProblems(text, context).map((problem) => {
    if (problem.kind === "case") {
      return t("variableCase", { token: problem.token, suggestion: problem.suggestion });
    }
    if (problem.kind === "elsewhere") {
      const others = contextsUsing(problem.name);
      if (others.length > 2) {
        return t("variableNotHere", { token: problem.token });
      }
      return t("variableElsewhere", { token: problem.token, where: others.map((other) => t(`variableWhere_${other}`)).join(" · ") });
    }
    return t("variableUnknown", { token: problem.token });
  });
}

// A text box with the variable picker under it.
// `options.box` is the text box when `control` wraps it (with a character count, say).
const withVariables = (control, context, options = {}) =>
  h("span", { class: "message-with-variables" }, control, variableTools(options.box ?? control, context, options));

// Options: preview (default true) shows the text with example values;
// examples overrides some of them, like { server: the real server's name }.
function variableTools(box, context, { preview = true, examples = {} } = {}) {
  const chips = variablesFor(context).map(({ name, token, example }) => {
    const about = variableAbout(context, name);
    return h(
      "button",
      {
        type: "button",
        class: "variable-chip",
        title: `${about} ${t("variableExample", { example: examples[name] ?? example })}`,
        "aria-label": t("variableAdd", { token, about }),
        onclick: () => insertAtCursor(box, token),
      },
      token,
    );
  });
  const warning = h("span", { class: "variable-warning", role: "status", "aria-live": "polite", hidden: true });
  const previewLine = preview ? h("span", { class: "variable-preview" }) : null;
  const values = { ...exampleValues(context), ...examples };
  const update = () => {
    const problems = variableWarnings(box.value, context);
    warning.hidden = problems.length === 0;
    warning.replaceChildren(...problems.map((problem) => h("span", {}, icon("alert", "icon small"), problem)));
    box.toggleAttribute("aria-invalid", problems.length > 0);
    box.classList.toggle("has-variable-problem", problems.length > 0);
    if (previewLine) {
      const text = box.value.trim() || box.placeholder;
      previewLine.hidden = !text;
      previewLine.replaceChildren(h("span", { class: "variable-preview-label" }, t("variablesPreview")), fillVariables(text, context, values));
    }
  };
  box.addEventListener("input", update);
  box.refreshVariables = update;
  update();
  return h(
    "span",
    { class: "variable-tools" },
    h("span", { class: "variable-bar", role: "group", "aria-label": t("variablesLabel") }, h("span", { class: "variable-bar-label", title: t("variablesHint") }, t("variablesLabel")), chips),
    warning,
    previewLine,
  );
}

const textValue = (id) => (form) => form.querySelector(`#${id}`).value.replace(/\r\n?/g, "\n").trim() || null;

// Role panels: messages with a button per role, where members pick their own
// roles. The same panels /rolepanel makes; saving posts or edits the message.
const MAX_PANEL_ROLES = 25;
const ROLE_PANEL_TITLE_LENGTH = 100;
const ROLE_PANEL_TEXT_LENGTH = 1000;
const ROLE_PANEL_LABEL_LENGTH = 80;
const ROLE_PANEL_COLOR = 0x5865f2;

// The panel as Discord would show it: the embed, then rows of five buttons.
function rolePanelPreview(panel, data) {
  const roleName = (id) => data.roles.find((role) => role.id === id)?.name ?? t("unknownOption", { id });
  const message = embedPreview(
    {
      content: "",
      embed: {
        title: panel.title || t("rolePanelTitlePlaceholder"),
        url: "",
        description: panel.description || (panel.roles.length === 0 ? t("rolePanelPreviewEmpty") : ""),
        color: data.ticketDefaults?.brandColor ?? ROLE_PANEL_COLOR,
        author: { name: "", icon_url: "" },
        footer: { text: "" },
        image: { url: "" },
        thumbnail: { url: "" },
        fields: [],
      },
    },
    data,
  );
  const rows = [];
  for (let index = 0; index < panel.roles.length; index += 5) {
    rows.push(
      h(
        "div",
        { class: "discord-button-row" },
        panel.roles.slice(index, index + 5).map((entry) => ticketPreviewButton("secondary", entry.emoji, entry.label || roleName(entry.roleId))),
      ),
    );
  }
  if (rows.length > 0) {
    message.querySelector(".discord-body").append(h("div", { class: "discord-buttons" }, rows));
  }
  return message;
}

// The Role panels card: the list, and an editor for a new or saved panel.
function rolePanelManager(guildId, data) {
  const body = h("div", { class: "role-panels" });
  const countPill = h("span", { class: "count-pill" });
  const newButton = h("button", { class: "primary small", type: "button", onclick: () => edit(null) }, icon("plus", "icon small"), t("rolePanelNew"));
  const panels = () => (Array.isArray(data.settings.rolePanels) ? data.settings.rolePanels : []);
  const channelName = (id) => {
    const channel = data.channels.find((entry) => entry.id === id);
    return channel ? `#${channel.name}` : t("unknownOption", { id });
  };
  const roleById = (id) => data.roles.find((role) => role.id === id);
  // Roles members may give themselves: no bot roles and nothing with moderator
  // powers. Roles above the bot are refused when saving.
  const pickable = data.roles.filter((role) => !role.managed && (BigInt(role.permissions ?? 0) & AUTOROLE_FORBIDDEN) === 0n);

  // The saved settings changed (after a save or delete): the nav dot follows.
  function savedSettings(settings) {
    data.settings = settings;
    state.cache = { guildId, data, at: Date.now() };
    state.unsaved = false;
    state.shell?.nav.replaceChildren(...navLinks(data, "roles").filter(Boolean));
  }

  function list() {
    const saved = panels();
    showLimitCount(countPill, "rolePanels", saved.length);
    newButton.disabled = saved.length >= planLimit("rolePanels");
    newButton.hidden = false;
    if (saved.length === 0) {
      body.replaceChildren(h("p", { class: "muted empty" }, t("rolePanelsNone")));
      return;
    }
    body.replaceChildren(
      h(
        "ul",
        { class: "panel-list" },
        saved.map((panel) =>
          h(
            "li",
            {},
            h(
              "div",
              { class: "toolbar" },
              h("strong", { class: "grow" }, `#${panel.id} ${panel.title}`),
              h("span", { class: "badge" }, t(`rolePanelMode_${panel.mode === "unique" ? "unique" : "toggle"}`)),
              h("span", { class: "muted" }, channelName(panel.channelId)),
              panel.messageId
                ? h("a", { class: "button ghost small", href: `https://discord.com/channels/${guildId}/${panel.channelId}/${panel.messageId}`, target: "_blank", rel: "noopener noreferrer" }, t("rolePanelOpen"))
                : null,
              h("button", { class: "ghost small", type: "button", onclick: () => edit(panel) }, t("embedEdit")),
              h("button", { class: "ghost small danger", type: "button", onclick: () => remove(panel) }, t("delete")),
            ),
            h(
              "div",
              { class: "badges" },
              panel.roles.length > 0
                ? panel.roles.map((entry) => h("span", { class: "badge" }, `${entry.emoji && !entry.emoji.startsWith("<") ? `${entry.emoji} ` : ""}@${roleById(entry.roleId)?.name ?? t("unknownOption", { id: entry.roleId })}`))
                : h("span", { class: "muted" }, t("rolePanelsEmpty")),
            ),
          ),
        ),
      ),
    );
  }

  async function remove(panel) {
    if (!confirm(t("rolePanelDeleteConfirm", { title: panel.title }))) {
      return;
    }
    try {
      const result = await api(`/api/guilds/${guildId}/role-panels/${panel.id}`, { method: "DELETE" });
      savedSettings(result.settings);
      toast(t("rolePanelDeleted"));
      list();
    } catch (error) {
      failed(error);
    }
  }

  // The editor. `saved` is the panel being changed, or null for a new one.
  function edit(saved) {
    const draft = saved
      ? { channelId: saved.channelId, title: saved.title, description: saved.description ?? "", mode: saved.mode === "unique" ? "unique" : "toggle", roles: saved.roles.map((entry) => ({ ...entry })) }
      : { channelId: "", title: "", description: "", mode: "toggle", roles: [] };
    newButton.hidden = true;
    const preview = h("div", { class: "embed-preview role-panel-preview" });
    const roleRows = h("ul", { class: "role-panel-roles" });
    const addPicker = h("select", { id: "rolePanelAdd", "aria-label": t("rolePanelAddRole") });
    const roleCount = h("span", { class: "muted small-text" });
    const touched = () => {
      state.unsaved = true;
      preview.replaceChildren(rolePanelPreview(draft, data));
    };

    function drawRoles() {
      roleRows.replaceChildren(
        ...draft.roles.map((entry, index) => {
          const role = roleById(entry.roleId);
          const emoji = h("input", { class: "role-panel-emoji", value: entry.emoji ?? "", maxLength: 64, spellcheck: false, placeholder: t("rolePanelEmoji"), "aria-label": t("rolePanelEmoji") });
          emoji.addEventListener("input", () => {
            entry.emoji = emoji.value.trim() || null;
            touched();
          });
          const label = h("input", { class: "role-panel-label grow", value: entry.label ?? "", maxLength: ROLE_PANEL_LABEL_LENGTH, placeholder: role?.name ?? t("rolePanelLabel"), "aria-label": t("rolePanelLabel") });
          label.addEventListener("input", () => {
            entry.label = label.value.trim() || null;
            touched();
          });
          const move = (by) => () => {
            const [moved] = draft.roles.splice(index, 1);
            draft.roles.splice(index + by, 0, moved);
            drawRoles();
            touched();
          };
          return h(
            "li",
            { class: "role-panel-role" },
            h("span", { class: "role-panel-name" }, role ? roleDot(role) : null, `@${role?.name ?? t("unknownOption", { id: entry.roleId })}`),
            emoji,
            label,
            h(
              "span",
              { class: "row-actions" },
              h("button", { class: "ghost small", type: "button", disabled: index === 0, onclick: move(-1), "aria-label": t("rolePanelMoveUp"), title: t("rolePanelMoveUp") }, "↑"),
              h("button", { class: "ghost small", type: "button", disabled: index === draft.roles.length - 1, onclick: move(1), "aria-label": t("rolePanelMoveDown"), title: t("rolePanelMoveDown") }, "↓"),
              h(
                "button",
                {
                  class: "ghost small",
                  type: "button",
                  onclick: () => {
                    draft.roles.splice(index, 1);
                    drawRoles();
                    touched();
                  },
                },
                t("tagRemove"),
              ),
            ),
          );
        }),
      );
      const taken = new Set(draft.roles.map((entry) => entry.roleId));
      addPicker.replaceChildren(
        h("option", { value: "" }, t("rolePanelAddRole")),
        ...pickable.filter((role) => !taken.has(role.id)).map((role) => h("option", { value: role.id }, `@${role.name}`)),
      );
      addPicker.disabled = draft.roles.length >= MAX_PANEL_ROLES;
      roleCount.textContent = t("tagsCount", { count: draft.roles.length, max: MAX_PANEL_ROLES });
    }
    addPicker.addEventListener("change", () => {
      if (addPicker.value && draft.roles.length < MAX_PANEL_ROLES) {
        draft.roles.push({ roleId: addPicker.value, emoji: null, label: null });
        drawRoles();
        touched();
      }
    });

    const channel = picker({ id: "rolePanelChannel", options: postableChannels(data), value: draft.channelId || null, emptyLabel: t("embedPickChannel") });
    channel.required = true;
    channel.addEventListener("change", () => {
      draft.channelId = channel.value;
      state.unsaved = true;
    });
    const title = h("input", { id: "rolePanelTitle", value: draft.title, maxLength: ROLE_PANEL_TITLE_LENGTH, required: true, placeholder: t("rolePanelTitlePlaceholder") });
    title.addEventListener("input", () => {
      draft.title = title.value;
      touched();
    });
    const description = h("textarea", { id: "rolePanelDescription", rows: 3, maxLength: ROLE_PANEL_TEXT_LENGTH, placeholder: t("rolePanelDescriptionPlaceholder") }, draft.description);
    description.addEventListener("input", () => {
      draft.description = description.value;
      touched();
    });
    const mode = h(
      "select",
      { id: "rolePanelMode" },
      ["toggle", "unique"].map((value) => h("option", { value, selected: draft.mode === value }, t(`rolePanelMode_${value}`))),
    );
    mode.addEventListener("change", () => {
      draft.mode = mode.value;
      state.unsaved = true;
    });

    const saveButton = h("button", { class: "primary", type: "submit" }, icon("check", "icon small"), t(saved ? "rolePanelSaveChanges" : "rolePanelPost"));
    const form = h(
      "form",
      {
        class: "role-panel-editor",
        onsubmit: async (event) => {
          event.preventDefault();
          saveButton.disabled = true;
          try {
            const result = await api(saved ? `/api/guilds/${guildId}/role-panels/${saved.id}` : `/api/guilds/${guildId}/role-panels`, {
              method: saved ? "PUT" : "POST",
              body: { channelId: draft.channelId, title: draft.title, description: draft.description, mode: draft.mode, roles: draft.roles },
            });
            savedSettings(result.settings);
            toast(t(saved ? "rolePanelSaved" : "rolePanelPosted"));
            list();
          } catch (error) {
            failed(error);
          } finally {
            saveButton.disabled = false;
          }
        },
      },
      h("h3", { class: "role-panel-heading" }, saved ? t("rolePanelEditing", { id: saved.id }) : t("rolePanelCreating")),
      h(
        "div",
        { class: "role-panel-layout" },
        h(
          "div",
          { class: "rule-body" },
          field("rolePanelChannel", "rolePanelChannelHelp", channel),
          field("rolePanelTitle", null, title),
          field("rolePanelDescription", "rolePanelDescriptionHelp", description),
          field("rolePanelModeLabel", "rolePanelModeHelp", mode),
          h(
            "div",
            { class: "field wide" },
            h("span", { class: "field-label" }, t("rolePanelRoles"), " ", roleCount),
            roleRows,
            addPicker,
            h("span", { class: "help" }, t("rolePanelRolesHelp", { max: MAX_PANEL_ROLES })),
          ),
        ),
        h("div", { class: "role-panel-side" }, h("span", { class: "field-label" }, t("rolePanelPreview")), preview),
      ),
      h(
        "div",
        { class: "toolbar" },
        h("span", { class: "grow" }),
        h(
          "button",
          {
            class: "ghost",
            type: "button",
            onclick: () => {
              state.unsaved = false;
              list();
            },
          },
          t("cancel"),
        ),
        saveButton,
      ),
    );
    drawRoles();
    preview.replaceChildren(rolePanelPreview(draft, data));
    body.replaceChildren(form);
    title.focus();
  }

  list();
  return card(
    t("sectionRolePanels"),
    "layers",
    "blue",
    h("div", { class: "toolbar" }, h("p", { class: "help grow" }, t("rolePanelsHelp")), countPill, newButton),
    data.guild.community ? h("p", { class: "tip" }, icon("sparkles"), h("span", {}, t("rolePanelsOnboardingTip"))) : null,
    body,
  );
}

// The starboard settings on the Community page, or null when no channel is picked (off).
function readStarboard(form) {
  const channelId = form.querySelector("#starboardChannelId").value;
  if (!channelId) {
    return null;
  }
  return {
    channelId,
    threshold: Number(form.querySelector("#starboardThreshold").value),
    // Left empty, the star stays the default.
    emoji: form.querySelector("#starboardEmoji").value.trim() || STARBOARD_DEFAULTS.emoji,
  };
}

// The birthday settings on the Community page, or null when neither a channel nor a role is picked (off).
function readBirthdays(form) {
  const channelId = form.querySelector("#birthdayChannelId").value || null;
  const roleId = form.querySelector("#birthdayRoleId").value || null;
  if (!channelId && !roleId) {
    return null;
  }
  return {
    channelId,
    roleId,
    message: form.querySelector("#birthdayMessage").value.replace(/\r\n?/g, "\n").trim() || null,
    timezone: form.querySelector("#birthdayTimezone").value.trim() || "UTC",
  };
}

// --- Time zone picker -------------------------------------------------------------

// The regions a time zone's name starts with, in the order the picker lists them.
// Zones outside these (UTC, old aliases) go under "Other".
const TIME_ZONE_REGIONS = ["America", "Europe", "Africa", "Asia", "Australia", "Pacific", "Atlantic", "Indian", "Antarctica", "Arctic"];

// Minutes ahead of UTC for a zone at the given moment, from "GMT+05:30" style names.
function timeZoneOffset(zone, at) {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" })
    .formatToParts(at)
    .find((part) => part.type === "timeZoneName")?.value;
  const match = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name ?? "");
  return match ? (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3] ?? 0)) : 0;
}

// "UTC+5:30", "UTC−3", "UTC+0".
function formatOffset(minutes) {
  const sign = minutes < 0 ? "−" : "+";
  const hours = Math.floor(Math.abs(minutes) / 60);
  const rest = Math.abs(minutes) % 60;
  return `UTC${sign}${hours}${rest ? `:${String(rest).padStart(2, "0")}` : ""}`;
}

// Browsers still list some zones by their old names. They work the same (the bot
// accepts both), but people search for and recognise the new ones.
const TIME_ZONE_NEW_NAMES = {
  "Africa/Asmera": "Africa/Asmara",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "America/Godthab": "America/Nuuk",
  "America/Indianapolis": "America/Indiana/Indianapolis",
  "America/Louisville": "America/Kentucky/Louisville",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Europe/Kiev": "Europe/Kyiv",
  "Pacific/Enderbury": "Pacific/Kanton",
  "Pacific/Ponape": "Pacific/Pohnpei",
  "Pacific/Truk": "Pacific/Chuuk",
};
const newTimeZoneName = (zone) => TIME_ZONE_NEW_NAMES[zone] ?? zone;

// The zone's name without its region, readable: "America/Argentina/Buenos_Aires" → "Argentina › Buenos Aires".
const timeZoneCity = (zone) => {
  const name = newTimeZoneName(zone);
  return (name.includes("/") ? name.split("/").slice(1) : [name]).join(" › ").replaceAll("_", " ");
};
const timeZoneRegion = (zone) => (TIME_ZONE_REGIONS.includes(zone.split("/")[0]) && zone.includes("/") ? zone.split("/")[0] : "Other");

// Every zone the browser knows, with its offset and search text, worked out once
// a page load (an offset only moves with daylight saving). `extra` adds a saved
// zone the list doesn't have, such as an old alias like "US/Eastern".
let timeZoneCache = null;
function timeZoneList(extra) {
  if (!timeZoneCache) {
    const now = new Date();
    const names = (zone, locale, style) =>
      new Intl.DateTimeFormat(locale, { timeZone: zone, timeZoneName: style }).formatToParts(now).find((part) => part.type === "timeZoneName")?.value ?? "";
    const make = (zone) => {
      const offset = timeZoneOffset(zone, now);
      const plain = formatOffset(offset).replace("−", "-");
      const hours = plain.slice(3);
      return {
        zone,
        offset,
        city: timeZoneCity(zone),
        region: timeZoneRegion(zone),
        text: searchable(
          [zone.replaceAll("_", " "), newTimeZoneName(zone).replaceAll("_", " "), plain, `GMT${hours}`, hours, names(zone, "en-US", "short"), names(zone, "en-US", "long"), names(zone, state.language, "long")].join(" "),
        ),
      };
    };
    const zones = Intl.supportedValuesOf?.("timeZone") ?? [];
    timeZoneCache = { make, items: ["UTC", ...zones.filter((zone) => zone !== "UTC")].map(make) };
  }
  const { make, items } = timeZoneCache;
  if (!extra || items.some((item) => item.zone === extra)) {
    return items;
  }
  // A saved new name ("Asia/Kolkata") takes the place of the browser's old one, so it isn't listed twice.
  const old = items.findIndex((item) => newTimeZoneName(item.zone) === extra);
  return old >= 0 ? items.map((item, index) => (index === old ? make(extra) : item)) : [...items, make(extra)];
}

// The time now in a zone, as "4:32 PM", with the weekday added when it's a
// different day there than here ("Tue 4:32 PM") – which matters for birthdays.
function timeIn(item) {
  const now = Date.now();
  const there = new Date(now + item.offset * 60_000);
  const here = new Date(now - new Date(now).getTimezoneOffset() * 60_000);
  const otherDay = there.getUTCDate() !== here.getUTCDate();
  return new Intl.DateTimeFormat(state.language, { timeZone: "UTC", hour: "numeric", minute: "2-digit", weekday: otherDay ? "short" : undefined }).format(there);
}

// A searchable time zone picker that keeps its value in a hidden input `id`, so
// forms read it like any other field. A button shows the chosen zone with its
// offset and time there now; opening it shows a search box, quick picks (your
// own zone, UTC) and every zone grouped by region, sorted by offset. Arrow keys,
// Enter and Esc work in the search box.
function timeZonePicker({ id, value, labelKey, helpKey }) {
  const fallback = "UTC";
  const mine = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const items = timeZoneList(value);
  const byZone = new Map(items.map((item) => [item.zone, item]));
  const regionRank = (region) => (region === "Other" ? -1 : TIME_ZONE_REGIONS.indexOf(region));
  const sorted = [...items].sort((a, b) => regionRank(a.region) - regionRank(b.region) || a.offset - b.offset || a.city.localeCompare(b.city));

  const labelId = `${id}Label`;
  const listId = `${id}List`;
  const input = h("input", { type: "hidden", id, value: value || fallback });
  const summary = h("span", { class: "tz-summary" });
  const trigger = h("button", {
    type: "button",
    class: "tz-trigger",
    "aria-haspopup": "listbox",
    "aria-expanded": "false",
    "aria-controls": listId,
    "aria-labelledby": `${labelId} ${id}Summary`,
  });
  summary.id = `${id}Summary`;
  trigger.append(icon("globe"), summary, icon("chevronDown", "icon small tz-chevron"));
  const search = h("input", {
    type: "search",
    role: "combobox",
    autocomplete: "off",
    spellcheck: false,
    "aria-controls": listId,
    "aria-expanded": "true",
    "aria-autocomplete": "list",
    placeholder: t("tzSearch"),
    "aria-label": t("tzSearch"),
  });
  const list = h("ul", { id: listId, class: "tz-list", role: "listbox", "aria-labelledby": labelId });
  const count = h("span", { class: "muted tz-count", "aria-live": "polite" });
  const quick = h("div", { class: "tz-quick" });
  const panel = h("div", { class: "tz-panel", hidden: true }, h("div", { class: "tz-search" }, icon("search"), search), quick, list, count);
  const root = h(
    "div",
    { class: "field tz-field" },
    h("span", { class: "field-label", id: labelId }, t(labelKey)),
    input,
    trigger,
    panel,
    helpKey ? h("span", { class: "help" }, t(helpKey)) : null,
  );

  let shown = [];
  let active = 0;

  const describe = (zone) => {
    const item = byZone.get(zone);
    return item
      ? [h("strong", {}, item.zone === "UTC" ? "UTC" : item.city), h("span", { class: "muted" }, `${item.region === "Other" ? "" : `${t(`tzRegion_${item.region}`)} · `}${formatOffset(item.offset)} · ${timeIn(item)}`)]
      : [h("strong", {}, zone)];
  };
  const paintSummary = () => summary.replaceChildren(...describe(input.value));

  const choose = (zone) => {
    const changed = input.value !== zone;
    input.value = zone;
    paintSummary();
    close();
    trigger.focus();
    if (changed) {
      // Hidden inputs don't fire events, so tell the form (and its save bar) ourselves.
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  };

  const optionId = (index) => `${id}Option${index}`;
  // Scrolls the list (never the page) so the highlighted zone shows: in the middle
  // when the picker opens, otherwise just enough.
  const reveal = (row, centre) => {
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    const header = list.querySelector(".tz-group")?.offsetHeight ?? 0;
    if (centre) {
      list.scrollTop = top - (list.clientHeight - row.offsetHeight) / 2;
    } else if (top - header < list.scrollTop) {
      list.scrollTop = top - header;
    } else if (bottom > list.scrollTop + list.clientHeight) {
      list.scrollTop = bottom - list.clientHeight;
    }
  };
  const paint = (centre = false) => {
    const rows = [];
    let region = null;
    shown.forEach((item, index) => {
      if (item.region !== region) {
        region = item.region;
        rows.push(h("li", { class: "tz-group", role: "presentation" }, t(`tzRegion_${region}`)));
      }
      const selected = item.zone === input.value;
      const row = h(
        "li",
        {
          id: optionId(index),
          role: "option",
          class: `tz-option${index === active ? " active" : ""}`,
          "aria-selected": String(selected),
          onmousedown: (event) => event.preventDefault(),
          onclick: () => choose(item.zone),
          onmousemove: () => {
            if (active !== index) {
              list.querySelector(".tz-option.active")?.classList.remove("active");
              row.classList.add("active");
              active = index;
              search.setAttribute("aria-activedescendant", optionId(index));
            }
          },
        },
        h("span", { class: "tz-city" }, item.zone === "UTC" ? t("tzUtc") : item.city),
        h("span", { class: "tz-offset" }, formatOffset(item.offset)),
        h("span", { class: "tz-time muted" }, timeIn(item)),
        selected ? icon("check", "icon small tz-tick") : h("span", { class: "tz-tick" }),
      );
      rows.push(row);
    });
    if (shown.length === 0) {
      rows.push(h("li", { class: "muted empty", role: "presentation" }, t("nothingMatches")));
    }
    list.replaceChildren(...rows);
    count.textContent = t("tzCount", { count: shown.length });
    if (shown[active]) {
      search.setAttribute("aria-activedescendant", optionId(active));
      reveal(list.querySelector(".tz-option.active"), centre);
    } else {
      search.removeAttribute("aria-activedescendant");
    }
  };

  const filter = () => {
    const words = searchWords(search.value);
    shown = words.length ? sorted.filter((item) => matchesWords(item.text, words)) : sorted;
    const current = shown.findIndex((item) => item.zone === input.value);
    active = words.length || current < 0 ? 0 : current;
    paint(!words.length);
  };

  const paintQuick = () => {
    const picks = [mine, "UTC"].filter((zone, index, all) => zone && byZone.has(zone) && all.indexOf(zone) === index);
    quick.replaceChildren(
      ...picks.map((zone) =>
        h(
          "button",
          { type: "button", class: `tz-chip${zone === input.value ? " on" : ""}`, onmousedown: (event) => event.preventDefault(), onclick: () => choose(zone) },
          zone === mine ? t("tzMine", { zone: byZone.get(zone).city }) : t("tzUtc"),
        ),
      ),
    );
  };

  const open = () => {
    panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    root.classList.add("open");
    search.value = "";
    paintQuick();
    filter();
    search.focus();
  };
  function close() {
    panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    root.classList.remove("open");
  }

  trigger.addEventListener("click", () => (panel.hidden ? open() : close()));
  search.addEventListener("input", filter);
  search.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      active = shown.length === 0 ? 0 : (active + step + shown.length) % shown.length;
      paint();
    } else if (event.key === "Enter") {
      // Enter picks the highlighted zone and must never submit the settings form.
      event.preventDefault();
      if (shown[active]) {
        choose(shown[active].zone);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (search.value) {
        search.value = "";
        filter();
      } else {
        close();
        trigger.focus();
      }
    }
  });
  // Leaving the picker (Tab, or a click elsewhere) closes it.
  root.addEventListener("focusout", (event) => {
    if (!panel.hidden && !root.contains(event.relatedTarget)) {
      close();
    }
  });

  // Keep "the time there now" current while the page is open.
  const timer = setInterval(() => {
    if (!root.isConnected) {
      clearInterval(timer);
    } else if (panel.hidden) {
      paintSummary();
    }
  }, 30_000);

  paintSummary();
  return root;
}

function birthdayCard(data, postable, defaults, extra = null) {
  const saved = data.settings.birthdays ?? {};
  const roles = data.roles
    .filter((role) => role.id !== data.guild.id && !role.managed && (BigInt(role.permissions ?? 0) & BIRTHDAY_ROLE_FORBIDDEN) === 0n)
    .map((role) => roleItem(role));
  return card(
    t("sectionBirthdays"),
    "cake",
    "pink",
    h(
      "div",
      { class: "rule-body" },
      field("birthdayChannel", "birthdayChannelHelp", picker({ id: "birthdayChannelId", options: postable, value: saved.channelId, emptyLabel: t("communityOff") })),
      field("birthdayRole", "birthdayRoleHelp", picker({ id: "birthdayRoleId", options: roles, value: saved.roleId, emptyLabel: t("communityOff") })),
    ),
    timeZonePicker({ id: "birthdayTimezone", value: saved.timezone ?? "UTC", labelKey: "birthdayTimezone", helpKey: "birthdayTimezoneHelp" }),
    field("birthdayMessage", "birthdayMessageHelp", messageBox("birthdayMessage", saved.message, defaults.birthdayMessage, MAX_BIRTHDAY_MESSAGE_LENGTH, "birthday", { examples: { server: data.guild.name } })),
    extra,
  );
}

// The channels the bot can post in, with "Off" first, for community pickers.
const offPicker = (data, id, value) => picker({ id, options: postableChannels(data), value, emptyLabel: t("communityOff") });

// An embed for the welcome message, the leave message or the welcome DM: a
// switch that opens a small embed editor, with a live preview of the whole
// message (the text box above it plus the embed) using example values.
// `read(form)` gives what the server saves: the embed without empty parts, or
// null when it's off (the same shape the server sends back, so an untouched
// editor doesn't count as a change).
function welcomeEmbedEditor({ id, saved, data, textBox, examples, defaultColor }) {
  const embedOf = saved && typeof saved === "object" ? saved : null;
  const brand = Number.isInteger(defaultColor) ? defaultColor : 0x7c5cff;
  const input = (suffix, attributes = {}) => h("input", { id: `${id}${suffix}`, type: "text", ...attributes });
  const enabled = h("input", { id: `${id}On`, type: "checkbox", checked: Boolean(embedOf) });
  const ownColor = h("input", { id: `${id}OwnColor`, type: "checkbox", checked: Number.isInteger(embedOf?.color) });
  const colorInput = h("input", { id: `${id}Color`, type: "color", value: hexColor(Number.isInteger(embedOf?.color) ? embedOf.color : brand), "aria-label": t("embedColor") });
  const swatches = EMBED_SWATCHES.map((swatch) => {
    const button = h("button", {
      type: "button",
      class: "swatch",
      title: swatch,
      "aria-label": swatch,
      onclick: () => {
        colorInput.value = swatch;
        ownColor.checked = true;
        colorInput.dispatchEvent(new Event("input", { bubbles: true }));
      },
    });
    button.style.setProperty("--swatch", swatch);
    return button;
  });
  const title = input("Title", { maxLength: 256, value: embedOf?.title ?? "" });
  const description = h("textarea", { id: `${id}Description`, rows: 4, maxLength: 4096 }, embedOf?.description ?? "");
  const image = input("Image", { placeholder: "https://…", value: embedOf?.image?.url ?? "" });
  const thumbnail = input("Thumbnail", { placeholder: "https://…", value: embedOf?.thumbnail?.url ?? "" });
  const avatar = h("input", { id: `${id}Avatar`, type: "checkbox", checked: Boolean(embedOf?.memberAvatar) });
  const footer = input("Footer", { maxLength: 2048, value: embedOf?.footer?.text ?? "" });
  const fields = editableList({ items: embedOf?.fields ?? [], max: MAX_EMBED_FIELDS, makeRow: embedFieldRow, focus: ".embed-field-name", emptyKey: "embedNoFields", addKey: "embedAddField" });
  const preview = h("div", { class: "embed-preview" });
  const count = h("span", { class: "char-count" });
  const values = { ...exampleValues("welcome"), ...examples };
  const fill = (text) => fillVariables(text, "welcome", values);
  const tools = (box) => withVariables(box, "welcome", { preview: false, examples });

  const read = () => {
    if (!enabled.checked) {
      return null;
    }
    const embed = {};
    const put = (key, value) => value && (embed[key] = value);
    put("title", title.value.trim());
    put("description", description.value.replace(/\r\n?/g, "\n").trim());
    if (ownColor.checked) {
      embed.color = colorNumber(colorInput.value);
    }
    const footerText = footer.value.trim();
    if (footerText) {
      embed.footer = { text: footerText };
    }
    if (image.value.trim()) {
      embed.image = { url: image.value.trim() };
    }
    if (avatar.checked) {
      embed.memberAvatar = true;
    } else if (thumbnail.value.trim()) {
      embed.thumbnail = { url: thumbnail.value.trim() };
    }
    const rows = [...fields.list.querySelectorAll(".embed-field-row")]
      .map((row) => ({
        name: row.querySelector(".embed-field-name").value.trim(),
        value: row.querySelector(".embed-field-value").value.trim(),
        inline: row.querySelector(".embed-field-inline").checked,
      }))
      .filter((row) => row.name || row.value);
    if (rows.length > 0) {
      embed.fields = rows;
    }
    // Only a colour isn't an embed Discord shows; the server drops it too.
    return Object.keys(embed).some((key) => key !== "color") ? embed : null;
  };

  const body = h(
    "div",
    { class: "welcome-embed-body", hidden: !embedOf },
    h(
      "div",
      { class: "embed-color-row" },
      h("label", { class: "switch" }, ownColor, h("span", {}, t("welcomeEmbedOwnColor"))),
      colorInput,
      h("div", { class: "swatches" }, swatches),
    ),
    field("embedTitle", null, tools(title)),
    field("embedDescription", "embedDescriptionHelp", tools(description)),
    h("div", { class: "toolbar" }, h("strong", { class: "grow" }, t("embedFields")), fields.count, fields.addButton),
    fields.empty,
    fields.list,
    h("div", { class: "embed-grid" }, field("embedImage", null, image), field("embedThumbnail", null, thumbnail)),
    h("label", { class: "switch" }, avatar, h("span", {}, t("welcomeEmbedAvatar"))),
    field("embedFooter", null, tools(footer)),
    h("div", { class: "toolbar" }, count),
    h("strong", {}, t("embedPreview")),
    preview,
  );

  const refresh = () => {
    body.hidden = !enabled.checked;
    thumbnail.disabled = avatar.checked;
    if (!enabled.checked) {
      return;
    }
    const embed = read() ?? {};
    const rows = (embed.fields ?? []).map((row) => ({ name: fill(row.name), value: fill(row.value), inline: row.inline }));
    const ownText = textBox.value.trim();
    const message = {
      content: ownText ? fill(ownText) : "",
      embed: {
        title: fill(embed.title ?? ""),
        url: "",
        description: fill(embed.description ?? ""),
        color: embed.color ?? brand,
        author: { name: "", icon_url: "" },
        footer: { text: fill(embed.footer?.text ?? "") },
        image: { url: embed.image?.url ?? "" },
        thumbnail: { url: embed.memberAvatar ? new URL("/favicon.svg", location.href).href : embed.thumbnail?.url ?? "" },
        fields: rows,
      },
    };
    preview.replaceChildren(embedPreview(message, data));
    preview.querySelectorAll("[data-color]").forEach((element) => element.style.setProperty("--embed-color", element.dataset.color || "transparent"));
    const total = [embed.title, embed.description, embed.footer?.text, ...rows.flatMap((row) => [row.name, row.value])].filter(Boolean).join("").length;
    count.textContent = t("embedTotal", { count: formatNumber(total), max: "6,000" });
    count.classList.toggle("danger-text", total > 6000);
  };

  const element = h(
    "div",
    { class: "welcome-embed", oninput: refresh, onchange: refresh },
    h("label", { class: "switch" }, enabled, h("span", {}, t("welcomeEmbedOn"))),
    h("span", { class: "help" }, t("welcomeEmbedHelp")),
    body,
  );
  textBox.addEventListener("input", refresh);
  refresh();
  return { element, read };
}

async function showWelcome(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const { settings } = data;
  const defaults = data.communityDefaults ?? {};
  const serverExample = { examples: { server: data.guild.name } };
  const box = (id, placeholder) => messageBox(id, settings[id], placeholder, MAX_MESSAGE_LENGTH, "welcome", serverExample);
  const welcomeBox = box("welcomeMessage", defaults.welcomeMessage);
  const dmBox = box("welcomeDm", t("welcomeDmPlaceholder"));
  const leaveBox = box("leaveMessage", defaults.leaveMessage);
  const editor = (id, wrapper) =>
    welcomeEmbedEditor({ id, saved: settings[id], data, textBox: wrapper.querySelector("textarea"), examples: serverExample.examples, defaultColor: defaults.embedColor });
  const welcomeEmbed = editor("welcomeEmbed", welcomeBox);
  const dmEmbed = editor("welcomeDmEmbed", dmBox);
  const leaveEmbed = editor("leaveEmbed", leaveBox);
  const milestones = settings.memberMilestones ?? null;
  const milestoneBox = messageBox("milestoneMessage", milestones?.message ?? "", defaults.milestoneMessage ?? "", MAX_MESSAGE_LENGTH, "welcome", serverExample);
  const views = pageViews("welcome");
  const welcomeLook = cardLookPicker(guildId, data, "welcome");
  settingsPage({
    data,
    pageId: "welcome",
    views,
    intro: t("welcomeIntro"),
    cards: [
      card(
        t("sectionWelcome"),
        "userPlus",
        "pink",
        field("welcomeChannel", "welcomeChannelHelp", offPicker(data, "welcomeChannelId", settings.welcomeChannelId)),
        field("welcomeMessage", "messagePlaceholdersHelp", welcomeBox),
        welcomeEmbed.element,
        h(
          "label",
          { class: "switch-card" },
          h("span", { class: "switch-text" }, h("strong", {}, t("welcomeCardOn")), h("span", { class: "help" }, t("welcomeCardHelp"))),
          h("span", { class: "switch" }, h("input", { id: "welcomeCard", type: "checkbox", role: "switch", checked: settings.welcomeCard === true, "aria-label": t("welcomeCardOn") })),
        ),
        welcomeLook.element,
        testRow(guildId, data, "welcome", "testWelcomeHelp"),
      ),
      onlyIn("advanced", card(t("welcomeDm"), "message", "blue", field("welcomeDm", "welcomeDmHelp", dmBox), dmEmbed.element, testRow(guildId, data, "welcomeDm", "testWelcomeDmHelp"))),
      card(
        t("sectionLeave"),
        "logout",
        "gray",
        field("leaveChannel", "leaveChannelHelp", offPicker(data, "leaveChannelId", settings.leaveChannelId)),
        field("leaveMessage", "messagePlaceholdersHelp", leaveBox),
        leaveEmbed.element,
        testRow(guildId, data, "leave", "testLeaveHelp"),
      ),
      onlyIn("advanced", card(
        t("sectionMilestones"),
        "trophy",
        "amber",
        h("p", { class: "help" }, t("milestonesHelp")),
        field("milestoneChannel", "milestoneChannelHelp", offPicker(data, "milestoneChannel", milestones?.channelId ?? null)),
        field(
          "milestoneEvery",
          "milestoneEveryHelp",
          h("input", { id: "milestoneEvery", type: "number", min: MILESTONE_EVERY.min, max: MILESTONE_EVERY.max, step: 1, value: milestones?.every ?? MILESTONE_EVERY.default }),
        ),
        field("milestoneMessage", "milestoneMessageHelp", milestoneBox),
        testRow(guildId, data, "milestone", "testMilestoneHelp"),
      )),
      onlyIn("advanced", card(
        t("sectionInviteTracking"),
        "users",
        "green",
        h(
          "label",
          { class: "switch-card" },
          h("span", { class: "switch-text" }, h("strong", {}, t("inviteTrackingOn")), h("span", { class: "help" }, t("inviteTrackingHelp"))),
          h("span", { class: "switch" }, h("input", { id: "inviteTracking", type: "checkbox", role: "switch", checked: settings.inviteTracking === true, "aria-label": t("inviteTrackingOn") })),
        ),
      )),
    ],
    fields: {
      welcomeChannelId: selectValue("welcomeChannelId"),
      welcomeMessage: textValue("welcomeMessage"),
      welcomeEmbed: welcomeEmbed.read,
      welcomeDm: textValue("welcomeDm"),
      welcomeDmEmbed: dmEmbed.read,
      leaveChannelId: selectValue("leaveChannelId"),
      leaveMessage: textValue("leaveMessage"),
      leaveEmbed: leaveEmbed.read,
      memberMilestones: readMilestones,
      inviteTracking: (form) => form.querySelector("#inviteTracking").checked || null,
      welcomeCard: (form) => form.querySelector("#welcomeCard").checked || null,
      cardLook: welcomeLook.read,
    },
  });
}

const MILESTONE_EVERY = { min: 10, max: 1_000_000, default: 100 };

// The rank and welcome card styles (images/cardLook.js). Pro styles and an
// uploaded background are Pro extras.
const CARD_STYLES = [
  { name: "classic", pro: false },
  { name: "aurora", pro: false },
  { name: "monarch", pro: true },
  { name: "midnight", pro: true },
  { name: "sunset", pro: true },
  { name: "neon", pro: true },
  { name: "sakura", pro: true },
];
const CARD_SIZES = { rank: { width: 934, height: 282 }, welcome: { width: 1024, height: 450 } };
const MAX_BACKGROUND_BYTES = 580 * 1024;

// A picture file cropped to fill the card (like CSS cover) as a JPEG data: URL
// under MAX_BACKGROUND_BYTES, or null when it can't be read.
async function cardBackgroundDataUrl(file, { width, height }) {
  try {
    const url = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
    const drawWidth = image.naturalWidth * scale;
    const drawHeight = image.naturalHeight * scale;
    canvas.getContext("2d").drawImage(image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
    for (const quality of [0.88, 0.78, 0.66, 0.5]) {
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      if ((dataUrl.length - dataUrl.indexOf(",") - 1) * 0.75 <= MAX_BACKGROUND_BYTES) {
        return dataUrl;
      }
    }
    return null;
  } catch {
    return null;
  }
}

// The style picker, live preview and (on Pro) background upload for one card.
// Returns { element, read } where read(form) gives the whole Setting.CARD_LOOK.
function cardLookPicker(guildId, data, kind) {
  const saved = data.settings.cardLook ?? { rank: { style: "classic" }, welcome: { style: "classic" } };
  const pro = guildPlan() === Plan.PRO;
  const id = `${kind}CardStyle`;
  const select = h(
    "select",
    { id },
    CARD_STYLES.map(({ name, pro: proStyle }) =>
      h("option", { value: name, selected: saved[kind]?.style === name, disabled: proStyle && !pro && saved[kind]?.style !== name }, proStyle ? `${t(`cardStyle_${name}`)} (Pro)` : t(`cardStyle_${name}`)),
    ),
  );
  const preview = h("img", { class: "card-look-preview", alt: t("cardLookPreviewAlt"), loading: "lazy", width: CARD_SIZES[kind].width, height: CARD_SIZES[kind].height });
  let version = 0;
  const refresh = () => {
    version += 1;
    preview.src = `/api/guilds/${guildId}/cards/${kind}/preview?style=${encodeURIComponent(select.value)}&v=${version}`;
  };
  select.addEventListener("change", refresh);
  refresh();

  const status = h("span", { class: "help" });
  const fileInput = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp", hidden: true });
  const removeButton = h("button", { type: "button", class: "ghost small", hidden: true }, icon("x", "icon small"), t("cardBackgroundRemove"));
  const uploadButton = h("button", { type: "button", class: "small", disabled: !pro, onclick: () => fileInput.click() }, icon("image", "icon small"), t("cardBackgroundUpload"));
  const showSaved = (backgrounds) => {
    removeButton.hidden = !backgrounds?.[kind];
    status.textContent = backgrounds?.[kind] ? t("cardBackgroundSaved") : pro ? t("cardBackgroundNone") : t("cardBackgroundProOnly");
  };
  api(`/api/guilds/${guildId}/cards`).then((result) => showSaved(result.backgrounds)).catch(() => showSaved(null));
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) {
      return;
    }
    const image = await cardBackgroundDataUrl(file, CARD_SIZES[kind]);
    if (!image) {
      toast(t("cardBackgroundUnreadable"), "error");
      return;
    }
    uploadButton.disabled = true;
    try {
      const result = await api(`/api/guilds/${guildId}/cards/${kind}/background`, { method: "PUT", body: { image } });
      showSaved(result.backgrounds);
      refresh();
      toast(t("cardBackgroundUploaded"));
    } catch (error) {
      failed(error);
    } finally {
      uploadButton.disabled = !pro;
    }
  });
  removeButton.addEventListener("click", async () => {
    try {
      const result = await api(`/api/guilds/${guildId}/cards/${kind}/background`, { method: "DELETE" });
      showSaved(result.backgrounds);
      refresh();
    } catch (error) {
      failed(error);
    }
  });

  const element = h(
    "div",
    { class: "card-look" },
    field(kind === "rank" ? "rankCardStyle" : "welcomeCardStyle", pro ? "cardStyleHelp" : "cardStyleHelpFree", select),
    preview,
    h("div", { class: "card-look-actions" }, h("span", { class: "field-label" }, t("cardBackground")), uploadButton, removeButton, fileInput, pro ? null : proBadge()),
    status,
  );
  const read = () => {
    const look = { rank: { style: saved.rank?.style ?? "classic" }, welcome: { style: saved.welcome?.style ?? "classic" }, [kind]: { style: select.value } };
    return look.rank.style === "classic" && look.welcome.style === "classic" ? null : look;
  };
  return { element, read };
}

// Member milestones on the Welcome page, or null without a channel.
function readMilestones(form) {
  const channelId = form.querySelector("#milestoneChannel").value || null;
  if (!channelId) {
    return null;
  }
  const every = Number(form.querySelector("#milestoneEvery").value);
  const message = form.querySelector("#milestoneMessage").value.trim() || null;
  return { channelId, every: Number.isInteger(every) ? every : MILESTONE_EVERY.default, message };
}

// Role persistence on the Roles & panels page, or null when it's off with nothing ignored.
function readRolePersist(form) {
  const enabled = form.querySelector("#persistEnabled").checked;
  const ignoredRoleIds = checkedList("persistIgnore")(form) ?? [];
  return enabled || ignoredRoleIds.length > 0 ? { enabled, ignoredRoleIds } : null;
}

async function showRoles(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const persist = data.settings.rolePersist ?? {};
  const givable = data.roles
    .filter((role) => !role.managed && (BigInt(role.permissions ?? 0) & AUTOROLE_FORBIDDEN) === 0n)
    .map((role) => roleItem(role, { dot: true }));
  const views = pageViews("roles");
  settingsPage({
    data,
    pageId: "roles",
    views,
    intro: t("rolesIntro"),
    cards: [
      data.guild.community ? h("p", { class: "tip" }, icon("sparkles"), h("span", {}, t("onboardingTip"))) : null,
      card(
        t("sectionAutoroles"),
        "gift",
        "green",
        h("p", { class: "help" }, t("autorolesHelp", { max: planLimit("autoroles") })),
        checkList({ name: "autorole", items: givable, checked: data.settings.autoroleIds ?? [], filterKey: "filterRoles" }),
        h(
          "label",
          { class: "switch-card" },
          h("span", { class: "switch-text" }, h("strong", {}, t("autorolesOnJoin")), h("span", { class: "help" }, t("autorolesOnJoinHelp"))),
          h("span", { class: "switch" }, h("input", { id: "autorolesOnJoin", type: "checkbox", role: "switch", checked: Boolean(data.settings.autorolesOnJoin), "aria-label": t("autorolesOnJoin") })),
        ),
      ),
      onlyIn("advanced", card(
        t("sectionBotAutoroles"),
        "bot",
        "blue",
        h("p", { class: "help" }, t("botAutorolesHelp", { max: planLimit("autoroles") })),
        checkList({ name: "botAutorole", items: givable, checked: data.settings.botAutoroleIds ?? [], filterKey: "filterRoles" }),
      )),
      onlyIn("advanced", card(
        t("sectionPersist"),
        "refresh",
        "purple",
        h(
          "label",
          { class: "switch-card" },
          h("span", { class: "switch-text" }, h("strong", {}, t("persistEnabled")), h("span", { class: "help" }, t("persistHelp"))),
          h("span", { class: "switch" }, h("input", { id: "persistEnabled", type: "checkbox", role: "switch", checked: Boolean(persist.enabled), "aria-label": t("persistEnabled") })),
        ),
        h("p", { class: "help" }, t("persistIgnoreHelp")),
        checkList({
          name: "persistIgnore",
          items: data.roles.filter((role) => !role.managed).map((role) => roleItem(role, { dot: true })),
          checked: persist.ignoredRoleIds ?? [],
          filterKey: "filterRoles",
        }),
      )),
      onlyIn("advanced", card(
        t("sectionRoleConfirm"),
        "check",
        "blue",
        h(
          "label",
          { class: "switch-card" },
          h("span", { class: "switch-text" }, h("strong", {}, t("roleConfirmDefault")), h("span", { class: "help" }, t("roleConfirmDefaultHelp"))),
          h(
            "span",
            { class: "switch" },
            h("input", { id: "roleConfirmDefault", type: "checkbox", role: "switch", checked: data.settings.roleConfirmations !== false, "aria-label": t("roleConfirmDefault") }),
          ),
        ),
      )),
    ],
    fields: {
      autoroleIds: checkedList("autorole"),
      botAutoroleIds: checkedList("botAutorole"),
      // Off (wait for the rules) is the default, saved as no value.
      autorolesOnJoin: (form) => (form.querySelector("#autorolesOnJoin").checked ? true : null),
      rolePersist: readRolePersist,
      // On is the default, saved as no value.
      roleConfirmations: (form) => (form.querySelector("#roleConfirmDefault").checked ? null : false),
    },
    after: rolePanelManager(guildId, data),
  });
}

// --- Quotes -------------------------------------------------------------------------
//
// How quotes work (quotes/options.js): on or off, the quote channel, who may
// make, show and manage quotes, the quote reaction and the look new cards
// start with, saved with the page's Save bar. Under them, the quote book
// itself: search, fix a quote's text, delete, and see each card.

const QUOTE_THEMES = ["mono", "rabble", "ocean", "forest", "sunset", "rose", "gold", "aurora", "neon", "midnight"];
// Pro themes (quotes/style.js PRO_THEMES): listed for every server, picked on Pro.
const PRO_QUOTE_THEMES = new Set(["gold", "aurora", "neon", "midnight"]);
const QUOTE_FONTS = ["sans", "serif", "mono", "hand", "round"];
const QUOTE_STYLE_DEFAULTS = { theme: "mono", light: false, color: false, bold: false, font: "sans" };
const QUOTE_DEFAULTS = {
  enabled: true,
  channelId: null,
  makeRoleIds: [],
  viewRoleIds: [],
  managerRoleIds: [],
  denyRoleIds: [],
  removeOwn: true,
  selfQuotes: true,
  botQuotes: true,
  reactionEmoji: null,
  reactionCount: 3,
  style: QUOTE_STYLE_DEFAULTS,
};
const MAX_QUOTE_REACTIONS = 50;

function readQuoteStyle(form) {
  return {
    theme: form.querySelector("#quoteTheme").value,
    light: form.querySelector("#quoteLight").checked,
    color: form.querySelector("#quoteColor").checked,
    bold: form.querySelector("#quoteBold").checked,
    font: form.querySelector("#quoteFont").value,
  };
}

// Always the whole object: the server saves the defaults as no value.
function readQuotes(form) {
  const count = Number(form.querySelector("#quoteReactionCount").value);
  return {
    enabled: form.querySelector("#quotesEnabled").checked,
    channelId: form.querySelector("#quoteChannel").value || null,
    makeRoleIds: checkedList("quoteMake")(form) ?? [],
    viewRoleIds: checkedList("quoteView")(form) ?? [],
    managerRoleIds: checkedList("quoteManagers")(form) ?? [],
    denyRoleIds: checkedList("quoteDeny")(form) ?? [],
    removeOwn: form.querySelector("#quoteRemoveOwn").checked,
    selfQuotes: form.querySelector("#quoteSelf").checked,
    botQuotes: form.querySelector("#quoteBots").checked,
    reactionEmoji: form.querySelector("#quoteReactionEmoji").value.trim() || null,
    reactionCount: Number.isInteger(count) ? count : QUOTE_DEFAULTS.reactionCount,
    style: readQuoteStyle(form),
  };
}

async function showQuotes(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const options = { ...QUOTE_DEFAULTS, ...(data.settings.quotes ?? {}) };
  const style = { ...QUOTE_STYLE_DEFAULTS, ...(options.style ?? {}) };
  const roleItems = () => data.roles.filter((role) => !role.managed).map((role) => roleItem(role, { dot: true }));
  const roleList = (name, label, help, checked) => [
    h("span", { class: "field-label" }, t(label)),
    h("p", { class: "help" }, t(help)),
    checkList({ name, items: roleItems(), checked: checked ?? [], filterKey: "filterRoles" }),
  ];
  const toggle = (id, label, help, checked) =>
    h(
      "label",
      { class: "switch-card" },
      h("span", { class: "switch-text" }, h("strong", {}, t(label)), h("span", { class: "help" }, t(help))),
      h("span", { class: "switch" }, h("input", { id, type: "checkbox", role: "switch", checked, "aria-label": t(label) })),
    );
  const select = (id, names, value, prefix) =>
    h("select", { id }, names.map((name) => h("option", { value: name, selected: name === value }, t(`${prefix}${name}`))));

  // Pro themes are locked without Pro, except one the server already saved.
  const themeSelect = () => {
    const pro = guildPlan() === Plan.PRO;
    return h(
      "select",
      { id: "quoteTheme" },
      QUOTE_THEMES.map((name) => {
        const locked = PRO_QUOTE_THEMES.has(name) && !pro && name !== style.theme;
        const label = PRO_QUOTE_THEMES.has(name) ? `${t(`quoteTheme_${name}`)} (${t("planBadgePro")})` : t(`quoteTheme_${name}`);
        return h("option", { value: name, selected: name === style.theme, disabled: locked }, label);
      }),
    );
  };

  // The look's preview: redrawn by the server a moment after a change.
  const preview = h("img", { class: "quote-card-image", alt: t("quotePreviewAlt"), loading: "lazy" });
  let previewTimer;
  const redraw = () => {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      const form = preview.closest("form");
      const look = form ? readQuoteStyle(form) : style;
      const query = new URLSearchParams({ theme: look.theme, font: look.font, light: look.light ? "1" : "0", color: look.color ? "1" : "0", bold: look.bold ? "1" : "0" });
      preview.src = `/api/guilds/${guildId}/quotes/preview.png?${query}`;
    }, 250);
  };
  const lookCard = card(
    t("sectionQuoteLook"),
    "image",
    "pink",
    h("p", { class: "help" }, t("quoteLookHelp")),
    h("div", { class: "rule-body" }, field("quoteTheme", "quoteThemeHelp", themeSelect()), field("quoteFont", "quoteFontHelp", select("quoteFont", QUOTE_FONTS, style.font, "quoteFont_"))),
    toggle("quoteLight", "quoteLight", "quoteLightHelp", style.light),
    toggle("quoteColor", "quoteColor", "quoteColorHelp", style.color),
    toggle("quoteBold", "quoteBold", "quoteBoldHelp", style.bold),
    h("div", { class: "quote-preview" }, preview),
  );
  lookCard.addEventListener("input", redraw);
  lookCard.addEventListener("change", redraw);

  const views = pageViews("quotes");
  settingsPage({
    data,
    pageId: "quotes",
    views,
    intro: t("quotesHelp"),
    cards: [
      card(
        t("sectionQuotes"),
        "message",
        "blue",
        toggle("quotesEnabled", "quotesEnabled", "quotesEnabledHelp", options.enabled !== false),
        field("quoteChannel", "quoteChannelHelp", picker({ id: "quoteChannel", options: postableChannels(data), value: options.channelId, emptyLabel: t("quoteChannelWhereMade") })),
        toggle("quoteRemoveOwn", "quoteRemoveOwn", "quoteRemoveOwnHelp", options.removeOwn !== false),
        toggle("quoteSelf", "quoteSelf", "quoteSelfHelp", options.selfQuotes !== false),
        toggle("quoteBots", "quoteBots", "quoteBotsHelp", options.botQuotes !== false),
      ),
      onlyIn("advanced", card(
        t("sectionQuoteAccess"),
        "key",
        "purple",
        h("p", { class: "help" }, t("quoteAccessHelp")),
        roleList("quoteMake", "quoteMake", "quoteMakeHelp", options.makeRoleIds),
        roleList("quoteView", "quoteView", "quoteViewHelp", options.viewRoleIds),
        roleList("quoteManagers", "quoteManagers", "quoteManagersHelp", options.managerRoleIds),
        roleList("quoteDeny", "quoteDeny", "quoteDenyHelp", options.denyRoleIds),
      )),
      onlyIn("advanced", card(
        t("sectionQuoteReaction"),
        "smile",
        "amber",
        h("p", { class: "help" }, t("quoteReactionHelp")),
        h(
          "div",
          { class: "rule-body" },
          field("quoteReactionEmoji", "quoteReactionEmojiHelp", emojiInput(data, { id: "quoteReactionEmoji", value: options.reactionEmoji ?? "", placeholder: "💬" })),
          field("quoteReactionCount", "quoteReactionCountHelp", h("input", { id: "quoteReactionCount", type: "number", min: 1, max: MAX_QUOTE_REACTIONS, step: 1, value: options.reactionCount ?? 3, required: true })),
        ),
      )),
      lookCard,
    ],
    fields: { quotes: readQuotes },
    after: quoteBook(guildId),
  });
  redraw();
}

// The quote book: search by words or member, page through, fix a quote's
// text, delete one, and open its card.
function quoteBook(guildId) {
  const list = h("div", { class: "quote-list" });
  const countPill = h("span", { class: "count-pill" });
  const search = h("input", { type: "search", class: "grow", placeholder: t("quoteSearchPlaceholder"), "aria-label": t("quoteSearchPlaceholder"), maxLength: 100 });
  const author = h("select", { "aria-label": t("quoteAuthorFilter") }, h("option", { value: "" }, t("quoteAuthorAll")));
  const pager = h("div", { class: "toolbar pager" });
  let page = 1;
  let searchTimer;

  function row(quote) {
    const text = h("textarea", { rows: Math.min(6, Math.max(2, Math.ceil(quote.content.length / 70))), maxLength: 4000, "aria-label": t("quoteText", { number: quote.number }) });
    text.value = quote.content;
    const save = h("button", { class: "ghost small", type: "button" }, t("save"));
    save.addEventListener("click", async () => {
      setBusy(save, true);
      try {
        await api(`/api/guilds/${guildId}/quotes/${quote.number}`, { method: "PUT", body: { content: text.value } });
        toast(t("quoteSaved", { number: quote.number }));
      } catch (error) {
        failed(error);
      } finally {
        setBusy(save, false);
      }
    });
    const remove = h("button", { class: "ghost small danger", type: "button" }, t("delete"));
    remove.addEventListener("click", async () => {
      if (!confirm(t("quoteDeleteConfirm", { number: quote.number }))) {
        return;
      }
      setBusy(remove, true);
      try {
        await api(`/api/guilds/${guildId}/quotes/${quote.number}`, { method: "DELETE" });
        toast(t("quoteDeleted", { number: quote.number }));
        load();
      } catch (error) {
        failed(error);
        setBusy(remove, false);
      }
    });
    const image = h("img", { class: "quote-card-image", alt: t("quoteCardAlt", { number: quote.number }), hidden: true });
    const showCard = h("button", { class: "ghost small", type: "button" }, icon("image", "icon small"), t("quoteShowCard"));
    showCard.addEventListener("click", () => {
      image.hidden = !image.hidden;
      if (!image.hidden && !image.src) {
        image.src = `/api/guilds/${guildId}/quotes/${quote.number}/card.png`;
      }
    });
    const badges = [
      quote.private ? h("span", { class: "badge", title: t("quotePrivateHelp") }, t("quotePrivate")) : null,
      quote.nsfw ? h("span", { class: "badge danger" }, t("quoteNsfw")) : null,
      quote.editedAt ? h("span", { class: "badge" }, t("quoteEdited")) : null,
    ];
    return h(
      "li",
      { class: "quote-row" },
      h(
        "div",
        { class: "quote-head" },
        h("strong", {}, `#${quote.number}`),
        h("span", { class: "grow" }, `${quote.authorName} (@${quote.authorUsername})`),
        h("span", { class: "muted" }, formatDate(quote.saidAt)),
        ...badges,
      ),
      text,
      h(
        "div",
        { class: "toolbar" },
        h("span", { class: "help grow" }, t(`quoteVia_${quote.via}`)),
        quote.link ? h("a", { class: "button ghost small", href: quote.link, target: "_blank", rel: "noopener" }, icon("external", "icon small"), t("quoteJump")) : null,
        showCard,
        save,
        remove,
      ),
      image,
    );
  }

  async function load() {
    const query = new URLSearchParams({ page: String(page) });
    if (search.value.trim()) {
      query.set("q", search.value.trim());
    }
    if (author.value) {
      query.set("user", author.value);
    }
    try {
      const result = await api(`/api/guilds/${guildId}/quotes?${query}`);
      page = result.page;
      showLimitCount(countPill, "quotes", result.count, result.max);
      const chosen = author.value;
      author.replaceChildren(
        h("option", { value: "" }, t("quoteAuthorAll")),
        result.authors.map((entry) => h("option", { value: entry.authorId, selected: entry.authorId === chosen }, `${entry.name} (${formatNumber(entry.total)})`)),
      );
      list.replaceChildren(
        result.quotes.length === 0
          ? h("p", { class: "muted empty" }, t(result.count === 0 ? "quotesNone" : "quotesNoMatch"))
          : h("ol", { class: "quote-rows" }, result.quotes.map(row)),
      );
      const previous = h("button", { class: "ghost small", type: "button", disabled: result.page <= 1 }, icon("chevronLeft", "icon small"), t("levelsPrev"));
      const next = h("button", { class: "ghost small", type: "button", disabled: result.page >= result.pages }, t("levelsNext"), icon("chevronRight", "icon small"));
      previous.addEventListener("click", () => {
        page -= 1;
        load();
      });
      next.addEventListener("click", () => {
        page += 1;
        load();
      });
      pager.replaceChildren(previous, h("span", { class: "muted" }, t("quotePage", { page: result.page, pages: result.pages })), next);
    } catch (error) {
      failed(error);
    }
  }

  search.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      page = 1;
      load();
    }, 300);
  });
  author.addEventListener("change", () => {
    page = 1;
    load();
  });
  load();
  return card(
    t("sectionQuoteBook"),
    "book",
    "green",
    h("div", { class: "toolbar" }, h("p", { class: "help grow" }, t("quoteBookHelp")), countPill),
    h("div", { class: "toolbar quote-filters" }, search, author),
    list,
    pager,
  );
}

// --- AI assistant ---------------------------------------------------------------------
//
// The AI ticket assistant (ai/options.js): on or off, which helpers, the
// monthly limit and which ticket panels, saved with the page's Save bar.
// Above them, whether this bot has an AI key and this month's use; under
// them, the knowledge base the assistant answers from, and a search to see
// which articles a ticket would bring up.

// The settings below mirror ai/options.js: the page sends the whole object,
// and the server answers with it normalized, so text is cleaned the same way
// here (oneLine, multiLine, wordList) or the save bar would never settle.
const AI_TONES = ["friendly", "professional", "casual", "formal", "playful", "empathetic"];
const AI_EMOJI = ["none", "few", "often"];
const AI_LENGTHS = ["short", "medium", "long"];
const AI_FORMATS = ["markdown", "plain"];
const AI_KNOWLEDGE = ["strict", "general"];
const AI_DISCLOSURES = ["checked", "assisted"];
const AI_SUMMARY_STYLES = ["bullets", "paragraph"];
const AI_CLOSE_DETAILS = ["brief", "detailed"];
const AI_LOG_LANGUAGES = ["en", "server"];
const AI_PRIORITIES = ["urgent", "high", "normal", "low"];
const AI_PANEL_SWITCHES = ["enabled", "triage", "helpers", "closeSummary", "memberReplies"];
const AI_LIMITS = {
  monthly: 5000,
  name: 32,
  toneNotes: 300,
  greeting: 150,
  instructions: 2000,
  panelInstructions: 1000,
  priorityNote: 200,
  words: 20,
  word: 40,
  topics: 20,
  topic: 100,
  roles: 10,
  articles: 5,
  cooldown: [3, 300],
  messages: [20, 300],
  points: [3, 8],
  memberReplies: [1, 10],
};
const TICKET_AI_DEFAULTS = {
  enabled: false,
  triage: true,
  helpers: true,
  closeSummary: true,
  useTags: true,
  monthlyLimit: 200,
  panelIds: [],
  persona: { name: "", tone: "friendly", toneNotes: "", emoji: "none" },
  replies: { length: "medium", language: "member", greeting: "", signOff: "", format: "markdown", knowledge: "strict", placeholders: true, disclosure: "checked" },
  triageRules: { priorities: { low: "", normal: "", high: "", urgent: "" }, urgentWords: [], highWords: [], suggestCategory: true, maxArticles: 3, summaryLanguage: "en" },
  summaries: { style: "bullets", maxPoints: 5, closeDetail: "brief", closeLanguage: "en" },
  instructions: "",
  avoidTopics: [],
  privacy: { redactEmails: true, redactPhones: true, redactIps: true, fileNames: true },
  access: { roleIds: [], cooldownSeconds: 8, messageLimit: 300 },
  memberReplies: { enabled: false, onOpen: true, followUps: true, maxReplies: 3, onlyWhenKnown: true },
  panels: {},
};

// The saved settings with every default filled in (the server always sends them whole, but be safe).
function ticketAiOptions(saved) {
  const value = saved ?? {};
  const merge = (key) => ({ ...TICKET_AI_DEFAULTS[key], ...(value[key] ?? {}) });
  const triageRules = merge("triageRules");
  triageRules.priorities = { ...TICKET_AI_DEFAULTS.triageRules.priorities, ...(value.triageRules?.priorities ?? {}) };
  return {
    ...TICKET_AI_DEFAULTS,
    ...value,
    persona: merge("persona"),
    replies: merge("replies"),
    triageRules,
    summaries: merge("summaries"),
    privacy: merge("privacy"),
    access: merge("access"),
    memberReplies: merge("memberReplies"),
    panels: value.panels ?? {},
  };
}

const aiOneLine = (text, max) =>
  String(text ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
const aiMultiLine = (text, max) =>
  String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
// One entry per line (or comma), lower case, no repeats.
const aiWordList = (text, maxItems, maxLength) =>
  [...new Set(String(text ?? "").split(/[\n,]/).map((entry) => aiOneLine(entry, maxLength).toLowerCase()).filter(Boolean))].slice(0, maxItems);
const aiTopicList = (text, maxItems, maxLength) =>
  [...new Set(String(text ?? "").split("\n").map((entry) => aiOneLine(entry, maxLength).toLowerCase()).filter(Boolean))].slice(0, maxItems);

function readTicketAi(form) {
  const value = (id) => form.querySelector(`#${id}`)?.value ?? "";
  const checked = (id) => form.querySelector(`#${id}`)?.checked === true;
  const integer = (id, fallback) => {
    const number = Number(value(id));
    return Number.isInteger(number) ? number : fallback;
  };
  const defaults = TICKET_AI_DEFAULTS;
  const panels = {};
  for (const box of form.querySelectorAll("[data-ai-panel]")) {
    const id = box.dataset.aiPanel;
    const panel = {};
    for (const key of AI_PANEL_SWITCHES) {
      const choice = box.querySelector(`[data-key="${key}"]`).value;
      if (choice) {
        panel[key] = choice === "on";
      }
    }
    for (const key of ["tone", "length", "language"]) {
      const choice = box.querySelector(`[data-key="${key}"]`).value;
      if (choice) {
        panel[key] = choice;
      }
    }
    const instructions = aiMultiLine(box.querySelector('[data-key="instructions"]').value, AI_LIMITS.panelInstructions);
    if (instructions) {
      panel.instructions = instructions;
    }
    if (Object.keys(panel).length > 0) {
      panels[id] = panel;
    }
  }
  return {
    enabled: checked("aiEnabled"),
    triage: checked("aiTriage"),
    helpers: checked("aiHelpers"),
    closeSummary: checked("aiCloseSummary"),
    useTags: checked("aiUseTags"),
    monthlyLimit: integer("aiMonthlyLimit", defaults.monthlyLimit),
    panelIds: checkedList("aiPanels")(form) ?? [],
    persona: {
      name: aiOneLine(value("aiName"), AI_LIMITS.name),
      tone: value("aiTone") || defaults.persona.tone,
      toneNotes: aiOneLine(value("aiToneNotes"), AI_LIMITS.toneNotes),
      emoji: value("aiEmoji") || defaults.persona.emoji,
    },
    replies: {
      length: value("aiLength") || defaults.replies.length,
      language: value("aiLanguage") || defaults.replies.language,
      greeting: aiOneLine(value("aiGreeting"), AI_LIMITS.greeting),
      signOff: aiOneLine(value("aiSignOff"), AI_LIMITS.greeting),
      format: value("aiFormat") || defaults.replies.format,
      knowledge: value("aiKnowledge") || defaults.replies.knowledge,
      placeholders: checked("aiPlaceholders"),
      disclosure: value("aiDisclosure") || defaults.replies.disclosure,
    },
    triageRules: {
      priorities: Object.fromEntries(AI_PRIORITIES.map((level) => [level, aiOneLine(value(`aiPriority-${level}`), AI_LIMITS.priorityNote)])),
      urgentWords: aiWordList(value("aiUrgentWords"), AI_LIMITS.words, AI_LIMITS.word),
      highWords: aiWordList(value("aiHighWords"), AI_LIMITS.words, AI_LIMITS.word),
      suggestCategory: checked("aiSuggestCategory"),
      maxArticles: integer("aiMaxArticles", defaults.triageRules.maxArticles),
      summaryLanguage: value("aiTriageLanguage") || defaults.triageRules.summaryLanguage,
    },
    summaries: {
      style: value("aiSummaryStyle") || defaults.summaries.style,
      maxPoints: integer("aiSummaryPoints", defaults.summaries.maxPoints),
      closeDetail: value("aiCloseDetail") || defaults.summaries.closeDetail,
      closeLanguage: value("aiCloseLanguage") || defaults.summaries.closeLanguage,
    },
    instructions: aiMultiLine(value("aiInstructions"), AI_LIMITS.instructions),
    avoidTopics: aiTopicList(value("aiAvoidTopics"), AI_LIMITS.topics, AI_LIMITS.topic),
    privacy: {
      redactEmails: checked("aiRedactEmails"),
      redactPhones: checked("aiRedactPhones"),
      redactIps: checked("aiRedactIps"),
      fileNames: checked("aiFileNames"),
    },
    access: {
      roleIds: checkedList("aiAssistRoles")(form) ?? [],
      cooldownSeconds: integer("aiCooldown", defaults.access.cooldownSeconds),
      messageLimit: integer("aiMessageLimit", defaults.access.messageLimit),
    },
    memberReplies: {
      enabled: checked("aiMemberReplies"),
      onOpen: checked("aiMemberOnOpen"),
      followUps: checked("aiMemberFollowUps"),
      maxReplies: integer("aiMemberMax", defaults.memberReplies.maxReplies),
      onlyWhenKnown: checked("aiMemberOnlyKnown"),
    },
    panels,
  };
}

// The languages a reply can be written in, for the select menus.
const aiLanguageChoices = () => [
  ["member", t("aiLanguage_member")],
  ["server", t("aiLanguage_server")],
  ...Object.entries(LANGUAGES),
];

async function showAi(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  if (!aiReady()) {
    show(guildLayout(data, "ai", pageHero("ai", t("aiComingSoonIntro"), data), aiComingSoonCard()));
    return;
  }
  let info;
  try {
    info = await api(`/api/guilds/${guildId}/ai`);
  } catch (error) {
    failed(error);
    return;
  }
  const options = ticketAiOptions(data.settings.ticketAi);
  const toggle = (id, label, help, checked) =>
    h(
      "label",
      { class: "switch-card" },
      h("span", { class: "switch-text" }, h("strong", {}, t(label)), h("span", { class: "help" }, t(help))),
      h("span", { class: "switch" }, h("input", { id, type: "checkbox", role: "switch", checked, "aria-label": t(label) })),
    );
  // A select of `names`, each labelled t(`${prefix}${name}`).
  const select = (id, names, value, prefix) => h("select", { id }, names.map((name) => h("option", { value: name, selected: name === value }, t(`${prefix}${name}`))));
  const pairs = (id, choices, value, attributes = {}) => h("select", { id, ...attributes }, choices.map(([key, label]) => h("option", { value: key, selected: key === value }, label)));
  const text = (id, value, max, placeholder = "") => h("input", { id, type: "text", maxLength: max, value, placeholder });
  const area = (id, value, max, rows, placeholder = "") => {
    const box = h("textarea", { id, rows, maxLength: max, placeholder });
    box.value = value;
    return box;
  };
  const number = (id, value, min, max) => h("input", { id, type: "number", min, max, step: 1, value, required: true });
  const counter = (box, max) => {
    const count = h("span", { class: "help ai-count" });
    const update = () => (count.textContent = t("aiCharacters", { count: formatNumber(box.value.length), max: formatNumber(max) }));
    box.addEventListener("input", update);
    update();
    return count;
  };
  const locked = (key) => h("p", { class: "tip" }, icon("lock"), h("span", {}, t(key)));
  const defaults = data.ticketDefaults ?? { title: t("page_tickets") };
  const panelItems = ticketPanelsOf(data).map((panel) => ({ id: panel.id, label: ticketPanelLabel(panel, defaults) }));
  const panels = panelItems;
  const roleItems = data.roles.filter((role) => !role.managed && role.id !== data.guild.id).map((role) => roleItem(role, { dot: true }));
  const used = info.usage.requests;

  const status = card(
    t("sectionAiStatus"),
    "sparkles",
    "purple",
    info.available ? null : locked("aiNoKey"),
    h(
      "div",
      { class: "meters" },
      h(
        "div",
        { class: "meter-row" },
        h("span", { class: "meter-label" }, t("aiUsedThisMonth")),
        h("span", { class: "meter" }, fillBar("meter-fill", info.limit > 0 ? Math.min(1, used / info.limit) : 0)),
        h("span", { class: "meter-value" }, t("aiUsedOf", { used: formatNumber(used), limit: formatNumber(info.limit) })),
      ),
    ),
    h("p", { class: "help" }, t("aiUsageHelp", { model: info.model, tokens: formatNumber(info.usage.inputTokens + info.usage.outputTokens) })),
  );

  const features = card(
    t("sectionAi"),
    "bot",
    "purple",
    toggle("aiEnabled", "aiEnabled", "aiEnabledHelp", options.enabled === true),
    h("p", { class: "tip" }, icon("shieldCheck"), h("span", {}, t("aiPrivacyTip"))),
    toggle("aiTriage", "aiTriage", "aiTriageHelp", options.triage !== false),
    toggle("aiHelpers", "aiHelpers", "aiHelpersHelp", options.helpers !== false),
    toggle("aiCloseSummary", "aiCloseSummary", "aiCloseSummaryHelp", options.closeSummary !== false),
    toggle("aiUseTags", "aiUseTags", "aiUseTagsHelp", options.useTags !== false),
    field("aiMonthlyLimit", "aiMonthlyLimitHelp", number("aiMonthlyLimit", options.monthlyLimit, 1, AI_LIMITS.monthly)),
    h("p", { class: "help" }, t("aiBotLimit", { limit: formatNumber(info.botLimit) })),
    h("span", { class: "field-label" }, t("aiPanels")),
    h("p", { class: "help" }, t("aiPanelsHelp")),
    checkList({ name: "aiPanels", items: panelItems, checked: options.panelIds ?? [], filterKey: "aiPanelsFilter" }),
  );

  const toneNotes = text("aiToneNotes", options.persona.toneNotes, AI_LIMITS.toneNotes, t("aiToneNotesPlaceholder"));
  const personality = card(
    t("sectionAiPersona"),
    "smile",
    "pink",
    h("p", { class: "help" }, t("aiPersonaHelp")),
    h(
      "div",
      { class: "rule-body" },
      field("aiName", "aiNameHelp", text("aiName", options.persona.name, AI_LIMITS.name, "Rabble AI")),
      field("aiTone", "aiToneHelp", select("aiTone", AI_TONES, options.persona.tone, "aiTone_")),
      field("aiEmoji", "aiEmojiHelp", select("aiEmoji", AI_EMOJI, options.persona.emoji, "aiEmoji_")),
    ),
    field("aiToneNotes", "aiToneNotesHelp", toneNotes),
    locked("aiNameLocked"),
  );

  const replies = card(
    t("sectionAiReplies"),
    "message",
    "blue",
    h("p", { class: "help" }, t("aiRepliesHelp")),
    h(
      "div",
      { class: "rule-body" },
      field("aiLength", "aiLengthHelp", select("aiLength", AI_LENGTHS, options.replies.length, "aiLength_")),
      field("aiLanguage", "aiLanguageHelp", pairs("aiLanguage", aiLanguageChoices(), options.replies.language)),
      field("aiFormat", "aiFormatHelp", select("aiFormat", AI_FORMATS, options.replies.format, "aiFormat_")),
      field("aiKnowledge", "aiKnowledgeModeHelp", select("aiKnowledge", AI_KNOWLEDGE, options.replies.knowledge, "aiKnowledge_")),
    ),
    h(
      "div",
      { class: "rule-body" },
      field("aiGreeting", "aiTemplateHelp", text("aiGreeting", options.replies.greeting, AI_LIMITS.greeting, t("aiGreetingPlaceholder"))),
      field("aiSignOff", "aiTemplateHelp", text("aiSignOff", options.replies.signOff, AI_LIMITS.greeting, t("aiSignOffPlaceholder"))),
    ),
    toggle("aiPlaceholders", "aiPlaceholders", "aiPlaceholdersHelp", options.replies.placeholders !== false),
    field("aiDisclosure", "aiDisclosureHelp", select("aiDisclosure", AI_DISCLOSURES, options.replies.disclosure, "aiDisclosure_")),
    locked("aiDisclosureLocked"),
  );

  const memberAnswers = card(
    t("sectionAiMembers"),
    "users",
    "pink",
    h("p", { class: "help" }, t("aiMembersHelp")),
    toggle("aiMemberReplies", "aiMemberReplies", "aiMemberRepliesHelp", options.memberReplies.enabled === true),
    toggle("aiMemberOnOpen", "aiMemberOnOpen", "aiMemberOnOpenHelp", options.memberReplies.onOpen !== false),
    toggle("aiMemberFollowUps", "aiMemberFollowUps", "aiMemberFollowUpsHelp", options.memberReplies.followUps !== false),
    toggle("aiMemberOnlyKnown", "aiMemberOnlyKnown", "aiMemberOnlyKnownHelp", options.memberReplies.onlyWhenKnown !== false),
    field("aiMemberMax", "aiMemberMaxHelp", number("aiMemberMax", options.memberReplies.maxReplies, ...AI_LIMITS.memberReplies)),
    locked("aiMemberLocked"),
  );

  const instructionsBox = area("aiInstructions", options.instructions, AI_LIMITS.instructions, 8, t("aiInstructionsPlaceholder"));
  const instructions = card(
    t("sectionAiInstructions"),
    "edit",
    "amber",
    h("p", { class: "help" }, t("aiInstructionsHelp")),
    instructionsBox,
    counter(instructionsBox, AI_LIMITS.instructions),
    field("aiAvoidTopics", "aiAvoidTopicsHelp", area("aiAvoidTopics", options.avoidTopics.join("\n"), AI_LIMITS.topics * (AI_LIMITS.topic + 1), 4, t("aiAvoidTopicsPlaceholder"))),
    locked("aiInstructionsLocked"),
  );

  const triage = card(
    t("sectionAiTriage"),
    "zap",
    "red",
    h("p", { class: "help" }, t("aiTriageRulesHelp")),
    h(
      "div",
      { class: "ai-priorities" },
      AI_PRIORITIES.map((level) =>
        field(`aiPriority_${level}`, null, text(`aiPriority-${level}`, options.triageRules.priorities[level], AI_LIMITS.priorityNote, t(`aiPriorityDefault_${level}`))),
      ),
    ),
    h(
      "div",
      { class: "rule-body" },
      field("aiUrgentWords", "aiUrgentWordsHelp", area("aiUrgentWords", options.triageRules.urgentWords.join("\n"), AI_LIMITS.words * (AI_LIMITS.word + 1), 3, t("aiUrgentWordsPlaceholder"))),
      field("aiHighWords", "aiHighWordsHelp", area("aiHighWords", options.triageRules.highWords.join("\n"), AI_LIMITS.words * (AI_LIMITS.word + 1), 3, t("aiHighWordsPlaceholder"))),
    ),
    h(
      "div",
      { class: "rule-body" },
      field("aiMaxArticles", "aiMaxArticlesHelp", number("aiMaxArticles", options.triageRules.maxArticles, 0, AI_LIMITS.articles)),
      field("aiTriageLanguage", "aiTriageLanguageHelp", select("aiTriageLanguage", AI_LOG_LANGUAGES, options.triageRules.summaryLanguage, "aiLogLanguage_")),
    ),
    toggle("aiSuggestCategory", "aiSuggestCategory", "aiSuggestCategoryHelp", options.triageRules.suggestCategory !== false),
  );

  const summaries = card(
    t("sectionAiSummaries"),
    "list",
    "green",
    h(
      "div",
      { class: "rule-body" },
      field("aiSummaryStyle", "aiSummaryStyleHelp", select("aiSummaryStyle", AI_SUMMARY_STYLES, options.summaries.style, "aiSummaryStyle_")),
      field("aiSummaryPoints", "aiSummaryPointsHelp", number("aiSummaryPoints", options.summaries.maxPoints, ...AI_LIMITS.points)),
      field("aiCloseDetail", "aiCloseDetailHelp", select("aiCloseDetail", AI_CLOSE_DETAILS, options.summaries.closeDetail, "aiCloseDetail_")),
      field("aiCloseLanguage", "aiCloseLanguageHelp", select("aiCloseLanguage", AI_LOG_LANGUAGES, options.summaries.closeLanguage, "aiLogLanguage_")),
    ),
  );

  const privacy = card(
    t("sectionAiPrivacy"),
    "eyeOff",
    "blue",
    h("p", { class: "help" }, t("aiRedactHelp")),
    toggle("aiRedactEmails", "aiRedactEmails", "aiRedactEmailsHelp", options.privacy.redactEmails !== false),
    toggle("aiRedactPhones", "aiRedactPhones", "aiRedactPhonesHelp", options.privacy.redactPhones !== false),
    toggle("aiRedactIps", "aiRedactIps", "aiRedactIpsHelp", options.privacy.redactIps !== false),
    toggle("aiFileNames", "aiFileNames", "aiFileNamesHelp", options.privacy.fileNames !== false),
    locked("aiRedactLocked"),
  );

  const access = card(
    t("sectionAiAccess"),
    "key",
    "purple",
    h("span", { class: "field-label" }, t("aiAssistRoles")),
    h("p", { class: "help" }, t("aiAssistRolesHelp", { max: planLimit("aiAccessRoles") })),
    checkList({ name: "aiAssistRoles", items: roleItems, checked: options.access.roleIds, filterKey: "filterRoles" }),
    h(
      "div",
      { class: "rule-body" },
      field("aiCooldown", "aiCooldownHelp", number("aiCooldown", options.access.cooldownSeconds, ...AI_LIMITS.cooldown)),
      field("aiMessageLimit", "aiMessageLimitHelp", number("aiMessageLimit", options.access.messageLimit, ...AI_LIMITS.messages)),
    ),
  );

  // One box per panel: anything left on "Same as the server" follows the server's setting.
  const same = t("aiSameAsServer");
  const panelBox = (panel) => {
    const saved = options.panels[panel.id] ?? {};
    const tri = (key) =>
      h(
        "select",
        { "data-key": key, "aria-label": t(`aiPanel_${key}`) },
        [
          ["", same],
          ["on", t("aiOn")],
          ["off", t("aiOff")],
        ].map(([value, label]) => h("option", { value, selected: value === (saved[key] === undefined ? "" : saved[key] ? "on" : "off") }, label)),
      );
    const choice = (key, choices) =>
      h(
        "select",
        { "data-key": key, "aria-label": t(`aiPanel_${key}`) },
        [["", same], ...choices].map(([value, label]) => h("option", { value, selected: value === (saved[key] ?? "") }, label)),
      );
    const box = area(`aiPanelInstructions-${panel.id}`, saved.instructions ?? "", AI_LIMITS.panelInstructions, 3, t("aiPanelInstructionsPlaceholder"));
    box.dataset.key = "instructions";
    const changed = Object.keys(saved).length;
    return h(
      "details",
      { class: "ai-panel", "data-ai-panel": panel.id, open: changed > 0 },
      h("summary", {}, h("strong", {}, panel.label), changed > 0 ? h("span", { class: "badge" }, t("aiPanelChanged", { count: changed })) : null),
      h(
        "div",
        { class: "ai-panel-grid" },
        AI_PANEL_SWITCHES.map((key) => h("label", { class: "field" }, h("span", { class: "field-label" }, t(`aiPanel_${key}`)), tri(key))),
        h("label", { class: "field" }, h("span", { class: "field-label" }, t("aiTone")), choice("tone", AI_TONES.map((name) => [name, t(`aiTone_${name}`)]))),
        h("label", { class: "field" }, h("span", { class: "field-label" }, t("aiLength")), choice("length", AI_LENGTHS.map((name) => [name, t(`aiLength_${name}`)]))),
        h("label", { class: "field" }, h("span", { class: "field-label" }, t("aiLanguage")), choice("language", aiLanguageChoices())),
      ),
      h("label", { class: "field" }, h("span", { class: "field-label" }, t("aiPanelInstructions")), box),
    );
  };
  const panelChanges = card(t("sectionAiPanels"), "layers", "amber", h("p", { class: "help" }, t("aiPanelChangesHelp")), panels.map(panelBox));

  const rules = card(
    t("sectionAiRules"),
    "shieldCheck",
    "green",
    h("p", { class: "help" }, t("aiRulesHelp")),
    h(
      "ul",
      { class: "ai-rules" },
      ["data", "ai", "actions", "facts", "secrets", "discord", "respect", "advice", "danger", "pings", "label", "person", "handoff"].map((key) => h("li", {}, icon("lock", "icon small"), t(`aiRule_${key}`))),
    ),
  );

  settingsPage({
    data,
    pageId: "ai",
    intro: t("aiHelp"),
    cards: [status, features, memberAnswers, personality, replies, instructions, triage, summaries, privacy, access, panelChanges, rules],
    fields: { ticketAi: readTicketAi },
    after: [aiTryIt(guildId, info, panels), aiPromptPreview(guildId, panels), knowledgeBase(guildId, info), knowledgeSearch(guildId)],
  });
}

// The AI assistant page until it's ready: what's coming, and nothing to change.
function aiComingSoonCard() {
  return card(
    t("aiComingSoonTitle"),
    "sparkles",
    "purple",
    h("p", {}, t("aiComingSoonBody")),
    h("ul", { class: "ai-rules" }, ["triage", "assist", "members", "rules"].map((key) => h("li", {}, icon("sparkles", "icon small"), t(`aiComingSoon_${key}`)))),
    h("p", { class: "help" }, t("aiComingSoonOff")),
  );
}

// The page's settings as they stand, saved or not, for Try it and the preview.
const aiPageSettings = () => {
  const form = document.querySelector("form.settings");
  return form ? readTicketAi(form) : undefined;
};
const aiPanelPicker = (panels) => h("select", { "aria-label": t("aiTryPanel") }, panels.map((panel) => h("option", { value: panel.id }, panel.label)));

// Try it: a sample ticket through the real assistant with the page's settings.
function aiTryIt(guildId, info, panels) {
  const sample = h("textarea", { class: "ai-sample", rows: 4, maxLength: 2000, placeholder: t("aiTryPlaceholder"), "aria-label": t("aiTryPlaceholder") });
  const kind = h("select", { "aria-label": t("aiTryKind") }, ["reply", "member", "triage", "summary", "close"].map((name) => h("option", { value: name }, t(`aiTry_${name}`))));
  const panel = aiPanelPicker(panels);
  const output = h("div", { class: "ai-try-output", "aria-live": "polite" });
  const go = h("button", { class: "primary small", type: "button", disabled: !info.available }, icon("sparkles", "icon small"), t("aiTryButton"));
  go.addEventListener("click", async () => {
    if (!sample.value.trim()) {
      toast(t("aiTryEmpty"), "error");
      return;
    }
    setBusy(go, true);
    try {
      const result = await api(`/api/guilds/${guildId}/ai/try`, { method: "POST", body: { kind: kind.value, text: sample.value, panelId: panel.value, settings: aiPageSettings() } });
      if (result.triage) {
        const triage = result.triage;
        output.replaceChildren(
          h(
            "dl",
            { class: "facts" },
            h("dt", {}, t("aiPriority")),
            h("dd", {}, t(`aiPriority_${triage.priority}`), triage.raisedBy ? h("span", { class: "help" }, ` ${t("aiRaisedBy", { word: triage.raisedBy })}`) : null),
            h("dt", {}, t("aiTriageSummary")),
            h("dd", {}, triage.summary),
            h("dt", {}, t("aiNeedsStaff")),
            h("dd", {}, t(triage.needsStaff ? "aiOn" : "aiOff")),
            triage.articles.length ? [h("dt", {}, t("aiTriageArticles")), h("dd", {}, triage.articles.map((article) => article.title).join(", "))] : null,
          ),
        );
      } else if (result.kind === "member") {
        const answer = result.member;
        output.replaceChildren(
          answer
            ? h(
                "div",
                {},
                h("div", { class: "ai-try-text" }, answer.text),
                h("p", { class: "help" }, t(answer.urgent ? "aiTryMemberUrgent" : answer.handoff ? "aiTryMemberHandoff" : "aiTryMemberButtons")),
              )
            : h("p", { class: "help" }, t("aiTryMemberQuiet")),
        );
      } else {
        output.replaceChildren(h("div", { class: "ai-try-text" }, result.text));
      }
      output.append(h("p", { class: "help" }, t("aiTryUsed", { used: formatNumber(result.status.requests), limit: formatNumber(result.status.limit) })));
    } catch (error) {
      if (error instanceof ApiError && error.body?.error === "ai-failed") {
        toast(t(`aiTryError_${error.body.code}`), "error");
      } else {
        failed(error);
      }
    } finally {
      setBusy(go, false);
    }
  });
  return card(
    t("sectionAiTry"),
    "sparkles",
    "pink",
    h("p", { class: "help" }, t("aiTryHelp")),
    info.available ? null : h("p", { class: "tip" }, icon("lock"), h("span", {}, t("aiNoKey"))),
    sample,
    h("div", { class: "toolbar" }, kind, panel, go),
    output,
  );
}

// What the AI is told: the locked rules, the persona and guidance, and each task's words.
function aiPromptPreview(guildId, panels) {
  const output = h("div", { class: "ai-prompt" });
  const panel = aiPanelPicker(panels);
  const go = h("button", { class: "ghost small", type: "button" }, icon("eye", "icon small"), t("aiPromptButton"));
  go.addEventListener("click", async () => {
    setBusy(go, true);
    try {
      const result = await api(`/api/guilds/${guildId}/ai/preview`, { method: "POST", body: { panelId: panel.value, settings: aiPageSettings() } });
      output.replaceChildren(
        ...[
          ["system", result.system],
          ["suggestReply", result.suggestReply],
          ["memberSystem", result.memberSystem],
          ["memberReply", result.memberReply],
          ["triage", result.triage],
          ["summarize", result.summarize],
          ["closeSummary", result.closeSummary],
        ].map(([key, body], index) => h("details", { open: index === 0 }, h("summary", {}, t(`aiPrompt_${key}`)), h("pre", { class: "ai-prompt-text" }, body))),
      );
    } catch (error) {
      failed(error);
    } finally {
      setBusy(go, false);
    }
  });
  return card(t("sectionAiPrompt"), "eye", "blue", h("p", { class: "help" }, t("aiPromptHelp")), h("div", { class: "toolbar" }, panel, go), output);
}

// The knowledge base: every article, each one editable, and a form for a new one.
function knowledgeBase(guildId, info) {
  const list = h("div", { class: "kb-list" });
  const countPill = h("span", { class: "count-pill" });
  let articles = info.articles;

  function editor(article) {
    const title = h("input", { type: "text", maxLength: info.max.title, required: true, placeholder: t("aiArticleTitlePlaceholder"), "aria-label": t("aiArticleTitle") });
    title.value = article?.title ?? "";
    const body = h("textarea", { rows: article ? Math.min(12, Math.max(3, Math.ceil(article.body.length / 80))) : 5, maxLength: info.max.body, placeholder: t("aiArticleBodyPlaceholder"), "aria-label": t("aiArticleBody") });
    body.value = article?.body ?? "";
    const save = h("button", { class: article ? "ghost small" : "primary small", type: "button" }, t(article ? "save" : "aiArticleAdd"));
    save.addEventListener("click", async () => {
      setBusy(save, true);
      try {
        const result = await api(article ? `/api/guilds/${guildId}/ai/articles/${article.id}` : `/api/guilds/${guildId}/ai/articles`, {
          method: article ? "PUT" : "POST",
          body: { title: title.value, body: body.value },
        });
        articles = article ? articles.map((entry) => (entry.id === article.id ? result.article : entry)) : [...articles, result.article];
        toast(t(article ? "aiArticleSaved" : "aiArticleAdded", { title: result.article.title }));
        draw();
      } catch (error) {
        failed(error);
        setBusy(save, false);
      }
    });
    const remove = article ? h("button", { class: "ghost small danger", type: "button" }, t("delete")) : null;
    remove?.addEventListener("click", async () => {
      if (!confirm(t("aiArticleDeleteConfirm", { title: article.title }))) {
        return;
      }
      setBusy(remove, true);
      try {
        await api(`/api/guilds/${guildId}/ai/articles/${article.id}`, { method: "DELETE" });
        articles = articles.filter((entry) => entry.id !== article.id);
        toast(t("aiArticleDeleted", { title: article.title }));
        draw();
      } catch (error) {
        failed(error);
        setBusy(remove, false);
      }
    });
    return h(
      article ? "li" : "div",
      { class: article ? "kb-article" : "kb-article kb-new" },
      title,
      body,
      h("div", { class: "toolbar" }, h("span", { class: "help grow" }, article ? t("aiArticleUpdated", { date: formatDate(article.updatedAt) }) : t("aiArticleNewHelp")), save, remove),
    );
  }

  function draw() {
    showLimitCount(countPill, "aiArticles", articles.length, info.max.articles);
    list.replaceChildren(
      articles.length === 0 ? h("p", { class: "muted empty" }, t("aiArticlesNone")) : h("ul", { class: "kb-articles" }, articles.map(editor)),
      articles.length < info.max.articles ? editor(null) : h("p", { class: "muted" }, planNoteText("aiArticles", articles.length) || t("aiArticlesFull")),
    );
  }

  draw();
  return card(t("sectionAiKnowledge"), "book", "green", h("div", { class: "toolbar" }, h("p", { class: "help grow" }, t("aiKnowledgeHelp", { tags: info.tags })), countPill), list);
}

// Type what a member might write and see which articles the assistant would read.
function knowledgeSearch(guildId) {
  const text = h("textarea", { class: "ai-sample", rows: 3, maxLength: 2000, placeholder: t("aiSearchPlaceholder"), "aria-label": t("aiSearchPlaceholder") });
  const results = h("div", { class: "kb-results" });
  const go = h("button", { class: "ghost small", type: "button" }, icon("search", "icon small"), t("aiSearchButton"));
  go.addEventListener("click", async () => {
    setBusy(go, true);
    try {
      const { matches } = await api(`/api/guilds/${guildId}/ai/search`, { method: "POST", body: { text: text.value } });
      results.replaceChildren(
        matches.length === 0
          ? h("p", { class: "muted empty" }, t("aiSearchNone"))
          : h("ol", { class: "kb-matches" }, matches.map((match) => h("li", {}, match.title, match.kind === "tag" ? h("span", { class: "badge" }, t("aiSearchTag")) : null))),
      );
    } catch (error) {
      failed(error);
    } finally {
      setBusy(go, false);
    }
  });
  return card(t("sectionAiSearch"), "search", "blue", h("p", { class: "help" }, t("aiSearchHelp")), text, h("div", { class: "toolbar" }, go), results);
}

async function showStarboard(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const starboard = data.settings.starboard ?? {};
  settingsPage({
    data,
    pageId: "starboard",
    intro: t("starboardHelp"),
    cards: [
      card(
        t("sectionStarboard"),
        "star",
        "amber",
        field("starboardChannel", "starboardChannelHelp", offPicker(data, "starboardChannelId", starboard.channelId)),
        h(
          "div",
          { class: "rule-body" },
          field(
            "starboardThreshold",
            "starboardThresholdHelp",
            h("input", {
              id: "starboardThreshold",
              type: "number",
              min: 1,
              max: MAX_STARBOARD_THRESHOLD,
              step: 1,
              value: starboard.threshold ?? STARBOARD_DEFAULTS.threshold,
            }),
          ),
          field(
            "starboardEmoji",
            "starboardEmojiHelp",
            emojiInput(data, { id: "starboardEmoji", value: starboard.emoji ?? STARBOARD_DEFAULTS.emoji, placeholder: STARBOARD_DEFAULTS.emoji }),
          ),
        ),
        testRow(guildId, data, "starboard", "testStarboardHelp"),
      ),
    ],
    fields: { starboard: readStarboard },
  });
}

async function showBirthdays(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  settingsPage({
    data,
    pageId: "birthdays",
    intro: t("birthdaysHelp"),
    cards: [birthdayCard(data, postableChannels(data), data.communityDefaults ?? {}, testRow(guildId, data, "birthday", "testBirthdayHelp"))],
    fields: { birthdays: readBirthdays },
  });
}

// --- Music ---------------------------------------------------------------------

// As in music/config.js.
const MUSIC_DEFAULTS = { djRoleId: null, djOnly: false, voteSkipPercent: 50, maxSongMinutes: 0, stay247: false, defaultVolume: 80, maxQueue: 200, announce: true, leaveAfterMinutes: 3 };
const MUSIC_LIMITS = { volume: [1, 150], queue: [10, 500], leave: [0, 60], voteSkip: [0, 100], maxLength: [0, 720] };

function readMusic(form) {
  const whole = (id, fallback) => {
    const value = Number(form.querySelector(id).value);
    return Number.isFinite(value) && form.querySelector(id).value !== "" ? Math.round(value) : fallback;
  };
  const djRoleId = form.querySelector("#musicDjRole").value || null;
  return {
    djRoleId,
    // DJ-only mode needs a DJ role; without one the switch is ignored.
    djOnly: Boolean(djRoleId) && form.querySelector("#musicDjOnly").checked,
    voteSkipPercent: whole("#musicVoteSkip", MUSIC_DEFAULTS.voteSkipPercent),
    maxSongMinutes: whole("#musicMaxLength", MUSIC_DEFAULTS.maxSongMinutes),
    stay247: form.querySelector("#musicStay").checked,
    defaultVolume: whole("#musicVolume", MUSIC_DEFAULTS.defaultVolume),
    maxQueue: whole("#musicQueue", MUSIC_DEFAULTS.maxQueue),
    announce: form.querySelector("#musicAnnounce").checked,
    leaveAfterMinutes: whole("#musicLeave", MUSIC_DEFAULTS.leaveAfterMinutes),
  };
}

async function showMusic(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const music = { ...MUSIC_DEFAULTS, ...(data.settings.music ?? {}) };
  const roles = data.roles.filter((role) => role.id !== data.guild.id && !role.managed).map((role) => roleItem(role));
  const number = (id, value, [min, max]) => h("input", { id, type: "number", min, max, step: 1, value, required: true });
  const toggle = (id, label, help, checked) =>
    h(
      "label",
      { class: "switch-card" },
      h("span", { class: "switch-text" }, h("strong", {}, t(label)), h("span", { class: "help" }, t(help))),
      h("span", { class: "switch" }, h("input", { id, type: "checkbox", role: "switch", checked, "aria-label": t(label) })),
    );
  settingsPage({
    data,
    pageId: "music",
    intro: t("musicHelp"),
    cards: [
      card(
        t("musicSectionControl"),
        "music",
        "pink",
        field("musicDjRole", "musicDjRoleHelp", picker({ id: "musicDjRole", options: roles, value: music.djRoleId, emptyLabel: t("musicNoDj") })),
        toggle("musicDjOnly", "musicDjOnly", "musicDjOnlyHelp", music.djOnly),
        h("div", { class: "rule-body" }, field("musicVoteSkip", "musicVoteSkipHelp", number("musicVoteSkip", music.voteSkipPercent, MUSIC_LIMITS.voteSkip))),
        toggle("musicAnnounce", "musicAnnounce", "musicAnnounceHelp", music.announce),
      ),
      card(
        t("musicSectionPlayback"),
        "volume",
        "purple",
        h(
          "div",
          { class: "rule-body" },
          field("musicVolume", "musicVolumeHelp", number("musicVolume", music.defaultVolume, MUSIC_LIMITS.volume)),
          field("musicQueue", "musicQueueHelp", number("musicQueue", music.maxQueue, [MUSIC_LIMITS.queue[0], planLimit("musicQueue")])),
          field("musicMaxLength", "musicMaxLengthHelp", number("musicMaxLength", music.maxSongMinutes, MUSIC_LIMITS.maxLength)),
          field("musicLeave", "musicLeaveHelp", number("musicLeave", music.leaveAfterMinutes, MUSIC_LIMITS.leave)),
        ),
        toggle("musicStay", "musicStay", "musicStayHelp", music.stay247),
      ),
      card(
        t("musicSectionSources"),
        "globe",
        "blue",
        h("p", { class: "help" }, t("musicSourcesHelp")),
        h(
          "ul",
          { class: "help" },
          ["musicSourceSearch", "musicSourceSoundcloud", "musicSourceBandcamp", "musicSourceCatalogs", "musicSourceRadio", "musicSourceLinks", "musicSourceYoutube"].map((key) => h("li", {}, t(key))),
        ),
      ),
    ],
    fields: { music: readMusic },
  });
}

// --- Color roles -------------------------------------------------------------------
//
// The list /color keeps (each color a role members pick with /color set or a
// color panel) and how it works: the list picture, where members pick, who
// manages colors, who may pick, the join color. Colors are changed right away
// through their own requests; the options card saves with the page's Save bar.

const COLOR_PACKS = ["classic", "pastel", "neon", "earth", "jewel", "mono", "spring", "summer", "autumn", "winter"];
const COLOR_SORTS = ["hue", "shade", "luminance", "saturation", "name", "added"];
const COLOR_DEFAULTS = { image: true, channelId: null, managerRoleIds: [], allowRoleIds: [], denyRoleIds: [], joinColor: null, overlapWarning: true };

// The options as the server saves them, or null when they're all the defaults.
function readColorOptions(form) {
  const join = form.querySelector("#colorJoin").value;
  const options = {
    image: form.querySelector("#colorImage").checked,
    channelId: form.querySelector("#colorChannel").value || null,
    managerRoleIds: checkedList("colorManagers")(form) ?? [],
    allowRoleIds: checkedList("colorAllow")(form) ?? [],
    denyRoleIds: checkedList("colorDeny")(form) ?? [],
    joinColor: join || null,
    overlapWarning: form.querySelector("#colorOverlap").checked,
  };
  const isDefault = Object.entries(COLOR_DEFAULTS).every(([key, value]) => (Array.isArray(value) ? options[key].length === 0 : options[key] === value));
  return isDefault ? null : options;
}

async function showColors(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const options = { ...COLOR_DEFAULTS, ...(data.settings.colorOptions ?? {}) };
  const colors = Array.isArray(data.settings.colorRoles) ? data.settings.colorRoles : [];
  // Fresh items for each list: a role's colour dot is an element, and one
  // element can only sit in one list.
  const roleItems = () => data.roles.filter((role) => !role.managed).map((role) => roleItem(role, { dot: true }));
  const roleList = (name, label, help, checked) => [
    h("span", { class: "field-label" }, t(label)),
    h("p", { class: "help" }, t(help)),
    checkList({ name, items: roleItems(), checked: checked ?? [], filterKey: "filterRoles" }),
  ];
  const toggle = (id, label, help, checked) =>
    h(
      "label",
      { class: "switch-card" },
      h("span", { class: "switch-text" }, h("strong", {}, t(label)), h("span", { class: "help" }, t(help))),
      h("span", { class: "switch" }, h("input", { id, type: "checkbox", role: "switch", checked, "aria-label": t(label) })),
    );
  const joinPicker = h(
    "select",
    { id: "colorJoin" },
    h("option", { value: "" }, t("colorJoinOff")),
    h("option", { value: "random", selected: options.joinColor === "random" }, t("colorJoinRandom")),
    colors.map((color, index) => h("option", { value: color.roleId, selected: options.joinColor === color.roleId }, `${index + 1}. ${color.name}`)),
  );
  const views = pageViews("colors");
  settingsPage({
    data,
    pageId: "colors",
    views,
    intro: t("colorsHelp"),
    cards: [
      card(
        t("sectionColorOptions"),
        "palette",
        "pink",
        toggle("colorImage", "colorImage", "colorImageHelp", options.image !== false),
        h(
          "div",
          { class: "rule-body" },
          field("colorChannel", "colorChannelHelp", picker({ id: "colorChannel", options: postableChannels(data), value: options.channelId, emptyLabel: t("colorAnyChannel") })),
          field("colorJoin", "colorJoinHelp", joinPicker),
        ),
        toggle("colorOverlap", "colorOverlap", "colorOverlapHelp", options.overlapWarning !== false),
      ),
      onlyIn("advanced", card(
        t("sectionColorAccess"),
        "key",
        "purple",
        roleList("colorManagers", "colorManagers", "colorManagersHelp", options.managerRoleIds),
        roleList("colorAllow", "colorAllow", "colorAllowHelp", options.allowRoleIds),
        roleList("colorDeny", "colorDeny", "colorDenyHelp", options.denyRoleIds),
      )),
    ],
    fields: { colorOptions: readColorOptions },
    after: colorManager(guildId, data),
  });
}

// The color list: add, change, delete, add a pack, sort, and the picture.
// The Color roles page's "Create colors" wizard: what to make (one color with a
// colour picker, or several pasted as hex codes), its style, where it goes in
// the list, and a review with the real list picture before anything is made.
const COLOR_WIZARD_STEPS = [
  { id: "colors", titleKey: "colorWizardColors", helpKey: "colorWizardColorsHelp", icon: "palette", tone: "purple" },
  { id: "style", titleKey: "colorWizardStyle", helpKey: "colorWizardStyleHelp", icon: "sparkles", tone: "pink" },
  { id: "place", titleKey: "colorWizardPlace", helpKey: "colorWizardPlaceHelp", icon: "list", tone: "blue" },
  { id: "review", titleKey: "colorWizardReview", helpKey: "colorWizardReviewHelp", icon: "check", tone: "green" },
];
// The most one run can add (src/colors/drafts.js MAX_DRAFTS).
const COLOR_WIZARD_MAX = 25;
// Quick picks that read well on Discord's dark and light themes.
const COLOR_ROLE_SWATCHES = ["#e53935", "#fb8c00", "#fdd835", "#43a047", "#00acc1", "#1e88e5", "#8e24aa", "#ec407a", "#bdbdbd"];
const randomHex = () => `#${Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, "0")}`;
const sameHex = (a, b) => normalHex(a ?? "") === normalHex(b ?? "");

// Pasted lines as the server reads them (src/colors/drafts.js parseColorLines):
// "Name #hex [#hex2]", "#hex Name" or "#hex". Kept in step so the review matches.
function readColorLines(text) {
  const HEX = /^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const words = line.split(/[\s,;]+/).filter(Boolean);
      const codes = words.filter((word) => word.startsWith("#") || (HEX.test(word) && /\d/.test(word)));
      return { name: words.filter((word) => !codes.includes(word)).join(" "), hex: codes[0] ?? "", hex2: codes[1] ?? null, extra: codes.length > 2 };
    });
}

// A member name in a role colour (or gradient), as Discord shows it.
function colorNameSample(name, hex, hex2) {
  const text = h("strong", { class: "color-sample-name" }, name);
  if (hex2) {
    text.classList.add("gradient");
    text.style.backgroundImage = `linear-gradient(90deg, ${hex}, ${hex2})`;
  } else {
    text.style.color = hex;
  }
  return text;
}

// `getInfo()` gives the page's { colors, gradients, max }; `onCreated(result)`
// runs with the server's answer ({ colors } now, or { adding } for several).
function colorWizard(guildId, getInfo, { onCreated, onCancel }) {
  const mode = { value: "one" };
  const modeOne = h("input", { type: "radio", name: "cwMode", value: "one", checked: true });
  const modeMany = h("input", { type: "radio", name: "cwMode", value: "many" });
  const modePicker = h(
    "div",
    { class: "preset-grid", role: "radiogroup", "aria-label": t("colorWizardMode") },
    h("label", { class: "preset-option" }, modeOne, h("span", { class: "preset-text" }, h("strong", {}, t("colorWizardOne")), h("span", { class: "help" }, t("colorWizardOneHelp")))),
    h("label", { class: "preset-option" }, modeMany, h("span", { class: "preset-text" }, h("strong", {}, t("colorWizardMany")), h("span", { class: "help" }, t("colorWizardManyHelp")))),
  );

  const start = randomHex();
  const name = h("input", { id: "cwName", type: "text", maxLength: 32, autocomplete: "off", placeholder: t("colorWizardNameAuto") });
  const primary = colorChooser({ id: "cwHex", value: Number.parseInt(start.slice(1), 16), fallback: Number.parseInt(start.slice(1), 16), followKey: "colorWizardFollow", resetKey: "colorWizardRandom", swatches: COLOR_ROLE_SWATCHES, reset: false });
  const hexOf = (chooser) => normalHex(chooser.querySelector("input[type=color]").value) ?? "#000000";
  const setHex = (chooser, hex) => {
    const box = chooser.querySelector("input[type=color]");
    box.value = hex;
    box.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const randomButton = h("button", { type: "button", class: "ghost small", onclick: () => setHex(primary, randomHex()) }, icon("refresh", "icon small"), h("span", {}, t("colorWizardRandom")));
  const lines = h("textarea", { id: "cwLines", rows: 8, spellcheck: false, placeholder: "Sky #4fc3f7\nSunset #ff7043 #ab47bc\n#43a047" });
  const lineCount = h("span", { class: "muted" });
  const oneFields = h(
    "div",
    {},
    field("colorName", "colorWizardNameHelp", name),
    h("div", { class: "field" }, h("span", { class: "field-label" }, t("colorWizardHex")), primary, h("div", { class: "toolbar" }, randomButton), h("span", { class: "help" }, t("colorWizardHexHelp"))),
  );
  const manyFields = h("div", { hidden: true }, field("colorWizardLines", "colorWizardLinesHelp", lines), lineCount);

  // Style: a gradient for one color (servers with enhanced role styles only).
  const gradientOn = h("input", { id: "cwGradient", type: "checkbox", role: "switch", "aria-label": t("colorGradient") });
  const secondary = colorChooser({ id: "cwHex2", value: 0xffffff, fallback: 0xffffff, followKey: "colorWizardFollow", resetKey: "colorWizardRandom", swatches: COLOR_ROLE_SWATCHES, reset: false });
  const gradientCard = h(
    "label",
    { class: "switch-card" },
    h("span", { class: "switch-text" }, h("strong", {}, t("colorGradient")), h("span", { class: "help" }, t("colorWizardGradientHelp"))),
    h("span", { class: "switch" }, gradientOn),
  );
  const secondaryField = h("div", { class: "field", hidden: true }, h("span", { class: "field-label" }, t("colorWizardHex2")), secondary);
  const noGradients = h("p", { class: "help notice" }, t("colorWizardNoGradients"));
  const manyStyle = h("p", { class: "help", hidden: true }, t("colorWizardManyStyle"));
  const samples = h("div", { class: "color-samples" });

  // Place: where the new colors go. Color 1 is the highest role.
  const place = h("select", { id: "cwPlace" });
  const placeHelp = h("p", { class: "help" });

  const reviewRows = h("div", { class: "color-review" });
  const reviewImage = h("div", { class: "color-preview" });
  const create = h("button", { class: "primary", type: "submit" }, icon("plus", "icon small"), h("span", {}, t("colorWizardCreate")));
  const cancel = h("button", { class: "ghost", type: "button", onclick: () => onCancel() }, t("cancel"));
  const back = h("button", { class: "ghost", type: "button", onclick: () => go(current - 1) }, icon("chevronLeft", "icon small"), h("span", {}, t("wizardBack")));
  const next = h("button", { class: "primary", type: "button", onclick: () => checkStep(current) && go(current + 1) }, h("span", {}, t("wizardNext")), icon("chevronRight", "icon small"));
  const position = h("span", { class: "muted wizard-position" });

  const stepBodies = {
    colors: [modePicker, oneFields, manyFields],
    style: [gradientCard, noGradients, secondaryField, manyStyle, h("span", { class: "field-label" }, t("colorWizardSamples")), samples],
    place: [field("colorWizardPlace", null, place), placeHelp],
    review: [reviewRows, reviewImage],
  };
  const sections = COLOR_WIZARD_STEPS.map((step, index) =>
    h(
      "div",
      { class: "editor-section wizard-panel", id: `cw-step-${step.id}`, role: "group", "aria-labelledby": `cw-step-title-${step.id}`, hidden: index !== 0 },
      h("h3", { class: "editor-section-title", id: `cw-step-title-${step.id}` }, iconChip(step.icon, step.tone, "sm"), t(step.titleKey)),
      h("p", { class: "help" }, t(step.helpKey)),
      ...stepBodies[step.id],
    ),
  );
  const stepButtons = COLOR_WIZARD_STEPS.map((step, index) =>
    h(
      "button",
      { type: "button", class: "wizard-step", "aria-controls": `cw-step-${step.id}`, "aria-label": t(step.titleKey), title: t(step.titleKey), onclick: () => go(index) },
      h("span", { class: "wizard-step-number", "aria-hidden": "true" }, String(index + 1)),
      h("span", { class: "wizard-step-label" }, t(step.titleKey)),
    ),
  );
  const stepBar = h("ol", { class: "wizard-steps", "aria-label": t("colorWizardTitle") }, stepButtons.map((button) => h("li", {}, button)));

  let current = 0;
  const seen = new Set([0]);
  function go(index, focus = true) {
    current = Math.max(0, Math.min(COLOR_WIZARD_STEPS.length - 1, index));
    seen.add(current);
    sections.forEach((section, number) => (section.hidden = number !== current));
    stepButtons.forEach((button, number) => {
      button.classList.toggle("done", seen.has(number) && number !== current);
      if (number === current) {
        button.setAttribute("aria-current", "step");
      } else {
        button.removeAttribute("aria-current");
      }
    });
    const last = current === COLOR_WIZARD_STEPS.length - 1;
    back.disabled = current === 0;
    next.hidden = last;
    create.hidden = !last;
    position.textContent = t("wizardPosition", { step: current + 1, total: COLOR_WIZARD_STEPS.length });
    if (last) {
      loadReview();
    }
    if (focus) {
      sections[current].querySelector(".editor-section-title").scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }

  // The colors as typed, in the shape the server takes.
  function drafts() {
    if (mode.value === "many") {
      return readColorLines(lines.value);
    }
    const hex = hexOf(primary);
    return [{ name: name.value.trim(), hex, hex2: gradientOn.checked && getInfo().gradients && !sameHex(hexOf(secondary), hex) ? hexOf(secondary) : null }];
  }
  const placeValue = () => (place.value === "end" ? null : Number(place.value));

  function checkStep(index) {
    if (COLOR_WIZARD_STEPS[index].id !== "colors") {
      return true;
    }
    const field = mode.value === "many" ? lines : primary.querySelector(".color-hex");
    if (mode.value === "many") {
      const count = readColorLines(lines.value).length;
      lines.setCustomValidity(count === 0 ? t("colorWizardLinesEmpty") : count > COLOR_WIZARD_MAX ? t("colorWizardLinesTooMany", { max: COLOR_WIZARD_MAX }) : "");
    }
    if (!field.checkValidity()) {
      field.reportValidity();
      return false;
    }
    return true;
  }

  function refresh() {
    mode.value = modeMany.checked ? "many" : "one";
    const many = mode.value === "many";
    oneFields.hidden = many;
    manyFields.hidden = !many;
    lines.setCustomValidity("");
    const info = getInfo();
    const count = many ? readColorLines(lines.value).length : 1;
    lineCount.textContent = many ? t("colorWizardLineCount", { count, max: COLOR_WIZARD_MAX }) : "";
    gradientCard.hidden = many || !info.gradients;
    noGradients.hidden = many || info.gradients;
    secondaryField.hidden = many || !info.gradients || !gradientOn.checked;
    manyStyle.hidden = !many;
    // How each new color's name looks on Discord's dark and light themes.
    const shown = drafts().filter((draft) => normalHex(draft.hex)).slice(0, 6);
    samples.replaceChildren(
      ...["dark", "light"].map((theme) =>
        h(
          "div",
          { class: `color-sample ${theme}` },
          shown.length === 0
            ? h("span", { class: "muted" }, t("colorWizardNoSample"))
            : shown.map((draft) => h("div", { class: "color-sample-line" }, colorNameSample(draft.name || t("colorWizardSampleName"), normalHex(draft.hex), draft.hex2 && info.gradients ? normalHex(draft.hex2) : null), h("span", {}, t("colorWizardSampleText")))),
        ),
      ),
    );
    // Place options follow the current list.
    const keep = place.value;
    place.replaceChildren(
      h("option", { value: "end" }, t("colorWizardPlaceEnd", { number: info.colors.length + 1 })),
      info.colors.length > 0 ? h("option", { value: "1" }, t("colorWizardPlaceTop")) : null,
      ...info.colors.slice(1).map((color, index) => h("option", { value: String(index + 2) }, t("colorWizardPlaceBefore", { number: index + 2, name: color.name }))),
    );
    place.value = [...place.options].some((option) => option.value === keep) ? keep : "end";
    placeHelp.textContent = t(place.value === "end" ? "colorWizardPlaceEndHelp" : "colorWizardPlaceAtHelp", { count });
    if (current === COLOR_WIZARD_STEPS.length - 1) {
      loadReview();
    }
  }

  // The review asks the server, so names, checks and the picture match what
  // would really be made. Typing waits a moment before asking again.
  let reviewTimer;
  let reviewToken = 0;
  let reviewOk = false;
  function loadReview() {
    clearTimeout(reviewTimer);
    create.disabled = true;
    reviewTimer = setTimeout(async () => {
      const token = ++reviewToken;
      try {
        const result = await api(`/api/guilds/${guildId}/colors/preview`, { method: "POST", body: { colors: drafts(), position: placeValue() } });
        if (token !== reviewToken) {
          return;
        }
        showReview(result);
      } catch (error) {
        if (token === reviewToken) {
          reviewRows.replaceChildren(h("p", { class: "muted" }, t("colorWizardReviewFailed")));
          failed(error);
        }
      }
    }, 250);
  }
  function showReview(result) {
    const typed = drafts();
    const problems = result.problems.map((problem) =>
      h(
        "li",
        { class: "color-problem" },
        icon("alert", "icon small"),
        h("span", {}, t(`colorProblem_${problem.problem}`, { number: problem.index + 1, line: typed[problem.index]?.name || typed[problem.index]?.hex || "", name: problem.name ?? "", max: getInfo().max })),
      ),
    );
    reviewOk = result.colors.length > 0 && result.problems.length === 0;
    create.disabled = !reviewOk;
    const edit = (stepId) => {
      const step = COLOR_WIZARD_STEPS.findIndex((entry) => entry.id === stepId);
      return h("button", { type: "button", class: "ghost small", onclick: () => go(step) }, icon("edit", "icon small"), h("span", {}, `${t("wizardEdit")}: ${t(COLOR_WIZARD_STEPS[step].titleKey)}`));
    };
    // replaceChildren would write a skipped part as the text "null".
    const parts = [
      result.colors.length > 0
        ? h(
            "ol",
            { class: "color-rows" },
            result.colors.map((color) => {
              const swatch = h("span", { class: "color-swatch", "aria-hidden": "true" });
              swatch.style.background = color.hex2 ? `linear-gradient(90deg, ${color.hex}, ${color.hex2})` : color.hex;
              return h(
                "li",
                { class: "color-row" },
                h("span", { class: "color-number" }, `${color.number}.`),
                swatch,
                h("strong", { class: "grow" }, color.name),
                h("code", {}, color.hex2 ? `${color.hex} → ${color.hex2}` : color.hex),
              );
            }),
          )
        : h("p", { class: "muted" }, t("colorWizardNothing")),
      problems.length > 0 ? h("ul", { class: "color-problems" }, problems) : null,
      h("div", { class: "toolbar" }, edit("colors"), edit("style"), edit("place")),
      h("p", { class: "help" }, t(result.colors.length > 1 ? "colorWizardCreateManyHelp" : "colorWizardCreateHelp", { count: result.colors.length })),
    ];
    reviewRows.replaceChildren(...parts.filter(Boolean));
    reviewImage.replaceChildren(
      ...(result.image ? [h("p", { class: "help" }, t("colorWizardPicture")), h("img", { class: "color-preview-image", src: result.image, alt: t("colorPreviewAlt") })] : []),
    );
  }

  const form = h(
    "form",
    {
      class: "color-wizard wizard",
      noValidate: true,
      oninput: () => refresh(),
      onchange: () => refresh(),
      onsubmit: async (event) => {
        event.preventDefault();
        if (!reviewOk || !checkStep(0)) {
          return;
        }
        setBusy(create, true);
        try {
          const colors = drafts();
          const result =
            colors.length === 1 && mode.value === "one"
              ? await api(`/api/guilds/${guildId}/colors`, { method: "POST", body: { ...colors[0], position: placeValue() } })
              : await api(`/api/guilds/${guildId}/colors/batch`, { method: "POST", body: { colors, position: placeValue() } });
          name.value = "";
          lines.value = "";
          setHex(primary, randomHex());
          seen.clear();
          go(0, false);
          refresh();
          onCreated(result);
        } catch (error) {
          failed(error);
        } finally {
          setBusy(create, false);
          create.disabled = !reviewOk;
        }
      },
    },
    stepBar,
    ...sections,
    h("div", { class: "toolbar wizard-nav" }, back, position, h("span", { class: "grow" }), cancel, create, next),
  );
  go(0, false);
  refresh();
  return { element: form, refresh };
}

function colorManager(guildId, data) {
  const body = h("div", { class: "color-list" });
  const countPill = h("span", { class: "count-pill" });
  const preview = h("div", { class: "color-preview" });
  let info = { colors: Array.isArray(data.settings.colorRoles) ? data.settings.colorRoles : [], gradients: false, max: 100 };

  function savedColors(colors, settings) {
    info.colors = colors;
    data.settings = { ...(settings ?? data.settings), colorRoles: colors.map(({ missing, ...color }) => color) };
    state.cache = { guildId, data, at: Date.now() };
    state.shell?.nav.replaceChildren(...navLinks(data, "colors").filter(Boolean));
    list();
  }

  // One color's row: swatch and number, name, colour(s), save and delete.
  function row(color, index) {
    const name = h("input", { class: "grow", value: color.name, maxLength: 32, "aria-label": t("colorName") });
    const hex = h("input", { type: "color", value: color.hex, "aria-label": t("colorHex") });
    const gradientOn = h("input", { type: "checkbox", checked: Boolean(color.hex2), disabled: !info.gradients && !color.hex2, "aria-label": t("colorGradient") });
    const hex2 = h("input", { type: "color", value: color.hex2 ?? color.hex, "aria-label": t("colorGradient"), hidden: !color.hex2 });
    gradientOn.addEventListener("change", () => (hex2.hidden = !gradientOn.checked));
    const swatch = h("span", { class: "color-swatch", "aria-hidden": "true" });
    const paint = () => {
      swatch.style.background = gradientOn.checked ? `linear-gradient(90deg, ${hex.value}, ${hex2.value})` : hex.value;
    };
    [hex, hex2, gradientOn].forEach((input) => input.addEventListener("input", paint));
    gradientOn.addEventListener("change", paint);
    paint();
    const save = h("button", { class: "ghost small", type: "button" }, t("save"));
    save.addEventListener("click", async () => {
      setBusy(save, true);
      try {
        const result = await api(`/api/guilds/${guildId}/colors/${color.roleId}`, {
          method: "PUT",
          body: { name: name.value, hex: hex.value, hex2: gradientOn.checked ? hex2.value : null },
        });
        toast(t("colorSaved"));
        savedColors(result.colors);
      } catch (error) {
        failed(error);
      } finally {
        setBusy(save, false);
      }
    });
    const remove = h("button", { class: "ghost small danger", type: "button" }, t("delete"));
    remove.addEventListener("click", async () => {
      if (!confirm(t(color.made ? "colorDeleteConfirm" : "colorDeleteKeepConfirm", { name: color.name }))) {
        return;
      }
      setBusy(remove, true);
      try {
        const result = await api(`/api/guilds/${guildId}/colors/${color.roleId}`, { method: "DELETE" });
        toast(t("colorDeleted"));
        savedColors(result.colors, result.settings);
      } catch (error) {
        failed(error);
        setBusy(remove, false);
      }
    });
    return h(
      "li",
      { class: "color-row" },
      h("span", { class: "color-number" }, `${index + 1}.`),
      swatch,
      name,
      h("span", { class: "color-inputs" }, hex, h("label", { class: "check inline", title: t("colorGradientHelp") }, gradientOn, h("span", {}, t("colorGradient"))), hex2),
      color.missing ? h("span", { class: "badge danger" }, t("colorMissing")) : null,
      color.made === false ? h("span", { class: "badge", title: t("colorNotMadeHelp") }, t("colorNotMade")) : null,
      save,
      remove,
    );
  }

  function refreshPreview() {
    if (info.colors.length === 0) {
      preview.replaceChildren(h("p", { class: "muted" }, t("colorPreviewEmpty")));
      return;
    }
    const on = data.settings.colorOptions?.image !== false;
    preview.replaceChildren(
      h("p", { class: "help" }, t(on ? "colorPreviewHelp" : "colorPreviewOff")),
      h("img", { class: "color-preview-image", src: `/api/guilds/${guildId}/colors/image.png?v=${Date.now()}`, alt: t("colorPreviewAlt"), loading: "lazy" }),
    );
  }

  function list() {
    showLimitCount(countPill, "colorRoles", info.colors.length, info.max);
    addButton.disabled = info.colors.length >= info.max;
    body.replaceChildren(
      info.colors.length === 0 ? h("p", { class: "muted empty" }, t("colorsNone")) : h("ol", { class: "color-rows" }, info.colors.map(row)),
    );
    refreshPreview();  wizard.refresh();
  }

  // Creating colors goes through the wizard, opened from the list's toolbar
  // (and open from the start while the list is empty).
  const addButton = h("button", { class: "primary small", type: "button" }, icon("plus", "icon small"), t("colorWizardOpen"));
  const wizard = colorWizard(guildId, () => info, {
    onCreated: async (result) => {
      if (result.colors) {
        toast(t("colorAdded"));
        savedColors(result.colors);
      } else {
        toast(t("colorWizardStarted", { count: result.adding }));
        await waitForPack(t("colorWizardDone"));
      }
      showWizard(false);
    },
    onCancel: () => showWizard(info.colors.length === 0),
  });
  const wizardCard = card(t("colorWizardTitle"), "plus", "purple", wizard.element);
  function showWizard(open) {
    wizardCard.hidden = !open;
    addButton.hidden = open;
    if (open) {
      wizard.refresh();
      wizardCard.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }
  addButton.addEventListener("click", () => showWizard(true));

  // A pack, made in the background; the list reloads when it's done.
  const packPicker = h("select", { "aria-label": t("colorPack") }, COLOR_PACKS.map((pack) => h("option", { value: pack }, t(`colorPack_${pack}`))));
  const packButton = h("button", { class: "ghost small", type: "button" }, t("colorPackAdd"));
  packButton.addEventListener("click", async () => {
    setBusy(packButton, true);
    try {
      const result = await api(`/api/guilds/${guildId}/colors/pack`, { method: "POST", body: { pack: packPicker.value } });
      toast(t("colorPackStarted", { count: result.adding }));
      await waitForPack();
    } catch (error) {
      failed(error);
    } finally {
      setBusy(packButton, false);
    }
  });
  async function waitForPack(doneMessage = t("colorPackDone")) {
    for (let tries = 0; tries < 60; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      const latest = await api(`/api/guilds/${guildId}/colors`);
      if (!latest.packRunning) {
        info = latest;
        savedColors(latest.colors);
        toast(doneMessage);
        return;
      }
    }
  }

  const sortPicker = shortOptions(h("select", { "aria-label": t("colorSortBy") }, COLOR_SORTS.map((kind) => h("option", { value: kind }, t(`colorSort_${kind}`)))));
  const sortButton = h("button", { class: "ghost small", type: "button" }, t("colorSortApply"));
  sortButton.addEventListener("click", async () => {
    setBusy(sortButton, true);
    try {
      const result = await api(`/api/guilds/${guildId}/colors/sort`, { method: "POST", body: { by: sortPicker.value } });
      toast(t("colorSorted"));
      savedColors(result.colors);
    } catch (error) {
      failed(error);
    } finally {
      setBusy(sortButton, false);
    }
  });

  list();
  showWizard(info.colors.length === 0);
  api(`/api/guilds/${guildId}/colors`)
    .then((latest) => {
      info = latest;
      list();
      wizard.refresh();
    })
    .catch(failed);

  return h(
    "div",
    { class: "settings-cards" },
    wizardCard,
    card(
      t("sectionColorList"),
      "palette",
      "amber",
      h("div", { class: "toolbar" }, h("p", { class: "help grow" }, t("colorListHelp")), countPill, addButton),
      body,
      h("div", { class: "toolbar" }, field("colorPack", "colorPackHelp", packPicker), packButton),
      h("div", { class: "toolbar" }, field("colorSortBy", "colorSortHelp", sortPicker), sortButton),
    ),
    card(t("sectionColorPreview"), "image", "blue", preview),
  );
}

// --- Custom commands ---------------------------------------------------------------

// "Download Link" -> "download-link", the way the bot saves tag names; "" if invalid.
function cleanTagName(text) {
  const name = text.trim().toLowerCase().replace(/\s+/g, "-").replace(/^-+|-+$/g, "");
  return /^[\p{Ll}\p{Lo}\p{N}-]{1,32}$/u.test(name) ? name : "";
}

// One custom command: its name, its text and a remove button.
function tagRow(tag, onRemove) {
  const row = h(
    "div",
    { class: "tag-row" },
    h(
      "div",
      { class: "toolbar" },
      h("span", { class: "tag-slash", "aria-hidden": "true" }, "/tag"),
      h("input", {
        class: "grow tag-name",
        value: tag.name,
        maxLength: 32,
        placeholder: t("tagNamePlaceholder"),
        "aria-label": t("tagName"),
        spellcheck: false,
      }),
      h("button", { class: "ghost small", type: "button", onclick: () => onRemove(row) }, t("tagRemove")),
    ),
    h("textarea", { class: "tag-content", rows: 3, maxLength: MAX_TAG_LENGTH, placeholder: t("tagContentPlaceholder"), "aria-label": t("tagContent") }, tag.content),
  );
  return row;
}

// The custom commands on the page, as the bot saves them. Rows left completely
// empty are ignored; a row with a bad name is sent as typed so the server explains.
function readTags(form) {
  const tags = [...form.querySelectorAll(".tag-row")]
    .map((row) => ({
      typed: row.querySelector(".tag-name").value,
      content: row.querySelector(".tag-content").value.replace(/\r\n?/g, "\n").trim(),
    }))
    .filter((tag) => tag.typed.trim() || tag.content)
    .map((tag) => ({ name: cleanTagName(tag.typed) || tag.typed, content: tag.content }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return tags.length > 0 ? tags : null;
}

// One auto-responder: trigger, how it matches, where, the reply and a remove button.
function responderRow(responder, channels, onRemove) {
  const row = h(
    "div",
    { class: "tag-row responder-row" },
    h(
      "div",
      { class: "toolbar" },
      h("input", {
        class: "grow responder-trigger",
        value: responder.trigger,
        maxLength: MAX_TRIGGER_LENGTH,
        placeholder: t("responderTriggerPlaceholder"),
        "aria-label": t("responderTrigger"),
        spellcheck: false,
      }),
      h(
        "select",
        { class: "responder-match", "aria-label": t("responderMatch") },
        RESPONDER_MATCHES.map((match) => h("option", { value: match, selected: match === (responder.match ?? "contains") }, t(`responderMatch_${match}`))),
      ),
      h("span", { class: "responder-channel" }, picker({ id: undefined, options: channels, value: responder.channelId ?? "", emptyLabel: t("responderEverywhere") })),
      h("button", { class: "ghost small", type: "button", onclick: () => onRemove(row) }, t("tagRemove")),
    ),
    withVariables(
      h(
        "textarea",
        { class: "responder-reply", rows: 3, maxLength: MAX_TAG_LENGTH, placeholder: t("responderReplyPlaceholder"), "aria-label": t("responderReply") },
        responder.reply,
      ),
      "responder",
      { preview: false },
    ),
  );
  return row;
}

// The auto-responders on the page, as the bot saves them (triggers lowercased,
// spaces collapsed). Empty rows are ignored; bad ones are sent so the server explains.
const cleanResponderTrigger = (text) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

function readResponders(form) {
  const responders = [...form.querySelectorAll(".responder-row")]
    .map((row) => ({
      trigger: cleanResponderTrigger(row.querySelector(".responder-trigger").value),
      match: row.querySelector(".responder-match").value,
      reply: row.querySelector(".responder-reply").value.replace(/\r\n?/g, "\n").trim(),
      channelId: row.querySelector(".responder-channel select").value || null,
    }))
    .filter((responder) => responder.trigger || responder.reply)
    .sort((a, b) => a.trigger.localeCompare(b.trigger));
  return responders.length > 0 ? responders : null;
}

// An editable list with a count and an Add button, for custom commands and auto-responders.
// `limitKey` (public/planLimits.js): `max` is the server's plan limit, with a
// note on what Pro allows once the list is full.
function editableList({ items, max: fixedMax, limitKey, makeRow, focus, emptyKey, addKey }) {
  const max = limitKey ? planLimit(limitKey) : fixedMax;
  const list = h("div", { class: "tag-list" });
  const count = h("span", { class: "count-pill" });
  const empty = h("p", { class: "muted empty" }, t(emptyKey));
  const update = () => {
    const rows = list.children.length;
    if (limitKey) {
      showLimitCount(count, limitKey, rows, max);
    } else {
      count.textContent = t("tagsCount", { count: rows, max });
    }
    empty.hidden = rows > 0;
    addButton.disabled = rows >= max;
  };
  const remove = (row) => {
    row.remove();
    update();
    list.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const addButton = h(
    "button",
    {
      class: "primary small",
      type: "button",
      onclick: () => {
        const row = makeRow(null, remove);
        list.append(row);
        update();
        row.querySelector(focus).focus();
      },
    },
    t(addKey),
  );
  // Replaces every row (loading saved values again).
  const set = (values) => {
    list.replaceChildren(...values.map((item) => makeRow(item, remove)));
    update();
  };
  // Adds one filled-in row (from a template) and returns it, or null when the list is full.
  const add = (item) => {
    if (list.children.length >= max) {
      return null;
    }
    const row = makeRow(item, remove);
    list.append(row);
    update();
    list.dispatchEvent(new Event("input", { bubbles: true }));
    return row;
  };
  set(items);
  return { list, count, empty, addButton, set, add };
}

// "Start from a template": a card of ready-made entries. `preview(item)` is the
// short line under each title (the command or the trigger), `body(item)` the
// text it posts. `onUse(template, item)` adds it to the page's list.
function templateCard({ templates, makeItem, helpKey, exampleKey, preview, body, onUse }) {
  const tiles = templates.map((template) => {
    const item = makeItem(template);
    return h(
      "li",
      { class: "template-tile" },
      h(
        "div",
        { class: "template-head" },
        h("span", { class: "template-icon", "aria-hidden": "true" }, template.icon),
        h("span", { class: "template-text grow" }, h("strong", {}, t(`${template.kind}_${template.id}_title`)), h("span", { class: "template-preview", title: preview(item) }, preview(item))),
        h("button", { class: "ghost small", type: "button", onclick: () => onUse(makeItem(template)) }, t("tplUse")),
      ),
      // Bold markers would show as stars here; Discord shows them as bold.
      h("p", { class: "template-body" }, body(item).replaceAll("**", "")),
    );
  });
  return card(
    t("tplHeading"),
    "sparkles",
    "purple",
    h("p", { class: "help" }, t(helpKey)),
    h("p", { class: "template-example" }, t(exampleKey)),
    h("ul", { class: "template-grid" }, tiles),
  );
}

// Puts a template's row in front of the person: scrolled to, highlighted and focused.
function showTemplateRow(row, focus) {
  row.classList.add("template-new");
  row.scrollIntoView({ behavior: "smooth", block: "center" });
  row.querySelector(focus)?.focus({ preventScroll: true });
  setTimeout(() => row.classList.remove("template-new"), 2000);
}

// Adds a template to an editable list unless the same entry (by `key`) is already there.
function useTemplate(list, item, { existing, focus }) {
  const match = existing().find((entry) => entry.key === item.key);
  if (match) {
    toast(t("tplExists"), "error");
    showTemplateRow(match.row, focus);
    return;
  }
  const row = list.add(item.value);
  if (!row) {
    toast(t("tplFull"), "error");
    return;
  }
  showTemplateRow(row, focus);
  toast(t("tplAdded"));
}

async function showTags(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const tags = editableList({
    items: data.settings.tags ?? [],
    limitKey: "tags",
    makeRow: (tag, remove) => tagRow(tag ?? { name: "", content: "" }, remove),
    focus: ".tag-name",
    emptyKey: "tagsNone",
    addKey: "tagAdd",
  });
  settingsPage({
    data,
    pageId: "tags",
    intro: t("tagsIntro"),
    cards: [
      card(
        t("sectionTags"),
        "tag",
        "amber",
        h("div", { class: "toolbar" }, h("p", { class: "help grow" }, t("tagsHelp")), tags.count, tags.addButton),
        tags.empty,
        tags.list,
      ),
      templateCard({
        templates: TAG_TEMPLATES.map((template) => ({ ...template, kind: "tagTpl" })),
        makeItem: (template) => tagFromTemplate(template, t),
        helpKey: "tplTagsHelp",
        exampleKey: "tagsExample",
        preview: (tag) => `/tag ${tag.name}`,
        body: (tag) => tag.content,
        onUse: (tag) =>
          useTemplate(tags, { key: tag.name, value: tag }, {
            focus: ".tag-content",
            existing: () =>
              [...tags.list.querySelectorAll(".tag-row")].map((row) => {
                const typed = row.querySelector(".tag-name").value;
                return { row, key: cleanTagName(typed) || typed.trim() };
              }),
          }),
      }),
    ],
    fields: { tags: readTags },
  });
}

async function showResponders(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const responderChannels = data.channels
    .filter((channel) => [CHANNEL.TEXT, CHANNEL.ANNOUNCEMENT, CHANNEL.FORUM, CHANNEL.CATEGORY].includes(channel.type))
    .map((channel) => channelItem(channel, data.channels));
  const responders = editableList({
    items: data.settings.autoResponders ?? [],
    limitKey: "autoResponders",
    makeRow: (responder, remove) => responderRow(responder ?? { trigger: "", match: "contains", reply: "", channelId: null }, responderChannels, remove),
    focus: ".responder-trigger",
    emptyKey: "respondersNone",
    addKey: "responderAdd",
  });

  settingsPage({
    data,
    pageId: "responders",
    intro: t("respondersIntro"),
    cards: [
      card(
        t("sectionResponders"),
        "repeat",
        "cyan",
        h("div", { class: "toolbar" }, h("p", { class: "help grow" }, t("respondersHelp")), responders.count, responders.addButton),
        responders.empty,
        responders.list,
      ),
      templateCard({
        templates: RESPONDER_TEMPLATES.map((template) => ({ ...template, kind: "respTpl" })),
        makeItem: (template) => responderFromTemplate(template, t),
        helpKey: "tplRespondersHelp",
        exampleKey: "respondersExample",
        preview: (responder) => `“${responder.trigger}” · ${t(`responderMatch_${responder.match}`)}`,
        body: (responder) => responder.reply,
        onUse: (responder) =>
          useTemplate(responders, { key: cleanResponderTrigger(responder.trigger), value: responder }, {
            focus: ".responder-reply",
            existing: () =>
              [...responders.list.querySelectorAll(".responder-row")].map((row) => ({
                row,
                key: cleanResponderTrigger(row.querySelector(".responder-trigger").value),
              })),
          }),
      }),
    ],
    fields: { autoResponders: readResponders },
  });
}

// --- Scheduled messages -------------------------------------------------------------

// "Every day", or "Every 3 days" for an interval set with /schedule.
function repeatLabel(ms) {
  const preset = REPEATS.find((repeat) => repeat.ms === ms);
  return preset ? t(preset.key) : t("scheduledEvery", { every: formatDuration(ms) });
}

// A <input type="datetime-local"> value, in the browser's time zone.
function localDateTime(ms) {
  const date = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return date.toISOString().slice(0, 16);
}

function scheduledRow(guildId, message, data, onDeleted) {
  const channels = data.channels;
  const channel = channels.find((entry) => entry.id === message.channelId);
  const remove = h("button", { class: "ghost small", type: "button" }, t("scheduledDelete"));
  remove.addEventListener("click", async () => {
    if (!confirm(t("scheduledDeleteConfirm", { number: message.id }))) {
      return;
    }
    setBusy(remove, true);
    try {
      await api(`/api/guilds/${guildId}/scheduled/${message.id}`, { method: "DELETE" });
      toast(t("scheduledDeleted"));
      onDeleted();
    } catch (error) {
      setBusy(remove, false);
      failed(error);
    }
  });
  return h(
    "li",
    { class: "scheduled-row" },
    h(
      "div",
      { class: "toolbar" },
      h("strong", {}, `#${message.id}`),
      h("span", { class: "pill" }, channel ? channelLabel(channel, channels) : t("unknownOption", { id: message.channelId })),
      h("span", { class: "muted grow" }, `${formatDate(message.nextAt)}${message.intervalMs ? ` · ${repeatLabel(message.intervalMs)}` : ""}`),
      testButton(guildId, data, "scheduled", t("testSendShort"), { scheduledId: message.id }),
      remove,
    ),
    h("p", { class: "scheduled-content" }, message.content),
    h(
      "p",
      { class: "help" },
      t(message.allowMentions ? "scheduledByPings" : "scheduledBy", { name: message.createdByName ?? message.createdBy }),
    ),
  );
}

async function showScheduled(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const channels = postableChannels(data);
  const list = h("ul", { class: "scheduled-list" });
  const count = h("span", { class: "count-pill" });
  const empty = h("p", { class: "muted" }, t("scheduledNone"));
  const channel = picker({ id: "scheduledChannel", options: channels, value: "", emptyLabel: t("scheduledPickChannel") });
  channel.required = true;
  const when = h("input", { id: "scheduledAt", type: "datetime-local", required: true, value: localDateTime(Date.now() + HOUR_MS) });
  const repeat = h(
    "select",
    { id: "scheduledRepeat" },
    REPEATS.map((entry, index) =>
      h("option", { value: String(index), disabled: entry.pro && guildPlan() !== Plan.PRO }, entry.pro ? `${t(entry.key)} (Pro)` : t(entry.key)),
    ),
  );
  const content = h("textarea", {
    id: "scheduledContent",
    rows: 4,
    required: true,
    maxLength: MAX_SCHEDULED_LENGTH,
    placeholder: t("scheduledContentPlaceholder"),
  });
  const submit = h("button", { class: "primary", type: "submit" }, t("scheduledAdd"));

  const load = async () => {
    const result = await api(`/api/guilds/${guildId}/scheduled`);
    list.replaceChildren(...result.messages.map((message) => scheduledRow(guildId, message, data, () => load().catch(failed))));
    showLimitCount(count, "scheduledMessages", result.messages.length, result.max);
    empty.hidden = result.messages.length > 0;
    submit.disabled = result.messages.length >= result.max;
  };

  const form = h(
    "form",
    {
      class: "scheduled-form",
      onsubmit: async (event) => {
        event.preventDefault();
        const at = new Date(when.value).getTime();
        if (!Number.isFinite(at) || at <= Date.now()) {
          toast(t("scheduledPast"));
          return;
        }
        setBusy(submit, true);
        try {
          await api(`/api/guilds/${guildId}/scheduled`, {
            method: "POST",
            body: { channelId: channel.value, content: content.value, at, intervalMs: REPEATS[Number(repeat.value)].ms },
          });
          content.value = "";
          toast(t("scheduledAdded"));
          await load();
        } catch (error) {
          failed(error);
        } finally {
          setBusy(submit, false);
        }
      },
    },
    h(
      "div",
      { class: "grid-2" },
      field("scheduledChannel", null, channel),
      field("scheduledWhen", "scheduledWhenHelp", when),
      field("scheduledRepeat", null, repeat),
    ),
    field("scheduledContent", "scheduledContentHelp", content),
    h("div", { class: "toolbar scheduled-actions" }, submit),
  );

  show(
    guildLayout(
      data,
      "scheduled",
      pageHero("scheduled", t("scheduledIntro"), data),
      withGuide(
        "scheduled",
        data,
        card(t("scheduledNew"), "edit", "blue", form),
        card(t("scheduledUpcoming"), "calendar", "blue", h("div", { class: "toolbar" }, h("p", { class: "help grow" }, t("scheduledHelp")), count), empty, list),
      ),
    ),
  );
  await load();
}

// --- Leveling ------------------------------------------------------------------------

// One reward: a level, a role and a remove button.
function rewardRow(reward, roles, onRemove) {
  const row = h(
    "div",
    { class: "reward-row" },
    h("span", { class: "muted" }, t("levelsRewardAt")),
    h("input", {
      class: "reward-level",
      type: "number",
      min: 1,
      max: MAX_LEVEL,
      step: 1,
      required: true,
      value: reward.level ?? "",
      "aria-label": t("levelsRewardLevel"),
    }),
    h(
      "span",
      { class: "reward-role grow" },
      picker({ id: undefined, options: roles, value: reward.roleId ?? "", emptyLabel: t("levelsRewardPickRole") }),
    ),
    h("button", { class: "ghost small", type: "button", onclick: () => onRemove(row) }, t("tagRemove")),
  );
  return row;
}

// One role XP boost: a role, a multiplier and a remove button.
function boostRow(boost, roles, onRemove) {
  const row = h(
    "div",
    { class: "boost-row" },
    h("span", { class: "grow" }, picker({ id: undefined, options: roles, value: boost.roleId ?? "", emptyLabel: t("levelsRewardPickRole") })),
    h("span", { class: "muted", "aria-hidden": "true" }, "×"),
    h("input", {
      class: "boost-multiplier",
      type: "number",
      min: 1.1,
      max: MAX_MULTIPLIER,
      step: 0.1,
      required: true,
      value: boost.multiplier ?? 2,
      "aria-label": t("levelsBoostMultiplier"),
    }),
    h("button", { class: "ghost small", type: "button", onclick: () => onRemove(row) }, t("tagRemove")),
  );
  return row;
}

// Reads the leveling settings back from the page. Bad rows are sent as typed so the server explains.
function readLeveling(form, saved) {
  const announce = form.querySelector("#levelsAnnounce").value;
  return {
    ...saved,
    enabled: form.querySelector("#levelsEnabled").checked,
    announce,
    announceChannelId: announce === "channel" ? form.querySelector("#levelsChannel").value || null : null,
    message: form.querySelector("#levelsMessage").value.replace(/\r\n?/g, "\n").trim() || null,
    stackRewards: form.querySelector("#levelsStack").checked,
    rewards: [...form.querySelectorAll(".reward-row")]
      .map((row) => ({ level: Number(row.querySelector(".reward-level").value), roleId: row.querySelector("select").value }))
      .filter((reward) => reward.level || reward.roleId)
      .sort((a, b) => a.level - b.level),
    noXpChannelIds: [...form.querySelectorAll('input[name="noXpChannel"]:checked')].map((box) => box.value),
    noXpRoleIds: [...form.querySelectorAll('input[name="noXpRole"]:checked')].map((box) => box.value),
    voiceXp: form.querySelector("#levelsVoice").checked,
    xpMin: Number(form.querySelector("#levelsXpMin").value),
    xpMax: Number(form.querySelector("#levelsXpMax").value),
    cooldownSeconds: Number(form.querySelector("#levelsCooldown").value),
    voiceXpPerMinute: Number(form.querySelector("#levelsVoiceRate").value),
    levelFormula: form.querySelector("#levelsCurvePreset").value === "standard" ? null : form.querySelector("#levelsFormula").value.trim() || null,
    boosterMultiplier: Number(form.querySelector("#levelsBooster").value) || 1,
    roleMultipliers: [...form.querySelectorAll(".boost-row")]
      .map((row) => ({ roleId: row.querySelector("select").value, multiplier: Number(row.querySelector(".boost-multiplier").value) }))
      .filter((boost) => boost.roleId)
      .sort((a, b) => b.multiplier - a.multiplier),
  };
}

// The XP leaderboard, a page at a time, below the settings: all time, or
// the XP earned in the last 7 or 30 days.
// "quarter" (90 days) needs the 90 days of XP that Pro keeps (src/leveling/levelStore.js).
const leaderboardPeriods = () => (guildPlan() === Plan.PRO ? ["all", "week", "month", "quarter"] : ["all", "week", "month"]);

async function leaderboardCard(guildId, page, period) {
  const board = await api(`/api/guilds/${guildId}/levels?page=${page}&period=${period}`);
  const pages = Math.max(1, Math.ceil(board.total / board.pageSize));
  const go = (next, nextPeriod = period) => {
    const query = new URLSearchParams();
    if (next > 1) {
      query.set("page", String(next));
    }
    if (nextPeriod !== "all") {
      query.set("period", nextPeriod);
    }
    return `/g/${guildId}/levels${query.size > 0 ? `?${query}` : ""}`;
  };
  const rows =
    board.entries.length === 0
      ? h("p", { class: "muted empty" }, t(period === "all" ? "levelsBoardEmpty" : "levelsBoardEmptyPeriod"))
      : h(
          "ol",
          { class: "leaderboard" },
          board.entries.map((entry) =>
            h(
              "li",
              {},
              h("span", { class: `rank rank-${entry.rank}` }, formatNumber(entry.rank)),
              h(
                "a",
                { class: "board-name grow", href: memberLink(guildId, entry.userId) },
                h("strong", {}, entry.userTag ?? entry.userId),
                h(
                  "span",
                  { class: "muted" },
                  period === "all"
                    ? t("levelsBoardSub", { xp: formatNumber(entry.xp), messages: formatNumber(entry.messages) })
                    : t("levelsBoardGained", { gained: formatNumber(entry.gained ?? 0), xp: formatNumber(entry.xp) }),
                ),
              ),
              h("span", { class: "progress board-progress", title: `${formatNumber(entry.current)} / ${formatNumber(entry.needed)} XP` }, fillBar("progress-fill", entry.current / entry.needed)),
              h("span", { class: "badge badge-green" }, t("levelsLevel", { level: entry.level })),
            ),
          ),
        );
  const tabs = h(
    "div",
    { class: "segmented", role: "tablist", "aria-label": t("levelsBoard") },
    leaderboardPeriods().map((value) =>
      h("a", { class: "button segment", role: "tab", href: go(1, value), "aria-selected": String(value === period), "aria-pressed": String(value === period) }, t(`levelsPeriod_${value}`)),
    ),
  );
  return card(
    t("levelsBoard"),
    "trophy",
    "amber",
    h("div", { class: "toolbar board-head" }, h("p", { class: "help grow" }, t(period === "all" ? "levelsBoardHelp" : `levelsBoardHelp_${period}`, { count: formatNumber(board.total) })), tabs),
    rows,
    pages > 1
      ? h(
          "div",
          { class: "toolbar pager" },
          board.page > 1 ? h("a", { class: "button ghost small", href: go(board.page - 1) }, icon("chevronLeft", "icon small"), t("levelsPrev")) : null,
          h("span", { class: "muted grow center" }, t("levelsPageOf", { page: board.page, pages })),
          board.page < pages ? h("a", { class: "button ghost small", href: go(board.page + 1) }, t("levelsNext"), icon("chevronRight", "icon small")) : null,
        )
      : null,
  );
}

// --- Leveling: XP rates and the level curve -------------------------------------------

// The levels the curve table shows, up to the graph's range.
const CURVE_MILESTONES = [1, 5, 10, 20, 30, 50, 75, 100, 150, 200, 300, 400, 500];
const CURVE_RANGES = [25, 50, 100, 250, 500];
const DEFAULT_MESSAGES_PER_DAY = 30;
const YEAR_MS = 365 * DAY_MS;

// formatDuration, with years for very long waits.
const longDuration = (ms) =>
  ms >= YEAR_MS
    ? new Intl.NumberFormat(state.language, { style: "unit", unit: "year", unitDisplay: "short", maximumFractionDigits: 1 }).format(ms / YEAR_MS)
    : formatDuration(Math.max(ms, 60 * 1000));
const compactNumber = (value) => new Intl.NumberFormat(state.language, { notation: "compact", maximumFractionDigits: 1 }).format(value);

// A rounded top for the y axis: 1, 2 or 5 times a power of ten.
function niceCeiling(value) {
  if (value <= 0) {
    return 1;
  }
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 5, 10].map((step) => step * power).find((nice) => nice >= value);
}

// A whole number input with its allowed range.
function rangeInput(id, value, { min, max }) {
  return h("input", { id, type: "number", min, max, step: 1, required: true, inputmode: "numeric", value });
}

// The line graph: XP for each level, or the total XP, for levels 1 to `upTo`.
// Axis labels are HTML so they stay readable while the SVG stretches.
function curveChart({ curve, standard, mode, upTo, average }) {
  const W = 1000;
  const H = 300;
  const valueAt = (c, level) => (mode === "total" ? c.totals[level] : c.steps[level - 1]);
  const series = [curve, standard].filter(Boolean);
  const top = niceCeiling(Math.max(...series.flatMap((c) => Array.from({ length: upTo }, (_, i) => valueAt(c, i + 1)))));
  const x = (level) => (upTo === 1 ? 0 : ((level - 1) / (upTo - 1)) * W);
  const y = (value) => H - (value / top) * H;
  const path = (c) =>
    Array.from({ length: upTo }, (_, i) => `${i === 0 ? "M" : "L"}${x(i + 1).toFixed(1)},${y(valueAt(c, i + 1)).toFixed(1)}`).join("");
  const gridValues = [0.25, 0.5, 0.75, 1].map((part) => top * part);
  const guide = svg("line", { class: "curve-guide", x1: 0, x2: 0, y1: 0, y2: H, hidden: "" });
  const dot = svg("line", { class: "curve-dot", x1: 0, x2: 0, y1: 0, y2: 0, hidden: "" });
  const tip = h("div", { class: "curve-tip", hidden: true, role: "status" });
  const plot = svg(
    "svg",
    { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", role: "img", "aria-label": t("levelsChartLabel") },
    gridValues.map((value) => svg("line", { class: "grid", x1: 0, x2: W, y1: y(value), y2: y(value) })),
    svg("line", { class: "curve-base", x1: 0, x2: W, y1: H, y2: H }),
    standard ? svg("path", { class: "curve-line curve-standard", d: path(standard) }) : null,
    svg("path", { class: "curve-line curve-this", d: path(curve) }),
    guide,
    dot,
  );
  const area = h(
    "div",
    { class: "curve-plot" },
    plot,
    gridValues.map((value) => h("span", { class: "curve-y", style: `top:${(y(value) / H) * 100}%` }, compactNumber(value))),
    tip,
  );
  // Crosshair and tooltip for the level under the pointer.
  const point = (event) => {
    const box = plot.getBoundingClientRect();
    const share = Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1);
    const level = Math.round(share * (upTo - 1)) + 1;
    const value = valueAt(curve, level);
    for (const [element, attrs] of [
      [guide, { x1: x(level), x2: x(level) }],
      [dot, { x1: x(level), x2: x(level), y1: y(value), y2: y(value) }],
    ]) {
      Object.entries(attrs).forEach(([name, v]) => element.setAttribute(name, v));
      element.removeAttribute("hidden");
    }
    tip.textContent = t("levelsChartTip", {
      level: formatNumber(level),
      step: formatNumber(curve.steps[level - 1]),
      total: formatNumber(curve.totals[level]),
      messages: formatNumber(Math.ceil(curve.totals[level] / average)),
    });
    tip.hidden = false;
    tip.style.insetInlineStart = `${Math.min(Math.max(share * 100, 12), 88)}%`;
  };
  const leave = () => {
    guide.setAttribute("hidden", "");
    dot.setAttribute("hidden", "");
    tip.hidden = true;
  };
  area.addEventListener("pointermove", point);
  area.addEventListener("pointerdown", point);
  area.addEventListener("pointerleave", leave);
  const ticks = [...new Set([1, ...[0.25, 0.5, 0.75].map((part) => Math.round(1 + part * (upTo - 1))), upTo])];
  return h(
    "div",
    { class: "curve-chart" },
    area,
    h(
      "div",
      { class: "curve-x" },
      ticks.map((level) => h("span", { style: `inset-inline-start:${(x(level) / W) * 100}%` }, formatNumber(level))),
    ),
    standard
      ? h(
          "div",
          { class: "curve-legend" },
          h("span", {}, h("i", { class: "curve-key curve-key-this" }), t("levelsChartThis")),
          h("span", {}, h("i", { class: "curve-key curve-key-standard" }), t("levelsChartStandard")),
        )
      : null,
  );
}

// The "XP rates" and "Level curve" cards. The curve card redraws its graph,
// math and table as the settings change, using the same code as the bot.
function levelCurveCards(config) {
  const limits = XP_LIMITS;
  const xpMin = rangeInput("levelsXpMin", config.xpMin ?? 15, limits.xpPerMessage);
  const xpMax = rangeInput("levelsXpMax", config.xpMax ?? 25, limits.xpPerMessage);
  const cooldown = rangeInput("levelsCooldown", config.cooldownSeconds ?? 60, limits.cooldownSeconds);
  const ratesCard = card(
    t("levelsRatesTitle"),
    "zap",
    "blue",
    h("p", { class: "help" }, t("levelsRatesHelp")),
    h(
      "div",
      { class: "rule-body" },
      field("levelsXpMin", null, xpMin),
      field("levelsXpMax", null, xpMax),
    ),
    h("p", { class: "help" }, t("levelsXpRangeHelp", { low: limits.xpPerMessage.min, high: limits.xpPerMessage.max })),
    h("label", { class: "field" }, h("span", { class: "field-label" }, t("levelsCooldown")), cooldown,
      h("span", { class: "help" }, t("levelsCooldownHelp", { low: limits.cooldownSeconds.min, high: limits.cooldownSeconds.max }))),
  );

  const formula = h("input", {
    id: "levelsFormula",
    type: "text",
    maxlength: MAX_FORMULA_LENGTH,
    spellcheck: false,
    autocomplete: "off",
    class: "mono",
    value: config.levelFormula ?? STANDARD_FORMULA,
    "aria-describedby": "levelsFormulaStatus",
  });
  const presetOf = (text) => CURVE_PRESETS.find((preset) => preset.formula === text.trim())?.id ?? "custom";
  const preset = h(
    "select",
    { id: "levelsCurvePreset" },
    [...CURVE_PRESETS.map((item) => item.id), "custom"].map((id) =>
      h("option", { value: id, selected: id === presetOf(formula.value) }, t(`levelsCurve_${id}`)),
    ),
  );
  const presetHint = h("span", { class: "help" });
  const status = h("p", { id: "levelsFormulaStatus", class: "help", role: "status" });
  const advanced = h(
    "details",
    { class: "curve-advanced", open: presetOf(formula.value) === "custom" },
    h("summary", {}, t("levelsCurveAdvanced")),
    field("levelsFormula", "levelsFormulaHelp", formula),
    status,
    h(
      "button",
      {
        class: "ghost small",
        type: "button",
        onclick: () => {
          formula.value = STANDARD_FORMULA;
          formula.dispatchEvent(new Event("input", { bubbles: true }));
        },
      },
      t("levelsFormulaReset"),
    ),
  );

  let mode = "step";
  let upTo = 100;
  const perDay = h("input", { id: "levelsPerDay", type: "number", min: 1, max: 1440, step: 1, value: DEFAULT_MESSAGES_PER_DAY });
  const rangeSelect = h(
    "select",
    { id: "levelsChartUpTo" },
    CURVE_RANGES.map((value) => h("option", { value, selected: value === upTo }, formatNumber(value))),
  );
  const modeTabs = h(
    "div",
    { class: "segmented", role: "group", "aria-label": t("levelsCurveTitle") },
    ["step", "total"].map((value) =>
      h(
        "button",
        {
          class: "button segment",
          type: "button",
          "data-mode": value,
          "aria-pressed": String(value === mode),
          onclick: () => {
            mode = value;
            modeTabs.querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.mode === mode)));
            redraw();
          },
        },
        t(value === "step" ? "levelsChartPerLevel" : "levelsChartTotal"),
      ),
    ),
  );
  const chartSlot = h("div");
  const mathSlot = h("div", { class: "curve-math" });
  const tableSlot = h("div", { class: "table-wrap" });
  let lastGood = tryBuildCurve(formula.value) ?? standardLevelCurve;

  // Whole numbers inside the allowed range, else the default (the server says what's wrong on save).
  const rate = (input, { min, max }, fallback) => {
    const value = Number(input.value);
    return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
  };

  function redraw() {
    let curve = lastGood;
    try {
      curve = buildCurve(formula.value);
      lastGood = curve;
      const sample = Math.min(10, MAX_LEVEL);
      status.textContent = t("levelsFormulaOk", { level: sample, xp: formatNumber(curve.steps[sample - 1]) });
      status.classList.remove("error");
    } catch (error) {
      status.textContent = t("levelsFormulaBad", { error: error.message });
      status.classList.add("error");
    }
    const low = rate(xpMin, limits.xpPerMessage, 15);
    const high = Math.max(low, rate(xpMax, limits.xpPerMessage, 25));
    const seconds = rate(cooldown, limits.cooldownSeconds, 60);
    const average = (low + high) / 2;
    const daily = Math.min(Math.max(Math.round(Number(perDay.value)) || DEFAULT_MESSAGES_PER_DAY, 1), 1440);
    const isStandard = curve.formula === STANDARD_FORMULA;

    chartSlot.replaceChildren(curveChart({ curve, standard: isStandard ? null : standardLevelCurve, mode, upTo, average }));

    const example = Math.min(10, upTo);
    mathSlot.replaceChildren(
      h("h3", {}, t("levelsMathTitle")),
      h("p", {}, t("levelsMathSteps", { formula: curve.formula })),
      h("p", {}, t("levelsMathTotal", { level: example, step: formatNumber(curve.steps[example - 1]), total: formatNumber(curve.totals[example]) })),
      h("p", {}, t("levelsMathRate", {
        min: low,
        max: high,
        avg: formatNumber(average),
        seconds,
        perHour: formatNumber(Math.round((average * 3600) / seconds)),
      })),
    );

    const rows = CURVE_MILESTONES.filter((level) => level <= upTo).map((level) => {
      const messages = Math.ceil(curve.totals[level] / average);
      return h(
        "tr",
        {},
        h("td", {}, formatNumber(level)),
        h("td", {}, formatNumber(curve.steps[level - 1])),
        h("td", {}, formatNumber(curve.totals[level])),
        h("td", {}, formatNumber(messages)),
        h("td", {}, longDuration(messages * seconds * 1000)),
        h("td", {}, longDuration((messages / daily) * DAY_MS)),
      );
    });
    tableSlot.replaceChildren(
      h(
        "table",
        { class: "table curve-table" },
        h(
          "thead",
          {},
          h(
            "tr",
            {},
            ["levelsTableLevel", "levelsTableStep", "levelsTableTotal", "levelsTableMessages", "levelsTableFastest"].map((key) => h("th", {}, t(key))),
            h("th", {}, t("levelsTablePerDay", { count: formatNumber(daily) })),
          ),
        ),
        h("tbody", {}, rows),
      ),
    );
  }

  preset.addEventListener("change", () => {
    const chosen = CURVE_PRESETS.find((item) => item.id === preset.value);
    if (chosen) {
      formula.value = chosen.formula;
    } else {
      advanced.open = true;
      formula.focus();
    }
    redraw();
  });
  formula.addEventListener("input", () => {
    preset.value = presetOf(formula.value);
    preset.dispatchEvent(new Event("input"));
    redraw();
  });
  [xpMin, xpMax, cooldown, perDay].forEach((input) => input.addEventListener("input", redraw));
  rangeSelect.addEventListener("change", () => {
    upTo = Number(rangeSelect.value);
    redraw();
  });
  redraw();

  const curveCard = card(
    t("levelsCurveTitle"),
    "chart",
    "green",
    h("p", { class: "help" }, t("levelsCurveHelp")),
    h("label", { class: "field" }, h("span", { class: "field-label" }, t("levelsCurvePreset")), shortOptions(preset, presetHint), presetHint),
    advanced,
    h(
      "div",
      { class: "toolbar curve-toolbar" },
      modeTabs,
      h("span", { class: "grow" }),
      h("label", { class: "inline-field" }, h("span", { class: "muted" }, t("levelsChartUpTo")), rangeSelect),
    ),
    chartSlot,
    mathSlot,
    h("label", { class: "inline-field" }, h("span", { class: "muted" }, t("levelsPerDay")), perDay),
    tableSlot,
  );
  curveCard.classList.add("curve-card");
  return { ratesCard, curveCard };
}

async function showLevels(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const query = new URLSearchParams(location.search);
  const page = Math.max(1, Number.parseInt(query.get("page") ?? "1", 10) || 1);
  const period = leaderboardPeriods().includes(query.get("period")) ? query.get("period") : "all";
  const config = data.settings.leveling;
  const defaults = data.communityDefaults ?? {};
  // Reward roles: the bot never hands out bot roles or Administrator / Manage Server.
  const givable = data.roles
    .filter((role) => !role.managed && (BigInt(role.permissions ?? 0) & AUTOROLE_FORBIDDEN) === 0n)
    .map((role) => roleItem(role));
  const roles = data.roles.filter((role) => !role.managed).map((role) => roleItem(role, { mention: false, dot: true }));
  const channels = data.channels
    .filter((channel) => [CHANNEL.TEXT, CHANNEL.ANNOUNCEMENT, CHANNEL.FORUM, CHANNEL.VOICE, CHANNEL.CATEGORY].includes(channel.type))
    .map((channel) => channelItem(channel, data.channels));

  const channelField = field(
    "levelsChannel",
    null,
    picker({ id: "levelsChannel", options: postableChannels(data), value: config.announceChannelId, emptyLabel: t("levelsPickChannel") }),
  );
  const announce = h(
    "select",
    { id: "levelsAnnounce" },
    LEVEL_ANNOUNCE.map((mode) => h("option", { value: mode, selected: mode === config.announce }, t(`levelsAnnounce_${mode}`))),
  );
  const showChannel = () => {
    channelField.hidden = announce.value !== "channel";
  };
  announce.addEventListener("change", showChannel);
  showChannel();

  const list = h("div", { class: "reward-list" });
  const count = h("span", { class: "count-pill" });
  const empty = h("p", { class: "muted" }, t("levelsRewardsNone"));
  const update = () => {
    const rows = list.querySelectorAll(".reward-row").length;
    showLimitCount(count, "levelRewards", rows);
    empty.hidden = rows > 0;
    addButton.disabled = rows >= planLimit("levelRewards");
  };
  const remove = (row) => {
    row.remove();
    update();
    list.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const addButton = h(
    "button",
    {
      class: "primary small",
      type: "button",
      onclick: () => {
        const row = rewardRow({}, givable, remove);
        list.append(row);
        update();
        row.querySelector(".reward-level").focus();
      },
    },
    t("levelsRewardAdd"),
  );
  config.rewards.forEach((reward) => list.append(rewardRow(reward, givable, remove)));
  update();

  const toggle = (id, checked, labelKey, helpKey) =>
    h(
      "label",
      { class: "switch-card" },
      h("span", { class: "switch-text" }, h("strong", {}, t(labelKey)), h("span", { class: "help" }, t(helpKey))),
      h("span", { class: "switch" }, h("input", { id, type: "checkbox", role: "switch", checked, "aria-label": t(labelKey) })),
    );

  const boosts = editableList({
    items: config.roleMultipliers ?? [],
    max: MAX_ROLE_MULTIPLIERS,
    makeRow: (boost, removeBoost) => boostRow(boost ?? {}, roles.map((role) => ({ ...role, label: `@${role.label}` })), removeBoost),
    focus: "select",
    emptyKey: "levelsBoostsNone",
    addKey: "levelsBoostAdd",
  });

  const { ratesCard, curveCard } = levelCurveCards(config);

  const board = await leaderboardCard(guildId, page, period).catch((error) => {
    failed(error);
    return null;
  });

  const views = pageViews("levels");
  const rankLook = cardLookPicker(guildId, data, "rank");
  settingsPage({
    data,
    pageId: "levels",
    views,
    intro: t("levelsIntro"),
    cards: [
      card(
        t("levelsMaster"),
        "trophy",
        "green",
        toggle("levelsEnabled", config.enabled, "levelsMaster", "levelsMasterHelp"),
        h("p", { class: "help" }, t("levelsHowXp")),
        toggle("rankCard", data.settings.rankCard !== false, "rankCardOn", "rankCardHelp"),
        rankLook.element,
      ),
      onlyIn("advanced", ratesCard),
      onlyIn("advanced", curveCard),
      card(
        t("levelsAnnounceTitle"),
        "sparkles",
        "pink",
        h("div", { class: "rule-body" }, field("levelsAnnounce", null, announce), channelField),
        field(
          "levelsMessage",
          "levelsMessageHelp",
          messageBox("levelsMessage", config.message, defaults.levelUpMessage, MAX_LEVEL_MESSAGE_LENGTH, "levelUp", { examples: { server: data.guild.name } }),
        ),
        testRow(guildId, data, "levelUp", "testLevelUpHelp"),
      ),
      card(
        t("levelsRewardsTitle"),
        "gift",
        "amber",
        h("div", { class: "toolbar" }, h("p", { class: "help grow" }, t("levelsRewardsHelp")), count, addButton),
        empty,
        list,
        toggle("levelsStack", config.stackRewards, "levelsStack", "levelsStackHelp"),
      ),
      onlyIn("advanced", card(
        t("weeklyBoardTitle"),
        "trophy",
        "blue",
        h("p", { class: "help" }, t("weeklyBoardHelp")),
        field(
          "weeklyBoardChannel",
          null,
          picker({ id: "weeklyBoardChannelId", options: postableChannels(data), value: data.settings.weeklyBoardChannelId, emptyLabel: t("weeklyBoardOff") }),
        ),
        field(
          "weeklyBoardRole",
          "weeklyBoardRoleHelp",
          picker({ id: "weeklyBoardRoleId", options: givable, value: data.settings.weeklyBoardRoleId, emptyLabel: t("notSet") }),
        ),
      )),
      onlyIn("advanced", card(
        t("levelsExtrasTitle"),
        "mic",
        "purple",
        toggle("levelsVoice", config.voiceXp ?? false, "levelsVoice", "levelsVoiceHelp"),
        h(
          "label",
          { class: "field" },
          h("span", { class: "field-label" }, t("levelsVoiceRate")),
          rangeInput("levelsVoiceRate", config.voiceXpPerMinute ?? 10, XP_LIMITS.voiceXpPerMinute),
          h("span", { class: "help" }, t("levelsVoiceRateHelp", { low: XP_LIMITS.voiceXpPerMinute.min, high: XP_LIMITS.voiceXpPerMinute.max })),
        ),
        field(
          "levelsBooster",
          "levelsBoosterHelp",
          h("input", { id: "levelsBooster", type: "number", min: 1, max: MAX_MULTIPLIER, step: 0.1, required: true, value: config.boosterMultiplier ?? 1 }),
        ),
        h("div", { class: "toolbar" }, h("p", { class: "help grow" }, t("levelsBoostsHelp")), boosts.count, boosts.addButton),
        boosts.empty,
        boosts.list,
      )),
      onlyIn("advanced", card(
        t("levelsNoXpChannels"),
        "eyeOff",
        "gray",
        h("p", { class: "help" }, t("levelsNoXpChannelsHelp")),
        checkList({ name: "noXpChannel", items: channels, checked: config.noXpChannelIds, filterKey: "filterChannels" }),
      )),
      onlyIn("advanced", card(
        t("levelsNoXpRoles"),
        "tag",
        "purple",
        h("p", { class: "help" }, t("levelsNoXpRolesHelp")),
        checkList({ name: "noXpRole", items: roles, checked: config.noXpRoleIds, filterKey: "filterRoles" }),
      )),
    ],
    fields: {
      leveling: (form) => readLeveling(form, data.settings.leveling),
      rankCard: (form) => (form.querySelector("#rankCard").checked ? null : false),
      cardLook: rankLook.read,
      weeklyBoardChannelId: selectValue("weeklyBoardChannelId"),
      weeklyBoardRoleId: selectValue("weeklyBoardRoleId"),
    },
    after: board,
  });
}

// The parts of the country guide members read, with their size limits (as
// countries/guide.js checks them). The buttons are the bot's and can't be changed.
const GUIDE_PARTS = [
  { part: "title", max: 256, rows: 0 },
  { part: "intro", max: 1000, rows: 3 },
  { part: "stepsTitle", max: 256, rows: 0 },
  { part: "steps", max: 1000, rows: 4 },
  { part: "notesTitle", max: 256, rows: 0 },
  { part: "notes", max: 600, rows: 5 },
];
const guideInputId = (part) => `guide-${part}`;

// The guide's wording from the form: only what differs from the built-in text.
function readCountryGuide(form, defaults) {
  const guide = {};
  GUIDE_PARTS.forEach(({ part }) => {
    const text = form.querySelector(`#${guideInputId(part)}`).value.replace(/\r\n?/g, "\n").trim();
    if (text && text !== defaults[part]) {
      guide[part] = text;
    }
  });
  const color = colorNumber(form.querySelector("#guideColor").value);
  if (color !== defaults.color) {
    guide.color = color;
  }
  return Object.keys(guide).length > 0 ? guide : null;
}

// What members can pick, from the Country page's form, saved the way the
// server does (countries/options.js): only what differs from the defaults.
function readCountryRoles(form) {
  const mode = form.querySelector('input[name="placeMode"]:checked')?.value ?? "countries";
  const hidden = [...form.querySelectorAll('input[name="placeOffered"]:not(:checked)')].map((box) => box.value).sort();
  const memberRemove = form.querySelector("#placeMemberRemove").checked;
  const saved = {};
  if (mode !== "countries") saved.mode = mode;
  if (hidden.length > 0) saved.hidden = hidden;
  if (memberRemove) saved.memberRemove = true;
  return Object.keys(saved).length > 0 ? saved : null;
}

// The guide's buttons for these options, as the bot builds them
// (countryPicker.js buildGuideRows): continents in up to two rows, then
// "Type my country" (countries only), "Remove my country" and "Translate".
function countryGuideButtons(info, options) {
  const mode = options?.mode ?? "countries";
  const hidden = new Set(options?.hidden ?? []);
  const offered =
    mode === "regions"
      ? new Set(info.places.regions.filter((region) => !hidden.has(region.code)).map((region) => region.code))
      : new Set(info.places.countries.filter((country) => !hidden.has(country.code)).map((country) => country.continent));
  const continents = info.continents.filter((continent) => offered.has(continent.id)).map((continent) => ({ ...continent, primary: true }));
  const half = continents.length <= 3 ? continents.length : Math.ceil(continents.length / 2);
  const tools = [
    ...(mode === "countries" ? [{ label: info.labels.type, emoji: "🔎" }] : []),
    ...(options?.memberRemove ? [{ label: info.labels.remove[mode], emoji: "🗑️" }] : []),
    { label: info.labels.translate, emoji: "🌐" },
  ];
  return [continents.slice(0, half), continents.slice(half), tools].filter((row) => row.length > 0);
}

// The guide as members will see it, with its buttons.
function countryGuidePreview(form, data, info, isCountryChannel) {
  const options = readCountryRoles(form);
  const defaults = info.defaults[options?.mode ?? "countries"];
  const value = (part) => form.querySelector(`#${guideInputId(part)}`).value.trim() || defaults[part];
  const removeNote = options?.memberRemove ? info.removeNotes[options.mode ?? "countries"] : null;
  const notes = [value("notes"), info.fallbackNote, removeNote, isCountryChannel ? info.channelNote : null].filter(Boolean).join("\n");
  const message = embedPreview(
    {
      content: "",
      embed: {
        title: value("title"),
        url: "",
        description: value("intro"),
        color: colorNumber(form.querySelector("#guideColor").value),
        author: { name: "", icon_url: "" },
        footer: { text: "" },
        image: { url: "" },
        thumbnail: { url: "" },
        fields: [
          { name: value("stepsTitle"), value: value("steps"), inline: false },
          { name: value("notesTitle"), value: notes, inline: false },
        ],
      },
    },
    data,
  );
  message.querySelectorAll("[data-color]").forEach((element) => element.style.setProperty("--embed-color", element.dataset.color || "transparent"));
  message.querySelector(".discord-body").append(
    h(
      "div",
      { class: "discord-buttons", "aria-label": t("countryButtonsLocked") },
      countryGuideButtons(info, options).map((row) =>
        h(
          "div",
          { class: "discord-button-row" },
          row.map((button) => h("span", { class: `discord-button${button.primary ? " primary" : ""}` }, button.emoji ? h("span", { "aria-hidden": "true" }, button.emoji) : null, button.label)),
        ),
      ),
    ),
  );
  return message;
}

// The Country page's "What members pick" card: countries or regions, which
// ones are offered, and whether members may remove their own role.
function countryPlacesCard(info, saved) {
  const mode = saved?.mode ?? "countries";
  const hidden = new Set(saved?.hidden ?? []);
  const modeOption = (value) =>
    h(
      "label",
      { class: "preset-option" },
      h("input", { type: "radio", name: "placeMode", value, checked: value === mode }),
      h("span", { class: "preset-text" }, h("strong", {}, t(`placeMode_${value}`)), h("span", { class: "help" }, t(`placeModeHelp_${value}`))),
    );
  const modeGrid = h("div", { class: "preset-grid", role: "radiogroup", "aria-label": t("placeModeLabel") }, ["countries", "regions"].map(modeOption));

  const placeBox = (place) =>
    h(
      "label",
      { class: "place-option", "data-name": place.name.toLowerCase() },
      h("input", { type: "checkbox", name: "placeOffered", value: place.code, checked: !hidden.has(place.code) }),
      h("span", {}, place.name),
    );
  const search = h("input", { type: "search", placeholder: t("placeSearch"), "aria-label": t("placeSearch"), class: "place-search" });
  const count = h("p", { class: "help", "aria-live": "polite" });

  // One folding group per continent, with All and None.
  const groups = info.continents.map((continent) => {
    const boxes = info.places.countries.filter((country) => country.continent === continent.id).map(placeBox);
    const summaryCount = h("span", { class: "place-count" });
    const setAll = (checked) => {
      boxes.forEach((box) => {
        const input = box.querySelector("input");
        if (!box.hidden) input.checked = checked;
      });
      boxes[0]?.querySelector("input").dispatchEvent(new Event("change", { bubbles: true }));
    };
    const group = h(
      "details",
      { class: "place-group" },
      h("summary", {}, h("span", { "aria-hidden": "true" }, continent.emoji), h("strong", {}, continent.label), summaryCount),
      h(
        "div",
        { class: "toolbar" },
        h("button", { type: "button", class: "ghost small", onclick: () => setAll(true) }, t("placeAll")),
        h("button", { type: "button", class: "ghost small", onclick: () => setAll(false) }, t("placeNone")),
      ),
      h("div", { class: "place-grid" }, boxes),
    );
    group.update = (words) => {
      let shown = 0;
      boxes.forEach((box) => {
        box.hidden = Boolean(words) && !box.dataset.name.includes(words);
        shown += box.hidden ? 0 : 1;
      });
      const offered = boxes.filter((box) => box.querySelector("input").checked).length;
      summaryCount.textContent = t("placeOfferedCount", { offered, total: boxes.length });
      group.hidden = shown === 0;
      if (words) group.open = shown > 0;
    };
    return group;
  });
  const countriesPart = h("div", { class: "place-groups" }, search, groups);
  const regionsPart = h("div", { class: "place-grid" }, info.places.regions.map(placeBox));

  const removeSwitch = h(
    "label",
    { class: "switch-card" },
    h("span", { class: "switch-text" }, h("strong", {}, t("placeMemberRemove")), h("span", { class: "help" }, t("placeMemberRemoveHelp"))),
    h("span", { class: "switch" }, h("input", { id: "placeMemberRemove", type: "checkbox", role: "switch", checked: saved?.memberRemove === true, "aria-label": t("placeMemberRemove") })),
  );

  const element = card(
    t("placesTitle"),
    "sliders",
    "cyan",
    h("p", { class: "help" }, t("placesHelp")),
    modeGrid,
    h("h3", { class: "field-label" }, t("placesOffered")),
    count,
    countriesPart,
    regionsPart,
    removeSwitch,
  );
  const update = () => {
    const current = element.querySelector('input[name="placeMode"]:checked')?.value ?? "countries";
    countriesPart.hidden = current !== "countries";
    regionsPart.hidden = current !== "regions";
    const words = search.value.trim().toLowerCase();
    groups.forEach((group) => group.update(words));
    const part = current === "countries" ? countriesPart : regionsPart;
    const boxes = [...part.querySelectorAll('input[name="placeOffered"]')];
    count.textContent = t(current === "countries" ? "placeCountriesOffered" : "placeRegionsOffered", {
      offered: boxes.filter((box) => box.checked).length,
      total: boxes.length,
    });
  };
  search.addEventListener("input", update);
  element.addEventListener("change", update);
  update();
  return element;
}

async function showCountry(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const info = data.countryGuide;
  const guide = data.settings.countryGuide ?? {};
  const savedPlaces = data.settings.countryRoles ?? null;
  let mode = savedPlaces?.mode ?? "countries";
  const defaultsNow = () => info.defaults[mode];
  const savedColor = hexColor(guide.color ?? info.defaults.countries.color);

  const guideInputs = GUIDE_PARTS.map(({ part, max, rows }) => {
    // Filled with the text members see now, so it can be edited in place.
    const text = guide[part] ?? defaultsNow()[part];
    const attributes = { id: guideInputId(part), maxLength: max };
    const control =
      rows === 0
        ? h("input", { ...attributes, type: "text", value: text })
        : h("textarea", { ...attributes, rows: Math.max(rows, text.split("\n").length + 1), class: "autosize" }, text);
    return field(`guide_${part}`, part === "notes" ? "guide_notesHelp" : null, control);
  });
  const colorInput = h("input", { id: "guideColor", type: "color", value: savedColor, "aria-label": t("embedColor") });
  const swatches = EMBED_SWATCHES.map((swatch) => {
    const button = h("button", {
      type: "button",
      class: "swatch",
      title: swatch,
      "aria-label": swatch,
      onclick: () => {
        colorInput.value = swatch;
        colorInput.dispatchEvent(new Event("input", { bubbles: true }));
      },
    });
    button.style.setProperty("--swatch", swatch);
    return button;
  });
  const resetGuide = h(
    "button",
    {
      type: "button",
      class: "ghost small",
      onclick: () => {
        GUIDE_PARTS.forEach(({ part }) => {
          document.getElementById(guideInputId(part)).value = defaultsNow()[part];
        });
        colorInput.value = hexColor(defaultsNow().color);
        colorInput.dispatchEvent(new Event("input", { bubbles: true }));
      },
    },
    icon("refresh", "icon small"),
    h("span", {}, t("countryGuideReset")),
  );

  // Posting: where the guide goes, and where the last one is.
  const postChannel = picker({ id: "guidePostChannel", options: postableChannels(data), value: info.post?.channelId ?? data.settings.countryChannelId ?? null, emptyLabel: t("embedPickChannel") });
  const postedLine = h("p", { class: "help" });
  const showPosted = () => {
    const channel = data.channels.find((entry) => entry.id === info.post?.channelId);
    postedLine.replaceChildren(
      ...(info.post
        ? [
            t("countryGuidePostedIn", { channel: channel ? `#${channel.name}` : t("embedUnknownChannel") }),
            " ",
            h("a", { href: `https://discord.com/channels/${guildId}/${info.post.channelId}/${info.post.messageId}`, target: "_blank", rel: "noopener noreferrer" }, t("countryGuideOpen")),
          ]
        : [t("countryGuideNotPosted")]),
    );
  };
  showPosted();
  const postButton = h(
    "button",
    {
      type: "button",
      class: "primary",
      onclick: async () => {
        if (state.unsaved) {
          toast(t("countryGuideSaveFirst"), "error");
          return;
        }
        const channelId = postChannel.value;
        if (!channelId) {
          toast(t("embedPickChannel"), "error");
          return;
        }
        setBusy(postButton, true);
        try {
          const result = await api(`/api/guilds/${guildId}/country-guide`, { method: "POST", body: { channelId } });
          info.post = result.post;
          state.cache = null;
          showPosted();
          toast(t("countryGuidePosted"));
        } catch (error) {
          failed(error);
        } finally {
          setBusy(postButton, false);
        }
      },
    },
    icon("upload", "icon small"),
    h("span", {}, t("countryGuidePost")),
  );

  const preview = h("div", { class: "embed-preview" });
  const guideCard = card(
    t("countryGuideTitle"),
    "edit",
    "purple",
    h("p", { class: "help" }, t("countryGuideHelp")),
    h("div", { class: "embed-color-row" }, h("span", { class: "field-label" }, t("embedColor")), colorInput, h("div", { class: "swatches" }, swatches)),
    guideInputs,
    h("div", { class: "toolbar" }, resetGuide),
  );
  const previewCard = card(
    t("countryGuidePreview"),
    "eye",
    "green",
    preview,
    h("p", { class: "tip" }, icon("lock"), h("span", {}, t("countryButtonsLocked"))),
  );
  const postCard = card(
    t("countryGuidePostTitle"),
    "upload",
    "blue",
    h("p", { class: "help" }, t("countryGuidePostHelp")),
    field("countryGuidePostChannel", null, postChannel),
    postedLine,
    h("div", { class: "toolbar" }, postButton),
  );

  const whereCard = card(
    t("countryWhere"),
    "globe",
    "green",
    field(
      "countryChannel",
      "countryChannelHelp",
      picker({
        id: "countryChannelId",
        options: postableChannels(data),
        value: data.settings.countryChannelId,
        emptyLabel: t("anyChannel"),
      }),
    ),
    field("staffRole", "countryStaffRoleHelp", picker({ id: "countryStaffRoleId", options: roleOptions(data), value: data.settings.staffRoleId, emptyLabel: t("notSet") })),
  );
  const placesCard = countryPlacesCard(info, savedPlaces);
  // Grid areas for the page layout (style.css, "Country").
  whereCard.classList.add("country-where");
  placesCard.classList.add("country-places");
  postCard.classList.add("country-post");
  guideCard.classList.add("country-guide");
  previewCard.classList.add("country-preview");

  settingsPage({
    data,
    pageId: "country",
    intro: t("countryIntro"),
    // One grid for the whole page, so every card lines up: the long "What
    // members pick" card and the guide editor in the wide column, the short
    // channel and posting cards and the preview in the narrow one.
    cards: [
      h("div", { class: "country-layout span-all" }, whereCard, placesCard, postCard, guideCard, previewCard),
    ],
    fields: {
      countryChannelId: selectValue("countryChannelId"),
      staffRoleId: selectValue("countryStaffRoleId"),
      countryRoles: readCountryRoles,
      countryGuide: (form) => readCountryGuide(form, defaultsNow()),
    },
  });

  const form = main.querySelector("form.settings");
  const drawPreview = () => {
    // Switching between countries and regions swaps the built-in text in
    // the parts still showing it.
    const nextMode = form.querySelector('input[name="placeMode"]:checked')?.value ?? "countries";
    if (nextMode !== mode) {
      const before = info.defaults[mode];
      const after = info.defaults[nextMode];
      GUIDE_PARTS.forEach(({ part }) => {
        const input = document.getElementById(guideInputId(part));
        if (input.value.trim() === before[part] || !input.value.trim()) {
          input.value = after[part];
        }
      });
      mode = nextMode;
    }
    const countryChannelId = form.querySelector("#countryChannelId").value;
    // The guide usually goes in the /country channel.
    if (!postChannel.value && countryChannelId) {
      postChannel.value = countryChannelId;
    }
    const target = postChannel.value || info.post?.channelId;
    preview.replaceChildren(countryGuidePreview(form, data, info, Boolean(countryChannelId) && target === countryChannelId));
  };
  form.addEventListener("input", drawPreview);
  form.addEventListener("change", drawPreview);
  drawPreview();
}

// Every Discord permission by bit, for the permission groups on the
// Permissions page. Staff permissions come first, most powerful first; they
// match permissions/moderatorPermissions.js plus the voice moderation ones.
const PERMISSION_BITS = {
  0: "CreateInstantInvite", 1: "KickMembers", 2: "BanMembers", 4: "ManageChannels", 5: "ManageGuild", 6: "AddReactions",
  7: "ViewAuditLog", 8: "PrioritySpeaker", 9: "Stream", 10: "ViewChannel", 11: "SendMessages", 12: "SendTTSMessages",
  13: "ManageMessages", 14: "EmbedLinks", 15: "AttachFiles", 16: "ReadMessageHistory", 17: "MentionEveryone",
  18: "UseExternalEmojis", 19: "ViewGuildInsights", 20: "Connect", 21: "Speak", 22: "MuteMembers", 23: "DeafenMembers",
  24: "MoveMembers", 25: "UseVAD", 26: "ChangeNickname", 27: "ManageNicknames", 28: "ManageRoles", 29: "ManageWebhooks",
  30: "ManageGuildExpressions", 31: "UseApplicationCommands", 32: "RequestToSpeak", 33: "ManageEvents", 34: "ManageThreads",
  35: "CreatePublicThreads", 36: "CreatePrivateThreads", 37: "UseExternalStickers", 38: "SendMessagesInThreads",
  39: "UseEmbeddedActivities", 40: "ModerateMembers", 41: "ViewCreatorMonetizationAnalytics", 42: "UseSoundboard",
  43: "CreateGuildExpressions", 44: "CreateEvents", 45: "UseExternalSounds", 46: "SendVoiceMessages",
  48: "SetVoiceChannelStatus", 49: "SendPolls", 50: "UseExternalApps", 51: "PinMessages", 52: "BypassSlowmode",
};
const STAFF_PERMISSION_BITS = [5, 28, 4, 2, 1, 40, 13, 27, 34, 51, 29, 30, 33, 7, 17, 22, 23, 24].map(BigInt);
const permissionLabel = (bit) => (PERMISSION_BITS[bit] ? t(`permBit_${PERMISSION_BITS[bit]}`) : t("permBitUnknown", { bit: String(bit) }));

// A role's permission value split into Administrator, staff permissions and
// everyday ones (bits Discord adds later show as "Unknown permission").
function describePermissions(bits) {
  const has = (bit) => (bits & (1n << bit)) !== 0n;
  const staff = STAFF_PERMISSION_BITS.filter(has);
  const everyday = [];
  for (let bit = 0n; bits >> bit > 0n; bit += 1n) {
    if (has(bit) && bit !== ADMINISTRATOR && !STAFF_PERMISSION_BITS.includes(bit)) {
      everyday.push(bit);
    }
  }
  return { admin: has(ADMINISTRATOR), staff, everyday };
}

// How many groups show before "Show more", how many role names a closed group
// previews, and how many an open group lists before "Show all".
const GROUPS_PER_PAGE = 8;
const PREVIEW_ROLES = 6;
const OPEN_ROLES = 40;
const ROLE_GROUP_KINDS = ["admin", "power", "basic"];

// Every role, grouped by its exact permissions: roles that can do exactly the
// same things share one row, so dozens of country or color roles are one line.
// Groups are sorted Administrator, staff permissions, then everything else,
// each by its highest role. A search (role or permission names) and a filter
// narrow it down, and the list is paged so it never turns into a long scroll.
function rolesTable(data) {
  const { settings } = data;
  const usedAs = (role) =>
    [
      role.id === settings.staffRoleId ? "usedStaff" : null,
      role.id === settings.modRoleId ? "usedMod" : null,
      (settings.dashboardRoleIds ?? []).includes(role.id) ? "usedDashboard" : null,
    ].filter(Boolean);
  const nameOf = (role) => (role.emoji ? `${role.emoji} ${role.name}` : role.name);

  // data.roles is sorted highest first, so a group's first role is its highest.
  const byBits = new Map();
  for (const role of data.roles) {
    let bits;
    try {
      bits = BigInt(role.permissions ?? 0);
    } catch {
      bits = 0n;
    }
    const key = bits.toString();
    if (!byBits.has(key)) {
      const described = describePermissions(bits);
      const names = [described.admin ? t("permAdmin") : null, ...[...described.staff, ...described.everyday].map(permissionLabel)].filter(Boolean);
      byBits.set(key, {
        key,
        bits,
        ...described,
        kind: described.admin ? "admin" : described.staff.length > 0 ? "power" : "basic",
        permissionSearch: searchable(names.join(" ")),
        roles: [],
      });
    }
    const used = usedAs(role);
    byBits.get(key).roles.push({ role, used, search: searchable(nameOf(role)) });
  }
  // A stable sort, so each kind keeps Discord's order (highest role first).
  const groups = [...byBits.values()].sort((a, b) => ROLE_GROUP_KINDS.indexOf(a.kind) - ROLE_GROUP_KINDS.indexOf(b.kind));

  const roleMatchesKind = (entry, group, kind) => {
    switch (kind) {
      case "all":
        return true;
      case "bot":
        return entry.role.managed;
      case "used":
        return entry.used.length > 0;
      case "country":
        return Boolean(entry.role.country);
      default:
        return group.kind === kind;
    }
  };
  const kindsPresent = ["all", ...ROLE_GROUP_KINDS.filter((kind) => groups.some((group) => group.kind === kind))];
  for (const extra of ["bot", "used", "country"]) {
    if (groups.some((group) => group.roles.some((entry) => roleMatchesKind(entry, group, extra)))) {
      kindsPresent.push(extra);
    }
  }

  const opened = new Set();
  const allRolesShown = new Set();
  let limit = GROUPS_PER_PAGE;

  const roleChip = (entry) =>
    h(
      "span",
      { class: "role-chip" },
      roleDot(entry.role),
      h("span", {}, nameOf(entry.role)),
      entry.role.managed ? h("span", { class: "badge" }, t("roleBot")) : null,
      entry.used.map((key) => h("span", { class: "badge badge-accent" }, t(key))),
    );
  const moreChip = (count) => h("span", { class: "role-chip more" }, t("morePermissions", { count }));

  const permissionBadges = (group) => {
    if (group.admin) {
      return [h("span", { class: "badge badge-red" }, t("permAdmin"))];
    }
    const badges = group.staff.slice(0, 3).map((bit) => h("span", { class: "badge badge-amber" }, permissionLabel(bit)));
    if (group.staff.length > 3) {
      badges.push(h("span", { class: "badge badge-amber" }, t("morePermissions", { count: group.staff.length - 3 })));
    }
    if (group.everyday.length > 0) {
      badges.push(h("span", { class: "muted perm-group-everyday" }, t("permGroupEverydayCount", { count: group.everyday.length })));
    } else if (group.staff.length === 0) {
      badges.push(h("span", { class: "muted perm-group-everyday" }, t("permGroupNone")));
    }
    return badges;
  };

  const groupRow = (group, roles) => {
    const filtered = roles.length < group.roles.length;
    const preview = roles.slice(0, PREVIEW_ROLES).map(roleChip);
    const body = h("div", { class: "perm-group-body" });
    const details = h(
      "details",
      { class: `perm-group kind-${group.kind}`, open: opened.has(group.key) },
      h(
        "summary",
        {},
        h(
          "span",
          { class: "perm-group-head" },
          h("span", { class: "badges" }, permissionBadges(group)),
          h(
            "span",
            { class: "count-pill", title: t("permGroupRolesIn") },
            filtered ? t("rolesShown", { shown: roles.length, total: group.roles.length }) : t("permGroupRoleCount", { count: group.roles.length }),
          ),
        ),
        h("span", { class: "role-chips perm-group-preview" }, preview, roles.length > PREVIEW_ROLES ? moreChip(roles.length - PREVIEW_ROLES) : null),
      ),
      body,
    );
    const drawBody = () => {
      const showAll = allRolesShown.has(group.key) || roles.length <= OPEN_ROLES;
      const permissionList = (titleKey, bits, tone) =>
        bits.length > 0
          ? h(
              "div",
              { class: "perm-group-list" },
              h("h4", {}, t(titleKey)),
              h("div", { class: "badges" }, bits.map((bit) => h("span", { class: `badge ${tone}` }, permissionLabel(bit)))),
            )
          : null;
      body.replaceChildren(
        h("h4", {}, t("permGroupRolesIn")),
        h(
          "div",
          { class: "role-chips" },
          (showAll ? roles : roles.slice(0, OPEN_ROLES)).map(roleChip),
          showAll
            ? null
            : h(
                "button",
                {
                  type: "button",
                  class: "button ghost small",
                  onclick: () => {
                    allRolesShown.add(group.key);
                    drawBody();
                  },
                },
                t("permGroupShowAllRoles", { count: roles.length }),
              ),
        ),
        group.admin
          ? h("p", { class: "tip" }, icon("shield"), h("span", {}, t("permGroupAdminNote")))
          : h(
              "div",
              { class: "perm-group-lists" },
              permissionList("permGroupStaffPermissions", group.staff, "badge-amber"),
              permissionList("permGroupEverydayPermissions", group.everyday, ""),
              group.staff.length === 0 && group.everyday.length === 0 ? h("p", { class: "muted" }, t("permGroupNoneHelp")) : null,
            ),
      );
    };
    details.addEventListener("toggle", () => {
      if (details.open) {
        opened.add(group.key);
        if (body.childElementCount === 0) {
          drawBody();
        }
      } else {
        opened.delete(group.key);
      }
    });
    if (details.open) {
      drawBody();
    }
    return details;
  };

  const list = h("div", { class: "perm-groups" });
  const summary = h("span", { class: "count-pill" });
  const search = h("input", { type: "search", class: "grow", placeholder: t("filterRolesOrPermissions"), "aria-label": t("filterRolesOrPermissions") });
  const kind = h("select", { "aria-label": t("roleKind"), class: "auto" }, kindsPresent.map((value) => h("option", { value }, t(`roleKind_${value}`))));

  const draw = () => {
    const words = searchWords(search.value);
    const matches = [];
    for (const group of groups) {
      // Words can be role or permission names: "mod ban" finds Moderator roles that can ban.
      const roles = group.roles.filter(
        (entry) => roleMatchesKind(entry, group, kind.value) && matchesWords(`${entry.search} ${group.permissionSearch}`, words),
      );
      if (roles.length > 0) {
        matches.push({ group, roles });
      }
    }
    const shownRoles = matches.reduce((sum, match) => sum + match.roles.length, 0);
    summary.textContent = t("permGroupSummary", { roles: shownRoles, groups: matches.length });

    const children = [];
    let section = null;
    for (const { group, roles } of matches.slice(0, limit)) {
      if (group.kind !== section) {
        section = group.kind;
        const inSection = matches.filter((match) => match.group.kind === section);
        children.push(h("h3", { class: "perm-group-section" }, t(`roleKind_${section}`), h("span", { class: "muted" }, ` · ${inSection.length}`)));
      }
      children.push(groupRow(group, roles));
    }
    if (matches.length === 0) {
      children.push(h("p", { class: "muted empty" }, t("nothingMatches")));
    }
    const left = matches.length - limit;
    if (left > 0) {
      children.push(
        h(
          "div",
          { class: "perm-group-more" },
          h(
            "button",
            {
              type: "button",
              class: "button ghost small",
              onclick: () => {
                limit += GROUPS_PER_PAGE;
                draw();
              },
            },
            t("permGroupShowMore", { count: Math.min(left, GROUPS_PER_PAGE) }),
          ),
          h("span", { class: "muted" }, t("rolesShown", { shown: limit, total: matches.length })),
        ),
      );
    }
    list.replaceChildren(...children);
  };
  const refilter = () => {
    limit = GROUPS_PER_PAGE;
    draw();
  };
  search.addEventListener("input", refilter);
  filterKeys(search, refilter);
  kind.addEventListener("change", refilter);
  draw();

  return card(
    t("allRoles"),
    "tag",
    "blue",
    h("p", { class: "help" }, t("allRolesHelp")),
    h("div", { class: "toolbar" }, search, kind, summary),
    list,
  );
}

// --- Permissions -------------------------------------------------------------------

const PRESETS = ["adminsOnly", "oneTeam", "twoTeams"];
const PRESET_ROLES = { adminsOnly: [], oneTeam: ["moderator"], twoTeams: ["moderator", "helper"] };
const RECOMMENDED_PRESET = "oneTeam";
// The commands helpers get in the two-team setup (permissions/presets.js).
const HELPER_COMMANDS = ["case", "modlogs", "note", "purge", "slowmode", "timeout", "untimeout", "warn"];
// Discord permission bits, for "Needs Ban Members" on commands.
const PERMISSION_NAMES = [
  { key: "permAdmin", bit: ADMINISTRATOR },
  ...PERMISSIONS,
  { key: "permManageNicknames", bit: 27n },
];
const COMMANDS_WITH_OWN_ROLE = { "country-staff": "staff" };
// The commands the mod role can use (they check it besides Discord's permission).
const MODERATION_COMMANDS = ["ban", "unban", "kick", "softban", "timeout", "untimeout", "warn", "note", "purge", "case", "modlogs", "lock", "unlock", "slowmode", "role", "nick", "quarantine", "temprole", "giveaway", "tags"];

// "/ban", or "Report message" for a right-click app (their names have capitals or spaces).
const commandLabel = (name) => (/^[a-z0-9_-]+$/.test(name) ? `/${name}` : name);

const permissionName = (bits) => {
  const value = BigInt(bits);
  const names = PERMISSION_NAMES.filter((entry) => (value & (1n << entry.bit)) !== 0n).map((entry) => t(entry.key));
  return names.join(", ");
};
const roleName = (data, id) => {
  const role = data.roles.find((entry) => entry.id === id);
  return role ? `@${role.name}` : t("unknownOption", { id });
};
const channelName = (data, id) => {
  const channel = data.channels.find((entry) => entry.id === id);
  return channel ? channelLabel(channel, data.channels) : t("unknownOption", { id });
};
const presetName = (preset) => t(preset ? `permPreset_${preset}` : "permPresetNone");

function emptyRule() {
  return { disabled: false, roleIds: [], blockedRoleIds: [], channelIds: [] };
}

// The rules without empty ones, or null, the way the server saves them.
function cleanRules(rules) {
  const kept = Object.entries(rules).filter(
    ([, rule]) => rule.disabled || rule.roleIds.length > 0 || rule.blockedRoleIds.length > 0 || rule.channelIds.length > 0,
  );
  return kept.length > 0 ? Object.fromEntries(kept.map(([name, rule]) => [name, { ...rule }])) : null;
}

// A saved setting, in words, for the "what will change" list.
function describePermissionSetting(setting, value, data) {
  if (value === null || value === undefined || (Array.isArray(value) && value.length === 0)) {
    return t("permValueNone");
  }
  switch (setting) {
    case "modRoleId":
    case "staffRoleId":
      return roleName(data, value);
    case "dashboardRoleIds":
      return inRoleOrder(value, data.roles).map((id) => roleName(data, id)).join(", ");
    case "permissionPreset":
      return presetName(value);
    case "commandRules": {
      const given = Object.entries(value).filter(([, rule]) => rule.roleIds.length > 0);
      return given.length > 0
        ? given.map(([name, rule]) => `/${name}: ${inRoleOrder(rule.roleIds, data.roles).map((id) => roleName(data, id)).join(", ")}`).join(" · ")
        : t("permValueNoGrants");
    }
    default:
      return String(value);
  }
}

// The two tabs at the top of the page.
function permissionTabs(guildId, current) {
  return h(
    "div",
    { class: "segmented perm-tabs", role: "tablist", "aria-label": t("permTabs") },
    ["simple", "advanced"].map((tab) =>
      h(
        "a",
        {
          class: "button segment",
          role: "tab",
          href: `/g/${guildId}/access${tab === "simple" ? "" : `?tab=${tab}`}`,
          "aria-selected": String(tab === current),
          "aria-pressed": String(tab === current),
        },
        icon(tab === "simple" ? "sparkles" : "sliders", "icon small"),
        t(`permTab_${tab}`),
      ),
    ),
  );
}

const lockedTip = (data) =>
  data.canManagePermissions ? null : h("p", { class: "tip" }, icon("lock"), h("span", {}, t("permOwnerOnly")));

// Which commands a role needs added under Integrations so Discord shows them.
function nativeHint(data, preset, roles) {
  const needsPermission = (name) => data.commands.some((command) => command.name === name && command.roleMode === "grant");
  const moderation = data.commands.filter((command) => command.roleMode === "grant" && MODERATION_COMMANDS.includes(command.name)).map((command) => command.name);
  const rows = [];
  if (roles.moderator && preset !== "adminsOnly") {
    rows.push([roles.moderator, moderation]);
  }
  if (roles.helper && preset === "twoTeams") {
    rows.push([roles.helper, HELPER_COMMANDS.filter(needsPermission)]);
  }
  return card(
    t("permNativeTitle"),
    "eye",
    "blue",
    h("p", { class: "help" }, t("permNativeHelp")),
    rows.length > 0
      ? h(
          "ul",
          { class: "change-list" },
          rows.map(([roleId, names]) =>
            h("li", {}, h("strong", {}, roleName(data, roleId)), h("span", { class: "command-chips" }, names.map((name) => h("code", {}, commandLabel(name))))),
          ),
        )
      : null,
  );
}

function showSimplePermissions(data) {
  const guildId = data.guild.id;
  const settings = data.settings;
  const roles = roleOptions(data).filter((option) => !data.roles.find((role) => role.id === option.id)?.managed);
  let preset = PRESETS.includes(settings.permissionPreset) ? settings.permissionPreset : RECOMMENDED_PRESET;
  const chosen = { moderator: settings.modRoleId ?? "", helper: settings.permissionPreset === "twoTeams" ? (settings.staffRoleId ?? "") : "" };

  const moderatorPicker = picker({ id: "permModerator", options: roles, value: chosen.moderator, emptyLabel: t("permPickRole") });
  const helperPicker = picker({ id: "permHelper", options: roles, value: chosen.helper, emptyLabel: t("permPickRole") });
  const moderatorField = field("permRole_moderator", "permRoleHelp_moderator", moderatorPicker);
  const helperField = field("permRole_helper", "permRoleHelp_helper", helperPicker);
  const review = h("div", { class: "perm-review", hidden: true });
  const hint = h("div");
  const previewButton = h("button", { class: "primary", type: "button" }, icon("eye", "icon small"), t("permPreview"));

  const update = () => {
    chosen.moderator = moderatorPicker.value;
    chosen.helper = helperPicker.value;
    moderatorField.hidden = !PRESET_ROLES[preset].includes("moderator");
    helperField.hidden = !PRESET_ROLES[preset].includes("helper");
    review.hidden = true;
    hint.replaceChildren(nativeHint(data, preset, chosen));
  };

  const options = PRESETS.map((value) =>
    h(
      "label",
      { class: "preset-option" },
      h("input", { type: "radio", name: "preset", value, checked: value === preset }),
      h(
        "span",
        { class: "preset-text" },
        h("strong", {}, t(`permPreset_${value}`), value === RECOMMENDED_PRESET ? h("span", { class: "badge badge-green" }, t("permRecommended")) : null),
        h("span", { class: "help" }, t(`permPresetHelp_${value}`)),
        h("ul", { class: "preset-points" }, [1, 2, 3].map((index) => h("li", {}, t(`permPresetPoint_${value}_${index}`)))),
      ),
    ),
  );
  const optionGrid = h("div", { class: "preset-grid", role: "radiogroup", "aria-label": t("permChoose") }, options);
  optionGrid.addEventListener("change", (event) => {
    if (event.target.name === "preset") {
      preset = event.target.value;
      update();
    }
  });
  moderatorPicker.addEventListener("change", update);
  helperPicker.addEventListener("change", update);

  const body = () => ({ preset, roles: Object.fromEntries(PRESET_ROLES[preset].map((kind) => [kind, chosen[kind] || null])) });

  function showPlan(plan) {
    if (plan.changes.length === 0) {
      review.replaceChildren(h("p", { class: "muted" }, t("permNothingToChange")));
      review.hidden = false;
      return;
    }
    const apply = h("button", { class: "primary", type: "button" }, icon("check", "icon small"), t("permApply"));
    apply.addEventListener("click", async () => {
      setBusy(apply, true);
      try {
        await api(`/api/guilds/${guildId}/permissions/preset`, { method: "POST", body: { ...body(), dryRun: false } });
        toast(t("permApplied"));
        state.cache = null;
        route();
      } catch (error) {
        failed(error);
        setBusy(apply, false);
      }
    });
    review.replaceChildren(
      h("h3", {}, t("permPreviewTitle")),
      h(
        "ul",
        { class: "change-list" },
        plan.changes.map((change) =>
          h(
            "li",
            {},
            h("strong", {}, t(`permSetting_${change.setting}`)),
            h(
              "span",
              { class: "change-values" },
              h("span", { class: "muted" }, describePermissionSetting(change.setting, change.before, data)),
              h("span", { "aria-hidden": "true" }, " → "),
              h("span", {}, describePermissionSetting(change.setting, change.after, data)),
            ),
          ),
        ),
      ),
      h("div", { class: "toolbar" }, h("span", { class: "grow" }), apply),
    );
    review.hidden = false;
  }

  previewButton.addEventListener("click", async () => {
    setBusy(previewButton, true);
    try {
      showPlan(await api(`/api/guilds/${guildId}/permissions/preset`, { method: "POST", body: body() }));
    } catch (error) {
      failed(error);
    } finally {
      setBusy(previewButton, false);
      previewButton.disabled = !data.canManagePermissions;
    }
  });

  const current = settings.permissionPreset;
  const currentCard = card(
    t("permCurrent"),
    "key",
    "purple",
    h(
      "div",
      { class: "perm-current" },
      h("span", { class: `badge ${current ? "badge-accent" : ""}` }, presetName(current)),
      h("p", { class: "help" }, t(current ? (current === "custom" ? "permCurrentHelp_custom" : `permPresetHelp_${current}`) : "permCurrentHelp_none")),
      settings.nativePermissions === false ? h("p", { class: "tip" }, icon("lock"), h("span", {}, t("permNativeOffSimple"))) : null,
    ),
  );
  const chooseCard = card(
    t("permChoose"),
    "sparkles",
    "green",
    lockedTip(data),
    h("p", { class: "help" }, t("permChooseHelp")),
    optionGrid,
    h("div", { class: "perm-roles" }, moderatorField, helperField),
    h("div", { class: "toolbar" }, h("span", { class: "grow" }), previewButton),
    review,
  );
  if (!data.canManagePermissions) {
    chooseCard.querySelectorAll("input, select, button").forEach((control) => {
      control.disabled = true;
    });
  }
  update();
  show(
    guildLayout(
      data,
      "access",
      pageHero("access", t("accessIntro"), data, permissionTabs(guildId, "simple")),
      currentCard,
      chooseCard,
      hint,
      rolesTable(data),
    ),
  );
}

// One command in the Advanced tab: a summary line, and its rule's controls
// (made when it's first opened, since most are never opened).
function commandRuleRow(command, rules, data, roleItems, channelItems) {
  const rule = () => rules[command.name] ?? emptyRule();
  const badges = h("span", { class: "badges" });
  const drawBadges = () => {
    const current = rule();
    const permission = BigInt(command.permission);
    badges.replaceChildren(
      ...[
        permission === 0n ? h("span", { class: "badge" }, t("permEveryone")) : h("span", { class: "badge badge-amber" }, t("permNeeds", { permission: permissionName(permission) })),
        current.disabled ? h("span", { class: "badge badge-red" }, t("permRuleOffBadge")) : null,
        current.roleIds.length > 0 ? h("span", { class: "badge badge-accent" }, t(command.roleMode === "restrict" ? "permRuleOnlyBadge" : "permRuleRolesBadge", { count: current.roleIds.length })) : null,
        current.blockedRoleIds.length > 0 ? h("span", { class: "badge badge-pink" }, t("permRuleBlockedBadge", { count: current.blockedRoleIds.length })) : null,
        current.channelIds.length > 0 ? h("span", { class: "badge badge-cyan" }, t("permRuleChannelsBadge", { count: current.channelIds.length })) : null,
      ].filter(Boolean),
    );
  };
  const body = h("div", { class: "command-rule-body" });
  const details = h(
    "details",
    { class: "command-rule", "data-name": command.name },
    h("summary", {}, h("code", { class: "command-name" }, commandLabel(command.name)), badges),
    body,
  );

  const listOf = (name) => [...body.querySelectorAll(`input[name="${name}"]:checked`)].map((box) => box.value);
  const read = () => {
    const next = {
      disabled: !body.querySelector('input[name="ruleOn"]').checked,
      roleIds: command.roleMode === "none" ? [] : listOf(`ruleRoles-${command.name}`),
      blockedRoleIds: listOf(`ruleBlocked-${command.name}`),
      channelIds: listOf(`ruleChannels-${command.name}`),
    };
    rules[command.name] = next;
    drawBadges();
  };

  function build() {
    const current = rule();
    const own = COMMANDS_WITH_OWN_ROLE[command.name];
    const rolesPart =
      command.roleMode === "none"
        ? h("p", { class: "tip" }, icon("lock"), h("span", {}, t(own ? `permRuleNoRoles_${own}` : "permRuleNoRoles_admin")))
        : h(
            "div",
            { class: "field" },
            h("span", { class: "field-label" }, t(command.roleMode === "restrict" ? "permRuleRestrict" : "permRuleGrant")),
            h("span", { class: "help" }, command.roleMode === "restrict" ? t("permRuleRestrictHelp") : t("permRuleGrantHelp", { permission: permissionName(command.permission) })),
            checkList({ name: `ruleRoles-${command.name}`, items: roleItems(), checked: current.roleIds, filterKey: "filterRoles" }),
          );
    body.replaceChildren(
      h(
        "label",
        { class: "switch-card" },
        h("span", { class: "switch-text" }, h("strong", {}, t("permRuleOn")), h("span", { class: "help" }, t("permRuleOnHelp"))),
        h("span", { class: "switch" }, h("input", { type: "checkbox", name: "ruleOn", role: "switch", checked: !current.disabled, "aria-label": t("permRuleOn") })),
      ),
      rolesPart,
      h(
        "div",
        { class: "field" },
        h("span", { class: "field-label" }, t("permRuleBlocked")),
        h("span", { class: "help" }, t("permRuleBlockedHelp")),
        checkList({ name: `ruleBlocked-${command.name}`, items: roleItems(), checked: current.blockedRoleIds, filterKey: "filterRoles" }),
      ),
      h(
        "div",
        { class: "field" },
        h("span", { class: "field-label" }, t("permRuleChannels")),
        h("span", { class: "help" }, t("permRuleChannelsHelp")),
        checkList({ name: `ruleChannels-${command.name}`, items: channelItems, checked: current.channelIds, filterKey: "filterChannels" }),
      ),
    );
    if (!data.canManagePermissions) {
      body.querySelectorAll("input").forEach((control) => {
        if (control.type !== "search") {
          control.disabled = true;
        }
      });
    }
  }

  details.addEventListener("toggle", () => {
    if (details.open && body.childElementCount === 0) {
      build();
    }
  });
  // Runs before the form's own change handler, so the save bar sees the new rule.
  body.addEventListener("change", (event) => {
    if (event.target.type !== "search") {
      read();
    }
  });
  drawBadges();
  return details;
}

function showAdvancedPermissions(data) {
  const guildId = data.guild.id;
  const settings = data.settings;
  const roles = roleOptions(data);
  const rolePicker = (key) => picker({ id: key, options: roles, value: settings[key], emptyLabel: t("notSet") });
  // Made fresh for each list, since a dot element can only be in one place.
  const roleItems = () => data.roles.filter((role) => !role.managed).map((role) => roleItem(role, { mention: false, dot: true }));
  const channelItems = data.channels
    .filter((channel) => [CHANNEL.TEXT, CHANNEL.ANNOUNCEMENT, CHANNEL.FORUM, CHANNEL.VOICE, CHANNEL.CATEGORY].includes(channel.type))
    .map((channel) => channelItem(channel, data.channels));

  // The rules being edited, by command name.
  const rules = Object.fromEntries(
    Object.entries(settings.commandRules ?? {}).map(([name, rule]) => [name, { ...emptyRule(), ...rule }]),
  );
  const rows = data.commands.map((command) => commandRuleRow(command, rules, data, roleItems, channelItems));
  const empty = h("p", { class: "muted empty", hidden: true }, t("nothingMatches"));
  const filter = h("input", { type: "search", class: "grow", placeholder: t("filterCommands"), "aria-label": t("filterCommands") });
  const onlyRules = h("input", { type: "checkbox" });
  const filterRows = () => {
    const text = filter.value.trim().toLowerCase().replace(/^\//, "");
    let shown = 0;
    rows.forEach((row) => {
      row.hidden = (text !== "" && !row.dataset.name.includes(text)) || (onlyRules.checked && !rules[row.dataset.name]);
      shown += row.hidden ? 0 : 1;
    });
    empty.hidden = shown > 0;
  };
  filter.addEventListener("input", filterRows);
  onlyRules.addEventListener("change", (event) => {
    event.stopPropagation();
    filterRows();
  });

  // Whether Discord permissions alone let members use commands (on unless saved as false).
  const nativeBox = h("input", { type: "checkbox", name: "nativePermissions", role: "switch", checked: settings.nativePermissions !== false, disabled: !data.canManagePermissions, "aria-label": t("permNative") });
  const nativeSwitch = h(
    "label",
    { class: "switch-card" },
    h("span", { class: "switch-text" }, h("strong", {}, t("permNative")), h("span", { class: "help" }, t("permNativeCountHelp"))),
    h("span", { class: "switch" }, nativeBox),
  );
  const nativeWarning = h("p", { class: "tip" }, icon("alert"), h("span", {}, t("permNativeOffTip")));
  const drawNative = () => {
    nativeWarning.hidden = nativeBox.checked;
  };
  nativeBox.addEventListener("change", drawNative);
  drawNative();

  const commandsCard = card(
    t("permCommands"),
    "zap",
    "amber",
    lockedTip(data),
    h("p", { class: "help" }, t("permCommandsHelp")),
    h("p", { class: "tip" }, icon("alert"), h("span", {}, t("permCommandsNative"))),
    h("div", { class: "toolbar" }, filter, h("label", { class: "switch" }, onlyRules, h("span", {}, t("permOnlyWithRules")))),
    h("div", { class: "command-rules" }, rows, empty),
  );
  settingsPage({
    data,
    pageId: "access",
    intro: t("accessIntro"),
    heroExtra: () => permissionTabs(guildId, "advanced"),
    cards: [
      card(
        t("permRolesTitle"),
        "shield",
        "red",
        lockedTip(data),
        nativeSwitch,
        nativeWarning,
        field("modRole", "modRoleHelp", rolePicker("modRoleId")),
        field("staffRole", "staffRoleHelp", rolePicker("staffRoleId")),
        h("div", { class: "field" }, h("span", { class: "field-label" }, t("dashboardAccess")), h("span", { class: "help" }, t("dashboardAccessHelp")), checkList({ name: "dashboardRole", items: roleItems(), checked: settings.dashboardRoleIds ?? [], filterKey: "filterRoles" })),
      ),
      commandsCard,
    ],
    fields: {
      nativePermissions: (form) => (form.querySelector('input[name="nativePermissions"]').checked ? null : false),
      modRoleId: selectValue("modRoleId"),
      staffRoleId: selectValue("staffRoleId"),
      dashboardRoleIds: checkedList("dashboardRole"),
      commandRules: () => cleanRules(rules),
    },
  });
}

async function showAccess(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const query = new URLSearchParams(location.search);
  if (query.get("tab") === "advanced") {
    showAdvancedPermissions(data);
  } else {
    showSimplePermissions(data);
  }
}

// --- Overview ----------------------------------------------------------------

// Just back from adding the bot (GET /invite ends at /g/<id>?added=1): Discord
// can take a moment to list the new server, so its page gets a second and a
// third try before saying it isn't there.
async function loadOverview(guildId, tries) {
  const load = () => Promise.all([loadGuild(guildId), api(`/api/guilds/${guildId}/stats?tz=${new Date().getTimezoneOffset()}`)]);
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await load();
    } catch (error) {
      const notThereYet = error instanceof ApiError && (error.status === 403 || error.status === 404);
      if (!notThereYet || attempt >= tries) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

async function showOverview(guildId) {
  const justAdded = new URLSearchParams(location.search).get("added") === "1";
  const [data, stats] = await loadOverview(guildId, justAdded ? 3 : 1);
  if (justAdded) {
    history.replaceState(null, "", `/g/${guildId}`);
    state.lastUrl = currentUrl();
  }
  const { guild } = data;
  const casesLink = (params = {}) => {
    const query = new URLSearchParams(params);
    return `/g/${guildId}/cases${query.size > 0 ? `?${query}` : ""}`;
  };

  const total = Object.values(stats.caseCounts).reduce((sum, count) => sum + count, 0);
  const casesSince = (firstDay) =>
    stats.perDay.filter((entry) => entry.day >= firstDay).reduce((sum, entry) => sum + entry.total, 0);
  const tiles = h(
    "div",
    { class: "stats dev-stats" },
    tile(
      "users",
      "blue",
      guild.memberCount === null ? "—" : formatNumber(guild.memberCount),
      t("statMembers"),
      guild.onlineCount === null ? null : t("onlineCount", { count: formatNumber(guild.onlineCount) }),
    ),
    tile("folder", "pink", formatNumber(total), t("statCases"), null, casesLink()),
    tile("calendar", "amber", formatNumber(casesSince(stats.days - 7)), t("statWeek")),
    tile("calendar", "green", formatNumber(casesSince(0)), t("statMonth")),
    tile("clock", "red", formatNumber(stats.runningTempBans), t("statTempBans"), null, casesLink({ action: "ban" })),
  );

  // Cases per day, stacked by action. The legend chips show or hide actions.
  const hiddenActions = new Set();
  const chartBox = h("div", { class: "chart" });
  const drawChart = () => {
    const days = Array.from({ length: stats.days }, () => ({}));
    stats.perDay.forEach(({ day, action, total: count }) => {
      if (!hiddenActions.has(action) && days[day]) {
        days[day][action] = count;
      }
    });
    const totals = days.map((day) => Object.values(day).reduce((sum, count) => sum + count, 0));
    const max = Math.max(1, ...totals);
    const width = 10;
    const height = 100;
    const bars = days.map((day, index) => {
      let y = height;
      const actions = CASE_ACTIONS.filter((action) => day[action]);
      const segments = actions.map((action) => {
        const size = (day[action] / max) * (height - 4);
        y -= size;
        return svg("rect", {
          x: index * width + 1.5,
          y: y.toFixed(2),
          width: width - 3,
          height: size.toFixed(2),
          rx: 1.5,
          class: `seg act-${action}`,
        });
      });
      const summary =
        totals[index] === 0
          ? t("chartNoCases")
          : actions.map((action) => `${t(`action_${action}`)}: ${day[action]}`).join(", ");
      return svg(
        "g",
        { class: "bar" },
        svg("title", {}, `${formatDay(stats.dayStarts[index])} · ${summary}`),
        svg("rect", { x: index * width, y: 0, width, height, class: "bar-hit" }),
        segments,
      );
    });
    const grid = [0.25, 0.5, 0.75].map((fraction) =>
      svg("line", { x1: 0, x2: stats.days * width, y1: height * fraction, y2: height * fraction, class: "grid" }),
    );
    chartBox.replaceChildren(
      h("span", { class: "chart-max" }, formatNumber(max)),
      svg(
        "svg",
        { viewBox: `0 0 ${stats.days * width} ${height}`, preserveAspectRatio: "none", role: "img", "aria-label": t("chartTitle") },
        grid,
        bars,
      ),
      h(
        "div",
        { class: "chart-axis" },
        h("span", {}, formatDay(stats.dayStarts[0])),
        h("span", {}, formatDay(stats.dayStarts[Math.floor(stats.days / 2)])),
        h("span", {}, t("today")),
      ),
    );
  };
  const chartActions = CASE_ACTIONS.filter((action) => stats.perDay.some((entry) => entry.action === action));
  const legend = h(
    "div",
    { class: "legend" },
    chartActions.map((action) =>
      h(
        "button",
        {
          type: "button",
          class: `legend-chip act-${action}`,
          "aria-pressed": "true",
          onclick: (event) => {
            const wasHidden = hiddenActions.has(action);
            if (wasHidden) {
              hiddenActions.delete(action);
            } else {
              hiddenActions.add(action);
            }
            event.currentTarget.setAttribute("aria-pressed", String(wasHidden));
            drawChart();
          },
        },
        h("span", { class: "legend-dot" }),
        t(`action_${action}`),
      ),
    ),
  );
  drawChart();

  // All-time cases per action.
  const maxCount = Math.max(1, ...Object.values(stats.caseCounts));
  const breakdown = CASE_ACTIONS.filter((action) => stats.caseCounts[action]).map((action) =>
    h(
      "a",
      { class: "meter-row", href: casesLink({ action }) },
      h("span", { class: "meter-label" }, t(`action_${action}`)),
      h("span", { class: "meter" }, fillBar(`meter-fill act-${action}`, stats.caseCounts[action] / maxCount)),
      h("span", { class: "meter-value" }, formatNumber(stats.caseCounts[action])),
    ),
  );

  const leaderboard = (people, param) =>
    people.length === 0
      ? h("p", { class: "muted empty" }, t("nothingYet"))
      : h(
          "ol",
          { class: "leaders" },
          people.map((somebody, index) =>
            h(
              "li",
              {},
              h(
                "a",
                { href: param === "user" ? memberLink(guildId, somebody.id) : casesLink({ [param]: somebody.id }) },
                h("span", { class: `rank rank-${index + 1}` }, String(index + 1)),
                h("span", { class: "leader-name" }, somebody.tag ?? somebody.id),
                h("span", { class: "count-pill" }, formatNumber(somebody.total)),
              ),
            ),
          ),
        );

  // Each latest case is a link that opens it on the Cases page.
  const recent =
    stats.recent.length === 0
      ? h("p", { class: "muted empty" }, t("noCases"))
      : h(
          "ul",
          { class: "recent recent-links" },
          stats.recent.map((entry) =>
            h(
              "li",
              {},
              h(
                "a",
                {
                  class: "recent-link",
                  href: caseLink(guildId, entry.number),
                  "aria-label": `${t("caseOpen", { number: entry.number })}: ${actionLabel(entry)}, ${entry.userTag ?? entry.userId}`,
                },
                actionPill(entry),
                h(
                  "span",
                  { class: "recent-text" },
                  h("strong", {}, entry.userTag ?? entry.userId),
                  h("span", { class: "muted" }, entry.reason ?? t("noReason")),
                ),
                h(
                  "span",
                  { class: "muted recent-date" },
                  h("span", { class: "recent-number" }, `#${entry.number}`),
                  h("time", { datetime: new Date(entry.createdAt).toISOString(), title: formatDate(entry.createdAt) }, formatDay(entry.createdAt)),
                ),
                icon("chevronRight", "icon small recent-chevron"),
              ),
            ),
          ),
        );

  const manage = canManageGuild(data);
  const commandsCard = stats.commandUsage ? commandUsageCard(stats.commandUsage) : null;
  // Fixed places rather than auto-fill, so each row's cards are about as tall
  // as each other: the latest cases next to the top commands, then the three
  // short lists. Without the commands (dashboard-role viewers) the latest
  // cases take the whole first row.
  const placed = (area, element) => {
    element.classList.add(`ol-${area}`);
    return element;
  };
  const lists = h(
    "div",
    { class: "overview-lists-frame" },
    h(
      "div",
      { class: `overview-lists${commandsCard ? " has-commands" : ""}` },
      placed("recent", card(t("recentCases"), "clock", "blue", recent, h("a", { class: "button ghost small", href: casesLink() }, t("allCases")))),
      commandsCard ? placed("commands", commandsCard) : null,
      placed(
        "actions",
        card(
          t("byAction"),
          "barChart",
          "amber",
          breakdown.length > 0 ? h("div", { class: "meters aligned" }, breakdown) : h("p", { class: "muted empty" }, t("nothingYet")),
        ),
      ),
      placed("mods", card(t("topModerators"), "trophy", "green", leaderboard(stats.topModerators, "moderator"), h("a", { class: "card-more", href: staffStatsUrl(guildId) }, t("staffSeeAll"), icon("chevronRight", "icon small")))),
      placed("members", card(t("topMembers"), "alert", "red", leaderboard(stats.topMembers, "user"))),
    ),
  );

  show(
    guildLayout(
      data,
      "overview",
      proHero(
        hero(t("overviewTitle", { name: guild.name }), t(manage ? "overviewIntro" : "overviewIntroCases"), "blue", {
          lead: guildIcon(guild, "lg"),
          banner: bannerFor(guild.id),
          extra: guildPlan() === Plan.PRO ? h("span", { class: "pro-hero-mark", title: t("planProTitle") }, butterfly("pro-fly"), proBadge()) : null,
        }),
      ),
      // Fresh from Add to Discord: a welcome and the setup steps come first.
      justAdded && manage
        ? h("div", { class: "added-welcome", role: "status" }, butterfly("added-fly"), h("div", {}, h("strong", {}, t("addedTitle", { name: guild.name })), h("p", {}, t("addedText"))))
        : null,
      justAdded && manage ? setupCard(data, { open: true }) : null,
      tiles,
      stats.checkup ? checkupCard(stats.checkup, guildId) : null,
      manage ? featuresCard(data) : null,
      manage ? planCard(data) : null,
      manage && !justAdded ? setupCard(data) : null,
      card(t("chartTitle"), "chart", "pink", legend, chartBox),
      lists,
    ),
  );
}

// The server's plan on the Overview: free or Pro (and until when), the one free
// trial for the owner, and what Pro adds. Buying Pro comes later.
function planCard(data) {
  const plan = data.plan ?? { id: Plan.FREE };
  const pro = plan.id === Plan.PRO;
  const until = plan.expiresAt ? t("planUntil", { date: formatDate(plan.expiresAt) }) : "";
  const statusKey =
    plan.source === "trial" ? "planStatusTrial" : plan.source === "grant" ? "planStatusGrant" : plan.source === "subscription" ? (plan.fromYou ? "planStatusYours" : "planStatusMember") : "planStatusPro";
  const status = pro ? t(statusKey, { until }) : t("planStatusFree");
  // On a trial the button is there too: that's when keeping Pro is decided.
  const onTrial = pro && plan.source === "trial";
  const trialNote =
    onTrial && plan.expiresAt && plan.expiresAt - Date.now() <= 2 * 24 * 60 * 60 * 1000
      ? h("p", { class: "tip plan-trial-note" }, icon("clock"), h("span", {}, t("planTrialEndsSoon", { date: formatDate(plan.expiresAt) })))
      : !pro && plan.trialEndedAt
        ? h("p", { class: "tip plan-trial-note" }, icon("clock"), h("span", {}, t("planTrialEnded", { date: formatDate(plan.trialEndedAt) })))
        : null;
  const getPro =
    (!pro || onTrial) && plan.canBuy && !data.devView
      ? h("a", { class: "button primary small", href: `/pro?server=${data.guild.id}` }, icon("sparkles", "icon small"), t("planGetPro"))
      : null;
  const trialButton =
    !pro && plan.trialAvailable && data.isOwner && !data.devView
      ? h(
          "button",
          {
            class: plan.canBuy ? "ghost small" : "primary small",
            type: "button",
            onclick: async (event) => {
              const button = event.currentTarget;
              setBusy(button, true);
              try {
                const result = await api(`/api/guilds/${data.guild.id}/plan/trial`, { method: "POST", body: {} });
                data.plan = result.plan;
                state.guild = data;
                toast(t("planTrialStarted", { date: formatDate(result.plan.expiresAt) }));
                route();
              } catch (error) {
                failed(error);
              } finally {
                setBusy(button, false);
              }
            },
          },
          icon("sparkles", "icon small"),
          t("planTrialButton", { days: plan.trialDays ?? 7 }),
        )
      : null;
  return card(
    pro ? t("planTitlePro") : t("planTitleFree"),
    "sparkles",
    "purple",
    h("p", {}, guildPlanChip(plan), " ", status),
    trialNote,
    h("p", { class: "help" }, t("planPromise")),
    h(
      "ul",
      { class: "plan-perks" },
      h("li", {}, t("planPerkLimits")),
      h("li", {}, t("planPerkHistory", { days: formatNumber(PLAN_LIMITS.leaderboardDays.pro) })),
      h("li", {}, t("planPerkPrice", { price: formatMoney(PRO_PRICES.month.amount, PRO_PRICES.month.currency), count: 3 })),
      h("li", {}, t("planPerkSupport")),
    ),
    h(
      "div",
      { class: "toolbar" },
      getPro,
      trialButton,
      !pro && plan.trialAvailable && !data.isOwner ? h("span", { class: "help" }, t("planTrialOwner")) : null,
      h("a", { class: "button ghost small", href: "/pro?section=compare" }, t("planCompare")),
      plan.fromYou ? h("a", { class: "button ghost small", href: "/pro" }, t("planManageYours")) : null,
      plan.canBuy ? null : h("span", { class: "help grow" }, t("planBuySoon")),
    ),
    pro && !data.devView ? supporterRoleField(data) : null,
  );
}

// The Pro supporter role: the bot gives it to whoever gives this server Pro
// with their subscription (plans/supporterRoles.js).
function supporterRoleField(data) {
  const roles = data.roles
    .filter((role) => role.id !== data.guild.id && !role.managed && (BigInt(role.permissions ?? 0) & MODERATOR_PERMISSION_BITS) === 0n)
    .map((role) => roleItem(role));
  const select = picker({ id: "proSupporterRoleId", options: roles, value: data.settings?.proSupporterRoleId ?? null, emptyLabel: t("communityOff") });
  select.addEventListener("change", async () => {
    try {
      await api(`/api/guilds/${data.guild.id}/settings`, { method: "PUT", body: { proSupporterRoleId: select.value || null } });
      data.settings.proSupporterRoleId = select.value || null;
      toast(t("saved"));
    } catch (error) {
      failed(error);
    }
  });
  return field("proSupporterRole", "proSupporterRoleHelp", select);
}

// "ManageRoles" -> "Manage Roles".
const discordPermissionLabel = (name) => name.replace(/([a-z])([A-Z])/g, "$1 $2");

// --- Permission warnings ------------------------------------------------------------
// Every page warns, under its header, when something switched on there can't
// work because Rabble lacks a permission, server-wide or in the channel it
// uses, or a role it gives sits above its own (dashboard/checkup.js,
// permissions/featureNeeds.js). After each save the check runs again, and a
// change that needs more than Rabble has says so straight away.

const PERMISSION_CHECK_MS = 60_000;
// guildId -> { at, promise }
const permissionChecks = new Map();

function permissionCheck(guildId, { fresh = false } = {}) {
  const cached = permissionChecks.get(guildId);
  if (!fresh && cached && Date.now() - cached.at < PERMISSION_CHECK_MS) {
    return cached.promise;
  }
  const promise = api(`/api/guilds/${guildId}/permission-check`).catch(() => null);
  permissionChecks.set(guildId, { at: Date.now(), promise });
  return promise;
}

// Problems as one string each, so a check before and after a save compare.
const warnProblemKeys = (check, pageId = null) =>
  new Set([
    ...(check?.features ?? [])
      .filter((problem) => !pageId || problem.feature === pageId)
      .flatMap((problem) => problem.missing.map((name) => `${problem.feature}:${problem.channelId ?? ""}:${name}`)),
    ...(check?.rolesTooHigh ?? []).filter((role) => !pageId || role.page === pageId).map((role) => `role:${role.roleId}:${role.use}`),
  ]);

let warnChangeTimer;
// After something on a server's dashboard was saved: check again, and warn
// when the change needs a permission Rabble doesn't have.
function noteGuildChange(path) {
  const match = /^\/api\/guilds\/(\d+)\/(.*)$/.exec(path);
  if (!match || match[2].startsWith("permission-check") || /(^|\/)test$/.test(match[2])) {
    return;
  }
  const guildId = match[1];
  clearTimeout(warnChangeTimer);
  warnChangeTimer = setTimeout(async () => {
    const before = await (permissionChecks.get(guildId)?.promise ?? Promise.resolve(null));
    const after = await permissionCheck(guildId, { fresh: true });
    if (!after?.checked || state.guild?.guild?.id !== guildId) {
      return;
    }
    const known = warnProblemKeys(before);
    const added = (after.features ?? []).filter((problem) => !problem.optional && problem.missing.some((name) => !known.has(`${problem.feature}:${problem.channelId ?? ""}:${name}`)));
    const rolesAdded = (after.rolesTooHigh ?? []).filter((role) => !known.has(`role:${role.roleId}:${role.use}`));
    if (before && (added.length > 0 || rolesAdded.length > 0)) {
      const permissions = [...new Set(added.flatMap((problem) => problem.missing))].map(warnPermissionName).join(", ");
      toast(permissions ? t("permWarnSaved", { permissions }) : t("permWarnSavedRole"), "warn");
    }
    refreshPermissionSlot(after);
  }, 400);
}

// "Send Messages", in the reader's language when the strings have it.
const warnPermissionName = (name) => (Object.hasOwn(state.strings ?? {}, `permBit_${name}`) ? t(`permBit_${name}`) : discordPermissionLabel(name));

// "#general", "General (category)" or the ID when the channel is gone.
function warnChannelName(data, channelId) {
  const channel = (data.channels ?? []).find((entry) => entry.id === channelId);
  if (!channel) {
    return channelId;
  }
  return channel.type === 4 ? t("permWarnCategory", { name: channel.name }) : `#${channel.name}`;
}

// One line for a problem from the check.
function permissionProblemText(problem, data) {
  const permissions = problem.missing.map(warnPermissionName).join(", ");
  const channel = problem.channelId ? warnChannelName(data, problem.channelId) : null;
  if (problem.optional) {
    return channel ? t("permWarnOptionalChannel", { permissions, channel }) : t("permWarnOptionalServer", { permissions });
  }
  return channel ? t("permWarnChannel", { permissions, channel }) : t("permWarnServer", { permissions });
}

// The name of a feature from the check: its page's name.
const warnFeatureName = (feature) => (feature === "tempVoice" ? t("permFeature_tempVoice") : t(`page_${feature}`));

// The (empty) place a page's warnings go, filled once the check answers.
function permissionSlot(data, pageId) {
  if (!canManageGuild(data) || pageId === "overview") {
    return null;
  }
  const slot = h("div", { class: "perm-warn-slot", "data-perm-page": pageId });
  const guildId = data.guild.id;
  permissionCheck(guildId).then((check) => {
    if (slot.isConnected || !slot.parentNode) {
      fillPermissionSlot(slot, check, data, pageId);
    }
  });
  return slot;
}

function refreshPermissionSlot(check) {
  const slot = document.querySelector(".perm-warn-slot");
  if (slot && state.guild) {
    fillPermissionSlot(slot, check, state.guild, slot.dataset.permPage);
  }
}

function fillPermissionSlot(slot, check, data, pageId) {
  if (!check?.checked) {
    slot.replaceChildren();
    return;
  }
  const problems = [
    ...(check.features ?? [])
      .filter((problem) => problem.feature === pageId)
      .map((problem) => ({ text: permissionProblemText(problem, data), optional: problem.optional })),
    ...(check.rolesTooHigh ?? [])
      .filter((role) => role.page === pageId)
      .map((role) => ({ text: t("checkupRole", { role: `@${role.name}`, use: t(`checkupUse_${role.use}`) }), optional: false })),
  ];
  if (problems.length === 0) {
    slot.replaceChildren();
    return;
  }
  const recheck = h(
    "button",
    {
      class: "button ghost small",
      type: "button",
      onclick: async () => {
        setBusy(recheck, true);
        const fresh = await permissionCheck(data.guild.id, { fresh: true });
        setBusy(recheck, false);
        fillPermissionSlot(slot, fresh, data, pageId);
      },
    },
    t("permWarnRecheck"),
  );
  const required = problems.some((problem) => !problem.optional);
  slot.replaceChildren(
    h(
      "section",
      { class: `card perm-warn${required ? "" : " soft"}`, role: "status" },
      h("h2", { class: "card-title" }, iconChip("alert", "amber"), t(required ? "permWarnTitle" : "permWarnTitleSoft")),
      h("p", { class: "help" }, t("permWarnIntro")),
      h(
        "ul",
        { class: "checkup-list" },
        problems.map((problem) => h("li", { class: problem.optional ? "optional" : null }, icon("alert"), h("span", { class: "grow" }, problem.text))),
      ),
      h("p", { class: "perm-warn-foot" }, h("span", { class: "help" }, t("permWarnHelp")), recheck),
    ),
  );
}

// Things that stop features working: missing permissions, roles above the
// bot's, channels that were deleted (dashboard/checkup.js).
function checkupCard(checkup, guildId) {
  if (!checkup.checked) {
    return null;
  }
  const problems = [
    checkup.missingPermissions.length > 0
      ? { text: t("checkupPermissions", { permissions: checkup.missingPermissions.map(discordPermissionLabel).join(", ") }), help: t("checkupPermissionsHelp") }
      : null,
    ...checkup.rolesTooHigh.map((role) => ({
      text: t("checkupRole", { role: `@${role.name}`, use: t(`checkupUse_${role.use}`) }),
      help: t("checkupRoleHelp"),
      href: `/g/${guildId}/${role.page}`,
    })),
    ...checkup.missingChannels.map((channel) => ({ text: t("checkupChannel", { setting: channel.label }), href: `/g/${guildId}/${channel.page}` })),
    // Optional ones (log webhooks, audit log) stay on their own page.
    ...(checkup.features ?? [])
      .filter((problem) => !problem.optional)
      .map((problem) => ({
        text: t(problem.channelId ? "checkupFeatureChannel" : "checkupFeatureServer", {
          feature: warnFeatureName(problem.feature),
          permissions: problem.missing.map(warnPermissionName).join(", "),
          channel: problem.channelId ? warnChannelName(state.guild ?? { channels: [] }, problem.channelId) : "",
        }),
        help: t("permWarnHelp"),
        href: problem.feature === "tempVoice" ? null : `/g/${guildId}/${problem.feature}`,
      })),
  ].filter(Boolean);
  if (problems.length === 0) {
    return h("section", { class: "card checkup ok" }, h("p", { class: "checkup-ok" }, iconChip("check", "green", "sm"), h("span", {}, h("strong", {}, t("checkupTitle")), " · ", t("checkupOk"))));
  }
  return card(
    t("checkupTitle"),
    "alert",
    "amber",
    h("p", { class: "help" }, problems.length === 1 ? t("checkupIntroOne") : t("checkupIntro", { count: problems.length })),
    h(
      "ul",
      { class: "checkup-list" },
      problems.map((problem) =>
        h(
          "li",
          {},
          icon("alert"),
          h("span", { class: "grow" }, h("span", {}, problem.text), problem.help ? h("span", { class: "help" }, problem.help) : null),
          problem.href ? h("a", { class: "button ghost small", href: problem.href }, t("checkupFix")) : null,
        ),
      ),
    ),
  );
}

// The most used commands in the last 30 days (counts only).
function commandUsageCard(usage) {
  const max = Math.max(1, ...usage.top.map((entry) => entry.uses));
  return card(
    t("commandsTitle"),
    "zap",
    "purple",
    h("p", { class: "help" }, t("commandsSub", { count: formatNumber(usage.total) })),
    usage.top.length === 0
      ? h("p", { class: "muted empty" }, t("commandsNone"))
      : h(
          "div",
          { class: "meters aligned" },
          usage.top.map((entry) =>
            h(
              "div",
              { class: "meter-row" },
              h("span", { class: "meter-label" }, h("code", {}, entry.command)),
              h("span", { class: "meter" }, fillBar("meter-fill command-fill", entry.uses / max)),
              h("span", { class: "meter-value" }, formatNumber(entry.uses)),
            ),
          ),
        ),
  );
}

// Features the Overview can switch on and off in place: the setting holding
// an `enabled` flag, and whether only the owner may change it.
const QUICK_TOGGLES = {
  automod: { setting: "automod" },
  levels: { setting: "leveling" },
  antinuke: { setting: "antiNuke", ownerOnly: true },
};

// A switch that saves `enabled` for one feature and redraws its tile.
function featureToggle(data, page, tileElement) {
  const quick = QUICK_TOGGLES[page.id];
  if (!quick || (quick.ownerOnly && !data.isOwner) || !data.settings[quick.setting]) {
    return null;
  }
  const label = t(`page_${page.id}`);
  const input = h("input", { type: "checkbox", role: "switch", checked: page.on(data.settings), "aria-label": t("featureToggle", { feature: label }) });
  input.addEventListener("change", async () => {
    const enabled = input.checked;
    input.disabled = true;
    try {
      const saved = await api(`/api/guilds/${data.guild.id}/settings`, {
        method: "PUT",
        body: { [quick.setting]: { ...data.settings[quick.setting], enabled } },
      });
      data.settings = saved.settings;
      if (state.cache?.guildId === data.guild.id) {
        state.cache.data.settings = saved.settings;
      }
      const on = page.on(data.settings);
      tileElement.classList.toggle("on", on);
      const status = tileElement.querySelector(".status");
      status.className = `status ${on ? "on" : "off"}`;
      status.textContent = t(on ? "featureOn" : "featureOff");
      toast(t(on ? "featureTurnedOn" : "featureTurnedOff", { feature: label }));
    } catch (error) {
      input.checked = !enabled;
      failed(error);
    } finally {
      input.disabled = false;
    }
  });
  return h("label", { class: "switch feature-switch" }, input);
}

// Every feature with an on/off state, linking to its page.
function featuresCard(data) {
  const features = PAGES.filter((page) => page.on);
  const onCount = features.filter((page) => page.on(data.settings)).length;
  return h(
    "section",
    { class: "card" },
    h(
      "div",
      { class: "toolbar" },
      h("h2", { class: "card-title grow" }, iconChip("zap", "purple"), t("featuresTitle")),
      h("span", { class: "count-pill" }, t("featuresOn", { count: onCount, total: features.length })),
    ),
    h(
      "div",
      { class: "feature-grid" },
      features.map((page) => {
        const on = page.on(data.settings);
        const link = h(
          "a",
          { class: `feature tone-${page.tone}${on ? " on" : ""}`, href: `/g/${data.guild.id}/${page.id}` },
          iconChip(page.icon, page.tone, "sm"),
          h("span", { class: "grow" }, t(`page_${page.id}`)),
          h("span", { class: `status ${on ? "on" : "off"}` }, t(on ? "featureOn" : "featureOff")),
        );
        const toggle = featureToggle(data, page, link);
        return toggle ? h("div", { class: "feature-cell has-switch" }, link, toggle) : link;
      }),
    ),
  );
}

// What's set up and what isn't, with links to fix it. Steps a server doesn't
// want can be skipped (saved for everyone as setupSkipped). Hidden once every
// step is done; folded to one line once the rest are skipped.
function setupCard(data, { open = false } = {}) {
  const { settings, guild } = data;
  const steps = [
    { id: "logs", key: "setupLogs", done: Boolean(settings.logsChannelId), page: "logging" },
    { id: "serverLog", key: "setupServerLog", done: Boolean(settings.serverLogChannelId), page: "logging" },
    { id: "modLog", key: "setupModLog", done: Boolean(settings.modLogChannelId || settings.logsChannelId), page: "moderation" },
    { id: "modRole", key: "setupModRole", done: Boolean(settings.modRoleId), page: "moderation" },
    { id: "country", key: "setupCountry", done: Boolean(settings.countryChannelId), page: "country" },
    { id: "dashboard", key: "setupDashboard", done: (settings.dashboardRoleIds ?? []).length > 0, page: "access" },
    { id: "automod", key: "setupAutomod", done: Boolean(settings.automod?.enabled), page: "automod" },
    { id: "welcome", key: "setupWelcome", done: Boolean(settings.welcomeChannelId), page: "welcome" },
  ];
  const skipped = new Set(settings.setupSkipped ?? []);
  steps.forEach((step) => (step.skipped = !step.done && skipped.has(step.id)));
  const done = steps.filter((step) => step.done).length;
  const skippedCount = steps.filter((step) => step.skipped).length;
  const todo = steps.filter((step) => !step.done && !step.skipped);
  if (done === steps.length) {
    return null;
  }

  let section;
  const redraw = (options) => section.replaceWith(setupCard(data, options));
  const saveSkipped = async (ids, button) => {
    setBusy(button, true);
    try {
      const result = await api(`/api/guilds/${guild.id}/settings`, { method: "PUT", body: { setupSkipped: ids } });
      data.settings = result.settings;
      state.cache = { guildId: guild.id, data, at: Date.now() };
      redraw({ open: open || todo.length > 0 });
    } catch (error) {
      failed(error);
      setBusy(button, false);
    }
  };
  const currentSkips = steps.filter((step) => step.skipped).map((step) => step.id);
  const skip = (ids) => (event) => saveSkipped([...currentSkips, ...ids], event.currentTarget);
  const unskip = (id) => (event) => saveSkipped(currentSkips.filter((skippedId) => skippedId !== id), event.currentTarget);

  const progress = skippedCount > 0 ? t("setupProgressSkipped", { done, total: steps.length, skipped: skippedCount }) : t("setupProgress", { done, total: steps.length });
  const folded = todo.length === 0 && !open;
  section = h(
    "section",
    { class: `card setup${folded ? " folded" : ""}` },
    h(
      "div",
      { class: "toolbar" },
      h("h2", { class: "card-title grow" }, iconChip("check", "green"), t("setupTitle")),
      h("span", { class: "count-pill" }, progress),
      folded
        ? h("button", { type: "button", class: "button ghost small", onclick: () => redraw({ open: true }) }, t("setupShow"))
        : todo.length > 1
          ? h("button", { type: "button", class: "button ghost small", onclick: skip(todo.map((step) => step.id)) }, t("setupSkipAll"))
          : null,
    ),
    folded ? null : h("div", { class: "progress" }, fillBar("progress-fill", (done + skippedCount) / steps.length)),
    folded
      ? null
      : h(
          "ul",
          { class: "steps" },
          steps.map((step) =>
            h(
              "li",
              { class: step.done ? "done" : step.skipped ? "skipped" : "" },
              h("span", { class: "step-mark", "aria-hidden": "true" }, step.done ? icon("check", "icon tiny") : step.skipped ? icon("x", "icon tiny") : null),
              h("span", { class: "grow" }, t(step.key)),
              step.done
                ? h("span", { class: "muted" }, t("setupDone"))
                : step.skipped
                  ? h(
                      "span",
                      { class: "step-actions" },
                      h("span", { class: "muted" }, t("setupSkipped")),
                      h("button", { type: "button", class: "button ghost small", onclick: unskip(step.id) }, t("setupUndo")),
                    )
                  : h(
                      "span",
                      { class: "step-actions" },
                      h("button", { type: "button", class: "button ghost small", title: t("setupSkipHelp"), onclick: skip([step.id]) }, t("setupSkip")),
                      h("a", { class: "button ghost small", href: `/g/${guild.id}/${step.page}` }, t("setupFix")),
                    ),
            ),
          ),
        ),
  );
  return section;
}

// --- Cases -------------------------------------------------------------------

const actionLabel = (entry) =>
  entry.action === "ban" && entry.durationMs ? t("action_tempban") : t(`action_${entry.action}`);
const actionPill = (entry) => h("span", { class: `pill act-${entry.action}` }, actionLabel(entry));

// "2026-10-16" → when that day starts in the viewer's time zone.
function dayToMs(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text ?? "");
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime() : undefined;
}

function nextDay(ms) {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
}

const NO_FILTERS = { q: "", actions: [], user: "", moderator: "", from: "", to: "" };

// The filters as the address shows them (dates as days).
function filtersToHash(filters) {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.actions.length > 0) params.set("action", filters.actions.join(","));
  for (const key of ["user", "moderator", "from", "to"]) {
    if (filters[key]) params.set(key, filters[key]);
  }
  return params;
}

// The filters as the API wants them (dates as times; "to" includes that day).
function filtersToApi(filters, { before } = {}) {
  const params = filtersToHash({ ...filters, from: "", to: "" });
  const from = dayToMs(filters.from);
  const to = dayToMs(filters.to);
  if (from !== undefined) params.set("from", String(from));
  if (to !== undefined) params.set("to", String(nextDay(to)));
  if (before) params.set("before", String(before));
  return params;
}

// "&action=ban" etc.: a case link from the list keeps its filters.
function caseFilterSuffix(filters) {
  const params = filtersToHash(filters);
  return params.size > 0 ? `&${params}` : "";
}

async function showCases(guildId) {
  const data = await loadGuild(guildId);
  const query = new URLSearchParams(location.search);
  const filters = {
    q: query.get("q") ?? "",
    actions: (query.get("action") ?? "").split(",").filter((action) => CASE_ACTIONS.includes(action)),
    user: query.get("user") ?? "",
    moderator: query.get("moderator") ?? "",
    from: query.get("from") ?? "",
    to: query.get("to") ?? "",
  };
  // Changing the address reloads the list.
  const apply = (next) => {
    const params = filtersToHash(next);
    navigate(`/g/${guildId}/cases${params.size > 0 ? `?${params}` : ""}`);
  };

  const rows = h("tbody");
  const more = h("button", { class: "ghost", type: "button", hidden: true }, t("loadMore"));
  // A row's reason and the row itself, when the case window changes them.
  const onCaseChange = (entry, removed) => {
    const row = rows.querySelector(`tr[data-case="${entry.number}"]`);
    if (removed) {
      row?.remove();
    } else if (row) {
      row.querySelector("td.reason").replaceChildren(entry.reason ?? h("em", { class: "muted" }, t("noReason")));
    }
  };
  const resultCount = h("span", { class: "count-pill" });
  let nextBefore = null;

  async function loadPage() {
    const page = await api(`/api/guilds/${guildId}/cases?${filtersToApi(filters, { before: nextBefore })}`);
    rows.append(...page.cases.map((entry) => caseRow(guildId, entry, filters, apply, onCaseChange)));
    if (rows.childElementCount === 0) {
      rows.append(h("tr", {}, h("td", { colspan: 7, class: "muted empty" }, t("noCases"))));
    }
    if (page.total !== null) {
      resultCount.textContent = t("casesFound", { count: formatNumber(page.total) });
    }
    nextBefore = page.nextBefore;
    more.hidden = !nextBefore;
  }
  more.addEventListener("click", () => loadPage().catch(failed));

  // The filter panel.
  const textInput = h("input", {
    type: "search",
    class: "grow",
    placeholder: t("filterText"),
    value: filters.q,
    "aria-label": t("filterText"),
    maxLength: 100,
  });
  const actionChips = CASE_ACTIONS.map((action) =>
    h(
      "button",
      {
        type: "button",
        class: `legend-chip act-${action}`,
        "aria-pressed": String(filters.actions.includes(action)),
        "data-action": action,
        onclick: (event) => {
          const chip = event.currentTarget;
          chip.setAttribute("aria-pressed", String(chip.getAttribute("aria-pressed") !== "true"));
        },
      },
      h("span", { class: "legend-dot" }),
      t(`action_${action}`),
    ),
  );
  const idInput = (value, key) =>
    h("input", { type: "search", inputmode: "numeric", pattern: "\\d{17,20}", placeholder: t("pasteId"), value, "aria-label": t(key) });
  const userInput = idInput(filters.user, "filterUser");
  const moderatorInput = idInput(filters.moderator, "filterModerator");
  const fromInput = h("input", { type: "date", value: filters.from });
  const toInput = h("input", { type: "date", value: filters.to });

  const filterForm = h(
    "form",
    {
      class: "card filter-panel",
      onsubmit: (event) => {
        event.preventDefault();
        apply({
          q: textInput.value.trim(),
          actions: actionChips.filter((chip) => chip.getAttribute("aria-pressed") === "true").map((chip) => chip.dataset.action),
          user: userInput.value.trim(),
          moderator: moderatorInput.value.trim(),
          from: fromInput.value,
          to: toInput.value,
        });
      },
    },
    h("div", { class: "toolbar" }, textInput, h("button", { class: "primary", type: "submit" }, icon("search", "icon small"), t("search"))),
    h("div", { class: "legend" }, actionChips),
    h(
      "details",
      { class: "more-filters", open: Boolean(filters.user || filters.moderator || filters.from || filters.to) },
      h("summary", {}, t("moreFilters")),
      h(
        "div",
        { class: "filter-grid" },
        field("filterUser", null, userInput),
        field("filterModerator", null, moderatorInput),
        field("filterFrom", null, fromInput),
        field("filterTo", null, toInput),
      ),
    ),
  );

  // A chip for each filter in use; clicking one removes it.
  const activeChips = [
    filters.q ? [`“${filters.q}”`, { q: "" }] : null,
    ...filters.actions.map((action) => [t(`action_${action}`), { actions: filters.actions.filter((other) => other !== action) }]),
    filters.user ? [`${t("filterUser")}: ${filters.user}`, { user: "" }] : null,
    filters.moderator ? [`${t("filterModerator")}: ${filters.moderator}`, { moderator: "" }] : null,
    filters.from ? [`${t("filterFrom")}: ${filters.from}`, { from: "" }] : null,
    filters.to ? [`${t("filterTo")}: ${filters.to}`, { to: "" }] : null,
  ].filter(Boolean);
  const active = h(
    "div",
    { class: "active-filters" },
    resultCount,
    activeChips.map(([label, change]) =>
      h(
        "button",
        { type: "button", class: "filter-chip", title: t("removeFilter"), onclick: () => apply({ ...filters, ...change }) },
        label,
        icon("x", "icon tiny"),
      ),
    ),
    activeChips.length > 1
      ? h("button", { type: "button", class: "link-button", onclick: () => apply(NO_FILTERS) }, t("clearFilters"))
      : null,
    h(
      "a",
      {
        class: "button ghost small push-end",
        href: `/api/guilds/${guildId}/cases/export?${filtersToApi(filters)}`,
        download: `cases-${guildId}.csv`,
      },
      icon("download", "icon small"), t("exportCsv"),
    ),
  );

  show(
    guildLayout(
      data,
      "cases",
      pageHero("cases", t("casesIntro"), data),
      filterForm,
      active,
      h(
        "div",
        { class: "card table-wrap flush" },
        h(
          "table",
          { class: "table cases" },
          h(
            "thead",
            {},
            h(
              "tr",
              {},
              ["caseNumber", "caseAction", "caseUser", "caseModerator", "caseReason", "caseDate", ""].map((key) =>
                h("th", { scope: "col" }, key ? t(key) : ""),
              ),
            ),
          ),
          rows,
        ),
      ),
      h("div", { class: "actions" }, more),
    ),
  );
  // /cases?case=12 (the Overview's latest cases) opens that case over the list.
  const caseParam = query.get("case");
  if (caseParam !== null) {
    openCaseWindow(guildId, caseParam, onCaseChange);
  }
  await loadPage();
}

// The address without ?case=, so closing the window leaves the list as it was.
function dropCaseParam() {
  const url = new URL(location.href);
  if (url.searchParams.has("case")) {
    url.searchParams.delete("case");
    history.replaceState(null, "", `${url.pathname}${url.search}`);
    state.lastUrl = currentUrl();
  }
}

// One case in a modal window: everything about it, with the same edit and
// delete as its row. Opened from the Overview's latest cases and the case
// number in the table and member history.
async function openCaseWindow(guildId, number, onChange = () => {}) {
  if (!/^\d{1,9}$/.test(String(number))) {
    dropCaseParam();
    return;
  }
  let entry;
  try {
    ({ case: entry } = await api(`/api/guilds/${guildId}/cases/${number}`));
  } catch (error) {
    dropCaseParam();
    if (error.status === 404) {
      toast(t("caseNotFound", { number }));
    } else {
      failed(error);
    }
    return;
  }
  // The person moved on while the case was loading.
  if (!location.pathname.endsWith("/cases")) {
    return;
  }
  document.querySelectorAll("dialog.case-window").forEach((open) => open.close());

  const titleId = `case-window-title-${entry.number}`;
  const reason = h("dd", { class: "case-reason" });
  const showReason = () => reason.replaceChildren(entry.reason ?? h("em", { class: "muted" }, t("noReason")));
  showReason();
  const fact = (label, ...value) => [h("dt", {}, label), h("dd", {}, ...value)];
  const who = (id, tag) =>
    id === "0"
      ? h("span", {}, tag ?? t("unknown"))
      : h("span", { class: "case-person" }, h("span", { class: "name" }, tag ?? id), tag ? h("span", { class: "id" }, id) : null);
  const dm = entry.dmSent === null ? null : t(entry.dmSent ? "caseDmSent" : "caseDmFailed");

  const closeButton = h("button", { type: "button", class: "icon-button ghost", "aria-label": t("caseClose"), title: t("caseClose") }, icon("x", "icon small"));
  const copyButton = h("button", { type: "button", class: "ghost small" }, icon("copy", "icon small"), t("caseCopyLink"));
  const editButton = h("button", { type: "button", class: "ghost small" }, t("editReason"));
  const deleteButton = h("button", { type: "button", class: "danger small" }, t("delete"));
  const dialog = h(
    "dialog",
    { class: `card case-window act-${entry.action}`, "aria-labelledby": titleId },
    h(
      "div",
      { class: "case-window-head" },
      actionPill(entry),
      h("h2", { id: titleId }, t("caseTitle", { number: entry.number })),
      closeButton,
    ),
    h(
      "dl",
      { class: "case-facts" },
      fact(t("caseUser"), who(entry.userId, entry.userTag), h("a", { class: "history-link", href: memberLink(guildId, entry.userId) }, t("memberHistory"))),
      fact(t("caseModerator"), who(entry.moderatorId, entry.moderatorTag)),
      h("dt", {}, t("caseReason")),
      reason,
      fact(t("caseDate"), h("time", { datetime: new Date(entry.createdAt).toISOString() }, formatDate(entry.createdAt))),
      entry.durationMs ? fact(t("caseDuration"), formatDuration(entry.durationMs)) : null,
      entry.expiresAt ? fact(t("caseEnds"), h("time", { datetime: new Date(entry.expiresAt).toISOString() }, formatDate(entry.expiresAt))) : null,
      dm ? fact(t("caseDm"), dm) : null,
      entry.updatedAt ? fact(t("caseEdited"), formatDate(entry.updatedAt)) : null,
    ),
    h(
      "div",
      { class: "case-window-actions" },
      h("a", { class: "button ghost small", href: `/g/${guildId}/cases?user=${entry.userId}` }, t("caseMemberCases")),
      copyButton,
      h("span", { class: "grow" }),
      canEditCases() ? editButton : null,
      canEditCases() ? deleteButton : null,
    ),
  );
  closeButton.addEventListener("click", () => dialog.close());
  // A click on the dimmed backdrop (outside the box) closes it too.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) {
      const box = dialog.getBoundingClientRect();
      const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
      if (!inside) {
        dialog.close();
      }
    }
  });
  copyButton.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(new URL(caseLink(guildId, entry.number), location.origin).href);
      toast(t("caseLinkCopied"));
    } catch (error) {
      failed(error);
    }
  });
  editButton.addEventListener("click", () =>
    editReason(guildId, entry, () => {
      showReason();
      onChange(entry, false);
    }),
  );
  deleteButton.addEventListener("click", () =>
    deleteCase(guildId, entry, () => {
      onChange(entry, true);
      dialog.close();
    }),
  );
  // Links inside (member history, their cases) leave the page: close first.
  dialog.addEventListener("click", (event) => {
    if (event.target.closest?.("a[href]")) {
      dialog.close();
    }
  });
  dialog.addEventListener("close", () => {
    dialog.remove();
    // Closed because another page opened: that page's address stays as it is.
    if (!dialog.dataset.leaving) {
      dropCaseParam();
    }
  });
  document.body.append(dialog);
  dialog.showModal();
  closeButton.focus();
}

// A name with its user ID underneath; clicking it shows only their cases.
// ID "0" is an unknown moderator.
function person(id, tag, onPick) {
  if (id === "0") {
    return h("span", {}, tag ?? t("unknown"));
  }
  return h(
    "button",
    { type: "button", class: "person-button", title: t("showTheirCases"), onclick: onPick },
    h("span", { class: "name" }, tag ?? id),
    tag ? h("span", { class: "id" }, id) : null,
  );
}

function caseRow(guildId, entry, filters, apply, onChange) {
  const reasonCell = h("td", { class: "reason", "data-label": t("caseReason") }, entry.reason ?? h("em", { class: "muted" }, t("noReason")));
  const duration = entry.durationMs ? h("span", { class: "duration" }, icon("clock", "icon tiny"), formatDuration(entry.durationMs)) : null;
  const row = h(
    "tr",
    { class: `act-row act-${entry.action}`, "data-case": String(entry.number) },
    h(
      "td",
      { class: "number", "data-label": t("caseNumber") },
      h(
        "a",
        {
          class: "case-number-link",
          href: `${caseLink(guildId, entry.number)}${caseFilterSuffix(filters)}`,
          "aria-label": t("caseOpen", { number: entry.number }),
          // Opens over the list already loaded instead of loading it again.
          onclick: (event) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
              return;
            }
            event.preventDefault();
            history.replaceState(null, "", event.currentTarget.getAttribute("href"));
            state.lastUrl = currentUrl();
            openCaseWindow(guildId, entry.number, onChange);
          },
        },
        `#${entry.number}`,
      ),
    ),
    h("td", { class: "action", "data-label": t("caseAction") }, h("div", { class: "action-cell" }, actionPill(entry), duration)),
    h(
      "td",
      { class: "person", "data-label": t("caseUser") },
      person(entry.userId, entry.userTag, () => apply({ ...filters, user: entry.userId })),
      h("a", { class: "history-link", href: memberLink(guildId, entry.userId) }, t("memberHistory")),
    ),
    h(
      "td",
      { class: "person", "data-label": t("caseModerator") },
      person(entry.moderatorId, entry.moderatorTag, () => apply({ ...filters, moderator: entry.moderatorId })),
    ),
    reasonCell,
    h("td", { class: "date", "data-label": t("caseDate") }, formatDate(entry.createdAt)),
    h(
      "td",
      { class: "actions-cell" },
      canEditCases()
        ? h(
            "div",
            { class: "row-actions" },
            h("button", { class: "ghost small", type: "button", onclick: () => editReason(guildId, entry, () => onChange(entry, false)) }, t("editReason")),
            h("button", { class: "danger small", type: "button", onclick: () => deleteCase(guildId, entry, () => onChange(entry, true)) }, t("delete")),
          )
        : null,
    ),
  );
  return row;
}

// Saves a new reason; onSaved runs after `entry` has it.
function editReason(guildId, entry, onSaved) {
  const input = h("textarea", { maxLength: 512, rows: 3 }, entry.reason ?? "");
  const dialog = h(
    "dialog",
    { class: "card" },
    h(
      "form",
      {
        method: "dialog",
        onsubmit: async (event) => {
          if (event.submitter?.value !== "save") {
            return;
          }
          event.preventDefault();
          try {
            const result = await api(`/api/guilds/${guildId}/cases/${entry.number}`, {
              method: "PATCH",
              body: { reason: input.value },
            });
            Object.assign(entry, result.case);
            onSaved();
            toast(t("reasonSaved", { number: entry.number }));
            dialog.close();
          } catch (error) {
            failed(error);
          }
        },
      },
      h("h2", {}, t("editReasonTitle", { number: entry.number })),
      input,
      h(
        "div",
        { class: "actions" },
        h("button", { class: "ghost", value: "cancel" }, t("cancel")),
        h("button", { class: "primary", value: "save" }, t("save")),
      ),
    ),
  );
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

async function deleteCase(guildId, entry, onDeleted) {
  if (!confirm(t("deleteConfirm", { number: entry.number }))) {
    return;
  }
  try {
    await api(`/api/guilds/${guildId}/cases/${entry.number}`, { method: "DELETE" });
    onDeleted();
    toast(t("caseDeleted", { number: entry.number }));
  } catch (error) {
    failed(error);
  }
}

// --- Members -----------------------------------------------------------------

const memberLink = (guildId, userId) => `/g/${guildId}/members?user=${userId}`;
// Opens one case in a window over the Cases page.
const caseLink = (guildId, number) => `/g/${guildId}/cases?case=${number}`;
// Accounts younger than this get a warning, like the server log's join message.
const NEW_ACCOUNT_DAYS = 7;

// Someone's avatar, or their initials when they have none.
function personAvatar(user, size = "md") {
  const url = user.avatar ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128` : null;
  const name = user.displayName ?? user.username ?? "?";
  return url
    ? h("img", { class: `member-avatar ${size}`, src: url, alt: "" })
    : h("span", { class: `member-avatar ${size} placeholder`, "aria-hidden": "true" }, initials(name).slice(0, 2));
}

// "3 days ago", "2 years ago".
function formatAgo(ms) {
  const units = [
    ["year", 365 * DAY_MS],
    ["month", 30 * DAY_MS],
    ["day", DAY_MS],
    ["hour", 60 * 60 * 1000],
    ["minute", 60 * 1000],
  ];
  const elapsed = Date.now() - ms;
  const [unit, size] = units.find(([, length]) => elapsed >= length) ?? units.at(-1);
  return new Intl.RelativeTimeFormat(state.language, { numeric: "auto" }).format(-Math.floor(elapsed / size), unit);
}

// Member list choices, the same as the server's (memberList.js).
const MEMBER_SHOWS = ["all", "people", "bots", "left"];
const MEMBER_JOINED = ["1d", "7d", "30d", "90d", "1y+"];
const MEMBER_FLAGS = ["cases", "warnings", "timedout", "newaccount", "boosting", "pending", "noroles"];
const LEFT_FLAGS = ["cases", "warnings", "newaccount"];
const MEMBER_SORTS = ["joined-desc", "joined-asc", "name-asc", "name-desc", "created-desc", "created-asc", "cases-desc"];
const LEFT_SORTS = ["left-desc", "left-asc", "created-desc", "created-asc", "cases-desc"];
const MEMBER_PAGE_SIZES = [25, 50, 100];
const MEMBER_FLAG_TONES = { cases: "pink", warnings: "amber", timedout: "red", newaccount: "cyan", boosting: "purple", pending: "blue", noroles: "green" };

// The list options in the address, without the defaults, so links stay short.
function memberListParams(options) {
  const params = new URLSearchParams();
  const defaults = { show: "all", sort: options.show === "left" ? "left-desc" : "joined-desc", size: 25, page: 1 };
  for (const key of ["show", "q", "role", "joined", "sort", "size", "page"]) {
    const value = options[key];
    if (value !== null && value !== undefined && value !== "" && value !== defaults[key]) {
      params.set(key, String(value));
    }
  }
  if (options.flags?.length) {
    params.set("flags", options.flags.join(","));
  }
  return params;
}

function readMemberListOptions(query) {
  const show = MEMBER_SHOWS.includes(query.get("show")) ? query.get("show") : "all";
  const left = show === "left";
  const flags = (query.get("flags") ?? "").split(",").filter((flag) => (left ? LEFT_FLAGS : MEMBER_FLAGS).includes(flag));
  const size = Number(query.get("size"));
  const page = Number.parseInt(query.get("page") ?? "", 10);
  const sorts = left ? LEFT_SORTS : MEMBER_SORTS;
  return {
    show,
    q: (query.get("q") ?? "").trim().slice(0, 32),
    role: left ? null : query.get("role") || null,
    joined: left ? null : (MEMBER_JOINED.includes(query.get("joined")) ? query.get("joined") : null),
    flags: [...new Set(flags)],
    sort: sorts.includes(query.get("sort")) ? query.get("sort") : sorts[0],
    size: MEMBER_PAGE_SIZES.includes(size) ? size : 25,
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

// The Members page: tiles, filters and a paged list of everyone in the server
// (or who left). Clicking someone opens their history. The filters live in the
// address, so a filtered list can be shared or bookmarked.
async function showMembers(guildId) {
  const query = new URLSearchParams(location.search);
  const userId = query.get("user");
  if (userId && /^\d{17,20}$/.test(userId)) {
    return showMemberHistory(guildId, userId);
  }
  // Old search links (?q=) still work: they become a name filter.
  let options = readMemberListOptions(query);
  const [data, first] = await Promise.all([
    loadGuild(guildId),
    api(`/api/guilds/${guildId}/member-list?${memberListParams(options)}`),
  ]);
  let roles = first.roles;

  const statsRow = h("div", { class: "stats member-stats" });
  const notice = h("div");
  const resultCount = h("span", { class: "count-pill" });
  const active = h("div", { class: "active-filters" });
  const list = h("div", { class: "card member-table flush" });
  const pager = h("nav", { class: "member-pager", "aria-label": t("memberPages") });
  let request = 0;

  // Changing a filter goes back to page 1; the address follows along.
  const apply = (change, { keepPage = false } = {}) => {
    const next = { ...options, ...change };
    if (change.show && change.show !== options.show) {
      const left = next.show === "left";
      next.flags = next.flags.filter((flag) => (left ? LEFT_FLAGS : MEMBER_FLAGS).includes(flag));
      next.sort = (left ? LEFT_SORTS : MEMBER_SORTS).includes(next.sort) ? next.sort : (left ? LEFT_SORTS : MEMBER_SORTS)[0];
      if (left) {
        next.role = null;
        next.joined = null;
      }
    }
    if (!keepPage) {
      next.page = 1;
    }
    options = next;
    const params = memberListParams(options);
    history.replaceState(null, "", `/g/${guildId}/members${params.size > 0 ? `?${params}` : ""}`);
    state.lastUrl = currentUrl();
    syncControls();
    load().catch(failed);
  };

  // --- Filter panel ---
  const textInput = h("input", {
    type: "search",
    class: "grow",
    placeholder: t("memberSearchPlaceholder"),
    value: options.q,
    "aria-label": t("memberSearchPlaceholder"),
    maxLength: 32,
  });
  const showButtons = MEMBER_SHOWS.map((show) =>
    h(
      "button",
      { type: "button", class: "segment", "data-show": show, onclick: () => apply({ show }) },
      t(`memberShow_${show}`),
    ),
  );
  const roleSelect = h("select", { onchange: () => apply({ role: roleSelect.value || null }) });
  const fillRoles = () =>
    roleSelect.replaceChildren(
      h("option", { value: "" }, t("memberAnyRole")),
      h("option", { value: "none" }, t("memberNoRolesOption")),
      ...roles.map((role) => h("option", { value: role.id }, role.name)),
    );
  fillRoles();
  const joinedSelect = h(
    "select",
    { onchange: () => apply({ joined: joinedSelect.value || null }) },
    h("option", { value: "" }, t("memberJoinedAny")),
    MEMBER_JOINED.map((value) => h("option", { value }, t(`memberJoined_${value.replace("+", "plus")}`))),
  );
  const sortSelect = h("select", { onchange: () => apply({ sort: sortSelect.value }) });
  const sizeSelect = h(
    "select",
    { onchange: () => apply({ size: Number(sizeSelect.value) }) },
    MEMBER_PAGE_SIZES.map((size) => h("option", { value: String(size) }, t("memberPerPage", { count: size }))),
  );
  const flagChips = MEMBER_FLAGS.map((flag) => {
    const chip = h(
      "button",
      {
        type: "button",
        class: `legend-chip member-flag tone-${MEMBER_FLAG_TONES[flag]}`,
        "data-flag": flag,
        onclick: () =>
          apply({ flags: options.flags.includes(flag) ? options.flags.filter((other) => other !== flag) : [...options.flags, flag] }),
      },
      h("span", { class: "legend-dot" }),
      t(`memberFlag_${flag}`),
    );
    return chip;
  });
  const roleField = field("memberFilterRole", null, roleSelect);
  const joinedField = field("memberFilterJoined", null, joinedSelect);

  // Puts the controls in line with `options` (after a change, or on load).
  function syncControls() {
    const left = options.show === "left";
    showButtons.forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.show === options.show)));
    roleSelect.value = options.role ?? "";
    joinedSelect.value = options.joined ?? "";
    roleField.hidden = left;
    joinedField.hidden = left;
    sortSelect.replaceChildren(...(left ? LEFT_SORTS : MEMBER_SORTS).map((sort) => h("option", { value: sort }, t(`memberSort_${sort}`))));
    sortSelect.value = options.sort;
    sizeSelect.value = String(options.size);
    for (const chip of flagChips) {
      chip.hidden = left && !LEFT_FLAGS.includes(chip.dataset.flag);
      chip.setAttribute("aria-pressed", String(options.flags.includes(chip.dataset.flag)));
    }
    textInput.placeholder = t(left ? "memberSearchLeftPlaceholder" : "memberSearchPlaceholder");
  }

  const filterForm = h(
    "form",
    {
      class: "card filter-panel member-filters",
      onsubmit: (event) => {
        event.preventDefault();
        const next = textInput.value.trim();
        // A user ID opens that person's history, even if they left long ago.
        if (DISCORD_ID_PATTERN.test(next)) {
          navigate(memberLink(guildId, next));
        } else {
          apply({ q: next });
        }
      },
    },
    h("div", { class: "toolbar" }, textInput, h("button", { class: "primary", type: "submit" }, icon("search", "icon small"), t("search"))),
    h("div", { class: "member-filter-row" }, h("div", { class: "segmented", role: "group", "aria-label": t("memberShowLabel") }, showButtons)),
    h("div", { class: "legend", role: "group", "aria-label": t("memberFlagsLabel") }, flagChips),
    h("div", { class: "filter-grid" }, roleField, joinedField, field("memberSortLabel", null, sortSelect), field("memberPageSize", null, sizeSelect)),
  );

  function renderStats(summary) {
    const to = (change) => `/g/${guildId}/members?${memberListParams({ show: "all", flags: [], size: options.size, ...change })}`;
    statsRow.replaceChildren(
      tile("users", "purple", formatNumber(summary.members), t("statMembers"), t("memberStatsSplit", { people: formatNumber(summary.people), bots: formatNumber(summary.bots) })),
      tile("userPlus", "green", formatNumber(summary.joinedWeek), t("memberStatJoinedWeek"), null, to({ joined: "7d" })),
      tile("userX", "amber", formatNumber(summary.left), t("memberStatLeft"), t("memberStatLeftWeek", { count: formatNumber(summary.leftWeek) }), to({ show: "left" })),
      tile("folder", "pink", formatNumber(summary.withCases), t("memberStatWithCases"), null, to({ flags: ["cases"], sort: "cases-desc" })),
    );
  }

  function renderActive(page) {
    resultCount.textContent = t("membersFound", { count: formatNumber(page.total) });
    const role = roles.find((entry) => entry.id === options.role);
    const chips = [
      options.q ? [`“${options.q}”`, { q: "" }] : null,
      options.role ? [options.role === "none" ? t("memberNoRolesOption") : `${t("memberFilterRole")}: ${role?.name ?? options.role}`, { role: null }] : null,
      options.joined ? [t(`memberJoined_${options.joined.replace("+", "plus")}`), { joined: null }] : null,
      ...options.flags.map((flag) => [t(`memberFlag_${flag}`), { flags: options.flags.filter((other) => other !== flag) }]),
    ].filter(Boolean);
    replaceWith(active,
      resultCount,
      ...chips.map(([label, change]) =>
        h("button", { type: "button", class: "filter-chip", title: t("removeFilter"), onclick: () => apply(change) }, label, icon("x", "icon tiny")),
      ),
      chips.length > 1
        ? h("button", { type: "button", class: "link-button", onclick: () => apply({ q: "", role: null, joined: null, flags: [] }) }, t("clearFilters"))
        : null,
    );
  }

  function renderNotice(page) {
    replaceWith(notice, 
      !page.available ? h("p", { class: "tip danger" }, icon("alert"), h("span", {}, t("memberListUnavailable"))) : null,
      page.available && !page.complete ? h("p", { class: "tip" }, icon("alert"), h("span", {}, t("memberListPartial", { count: formatNumber(page.summary.members) }))) : null,
      options.show === "left" ? h("p", { class: "help" }, t("memberLeftHelp")) : null,
    );
  }

  function renderList(page) {
    const left = options.show === "left";
    if (page.entries.length === 0) {
      replaceWith(list,
        h(
          "div",
          { class: "member-empty" },
          h("p", { class: "muted" }, t(left ? "memberLeftNone" : "memberSearchNone")),
          DISCORD_ID_PATTERN.test(options.q) && !left
            ? h("a", { class: "button ghost small", href: memberLink(guildId, options.q) }, t("memberOpenHistoryById"))
            : null,
        ),
      );
      return;
    }
    const columns = left
      ? ["memberColMember", "memberColLeft", "memberColAccount", "memberColCases"]
      : ["memberColMember", "memberColJoined", "memberColAccount", "memberColRoles", "memberColCases"];
    list.classList.toggle("left", left);
    list.replaceChildren(
      h("div", { class: "member-row member-head", "aria-hidden": "true" }, columns.map((key) => h("span", {}, t(key)))),
      h("ul", { class: "member-rows" }, page.entries.map((entry) => h("li", {}, memberRow(guildId, entry, left)))),
    );
  }

  function renderPager(page) {
    if (page.pages <= 1) {
      pager.replaceChildren();
      return;
    }
    const go = (number) => {
      apply({ page: number }, { keepPage: true });
      list.scrollIntoView({ block: "start", behavior: "smooth" });
    };
    const numbers = pageNumbers(page.page, page.pages);
    pager.replaceChildren(
      h("button", { type: "button", class: "ghost small", disabled: page.page <= 1, onclick: () => go(page.page - 1), "aria-label": t("memberPrevPage") }, icon("chevronLeft", "icon small"), h("span", { class: "pager-word" }, t("memberPrevPage"))),
      h(
        "span",
        { class: "pager-numbers" },
        numbers.map((number) =>
          number === null
            ? h("span", { class: "muted" }, "…")
            : h("button", { type: "button", class: `ghost small${number === page.page ? " current" : ""}`, "aria-current": number === page.page ? "page" : null, onclick: () => go(number) }, formatNumber(number)),
        ),
      ),
      h("span", { class: "muted pager-of" }, t("memberPageOf", { page: formatNumber(page.page), pages: formatNumber(page.pages) })),
      h("button", { type: "button", class: "ghost small", disabled: page.page >= page.pages, onclick: () => go(page.page + 1), "aria-label": t("memberNextPage") }, h("span", { class: "pager-word" }, t("memberNextPage")), icon("chevronRight", "icon small")),
    );
  }

  function render(page) {
    options = { ...options, page: page.page };
    if (page.roles.length !== roles.length) {
      roles = page.roles;
      fillRoles();
      roleSelect.value = options.role ?? "";
    }
    renderStats(page.summary);
    renderNotice(page);
    renderActive(page);
    renderList(page);
    renderPager(page);
  }

  async function load() {
    const mine = ++request;
    list.setAttribute("aria-busy", "true");
    try {
      const page = await api(`/api/guilds/${guildId}/member-list?${memberListParams(options)}`);
      if (mine === request) {
        render(page);
      }
    } finally {
      if (mine === request) {
        list.removeAttribute("aria-busy");
      }
    }
  }

  syncControls();
  render(first);
  show(guildLayout(data, "members", pageHero("members", t("membersIntro"), data), statsRow, filterForm, notice, active, list, pager));
}

const DISCORD_ID_PATTERN = /^\d{17,20}$/;

// replaceChildren, skipping the null/false placeholders h() also skips.
const replaceWith = (element, ...children) =>
  element.replaceChildren(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));

// Page numbers around the current one, with null for a gap: 1 … 4 5 6 … 20.
function pageNumbers(current, total) {
  const wanted = new Set([1, total, current - 1, current, current + 1].filter((number) => number >= 1 && number <= total));
  const sorted = [...wanted].sort((a, b) => a - b);
  return sorted.flatMap((number, index) => (index > 0 && number - sorted[index - 1] > 1 ? [null, number] : [number]));
}

// One person in the member list, linking to their history.
function memberRow(guildId, entry, left) {
  const name = entry.displayName ?? entry.username ?? entry.id;
  const badges = [
    entry.bot ? h("span", { class: "badge badge-accent" }, t("memberBot")) : null,
    entry.boosting ? h("span", { class: "badge badge-pink" }, t("memberBooster")) : null,
    entry.timedOutUntil ? h("span", { class: "badge badge-red", title: formatDate(entry.timedOutUntil) }, t("memberTimedOut")) : null,
    entry.pending ? h("span", { class: "badge badge-cyan" }, t("memberPending")) : null,
    Date.now() - entry.createdAt < NEW_ACCOUNT_DAYS * DAY_MS ? h("span", { class: "badge badge-amber" }, t("memberNewAccount")) : null,
  ].filter(Boolean);
  const when = (ms, label) =>
    h(
      "span",
      { class: "member-cell", "data-label": label },
      ms ? h("time", { datetime: new Date(ms).toISOString(), title: formatDate(ms) }, formatAgo(ms)) : h("span", { class: "muted" }, "—"),
    );
  const cases =
    entry.cases > 0
      ? h(
          "span",
          { class: "member-cell member-cases", "data-label": t("memberColCases") },
          h("span", { class: "badge badge-pink" }, t("memberCaseCount", { count: formatNumber(entry.cases) })),
          entry.warns > 0 ? h("span", { class: "badge badge-amber" }, t("memberWarnCount", { count: formatNumber(entry.warns) })) : null,
        )
      : h("span", { class: "member-cell member-cases muted", "data-label": t("memberColCases") }, t("memberNoCasesShort"));
  const roles = left
    ? null
    : h(
        "span",
        { class: "member-cell member-roles", "data-label": t("memberColRoles") },
        entry.roleCount === 0
          ? h("span", { class: "muted" }, t("memberNoRolesShort"))
          : [
              ...entry.roles.map((role) => h("span", { class: "role-chip small" }, roleDot(role), h("span", { class: "role-name" }, role.name))),
              entry.roleCount > entry.roles.length ? h("span", { class: "role-chip small more" }, `+${formatNumber(entry.roleCount - entry.roles.length)}`) : null,
            ],
      );
  return h(
    "a",
    { class: "member-row", href: memberLink(guildId, entry.id) },
    h(
      "span",
      { class: "member-who" },
      personAvatar({ ...entry, displayName: name }),
      h(
        "span",
        { class: "member-names" },
        h("span", { class: "member-name-line" }, h("strong", {}, name), badges),
        h("span", { class: "muted" }, entry.username ? `@${entry.username}` : entry.id),
      ),
    ),
    left ? when(entry.leftAt, t("memberColLeft")) : when(entry.joinedAt, t("memberColJoined")),
    when(entry.createdAt, t("memberColAccount")),
    roles,
    cases,
  );
}

async function showMemberHistory(guildId, userId) {
  const [data, history] = await Promise.all([loadGuild(guildId), api(`/api/guilds/${guildId}/members/${userId}`)]);
  const { user, member } = history;
  const casesLink = `/g/${guildId}/cases?user=${userId}`;
  const accountAgeDays = (Date.now() - user.createdAt) / DAY_MS;

  // Where they stand right now.
  const status = [];
  if (member) {
    status.push(h("span", { class: "badge badge-cyan" }, t("memberInServer")));
  } else if (history.banned) {
    status.push(h("span", { class: "badge badge-red" }, t("memberBanned")));
  } else {
    status.push(h("span", { class: "badge" }, t("memberNotInServer")));
  }
  if (history.tempBanEndsAt) {
    status.push(h("span", { class: "badge badge-red" }, t("memberTempBanEnds", { date: formatDate(history.tempBanEndsAt) })));
  }
  if (member?.timedOutUntil) {
    status.push(h("span", { class: "badge badge-amber" }, t("memberTimedOutUntil", { date: formatDate(member.timedOutUntil) })));
  }
  for (const entry of history.tempRoles ?? []) {
    status.push(
      h("span", { class: "badge badge-accent" }, icon("clock", "icon tiny"), t("memberTempRole", { role: `@${entry.roleName ?? entry.roleId}`, date: formatDate(entry.expiresAt) })),
    );
  }
  if (history.quarantine) {
    status.push(h("span", { class: "badge badge-amber" }, icon("lock", "icon tiny"), t("memberQuarantined", { date: formatDate(history.quarantine.since) })));
  }
  if (user.bot) {
    status.push(h("span", { class: "badge badge-accent" }, t("memberBot")));
  }
  if (accountAgeDays < NEW_ACCOUNT_DAYS) {
    status.push(h("span", { class: "badge badge-amber" }, icon("alert", "icon tiny"), t("memberNewAccount")));
  }

  const header = h(
    "section",
    { class: "card member-header" },
    personAvatar(user, "lg"),
    h(
      "div",
      { class: "member-names" },
      h("h1", {}, user.displayName ?? user.id),
      h("span", { class: "muted" }, [user.username ? `@${user.username}` : null, user.id].filter(Boolean).join(" · ")),
      h("div", { class: "badges" }, status),
    ),
    h(
      "button",
      {
        class: "ghost small push-end",
        type: "button",
        onclick: async () => {
          try {
            await navigator.clipboard.writeText(user.id);
            toast(t("memberIdCopied"));
          } catch {
            toast(user.id);
          }
        },
      },
      icon("copy", "icon small"), t("memberCopyId"),
    ),
  );

  const totalCases = Object.values(history.caseCounts).reduce((sum, count) => sum + count, 0);
  const tiles = h(
    "div",
    { class: "stats dev-stats" },
    tile("cake", "blue", formatAgo(user.createdAt), t("memberAccountCreated"), formatDate(user.createdAt)),
    tile(
      "userPlus",
      "green",
      member?.joinedAt ? formatAgo(member.joinedAt) : "—",
      t("memberJoinedServer"),
      member?.joinedAt ? formatDate(member.joinedAt) : t("memberNotInServer"),
    ),
    tile("repeat", "amber", formatNumber(history.joins), t("memberTimesJoined"), t("memberTimesJoinedSub")),
    tile("folder", "pink", formatNumber(totalCases), t("statCases"), null, totalCases > 0 ? casesLink : undefined),
    history.level
      ? tile(
          "trophy",
          "purple",
          t("levelsLevel", { level: history.level.level }),
          t("memberLevel"),
          t("memberLevelSub", { rank: formatNumber(history.level.rank), xp: formatNumber(history.level.xp) }),
          canManageGuild(data) ? `/g/${guildId}/levels` : undefined,
        )
      : null,
  );

  const summary = CASE_ACTIONS.filter((action) => history.caseCounts[action]).map((action) =>
    h("span", { class: `pill act-${action}` }, `${t(`action_${action}`)} · ${formatNumber(history.caseCounts[action])}`),
  );
  const caseList =
    history.cases.length === 0
      ? h("p", { class: "muted empty" }, t("memberNoCases"))
      : h(
          "ul",
          { class: "timeline" },
          history.cases.map((entry) =>
            h(
              "li",
              { class: `act-${entry.action}` },
              h("span", { class: "timeline-dot", "aria-hidden": "true" }),
              h(
                "div",
                { class: "timeline-body" },
                h(
                  "div",
                  { class: "timeline-head" },
                  actionPill(entry),
                  entry.durationMs ? h("span", { class: "duration" }, icon("clock", "icon tiny"), formatDuration(entry.durationMs)) : null,
                  h(
                    "span",
                    { class: "muted" },
                    h("a", { class: "case-number-link", href: caseLink(guildId, entry.number), "aria-label": t("caseOpen", { number: entry.number }) }, `#${entry.number}`),
                    ` · ${formatDate(entry.createdAt)}`,
                  ),
                ),
                h("p", { class: "timeline-reason" }, entry.reason ?? h("em", { class: "muted" }, t("noReason"))),
                h(
                  "span",
                  { class: "muted timeline-by" },
                  t("memberCaseBy", { name: entry.moderatorId === "0" ? t("unknown") : (entry.moderatorTag ?? entry.moderatorId) }),
                ),
              ),
            ),
          ),
        );

  const roles =
    member && member.roles.length > 0
      ? h(
          "div",
          { class: "role-chips" },
          member.roles.map((role) => h("span", { class: "role-chip" }, roleDot(role), role.name)),
        )
      : h("p", { class: "muted empty" }, t(member ? "memberNoRoles" : "memberNotInServer"));

  const events =
    history.events.length === 0
      ? h("p", { class: "muted empty" }, t("memberNoEvents"))
      : h(
          "ul",
          { class: "recent" },
          history.events.map((event) =>
            h(
              "li",
              {},
              h("span", { class: `badge ${event.kind === "join" ? "badge-cyan" : ""}` }, t(`memberEvent_${event.kind}`)),
              h("span", { class: "recent-text" }, formatDate(event.at)),
              h("span", { class: "muted recent-date" }, formatAgo(event.at)),
            ),
          ),
        );

  const ticketList =
    history.tickets.length === 0
      ? h("p", { class: "muted empty" }, t("memberNoTickets"))
      : h(
          "ul",
          { class: "recent" },
          history.tickets.map((ticket) =>
            h(
              "li",
              {},
              h("span", { class: `badge ${ticket.closedAt ? "" : "badge-cyan"}` }, t(ticket.closedAt ? "memberTicketClosed" : "memberTicketOpen")),
              h(
                "span",
                { class: "recent-text" },
                h("a", { href: ticketLink(guildId, ticket.number) }, `#${ticket.number}`),
                h("span", { class: "muted" }, ticket.subject),
              ),
              h("span", { class: "muted recent-date" }, formatDay(ticket.createdAt)),
            ),
          ),
        );

  show(
    guildLayout(
      data,
      "members",
      h("a", { class: "back", href: `/g/${guildId}/members` }, t("memberBackToSearch")),
      header,
      history.banned?.reason ? h("p", { class: "tip danger" }, t("memberBanReason", { reason: history.banned.reason })) : null,
      history.quarantine
        ? h(
            "p",
            { class: "tip" },
            icon("lock"),
            h(
              "span",
              {},
              t("memberQuarantineInfo", { count: history.quarantine.roleIds.length }),
              history.quarantine.reason ? ` ${t("memberQuarantineReason", { reason: history.quarantine.reason })}` : "",
            ),
          )
        : null,
      tiles,
      h(
        "div",
        { class: "grid-2 member-grid" },
        card(
          t("memberCases"),
          "folder",
          "pink",
          summary.length > 0 ? h("div", { class: "badges member-summary" }, summary) : null,
          caseList,
          totalCases > history.cases.length ? h("p", { class: "help" }, t("memberMoreCases", { count: formatNumber(history.cases.length) })) : null,
          totalCases > 0 ? h("a", { class: "button ghost small", href: casesLink }, t("memberOpenInCases")) : null,
        ),
        h(
          "div",
          { class: "stack" },
          card(t("memberRoles"), "layers", "purple", roles),
          card(t("memberTickets"), "ticket", "blue", ticketList),
          card(t("memberJoinsLeaves"), "logout", "green", events, h("p", { class: "help" }, t("memberJoinsLeavesHelp"))),
        ),
      ),
    ),
  );
}

// --- Tickets -----------------------------------------------------------------------

const ticketLink = (guildId, number) => `/g/${guildId}/tickets?ticket=${number}`;
const TICKET_STATUSES = ["open", "closed", "all"];

// "★★★★☆" with the number for screen readers.
const ratingStars = (rating) => h("span", { class: "rating-stars", title: t("ticketsRatingOf", { rating }), "aria-label": t("ticketsRatingOf", { rating }) }, "★".repeat(rating) + "☆".repeat(5 - rating));

function ticketBadge(ticket) {
  return h("span", { class: `badge ${ticket.closedAt ? "" : "badge-cyan"}` }, t(ticket.closedAt ? "memberTicketClosed" : "memberTicketOpen"));
}

// A person on a ticket: their name (or ID), linking to their history.
const ticketPerson = (guildId, id, name) => (id ? h("a", { href: memberLink(guildId, id) }, name ?? id) : h("span", { class: "muted" }, "—"));

function ticketRow(guildId, ticket) {
  return h(
    "li",
    {},
    h(
      "a",
      { class: "ticket-row", href: ticketLink(guildId, ticket.number) },
      h("strong", { class: "ticket-number" }, `#${ticket.number}`),
      h(
        "span",
        { class: "ticket-main" },
        h("span", { class: "ticket-subject" }, ticket.subject.replace(/\*\*/g, "").replace(/\n+/g, " · ")),
        h(
          "span",
          { class: "muted" },
          [
            ticket.category,
            ticket.userName ?? ticket.userId,
            formatDate(ticket.createdAt),
            ticket.hasTranscript ? t("ticketsMessages", { count: formatNumber(ticket.messageCount ?? 0) }) : null,
            ticket.claimedBy ? t("ticketsClaimedByName", { name: ticket.claimedByName ?? ticket.claimedBy }) : null,
          ]
            .filter(Boolean)
            .join(" · "),
        ),
      ),
      ticket.rating ? ratingStars(ticket.rating) : null,
      ticketBadge(ticket),
    ),
  );
}

// --- Ticket panel editor ------------------------------------------------------------
//
// The panel's look (tickets/panel.js) and its categories (tickets/categories.js),
// edited together with a live preview of the panel and of a new ticket's first
// message. Saving updates the posted panel in place.

const MAX_CATEGORY_QUESTIONS = 5;
const TICKET_BUTTON_STYLES = ["primary", "secondary", "success", "danger"];
const newCategoryId = () => Math.random().toString(36).slice(2, 10) || "c1";

// Saved questions used to be plain text.
const ticketQuestion = (question) =>
  typeof question === "string"
    ? { label: question, placeholder: null, style: "paragraph", required: true, minLength: null, maxLength: null }
    : { placeholder: null, style: "paragraph", required: true, minLength: null, maxLength: null, ...question };

const ticketStyleSelect = (className, value, keyPrefix) =>
  h(
    "select",
    { class: className },
    TICKET_BUTTON_STYLES.map((style) => h("option", { value: style, selected: style === (value ?? "primary") }, t(`${keyPrefix}${style}`))),
  );

const ticketField = (labelKey, control, extraClass = "") =>
  h("label", { class: `field ${extraClass}`.trim() }, h("span", { class: "field-label" }, t(labelKey)), control);

function ticketQuestionRow(question, onRemove) {
  const value = ticketQuestion(question ?? { label: "" });
  const number = (className, current, min) => h("input", { class: className, type: "number", min, max: 1000, step: 1, value: current ?? "", placeholder: "—" });
  const row = h(
    "div",
    { class: "question-row" },
    h(
      "div",
      { class: "question-grid" },
      ticketField("ticketQuestionLabel", h("input", { class: "question-label", type: "text", maxLength: 45, required: true, value: value.label, placeholder: t("ticketQuestionLabelPlaceholder") })),
      ticketField("ticketQuestionHint", h("input", { class: "question-hint", type: "text", maxLength: 100, value: value.placeholder ?? "", placeholder: t("ticketFormHintDefault") })),
      ticketField(
        "ticketQuestionSize",
        h(
          "select",
          { class: "question-style" },
          h("option", { value: "short", selected: value.style === "short" }, t("ticketQuestionShort")),
          h("option", { value: "paragraph", selected: value.style !== "short" }, t("ticketQuestionParagraph")),
        ),
      ),
      ticketField("ticketQuestionMin", number("question-min", value.minLength, 0), "question-number"),
      ticketField("ticketQuestionMax", number("question-max", value.maxLength, 1), "question-number"),
    ),
    h(
      "div",
      { class: "toolbar" },
      h("label", { class: "switch" }, h("input", { class: "question-required", type: "checkbox", checked: value.required }), h("span", {}, t("ticketQuestionRequired"))),
      h("span", { class: "grow" }),
      h("button", { class: "ghost small", type: "button", onclick: () => onRemove(row) }, t("tagRemove")),
    ),
  );
  return row;
}

function readTicketQuestions(container) {
  const number = (input) => (input.value.trim() === "" ? null : Number(input.value));
  return [...container.querySelectorAll(".question-row")].map((row) => ({
    label: row.querySelector(".question-label").value.trim(),
    placeholder: row.querySelector(".question-hint").value.trim() || null,
    style: row.querySelector(".question-style").value,
    required: row.querySelector(".question-required").checked,
    minLength: number(row.querySelector(".question-min")),
    maxLength: number(row.querySelector(".question-max")),
  }));
}

// Several roles at once, compact enough for each ticket type: the chosen ones
// as chips with a remove button, and a dropdown to add another. `emptyKey`
// says what having none means. Changes fire "input", so forms refresh.
// Read the choice back with readRoleChooser().
const MAX_TICKET_ROLES = 10;

function roleChooser({ className, roles, value = [], emptyKey, labelKey, max = MAX_TICKET_ROLES }) {
  const chosen = [...new Set(value)];
  const chips = h("div", { class: "role-chips" });
  const empty = h("span", { class: "muted small-text" }, t(emptyKey));
  const add = h("select", { class: "role-chooser-add", "aria-label": t(labelKey) });
  const element = h("div", { class: `role-chooser ${className}` }, chips, add);
  const roleName = (id) => roles.find((role) => role.id === id)?.label ?? t("unknownOption", { id });
  const changed = () => element.dispatchEvent(new Event("input", { bubbles: true }));
  function draw() {
    chips.replaceChildren(
      ...(chosen.length === 0
        ? [empty]
        : inRoleOrder(chosen, roles).map((id) => {
            const chip = h(
              "span",
              { class: "badge role-chip", "data-id": id },
              h("span", {}, roleName(id)),
              h(
                "button",
                {
                  type: "button",
                  class: "role-chip-remove",
                  title: t("tagRemove"),
                  "aria-label": `${t("tagRemove")} ${roleName(id)}`,
                  onclick: () => {
                    chosen.splice(chosen.indexOf(id), 1);
                    draw();
                    changed();
                  },
                },
                "×",
              ),
            );
            return chip;
          })),
    );
    const left = roles.filter((role) => !chosen.includes(role.id));
    add.replaceChildren(
      h("option", { value: "" }, chosen.length >= max ? t("ticketRolesFull", { max }) : t("ticketRolesAdd")),
      ...left.map((role) => h("option", { value: role.id }, role.label)),
    );
    add.disabled = chosen.length >= max || left.length === 0;
  }
  add.addEventListener("change", (event) => {
    event.stopPropagation();
    if (add.value && chosen.length < max) {
      chosen.push(add.value);
      draw();
      changed();
    }
  });
  draw();
  return element;
}

const readRoleChooser = (element) => [...element.querySelectorAll(":scope > .role-chips > .role-chip")].map((chip) => chip.dataset.id);

// Up to this many roles in a "Role to ping" setting (feeds, form feeds, bump
// reminders); the server checks the same limit.
const MAX_PING_ROLES = 10;

// The roles a saved feed or setting pings: its list, or the one role saved
// before lists.
const pingRolesOf = (value) => value?.roleIds ?? (value?.roleId ? [value.roleId] : []);

// A "Role to ping" setting: the chosen roles as chips in the server's order,
// and a menu to add more. A div, not a label: a label would pass its clicks
// to the first chip's remove button. Read it with readRoleChooser(chooser).
function pingRolesField({ labelKey, helpKey, roles, value = [], emptyKey }) {
  const chooser = roleChooser({ className: "ping-roles", roles, value, emptyKey, labelKey, max: MAX_PING_ROLES });
  const element = h(
    "div",
    { class: "field" },
    h("span", { class: "field-label" }, t(labelKey)),
    chooser,
    helpKey ? h("span", { class: "help" }, t(helpKey)) : null,
  );
  return { chooser, element };
}

// A category's saved staff roles: the list, or the one role saved before lists.
const categoryStaff = (category) => category.staffRoleIds ?? (category.staffRoleId ? [category.staffRoleId] : []);

function categoryRow(category, roles, onRemove) {
  const value = category ?? { id: newCategoryId(), label: "", emoji: null, description: null, staffRoleIds: [], openRoleIds: [], style: "primary", intro: null, nameFormat: null, pingStaff: null, questions: [] };
  const questions = editableList({
    items: (value.questions ?? []).map(ticketQuestion),
    max: MAX_CATEGORY_QUESTIONS,
    makeRow: ticketQuestionRow,
    focus: ".question-label",
    emptyKey: "ticketQuestionsNone",
    addKey: "ticketQuestionAdd",
  });
  const ping = value.pingStaff === true ? "on" : value.pingStaff === false ? "off" : "";
  const staff = roleChooser({ className: "category-staff", roles, value: categoryStaff(value), emptyKey: "ticketCategoryStaffDefault", labelKey: "ticketCategoryStaff" });
  const openers = roleChooser({ className: "category-open", roles, value: value.openRoleIds ?? [], emptyKey: "ticketCategoryOpenDefault", labelKey: "ticketCategoryOpen" });
  const row = h(
    "details",
    { class: "category-row", "data-id": value.id, open: !category },
    h(
      "summary",
      {},
      h("span", { class: "category-title" }, value.emoji ? `${value.emoji} ` : "", value.label || t("ticketCategoryNew")),
      h("span", { class: "muted" }, t("ticketCategoryQuestionCount", { count: (value.questions ?? []).length })),
    ),
    h(
      "div",
      { class: "category-grid" },
      ticketField("ticketCategoryLabel", h("input", { class: "category-label", type: "text", maxLength: 80, required: true, value: value.label, placeholder: t("ticketCategoryLabelPlaceholder") })),
      ticketField("ticketCategoryEmoji", h("input", { class: "category-emoji", type: "text", maxLength: 64, value: value.emoji ?? "", placeholder: "🐞" }), "category-emoji-field"),
      ticketField("ticketCategoryStyle", ticketStyleSelect("category-style", value.style, "ticketButtonStyle_")),
    ),
    h(
      "div",
      { class: "category-grid category-roles" },
      h("div", { class: "field" }, h("span", { class: "field-label" }, t("ticketCategoryStaff")), staff, h("span", { class: "help" }, t("ticketCategoryStaffHelp"))),
      h("div", { class: "field" }, h("span", { class: "field-label" }, t("ticketCategoryOpen")), openers, h("span", { class: "help" }, t("ticketCategoryOpenHelp"))),
    ),
    ticketField("ticketCategoryDescription", h("input", { class: "category-description", type: "text", maxLength: 200, value: value.description ?? "", placeholder: t("ticketCategoryDescriptionPlaceholder") })),
    ticketField(
      "ticketCategoryIntro",
      withVariables(h("textarea", { class: "category-intro", rows: 2, maxLength: 1500, placeholder: t("ticketCategoryFollowPanel") }, value.intro ?? ""), "ticket", { preview: false }),
    ),
    h(
      "div",
      { class: "category-grid" },
      ticketField(
        "ticketCategoryNameFormat",
        withVariables(h("input", { class: "category-name-format", type: "text", maxLength: 90, value: value.nameFormat ?? "", placeholder: t("ticketCategoryFollowPanel") }), "ticket", { preview: false }),
      ),
      ticketField(
        "ticketCategoryPing",
        h(
          "select",
          { class: "category-ping" },
          h("option", { value: "", selected: ping === "" }, t("ticketCategoryPingPanel")),
          h("option", { value: "on", selected: ping === "on" }, t("ticketCategoryPingOn")),
          h("option", { value: "off", selected: ping === "off" }, t("ticketCategoryPingOff")),
        ),
      ),
    ),
    h("div", { class: "toolbar" }, h("strong", { class: "grow" }, t("ticketCategoryQuestions")), questions.count, questions.addButton),
    h("p", { class: "help" }, t("ticketCategoryQuestionsHelp", { max: MAX_CATEGORY_QUESTIONS })),
    questions.empty,
    h("div", { class: "question-list" }, questions.list),
    h("div", { class: "toolbar" }, h("span", { class: "grow" }), h("button", { class: "ghost small danger-text", type: "button", onclick: () => onRemove(row) }, t("ticketCategoryRemove"))),
  );
  // The summary follows the label as it's typed.
  row.addEventListener("input", () => {
    const emoji = row.querySelector(".category-emoji").value.trim();
    const label = row.querySelector(".category-label").value.trim();
    row.querySelector(".category-title").textContent = `${emoji ? `${emoji} ` : ""}${label || t("ticketCategoryNew")}`;
    row.querySelector("summary .muted").textContent = t("ticketCategoryQuestionCount", { count: row.querySelectorAll(".question-row").length });
  });
  return row;
}

function readTicketCategories(form) {
  const categories = [...form.querySelectorAll(".category-row")].map((row) => {
    const ping = row.querySelector(".category-ping").value;
    return {
      id: row.dataset.id,
      label: row.querySelector(".category-label").value.trim(),
      emoji: row.querySelector(".category-emoji").value.trim() || null,
      description: row.querySelector(".category-description").value.trim() || null,
      staffRoleIds: readRoleChooser(row.querySelector(".category-staff")),
      openRoleIds: readRoleChooser(row.querySelector(".category-open")),
      style: row.querySelector(".category-style").value,
      intro: row.querySelector(".category-intro").value.trim() || null,
      nameFormat: row.querySelector(".category-name-format").value.trim() || null,
      pingStaff: ping === "on" ? true : ping === "off" ? false : null,
      questions: readTicketQuestions(row),
    };
  });
  return categories.length > 0 ? categories : null;
}

function readTicketLook(form) {
  const value = (id) => form.querySelector(`#${id}`).value.trim() || null;
  return {
    title: value("tkTitle"),
    description: value("tkDescription"),
    color: readColorChooser(form, "tkColor"),
    authorName: value("tkAuthor"),
    authorIconUrl: value("tkAuthorIcon"),
    imageUrl: value("tkImage"),
    thumbnailUrl: value("tkThumbnail"),
    footer: value("tkFooter"),
    layout: form.querySelector("#tkLayout").value,
    menuPlaceholder: value("tkMenuPlaceholder"),
    buttonLabel: value("tkButtonLabel"),
    buttonEmoji: value("tkButtonEmoji"),
    buttonStyle: form.querySelector("#tkButtonStyle").value,
    intro: value("tkIntro"),
    nameFormat: value("tkNameFormat"),
    pingStaff: form.querySelector("#tkPingStaff").checked,
    mode: form.querySelector("#tkMode").value,
    categoryId: value("tkCategory"),
    onClose: form.querySelector("#tkOnClose").value,
    closedCategoryId: value("tkClosedCategory"),
  };
}

// Fills {user}, {number}… with example values, for the preview.
const ticketSample = (text, values) => fillVariables(text, "ticket", values);

const ticketPreviewButton = (style, emoji, label) =>
  h("span", { class: `discord-button ${style}` }, emoji ? h("span", { "aria-hidden": "true" }, emoji.startsWith("<") ? "🙂" : emoji) : null, label);

// The posted panel as Discord would show it.
function ticketPanelPreview(look, categories, data, defaults) {
  const described = look.layout === "menu" && categories.length > 0 ? [] : categories.filter((category) => category.description);
  const message = embedPreview(
    {
      content: "",
      embed: {
        title: look.title || defaults.title,
        url: "",
        description: look.description || defaults.description,
        color: look.color ?? defaults.color,
        author: { name: look.authorName ?? "", icon_url: look.authorIconUrl ?? "" },
        footer: { text: look.footer ?? "" },
        image: { url: look.imageUrl ?? "" },
        thumbnail: { url: look.thumbnailUrl ?? "" },
        fields: described.map((category) => ({ name: `${category.emoji ? `${category.emoji} ` : ""}${category.label || t("ticketCategoryNew")}`, value: category.description, inline: false })),
      },
    },
    data,
  );
  let components;
  if (categories.length === 0) {
    components = h("div", { class: "discord-button-row" }, ticketPreviewButton(look.buttonStyle, look.buttonEmoji ?? "🎫", look.buttonLabel || defaults.buttonLabel));
  } else if (look.layout === "menu") {
    components = h(
      "div",
      { class: "discord-select" },
      h("span", { class: "discord-select-box" }, h("span", {}, look.menuPlaceholder || defaults.menuPlaceholder), icon("chevronDown", "icon small")),
      h(
        "ul",
        { class: "discord-select-options" },
        categories.map((category) =>
          h(
            "li",
            {},
            category.emoji ? h("span", { class: "discord-select-emoji", "aria-hidden": "true" }, category.emoji.startsWith("<") ? "🙂" : category.emoji) : null,
            h("span", {}, h("strong", {}, category.label || t("ticketCategoryNew")), category.description ? h("span", { class: "muted" }, category.description.slice(0, 100)) : null),
          ),
        ),
      ),
    );
  } else {
    const rows = [];
    for (let index = 0; index < categories.length; index += 5) {
      rows.push(
        h(
          "div",
          { class: "discord-button-row" },
          categories.slice(index, index + 5).map((category) => ticketPreviewButton(category.style, category.emoji, category.label || t("ticketCategoryNew"))),
        ),
      );
    }
    components = rows;
  }
  message.querySelector(".discord-body").append(h("div", { class: "discord-buttons" }, components));
  return message;
}

// A new ticket's first message, for the first category (or the single button).
// `panelStaff` is the panel's staff roles.
function ticketWelcomePreview(look, category, data, defaults, panelStaff = []) {
  const modRole = data.settings.modRoleId ?? data.settings.staffRoleId ?? null;
  const staffRoles = category?.staffRoleIds?.length > 0 ? category.staffRoleIds : panelStaff.length > 0 ? panelStaff : modRole ? [modRole] : [];
  const staffRoleId = staffRoles[0] ?? null;
  const values = {
    user: `@${t("ticketSampleUsername")}`,
    username: t("ticketSampleUsername"),
    number: "7",
    staff: staffRoles.length > 0 ? staffRoles.map((id) => `<@&${id}>`).join(" ") : defaults.staffWord,
    category: category?.label ?? "",
    server: data.guild.name,
  };
  const intro = category?.intro || look.intro;
  const ping = category?.pingStaff ?? look.pingStaff;
  let content = intro ? ticketSample(intro, values) : ticketSample(staffRoleId ? defaults.intro : defaults.introNoStaff, values);
  if (ping && staffRoleId && !content.includes(values.staff)) {
    content = `${content}\n${values.staff}`;
  }
  const questions = (category?.questions ?? []).filter((question) => question.label);
  const subject = questions.length > 0 ? questions.map((question, index) => `**${question.label}**\n${index === 0 ? t("ticketSampleAnswer") : "…"}`).join("\n\n") : t("ticketSampleAnswer");
  const thread = ticketSample(category?.nameFormat || look.nameFormat || defaults.nameFormat, { ...values, user: t("ticketSampleUsername"), number: "0007", category: category?.label || "ticket" }).slice(0, 100);
  const message = embedPreview(
    {
      content,
      embed: {
        title: category?.label || defaults.subject,
        url: "",
        description: subject,
        color: defaults.brandColor ?? defaults.color,
        author: { name: "", icon_url: "" },
        footer: { text: "" },
        image: { url: "" },
        thumbnail: { url: "" },
        fields: [],
      },
    },
    data,
  );
  message.querySelector(".discord-body").append(h("div", { class: "discord-buttons" }, h("div", { class: "discord-button-row" }, ticketPreviewButton("secondary", "🔒", defaults.closeButton), ticketPreviewButton("primary", "🙋", defaults.claimButton))));
  return h(
    "div",
    {},
    h("p", { class: "discord-thread-name" }, icon("hash", "icon small"), h("span", {}, thread)),
    message,
    h("p", { class: "help" }, ping && staffRoleId ? t("ticketPreviewPings") : t("ticketPreviewNoPing")),
  );
}

// A colour chooser: the browser's colour picker (it has an eyedropper in most
// browsers), an eyedropper button where the browser offers one, a hex code box and
// quick swatches. With nothing chosen it shows `fallback` and follows it; read the
// choice back with readColorChooser(). Every change fires "input" so forms refresh.
const HEX_COLOR = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

function normalHex(text) {
  const match = HEX_COLOR.exec(text.trim());
  if (!match) {
    return null;
  }
  const digits = match[1].length === 3 ? [...match[1]].map((digit) => digit + digit).join("") : match[1];
  return `#${digits.toLowerCase()}`;
}

function colorChooser({ id, value, fallback, followKey, resetKey, swatches: palette = EMBED_SWATCHES, reset: canReset = true }) {
  const native = h("input", { id, type: "color", value: hexColor(value ?? fallback), "aria-label": t("embedColor") });
  const hex = h("input", {
    id: `${id}Hex`,
    class: "color-hex",
    type: "text",
    value: hexColor(value ?? fallback).toUpperCase(),
    maxLength: 7,
    spellcheck: false,
    autocomplete: "off",
    "aria-label": t("colorHex"),
  });
  const status = h("span", { class: "help color-status" });
  const reset = h("button", { type: "button", class: "ghost small" }, icon("refresh", "icon small"), h("span", {}, t(resetKey)));
  const element = h("div", { class: "color-chooser" });
  element.dataset.custom = String(value !== null && value !== undefined);

  const update = () => {
    const custom = element.dataset.custom === "true";
    reset.hidden = !custom;
    status.textContent = custom ? "" : t(followKey, { hex: hexColor(fallback).toUpperCase() });
  };
  // Sets the colour from the picker, a swatch, the eyedropper or a reset.
  const choose = (color, custom) => {
    native.value = color;
    hex.value = color.toUpperCase();
    hex.setCustomValidity("");
    element.dataset.custom = String(custom);
    update();
    element.dispatchEvent(new Event("input", { bubbles: true }));
  };

  native.addEventListener("input", (event) => {
    event.stopPropagation();
    choose(native.value, true);
  });
  // Typing: a full hex code applies straight away; anything else is flagged and
  // the last good colour stays until it's fixed.
  hex.addEventListener("input", () => {
    const color = normalHex(hex.value);
    hex.setCustomValidity(color ? "" : t("colorHexInvalid"));
    if (color) {
      native.value = color;
      element.dataset.custom = "true";
      update();
    }
  });
  hex.addEventListener("blur", () => {
    const color = normalHex(hex.value);
    if (color) {
      hex.value = color.toUpperCase();
    }
  });
  reset.addEventListener("click", () => choose(hexColor(fallback), false));

  const swatches = palette.map((swatch) => {
    const button = h("button", { type: "button", class: "swatch", title: swatch, "aria-label": swatch, onclick: () => choose(swatch, true) });
    button.style.setProperty("--swatch", swatch);
    return button;
  });
  // Chrome and Edge can pick any colour on the screen; elsewhere the colour box's
  // own picker is the way in.
  const dropper =
    "EyeDropper" in window
      ? h(
          "button",
          {
            type: "button",
            class: "ghost small icon-button",
            title: t("colorEyedropper"),
            "aria-label": t("colorEyedropper"),
            onclick: async () => {
              try {
                const { sRGBHex } = await new window.EyeDropper().open();
                const color = normalHex(sRGBHex);
                if (color) {
                  choose(color, true);
                }
              } catch {
                // Closed with Escape: keep the colour as it was.
              }
            },
          },
          icon("pipette", "icon small"),
        )
      : null;

  element.append(h("div", { class: "color-chooser-row" }, native, hex, dropper, h("div", { class: "swatches" }, swatches), canReset ? reset : null), status);
  update();
  return element;
}

// The chosen colour as a number, or null while it follows the fallback.
function readColorChooser(form, id) {
  const chooser = form.querySelector(`#${id}`).closest(".color-chooser");
  return chooser.dataset.custom === "true" ? colorNumber(form.querySelector(`#${id}`).value) : null;
}

// The Tickets page's editor, for people who can change settings: a wizard that
// walks through the panel one step at a time, with the previews alongside. Every
// step can be opened from the step bar, and Save works from any of them.
const TICKET_STEPS = [
  { id: "setup", titleKey: "ticketSectionSetup", helpKey: "ticketStepSetupHelp", icon: "users", tone: "green" },
  { id: "place", titleKey: "ticketSectionPlace", helpKey: "ticketStepPlaceHelp", icon: "folder", tone: "blue" },
  { id: "panel", titleKey: "ticketSectionPanel", helpKey: "ticketStepPanelHelp", icon: "image", tone: "purple" },
  { id: "types", titleKey: "ticketCategories", helpKey: "ticketCategoriesHelp", icon: "layers", tone: "purple" },
  { id: "pick", titleKey: "ticketSectionPick", helpKey: "ticketStepPickHelp", icon: "list", tone: "blue" },
  { id: "new", titleKey: "ticketSectionNew", helpKey: "ticketStepNewHelp", icon: "ticket", tone: "cyan" },
  { id: "review", titleKey: "ticketSectionReview", helpKey: "ticketStepReviewHelp", icon: "check", tone: "green" },
];

// `panel` is { id ("main", a panel's ID, or null for a new one), channelId,
// staffRoleIds, openRoleIds, look, categories }. `onSaved(panelId)` runs
// after a save, with the settings already updated.
function ticketPanelEditor(guildId, data, panel, { onSaved }) {
  const defaults = data.ticketDefaults;
  const look = panel.look ?? {};
  const isMain = panel.id === "main";
  const posted = Boolean(panel.channelId);
  // Staff roles and who can open: any role but @everyone and bots' own roles.
  const roles = data.roles.filter((role) => role.id !== guildId && !role.managed).map((role) => roleItem(role));
  const textChannels = data.channels.filter((channel) => channel.type === CHANNEL.TEXT).map((channel) => channelItem(channel, data.channels));
  const channel = picker({ id: "tkChannel", options: textChannels, value: panel.channelId ?? "", emptyLabel: isMain ? t("ticketPanelNotPosted") : t("ticketPanelPickChannel") });
  channel.required = !isMain;
  const staffRoles = roleChooser({ className: "panel-staff", roles, value: panel.staffRoleIds ?? [], emptyKey: "ticketPanelStaffDefault", labelKey: "ticketPanelStaff" });
  const openRoles = roleChooser({ className: "panel-open", roles, value: panel.openRoleIds ?? [], emptyKey: "ticketPanelOpenDefault", labelKey: "ticketPanelOpen" });
  const categories = editableList({
    items: panel.categories ?? [],
    limitKey: "ticketCategories",
    makeRow: (category, remove) => categoryRow(category, roles, remove),
    focus: ".category-label",
    emptyKey: "ticketCategoriesNone",
    addKey: "ticketCategoriesAdd",
  });
  const input = (id, current, attributes = {}) => h("input", { id, type: "text", value: current ?? "", ...attributes });

  const color = colorChooser({ id: "tkColor", value: look.color, fallback: defaults.color, followKey: "ticketColorFollowing", resetKey: "ticketColorReset" });
  const layout = h(
    "select",
    { id: "tkLayout" },
    h("option", { value: "buttons", selected: look.layout !== "menu" }, t("ticketLayoutButtons")),
    h("option", { value: "menu", selected: look.layout === "menu" }, t("ticketLayoutMenu")),
  );
  const layoutField = field("ticketLayout", "ticketLayoutHelp", layout);
  const menuField = field("ticketMenuPlaceholder", null, input("tkMenuPlaceholder", look.menuPlaceholder, { maxLength: 150, placeholder: defaults.menuPlaceholder }));
  const singleButton = h(
    "div",
    { class: "category-grid" },
    ticketField("ticketButtonLabel", input("tkButtonLabel", look.buttonLabel, { maxLength: 80, placeholder: defaults.buttonLabel })),
    ticketField("ticketCategoryEmoji", input("tkButtonEmoji", look.buttonEmoji, { maxLength: 64, placeholder: "🎫" }), "category-emoji-field"),
    ticketField("ticketCategoryStyle", (() => {
      const select = ticketStyleSelect("", look.buttonStyle, "ticketButtonStyle_");
      select.id = "tkButtonStyle";
      return select;
    })()),
  );
  const singleHelp = h("p", { class: "help" }, t("ticketSingleButtonHelp"));
  const pingStaff = h("input", { id: "tkPingStaff", type: "checkbox", role: "switch", checked: look.pingStaff !== false, "aria-label": t("ticketPingStaff") });

  // Where tickets go: private threads, or channels of their own in a category
  // (like the big ticket bots), and what happens when one closes.
  const categoryItems = data.channels.filter((entry) => entry.type === CHANNEL.CATEGORY).map((entry) => ({ id: entry.id, label: `${channelPrefix(entry)}${entry.name}` }));
  const categoryName = (id) => categoryItems.find((entry) => entry.id === id)?.label ?? t("unknownOption", { id });
  const mode = h(
    "select",
    { id: "tkMode" },
    h("option", { value: "thread", selected: look.mode !== "channel" }, t("ticketModeThread")),
    h("option", { value: "channel", selected: look.mode === "channel" }, t("ticketModeChannel")),
  );
  const openCategory = picker({ id: "tkCategory", options: categoryItems, value: look.categoryId ?? "", emptyLabel: t("ticketCategoryParentDefault") });
  const onClose = h(
    "select",
    { id: "tkOnClose" },
    h("option", { value: "delete", selected: look.onClose !== "keep" }, t("ticketOnCloseDelete")),
    h("option", { value: "keep", selected: look.onClose === "keep" }, t("ticketOnCloseKeep")),
  );
  const closedCategory = picker({ id: "tkClosedCategory", options: categoryItems, value: look.closedCategoryId ?? "", emptyLabel: t("ticketClosedCategoryNone") });
  const openCategoryField = field("ticketOpenCategory", "ticketOpenCategoryHelp", openCategory);
  const closedCategoryField = field("ticketClosedCategory", "ticketClosedCategoryHelp", closedCategory);
  const modeHelp = h("p", { class: "help" });
  const onCloseHelp = h("p", { class: "help" });

  const panelPreview = h("div", { class: "embed-preview" });
  const welcomePreview = h("div", { class: "embed-preview" });
  const reviewList = h("dl", { class: "wizard-review" });
  const save = h("button", { class: "primary", type: "submit" }, t("save"));
  const back = h("button", { class: "ghost", type: "button", onclick: () => go(current - 1) }, icon("chevronLeft", "icon small"), h("span", {}, t("wizardBack")));
  const next = h("button", { class: "primary", type: "button", onclick: () => checkStep(current) && go(current + 1) }, h("span", {}, t("wizardNext")), icon("chevronRight", "icon small"));
  const position = h("span", { class: "muted wizard-position" });
  const summaryCount = h("span", { class: "muted" });
  const saveHelp = h("p", { class: "help" });

  const stepBodies = {
    setup: [
      field("ticketPanelChannel", isMain ? "ticketPanelChannelMainHelp" : "ticketPanelChannelHelp", channel),
      h("div", { class: "field" }, h("span", { class: "field-label" }, t("ticketPanelStaff")), staffRoles, h("span", { class: "help" }, t("ticketPanelStaffHelp"))),
      h("div", { class: "field" }, h("span", { class: "field-label" }, t("ticketPanelOpen")), openRoles, h("span", { class: "help" }, t("ticketPanelOpenHelp"))),
    ],
    place: [field("ticketMode", null, mode), modeHelp, openCategoryField, field("ticketOnClose", null, onClose), onCloseHelp, closedCategoryField],
    panel: [
      h("div", { class: "field" }, h("span", { class: "field-label" }, t("embedColor")), color),
      h("p", { class: "help" }, t("ticketColorHelp")),
      h("div", { class: "embed-grid" }, field("embedAuthor", null, input("tkAuthor", look.authorName, { maxLength: 256 })), field("embedAuthorIcon", null, input("tkAuthorIcon", look.authorIconUrl, { placeholder: "https://…" }))),
      field("embedTitle", null, input("tkTitle", look.title, { maxLength: 256, placeholder: defaults.title })),
      field("embedDescription", "embedDescriptionHelp", h("textarea", { id: "tkDescription", rows: 4, maxLength: 4096, placeholder: defaults.description }, look.description ?? "")),
      h("div", { class: "embed-grid" }, field("embedImage", null, input("tkImage", look.imageUrl, { placeholder: "https://…" })), field("embedThumbnail", null, input("tkThumbnail", look.thumbnailUrl, { placeholder: "https://…" }))),
      field("embedFooter", null, input("tkFooter", look.footer, { maxLength: 2048 })),
    ],
    types: [h("div", { class: "toolbar" }, h("span", { class: "grow" }), categories.count, categories.addButton), categories.empty, categories.list],
    pick: [layoutField, menuField, singleHelp, singleButton],
    new: [
      field("ticketIntro", "ticketPlaceholdersHelp", withVariables(h("textarea", { id: "tkIntro", rows: 3, maxLength: 1500, placeholder: defaults.intro }, look.intro ?? ""), "ticket", { preview: false })),
      field("ticketNameFormat", "ticketNameFormatHelp", withVariables(input("tkNameFormat", look.nameFormat, { maxLength: 90, placeholder: defaults.nameFormat }), "ticket", { preview: false })),
      h(
        "label",
        { class: "switch-card" },
        h("span", { class: "switch-text" }, h("strong", {}, t("ticketPingStaff")), h("span", { class: "help" }, t("ticketPingStaffHelp"))),
        h("span", { class: "switch" }, pingStaff),
      ),
    ],
    review: [reviewList, saveHelp],
  };
  const sections = TICKET_STEPS.map((step, index) =>
    h(
      "div",
      { class: "editor-section wizard-panel", id: `tk-step-${step.id}`, role: "group", "aria-labelledby": `tk-step-title-${step.id}`, hidden: index !== 0 },
      h("h3", { class: "editor-section-title", id: `tk-step-title-${step.id}` }, iconChip(step.icon, step.tone, "sm"), t(step.titleKey)),
      h("p", { class: "help" }, t(step.helpKey)),
      ...stepBodies[step.id],
    ),
  );
  const stepButtons = TICKET_STEPS.map((step, index) =>
    h(
      "button",
      { type: "button", class: "wizard-step", "aria-controls": `tk-step-${step.id}`, "aria-label": t(step.titleKey), title: t(step.titleKey), onclick: () => go(index) },
      h("span", { class: "wizard-step-number", "aria-hidden": "true" }, String(index + 1)),
      h("span", { class: "wizard-step-label" }, t(step.titleKey)),
    ),
  );
  const stepBar = h("ol", { class: "wizard-steps", "aria-label": t("ticketPanelEditor") }, stepButtons.map((button) => h("li", {}, button)));

  // Steps you've been through are ticked; the open one is marked current.
  let current = 0;
  const seen = new Set([0]);
  function go(index, focus = true) {
    current = Math.max(0, Math.min(TICKET_STEPS.length - 1, index));
    seen.add(current);
    sections.forEach((section, number) => (section.hidden = number !== current));
    stepButtons.forEach((button, number) => {
      button.classList.toggle("done", seen.has(number) && number !== current);
      if (number === current) {
        button.setAttribute("aria-current", "step");
      } else {
        button.removeAttribute("aria-current");
      }
    });
    const last = current === TICKET_STEPS.length - 1;
    back.disabled = current === 0;
    next.hidden = last;
    save.classList.toggle("primary", last);
    save.classList.toggle("ghost", !last);
    position.textContent = t("wizardPosition", { step: current + 1, total: TICKET_STEPS.length });
    if (focus) {
      sections[current].querySelector(".editor-section-title").scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }

  // Shows the browser's message on the step's first unfinished field.
  const firstInvalid = (root) => [...root.querySelectorAll("input, select, textarea")].find((element) => !element.checkValidity());
  function showInvalid(element) {
    const step = sections.findIndex((section) => section.contains(element));
    go(step, false);
    element.closest("details")?.setAttribute("open", "");
    element.reportValidity();
  }
  function checkStep(index) {
    const invalid = firstInvalid(sections[index]);
    if (invalid) {
      showInvalid(invalid);
      return false;
    }
    return true;
  }

  const channelName = (id) => {
    const found = data.channels.find((entry) => entry.id === id);
    return found ? `#${found.name}` : t("unknownOption", { id });
  };
  const readPanel = () => ({
    channelId: channel.value || null,
    staffRoleIds: readRoleChooser(staffRoles),
    openRoleIds: readRoleChooser(openRoles),
    look: readTicketLook(form),
    categories: readTicketCategories(form) ?? [],
  });

  const form = h(
    "form",
    {
      class: "ticket-editor wizard",
      noValidate: true,
      oninput: () => refresh(),
      onchange: () => refresh(),
      onsubmit: async (event) => {
        event.preventDefault();
        // Hidden steps can't show the browser's message, so open the step first.
        const invalid = firstInvalid(form);
        if (invalid) {
          showInvalid(invalid);
          return;
        }
        setBusy(save, true);
        try {
          const body = readPanel();
          const result = await api(panel.id ? `/api/guilds/${guildId}/ticket-panels/${panel.id}` : `/api/guilds/${guildId}/ticket-panels`, {
            method: panel.id ? "PUT" : "POST",
            body,
          });
          data.settings = result.settings;
          state.cache = { guildId, data, at: Date.now() };
          state.unsaved = false;
          toast(body.channelId ? t("ticketPanelSavedIn", { channel: channelName(body.channelId) }) : t("ticketPanelSaved"));
          onSaved(result.panel.id);
        } catch (error) {
          failed(error);
        } finally {
          setBusy(save, false);
        }
      },
    },
    stepBar,
    ...sections,
    h("div", { class: "toolbar wizard-nav" }, back, position, h("span", { class: "grow" }), save, next),
  );

  // The last step: everything at a glance, each line a way back to its step.
  function review(now, kinds) {
    const edit = (stepId) =>
      h("button", { type: "button", class: "ghost small", onclick: () => go(TICKET_STEPS.findIndex((step) => step.id === stepId)) }, icon("edit", "icon small"), h("span", {}, t("wizardEdit")));
    const chip = h("span", { class: "color-dot" });
    chip.style.setProperty("--swatch", hexColor(now.color ?? defaults.color));
    const roleNames = (ids, emptyKey) => (ids.length > 0 ? inRoleOrder(ids, roles).map((id) => roles.find((role) => role.id === id)?.label ?? t("unknownOption", { id })).join(", ") : t(emptyKey));
    const where = readPanel();
    const lines = [
      ["setup", t("ticketPanelChannel"), where.channelId ? channelName(where.channelId) : t("ticketPanelNotPosted")],
      ["setup", t("ticketPanelStaff"), roleNames(where.staffRoleIds, "ticketPanelStaffDefault")],
      ["setup", t("ticketPanelOpen"), roleNames(where.openRoleIds, "ticketPanelOpenDefault")],
      [
        "place",
        t("ticketMode"),
        now.mode === "channel" ? `${t("ticketModeChannel")} · ${now.categoryId ? categoryName(now.categoryId) : t("ticketCategoryParentDefault")}` : t("ticketModeThread"),
      ],
      [
        "place",
        t("ticketOnClose"),
        now.onClose === "keep" && now.mode === "channel" && now.closedCategoryId
          ? `${t("ticketOnCloseKeep")} · ${categoryName(now.closedCategoryId)}`
          : t(now.onClose === "keep" ? "ticketOnCloseKeep" : "ticketOnCloseDelete"),
      ],
      ["panel", t("ticketSectionPanel"), h("span", {}, chip, `${now.title || defaults.title} · ${hexColor(now.color ?? defaults.color).toUpperCase()}`)],
      ["types", t("ticketCategories"), kinds.length > 0 ? kinds.map((kind) => `${kind.emoji ? `${kind.emoji} ` : ""}${kind.label || t("ticketCategoryNew")}`).join(", ") : t("ticketReviewNoTypes")],
      ["pick", t("ticketSectionPick"), kinds.length === 0 ? t("ticketReviewSingle", { label: now.buttonLabel || defaults.buttonLabel }) : t(now.layout === "menu" ? "ticketLayoutMenu" : "ticketLayoutButtons")],
      ["new", t("ticketNameFormat"), now.nameFormat || (now.mode === "channel" ? defaults.channelNameFormat : defaults.nameFormat)],
      ["new", t("ticketPingStaff"), t(now.pingStaff ? "featureOn" : "featureOff")],
    ];
    reviewList.replaceChildren(...lines.map(([stepId, label, value]) => h("div", { class: "wizard-review-row" }, h("dt", {}, label), h("dd", {}, value), edit(stepId))));
  }

  function refresh(changed = true) {
    const now = readTicketLook(form);
    const kinds = readTicketCategories(form) ?? [];
    const hasCategories = kinds.length > 0;
    const asChannel = now.mode === "channel";
    openCategoryField.hidden = !asChannel;
    closedCategoryField.hidden = !asChannel || now.onClose !== "keep";
    modeHelp.textContent = t(asChannel ? "ticketModeChannelHelp" : "ticketModeThreadHelp");
    onCloseHelp.textContent = t(now.onClose === "keep" ? (asChannel ? "ticketOnCloseKeepChannelHelp" : "ticketOnCloseKeepThreadHelp") : "ticketOnCloseDeleteHelp");
    form.querySelector("#tkNameFormat").placeholder = asChannel ? (defaults.channelNameFormat ?? defaults.nameFormat) : defaults.nameFormat;
    menuField.hidden = !hasCategories || now.layout !== "menu";
    layoutField.hidden = !hasCategories;
    singleButton.hidden = hasCategories;
    singleHelp.hidden = hasCategories;
    panelPreview.replaceChildren(ticketPanelPreview(now, kinds, data, defaults));
    welcomePreview.replaceChildren(ticketWelcomePreview(now, kinds[0] ?? null, data, defaults, readRoleChooser(staffRoles)));
    const target = channel.value;
    saveHelp.textContent = !target
      ? t("ticketSaveNoPanel")
      : target === panel.channelId
        ? t("ticketSaveUpdatesPanel")
        : posted
          ? t("ticketSaveMovesPanel", { channel: channelName(target) })
          : t("ticketSavePostsPanel", { channel: channelName(target) });
    for (const preview of [panelPreview, welcomePreview]) {
      preview.querySelectorAll("[data-color]").forEach((element) => element.style.setProperty("--embed-color", element.dataset.color || "transparent"));
    }
    review(now, kinds);
    summaryCount.textContent = t("ticketCategoriesSummary", { count: kinds.length });
    if (changed) {
      state.unsaved = true;
    }
  }

  const editor = h(
    "details",
    { class: "card collapsible", open: true },
    h(
      "summary",
      {},
      iconChip("edit", "purple"),
      h("span", { class: "card-title" }, panel.id ? t("ticketPanelEditing", { name: ticketPanelLabel(panel, defaults) }) : t("ticketPanelNewTitle")),
      summaryCount,
    ),
    h(
      "div",
      { class: "embed-layout" },
      form,
      h(
        "aside",
        { class: "embed-side" },
        card(t("ticketPreviewPanel"), "eye", "green", panelPreview),
        card(t("ticketPreviewWelcome"), "message", "blue", welcomePreview),
      ),
    ),
  );
  go(0, false);
  refresh(false);
  return editor;
}

// A panel's name in lists: its title, or the default one.
const ticketPanelLabel = (panel, defaults) => panel.look?.title || defaults.title;

// Every ticket panel as the editor takes it: the main one first (from the
// settings it always had), then the others.
function ticketPanelsOf(data) {
  const main = data.settings.tickets ?? {};
  return [
    {
      id: "main",
      channelId: main.channelId ?? null,
      messageId: main.messageId ?? null,
      staffRoleIds: main.staffRoleIds ?? [],
      openRoleIds: main.openRoleIds ?? [],
      look: data.settings.ticketPanel ?? {},
      categories: data.settings.ticketCategories ?? [],
    },
    ...(Array.isArray(data.settings.ticketPanels) ? data.settings.ticketPanels : []),
  ];
}

// The Tickets page's panels: a list with a New panel button, and the editor
// for the one picked (the main panel to start with).
function ticketPanelManager(guildId, data) {
  const defaults = data.ticketDefaults;
  const max = defaults.maxPanels ?? 10;
  const listBody = h("div", { class: "ticket-panels" });
  const countPill = h("span", { class: "count-pill" });
  const editorSlot = h("div", {});
  const newButton = h("button", { class: "primary small", type: "button", onclick: () => pick(null) }, icon("plus", "icon small"), t("ticketPanelNew"));
  let selected = "main";

  const channelName = (id) => {
    const found = data.channels.find((entry) => entry.id === id);
    return found ? `#${found.name}` : t("unknownOption", { id });
  };
  const roleNames = (ids) => inRoleOrder(ids, data.roles).map((id) => `@${data.roles.find((role) => role.id === id)?.name ?? t("unknownOption", { id })}`).join(", ");

  function savedSettings() {
    state.cache = { guildId, data, at: Date.now() };
    state.unsaved = false;
  }

  function list() {
    const panels = ticketPanelsOf(data);
    showLimitCount(countPill, "ticketPanels", panels.length, max);
    newButton.disabled = panels.length >= max || selected === null;
    listBody.replaceChildren(
      h(
        "ul",
        { class: "panel-list" },
        panels.map((panel) =>
          h(
            "li",
            { class: panel.id === selected ? "selected" : "" },
            h(
              "div",
              { class: "toolbar" },
              h("strong", { class: "grow" }, ticketPanelLabel(panel, defaults)),
              panel.id === "main" ? h("span", { class: "badge" }, t("ticketPanelMain")) : null,
              h("span", { class: panel.channelId ? "muted" : "badge warn" }, panel.channelId ? channelName(panel.channelId) : t("ticketPanelNotPosted")),
              panel.channelId && panel.messageId
                ? h("a", { class: "button ghost small", href: `https://discord.com/channels/${guildId}/${panel.channelId}/${panel.messageId}`, target: "_blank", rel: "noopener noreferrer" }, t("rolePanelOpen"))
                : null,
              h("button", { class: "ghost small", type: "button", disabled: panel.id === selected, onclick: () => pick(panel.id) }, t("embedEdit")),
              panel.id !== "main" || panel.channelId
                ? h("button", { class: "ghost small danger", type: "button", onclick: () => remove(panel) }, t(panel.id === "main" ? "ticketPanelTakeDown" : "delete"))
                : null,
            ),
            h(
              "p",
              { class: "muted small-text" },
              [
                t("ticketPanelTypesCount", { count: (panel.categories ?? []).length }),
                panel.staffRoleIds?.length > 0 ? t("ticketPanelStaffList", { roles: roleNames(panel.staffRoleIds) }) : t("ticketPanelStaffDefault"),
                panel.openRoleIds?.length > 0 ? t("ticketPanelOpenList", { roles: roleNames(panel.openRoleIds) }) : null,
              ]
                .filter(Boolean)
                .join(" · "),
            ),
          ),
        ),
      ),
    );
  }

  // Opens the editor for a panel ("main", an ID, or null for a new one).
  function pick(panelId) {
    if (state.unsaved && !confirm(t("ticketPanelSwitchUnsaved"))) {
      return;
    }
    state.unsaved = false;
    selected = panelId;
    const panel = panelId === null ? { id: null, channelId: null, staffRoleIds: [], openRoleIds: [], look: {}, categories: [] } : ticketPanelsOf(data).find((entry) => entry.id === panelId);
    if (!panel) {
      return pick("main");
    }
    editorSlot.replaceChildren(
      ticketPanelEditor(guildId, data, panel, {
        onSaved: (savedId) => {
          savedSettings();
          selected = savedId;
          pick(savedId);
        },
      }),
    );
    list();
    if (panelId !== "main" || panel.channelId) {
      editorSlot.scrollIntoView({ block: "start", behavior: "smooth" });
    }
    return undefined;
  }

  async function remove(panel) {
    const name = ticketPanelLabel(panel, defaults);
    if (!confirm(t(panel.id === "main" ? "ticketPanelTakeDownConfirm" : "ticketPanelDeleteConfirm", { title: name }))) {
      return;
    }
    try {
      const result = await api(`/api/guilds/${guildId}/ticket-panels/${panel.id}`, { method: "DELETE" });
      data.settings = result.settings;
      savedSettings();
      toast(t(panel.id === "main" ? "ticketPanelTakenDown" : "ticketPanelDeleted"));
      pick(panel.id === selected && panel.id !== "main" ? "main" : selected ?? "main");
    } catch (error) {
      failed(error);
    }
  }

  pick("main");
  return h(
    "div",
    { class: "ticket-panel-manager" },
    card(t("ticketPanelsTitle"), "layers", "purple", h("div", { class: "toolbar" }, h("p", { class: "help grow" }, t("ticketPanelsHelp", { max })), countPill, newButton), listBody),
    editorSlot,
  );
}

// The last 30 days of tickets, above the list.
function ticketStats(stats, openCount) {
  return [
    tile("inbox", "cyan", formatNumber(openCount), t("ticketsStatOpen")),
    tile("ticket", "accent", formatNumber(stats.opened), t("ticketsStatOpened"), t("ticketsStat30Days")),
    tile("check", "green", formatNumber(stats.closed), t("ticketsStatClosed"), t("ticketsStat30Days")),
    tile("clock", "amber", stats.averageFirstResponseMs === null ? "–" : formatDuration(stats.averageFirstResponseMs), t("ticketsStatFirstReply"), t("ticketsStat30Days")),
    tile(
      "star",
      "pink",
      stats.averageRating === null ? "–" : new Intl.NumberFormat(state.language, { maximumFractionDigits: 1 }).format(stats.averageRating),
      t("ticketsStatRating"),
      t("ticketsStatRatings", { count: formatNumber(stats.ratings) }),
    ),
  ];
}

// Auto-close after inactivity and ratings (tickets/support.js).
function ticketSupportCard(guildId, data) {
  const saved = data.settings.ticketSupport ?? { autoCloseHours: 0, ratings: false };
  const hours = h("input", { id: "ticketAutoClose", type: "number", min: 0, max: 720, step: 1, value: String(saved.autoCloseHours), inputMode: "numeric" });
  const ratings = h("input", { id: "ticketRatings", type: "checkbox", role: "switch", checked: saved.ratings, "aria-label": t("ticketsRatings") });
  const save = h("button", { class: "primary", type: "submit" }, t("save"));
  const form = h(
    "form",
    {
      class: "stack",
      onsubmit: async (event) => {
        event.preventDefault();
        const autoCloseHours = Number(hours.value);
        if (!Number.isInteger(autoCloseHours) || autoCloseHours < 0 || autoCloseHours > 720) {
          hours.reportValidity();
          return;
        }
        setBusy(save, true);
        try {
          const result = await api(`/api/guilds/${guildId}/settings`, { method: "PUT", body: { ticketSupport: { autoCloseHours, ratings: ratings.checked } } });
          data.settings = result.settings;
          toast(t("saved"));
        } catch (error) {
          failed(error);
        } finally {
          setBusy(save, false);
        }
      },
    },
    field("ticketsAutoClose", "ticketsAutoCloseHelp", hours),
    h(
      "label",
      { class: "switch-card" },
      h("span", { class: "switch-text" }, h("strong", {}, t("ticketsRatings")), h("span", { class: "help" }, t("ticketsRatingsHelp"))),
      h("span", { class: "switch" }, ratings),
    ),
    h("div", { class: "toolbar" }, save),
  );
  return card(t("ticketsSupportTitle"), "sliders", "purple", form);
}

// Closed tickets whose thread or channel is still in Discord (closed before
// tickets were deleted on close, or kept by their panel): one button deletes
// them, a batch at a time. Their transcripts stay. Hidden while there are none.
function ticketCleanupCard(guildId) {
  const text = h("p", { class: "help" });
  const button = h("button", { class: "danger", type: "button" }, icon("archive", "icon small"), h("span", {}, t("ticketsCleanupButton")));
  const box = card(t("ticketsCleanupTitle"), "archive", "amber", text, h("div", { class: "toolbar" }, button));
  box.hidden = true;
  let count = 0;
  const update = (leftOver) => {
    count = leftOver;
    box.hidden = count === 0;
    text.textContent = t("ticketsCleanupHelp", { count: formatNumber(count) });
  };
  button.addEventListener("click", async () => {
    if (!confirm(t("ticketsCleanupConfirm", { count: formatNumber(count) }))) {
      return;
    }
    setBusy(button, true);
    let deleted = 0;
    try {
      // A batch per request; stops when none are left, or one fails.
      for (;;) {
        const result = await api(`/api/guilds/${guildId}/tickets/cleanup`, { method: "POST", body: {} });
        deleted += result.deleted;
        update(result.leftOver);
        if (result.failed > 0) {
          toast(t("ticketsCleanupFailed", { count: formatNumber(deleted) }));
          return;
        }
        if (result.remaining === 0) {
          break;
        }
      }
      toast(t("ticketsCleanupDone", { count: formatNumber(deleted) }));
    } catch (error) {
      failed(error);
    } finally {
      setBusy(button, false);
    }
  });
  return { card: box, update };
}

async function showTicketList(guildId, data, query) {
  const status = TICKET_STATUSES.includes(query.get("status")) ? query.get("status") : "all";
  const userId = /^\d{17,20}$/.test(query.get("user") ?? "") ? query.get("user") : "";
  const go = (changes) => {
    const next = new URLSearchParams({ status, user: userId, ...changes });
    [...next.entries()].forEach(([key, value]) => (value === "" || (key === "status" && value === "all")) && next.delete(key));
    navigate(`/g/${guildId}/tickets${next.size > 0 ? `?${next}` : ""}`);
  };
  const userInput = h("input", {
    type: "search",
    class: "grow",
    value: userId,
    inputMode: "numeric",
    placeholder: t("ticketsUserPlaceholder"),
    "aria-label": t("ticketsUserPlaceholder"),
  });
  const filters = h(
    "form",
    {
      class: "card toolbar ticket-filters",
      onsubmit: (event) => {
        event.preventDefault();
        go({ user: userInput.value.trim() });
      },
    },
    segmented(
      t("ticketsStatus"),
      TICKET_STATUSES.map((value) => ({ value, text: t(`ticketsStatus_${value}`) })),
      status,
      (value) => go({ status: value }),
    ),
    userInput,
    h("button", { class: "primary", type: "submit" }, icon("search", "icon small"), t("search")),
  );
  const list = h("ul", { class: "ticket-list" });
  const more = h("button", { class: "ghost", type: "button", hidden: true }, t("loadMore"));
  const summary = h("p", { class: "help" });
  const empty = h("p", { class: "muted empty", hidden: true }, t("ticketsNone"));
  const statsRow = h("div", { class: "stats", "aria-busy": "true" });
  const cleanup = canManageGuild(data) ? ticketCleanupCard(guildId) : null;
  let before = null;
  const load = async () => {
    setBusy(more, true);
    try {
      const params = new URLSearchParams({ status });
      if (userId) {
        params.set("user", userId);
      }
      if (before) {
        params.set("before", before);
      }
      const page = await api(`/api/guilds/${guildId}/tickets?${params}`);
      if (statsRow.hasAttribute("aria-busy") && page.stats) {
        statsRow.removeAttribute("aria-busy");
        statsRow.replaceChildren(...ticketStats(page.stats, page.openCount));
        cleanup?.update(page.leftOver ?? 0);
      }
      list.append(...page.tickets.map((ticket) => ticketRow(guildId, ticket)));
      summary.textContent = t(page.panel ? "ticketsSummary" : "ticketsSummaryNoPanel", { count: formatNumber(page.openCount) });
      empty.hidden = list.children.length > 0;
      before = page.next;
      more.hidden = !page.next;
    } finally {
      setBusy(more, false);
    }
  };
  more.addEventListener("click", () => load().catch(failed));
  // Managers get two views: the tickets themselves, and the setup (panels,
  // auto-close, clean-up). A server with no panel posted yet starts on Setup.
  const canSetUp = canManageGuild(data) && Boolean(data.ticketDefaults || data.settings);
  const posted = Boolean(data.settings) && ticketPanelsOf(data).some((panel) => panel.channelId);
  const views = canSetUp
    ? pageViews("tickets", { views: ["list", "setup"], initial: posted ? "list" : "setup", labelKey: "ticketsViewLabel", textKey: (view) => `ticketsView_${view}` })
    : null;
  const inList = (element) => (views ? onlyIn("list", element) : element);
  show(
    guildLayout(
      data,
      "tickets",
      pageHero("tickets", t("ticketsIntro"), data, views?.control),
      inList(statsRow),
      inList(staffLinkCard(guildId)),
      canManageGuild(data) && data.ticketDefaults ? onlyIn("setup", ticketPanelManager(guildId, data)) : null,
      canManageGuild(data) && data.settings ? onlyIn("setup", ticketSupportCard(guildId, data)) : null,
      cleanup?.card ? onlyIn("setup", cleanup.card) : null,
      inList(filters),
      inList(card(t("page_tickets"), "ticket", "cyan", summary, empty, list, h("div", { class: "center" }, more))),
    ),
  );
  views?.apply();
  await load();
}

// One ticket's history, oldest first: what happened, who did it, and when.
function ticketHistory(guildId, events) {
  if (events.length === 0) {
    return h("p", { class: "muted empty" }, t("ticketsHistoryNone"));
  }
  return h(
    "ul",
    { class: "timeline" },
    events.map((entry) =>
      h(
        "li",
        { class: `tk-${entry.event}` },
        h("span", { class: "timeline-dot", "aria-hidden": "true" }),
        h(
          "div",
          { class: "timeline-body" },
          h("div", { class: "timeline-head" }, h("strong", {}, t(`ticketEvent_${entry.event}`)), h("span", { class: "muted" }, formatDate(entry.at))),
          entry.people.length > 0
            ? h("p", { class: "timeline-reason" }, entry.people.flatMap((person, index) => [index > 0 ? ", " : null, ticketPerson(guildId, person.id, person.name)]))
            : null,
          entry.detail ? h("p", { class: "timeline-reason" }, entry.detail) : null,
          h(
            "span",
            { class: "muted timeline-by" },
            entry.actorId ? [t("ticketsHistoryBy"), " ", ticketPerson(guildId, entry.actorId, entry.actorName)] : t("ticketsHistoryAutomatic"),
          ),
        ),
      ),
    ),
  );
}

async function showTicket(guildId, data, number) {
  const { ticket, transcript, transcriptPage = null, events = [] } = await api(`/api/guilds/${guildId}/tickets/${number}`);
  // The page's address may carry its link-preview key (?k=…).
  const pageWith = (param) => `${transcriptPage}${transcriptPage.includes("?") ? "&" : "?"}${param}`;
  const facts = [
    [t("ticketsOpenedBy"), ticketPerson(guildId, ticket.userId, ticket.userName)],
    [t("ticketsOpened"), formatDate(ticket.createdAt)],
    ticket.closedAt ? [t("ticketsClosedBy"), ticketPerson(guildId, ticket.closedBy, ticket.closedByName)] : null,
    ticket.closedAt ? [t("ticketsClosed"), formatDate(ticket.closedAt)] : null,
    ticket.closeReason ? [t("ticketsReason"), ticket.closeReason] : null,
    ticket.claimedBy ? [t("ticketsClaimedBy"), ticketPerson(guildId, ticket.claimedBy, ticket.claimedByName)] : null,
    ticket.firstResponseAt ? [t("ticketsFirstReply"), formatDuration(ticket.firstResponseAt - ticket.createdAt)] : null,
    ticket.rating ? [t("ticketsRating"), ratingStars(ticket.rating)] : null,
    ticket.aiPriority ? [t("ticketsAiPriority"), t(`aiPriority_${ticket.aiPriority}`)] : null,
    ticket.aiTriageSummary ? [t("ticketsAiTriage"), ticket.aiTriageSummary] : null,
    ticket.aiSummary ? [t("ticketsAiSummary"), ticket.aiSummary] : null,
  ].filter(Boolean);
  const actions = h(
    "div",
    { class: "toolbar" },
    ticket.threadId
      ? h("a", { class: "button ghost small", href: `https://discord.com/channels/${guildId}/${ticket.threadId}`, target: "_blank", rel: "noopener" }, icon("external", "icon small"), t("ticketsOpenThread"))
      : null,
    transcriptPage ? h("a", { class: "button ghost small", href: transcriptPage, target: "_blank", rel: "noopener" }, icon("external", "icon small"), t("ticketsOpenPage")) : null,
    transcriptPage ? h("a", { class: "button ghost small", href: pageWith("download=1"), download: "" }, icon("download", "icon small"), t("ticketsDownloadPage")) : null,
    transcript !== null ? h("a", { class: "button ghost small", href: `/api/guilds/${guildId}/tickets/${number}?download=1` }, icon("download", "icon small"), t("ticketsDownload")) : null,
  );
  show(
    guildLayout(
      data,
      "tickets",
      h("a", { class: "back", href: `/g/${guildId}/tickets` }, t("ticketsBack")),
      h(
        "section",
        { class: "card" },
        h("div", { class: "toolbar" }, h("h1", { class: "grow ticket-title" }, `#${ticket.number}`), ticketBadge(ticket)),
        h("p", { class: "ticket-subject-full" }, ticket.subject),
        h("dl", { class: "facts" }, facts.flatMap(([label, value]) => [h("dt", {}, label), h("dd", {}, value)])),
        actions,
      ),
      card(t("ticketsHistory"), "clock", "purple", ticketHistory(guildId, events)),
      card(
        t("ticketsTranscript"),
        "file",
        "blue",
        transcript === null
          ? h("p", { class: "muted" }, t(ticket.closedAt ? "ticketsNoTranscript" : "ticketsTranscriptLater"))
          : transcriptPage
            ? [
                h("p", { class: "help" }, t("ticketsTranscriptHelp")),
                // The page has no scripts; links in it open in a new tab.
                h("iframe", {
                  class: "transcript-frame",
                  src: pageWith("embed=1"),
                  title: t("ticketsTranscript"),
                  loading: "lazy",
                  referrerpolicy: "no-referrer",
                  sandbox: "allow-popups allow-popups-to-escape-sandbox allow-same-origin",
                }),
              ]
            : h("pre", { class: "transcript" }, transcript),
      ),
    ),
  );
}

async function showTickets(guildId) {
  const query = new URLSearchParams(location.search);
  const data = await loadGuild(guildId);
  const number = Number.parseInt(query.get("ticket") ?? "", 10);
  return Number.isInteger(number) && number > 0 ? showTicket(guildId, data, number) : showTicketList(guildId, data, query);
}

// --- Staff statistics ------------------------------------------------------------

// The time ranges, in days (0 = all time): 7 days, 2 weeks, 1 month, 3
// months, 6 months, 1 year, all time.
const STAFF_STATS_RANGES = [7, 14, 30, 90, 180, 365, 0];
const STAFF_KINDS = ["cases", "claimed", "closed", "reports", "appeals"];
const STAFF_KIND_ICONS = { cases: "folder", claimed: "ticket", closed: "check", reports: "flag", appeals: "inbox" };
const STAFF_KIND_TONES = { cases: "pink", claimed: "cyan", closed: "green", reports: "red", appeals: "amber" };
const staffStatsUrl = (guildId, days) => `/g/${guildId}/staff${days !== undefined && days !== 30 ? `?days=${days}` : ""}`;
const staffKindCount = (entry, kind) =>
  ({
    cases: entry.cases.total,
    claimed: entry.tickets.claimed,
    closed: entry.tickets.closed,
    reports: entry.reports.handled,
    appeals: entry.appeals.accepted + entry.appeals.denied,
  })[kind];

// The Tickets page points here for the per-person figures.
function staffLinkCard(guildId) {
  return h(
    "a",
    { class: "card staff-link", href: staffStatsUrl(guildId) },
    iconChip("trophy", "amber", "sm"),
    h("span", { class: "grow" }, h("strong", {}, t("staffLinkTitle")), h("span", { class: "muted" }, t("staffLinkHelp"))),
    icon("chevronRight", "icon small"),
  );
}

const ratingText = (rating) => new Intl.NumberFormat(state.language, { maximumFractionDigits: 1 }).format(rating);
const staffName = (guildId, entry, href = memberLink(guildId, entry.userId)) => h("a", { class: "board-name grow", href }, h("strong", {}, entry.userName ?? entry.userId));

// Each kind of work over time, stacked; the legend chips show or hide kinds.
function staffActivityChart(timeline) {
  const hidden = new Set();
  const box = h("div", { class: "chart staff-chart" });
  const count = timeline.starts.length;
  const daily = timeline.size <= DAY_MS;
  const label = (index) => {
    const start = timeline.starts[index];
    if (daily) {
      return formatDay(start);
    }
    const end = Math.min(Date.now(), start + timeline.size - 1);
    return `${formatDay(start)} – ${formatDay(end)}`;
  };
  const draw = () => {
    const totals = timeline.starts.map((_, index) => STAFF_KINDS.reduce((sum, kind) => sum + (hidden.has(kind) ? 0 : timeline.series[kind][index]), 0));
    const max = Math.max(1, ...totals);
    const width = 10;
    const height = 100;
    const bars = timeline.starts.map((_, index) => {
      let y = height;
      const kinds = STAFF_KINDS.filter((kind) => !hidden.has(kind) && timeline.series[kind][index] > 0);
      const segments = kinds.map((kind) => {
        const size = (timeline.series[kind][index] / max) * (height - 4);
        y -= size;
        return svg("rect", { x: index * width + 1.5, y: y.toFixed(2), width: width - 3, height: size.toFixed(2), rx: 1.5, class: `seg sk-${kind}` });
      });
      const summary = totals[index] === 0 ? t("staffChartNothing") : kinds.map((kind) => `${t(`staffKind_${kind}`)}: ${formatNumber(timeline.series[kind][index])}`).join(", ");
      return svg("g", { class: "bar" }, svg("title", {}, `${label(index)} · ${summary}`), svg("rect", { x: index * width, y: 0, width, height, class: "bar-hit" }), segments);
    });
    const grid = [0.25, 0.5, 0.75].map((fraction) => svg("line", { x1: 0, x2: count * width, y1: height * fraction, y2: height * fraction, class: "grid" }));
    box.replaceChildren(
      h("span", { class: "chart-max" }, formatNumber(max)),
      svg("svg", { viewBox: `0 0 ${count * width} ${height}`, preserveAspectRatio: "none", role: "img", "aria-label": t("staffChartTitle") }, grid, bars),
      h(
        "div",
        { class: "chart-axis" },
        h("span", {}, formatDay(timeline.starts[0])),
        count > 2 ? h("span", {}, formatDay(timeline.starts[Math.floor(count / 2)])) : null,
        h("span", {}, t("today")),
      ),
    );
  };
  const legend = h(
    "div",
    { class: "legend" },
    STAFF_KINDS.map((kind) =>
      h(
        "button",
        {
          type: "button",
          class: `legend-chip sk-${kind}`,
          "aria-pressed": "true",
          onclick: (event) => {
            const button = event.currentTarget;
            const showing = hidden.has(kind);
            if (showing) {
              hidden.delete(kind);
            } else {
              hidden.add(kind);
            }
            button.setAttribute("aria-pressed", String(showing));
            draw();
          },
        },
        h("span", { class: "legend-dot" }),
        t(`staffKind_${kind}`),
      ),
    ),
  );
  draw();
  return [legend, box, h("p", { class: "help" }, t(daily ? "staffChartDaily" : timeline.size === 7 * DAY_MS ? "staffChartWeekly" : "staffChartLonger"))];
}

// Everyone side by side; a column heading sorts by that column.
function staffTeamTable(guildId, staff) {
  let sortBy = "total";
  const columns = ["total", ...STAFF_KINDS];
  const value = (entry, column) => (column === "total" ? entry.total : staffKindCount(entry, column));
  const body = h("tbody", {});
  const head = h("tr", {});
  const draw = () => {
    const sorted = [...staff].sort((a, b) => value(b, sortBy) - value(a, sortBy) || b.total - a.total);
    head.replaceChildren(
      h("th", { scope: "col" }, t("staffColPerson")),
      ...columns.map((column) =>
        h(
          "th",
          { scope: "col", class: "num", "aria-sort": column === sortBy ? "descending" : "none" },
          h("button", { type: "button", class: "sort-head", onclick: () => ((sortBy = column), draw()) }, t(column === "total" ? "staffColTotal" : `staffKind_${column}`), column === sortBy ? " ↓" : ""),
        ),
      ),
    );
    body.replaceChildren(
      ...sorted.map((entry) =>
        h(
          "tr",
          {},
          h("td", { class: "staff-name" }, h("a", { href: memberLink(guildId, entry.userId) }, entry.userName ?? entry.userId)),
          columns.map((column) => h("td", { class: `num${value(entry, column) === 0 ? " muted" : ""}`, "data-label": t(column === "total" ? "staffColTotal" : `staffKind_${column}`) }, formatNumber(value(entry, column)))),
        ),
      ),
    );
  };
  draw();
  return h("div", { class: "table-wrap" }, h("table", { class: "table staff-table" }, h("thead", {}, head), body));
}

function staffTicketsList(guildId, staff) {
  const people = staff.filter((entry) => entry.tickets.claimed > 0 || entry.tickets.closed > 0).sort((a, b) => b.tickets.claimed - a.tickets.claimed || b.tickets.closed - a.tickets.closed);
  if (people.length === 0) {
    return h("p", { class: "muted empty" }, t("staffTicketsNone"));
  }
  const top = Math.max(1, ...people.map((entry) => entry.tickets.claimed));
  return h(
    "ol",
    { class: "leaderboard staff-board" },
    people.map((entry, index) =>
      h(
        "li",
        {},
        h("span", { class: `rank rank-${index + 1}` }, formatNumber(index + 1)),
        h(
          "a",
          { class: "board-name grow", href: memberLink(guildId, entry.userId) },
          h("strong", {}, entry.userName ?? entry.userId),
          h(
            "span",
            { class: "muted" },
            [
              t("ticketsStaffClosed", { count: formatNumber(entry.tickets.closed) }),
              entry.tickets.averageClaimMs === null ? null : t("ticketsStaffClaimTime", { time: formatDuration(entry.tickets.averageClaimMs) }),
              entry.tickets.averageRating === null ? null : t("ticketsStaffRating", { rating: ratingText(entry.tickets.averageRating), count: formatNumber(entry.tickets.ratings) }),
            ]
              .filter(Boolean)
              .join(" · "),
          ),
        ),
        h("span", { class: "progress board-progress", "aria-hidden": "true" }, fillBar("progress-fill", entry.tickets.claimed / top)),
        h("span", { class: "badge badge-accent staff-count" }, t("ticketsStaffClaimed", { count: formatNumber(entry.tickets.claimed) })),
      ),
    ),
  );
}

function staffModerationList(guildId, staff) {
  const people = staff.filter((entry) => entry.cases.total > 0).sort((a, b) => b.cases.total - a.cases.total);
  if (people.length === 0) {
    return h("p", { class: "muted empty" }, t("staffCasesNone"));
  }
  const casesLink = (userId) => `/g/${guildId}/cases?moderator=${userId}`;
  return h(
    "ol",
    { class: "leaderboard staff-board" },
    people.map((entry, index) =>
      h(
        "li",
        {},
        h("span", { class: `rank rank-${index + 1}` }, formatNumber(index + 1)),
        h(
          "span",
          { class: "board-name grow" },
          h("a", { href: casesLink(entry.userId) }, h("strong", {}, entry.userName ?? entry.userId)),
          h(
            "span",
            { class: "action-chips" },
            CASE_ACTIONS.filter((action) => entry.cases.actions[action]).map((action) => h("span", { class: `action-chip act-${action}` }, `${t(`action_${action}`)} ${formatNumber(entry.cases.actions[action])}`)),
          ),
        ),
        h("span", { class: "badge badge-accent staff-count" }, t("staffCasesCount", { count: formatNumber(entry.cases.total) })),
      ),
    ),
  );
}

function staffReportsList(guildId, staff) {
  const people = staff.filter((entry) => entry.reports.handled > 0 || entry.appeals.accepted + entry.appeals.denied > 0).sort((a, b) => staffKindCount(b, "reports") + staffKindCount(b, "appeals") - staffKindCount(a, "reports") - staffKindCount(a, "appeals"));
  if (people.length === 0) {
    return h("p", { class: "muted empty" }, t("staffReportsNone"));
  }
  return h(
    "ol",
    { class: "leaderboard staff-board" },
    people.map((entry, index) =>
      h(
        "li",
        {},
        h("span", { class: `rank rank-${index + 1}` }, formatNumber(index + 1)),
        h(
          "a",
          { class: "board-name grow", href: memberLink(guildId, entry.userId) },
          h("strong", {}, entry.userName ?? entry.userId),
          h(
            "span",
            { class: "muted" },
            [
              entry.reports.handled > 0
                ? t("staffReportsLine", {
                    count: formatNumber(entry.reports.handled),
                    deleted: formatNumber(entry.reports.outcomes.deleted ?? 0),
                    timedOut: formatNumber(entry.reports.outcomes.timedOut ?? 0),
                    dismissed: formatNumber(entry.reports.outcomes.dismissed ?? 0),
                  })
                : null,
              entry.appeals.accepted + entry.appeals.denied > 0 ? t("staffAppealsLine", { accepted: formatNumber(entry.appeals.accepted), denied: formatNumber(entry.appeals.denied) }) : null,
            ]
              .filter(Boolean)
              .join(" · "),
          ),
        ),
        h("span", { class: "badge badge-accent staff-count" }, formatNumber(entry.reports.handled + entry.appeals.accepted + entry.appeals.denied)),
      ),
    ),
  );
}

async function showStaffStats(guildId) {
  const query = new URLSearchParams(location.search);
  const asked = Number.parseInt(query.get("days") ?? "30", 10);
  const days = STAFF_STATS_RANGES.includes(asked) ? asked : 30;
  const [data, stats] = await Promise.all([loadGuild(guildId), api(`/api/guilds/${guildId}/staff-stats?days=${days}&tz=${new Date().getTimezoneOffset()}`)]);
  const range = segmented(
    t("staffRange"),
    STAFF_STATS_RANGES.map((value) => ({ value, text: t(`ticketsStaffRange_${value}`) })),
    days,
    (value) => navigate(staffStatsUrl(guildId, value), { replace: true }),
  );
  const { totals } = stats;
  const tiles = h(
    "div",
    { class: "stats staff-tiles" },
    STAFF_KINDS.map((kind) =>
      tile(
        STAFF_KIND_ICONS[kind],
        STAFF_KIND_TONES[kind],
        formatNumber(totals[kind]),
        t(`staffKind_${kind}`),
        // Members' ratings of the tickets closed in this time.
        kind === "closed" && totals.averageRating !== null ? t("ticketsStaffRating", { rating: ratingText(totals.averageRating), count: formatNumber(totals.ratings) }) : null,
      ),
    ),
    tile("clock", "blue", totals.averageClaimMs === null ? "–" : formatDuration(totals.averageClaimMs), t("staffTotalClaimTime")),
  );
  const empty = stats.total === 0;
  show(
    guildLayout(
      data,
      "staff",
      pageHero("staff", t("staffIntro"), data),
      h(
        "div",
        { class: "card toolbar staff-range" },
        h("p", { class: "help grow" }, t(days === 0 ? "staffRangeHelpAll" : "staffRangeHelp", { period: t(`ticketsStaffRange_${days}`), people: formatNumber(totals.staff) })),
        range,
      ),
      tiles,
      card(t("staffChartTitle"), "chart", "blue", ...staffActivityChart(stats.timeline)),
      card(
        t("staffTeamTitle"),
        "users",
        "purple",
        empty ? h("p", { class: "muted empty" }, t("staffNone")) : staffTeamTable(guildId, stats.staff),
        stats.total > stats.staff.length ? h("p", { class: "help" }, t("ticketsStaffMore", { count: formatNumber(stats.total - stats.staff.length) })) : null,
      ),
      h(
        "div",
        { class: "staff-cards" },
        card(t("ticketsStaffTitle"), "ticket", "cyan", h("p", { class: "help" }, t("staffTicketsHelp")), staffTicketsList(guildId, stats.staff)),
        card(t("staffCasesTitle"), "folder", "pink", h("p", { class: "help" }, t("staffCasesHelp")), staffModerationList(guildId, stats.staff)),
        card(t("staffReportsTitle"), "flag", "red", h("p", { class: "help" }, t("staffReportsHelp")), staffReportsList(guildId, stats.staff)),
      ),
    ),
  );
}

// --- Ban appeals -------------------------------------------------------------------

const MAX_APPEAL_QUESTIONS = 5;
const MAX_APPEAL_QUESTION_LENGTH = 200;
const APPEAL_FILTERS = ["open", "accepted", "denied", "all"];
const APPEAL_BADGES = { open: "badge-amber", accepted: "badge-green", denied: "badge-red" };
const appealLink = (guildId, number) => `/g/${guildId}/appeals?appeal=${number}`;
const appealPageUrl = (guildId) => `${location.origin}/appeal/${guildId}`;
const appealBadge = (appeal) => h("span", { class: `badge ${APPEAL_BADGES[appeal.status] ?? ""}` }, t(`appealStatus_${appeal.status}`));

function questionRow(question, onRemove) {
  const row = h(
    "div",
    { class: "reward-row" },
    icon("message"),
    h("input", {
      class: "appeal-question grow",
      type: "text",
      maxLength: MAX_APPEAL_QUESTION_LENGTH,
      required: true,
      placeholder: t("appealsQuestionPlaceholder"),
      value: question ?? "",
      "aria-label": t("appealsQuestion"),
    }),
    h("button", { class: "ghost small", type: "button", onclick: () => onRemove(row) }, t("tagRemove")),
  );
  return row;
}

function readAppeals(form) {
  return {
    enabled: form.querySelector("#appealsEnabled").checked,
    channelId: form.querySelector("#appealsChannelId").value || null,
    questions: [...form.querySelectorAll(".appeal-question")].map((input) => input.value.replace(/\s+/g, " ").trim()).filter(Boolean),
    cooldownDays: Number(form.querySelector("#appealsCooldown").value),
    roleIds: checkedList("appealRoles")(form) ?? [],
  };
}

function appealRow(guildId, appeal) {
  return h(
    "li",
    {},
    h(
      "a",
      { class: "ticket-row", href: appealLink(guildId, appeal.number) },
      h("strong", { class: "ticket-number" }, `#${appeal.number}`),
      h(
        "span",
        { class: "ticket-main" },
        h("span", { class: "ticket-subject" }, appeal.userName ?? appeal.userTag ?? appeal.userId),
        h("span", { class: "muted" }, [formatDate(appeal.createdAt), appeal.banReason].filter(Boolean).join(" · ")),
      ),
      appealBadge(appeal),
    ),
  );
}

// The appeals sent to the server, filtered by status, with "Load more".
function appealList(guildId) {
  let status = "open";
  let page = 0;
  const list = h("ul", { class: "ticket-list" });
  const empty = h("p", { class: "muted empty", hidden: true });
  const summary = h("p", { class: "help" });
  const more = h("button", { class: "ghost", type: "button", hidden: true }, t("loadMore"));
  const load = async ({ reset = false } = {}) => {
    if (reset) {
      page = 0;
      list.replaceChildren();
    }
    setBusy(more, true);
    try {
      const params = new URLSearchParams({ page: String(page) });
      if (status !== "all") {
        params.set("status", status);
      }
      const result = await api(`/api/guilds/${guildId}/appeals?${params}`);
      list.append(...result.appeals.map((appeal) => appealRow(guildId, appeal)));
      summary.textContent = t("appealsOpenCount", { count: formatNumber(result.openCount) });
      empty.textContent = t(status === "open" ? "appealsNoneOpen" : "appealsNone");
      empty.hidden = list.children.length > 0;
      page += 1;
      more.hidden = !result.more;
    } finally {
      setBusy(more, false);
    }
  };
  more.addEventListener("click", () => load().catch(failed));
  const filter = segmented(
    t("appealsFilter"),
    APPEAL_FILTERS.map((value) => ({ value, text: t(`appealStatus_${value}`) })),
    status,
    (value) => {
      status = value;
      load({ reset: true }).catch(failed);
    },
  );
  const element = card(t("appealsList"), "folder", "amber", h("div", { class: "toolbar" }, summary, h("span", { class: "grow" }), filter), empty, list, h("div", { class: "center" }, more));
  return { element, load };
}

async function showAppeal(guildId, data, number) {
  let { appeal } = await api(`/api/guilds/${guildId}/appeals/${number}`);
  const render = () => {
    const person = h("a", { href: memberLink(guildId, appeal.userId) }, appeal.userName ?? appeal.userTag ?? appeal.userId);
    const facts = [
      [t("appealsFrom"), person],
      [t("appealsSent"), formatDate(appeal.createdAt)],
      [t("appealsBanReason"), appeal.banReason ?? t("appealsNoReason")],
      appeal.decidedAt ? [t("appealsDecidedBy"), appeal.decidedBy ? h("a", { href: memberLink(guildId, appeal.decidedBy) }, appeal.decidedByName ?? appeal.decidedBy) : "—"] : null,
      appeal.decidedAt ? [t("appealsDecided"), formatDate(appeal.decidedAt)] : null,
      appeal.decisionReason ? [t("appealsDecisionReason"), appeal.decisionReason] : null,
    ].filter(Boolean);
    const answers = appeal.answers.map((entry) =>
      h("div", { class: "appeal-answer" }, h("strong", {}, entry.question ?? t("appealDefaultQuestion")), h("p", {}, entry.answer)),
    );
    let decide = null;
    if (appeal.status === "open") {
      const reason = h("textarea", { id: "appealReason", rows: 2, maxLength: 512, placeholder: t("appealsReasonPlaceholder") });
      const buttons = [];
      const send = async (decision) => {
        if (decision === "accept" && !confirm(t("appealsAcceptConfirm"))) {
          return;
        }
        buttons.forEach((button) => setBusy(button, true));
        try {
          ({ appeal } = await api(`/api/guilds/${guildId}/appeals/${number}`, { method: "POST", body: { decision, reason: reason.value } }));
          toast(t(decision === "accept" ? "appealsAccepted" : "appealsDenied"));
          render();
        } catch (error) {
          failed(error);
          buttons.forEach((button) => setBusy(button, false));
        }
      };
      buttons.push(
        h("button", { class: "primary", type: "button", onclick: () => send("accept") }, icon("check", "icon small"), t("appealsAccept")),
        h("button", { class: "danger", type: "button", onclick: () => send("deny") }, icon("x", "icon small"), t("appealsDeny")),
      );
      decide = card(
        t("appealsDecide"),
        "gavel",
        "red",
        h("p", { class: "help" }, t("appealsDecideHelp")),
        field("appealsDecisionReason", "appealsReasonHelp", reason),
        h("div", { class: "toolbar" }, buttons),
      );
    }
    show(
      guildLayout(
        data,
        "appeals",
        h("a", { class: "back", href: `/g/${guildId}/appeals` }, t("appealsBack")),
        h(
          "section",
          { class: "card" },
          h("div", { class: "toolbar" }, h("h1", { class: "grow ticket-title" }, t("appealsTitle", { number: appeal.number })), appealBadge(appeal)),
          h("dl", { class: "facts" }, facts.flatMap(([label, value]) => [h("dt", {}, label), h("dd", {}, value)])),
        ),
        card(t("appealsAnswers"), "message", "blue", answers),
        decide,
      ),
    );
  };
  render();
}

async function showAppeals(guildId) {
  const query = new URLSearchParams(location.search);
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const number = Number.parseInt(query.get("appeal") ?? "", 10);
  if (Number.isInteger(number) && number > 0) {
    return showAppeal(guildId, data, number);
  }
  const config = data.settings.appeals;
  const questions = editableList({
    items: config.questions,
    max: MAX_APPEAL_QUESTIONS,
    makeRow: questionRow,
    focus: ".appeal-question",
    emptyKey: "appealsNoQuestions",
    addKey: "appealsAddQuestion",
  });
  const link = h("input", { type: "text", readOnly: true, value: appealPageUrl(guildId), class: "grow", "aria-label": t("appealsLink") });
  const appeals = appealList(guildId);
  const roleItems = data.roles.filter((role) => !role.managed && role.id !== data.guild.id).map((role) => roleItem(role, { dot: true }));
  settingsPage({
    data,
    pageId: "appeals",
    intro: t("appealsIntro"),
    cards: [
      card(
        t("appealsSettings"),
        "gavel",
        "amber",
        h(
          "label",
          { class: "switch-card" },
          h("span", { class: "switch-text" }, h("strong", {}, t("appealsEnabled")), h("span", { class: "help" }, t("appealsEnabledHelp"))),
          h("span", { class: "switch" }, h("input", { id: "appealsEnabled", type: "checkbox", role: "switch", checked: config.enabled, "aria-label": t("appealsEnabled") })),
        ),
        h(
          "div",
          { class: "field" },
          h("span", { class: "field-label" }, t("appealsLink")),
          h(
            "div",
            { class: "link-row" },
            link,
            h(
              "button",
              {
                class: "ghost small",
                type: "button",
                onclick: () => navigator.clipboard?.writeText(link.value).then(() => toast(t("appealsLinkCopied")), () => link.select()),
              },
              icon("copy", "icon small"),
              t("appealsCopyLink"),
            ),
          ),
          h("span", { class: "help" }, t("appealsLinkHelp")),
        ),
        field("appealsChannel", "appealsChannelHelp", picker({ id: "appealsChannelId", options: postableChannels(data), value: config.channelId, emptyLabel: t("appealsChannelDefault") })),
        field("appealsCooldown", "appealsCooldownHelp", h("input", { id: "appealsCooldown", type: "number", min: 0, max: 365, step: 1, required: true, value: config.cooldownDays })),
        h("span", { class: "field-label" }, t("appealsRoles")),
        h("p", { class: "help" }, t("appealsRolesHelp")),
        checkList({ name: "appealRoles", items: roleItems, checked: config.roleIds ?? [], filterKey: "filterRoles" }),
      ),
      card(
        t("appealsQuestions"),
        "message",
        "blue",
        h("div", { class: "toolbar" }, h("p", { class: "help grow" }, t("appealsQuestionsHelp")), questions.count, questions.addButton),
        questions.empty,
        questions.list,
      ),
    ],
    fields: { appeals: readAppeals },
    after: appeals.element,
  });
  await appeals.load();
}

// The page a banned member opens (from the link in their ban DM) to appeal.
async function showAppealForm(guildId) {
  state.me = await api("/api/me");
  renderChrome();
  const info = await api(`/api/appeals/${guildId}`);
  const header = h("div", { class: "appeal-head" }, guildIcon(info.guild, "lg"), h("h1", {}, t("appealPageTitle", { server: info.guild.name })));
  const panel = (...children) => show(h("section", { class: "card appeal-page" }, header, ...children));
  const notice = (key, values) => panel(h("p", { class: "muted" }, t(key, values)));
  switch (info.state) {
    case "closed":
      return notice("appealClosed");
    case "not-banned":
      return notice("appealNotBanned");
    case "pending":
      return notice("appealPending", { date: formatDate(info.latest.createdAt) });
    case "cooldown":
      return notice("appealCooldown", { date: formatDate(info.cooldownEndsAt) });
  }
  const boxes = info.questions.map((question, index) => {
    const box = messageBox(`appealAnswer${index}`, "", t("appealAnswerPlaceholder"), info.maxAnswer);
    box.querySelector("textarea").required = true;
    return h("label", { class: "field" }, h("span", { class: "field-label" }, question ?? t("appealDefaultQuestion")), box);
  });
  const submit = h("button", { class: "primary big", type: "submit" }, t("appealSend"));
  const form = h(
    "form",
    {
      class: "appeal-form",
      onsubmit: async (event) => {
        event.preventDefault();
        const answers = [...form.querySelectorAll("textarea")].map((box) => box.value.trim());
        if (answers.some((answer) => !answer)) {
          toast(t("appealAnswerAll"), "error");
          return;
        }
        setBusy(submit, true);
        try {
          await api(`/api/appeals/${guildId}`, { method: "POST", body: { answers } });
          notice("appealSent");
        } catch (error) {
          failed(error);
          setBusy(submit, false);
        }
      },
    },
    boxes,
    submit,
  );
  const previous =
    info.latest?.status === "denied" ? h("p", { class: "tip" }, icon("alert"), h("span", {}, t("appealPreviouslyDenied", { date: formatDate(info.latest.decidedAt) }))) : null;
  panel(
    h("p", { class: "muted" }, t("appealIntro")),
    h("dl", { class: "facts" }, h("dt", {}, t("appealsBanReason")), h("dd", {}, info.banReason ?? t("appealsNoReason"))),
    previous,
    form,
  );
}

// --- Embed builder ---------------------------------------------------------------

const MAX_EMBED_FIELDS = 25;
const EMBED_DEFAULT_COLOR = "#5865f2";
const EMBED_SWATCHES = ["#5865f2", "#57f287", "#fee75c", "#eb459e", "#ed4245", "#f0b232", "#00a8fc", "#99aab5"];

// Discord-style markdown for the preview: **bold**, *italic*, __underline__,
// ~~strike~~, `code`, [links](https://…) and mentions shown as names.
function discordMarkdown(text, data) {
  const pattern = /(\*\*(.+?)\*\*|__(.+?)__|\*(.+?)\*|_(.+?)_|~~(.+?)~~|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|<@!?(\d{17,20})>|<@&(\d{17,20})>|<#(\d{17,20})>)/s;
  const nodes = [];
  let rest = text;
  while (rest) {
    const match = rest.match(pattern);
    if (!match) {
      nodes.push(rest);
      break;
    }
    if (match.index > 0) {
      nodes.push(rest.slice(0, match.index));
    }
    const [whole, , bold, underline, italic, italic2, strike, code, linkText, linkUrl, userId, roleId, channelId] = match;
    if (bold !== undefined) {
      nodes.push(h("strong", {}, discordMarkdown(bold, data)));
    } else if (underline !== undefined) {
      nodes.push(h("u", {}, discordMarkdown(underline, data)));
    } else if (italic !== undefined || italic2 !== undefined) {
      nodes.push(h("em", {}, discordMarkdown(italic ?? italic2, data)));
    } else if (strike !== undefined) {
      nodes.push(h("s", {}, discordMarkdown(strike, data)));
    } else if (code !== undefined) {
      nodes.push(h("code", {}, code));
    } else if (linkText !== undefined) {
      nodes.push(h("a", { href: linkUrl, target: "_blank", rel: "noopener noreferrer" }, linkText));
    } else if (userId) {
      nodes.push(h("span", { class: "mention" }, `@${data.people?.[userId] ?? t("embedUnknownUser")}`));
    } else if (roleId) {
      nodes.push(h("span", { class: "mention" }, `@${data.roles.find((role) => role.id === roleId)?.name ?? t("embedUnknownRole")}`));
    } else if (channelId) {
      nodes.push(h("span", { class: "mention" }, `#${data.channels.find((channel) => channel.id === channelId)?.name ?? t("embedUnknownChannel")}`));
    }
    rest = rest.slice(match.index + whole.length);
  }
  return nodes;
}

const hexColor = (number) => `#${number.toString(16).padStart(6, "0")}`;
const colorNumber = (hex) => Number.parseInt(hex.slice(1), 16);
const httpUrl = (text) => (/^https?:\/\/\S+$/.test(text) ? text : null);

function embedFieldRow(field, onRemove) {
  const row = h(
    "div",
    { class: "embed-field-row" },
    h("input", { class: "embed-field-name", type: "text", maxLength: 256, placeholder: t("embedFieldName"), value: field?.name ?? "", "aria-label": t("embedFieldName") }),
    h("textarea", { class: "embed-field-value", rows: 2, maxLength: 1024, placeholder: t("embedFieldValue"), "aria-label": t("embedFieldValue") }, field?.value ?? ""),
    h(
      "div",
      { class: "toolbar" },
      h("label", { class: "switch" }, h("input", { class: "embed-field-inline", type: "checkbox", checked: Boolean(field?.inline) }), h("span", {}, t("embedFieldInline"))),
      h("span", { class: "grow" }),
      h("button", { class: "ghost small", type: "button", onclick: () => onRemove(row) }, t("tagRemove")),
    ),
  );
  return row;
}

// The editor's message, in the shape the server checks ({ content, embed }).
function readEmbedForm(form) {
  const value = (selector) => form.querySelector(selector).value.trim();
  return {
    content: value("#embedContent"),
    embed: {
      title: value("#embedTitle"),
      url: value("#embedUrl"),
      description: value("#embedDescription"),
      color: form.querySelector("#embedUseColor").checked ? colorNumber(form.querySelector("#embedColor").value) : null,
      author: { name: value("#embedAuthor"), icon_url: value("#embedAuthorIcon") },
      footer: { text: value("#embedFooter") },
      image: { url: value("#embedImage") },
      thumbnail: { url: value("#embedThumbnail") },
      fields: [...form.querySelectorAll(".embed-field-row")].map((row) => ({
        name: row.querySelector(".embed-field-name").value.trim(),
        value: row.querySelector(".embed-field-value").value.trim(),
        inline: row.querySelector(".embed-field-inline").checked,
      })),
    },
  };
}

// The message as Discord would show it.
function embedPreview(message, data) {
  const md = (text) => discordMarkdown(text, data);
  const embed = message.embed;
  const fields = embed.fields.filter((field) => field.name || field.value);
  const hasEmbed = Boolean(embed.title || embed.description || embed.author.name || embed.footer.text || httpUrl(embed.image.url) || httpUrl(embed.thumbnail.url) || fields.length > 0);
  const bar = embed.color === null ? null : hexColor(embed.color);
  const thumbnail = httpUrl(embed.thumbnail.url);
  return h(
    "div",
    { class: "discord-message" },
    h("img", { class: "discord-avatar", src: "/favicon.svg", alt: "" }),
    h(
      "div",
      { class: "discord-body" },
      h("div", { class: "discord-head" }, h("strong", {}, t("embedBotName")), h("span", { class: "discord-bot-tag" }, t("embedBotTag")), h("span", { class: "muted" }, t("embedToday"))),
      message.content ? h("div", { class: "discord-content" }, md(message.content)) : null,
      hasEmbed
        ? h(
            "div",
            { class: `discord-embed${bar ? "" : " no-color"}`, "data-color": bar ?? "" },
            h(
              "div",
              { class: "discord-embed-main" },
              embed.author.name
                ? h("div", { class: "discord-embed-author" }, httpUrl(embed.author.icon_url) ? h("img", { src: embed.author.icon_url, alt: "" }) : null, embed.author.name)
                : null,
              embed.title
                ? h("div", { class: "discord-embed-title" }, httpUrl(embed.url) ? h("a", { href: embed.url, target: "_blank", rel: "noopener noreferrer" }, md(embed.title)) : md(embed.title))
                : null,
              embed.description ? h("div", { class: "discord-embed-description" }, md(embed.description)) : null,
              fields.length > 0
                ? h(
                    "div",
                    { class: "discord-embed-fields" },
                    fields.map((field) => h("div", { class: `discord-embed-field${field.inline ? " inline" : ""}` }, h("strong", {}, md(field.name)), h("div", {}, md(field.value)))),
                  )
                : null,
              httpUrl(embed.image.url) ? h("img", { class: "discord-embed-image", src: embed.image.url, alt: "" }) : null,
              embed.footer.text ? h("div", { class: "discord-embed-footer" }, embed.footer.text) : null,
            ),
            thumbnail ? h("img", { class: "discord-embed-thumbnail", src: thumbnail, alt: "" }) : null,
          )
        : null,
      !message.content && !hasEmbed ? h("p", { class: "muted" }, t("embedEmpty")) : null,
    ),
  );
}

function sentRow(guildId, entry, data, onEdit) {
  const channel = data.channels.find((item) => item.id === entry.channelId);
  return h(
    "li",
    { class: "sent-row" },
    iconChip("message", "blue", "sm"),
    h(
      "span",
      { class: "ticket-main" },
      h("span", { class: "ticket-subject" }, entry.summary),
      h(
        "span",
        { class: "muted" },
        [channel ? `#${channel.name}` : null, entry.sentByName ?? entry.sentBy, formatDate(entry.editedAt ?? entry.sentAt), entry.editedAt ? t("embedEdited") : null].filter(Boolean).join(" · "),
      ),
    ),
    h("a", { class: "button ghost small", href: `https://discord.com/channels/${guildId}/${entry.channelId}/${entry.messageId}`, target: "_blank", rel: "noopener" }, icon("external", "icon small")),
    h("button", { class: "ghost small", type: "button", onclick: () => onEdit(`https://discord.com/channels/${guildId}/${entry.channelId}/${entry.messageId}`) }, icon("edit", "icon small"), t("embedEdit")),
  );
}

async function showEmbeds(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  // Editing an existing message: { channelId, messageId }.
  let editing = null;
  const blank = { content: "", embed: { title: "", url: "", description: "", color: colorNumber(EMBED_DEFAULT_COLOR), author: { name: "", icon_url: "" }, footer: { text: "" }, image: { url: "" }, thumbnail: { url: "" }, fields: [] } };

  const input = (id, attributes = {}) => h("input", { id, type: "text", ...attributes });
  const fields = editableList({ items: [], max: MAX_EMBED_FIELDS, makeRow: embedFieldRow, focus: ".embed-field-name", emptyKey: "embedNoFields", addKey: "embedAddField" });
  const colorInput = h("input", { id: "embedColor", type: "color", value: EMBED_DEFAULT_COLOR, "aria-label": t("embedColor") });
  const useColor = h("input", { id: "embedUseColor", type: "checkbox", checked: true });
  const swatches = EMBED_SWATCHES.map((swatch) => {
    const button = h("button", {
      type: "button",
      class: "swatch",
      "data-swatch": swatch,
      title: swatch,
      "aria-label": swatch,
      onclick: () => {
        colorInput.value = swatch;
        useColor.checked = true;
        refresh();
      },
    });
    button.style.setProperty("--swatch", swatch);
    return button;
  });
  const channelSelect = picker({ id: "embedChannel", options: postableChannels(data), value: null, emptyLabel: t("embedPickChannel") });
  const modeLine = h("p", { class: "help" });
  const send = h("button", { class: "primary", type: "submit" }, icon("upload", "icon small"), h("span", {}, t("embedSend")));
  const preview = h("div", { class: "embed-preview" });
  const count = h("span", { class: "char-count" });

  const form = h(
    "form",
    {
      class: "embed-form",
      oninput: () => refresh(),
      onchange: () => refresh(),
      onsubmit: async (event) => {
        event.preventDefault();
        await submit();
      },
    },
    card(
      t("embedWhere"),
      "hash",
      "blue",
      modeLine,
      field("embedChannel", null, channelSelect),
      field("embedContent", "embedContentHelp", h("textarea", { id: "embedContent", rows: 3, maxLength: 2000, placeholder: t("embedContentPlaceholder") })),
    ),
    card(
      t("embedEmbed"),
      "image",
      "purple",
      h(
        "div",
        { class: "embed-color-row" },
        h("label", { class: "switch" }, useColor, h("span", {}, t("embedUseColor"))),
        colorInput,
        h("div", { class: "swatches" }, swatches),
      ),
      h("div", { class: "embed-grid" }, field("embedAuthor", null, input("embedAuthor", { maxLength: 256 })), field("embedAuthorIcon", null, input("embedAuthorIcon", { placeholder: "https://…" }))),
      h("div", { class: "embed-grid" }, field("embedTitle", null, input("embedTitle", { maxLength: 256 })), field("embedUrl", null, input("embedUrl", { placeholder: "https://…" }))),
      field("embedDescription", "embedDescriptionHelp", h("textarea", { id: "embedDescription", rows: 5, maxLength: 4096 })),
      h("div", { class: "toolbar" }, h("strong", { class: "grow" }, t("embedFields")), fields.count, fields.addButton),
      fields.empty,
      fields.list,
      h("div", { class: "embed-grid" }, field("embedImage", null, input("embedImage", { placeholder: "https://…" })), field("embedThumbnail", null, input("embedThumbnail", { placeholder: "https://…" }))),
      field("embedFooter", null, input("embedFooter", { maxLength: 2048 })),
      h("div", { class: "toolbar" }, count),
    ),
    h(
      "div",
      { class: "save-bar embed-actions" },
      h("button", { class: "ghost", type: "button", onclick: () => load(null) }, t("embedClear")),
      h("span", { class: "grow" }),
      send,
    ),
  );

  function refresh() {
    const message = readEmbedForm(form);
    preview.replaceChildren(embedPreview(message, data));
    preview.querySelectorAll("[data-color]").forEach((element) => element.style.setProperty("--embed-color", element.dataset.color || "transparent"));
    const embed = message.embed;
    const total = [embed.title, embed.description, embed.author.name, embed.footer.text, ...embed.fields.flatMap((entry) => [entry.name, entry.value])].join("").length;
    count.textContent = t("embedTotal", { count: formatNumber(total), max: "6,000" });
    count.classList.toggle("danger-text", total > 6000);
    state.unsaved = true;
  }

  // Fills the editor with a message (or empties it) and says what Send does.
  function load(target) {
    editing = target ? { channelId: target.channelId, messageId: target.messageId } : null;
    const message = target?.message ?? blank;
    const embed = message.embed ?? blank.embed;
    const set = (id, value) => (form.querySelector(`#${id}`).value = value ?? "");
    set("embedContent", message.content);
    set("embedTitle", embed.title);
    set("embedUrl", embed.url);
    set("embedDescription", embed.description);
    set("embedAuthor", embed.author.name);
    set("embedAuthorIcon", embed.author.icon_url);
    set("embedFooter", embed.footer.text);
    set("embedImage", embed.image.url);
    set("embedThumbnail", embed.thumbnail.url);
    useColor.checked = embed.color !== null;
    colorInput.value = embed.color === null ? EMBED_DEFAULT_COLOR : hexColor(embed.color);
    fields.set(embed.fields);
    channelSelect.value = editing?.channelId ?? "";
    channelSelect.disabled = Boolean(editing);
    const channel = editing && data.channels.find((item) => item.id === editing.channelId);
    modeLine.textContent = editing
      ? t(target.message.extraEmbeds > 0 ? "embedEditingExtra" : "embedEditing", { channel: channel ? `#${channel.name}` : editing.channelId, count: target.message.extraEmbeds })
      : t("embedNew");
    send.lastChild.textContent = t(editing ? "embedSave" : "embedSend");
    refresh();
    state.unsaved = false;
  }

  async function submit() {
    const message = readEmbedForm(form);
    setBusy(send, true);
    try {
      if (editing) {
        await api(`/api/guilds/${guildId}/messages/${editing.channelId}/${editing.messageId}`, { method: "PUT", body: { message } });
        toast(t("embedSaved"));
      } else {
        if (!channelSelect.value) {
          toast(t("embedPickChannel"), "error");
          return;
        }
        const result = await api(`/api/guilds/${guildId}/messages`, { method: "POST", body: { channelId: channelSelect.value, message } });
        toast(t("embedSent"));
        load({ channelId: result.message.channelId, messageId: result.message.messageId, message: { ...message, extraEmbeds: 0, embed: { ...message.embed } } });
      }
      state.unsaved = false;
      await loadSent();
    } catch (error) {
      failed(error);
    } finally {
      setBusy(send, false);
    }
  }

  async function lookUp(link) {
    if (state.unsaved && !confirm(t("leaveUnsaved"))) {
      return;
    }
    try {
      const found = await api(`/api/guilds/${guildId}/messages/lookup?${new URLSearchParams({ link })}`);
      load(found);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      failed(error);
    }
  }

  const linkInput = h("input", { type: "url", class: "grow", placeholder: t("embedLinkPlaceholder"), "aria-label": t("embedLinkPlaceholder") });
  const editBar = h(
    "form",
    {
      class: "card toolbar link-bar",
      onsubmit: (event) => {
        event.preventDefault();
        if (linkInput.value.trim()) {
          lookUp(linkInput.value.trim());
        }
      },
    },
    icon("edit"),
    h("span", { class: "muted" }, t("embedEditExisting")),
    linkInput,
    h("button", { class: "ghost", type: "submit" }, t("embedLoad")),
  );

  const sentList = h("ul", { class: "ticket-list" });
  const sentEmpty = h("p", { class: "muted empty" }, t("embedNoneSent"));
  async function loadSent() {
    const { messages } = await api(`/api/guilds/${guildId}/messages`);
    sentList.replaceChildren(...messages.map((entry) => sentRow(guildId, entry, data, lookUp)));
    sentEmpty.hidden = messages.length > 0;
  }

  show(
    guildLayout(
      data,
      "embeds",
      pageHero("embeds", t("embedsIntro"), data),
      editBar,
      h("div", { class: "embed-layout" }, form, h("aside", { class: "embed-side" }, card(t("embedPreview"), "eye", "green", preview))),
      card(t("embedRecent"), "list", "amber", sentEmpty, sentList),
    ),
  );
  load(null);
  await loadSent();
}

// --- Feeds ---------------------------------------------------------------------------

// What the add form offers. YouTube is one type with switches for videos,
// Shorts and live streams; each switch is saved as its own feed kind.
const FEED_KINDS = ["youtube", "twitch", "kick", "bluesky", "mastodon", "reddit", "github", "rss"];
const YOUTUBE_TYPES = [
  ["videos", "youtube"],
  ["shorts", "youtube_shorts"],
  ["live", "youtube_live"],
];
const FEED_TONES = {
  youtube: "red",
  youtube_shorts: "red",
  youtube_live: "red",
  twitch: "purple",
  kick: "green",
  bluesky: "cyan",
  mastodon: "purple",
  reddit: "amber",
  github: "gray",
  rss: "blue",
};
const FEED_ICONS = {
  youtube: "image",
  youtube_shorts: "image",
  youtube_live: "mic",
  twitch: "mic",
  kick: "mic",
  bluesky: "message",
  mastodon: "message",
  reddit: "message",
  github: "download",
  rss: "rss",
};
// Kinds that need keys on the bot's server; the message shown without them.
const FEED_KEYS_OFF = { twitch: "feedsTwitchOff", kick: "feedsKickOff" };

// Who a feed pings: "@everyone, @Fans", in the server's role order, or null
// for nobody. @everyone is the role with the server's ID.
const feedPingLabel = (guildId, roleIds, data) => {
  if (roleIds.length === 0) {
    return null;
  }
  return inRoleOrder(roleIds, data.roles)
    .map((roleId) => {
      if (roleId === guildId) {
        return "@everyone";
      }
      const role = data.roles.find((item) => item.id === roleId);
      return role ? `@${role.name}` : t("unknownOption", { id: roleId });
    })
    .join(", ");
};

// A feed's message box. Its placeholder is what the feed posts while the box is
// empty (the default for its kind, in the server's language), and one button
// either copies that default in to edit or clears a custom message back to it.
// setKind() swaps the default when the type changes on the add form.
function feedMessageField(data, { id, kind, value, label = null }) {
  const defaults = data.communityDefaults?.feedMessages ?? {};
  const max = 500;
  let current = kind;
  const defaultFor = () => defaults[current] ?? defaults.rss ?? "";
  const box = h("textarea", { id, rows: 3, maxLength: max });
  box.value = value ?? "";
  const count = h("span", { class: "char-count" });
  const status = h("span", { class: "help grow" });
  const toggle = h("button", { class: "ghost small", type: "button" });
  const update = () => {
    const custom = box.value.trim() !== "";
    box.placeholder = defaultFor();
    count.textContent = `${box.value.length}/${max}`;
    status.textContent = t(custom ? "feedsMessageCustom" : "feedsMessageUsingDefault");
    toggle.replaceChildren(icon(custom ? "refresh" : "edit", "icon small"), t(custom ? "feedsMessageReset" : "feedsMessageEditDefault"));
  };
  toggle.addEventListener("click", () => {
    const custom = box.value.trim() !== "";
    box.value = custom ? "" : defaultFor();
    box.dispatchEvent(new Event("input", { bubbles: true }));
    box.focus();
  });
  box.addEventListener("input", update);
  update();
  const messageField = field("feedsMessage", "feedsMessageHelp", withVariables(h("span", { class: "message-box" }, box, count), "feed", { box }));
  if (label) {
    messageField.querySelector(".field-label").textContent = label;
  }
  return {
    box,
    setKind(next) {
      current = next;
      update();
      box.refreshVariables?.();
    },
    element: h(
      "div",
      { class: "feed-message" },
      messageField,
      h("div", { class: "toolbar" }, status, toggle),
    ),
  };
}

// One followed feed. Edit opens a form under it for where it posts, who it
// pings and its message; what it follows stays (that's a new feed).
function feedRow(guildId, feed, data, roles, onChanged) {
  const channel = data.channels.find((item) => item.id === feed.channelId);
  const facts = [
    channel ? `#${channel.name}` : t("unknownOption", { id: feed.channelId }),
    feedPingLabel(guildId, pingRolesOf(feed), data),
    feed.postedAt ? t("feedsLastPost", { date: formatAgo(feed.postedAt) }) : t("feedsNoPostYet"),
    t(feed.message ? "feedsCustomMessage" : "feedsDefaultMessage"),
  ].filter(Boolean);
  const editor = h("div", { class: "feed-editor", hidden: true });
  const editButton = h("button", { class: "ghost small", type: "button", "aria-expanded": "false" }, t("embedEdit"));

  const closeEditor = () => {
    editor.hidden = true;
    editor.replaceChildren();
    editButton.setAttribute("aria-expanded", "false");
  };

  const openEditor = () => {
    const channelPicker = picker({ id: `feedChannel-${feed.id}`, options: postableChannels(data), value: feed.channelId, emptyLabel: t("embedPickChannel") });
    channelPicker.required = true;
    const ping = pingRolesField({ labelKey: "feedsRole", helpKey: "feedsRoleHelp", roles, value: pingRolesOf(feed), emptyKey: "feedsNoRole" });
    const message = feedMessageField(data, { id: `feedMessage-${feed.id}`, kind: feed.kind, value: feed.message });
    const messageInput = message.box;
    const save = h("button", { class: "primary small", type: "submit" }, t("feedsSave"));
    const form = h(
      "form",
      {
        onsubmit: async (event) => {
          event.preventDefault();
          setBusy(save, true);
          try {
            await api(`/api/guilds/${guildId}/feeds/${feed.id}`, {
              method: "PATCH",
              body: { channelId: channelPicker.value, roleIds: readRoleChooser(ping.chooser), message: messageInput.value.trim() || null },
            });
            toast(t("feedsEdited", { name: feed.name }));
            onChanged();
          } catch (error) {
            failed(error);
            setBusy(save, false);
          }
        },
      },
      h(
        "div",
        { class: "embed-grid" },
        field("feedsChannel", null, channelPicker),
        ping.element,
      ),
      message.element,
      h("div", { class: "toolbar" }, h("span", { class: "grow" }), h("button", { class: "ghost small", type: "button", onclick: closeEditor }, t("cancel")), save),
    );
    editor.replaceChildren(form);
    editor.hidden = false;
    editButton.setAttribute("aria-expanded", "true");
    channelPicker.focus();
  };
  editButton.addEventListener("click", () => (editor.hidden ? openEditor() : closeEditor()));

  return h(
    "li",
    { class: "sent-row feed-row" },
    iconChip(FEED_ICONS[feed.kind] ?? "rss", FEED_TONES[feed.kind], "sm"),
    h(
      "span",
      { class: "ticket-main" },
      h("span", { class: "ticket-subject" }, h("strong", {}, feed.name), " ", h("span", { class: "badge" }, t(`feedsKind_${feed.kind}`))),
      h("span", { class: "muted" }, facts.join(" · ")),
      feed.lastError ? h("span", { class: "danger-text small-text" }, t("feedsProblem", { error: feed.lastError })) : null,
    ),
    h(
      "span",
      { class: "row-actions" },
      testButton(guildId, data, "feed", t("testSendShort"), { feedId: feed.id }),
      editButton,
      h(
        "button",
        {
          class: "ghost small",
          type: "button",
          onclick: async () => {
            if (!confirm(t("feedsRemoveConfirm", { name: feed.name }))) {
              return;
            }
            try {
              await api(`/api/guilds/${guildId}/feeds/${feed.id}`, { method: "DELETE" });
              toast(t("feedsRemoved"));
              onChanged();
            } catch (error) {
              failed(error);
            }
          },
        },
        t("tagRemove"),
      ),
    ),
    editor,
  );
}

// One YouTube channel posting in one channel: its saved feeds (one per type)
// shown together, with a switch per type. Turning one on adds that feed with
// the group's channel and ping; turning one off removes it (the last one asks
// first, like Remove). Edit sets the channel and ping for all of them and a
// message per type.
function youtubeGroupRow(guildId, group, data, roles, onChanged) {
  const [first] = group;
  const byKind = new Map(group.map((feed) => [feed.kind, feed]));
  const channel = data.channels.find((item) => item.id === first.channelId);
  const postedAt = Math.max(0, ...group.map((feed) => feed.postedAt ?? 0));
  const facts = [
    channel ? `#${channel.name}` : t("unknownOption", { id: first.channelId }),
    feedPingLabel(guildId, pingRolesOf(first), data),
    postedAt ? t("feedsLastPost", { date: formatAgo(postedAt) }) : t("feedsNoPostYet"),
  ].filter(Boolean);
  const editor = h("div", { class: "feed-editor", hidden: true });
  const editButton = h("button", { class: "ghost small", type: "button", "aria-expanded": "false" }, t("embedEdit"));

  const removeAll = async () => {
    for (const feed of group) {
      await api(`/api/guilds/${guildId}/feeds/${feed.id}`, { method: "DELETE" });
    }
  };

  const switches = YOUTUBE_TYPES.map(([type, kind]) => {
    const feed = byKind.get(kind);
    const input = h("input", { type: "checkbox", checked: Boolean(feed) });
    input.addEventListener("change", async () => {
      input.disabled = true;
      try {
        if (input.checked) {
          await api(`/api/guilds/${guildId}/feeds`, {
            method: "POST",
            body: { kind: "youtube", types: [type], source: first.youtubeChannel, channelId: first.channelId, roleIds: pingRolesOf(first), message: null },
          });
          toast(t("feedsYoutubeTypeOn", { type: t(`feedsYoutubeType_${type}`), name: first.name }));
        } else if (group.length === 1) {
          if (!confirm(t("feedsRemoveConfirm", { name: first.name }))) {
            input.checked = true;
            input.disabled = false;
            return;
          }
          await removeAll();
          toast(t("feedsRemoved"));
        } else {
          await api(`/api/guilds/${guildId}/feeds/${feed.id}`, { method: "DELETE" });
          toast(t("feedsYoutubeTypeOff", { type: t(`feedsYoutubeType_${type}`), name: first.name }));
        }
        onChanged();
      } catch (error) {
        input.checked = !input.checked;
        input.disabled = false;
        failed(error);
      }
    });
    return h("label", { class: "check" }, input, h("span", {}, t(`feedsYoutubeType_${type}`)));
  });

  const closeEditor = () => {
    editor.hidden = true;
    editor.replaceChildren();
    editButton.setAttribute("aria-expanded", "false");
  };

  const openEditor = () => {
    const channelPicker = picker({ id: `feedChannel-yt-${first.id}`, options: postableChannels(data), value: first.channelId, emptyLabel: t("embedPickChannel") });
    channelPicker.required = true;
    const ping = pingRolesField({ labelKey: "feedsRole", helpKey: "feedsRoleHelp", roles, value: pingRolesOf(first), emptyKey: "feedsNoRole" });
    const messages = group.map((feed) => ({
      feed,
      field: feedMessageField(data, {
        id: `feedMessage-${feed.id}`,
        kind: feed.kind,
        value: feed.message,
        label: t("feedsYoutubeMessageFor", { type: t(`feedsYoutubeType_${YOUTUBE_TYPES.find(([, kind]) => kind === feed.kind)[0]}`) }),
      }),
    }));
    const save = h("button", { class: "primary small", type: "submit" }, t("feedsSave"));
    const form = h(
      "form",
      {
        onsubmit: async (event) => {
          event.preventDefault();
          setBusy(save, true);
          try {
            for (const { feed, field: message } of messages) {
              await api(`/api/guilds/${guildId}/feeds/${feed.id}`, {
                method: "PATCH",
                body: { channelId: channelPicker.value, roleIds: readRoleChooser(ping.chooser), message: message.box.value.trim() || null },
              });
            }
            toast(t("feedsEdited", { name: first.name }));
            onChanged();
          } catch (error) {
            failed(error);
            setBusy(save, false);
            // Some may have saved before the one that failed.
            onChanged();
          }
        },
      },
      h("div", { class: "embed-grid" }, field("feedsChannel", null, channelPicker), ping.element),
      ...messages.map(({ field: message }) => message.element),
      h("div", { class: "toolbar" }, h("span", { class: "grow" }), h("button", { class: "ghost small", type: "button", onclick: closeEditor }, t("cancel")), save),
    );
    editor.replaceChildren(form);
    editor.hidden = false;
    editButton.setAttribute("aria-expanded", "true");
    channelPicker.focus();
  };
  editButton.addEventListener("click", () => (editor.hidden ? openEditor() : closeEditor()));

  const problems = group.filter((feed) => feed.lastError);
  return h(
    "li",
    { class: "sent-row feed-row" },
    iconChip("image", "red", "sm"),
    h(
      "span",
      { class: "ticket-main" },
      h("span", { class: "ticket-subject" }, h("strong", {}, first.name), " ", h("span", { class: "badge" }, t("feedsKind_youtube"))),
      h("span", { class: "muted" }, facts.join(" · ")),
      h("span", { class: "feed-types", role: "group", "aria-label": t("feedsYoutubeTypes") }, switches),
      ...problems.map((feed) =>
        h(
          "span",
          { class: "danger-text small-text" },
          t("feedsProblem", { error: `${t(`feedsYoutubeType_${YOUTUBE_TYPES.find(([, kind]) => kind === feed.kind)[0]}`)}: ${feed.lastError}` }),
        ),
      ),
    ),
    h(
      "span",
      { class: "row-actions" },
      testButton(guildId, data, "feed", t("testSendShort"), { feedId: first.id }),
      editButton,
      h(
        "button",
        {
          class: "ghost small",
          type: "button",
          onclick: async () => {
            if (!confirm(t("feedsRemoveConfirm", { name: first.name }))) {
              return;
            }
            try {
              await removeAll();
              toast(t("feedsRemoved"));
            } catch (error) {
              failed(error);
            }
            onChanged();
          },
        },
        t("tagRemove"),
      ),
    ),
    editor,
  );
}

// The page's rows: a YouTube channel's feeds in the same channel make one.
function feedRows(feeds) {
  const rows = [];
  const youtube = new Map();
  for (const feed of feeds) {
    if (!feed.youtubeChannel) {
      rows.push([feed]);
      continue;
    }
    const key = `${feed.youtubeChannel}:${feed.channelId}`;
    if (!youtube.has(key)) {
      youtube.set(key, []);
      rows.push(youtube.get(key));
    }
    youtube.get(key).push(feed);
  }
  // Videos, then Shorts, then live.
  const order = (feed) => YOUTUBE_TYPES.findIndex(([, kind]) => kind === feed.kind);
  return rows.map((group) => (group[0].youtubeChannel ? group.sort((a, b) => order(a) - order(b)) : group));
}

async function showFeeds(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const list = h("ul", { class: "ticket-list" });
  const empty = h("p", { class: "muted empty" }, t("feedsNone"));
  const countPill = h("span", { class: "count-pill" });
  let kind = "youtube";
  // Set by load(): which of Twitch and Kick have keys.
  let liveReady = {};
  const sourceHelp = h("span", { class: "help" });
  const sourceInput = h("input", { id: "feedSource", type: "text", required: true, maxLength: 500 });
  const showKind = () => {
    sourceInput.placeholder = t(`feedsSourcePlaceholder_${kind}`);
    const off = kind in FEED_KEYS_OFF && liveReady[kind] === false;
    sourceHelp.textContent = off ? t(FEED_KEYS_OFF[kind]) : t(`feedsSourceHelp_${kind}`);
    sourceHelp.classList.toggle("danger-text", off);
    message.setKind(kind);
    const youtube = kind === "youtube";
    youtubeBox.hidden = !youtube;
    message.element.hidden = youtube;
    add.disabled = full && !youtube;
  };
  // @everyone is the role with the server's ID; listed first.
  const roles = [{ id: guildId, label: t("feedsEveryone") }, ...data.roles.filter((role) => role.id !== guildId && !role.managed).map((role) => roleItem(role))];
  const newPing = pingRolesField({ labelKey: "feedsRole", helpKey: "feedsRoleHelp", roles, value: [], emptyKey: "feedsNoRole" });
  const add = h("button", { class: "primary", type: "submit" }, icon("plus", "icon small"), t("feedsAdd"));
  const message = feedMessageField(data, { id: "feedMessage", kind, value: null });
  const messageInput = message.box;
  // YouTube: a switch per type, each with its own message box while it's on.
  const youtubeTypes = YOUTUBE_TYPES.map(([type, typeKind]) => {
    const input = h("input", { type: "checkbox", name: "youtubeType", value: type, checked: true });
    const typeMessage = feedMessageField(data, { id: `feedMessage-${type}`, kind: typeKind, value: null, label: t("feedsYoutubeMessageFor", { type: t(`feedsYoutubeType_${type}`) }) });
    input.addEventListener("change", () => {
      typeMessage.element.hidden = !input.checked;
    });
    return { type, input, message: typeMessage, check: h("label", { class: "check" }, input, h("span", {}, t(`feedsYoutubeType_${type}`))) };
  });
  const youtubeBox = h(
    "div",
    { class: "feed-youtube" },
    h("div", { class: "field" }, h("span", { class: "field-label" }, t("feedsYoutubeTypes")), h("span", { class: "feed-types", role: "group", "aria-label": t("feedsYoutubeTypes") }, youtubeTypes.map((item) => item.check)), h("span", { class: "help" }, t("feedsYoutubeTypesHelp"))),
    // Each ticked type's message, folded away since most keep the defaults.
    h("details", { class: "feed-youtube-messages" }, h("summary", {}, t("feedsYoutubeMessages")), youtubeTypes.map((item) => item.message.element)),
  );
  let full = false;

  async function load() {
    const result = await api(`/api/guilds/${guildId}/feeds`);
    const reload = () => load().catch(failed);
    list.replaceChildren(...feedRows(result.feeds).map((group) => (group[0].youtubeChannel ? youtubeGroupRow(guildId, group, data, roles, reload) : feedRow(guildId, group[0], data, roles, reload))));
    empty.hidden = result.feeds.length > 0;
    const count = result.count ?? result.feeds.length;
    showLimitCount(countPill, "feeds", count, result.max);
    // Full still lets a YouTube channel already here post another type.
    full = count >= result.max;
    add.disabled = full && kind !== "youtube";
    liveReady = result.live ?? {};
    showKind();
  }

  const form = h(
    "form",
    {
      onsubmit: async (event) => {
        event.preventDefault();
        const youtube = kind === "youtube";
        const chosen = youtubeTypes.filter((item) => item.input.checked);
        if (youtube && chosen.length === 0) {
          toast(t("feedsYoutubePickOne"), "error");
          return;
        }
        setBusy(add, true);
        add.lastChild.textContent = t("feedsAdding");
        const body = {
          kind,
          source: sourceInput.value.trim(),
          channelId: form.querySelector("#feedChannel").value || null,
          roleIds: readRoleChooser(newPing.chooser),
          message: messageInput.value.trim() || null,
        };
        try {
          const result = await api(`/api/guilds/${guildId}/feeds`, {
            method: "POST",
            body: youtube
              ? { ...body, message: null, types: chosen.map((item) => item.type), messages: Object.fromEntries(chosen.map((item) => [item.type, item.message.box.value.trim() || null])) }
              : body,
          });
          toast(t("feedsAdded", { name: result.feed.name }));
          sourceInput.value = "";
          messageInput.value = "";
          for (const item of youtubeTypes) {
            item.message.box.value = "";
            item.message.box.dispatchEvent(new Event("input", { bubbles: true }));
          }
          message.setKind(kind);
          add.lastChild.textContent = t("feedsAdd");
          // load() then disables the button again if the limit is reached.
          setBusy(add, false);
          await load();
        } catch (error) {
          add.lastChild.textContent = t("feedsAdd");
          setBusy(add, false);
          failed(error);
        }
      },
    },
    field(
      "feedsKind",
      null,
      h(
        "select",
        {
          id: "feedKind",
          onchange: (event) => {
            kind = event.currentTarget.value;
            showKind();
          },
        },
        FEED_KINDS.map((value) => h("option", { value, selected: value === kind }, t(`feedsKind_${value}`))),
      ),
    ),
    h("label", { class: "field" }, h("span", { class: "field-label" }, t("feedsSource")), sourceInput, sourceHelp),
    h("p", { class: "help" }, t("feedsOtherSites")),
    h(
      "div",
      { class: "embed-grid" },
      field("feedsChannel", null, picker({ id: "feedChannel", options: postableChannels(data), value: null, emptyLabel: t("embedPickChannel") })),
      newPing.element,
    ),
    youtubeBox,
    message.element,
    h("div", { class: "toolbar" }, h("span", { class: "grow" }), add),
  );
  form.querySelector("#feedChannel").required = true;
  showKind();

  show(
    guildLayout(
      data,
      "feeds",
      pageHero("feeds", t("feedsIntro"), data),
      withGuide(
        "feeds",
        data,
        card(t("feedsNew"), "plus", "green", form),
        card(t("page_feeds"), "rss", "amber", h("div", { class: "toolbar" }, h("p", { class: "help grow" }, t("feedsListHelp")), countPill), empty, list),
      ),
    ),
  );
  await load();
}

// --- Channel automation ------------------------------------------------------------

// As in channels/automation.js.
const AUTOMATION = { channels: 10, keepAlive: 25, emojis: 5, maxMinutes: 10080, minBurst: 5, maxBurst: 100, maxSlowmode: 300, bumpMessage: 500 };
const AUTOMATION_LISTS = ["publish", "threads", "keepAlive", "autoDelete", "slowmode", "reactions"];
const automationOn = (value) => Boolean(value) && (AUTOMATION_LISTS.some((key) => (value[key] ?? []).length > 0) || Boolean(value.countingChannelId) || Boolean(value.bump));

// Rows of one channel plus its own numbers or emoji, with Add and Remove.
// `columns` are [{ key, labelKey, control(value) -> element, read(element) }].
function channelRows({ name, entries, channels, columns, max }) {
  const list = h("div", { class: "automation-rows" });
  const empty = h("p", { class: "muted empty" }, t("automationNone"));
  const add = h("button", { class: "ghost small", type: "button" }, icon("plus", "icon small"), t("automationAdd"));
  const sync = () => {
    empty.hidden = list.children.length > 0;
    add.disabled = list.children.length >= max;
  };
  const row = (entry = {}) => {
    const channel = picker({ id: "", options: channels, value: entry.channelId ?? null, emptyLabel: t("embedPickChannel") });
    channel.removeAttribute("id");
    channel.dataset.part = "channelId";
    channel.setAttribute("aria-label", t("automationChannel"));
    const parts = columns.map((column) => {
      const control = column.control(entry[column.key]);
      control.dataset.part = column.key;
      return h("label", { class: "field compact" }, h("span", { class: "field-label" }, t(column.labelKey)), control);
    });
    const remove = h("button", { class: "ghost small danger", type: "button", "aria-label": t("automationRemove") }, icon("x", "icon small"), t("automationRemove"));
    const element = h("div", { class: "automation-row", "data-rows": name }, h("label", { class: "field compact" }, h("span", { class: "field-label" }, t("automationChannel")), channel), ...parts, remove);
    remove.addEventListener("click", () => {
      element.remove();
      sync();
      list.dispatchEvent(new Event("change", { bubbles: true }));
    });
    return element;
  };
  entries.forEach((entry) => list.append(row(entry)));
  add.addEventListener("click", () => {
    list.append(row());
    sync();
    list.dispatchEvent(new Event("change", { bubbles: true }));
  });
  sync();
  return h("div", { class: "automation-editor" }, list, empty, h("div", { class: "toolbar" }, add, h("span", { class: "muted small-text" }, t("automationMax", { max }))));
}

// The rows of one channelRows() editor, as saved: rows without a channel are skipped.
const readChannelRows = (form, name, columns) =>
  [...form.querySelectorAll(`[data-rows="${name}"]`)]
    .map((element) => {
      const channelId = element.querySelector('[data-part="channelId"]').value;
      return channelId ? { channelId, ...Object.fromEntries(columns.map((column) => [column.key, column.read(element.querySelector(`[data-part="${column.key}"]`))])) } : null;
    })
    .filter(Boolean);

const numberControl = (min, max, fallback) => (value) => h("input", { type: "number", min, max, step: 1, value: value ?? fallback, required: true });
const readNumber = (element) => Number(element.value);
const AUTO_DELETE_COLUMNS = [{ key: "minutes", labelKey: "automationMinutes", control: numberControl(1, AUTOMATION.maxMinutes, 60), read: readNumber }];
const SLOWMODE_COLUMNS = [
  { key: "messages", labelKey: "automationMessages", control: numberControl(AUTOMATION.minBurst, AUTOMATION.maxBurst, 15), read: readNumber },
  { key: "seconds", labelKey: "automationSeconds", control: numberControl(1, AUTOMATION.maxSlowmode, 10), read: readNumber },
];
// Emoji typed into one box: custom emoji whole, everything else split into characters.
const splitEmojiText = (text) => {
  const custom = text.match(/<a?:\w{2,32}:\d{17,20}>/g) ?? [];
  const rest = text.replace(/<a?:\w{2,32}:\d{17,20}>/g, " ");
  const characters = typeof Intl.Segmenter === "function" ? [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(rest)].map((part) => part.segment) : [...rest];
  return [...custom, ...characters.filter((part) => !/^[\s,;]+$/.test(part))];
};
const REACTION_COLUMNS = [
  {
    key: "emojis",
    labelKey: "automationEmojis",
    control: (value) => h("input", { type: "text", maxLength: 300, value: (value ?? []).join(" "), placeholder: "👍 👎", required: true, autocomplete: "off" }),
    read: (element) => splitEmojiText(element.value),
  },
];

// Null when everything is off, like the server saves it.
function readAutomation(form) {
  const ticked = (name) => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((box) => box.value);
  const bumpOn = form.querySelector("#bumpOn").checked;
  const value = {
    publish: ticked("autoPublish"),
    threads: ticked("autoThreads"),
    keepAlive: [...ticked("keepAlive"), ...(form.querySelector("#keepAliveThreads")?.dataset.ids?.split(",").filter(Boolean) ?? [])],
    autoDelete: readChannelRows(form, "autoDelete", AUTO_DELETE_COLUMNS),
    slowmode: readChannelRows(form, "slowmode", SLOWMODE_COLUMNS),
    reactions: readChannelRows(form, "reactions", REACTION_COLUMNS),
    countingChannelId: form.querySelector("#countingChannel").value || null,
    bump: bumpOn
      ? {
          channelId: form.querySelector("#bumpChannel").value || null,
          roleIds: readRoleChooser(form.querySelector("#bumpRoles")),
          message: form.querySelector("#bumpMessage").value.trim() || null,
        }
      : null,
  };
  return automationOn(value) ? value : null;
}

async function showAutomation(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const saved = data.settings.channelAutomation ?? {};
  const list = (key) => saved[key] ?? [];
  const textChannels = postableChannels(data);
  const announcements = data.channels.filter((channel) => channel.type === CHANNEL.ANNOUNCEMENT).map((channel) => channelItem(channel, data.channels));
  const keepAliveChannels = data.channels.filter((channel) => [CHANNEL.TEXT, CHANNEL.ANNOUNCEMENT, CHANNEL.FORUM].includes(channel.type)).map((channel) => channelItem(channel, data.channels));
  // Threads kept open with /automate aren't in the channel list; they're kept as they are.
  const knownIds = new Set(data.channels.map((channel) => channel.id));
  const threadIds = list("keepAlive").filter((id) => !knownIds.has(id));
  const bump = saved.bump ?? null;
  const bumpOn = h("input", { id: "bumpOn", type: "checkbox", role: "switch", checked: Boolean(bump), "aria-label": t("bumpOn") });
  // Never @everyone (the role with the server's ID): Discord wouldn't ping it.
  const roles = data.roles.filter((role) => !role.managed && role.id !== guildId).map((role) => roleItem(role));
  const bumpPing = pingRolesField({ labelKey: "bumpRole", helpKey: "bumpRoleHelp", roles, value: pingRolesOf(bump), emptyKey: "bumpNoRole" });
  bumpPing.chooser.id = "bumpRoles";
  settingsPage({
    data,
    pageId: "automation",
    intro: t("automationIntro"),
    cards: [
      card(
        t("autoPublishTitle"),
        "send",
        "amber",
        h("p", { class: "help" }, t("autoPublishHelp")),
        announcements.length > 0 ? checkList({ name: "autoPublish", items: announcements, checked: list("publish"), filterKey: "filterChannels" }) : h("p", { class: "muted empty" }, t("autoPublishNoChannels")),
      ),
      card(t("autoThreadsTitle"), "list", "blue", h("p", { class: "help" }, t("autoThreadsHelp")), checkList({ name: "autoThreads", items: textChannels, checked: list("threads"), filterKey: "filterChannels" })),
      card(
        t("keepAliveTitle"),
        "pin",
        "purple",
        h("p", { class: "help" }, t("keepAliveHelp")),
        checkList({ name: "keepAlive", items: keepAliveChannels, checked: list("keepAlive"), filterKey: "filterChannels" }),
        threadIds.length > 0 ? h("p", { id: "keepAliveThreads", class: "muted small-text", "data-ids": threadIds.join(",") }, t("keepAliveThreads", { count: threadIds.length })) : null,
      ),
      card(
        t("autoDeleteTitle"),
        "archive",
        "red",
        h("p", { class: "help" }, t("autoDeleteHelp")),
        channelRows({ name: "autoDelete", entries: list("autoDelete"), channels: textChannels, columns: AUTO_DELETE_COLUMNS, max: AUTOMATION.channels }),
      ),
      card(
        t("autoSlowmodeTitle"),
        "clock",
        "cyan",
        h("p", { class: "help" }, t("autoSlowmodeHelp")),
        channelRows({ name: "slowmode", entries: list("slowmode"), channels: textChannels, columns: SLOWMODE_COLUMNS, max: AUTOMATION.channels }),
      ),
      card(
        t("autoReactionsTitle"),
        "star",
        "pink",
        h("p", { class: "help" }, t("autoReactionsHelp")),
        channelRows({ name: "reactions", entries: list("reactions"), channels: textChannels, columns: REACTION_COLUMNS, max: AUTOMATION.channels }),
      ),
      card(t("countingTitle"), "hash", "green", h("p", { class: "help" }, t("countingHelp")), field("countingChannel", "countingChannelHelp", offPicker(data, "countingChannel", saved.countingChannelId ?? null))),
      card(
        t("bumpTitle"),
        "bell",
        "amber",
        h("p", { class: "help" }, t("bumpHelp")),
        h(
          "label",
          { class: "switch-card" },
          h("span", { class: "switch-text" }, h("strong", {}, t("bumpOn")), h("span", { class: "help" }, t("bumpOnHelp"))),
          h("span", { class: "switch" }, bumpOn),
        ),
        h(
          "div",
          { class: "rule-body" },
          field("bumpChannel", "bumpChannelHelp", picker({ id: "bumpChannel", options: textChannels, value: bump?.channelId ?? null, emptyLabel: t("bumpSameChannel") })),
          bumpPing.element,
          field("bumpMessage", "bumpMessageHelp", messageBox("bumpMessage", bump?.message ?? "", t("bumpMessagePlaceholder"), AUTOMATION.bumpMessage)),
        ),
        testRow(guildId, data, "bump", "testBumpHelp"),
      ),
      card(
        t("linkPreviewsTitle"),
        "link",
        "blue",
        h(
          "label",
          { class: "switch-card" },
          h("span", { class: "switch-text" }, h("strong", {}, t("linkPreviewsOn")), h("span", { class: "help" }, t("linkPreviewsHelp"))),
          h("span", { class: "switch" }, h("input", { id: "linkPreviews", type: "checkbox", role: "switch", checked: data.settings.linkPreviews === true, "aria-label": t("linkPreviewsOn") })),
        ),
      ),
    ],
    fields: { channelAutomation: readAutomation, linkPreviews: (form) => form.querySelector("#linkPreviews").checked || null },
  });
}

// --- Sticky messages ---------------------------------------------------------------

function stickyRow(sticky, data, onEdit, onRemove) {
  const channel = data.channels.find((item) => item.id === sticky.channelId);
  return h(
    "li",
    { class: "sent-row" },
    iconChip("pin", "pink", "sm"),
    h(
      "span",
      { class: "ticket-main" },
      h("span", { class: "ticket-subject" }, h("strong", {}, channel ? `#${channel.name}` : t("unknownOption", { id: sticky.channelId }))),
      h("span", { class: "muted sticky-preview" }, sticky.content),
      h("span", { class: "muted small-text" }, t("stickyUpdated", { date: formatAgo(sticky.updatedAt) })),
    ),
    h("span", { class: "row-actions" }, h("button", { class: "ghost small", type: "button", onclick: onEdit }, t("embedEdit")), h("button", { class: "ghost small", type: "button", onclick: onRemove }, t("tagRemove"))),
  );
}

async function showStickies(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const list = h("ul", { class: "ticket-list" });
  const empty = h("p", { class: "muted empty" }, t("stickyNone"));
  const countPill = h("span", { class: "count-pill" });
  const save = h("button", { class: "primary", type: "submit" }, icon("pin", "icon small"), t("stickySave"));
  const content = h("textarea", { id: "stickyContent", rows: 4, maxLength: 1500, required: true, placeholder: t("stickyPlaceholder") });
  const counter = h("span", { class: "muted small-text" });
  const showCount = () => {
    counter.textContent = `${content.value.length}/1500`;
  };
  content.addEventListener("input", showCount);
  let current = [];
  let max = 10;

  async function load() {
    const result = await api(`/api/guilds/${guildId}/stickies`);
    current = result.stickies;
    max = result.max;
    list.replaceChildren(
      ...current.map((sticky) =>
        stickyRow(
          sticky,
          data,
          () => {
            form.querySelector("#stickyChannel").value = sticky.channelId;
            content.value = sticky.content;
            showCount();
            content.focus();
          },
          async () => {
            if (!confirm(t("stickyRemoveConfirm"))) {
              return;
            }
            try {
              await api(`/api/guilds/${guildId}/stickies/${sticky.channelId}`, { method: "DELETE" });
              toast(t("stickyRemoved"));
              await load();
            } catch (error) {
              failed(error);
            }
          },
        ),
      ),
    );
    empty.hidden = current.length > 0;
    countPill.textContent = t("tagsCount", { count: current.length, max });
  }

  const form = h(
    "form",
    {
      onsubmit: async (event) => {
        event.preventDefault();
        const channelId = form.querySelector("#stickyChannel").value;
        setBusy(save, true);
        try {
          const replacing = current.some((sticky) => sticky.channelId === channelId);
          await api(`/api/guilds/${guildId}/stickies/${channelId}`, { method: "PUT", body: { content: content.value } });
          toast(t(replacing ? "stickyChanged" : "stickyAdded"));
          content.value = "";
          showCount();
          await load();
        } catch (error) {
          failed(error);
        } finally {
          setBusy(save, false);
        }
      },
    },
    field("stickyChannel", "stickyChannelHelp", picker({ id: "stickyChannel", options: postableChannels(data), value: null, emptyLabel: t("embedPickChannel") })),
    field("stickyContent", "stickyContentHelp", content),
    h("div", { class: "toolbar" }, counter, h("span", { class: "grow" }), save),
  );
  form.querySelector("#stickyChannel").required = true;
  showCount();

  show(
    guildLayout(
      data,
      "sticky",
      pageHero("sticky", t("stickyIntro"), data),
      withGuide(
        "sticky",
        data,
        card(t("stickyNew"), "pin", "pink", form),
        card(t("page_sticky"), "list", "blue", h("div", { class: "toolbar" }, h("p", { class: "help grow" }, t("stickyListHelp")), countPill), empty, list),
      ),
    ),
  );
  await load();
}

// --- Events ------------------------------------------------------------------------

// Event calendars: a month picture the bot keeps in a channel, with buttons to
// turn the months and a menu to open an event and RSVP. The calendars and the
// event manager roles are one setting (eventCalendars); the events are rows of
// their own (/api/guilds/:id/events). The bot draws and posts, so every save
// here ends by asking it to draw the calendars again.

// The looks a calendar can have (events/options.js CALENDAR_THEMES).
const CALENDAR_LOOKS = [
  { id: "rabble", pro: false },
  { id: "light", pro: false },
  { id: "midnight", pro: false },
  { id: "aurora", pro: true },
  { id: "sunset", pro: true },
  { id: "neon", pro: true },
  { id: "sakura", pro: true },
  { id: "forest", pro: true },
  { id: "monarch", pro: true },
];
const EVENT_REPEATS = ["none", "daily", "weekly", "biweekly", "monthly"];
const DEFAULT_CALENDAR_LOOK = { theme: "rabble", accent: null, title: null, weekStart: "sunday", clock: "12" };
const newCalendarId = () => [...crypto.getRandomValues(new Uint8Array(4))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

async function showEvents(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const pro = guildPlan() === Plan.PRO;
  const saved = () => ({
    managerRoleIds: data.settings.eventCalendars?.managerRoleIds ?? [],
    calendars: data.settings.eventCalendars?.calendars ?? [],
  });
  const channelName = (id) => {
    const channel = data.channels.find((item) => item.id === id);
    return channel ? `#${channel.name}` : t("unknownOption", { id });
  };
  const proNote = (key) => (pro ? null : h("span", { class: "help event-pro-note" }, proBadge(), " ", t(key)));

  // Saves the whole setting, then has the bot draw the calendars again.
  async function saveSetting(value) {
    const result = await api(`/api/guilds/${guildId}/settings`, { method: "PUT", body: { eventCalendars: value.managerRoleIds.length === 0 && value.calendars.length === 0 ? null : value } });
    data.settings = result.settings;
    state.cache = { guildId, data, at: Date.now() };
    state.shell?.nav.replaceChildren(...navLinks(data, "events").filter(Boolean));
    await api(`/api/guilds/${guildId}/calendars/refresh`, { method: "POST" });
  }

  // --- Calendars ---
  const calendarList = h("ul", { class: "ticket-list" });
  const calendarEmpty = h("p", { class: "muted empty" }, t("eventsNoCalendars"));
  const calendarCount = h("span", { class: "count-pill" });
  const addCalendar = h("button", { class: "ghost small", type: "button" }, icon("plus", "icon small"), t("eventsAddCalendar"));
  const editor = h("div", { class: "event-editor", hidden: true });
  let editing = null;

  function openEditor(calendar) {
    const isNew = !calendar;
    const draft = calendar ?? { id: newCalendarId(), name: "", channelId: null, reminderChannelId: null, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", look: { ...DEFAULT_CALENDAR_LOOK } };
    const look = { ...DEFAULT_CALENDAR_LOOK, ...(draft.look ?? {}) };
    editing = draft.id;
    const name = h("input", { id: "calName", type: "text", maxLength: 40, required: true, value: draft.name, placeholder: t("eventsCalendarNamePlaceholder") });
    const channel = picker({ id: "calChannel", options: postableChannels(data), value: draft.channelId, emptyLabel: t("embedPickChannel") });
    channel.required = true;
    const reminderChannel = picker({ id: "calReminderChannel", options: postableChannels(data), value: draft.reminderChannelId, emptyLabel: t("eventsSameChannel") });
    const zone = timeZonePicker({ id: "calTimeZone", value: draft.timeZone, labelKey: "eventsTimeZone", helpKey: "eventsTimeZoneHelp" });
    const theme = h(
      "select",
      { id: "calTheme" },
      CALENDAR_LOOKS.map((entry) =>
        h("option", { value: entry.id, selected: look.theme === entry.id, disabled: entry.pro && !pro && look.theme !== entry.id }, entry.pro ? `${t(`eventsTheme_${entry.id}`)} (${t("planBadgePro")})` : t(`eventsTheme_${entry.id}`)),
      ),
    );
    const useAccent = h("input", { id: "calUseAccent", type: "checkbox", checked: Boolean(look.accent), disabled: !pro && !look.accent });
    const accent = h("input", { id: "calAccent", type: "color", value: look.accent ?? "#a855f7", "aria-label": t("eventsAccent"), disabled: !pro && !look.accent });
    const title = h("input", { id: "calTitle", type: "text", maxLength: 40, value: look.title ?? "", placeholder: t("eventsTitlePlaceholder") });
    const weekStart = h("select", { id: "calWeekStart" }, ["sunday", "monday"].map((value) => h("option", { value, selected: look.weekStart === value }, t(`eventsWeek_${value}`))));
    const clock = h("select", { id: "calClock" }, ["12", "24"].map((value) => h("option", { value, selected: look.clock === value }, t(`eventsClock_${value}`))));
    const preview = h("img", { class: "event-preview", alt: t("eventsPreviewAlt"), loading: "lazy" });
    const readLook = () => ({ theme: theme.value, accent: useAccent.checked ? accent.value.toLowerCase() : null, title: title.value.trim() || null, weekStart: weekStart.value, clock: clock.value });
    let previewTimer = null;
    const drawPreview = () => {
      clearTimeout(previewTimer);
      previewTimer = setTimeout(() => {
        const tried = readLook();
        const query = new URLSearchParams({ theme: tried.theme, accent: tried.accent ?? "", title: tried.title ?? "", weekStart: tried.weekStart, clock: tried.clock, name: name.value.trim() });
        preview.src = `/api/guilds/${guildId}/calendars/${isNew ? "new" : draft.id}/preview.png?${query}`;
      }, 350);
    };
    const saveButton = h("button", { class: "primary", type: "submit" }, icon("check", "icon small"), t("eventsSaveCalendar"));
    const form = h(
      "form",
      {
        class: "event-form",
        oninput: drawPreview,
        onchange: drawPreview,
        onsubmit: async (event) => {
          event.preventDefault();
          const entry = { id: draft.id, name: name.value.trim(), channelId: channel.value, reminderChannelId: reminderChannel.value || null, timeZone: form.querySelector("#calTimeZone").value, look: readLook() };
          const current = saved();
          const calendars = isNew ? [...current.calendars, entry] : current.calendars.map((item) => (item.id === entry.id ? entry : item));
          setBusy(saveButton, true);
          try {
            await saveSetting({ ...current, calendars });
            toast(t(isNew ? "eventsCalendarAdded" : "eventsCalendarSaved"));
            closeEditor();
            drawCalendars();
            await loadEvents();
          } catch (error) {
            failed(error);
          } finally {
            setBusy(saveButton, false);
          }
        },
      },
      h(
        "div",
        { class: "event-editor-grid" },
        h(
          "div",
          { class: "event-editor-fields" },
          h("h3", { class: "event-editor-title" }, t(isNew ? "eventsNewCalendar" : "eventsEditCalendar")),
          field("eventsCalendarName", "eventsCalendarNameHelp", name),
          field("eventsChannel", "eventsChannelHelp", channel),
          field("eventsReminderChannel", "eventsReminderChannelHelp", reminderChannel),
          zone,
          h("h3", { class: "event-editor-title" }, t("eventsLook")),
          field("eventsTheme", pro ? "eventsThemeHelp" : "eventsThemeHelpFree", theme),
          h("div", { class: "field" }, h("span", { class: "field-label" }, t("eventsAccent")), h("div", { class: "toolbar" }, h("label", { class: "switch" }, useAccent, h("span", {}, t("eventsUseAccent"))), accent), proNote("eventsAccentPro")),
          field("eventsTitle", "eventsTitleHelp", title),
          h("div", { class: "event-pair" }, field("eventsWeekStart", null, weekStart), field("eventsClock", null, clock)),
        ),
        h("div", { class: "event-preview-box" }, h("span", { class: "field-label" }, t("eventsPreview")), preview, h("span", { class: "help" }, t("eventsPreviewHelp"))),
      ),
      h("div", { class: "toolbar" }, h("span", { class: "grow" }), h("button", { class: "ghost", type: "button", onclick: () => closeEditor() }, t("cancel")), saveButton),
    );
    editor.replaceChildren(form);
    editor.hidden = false;
    drawPreview();
    name.focus();
  }

  function closeEditor() {
    editing = null;
    editor.hidden = true;
    editor.replaceChildren();
  }

  async function removeCalendar(calendar) {
    if (!confirm(t("eventsRemoveCalendarConfirm", { name: calendar.name }))) {
      return;
    }
    try {
      const current = saved();
      await saveSetting({ ...current, calendars: current.calendars.filter((item) => item.id !== calendar.id) });
      toast(t("eventsCalendarRemoved"));
      if (editing === calendar.id) {
        closeEditor();
      }
      drawCalendars();
      await loadEvents();
    } catch (error) {
      failed(error);
    }
  }

  function drawCalendars() {
    const { calendars } = saved();
    calendarList.replaceChildren(
      ...calendars.map((calendar) =>
        h(
          "li",
          { class: "sent-row" },
          iconChip("calendar", "purple", "sm"),
          h(
            "span",
            { class: "ticket-main" },
            h("span", { class: "ticket-subject" }, h("strong", {}, calendar.name)),
            h("span", { class: "muted small-text" }, [channelName(calendar.channelId), calendar.timeZone, t(`eventsTheme_${calendar.look?.theme ?? "rabble"}`)].join(" · ")),
          ),
          h(
            "span",
            { class: "row-actions" },
            h("button", { class: "ghost small", type: "button", onclick: () => openEditor(calendar) }, t("embedEdit")),
            h("button", { class: "ghost small", type: "button", onclick: () => removeCalendar(calendar) }, t("tagRemove")),
          ),
        ),
      ),
    );
    calendarEmpty.hidden = calendars.length > 0;
    showLimitCount(calendarCount, "calendars", calendars.length);
    addCalendar.disabled = calendars.length >= planLimit("calendars");
    drawCalendarPicker();
  }
  addCalendar.addEventListener("click", () => openEditor(null));

  // --- Event managers ---
  const managerList = checkList({ name: "eventManagers", items: data.roles.map((role) => roleItem(role, { dot: true })), checked: saved().managerRoleIds, filterKey: "filterRoles" });
  const saveManagers = h("button", { class: "primary", type: "button" }, t("save"));
  saveManagers.addEventListener("click", async () => {
    const managerRoleIds = [...managerList.querySelectorAll('input[name="eventManagers"]:checked')].map((box) => box.value);
    setBusy(saveManagers, true);
    try {
      await saveSetting({ ...saved(), managerRoleIds });
      toast(t("saved"));
    } catch (error) {
      failed(error);
    } finally {
      setBusy(saveManagers, false);
    }
  });

  // --- Events ---
  const eventList = h("ul", { class: "ticket-list" });
  const eventEmpty = h("p", { class: "muted empty" }, t("eventsNone"));
  const eventCount = h("span", { class: "count-pill" });
  const eventTitle = h("input", { id: "eventTitle", type: "text", maxLength: 100, required: true, placeholder: t("eventsEventTitlePlaceholder") });
  const eventCalendar = h("select", { id: "eventCalendar" });
  const eventDate = h("input", { id: "eventDate", type: "date", required: true });
  const eventTime = h("input", { id: "eventTime", type: "time", required: true });
  const eventDuration = h("input", { id: "eventDuration", type: "number", min: 5, max: 10080, step: 5, value: 60, required: true });
  const eventDescription = h("textarea", { id: "eventDescription", rows: 3, maxLength: 1000 });
  const eventLocation = h("input", { id: "eventLocation", type: "text", maxLength: 100, placeholder: t("eventsLocationPlaceholder") });
  const eventReminder = h("input", { id: "eventReminder", type: "number", min: 5, max: 10080, step: 5, placeholder: t("eventsReminderNone") });
  const eventRepeat = h("select", { id: "eventRepeat" });
  const eventCapacity = h("input", { id: "eventCapacity", type: "number", min: 1, max: 10000, placeholder: t("eventsCapacityNone") });
  const eventDiscord = h("input", { id: "eventDiscord", type: "checkbox" });
  const eventRoles = h("div", {});
  const eventHeading = h("h3", { class: "event-editor-title" }, t("eventsNewEvent"));
  const saveEvent = h("button", { class: "primary", type: "submit" }, icon("check", "icon small"), t("eventsSaveEvent"));
  const cancelEvent = h("button", { class: "ghost", type: "button", hidden: true }, t("cancel"));
  let events = [];
  let editingEvent = null;

  function drawCalendarPicker() {
    const { calendars } = saved();
    const keep = eventCalendar.value;
    eventCalendar.replaceChildren(...calendars.map((calendar) => h("option", { value: calendar.id, selected: calendar.id === keep }, `${calendar.name} (${calendar.timeZone})`)));
    eventForm.hidden = calendars.length === 0;
    needCalendar.hidden = calendars.length > 0;
  }

  function fillEventForm(event) {
    editingEvent = event?.id ?? null;
    eventHeading.textContent = event ? t("eventsEditEvent", { number: event.id }) : t("eventsNewEvent");
    cancelEvent.hidden = !event;
    eventTitle.value = event?.title ?? "";
    if (event) {
      eventCalendar.value = event.calendarId;
    }
    eventDate.value = event?.date ?? "";
    eventTime.value = event?.time ?? "";
    eventDuration.value = event?.durationMinutes ?? 60;
    eventDescription.value = event?.description ?? "";
    eventLocation.value = event?.location ?? "";
    eventReminder.value = event?.remindMinutes ?? "";
    const repeat = event?.repeat ?? "none";
    eventRepeat.replaceChildren(...EVENT_REPEATS.map((value) => h("option", { value, selected: repeat === value, disabled: value !== "none" && !pro && repeat !== value }, t(`eventsRepeat_${value}`))));
    eventCapacity.value = event?.capacity ?? "";
    eventCapacity.disabled = !pro && !event?.capacity;
    eventDiscord.checked = event?.discordSync === true;
    eventDiscord.disabled = !pro && !event?.discordSync;
    eventRoles.replaceChildren(checkList({ name: "eventPingRoles", items: roleOptions(data), checked: event?.pingRoleIds ?? [], filterKey: "filterRoles" }));
  }

  const numberOrNull = (input) => (input.value.trim() === "" ? null : Number(input.value));
  const eventForm = h(
    "form",
    {
      class: "event-form",
      onsubmit: async (submit) => {
        submit.preventDefault();
        const body = {
          calendarId: eventCalendar.value,
          title: eventTitle.value,
          date: eventDate.value,
          time: eventTime.value,
          durationMinutes: Number(eventDuration.value),
          description: eventDescription.value,
          location: eventLocation.value,
          remindMinutes: numberOrNull(eventReminder),
          pingRoleIds: [...eventRoles.querySelectorAll('input[name="eventPingRoles"]:checked')].map((box) => box.value),
          repeat: eventRepeat.value,
          capacity: numberOrNull(eventCapacity),
          discordSync: eventDiscord.checked,
        };
        setBusy(saveEvent, true);
        try {
          if (editingEvent) {
            await api(`/api/guilds/${guildId}/events/${editingEvent}`, { method: "PATCH", body });
          } else {
            await api(`/api/guilds/${guildId}/events`, { method: "POST", body });
          }
          toast(t(editingEvent ? "eventsEventSaved" : "eventsEventAdded"));
          fillEventForm(null);
          await loadEvents();
        } catch (error) {
          failed(error);
        } finally {
          setBusy(saveEvent, false);
        }
      },
    },
    eventHeading,
    field("eventsEventTitle", null, eventTitle),
    field("eventsCalendar", "eventsCalendarHelp", eventCalendar),
    h("div", { class: "event-pair three" }, field("eventsDate", null, eventDate), field("eventsTime", null, eventTime), field("eventsDuration", null, eventDuration)),
    field("eventsDescription", null, eventDescription),
    field("eventsLocation", null, eventLocation),
    field("eventsReminder", "eventsReminderHelp", eventReminder),
    h("div", { class: "field" }, h("span", { class: "field-label" }, t("eventsPingRoles")), eventRoles, h("span", { class: "help" }, t("eventsPingRolesHelp"))),
    h("div", { class: "event-pair" }, field("eventsRepeat", null, eventRepeat), field("eventsCapacity", null, eventCapacity)),
    h("label", { class: "switch" }, eventDiscord, h("span", {}, t("eventsDiscordSync"))),
    h("span", { class: "help" }, t("eventsDiscordSyncHelp")),
    proNote("eventsProExtras"),
    h("div", { class: "toolbar" }, h("span", { class: "grow" }), cancelEvent, saveEvent),
  );
  const needCalendar = h("p", { class: "muted empty" }, t("eventsNeedCalendar"));
  cancelEvent.addEventListener("click", () => fillEventForm(null));

  // An event's start as the calendar's time zone has it (what staff typed).
  const eventWhen = (event, timeZone) => {
    const options = { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" };
    try {
      return new Date(event.startsAt).toLocaleString(state.language, { ...options, timeZone });
    } catch {
      return new Date(event.startsAt).toLocaleString(state.language, options);
    }
  };

  async function loadEvents() {
    const result = await api(`/api/guilds/${guildId}/events`);
    events = result.events;
    const { calendars } = saved();
    eventList.replaceChildren(
      ...events.map((event) =>
        h(
          "li",
          { class: "sent-row" },
          iconChip("calendar", "blue", "sm"),
          h(
            "span",
            { class: "ticket-main" },
            h("span", { class: "ticket-subject" }, h("strong", {}, `#${event.id} ${event.title}`)),
            h(
              "span",
              { class: "muted small-text" },
              [eventWhen(event, calendars.find((calendar) => calendar.id === event.calendarId)?.timeZone), calendars.find((calendar) => calendar.id === event.calendarId)?.name, event.repeat === "none" ? null : t(`eventsRepeat_${event.repeat}`)].filter(Boolean).join(" · "),
            ),
            h(
              "span",
              { class: "muted small-text" },
              t("eventsAnswers", { going: formatNumber(event.counts.going), maybe: formatNumber(event.counts.maybe), no: formatNumber(event.counts.no) }),
              event.capacity ? ` · ${t("eventsSpots", { count: formatNumber(event.capacity) })}` : "",
              event.counts.waitlist > 0 ? ` · ${t("eventsWaiting", { count: formatNumber(event.counts.waitlist) })}` : "",
            ),
          ),
          h(
            "span",
            { class: "row-actions" },
            h(
              "button",
              {
                class: "ghost small",
                type: "button",
                onclick: () => {
                  fillEventForm(event);
                  eventTitle.focus();
                },
              },
              t("embedEdit"),
            ),
            h(
              "button",
              {
                class: "ghost small",
                type: "button",
                onclick: async () => {
                  if (!confirm(t("eventsDeleteConfirm", { title: event.title }))) {
                    return;
                  }
                  try {
                    await api(`/api/guilds/${guildId}/events/${event.id}`, { method: "DELETE" });
                    toast(t("eventsEventDeleted"));
                    if (editingEvent === event.id) {
                      fillEventForm(null);
                    }
                    await loadEvents();
                  } catch (error) {
                    failed(error);
                  }
                },
              },
              t("tagRemove"),
            ),
          ),
        ),
      ),
    );
    eventEmpty.hidden = events.length > 0;
    showLimitCount(eventCount, "calendarEvents", result.upcoming, result.max);
  }

  fillEventForm(null);
  drawCalendars();
  show(
    guildLayout(
      data,
      "events",
      pageHero("events", t("eventsIntro"), data),
      withGuide(
        "events",
        data,
        card(t("eventsCalendars"), "calendar", "purple", h("div", { class: "toolbar" }, h("p", { class: "help grow" }, t("eventsCalendarsHelp")), calendarCount, addCalendar), calendarEmpty, calendarList, editor),
        card(t("eventsUpcoming"), "list", "blue", h("div", { class: "toolbar" }, h("p", { class: "help grow" }, t("eventsUpcomingHelp")), eventCount), eventEmpty, eventList),
        card(t("eventsEventCard"), "edit", "pink", needCalendar, eventForm),
        card(t("eventsManagers"), "shield", "amber", h("p", { class: "help" }, t("eventsManagersHelp")), managerList, h("div", { class: "toolbar" }, h("span", { class: "grow" }), saveManagers)),
      ),
    ),
  );
  await loadEvents();
}

// --- Form feeds --------------------------------------------------------------------

// Google Forms (or anything that can send a web request) posting each
// response in a channel. Each feed has its own Apps Script to paste into the
// form, with the feed's address and secret in it.
const FORM_DEFAULT_COLOR = "#8b5cf6";

// Name, channel, ping, colour and email: the same boxes for adding and editing.
function formFeedFields(data, guildId, prefix, feed) {
  const roles = data.roles.filter((role) => role.id !== guildId && !role.managed).map((role) => roleItem(role));
  const name = h("input", { id: `${prefix}Name`, type: "text", required: true, maxLength: 80, value: feed?.name ?? "", placeholder: t("formsNamePlaceholder") });
  const channel = picker({ id: `${prefix}Channel`, options: postableChannels(data), value: feed?.channelId ?? null, emptyLabel: t("embedPickChannel") });
  channel.required = true;
  const ping = pingRolesField({ labelKey: "formsRole", helpKey: "formsRoleHelp", roles, value: pingRolesOf(feed), emptyKey: "feedsNoRole" });
  const color = h("input", { id: `${prefix}Color`, type: "color", value: Number.isInteger(feed?.color) ? hexColor(feed.color) : FORM_DEFAULT_COLOR, "aria-label": t("embedColor") });
  const email = h("input", { id: `${prefix}Email`, type: "checkbox", checked: feed?.showEmail === true });
  const element = h(
    "div",
    {},
    h("div", { class: "embed-grid" }, field("formsName", "formsNameHelp", name), field("formsChannel", null, channel)),
    h("div", { class: "embed-grid" }, ping.element, field("formsColor", null, color)),
    h("label", { class: "check" }, email, h("span", {}, t("formsShowEmail"))),
    h("p", { class: "help" }, t("formsShowEmailHelp")),
  );
  const values = () => ({
    name: name.value,
    channelId: channel.value,
    roleIds: readRoleChooser(ping.chooser),
    color: Number.parseInt(color.value.slice(1), 16),
    showEmail: email.checked,
  });
  return { element, values, focus: () => name.focus() };
}

// The steps and the script to paste into the form, with Copy and New secret.
function formSetupBox(guildId, feed, onChanged) {
  if (!feed.script) {
    return h("p", { class: "muted" }, t("formsScriptHidden"));
  }
  const script = h("textarea", { class: "mono form-script", rows: 12, readonly: true, spellcheck: false, "aria-label": t("formsScript") }, feed.script);
  script.value = feed.script;
  const copy = h(
    "button",
    {
      class: "primary small",
      type: "button",
      onclick: () =>
        navigator.clipboard?.writeText(script.value).then(
          () => toast(t("formsCopied")),
          () => script.select(),
        ) ?? script.select(),
    },
    icon("copy", "icon small"),
    t("formsCopy"),
  );
  const renew = h(
    "button",
    {
      class: "ghost small",
      type: "button",
      onclick: async () => {
        if (!confirm(t("formsNewSecretConfirm", { name: feed.name }))) {
          return;
        }
        setBusy(renew, true);
        try {
          await api(`/api/guilds/${guildId}/forms/${feed.id}/secret`, { method: "POST" });
          toast(t("formsNewSecretDone"));
          onChanged();
        } catch (error) {
          failed(error);
          setBusy(renew, false);
        }
      },
    },
    icon("refresh", "icon small"),
    t("formsNewSecret"),
  );
  return h(
    "div",
    { class: "form-setup" },
    h("ol", { class: "form-steps" }, ["formsStep1", "formsStep2", "formsStep3", "formsStep4"].map((key) => h("li", {}, t(key)))),
    script,
    h("div", { class: "toolbar" }, h("span", { class: "help grow" }, t("formsSecretHelp")), renew, copy),
  );
}

function formFeedRow(guildId, feed, data, onChanged) {
  const channel = data.channels.find((item) => item.id === feed.channelId);
  const panel = h("div", { class: "feed-editor", hidden: true });
  let open = null;
  const toggle = (which, build) => {
    if (open === which) {
      panel.hidden = true;
      panel.replaceChildren();
      open = null;
      return;
    }
    open = which;
    panel.replaceChildren(build());
    panel.hidden = false;
  };

  const editor = () => {
    const fields = formFeedFields(data, guildId, `formEdit${feed.id}`, feed);
    const save = h("button", { class: "primary small", type: "submit" }, t("feedsSave"));
    const form = h(
      "form",
      {
        onsubmit: async (event) => {
          event.preventDefault();
          setBusy(save, true);
          try {
            await api(`/api/guilds/${guildId}/forms/${feed.id}`, { method: "PATCH", body: fields.values() });
            toast(t("formsEdited", { name: feed.name }));
            onChanged();
          } catch (error) {
            failed(error);
            setBusy(save, false);
          }
        },
      },
      fields.element,
      h("div", { class: "toolbar" }, h("span", { class: "grow" }), h("button", { class: "ghost small", type: "button", onclick: () => toggle("edit") }, t("cancel")), save),
    );
    queueMicrotask(fields.focus);
    return form;
  };

  const facts = [
    channel ? `#${channel.name}` : t("unknownOption", { id: feed.channelId }),
    t("formsPosts", { count: feed.posts }),
    feed.lastPostAt ? t("formsLastPost", { date: formatAgo(feed.lastPostAt) }) : t("formsWaiting"),
  ];
  const test = h(
    "button",
    {
      class: "ghost small",
      type: "button",
      onclick: async () => {
        setBusy(test, true);
        try {
          await api(`/api/guilds/${guildId}/forms/${feed.id}/test`, { method: "POST" });
          toast(t("formsTestSent"));
        } catch (error) {
          failed(error);
        } finally {
          setBusy(test, false);
        }
      },
    },
    t("testSendShort"),
  );

  return h(
    "li",
    { class: "sent-row feed-row" },
    iconChip("file", "green", "sm"),
    h(
      "span",
      { class: "ticket-main" },
      h("span", { class: "ticket-subject" }, h("strong", {}, feed.name), feed.formTitle ? [" ", h("span", { class: "badge" }, feed.formTitle)] : null),
      h("span", { class: "muted" }, facts.join(" · ")),
      feed.lastError ? h("span", { class: "danger-text small-text" }, t("feedsProblem", { error: feed.lastError })) : null,
    ),
    h(
      "span",
      { class: "row-actions" },
      h("button", { class: feed.posts === 0 ? "primary small" : "ghost small", type: "button", onclick: () => toggle("setup", () => formSetupBox(guildId, feed, onChanged)) }, t("formsSetUp")),
      test,
      h("button", { class: "ghost small", type: "button", onclick: () => toggle("edit", editor) }, t("embedEdit")),
      h(
        "button",
        {
          class: "ghost small",
          type: "button",
          onclick: async () => {
            if (!confirm(t("formsRemoveConfirm", { name: feed.name }))) {
              return;
            }
            try {
              await api(`/api/guilds/${guildId}/forms/${feed.id}`, { method: "DELETE" });
              toast(t("formsRemoved"));
              onChanged();
            } catch (error) {
              failed(error);
            }
          },
        },
        t("tagRemove"),
      ),
    ),
    panel,
  );
}

async function showForms(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const list = h("ul", { class: "ticket-list" });
  const empty = h("p", { class: "muted empty" }, t("formsNone"));
  const countPill = h("span", { class: "count-pill" });
  const add = h("button", { class: "primary", type: "submit" }, icon("plus", "icon small"), t("formsAdd"));
  const fields = formFeedFields(data, guildId, "formNew", null);
  // The feed just added opens on its setup steps.
  let justAdded = null;

  async function load() {
    const result = await api(`/api/guilds/${guildId}/forms`);
    const reload = () => load().catch(failed);
    const rows = result.forms.map((feed) => formFeedRow(guildId, feed, data, reload));
    list.replaceChildren(...rows);
    if (justAdded !== null) {
      const index = result.forms.findIndex((feed) => feed.id === justAdded);
      rows[index]?.querySelector(".row-actions button")?.click();
      rows[index]?.scrollIntoView({ block: "nearest" });
      justAdded = null;
    }
    empty.hidden = result.forms.length > 0;
    showLimitCount(countPill, "formFeeds", result.forms.length, result.max);
    add.disabled = result.forms.length >= result.max;
  }

  const form = h(
    "form",
    {
      onsubmit: async (event) => {
        event.preventDefault();
        setBusy(add, true);
        try {
          const result = await api(`/api/guilds/${guildId}/forms`, { method: "POST", body: fields.values() });
          toast(t("formsAdded", { name: result.form.name }));
          justAdded = result.form.id;
          form.reset();
          await load();
        } catch (error) {
          failed(error);
        } finally {
          setBusy(add, false);
        }
      },
    },
    fields.element,
    h("div", { class: "toolbar" }, h("span", { class: "grow" }), add),
  );

  show(
    guildLayout(
      data,
      "forms",
      pageHero("forms", t("formsIntro"), data),
      withGuide(
        "forms",
        data,
        card(t("formsNew"), "plus", "green", form),
        card(t("page_forms"), "list", "blue", h("div", { class: "toolbar" }, h("p", { class: "help grow" }, t("formsListHelp")), countPill), empty, list),
      ),
    ),
  );
  await load();
}

// --- Backup ------------------------------------------------------------------

// Download every setting as a file, or restore one: the file is checked first
// and the page lists what would change before anything is saved.
async function showBackup(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const download = h("a", { class: "button primary", href: `/api/guilds/${guildId}/backup`, download: "" }, icon("download", "icon small"), t("backupDownload"));
  const file = h("input", { id: "backupFile", type: "file", accept: ".json,application/json" });
  const review = h("div", { class: "backup-review", hidden: true });
  // The chosen file as uploaded: { file: its text, fileName }. The server
  // checks it again in full; these checks only spare a pointless upload.
  let upload = null;

  const itemList = (items, line) => h("ul", { class: "backup-list" }, ...items.map((item) => h("li", {}, line(item))));

  // `plan` is the review of a restore; `restore()` does it for real.
  function showPlan(plan, restore, where = review) {
    const parts = [];
    if (plan.changes.length === 0) {
      parts.push(h("p", { class: "muted" }, t("backupNothing")));
    } else {
      parts.push(h("h3", {}, t("backupChanges", { count: plan.changes.length })), itemList(plan.changes, (change) => change.label));
    }
    if (plan.skipped.length > 0) {
      parts.push(
        h("h3", {}, t("backupSkipped", { count: plan.skipped.length })),
        itemList(plan.skipped, (entry) => [h("strong", {}, entry.label), " ", h("span", { class: "muted" }, entry.reason === "invalid" && entry.message ? entry.message : t(`backupReason_${entry.reason}`))]),
      );
    }
    if (plan.unchanged > 0) {
      parts.push(h("p", { class: "muted small-text" }, t("backupUnchanged", { count: plan.unchanged })));
    }
    if (plan.changes.length > 0) {
      const confirmButton = h("button", { class: "primary", type: "button" }, icon("upload", "icon small"), t("backupRestore"));
      confirmButton.addEventListener("click", async () => {
        if (!confirm(t("backupRestoreConfirm", { count: plan.changes.length }))) {
          return;
        }
        setBusy(confirmButton, true);
        try {
          const result = await restore();
          toast(t("backupRestored", { count: result.changes.length }));
          await showBackup(guildId);
        } catch (error) {
          failed(error);
          setBusy(confirmButton, false);
        }
      });
      parts.push(h("div", { class: "toolbar" }, h("span", { class: "grow" }), confirmButton));
    }
    where.replaceChildren(...parts);
    where.hidden = false;
  }

  // Automatic backups (Pro): how often, and the saved ones to restore.
  const autoBox = h("div", { class: "stack" });
  const autoReview = h("div", { class: "backup-review", hidden: true });
  const autoCard = card(t("autoBackupTitle"), "archive", "purple", autoBox, autoReview);
  function drawAuto(state) {
    const every = h(
      "select",
      { id: "autoBackupEvery", disabled: !state.pro && !state.schedule },
      ...["off", "daily", "weekly"].map((value) =>
        h("option", { value, selected: (state.schedule?.every ?? "off") === value, disabled: value !== "off" && !state.pro }, t(`autoBackupEvery_${value}`)),
      ),
    );
    every.addEventListener("change", async () => {
      setBusy(every, true);
      try {
        drawAuto(await api(`/api/guilds/${guildId}/backup/auto`, { method: "PUT", body: { every: every.value === "off" ? null : every.value } }));
        toast(t("saved"));
      } catch (error) {
        failed(error);
        setBusy(every, false);
      }
    });
    const rows = state.backups.map((backup) => {
      const check = h("button", { type: "button", class: "ghost small" }, icon("upload", "icon small"), t("autoBackupRestore"));
      check.addEventListener("click", async () => {
        setBusy(check, true);
        try {
          const url = `/api/guilds/${guildId}/backup/auto/${backup.id}/restore`;
          showPlan(await api(url, { method: "POST", body: { dryRun: true } }), () => api(url, { method: "POST", body: { dryRun: false } }), autoReview);
          autoReview.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
        } catch (error) {
          failed(error);
        } finally {
          setBusy(check, false);
        }
      });
      return h(
        "li",
        { class: "toolbar" },
        h("span", { class: "grow" }, h("strong", {}, formatDate(backup.createdAt)), " ", h("span", { class: "muted" }, t("autoBackupSettings", { count: backup.settings }))),
        h("a", { class: "button ghost small", href: `/api/guilds/${guildId}/backup/auto/${backup.id}`, download: "" }, icon("download", "icon small"), t("backupDownload")),
        check,
      );
    });
    autoBox.replaceChildren(
      h("p", { class: "help" }, t(state.pro ? "autoBackupHelp" : "autoBackupHelpFree", { keep: state.keep })),
      h("div", { class: "toolbar" }, h("label", { for: "autoBackupEvery" }, t("autoBackupEveryLabel")), every, state.pro ? null : proBadge()),
      rows.length > 0 ? h("ul", { class: "backup-list" }, ...rows) : h("p", { class: "muted" }, t("autoBackupNone")),
    );
  }

  file.addEventListener("change", async () => {
    review.hidden = true;
    upload = null;
    const chosen = file.files?.[0];
    if (!chosen) {
      return;
    }
    if (chosen.size > 512 * 1024) {
      toast(t("backupTooBig"), "error");
      return;
    }
    // Only a .json file whose type is JSON or unknown (some systems give none).
    if (!/\.json$/i.test(chosen.name) || !["", "application/json", "text/json"].includes(chosen.type)) {
      toast(t("backupNotJson"), "error");
      file.value = "";
      return;
    }
    const text = await chosen.text();
    try {
      JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
      toast(t("backupNotJson"), "error");
      file.value = "";
      return;
    }
    upload = { file: text, fileName: chosen.name };
    try {
      const chosenUpload = upload;
      showPlan(await api(`/api/guilds/${guildId}/backup/restore`, { method: "POST", body: { ...chosenUpload, dryRun: true } }), () =>
        api(`/api/guilds/${guildId}/backup/restore`, { method: "POST", body: { ...chosenUpload, dryRun: false } }),
      );
    } catch (error) {
      failed(error);
    }
  });

  show(
    guildLayout(
      data,
      "backup",
      pageHero("backup", t("backupIntro"), data),
      withGuide(
        "backup",
        data,
        card(t("backupDownloadTitle"), "download", "cyan", h("p", { class: "help" }, t("backupDownloadHelp")), h("div", { class: "toolbar" }, download)),
        card(t("backupRestoreTitle"), "upload", "amber", field("backupFile", "backupFileHelp", file), review),
        autoCard,
      ),
    ),
  );
  try {
    drawAuto(await api(`/api/guilds/${guildId}/backup/auto`));
  } catch (error) {
    autoCard.hidden = true;
    failed(error);
  }
}

// --- Branding ----------------------------------------------------------------------

const BRANDING_NICKNAME_MAX = 32;
// Each image is sent as a data: URL. Keeping both under about 400 KB keeps
// the request under nginx's default 1 MB limit.
const BRANDING_IMAGE_MAX = 400_000;
const BRANDING_SIZES = { avatar: [512, 512], banner: [960, 384] };
const BRANDING_FALLBACK_COLOR = "#7c5cff";

// Reads an image file, crops it to fill width×height and shrinks it, in the
// browser. Returns a data: URL (PNG, else WebP, else JPEG, whichever fits).
async function shrinkImage(file, [width, height]) {
  const source = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  const image = new Image();
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = () => reject(new Error("Not an image"));
    image.src = source;
  });
  if (!image.naturalWidth || !image.naturalHeight) {
    throw new Error("Not an image");
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const drawWidth = image.naturalWidth * scale;
  const drawHeight = image.naturalHeight * scale;
  canvas.getContext("2d").drawImage(image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
  for (const [type, quality] of [["image/png"], ["image/webp", 0.9], ["image/jpeg", 0.88], ["image/jpeg", 0.7]]) {
    const url = canvas.toDataURL(type, quality);
    if (url.startsWith(`data:${type}`) && url.length <= BRANDING_IMAGE_MAX) {
      return url;
    }
  }
  throw new Error("Too big");
}

// The Branding page: the bot's nickname, avatar and banner in this
// server (Discord's per-server profile), and the embed colour.
// --- Custom bot (Pro) ----------------------------------------------------------------
// The server's own bot: its token, its status, and the link to invite it
// (routes/customBot.js). Only the server's owner can change it.

async function showCustomBot(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const body = h("div", { class: "stack" });
  const button = (label, iconName, className, run) => {
    const element = h("button", { type: "button", class: className }, icon(iconName, "icon small"), label);
    element.addEventListener("click", async () => {
      setBusy(element, true);
      try {
        await run();
      } catch (error) {
        failed(error);
      } finally {
        setBusy(element, false);
      }
    });
    return element;
  };

  const statusOf = (bot) => {
    if (!bot.enabled) {
      return ["off", t("customBotPaused")];
    }
    if (bot.live) {
      return ["on", t("customBotRunning")];
    }
    if (bot.lastError) {
      return ["off", bot.lastError];
    }
    if (bot.heartbeatAt && !bot.inGuild) {
      return ["soon", t("customBotNotInvited")];
    }
    return ["soon", t("customBotStarting")];
  };

  const steps = () =>
    card(
      t("customBotHowTitle"),
      "book",
      "blue",
      h(
        "ol",
        { class: "steps-list" },
        ...["customBotStep1", "customBotStep2", "customBotStep3", "customBotStep4", "customBotStep5"].map((key) => h("li", {}, t(key))),
      ),
      h("a", { class: "button ghost small", href: "https://discord.com/developers/applications", target: "_blank", rel: "noopener" }, icon("external", "icon small"), t("customBotPortal")),
    );

  function tokenForm(state, replacing) {
    const input = h("input", { id: "customBotToken", type: "password", autocomplete: "off", spellcheck: "false", "data-1p-ignore": "", "data-lpignore": "true", maxLength: 200, placeholder: t("customBotTokenPlaceholder") });
    const save = button(t(replacing ? "customBotReplace" : "customBotSave"), "key", "primary", async () => {
      const result = await api(`/api/guilds/${guildId}/custom-bot`, { method: "PUT", body: { token: input.value.trim() } });
      input.value = "";
      toast(t("customBotSaved"));
      draw(result);
      if (result.missingIntents?.length > 0) {
        toast(t("customBotIntents", { intents: result.missingIntents.map((name) => t(`customBotIntent_${name}`)).join(", ") }), "error");
      }
    });
    return card(
      t(replacing ? "customBotReplaceTitle" : "customBotTokenTitle"),
      "key",
      "amber",
      field("customBotToken", "customBotTokenHelp", input),
      h("div", { class: "toolbar" }, h("span", { class: "grow" }), save),
    );
  }

  function statusCard(state) {
    const bot = state.bot;
    const [tone, text] = statusOf(bot);
    const actions = state.isOwner
      ? [
          h("a", { class: "button primary small", href: bot.inviteUrl, target: "_blank", rel: "noopener" }, icon("plus", "icon small"), t("customBotInvite")),
          button(t(bot.enabled ? "customBotPause" : "customBotStart"), bot.enabled ? "x" : "check", "ghost small", async () =>
            draw(await api(`/api/guilds/${guildId}/custom-bot`, { method: "PATCH", body: { enabled: !bot.enabled } })),
          ),
          button(t("customBotRemove"), "x", "ghost small danger", async () => {
            if (!confirm(t("customBotRemoveConfirm"))) {
              return;
            }
            draw(await api(`/api/guilds/${guildId}/custom-bot`, { method: "DELETE" }));
            toast(t("customBotRemoved"));
          }),
        ]
      : [];
    return card(
      t("customBotStatusTitle"),
      "bot",
      "purple",
      h(
        "div",
        { class: "toolbar" },
        bot.avatarUrl ? h("img", { class: "avatar", src: bot.avatarUrl, alt: "", width: 40, height: 40 }) : icon("bot", "icon"),
        h("span", { class: "grow" }, h("strong", {}, bot.name), " ", h("span", { class: `status ${tone}` }, text)),
      ),
      h("p", { class: "help" }, t(bot.live ? "customBotLiveHelp" : "customBotWaitHelp")),
      actions.length > 0 ? h("div", { class: "toolbar" }, ...actions) : null,
    );
  }

  function draw(state) {
    const parts = [];
    if (!state.available) {
      parts.push(card(t("customBotTitle"), "bot", "purple", h("p", { class: "help" }, t("customBotUnavailable"))));
    } else if (!state.bot && !state.pro) {
      parts.push(
        card(t("customBotTitle"), "bot", "purple", h("p", { class: "help" }, t("customBotProHelp")), h("div", { class: "toolbar" }, proBadge(), h("a", { class: "button primary small", href: "/pro" }, icon("sparkles", "icon small"), t("customBotGetPro")))),
        steps(),
      );
    } else {
      if (state.bot) {
        parts.push(statusCard(state));
      }
      if (!state.isOwner) {
        parts.push(card(t("customBotTitle"), "bot", "purple", h("p", { class: "help" }, t("customBotOwnerOnly"))));
      } else if (state.pro) {
        parts.push(tokenForm(state, Boolean(state.bot)));
      } else {
        parts.push(card(t("customBotTitle"), "bot", "purple", h("p", { class: "help" }, t("customBotProEnded")), proBadge()));
      }
      if (!state.bot) {
        parts.push(steps());
      }
    }
    body.replaceChildren(...parts);
  }

  show(guildLayout(data, "custombot", pageHero("custombot", t("custombotIntro"), data), withGuide("custombot", data, body)));
  try {
    draw(await api(`/api/guilds/${guildId}/custom-bot`));
  } catch (error) {
    failed(error);
  }
}

async function showBranding(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  let saved;
  try {
    saved = await api(`/api/guilds/${guildId}/branding`);
  } catch (error) {
    failed(error);
    return;
  }
  // What's changed and not saved yet. Images: a data: URL, or null for the default.
  let draft = {};

  const nickname = h("input", { id: "brandingNickname", type: "text", maxLength: BRANDING_NICKNAME_MAX, autocomplete: "off" });
  const colorInput = h("input", { id: "brandingColor", type: "color", "aria-label": t("brandingColor") });
  const colorState = h("p", { class: "help" });
  const saveButton = h("button", { class: "primary", type: "button" }, icon("check", "icon small"), t("brandingSave"));
  // Pro: the server's own line under the bot's everyday embeds.
  const footerPro = guildPlan() === Plan.PRO;
  const footerInput = h("input", { id: "brandingFooterText", type: "text", maxLength: 100, autocomplete: "off", disabled: !footerPro && !saved.footer, placeholder: t("brandingFooterPlaceholder") });
  footerInput.addEventListener("input", () => refresh());

  // Preview: the bot's profile card, and an embed in the chosen colour.
  const previewBanner = h("div", { class: "brand-banner" });
  const previewAvatar = h("img", { class: "brand-avatar", alt: "" });
  const previewName = h("strong", { class: "brand-name" });
  const sampleAvatar = h("img", { class: "discord-avatar", alt: "" });
  const sampleName = h("strong", {});
  const sampleEmbed = h(
    "div",
    { class: "brand-embed" },
    h("strong", {}, t("brandingSampleTitle")),
    h("p", {}, t("brandingSampleText")),
  );

  const current = (part) => (part in draft ? draft[part] : saved[part]);
  const imageOf = (part) => {
    const changed = draft[part];
    if (changed !== undefined) {
      return changed ?? saved.defaults[`${part}Url`];
    }
    return saved[`${part}Url`] ?? saved.defaults[`${part}Url`];
  };
  const colorOf = () => {
    const value = current("color");
    return value === null || value === undefined ? null : hexColor(value);
  };

  function refresh() {
    const name = nickname.value.trim() || saved.defaults.name;
    const avatar = imageOf("avatar");
    const banner = imageOf("banner");
    const color = colorOf();
    previewAvatar.hidden = !avatar;
    sampleAvatar.hidden = !avatar;
    if (avatar) {
      previewAvatar.src = avatar;
      sampleAvatar.src = avatar;
    }
    previewBanner.replaceChildren(banner ? h("img", { src: banner, alt: "" }) : "");
    previewBanner.style.setProperty("--brand", color ?? BRANDING_FALLBACK_COLOR);
    sampleEmbed.style.setProperty("--brand", color ?? BRANDING_FALLBACK_COLOR);
    previewName.replaceChildren(name, h("span", { class: "app-badge" }, "APP"));
    sampleName.replaceChildren(name, " ", h("span", { class: "app-badge" }, "APP"));
    colorState.textContent = color ? "" : t("brandingColorUsingDefault");
    colorState.hidden = Boolean(color);
    saveButton.disabled = Object.keys(changes()).length === 0;
  }

  // The fields that differ from what Discord and the dashboard have now.
  function changes() {
    const body = {};
    const nick = nickname.value.trim() || null;
    if (nick !== (saved.nickname ?? null)) {
      body.nickname = nick;
    }
    for (const part of ["avatar", "banner"]) {
      if (draft[part] !== undefined) {
        body[part] = draft[part];
      }
    }
    if ("color" in draft && draft.color !== saved.color) {
      body.color = draft.color;
    }
    const footer = footerInput.value.trim() || null;
    if (footer !== (saved.footer ?? null)) {
      body.footer = footer;
    }
    return body;
  }

  function fill() {
    draft = {};
    footerInput.value = saved.footer ?? "";
    nickname.value = saved.nickname ?? "";
    nickname.placeholder = saved.defaults.name;
    colorInput.value = saved.color === null ? BRANDING_FALLBACK_COLOR : hexColor(saved.color);
    refresh();
  }

  const setColor = (value) => {
    draft.color = value;
    if (value !== null) {
      colorInput.value = hexColor(value);
    }
    refresh();
  };
  colorInput.addEventListener("input", () => setColor(Number.parseInt(colorInput.value.slice(1), 16)));
  nickname.addEventListener("input", refresh);
  const swatches = [BRANDING_FALLBACK_COLOR, ...EMBED_SWATCHES].map((swatch) => {
    const button = h("button", { type: "button", class: "swatch", title: swatch, "aria-label": swatch, onclick: () => setColor(Number.parseInt(swatch.slice(1), 16)) });
    button.style.setProperty("--swatch", swatch);
    return button;
  });

  // A file picker and a "use default" button for the avatar or banner.
  function imagePicker(part) {
    const input = h("input", { id: `branding_${part}`, type: "file", accept: "image/png,image/jpeg,image/webp,image/gif", class: "visually-hidden" });
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      input.value = "";
      if (!file) {
        return;
      }
      try {
        draft[part] = await shrinkImage(file, BRANDING_SIZES[part]);
      } catch {
        toast(t("brandingImageFailed"), "error");
        return;
      }
      refresh();
    });
    const choose = h("label", { class: "button ghost small", for: input.id }, icon("upload", "icon small"), t("brandingChooseImage"));
    const reset = h(
      "button",
      {
        type: "button",
        class: "ghost small",
        onclick: () => {
          draft[part] = null;
          refresh();
        },
      },
      icon("refresh", "icon small"),
      t("brandingUseDefault"),
    );
    const label = part === "avatar" ? "brandingAvatar" : "brandingBanner";
    return h(
      "div",
      { class: "field" },
      h("span", { class: "field-label" }, t(label)),
      h("div", { class: "toolbar" }, input, choose, reset),
      h("span", { class: "help" }, t(`${label}Help`)),
    );
  }

  saveButton.addEventListener("click", async () => {
    const body = changes();
    if (Object.keys(body).length === 0) {
      toast(t("brandingNothing"));
      return;
    }
    setBusy(saveButton, true);
    try {
      saved = await api(`/api/guilds/${guildId}/branding`, { method: "PATCH", body });
      state.cache = null;
      fill();
      toast(t("brandingSaved"));
    } catch (error) {
      failed(error);
    } finally {
      setBusy(saveButton, false);
      refresh();
    }
  });
  const discard = h("button", { class: "ghost", type: "button", onclick: fill }, t("brandingDiscard"));

  show(
    guildLayout(
      data,
      "branding",
      pageHero("branding", t("brandingIntro"), data),
      h(
        "div",
        { class: "brand-grid" },
        h(
          "div",
          { class: "brand-column" },
          card(
            t("brandingProfile"),
            "user",
            "pink",
            field("brandingNickname", "brandingNicknameHelp", nickname),
            imagePicker("avatar"),
            imagePicker("banner"),
            h("p", { class: "help" }, t("brandingRateHelp")),
          ),
          card(
            t("brandingColor"),
            "palette",
            "purple",
            h("p", { class: "help" }, t("brandingColorHelp")),
            h(
              "div",
              { class: "toolbar" },
              colorInput,
              h("div", { class: "swatches" }, swatches),
              h("button", { type: "button", class: "ghost small", onclick: () => setColor(null) }, icon("refresh", "icon small"), t("brandingColorDefault")),
            ),
            colorState,
          ),
          card(
            t("brandingFooter"),
            "message",
            "amber",
            field("brandingFooterText", footerPro ? "brandingFooterHelp" : "brandingFooterHelpFree", footerInput),
            footerPro ? null : proBadge(),
          ),
        ),
        card(
          t("brandingPreview"),
          "image",
          "blue",
          h(
            "div",
            { class: "embed-preview brand-preview" },
            h("div", { class: "brand-card" }, previewBanner, previewAvatar, h("div", { class: "brand-card-body" }, previewName)),
            h("div", { class: "discord-message" }, sampleAvatar, h("div", { class: "discord-body" }, h("div", { class: "discord-head" }, sampleName), sampleEmbed)),
          ),
          h("p", { class: "help" }, t("brandingLimits")),
        ),
      ),
      h("div", { class: "toolbar" }, h("span", { class: "grow" }), discard, saveButton),
    ),
  );
  fill();
}

// --- Server stats ------------------------------------------------------------------

const COUNTER_PRESET_NAMES = ["members", "humans", "bots", "boosts", "channels", "roles"];
const COUNTER_TEMPLATE_MAX = 60;

// A counter: its channel's current name (or that it's being created), and its
// name template, editable in place.
function counterRow(guildId, counter, data, onChanged) {
  const channel = counter.channelId && data.channels.find((item) => item.id === counter.channelId);
  const input = h("input", { type: "text", value: counter.template, maxLength: COUNTER_TEMPLATE_MAX, "aria-label": t("countersName") });
  const save = h("button", { class: "small", type: "button", hidden: true }, t("save"));
  input.addEventListener("input", () => {
    save.hidden = input.value.trim() === counter.template;
  });
  save.addEventListener("click", async () => {
    setBusy(save, true);
    try {
      await api(`/api/guilds/${guildId}/counters/${counter.id}`, { method: "PATCH", body: { template: input.value } });
      toast(t("countersSaved"));
      onChanged();
    } catch (error) {
      failed(error);
      setBusy(save, false);
    }
  });
  const remove = h(
    "button",
    {
      class: "ghost small",
      type: "button",
      onclick: async () => {
        if (!confirm(t("countersRemoveConfirm"))) {
          return;
        }
        try {
          const result = await api(`/api/guilds/${guildId}/counters/${counter.id}`, { method: "DELETE" });
          toast(t(result.channelDeleted ? "countersRemoved" : "countersRemovedKeptChannel"));
          onChanged();
        } catch (error) {
          failed(error);
        }
      },
    },
    t("tagRemove"),
  );
  const status = counter.channelId
    ? h("span", { class: "muted" }, icon("volume", "icon small"), " ", channel ? channel.name : t("countersChannelPending"))
    : counter.error
      ? null
      : h("span", { class: "muted" }, t("countersCreating"));
  return h(
    "li",
    { class: "sent-row counter-row" },
    iconChip("chart", "blue", "sm"),
    h("span", { class: "ticket-main" }, h("span", { class: "counter-edit" }, withVariables(input, "counter", { preview: false }), save), status, counter.error ? h("span", { class: "danger-text small-text" }, t("feedsProblem", { error: counter.error })) : null),
    remove,
  );
}

async function showCounters(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const list = h("ul", { class: "ticket-list" });
  const empty = h("p", { class: "muted empty" }, t("countersNone"));
  const countPill = h("span", { class: "count-pill" });
  const add = h("button", { class: "primary", type: "submit" }, icon("plus", "icon small"), t("countersAdd"));
  let presets = {};
  const nameInput = h("input", { id: "counterName", type: "text", required: true, maxLength: COUNTER_TEMPLATE_MAX });
  const categories = data.channels.filter((channel) => channel.type === CHANNEL.CATEGORY).map((channel) => ({ id: channel.id, label: channel.name }));
  let refreshTimer;

  async function load() {
    const result = await api(`/api/guilds/${guildId}/counters`);
    presets = result.presets;
    if (!nameInput.value) {
      nameInput.value = presets.members;
    }
    list.replaceChildren(...result.counters.map((counter) => counterRow(guildId, counter, data, () => load().catch(failed))));
    empty.hidden = result.counters.length > 0;
    showLimitCount(countPill, "statCounters", result.counters.length, result.max);
    add.disabled = result.counters.length >= result.max;
    // New counters get their channel from the bot within a minute; check back.
    clearTimeout(refreshTimer);
    if (result.counters.some((counter) => !counter.channelId && !counter.error)) {
      refreshTimer = setTimeout(() => {
        if (document.body.contains(list)) {
          loadManagedGuild(guildId, { fresh: true })
            .then((fresh) => {
              if (fresh) {
                data.channels = fresh.channels;
              }
              return load();
            })
            .catch(() => {});
        }
      }, 15_000);
    }
  }

  const form = h(
    "form",
    {
      onsubmit: async (event) => {
        event.preventDefault();
        setBusy(add, true);
        try {
          await api(`/api/guilds/${guildId}/counters`, {
            method: "POST",
            body: { template: nameInput.value, categoryId: form.querySelector("#counterCategory").value || null },
          });
          toast(t("countersAdded"));
          // load() then disables the button again if the limit is reached.
          setBusy(add, false);
          await load();
        } catch (error) {
          setBusy(add, false);
          failed(error);
        }
      },
    },
    field(
      "countersPreset",
      null,
      h(
        "div",
        { class: "segmented wrap" },
        COUNTER_PRESET_NAMES.map((name, index) => {
          const button = h("button", { type: "button", class: "segment", "aria-pressed": String(index === 0) }, t(`countersPreset_${name}`));
          button.addEventListener("click", (event) => {
            pickOne([...event.currentTarget.parentElement.children], event.currentTarget);
            nameInput.value = presets[name] ?? nameInput.value;
          });
          return button;
        }),
      ),
    ),
    h(
      "div",
      { class: "embed-grid" },
      field("countersName", "countersNameHelp", withVariables(nameInput, "counter")),
      field("countersCategory", "countersCategoryHelp", picker({ id: "counterCategory", options: categories, value: null, emptyLabel: t("countersNoCategory") })),
    ),
    h("div", { class: "toolbar" }, h("span", { class: "grow" }), add),
  );

  show(
    guildLayout(
      data,
      "counters",
      pageHero("counters", t("countersIntro"), data),
      withGuide(
        "counters",
        data,
        card(t("countersNew"), "plus", "green", form),
        card(t("page_counters"), "chart", "blue", h("div", { class: "toolbar" }, h("p", { class: "help grow" }, t("countersListHelp")), countPill), empty, list),
      ),
    ),
  );
  await load();
}

// --- Activity ----------------------------------------------------------------------

// A line of a dashboard change: **bold** as bold, and channel and role mentions as names.
function activityText(text, data) {
  const named = text
    .replace(/<#(\d{17,20})>/g, (mention, id) => {
      const channel = data.channels.find((entry) => entry.id === id);
      return channel ? `#${channel.name}` : mention;
    })
    .replace(/<@&(\d{17,20})>/g, (mention, id) => {
      const role = data.roles.find((entry) => entry.id === id);
      return role ? `@${role.name}` : mention;
    });
  return named.split(/\*\*(.+?)\*\*/g).map((part, index) => (index % 2 === 1 ? h("strong", {}, part) : part));
}

// Undo on a settings change: puts back what it replaced, then reloads the page.
function undoButton(entry, data) {
  if (!entry.canUndo) {
    return entry.undoneAt ? h("span", { class: "badge" }, t("activityUndone")) : null;
  }
  return h(
    "button",
    {
      class: "ghost small",
      type: "button",
      onclick: async (event) => {
        if (!confirm(t("activityUndoConfirm"))) {
          return;
        }
        const button = event.currentTarget;
        setBusy(button, true);
        try {
          const result = await api(`/api/guilds/${data.guild.id}/activity/${entry.id}/undo`, { method: "POST", body: {} });
          state.cache = null;
          toast(result.skipped.length > 0 ? t("activityUndoSkipped", { settings: result.skipped.join(", ") }) : t("activityUndoDone"));
          route();
        } catch (error) {
          failed(error);
          setBusy(button, false);
        }
      },
    },
    icon("undo"),
    t("activityUndo"),
  );
}

function activityRow(entry, data) {
  return h(
    "li",
    { class: "activity-row" },
    h("span", { class: "avatar placeholder", "aria-hidden": "true" }, initials(entry.userName ?? "?").slice(0, 2)),
    h(
      "div",
      { class: "activity-body" },
      h(
        "div",
        { class: "activity-head" },
        h("a", { href: memberLink(data.guild.id, entry.userId) }, entry.userName ?? entry.userId),
        h("span", { class: "muted", title: formatDate(entry.createdAt) }, formatAgo(entry.createdAt)),
        h("span", { class: "grow" }),
        undoButton(entry, data),
      ),
      h("p", { class: "activity-summary" }, activityText(entry.summary, data)),
      entry.lines.length > 0 ? h("ul", { class: "activity-lines" }, entry.lines.map((line) => h("li", {}, activityText(line, data)))) : null,
    ),
  );
}

async function showActivity(guildId) {
  const data = await loadManagedGuild(guildId);
  if (!data) {
    return;
  }
  const list = h("ul", { class: "activity" });
  const empty = h("p", { class: "muted empty", hidden: true }, t("activityNone"));
  const more = h("button", { class: "ghost", type: "button", hidden: true }, t("loadMore"));
  const capped = h("p", { class: "help center", hidden: true }, t("activityProHistory"));
  const person = h("select", { "aria-label": t("activityFilterPerson") }, h("option", { value: "" }, t("activityEveryone")));
  const search = h("input", { type: "search", placeholder: t("activitySearch"), "aria-label": t("activitySearch"), maxLength: 100 });
  let before = null;
  let peopleLoaded = false;
  // Each new filter restarts the list; an older answer arriving late is dropped.
  let generation = 0;
  const load = async ({ restart = false } = {}) => {
    const mine = restart ? ++generation : generation;
    if (restart) {
      before = null;
    }
    const query = new URLSearchParams();
    if (before) {
      query.set("before", before);
    }
    if (person.value) {
      query.set("user", person.value);
    }
    if (search.value.trim()) {
      query.set("q", search.value.trim());
    }
    setBusy(more, true);
    try {
      const page = await api(`/api/guilds/${guildId}/activity${query.size > 0 ? `?${query}` : ""}`);
      if (mine !== generation) {
        return;
      }
      if (restart) {
        list.replaceChildren();
      }
      if (page.people && !peopleLoaded) {
        peopleLoaded = true;
        person.append(...page.people.map((somebody) => h("option", { value: somebody.userId }, somebody.userName || somebody.userId)));
      }
      list.append(...page.entries.map((entry) => activityRow(entry, data)));
      empty.textContent = person.value || search.value.trim() ? t("activityNoMatch") : t("activityNone");
      empty.hidden = list.children.length > 0;
      before = page.next;
      more.hidden = !page.next;
      capped.hidden = !page.capped;
    } finally {
      setBusy(more, false);
    }
  };
  let typing;
  search.addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(() => load({ restart: true }).catch(failed), 300);
  });
  person.addEventListener("change", () => load({ restart: true }).catch(failed));
  more.addEventListener("click", () => load().catch(failed));
  const filters = h("div", { class: "toolbar activity-filters" }, person, search);
  show(guildLayout(data, "activity", pageHero("activity", t("activityIntro"), data), h("section", { class: "card" }, filters, empty, list, h("div", { class: "center" }, more), capped)));
  await load({ restart: true });
}

// --- Guide -------------------------------------------------------------------

// The guide (guide.js and guideCommands.js, about 300 KB) is loaded the first
// time a page needs it: a server page (its "How to" link and Good to know
// card), the guide itself or the search box. Visitors of the landing page
// never download it.
let GUIDE = [];
// Every topic in guide.js, in order, with the part it's in.
let GUIDE_TOPICS = [];
// The command reference's page for each slash command, by name ("/ban").
let COMMAND_PAGES = new Map();
let guideLoad;
function loadGuide() {
  guideLoad ??= import("./guide.js")
    .then((module) => {
      GUIDE = module.GUIDE;
      GUIDE_TOPICS = GUIDE.flatMap(({ id, part, sections }) => sections.map((section) => ({ ...section, part, partId: id })));
      COMMAND_PAGES = new Map(GUIDE_TOPICS.filter((topic) => topic.command).map((topic) => [topic.command, topic]));
      usePageContent({ guide: GUIDE });
    })
    .catch((error) => {
      guideLoad = undefined;
      throw error;
    });
  return guideLoad;
}
// Inside a server (/g/<id>/guide) or the public guide (/guide) when guildId is null.
const guideRoot = (guildId) => (guildId ? `/g/${guildId}/guide` : "/guide");
const guideLink = (guildId, topicId) => `${guideRoot(guildId)}${topicId ? `?topic=${topicId}` : ""}`;
// The command page a usage line ("/case view number") belongs to.
const commandPageOf = (usage) => COMMAND_PAGES.get(usage.split(" ")[0]);
const guidePartLink = (guildId, partId) => `${guideRoot(guildId)}?part=${partId}`;

// Guide text: `code`, **bold** and *italic* become elements, everything else stays text.
function guideText(text) {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/).filter(Boolean).map((part) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return h("code", {}, part.slice(1, -1));
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return h("strong", {}, part.slice(2, -2));
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return h("em", {}, part.slice(1, -1));
    }
    return part;
  });
}

// Everything a topic says, lowercased, for the filter box.
const guideSearchText = (topic) =>
  searchable(
    [
      topic.title,
      topic.part,
      topic.summary,
      topic.who,
      topic.native,
      ...(topic.steps ?? []),
      ...(topic.commands ?? []).flat(),
      ...(topic.usages ?? []).flatMap((usage) => [usage.usage, usage.what, ...usage.options.flat()]),
      ...[topic.table, topic.legend].flatMap((table) => (table ? table.rows.flat() : [])),
      ...(topic.example ?? []),
      ...(topic.tips ?? []),
    ]
      .filter(Boolean)
      .join(" "),
  );

// Guide text is English, so it keeps reading left to right in Arabic.
const guideEnglish = (tag, attributes, ...children) => h(tag, { ...attributes, lang: "en", dir: "ltr" }, ...children);

const guideEnglishNote = () => (state.language === "en" ? null : h("p", { class: "tip" }, icon("globe"), h("span", {}, t("guideEnglishNote"))));

// Guide › part › topic, above a part or topic page.
function guideCrumbs(guildId, part, topic) {
  const crumbs = [h("a", { href: guideLink(guildId) }, t("page_guide"))];
  if (part) {
    crumbs.push(topic ? guideEnglish("a", { href: guidePartLink(guildId, part.id) }, part.part) : guideEnglish("span", { "aria-current": "page" }, part.part));
  }
  if (topic) {
    crumbs.push(guideEnglish("span", { "aria-current": "page" }, topic.title));
  }
  return h(
    "nav",
    { class: "guide-crumbs", "aria-label": t("page_guide") },
    crumbs.flatMap((crumb, index) => (index === 0 ? [crumb] : [icon("chevronRight", "icon small"), crumb])),
  );
}

// A topic as a row that opens its page.
function guideTopicRow(guildId, topic, withPart = false) {
  return guideEnglish(
    "a",
    { class: "card guide-row", href: guideLink(guildId, topic.id) },
    iconChip(topic.icon, topic.tone),
    h(
      "span",
      { class: "grow" },
      h("strong", {}, topic.title, topic.comingSoon && !aiReady() ? h("span", { class: "status soon guide-soon" }, t("comingSoon")) : null),
      h("span", { class: "muted" }, guideText(topic.summary)),
      withPart ? h("span", { class: "guide-row-part" }, topic.part) : null,
    ),
    icon("chevronRight", "icon small"),
  );
}

// Previous and next, at the bottom of a part or topic page.
function guidePager(previous, next) {
  const link = (entry, labelKey, iconName, className) =>
    entry
      ? h(
          "a",
          { class: `card guide-pager-link ${className}`, href: entry.href },
          h("span", { class: "muted" }, className === "next" ? null : icon(iconName, "icon small"), t(labelKey), className === "next" ? icon(iconName, "icon small") : null),
          guideEnglish("strong", {}, entry.title),
        )
      : h("span");
  return h("nav", { class: "guide-pager" }, link(previous, "guidePrevious", "chevronLeft", "previous"), link(next, "guideNext", "chevronRight", "next"));
}

function guideTable({ head, rows }) {
  return h(
    "div",
    { class: "table-wrap" },
    h(
      "table",
      { class: "table guide-table" },
      head.some(Boolean) ? h("thead", {}, h("tr", {}, head.map((cell) => h("th", {}, cell)))) : null,
      h("tbody", {}, rows.map((row) => h("tr", {}, row.map((cell) => h("td", {}, guideText(cell)))))),
    ),
  );
}

// One way to run a command: its usage line, what it does, and each option.
// An option in [brackets] in the usage line is optional.
function guideUsage({ usage, what, options }) {
  const optional = new Set([...usage.matchAll(/\[([^\]]+)\]/g)].map((match) => match[1]));
  const rows = options.map(([name, text]) =>
    h(
      "tr",
      {},
      h("td", {}, h("code", {}, name), h("span", { class: `guide-flag${optional.has(name) ? "" : " required"}` }, t(optional.has(name) ? "guideOptional" : "guideRequired"))),
      h("td", {}, guideText(text)),
    ),
  );
  return h(
    "div",
    { class: "guide-usage" },
    h("h3", {}, h("code", {}, usage)),
    h("p", {}, guideText(what)),
    rows.length > 0
      ? h("div", { class: "table-wrap" }, h("table", { class: "table guide-table guide-options", "aria-label": t("guideOptions") }, h("tbody", {}, rows)))
      : h("p", { class: "muted" }, t("guideNoOptions")),
  );
}

// Links to the command pages for the commands a feature topic lists.
function guideCommandLinks(guildId, topic) {
  const pages = [...new Set((topic.commands ?? []).map(([usage]) => commandPageOf(usage)).filter(Boolean))];
  if (pages.length === 0) {
    return null;
  }
  return h(
    "p",
    { class: "guide-command-links" },
    h("strong", {}, t("guideCommandPage")),
    pages.map((page) => h("a", { class: "guide-sibling", href: guideLink(guildId, page.id) }, page.command)),
  );
}

// Everything one topic says, as a card.
function guideTopicBody(topic, guildId) {
  const related = topic.related && GUIDE_TOPICS.find((entry) => entry.id === topic.related);
  const commands = topic.commands?.length
    ? h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "table guide-table guide-commands" },
          h("thead", {}, h("tr", {}, h("th", {}, t("guideCommand")), h("th", {}, t("guideWhat")))),
          h("tbody", {}, topic.commands.map(([usage, what]) => h("tr", {}, h("td", {}, h("code", {}, usage)), h("td", {}, guideText(what))))),
        ),
      )
    : null;
  return guideEnglish(
    "section",
    { class: "card guide-body" },
    topic.who ? h("p", { class: "guide-who" }, h("strong", {}, t("guideWho")), " ", guideText(topic.who)) : null,
    topic.native ? h("p", { class: "tip" }, icon("sparkles"), h("span", {}, h("strong", {}, t("guideNative")), " ", guideText(topic.native))) : null,
    related
      ? h("p", { class: "tip" }, icon("book"), h("span", {}, h("strong", {}, t("guideReadMore")), " ", h("a", { href: guideLink(guildId, related.id) }, related.title)))
      : null,
    topic.steps?.length ? h("ol", { class: "guide-steps" }, topic.steps.map((step) => h("li", {}, guideText(step)))) : null,
    topic.table ? guideTable(topic.table) : null,
    commands,
    guideCommandLinks(guildId, topic),
    topic.usages?.length ? h("div", { class: "guide-usages" }, topic.usages.map((usage) => guideUsage(usage))) : null,
    topic.legend ? guideTable(topic.legend) : null,
    topic.example?.length ? h("div", { class: "guide-example" }, h("span", { class: "field-label" }, t("guideExample")), h("pre", {}, h("code", {}, topic.example.join("\n")))) : null,
    topic.tips?.length
      ? h("div", {}, h("span", { class: "field-label" }, t("guideGoodToKnow")), h("ul", { class: "guide-tips" }, topic.tips.map((tip) => h("li", {}, guideText(tip)))))
      : null,
  );
}

// A command reference part (guideCommands.js): every topic is one command.
const isCommandPart = (part) => part.sections.length > 0 && part.sections.every((section) => section.command);

// The guide's first page: one card per part, and a search over every topic.
function guideHome(data) {
  const guildId = data?.guild?.id ?? null;
  const searchTexts = GUIDE_TOPICS.map((topic) => ({ topic, text: guideSearchText(topic) }));
  const partCard = (part) =>
    h(
      "a",
      { class: "card guide-part-card", href: guidePartLink(guildId, part.id) },
      iconChip(part.icon, part.tone, "lg"),
      guideEnglish("strong", {}, part.part),
      guideEnglish("span", { class: "muted" }, part.about),
      h("span", { class: "guide-count" }, t("guideTopicCount", { count: part.sections.length })),
    );
  // A command category: its name, then every command in it as a link to that
  // command's page, so the first page shows which category each command is in.
  const commandCard = (part) =>
    h(
      "section",
      { class: `card guide-part-card guide-command-card tone-${part.tone}` },
      h(
        "a",
        { class: "guide-command-head", href: guidePartLink(guildId, part.id) },
        iconChip(part.icon, part.tone, "lg"),
        h(
          "span",
          { class: "grow" },
          guideEnglish("strong", {}, part.part),
          h("span", { class: "guide-count" }, t("guideCommandCount", { count: part.sections.length })),
        ),
        icon("chevronRight", "icon small"),
      ),
      guideEnglish(
        "nav",
        { class: "guide-command-chips", "aria-label": part.part },
        part.sections.map((section) => h("a", { class: "guide-sibling", href: guideLink(guildId, section.id), title: section.summary }, section.command)),
      ),
    );
  // The feature parts first, then each group (the command reference) under its heading.
  const groups = [...new Set(GUIDE.map((part) => part.group ?? ""))];
  const parts = h(
    "div",
    { class: "guide-groups" },
    groups.flatMap((group) => {
      const inGroup = GUIDE.filter((part) => (part.group ?? "") === group);
      const commands = inGroup.every(isCommandPart);
      return [
        group ? guideEnglish("h2", { class: "guide-group-title" }, group) : null,
        h("div", { class: `guide-parts${commands ? " guide-command-parts" : ""}` }, inGroup.map(commands ? commandCard : partCard)),
      ];
    }),
  );
  const results = h("div", { class: "guide-list", hidden: true });
  const empty = h("p", { class: "muted empty", hidden: true }, t("guideNoMatch"));
  const input = h("input", { type: "search", class: "grow", placeholder: t("guideFilter"), "aria-label": t("guideFilter"), autocomplete: "off" });
  const filter = () => {
    const words = searchWords(input.value);
    const found = words.length > 0 ? searchTexts.filter((entry) => matchesWords(entry.text, words)) : [];
    results.replaceChildren(...found.map((entry) => guideTopicRow(guildId, entry.topic, true)));
    parts.hidden = words.length > 0;
    results.hidden = found.length === 0;
    empty.hidden = words.length === 0 || found.length > 0;
  };
  input.addEventListener("input", filter);
  filterKeys(input, filter);
  return [pageHero("guide", t("guideIntro"), data), guideEnglishNote(), h("div", { class: "guide-toolbar" }, input), parts, results, empty];
}

// One part: its topics, one row each.
function guidePart(data, part) {
  const guildId = data?.guild?.id ?? null;
  const index = GUIDE.indexOf(part);
  const pagerEntry = (entry) => entry && { href: guidePartLink(guildId, entry.id), title: entry.part };
  return [
    guideCrumbs(guildId, part),
    guideEnglish("div", {}, hero(part.part, part.about, part.tone, { iconName: part.icon })),
    guideEnglishNote(),
    h(
      "div",
      { class: "guide-list" },
      part.sections.map((section) => guideTopicRow(guildId, GUIDE_TOPICS.find((topic) => topic.id === section.id))),
    ),
    guidePager(pagerEntry(GUIDE[index - 1]), pagerEntry(GUIDE[index + 1])),
  ];
}

// One topic: the other topics in its part, what it says, and the topics before and after it.
function guideTopicPage(data, topic) {
  const guildId = data?.guild?.id ?? null;
  const part = GUIDE.find((entry) => entry.id === topic.partId);
  const index = GUIDE_TOPICS.indexOf(topic);
  const page = guildId && topic.page && visiblePages(data).find((entry) => entry.id === topic.page);
  const openPage = page ? h("a", { class: "button ghost small", href: `/g/${guildId}/${page.id}` }, icon(page.icon, "icon small"), t("guideOpenPage", { page: t(`page_${page.id}`) })) : null;
  const pagerEntry = (entry) => entry && { href: guideLink(guildId, entry.id), title: entry.title };
  return [
    guideCrumbs(guildId, part, topic),
    guideEnglish(
      "div",
      {},
      hero(topic.title, guideText(topic.summary), topic.tone, {
        iconName: topic.icon,
        // The category, right above the name: "Commands: moderation" over "/warn".
        eyebrow: part.part,
        extra: topic.comingSoon && !aiReady() ? [h("span", { class: "status soon" }, t("comingSoon")), openPage] : openPage,
      }),
    ),
    guideEnglishNote(),
    part.sections.length > 1
      ? guideEnglish(
          "nav",
          { class: "guide-siblings", "aria-label": part.part },
          part.sections.map((section) =>
            h("a", { class: "guide-sibling", href: guideLink(guildId, section.id), "aria-current": section.id === topic.id ? "page" : undefined }, section.title),
          ),
        )
      : null,
    guideTopicBody(topic, guildId),
    guidePager(pagerEntry(GUIDE_TOPICS[index - 1]), pagerEntry(GUIDE_TOPICS[index + 1])),
  ];
}

// The page a guide address asks for: ?topic=<id>, ?part=<id>, or the first page.
function guideContent(data) {
  const query = new URLSearchParams(location.search);
  const topic = GUIDE_TOPICS.find((entry) => entry.id === query.get("topic"));
  // The landing page links every feature as ?topic=, a part's id included.
  const part = !topic && GUIDE.find((entry) => entry.id === (query.get("part") ?? query.get("topic")));
  if (part && !query.has("part")) {
    history.replaceState(null, "", guidePartLink(data?.guild?.id ?? null, part.id));
    state.lastUrl = currentUrl();
  }
  return topic ? guideTopicPage(data, topic) : part ? guidePart(data, part) : guideHome(data);
}

// The guide inside a server: /g/<id>/guide.
async function showGuide(guildId) {
  const data = await loadGuild(guildId);
  show(guildLayout(data, "guide", guideContent(data)));
}

// The public guide: /guide, readable without logging in. Its links stay in
// the public guide; logged in, the top bar still has the account menu.
async function showPublicGuide() {
  await Promise.all([loadMeQuietly(), loadGuide()]);
  if (!state.me && state.publicAiReady === undefined) {
    const stats = await loadPublicStats().catch(() => null);
    state.publicAiReady = stats?.aiReady === true;
  }
  show(h("div", { class: "public-guide" }, publicBar(), guideContent(null), siteFooter()));
}

// --- Routing -----------------------------------------------------------------

// A dashboard page's name in the reader's language, for the tab title.
function pageLabel(pageId) {
  const key = `page_${pageId}`;
  const label = t(key);
  return label === key ? undefined : label;
}

// Sets one tag in <head>, adding it when the page has none; null removes it.
function setHeadTag(selector, create, attribute, value) {
  const found = document.head.querySelector(selector);
  if (value === null) {
    found?.remove();
    return;
  }
  (found ?? document.head.appendChild(create())).setAttribute(attribute, value);
}

// Keeps the tab title and the <head> tags in step with the page shown. The
// server fills in the same tags for the address a visit starts on (seo.js);
// both read them from pageMeta.js.
function updatePageMeta() {
  const meta = pageMeta(location.pathname, location.search, pageLabel);
  const address = meta.path === null ? null : `${location.origin}${meta.path}`;
  const metaTag = (attribute, name) => () => h("meta", { [attribute]: name });
  document.title = meta.title;
  for (const [attribute, name, content] of [
    ["name", "description", meta.description],
    ["name", "robots", meta.index ? null : "noindex"],
    ["property", "og:title", meta.heading],
    ["property", "og:description", meta.description],
    ["property", "og:url", address],
    ["name", "twitter:title", meta.heading],
    ["name", "twitter:description", meta.description],
  ]) {
    setHeadTag(`meta[${attribute}="${name}"]`, metaTag(attribute, name), "content", content);
  }
  setHeadTag('link[rel="canonical"]', () => h("link", { rel: "canonical" }), "href", address);
}

const SHOW_PAGE = {
  overview: showOverview,
  guide: showGuide,
  activity: showActivity,
  antinuke: showAntiNuke,
  cases: showCases,
  members: showMembers,
  tickets: showTickets,
  staff: showStaffStats,
  appeals: showAppeals,
  automod: showAutomod,
  raid: showRaid,
  welcome: showWelcome,
  roles: showRoles,
  colors: showColors,
  starboard: showStarboard,
  quotes: showQuotes,
  ai: showAi,
  birthdays: showBirthdays,
  music: showMusic,
  levels: showLevels,
  country: showCountry,
  tags: showTags,
  responders: showResponders,
  scheduled: showScheduled,
  embeds: showEmbeds,
  feeds: showFeeds,
  counters: showCounters,
  sticky: showStickies,
  events: showEvents,
  forms: showForms,
  automation: showAutomation,
  backup: showBackup,
  branding: showBranding,
  custombot: showCustomBot,
  moderation: showModeration,
  logging: showLogging,
  access: showAccess,
};

// Where to go back to after logging in (the appeal page someone opened while
// logged out). Session storage can be off, so this is best effort.
const RETURN_KEY = "rv-return";
const APPEAL_PATH = /^\/appeal\/\d{17,20}$/;
function rememberReturn(path) {
  try {
    sessionStorage.setItem(RETURN_KEY, path);
  } catch {
    // Private mode.
  }
}
function takeReturn() {
  try {
    // Saved before clean addresses as "#/appeal/<id>".
    const path = sessionStorage.getItem(RETURN_KEY)?.replace(/^#/, "") ?? null;
    sessionStorage.removeItem(RETURN_KEY);
    return path;
  } catch {
    return null;
  }
}

// The landing page is for everyone, logged in or not. Logged in, it shows
// the account menu and a link to the dashboard.
// Finds out whether someone is logged in, without sending them to log in.
async function loadMeQuietly() {
  if (!state.me) {
    const response = await fetch("/api/me?quiet=1", { credentials: "same-origin" }).catch(() => null);
    const me = response?.ok ? await response.json().catch(() => null) : null;
    state.me = me && !me.anonymous ? me : null;
    renderChrome();
  }
}

async function showHome() {
  await loadMeQuietly();
  const failedLogin = new URLSearchParams(location.search).get("login") === "failed";
  showLanding(failedLogin);
}

async function route() {
  let path = location.pathname;
  if (path === "/servers") {
    const back = takeReturn();
    if (back && APPEAL_PATH.test(back)) {
      history.replaceState(null, "", back);
      path = location.pathname;
    }
  }
  const appeal = path.match(/^\/appeal\/(\d{17,20})$/);
  const match = path.match(/^\/g\/(\d{17,20})(?:\/(\w+))?\/?$/);
  state.unsaved = false;
  state.lastUrl = currentUrl();
  closeMenus();
  // The open-incident strip stays off /status, which shows the incident itself.
  drawIncidentStrip();
  // A day chosen in the uptime bars belongs to the page it was chosen on.
  uptimeChosenDay = null;
  // A case window belongs to the page under it.
  document.querySelectorAll("dialog.case-window").forEach((open) => {
    open.dataset.leaving = "true";
    open.close();
  });
  const pageId = match && (PAGE_ALIASES.get(match[2]) ?? match[2] ?? "overview");
  if (match && SHOW_PAGE[pageId]) {
    noteRecentPage(match[1], pageId);
  }
  if (match && PAGE_ALIASES.has(match[2])) {
    history.replaceState(null, "", `/g/${match[1]}/${pageId}${location.search}`);
    state.lastUrl = currentUrl();
  }
  // Moving between pages of the same server keeps the sidebar and shows placeholders.
  if (match && state.shell?.guildId === match[1] && state.shell.element.isConnected) {
    state.shell.contentArea.replaceChildren(skeleton());
    state.shell.nav.querySelectorAll(".nav-link").forEach((link) => {
      link.classList.toggle("active", link.dataset.page === pageId);
      link.toggleAttribute("aria-current", link.dataset.page === pageId);
    });
    document.body.classList.remove("nav-open");
  } else {
    show(skeleton());
  }
  window.scrollTo({ top: 0 });
  updatePageMeta();
  try {
    if (appeal) {
      await showAppealForm(appeal[1]);
    } else if (match && SHOW_PAGE[pageId]) {
      await SHOW_PAGE[pageId](match[1]);
    } else if (path === "/servers") {
      await showServers();
    } else if (path === "/pro") {
      await showPro();
    } else if (path === "/guide") {
      await showPublicGuide();
    } else if (path === "/status") {
      await showStatus();
    } else if (path === "/changelog") {
      await showChangelog();
    } else if (path === "/partners") {
      await showPartners();
    } else if (path === "/dev") {
      await showDevOverview();
    } else if (path === "/dev/servers") {
      await showDevServers();
    } else if (path === "/dev/log") {
      await showDevLog();
    } else if (path === "/dev/incidents") {
      await showDevIncidents();
    } else {
      if (path !== "/") {
        history.replaceState(null, "", `/${location.search}`);
        state.lastUrl = currentUrl();
      }
      await showHome();
    }
  } catch (error) {
    failed(error);
    if (!(error instanceof ApiError && error.status === 401) && match) {
      show(h("p", { class: "muted empty" }, t("errorGeneric")), h("a", { class: "button ghost", href: "/servers" }, t("backToServers")));
    } else if (path.startsWith("/dev") && !(error instanceof ApiError && error.status === 401)) {
      show(h("p", { class: "muted empty" }, t("errorNotFound")), h("a", { class: "button ghost", href: "/servers" }, t("backToServers")));
    }
  }
  // Again, now that a guide or changelog page has loaded what names it.
  updatePageMeta();
  // A special day's badge on logos the page just drew (the landing page footer),
  // and the pages counted by a few easter eggs.
  markLogos();
  notePage(location);
}

// Goes to a page of the app without reloading. Asks first when a settings
// page has unsaved changes. `replace` swaps the current history entry.
function navigate(url, { replace = false } = {}) {
  if (url !== state.lastUrl && state.unsaved && !confirm(t("leaveUnsaved"))) {
    return;
  }
  // Clicking a link to the page already shown doesn't add a history entry.
  if (url === currentUrl()) {
    replace = true;
  }
  history[replace ? "replaceState" : "pushState"](null, "", url);
  route();
}

// Pages the app draws itself. Every other address on the site (/auth/login,
// /terms, files) is a normal link that loads from the server.
const APP_PATH = /^\/(?:|servers|guide|status|changelog|partners|dev(?:\/servers|\/log|\/incidents)?|appeal\/\d{17,20}|g\/\d{17,20}(?:\/\w+)?)\/?$/;

// Same-site links to app pages open without reloading the page.
function onLinkClick(event) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }
  const link = event.target.closest?.("a[href]");
  if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) {
    return;
  }
  const url = new URL(link.href, location.href);
  if (url.origin !== location.origin || !APP_PATH.test(url.pathname)) {
    return;
  }
  // A link to a spot on the same page (#faq) scrolls as usual.
  if (url.hash && url.pathname === location.pathname && url.search === location.search) {
    return;
  }
  event.preventDefault();
  // /status keeps its #incident-<id>, which it unfolds and scrolls to.
  navigate(`${url.pathname}${url.search}${url.pathname === "/status" ? url.hash : ""}`);
}

// Back and forward. History has already moved, so a cancelled leave puts the
// page that was shown back.
function onPopState() {
  if (state.unsaved && !confirm(t("leaveUnsaved"))) {
    history.pushState(null, "", state.lastUrl || "/");
    return;
  }
  route();
}

// Links from before clean addresses (/#/g/<id>/cases?user=1) still work.
function upgradeHashUrl() {
  if (location.hash.startsWith("#/")) {
    history.replaceState(null, "", location.hash.slice(1));
  }
}

async function start() {
  upgradeHashUrl();
  state.lastUrl = currentUrl();
  loadAppearance();
  await loadLanguage(preferredLanguage());
  renderChrome();
  initFun();
  document.getElementById("searchButton").addEventListener("click", openSearch);
  document.getElementById("menuToggle").addEventListener("click", () => document.body.classList.toggle("nav-open"));
  document.addEventListener("keydown", onShortcut);
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".menu")) {
      closeMenus();
    }
  });
  document.addEventListener("click", onLinkClick);
  window.addEventListener("popstate", onPopState);
  refreshIncidentStrip();
  // An old "#/..." link followed while the page is open.
  window.addEventListener("hashchange", () => {
    if (location.hash.startsWith("#/")) {
      upgradeHashUrl();
      route();
    }
  });
  window.addEventListener("beforeunload", (event) => {
    if (state.unsaved) {
      event.preventDefault();
    }
  });
  route();
}

start();
