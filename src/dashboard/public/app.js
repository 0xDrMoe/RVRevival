// The site's frame and its public pages. Plain JavaScript, no build step.
//
// This file holds what every visitor needs: the top bar and sidebar, the home
// page, the Guide, the status page, the changelog, partners, Pro for
// visitors, and the helpers every page shares. The signed-in pages (your
// servers, a server's dashboard, Pro, the developer section) are in
// dashboard.js, fetched the first time one is opened (see loadDashboard), so
// keep them out of here: a visitor shouldn't download the dashboard.
//
// Pages are picked by the address:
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

import { butterfly, foundSecrets, initFun, loader, markLogos, notePage, reducedMotion, SECRET_STYLES, SECRETS, setFunText, syncSecrets } from "./fun.js";
import { PAGE_ALIASES, pageMeta, textParts, usePageContent } from "./pageMeta.js";
import { barDays, barForKey, incidentsOnDay } from "./uptimeDays.js";
import { PARTNERS } from "./partners.js";
import { TESTIMONIALS } from "./testimonials.js";
import { FEATURE_PAGES, featurePage, featurePath } from "./features.js";
import { limitFor, Plan, PLAN_LIMITS, PLAN_PRICES, PRO_PRICES, SERVERS_PER_PLAN } from "./planLimits.js";
import { COMPARE_ROWS, COMPARED_BOTS, COMPARED_ON, CompareState } from "./compare.js";
import { h, icon, iconChip } from "./ui.js";

// The signed-in pages (your servers, a server's dashboard, Pro, the developer
// section) live in dashboard.js, fetched the first time one of them is opened,
// so a visitor reading the home page never downloads them. A failed fetch is
// tried again on the next page.
let dashboardPages = null;
function loadDashboard() {
  dashboardPages ??= import("./dashboard.js").catch((error) => {
    dashboardPages = null;
    throw error;
  });
  return dashboardPages;
}
const dashboardPage = (name) => (...args) => loadDashboard().then((pages) => pages[name](...args));
const showServers = dashboardPage("showServers");
const showProSignedIn = dashboardPage("showProSignedIn");
const showAccount = dashboardPage("showAccount");
const showDevOverview = dashboardPage("showDevOverview");
const showDevServers = dashboardPage("showDevServers");
const showDevLog = dashboardPage("showDevLog");
const showDevIncidents = dashboardPage("showDevIncidents");
const showDevNews = dashboardPage("showDevNews");
const showModeration = dashboardPage("showModeration");
const showRaid = dashboardPage("showRaid");
const showAntiNuke = dashboardPage("showAntiNuke");
const showLogging = dashboardPage("showLogging");
const showAutomod = dashboardPage("showAutomod");
const showWelcome = dashboardPage("showWelcome");
const showRoles = dashboardPage("showRoles");
const showQuotes = dashboardPage("showQuotes");
const showAi = dashboardPage("showAi");
const showStarboard = dashboardPage("showStarboard");
const showBirthdays = dashboardPage("showBirthdays");
const showMusic = dashboardPage("showMusic");
const showColors = dashboardPage("showColors");
const showTags = dashboardPage("showTags");
const showResponders = dashboardPage("showResponders");
const showScheduled = dashboardPage("showScheduled");
const showLevels = dashboardPage("showLevels");
const showVoiceTime = dashboardPage("showVoiceTime");
const showCountry = dashboardPage("showCountry");
const showAccess = dashboardPage("showAccess");
const showOverview = dashboardPage("showOverview");
const showCases = dashboardPage("showCases");
const showMembers = dashboardPage("showMembers");
const showTickets = dashboardPage("showTickets");
const showStaffStats = dashboardPage("showStaffStats");
const showAppeals = dashboardPage("showAppeals");
const showAppealForm = dashboardPage("showAppealForm");
const showEmbeds = dashboardPage("showEmbeds");
const showFeeds = dashboardPage("showFeeds");
const showAutomation = dashboardPage("showAutomation");
const showStickies = dashboardPage("showStickies");
const showEvents = dashboardPage("showEvents");
const showForms = dashboardPage("showForms");
const showBackup = dashboardPage("showBackup");
const showCustomBot = dashboardPage("showCustomBot");
const showBranding = dashboardPage("showBranding");
const showCounters = dashboardPage("showCounters");
const showActivity = dashboardPage("showActivity");
const showProblems = dashboardPage("showProblems");


const LANGUAGES = { en: "English", es: "Español", de: "Deutsch", fr: "Français", pt: "Português", it: "Italiano", ar: "العربية" };
const AUTOMOD_RULES = ["scamLinks", "flaggedMedia", "bannedWords", "invites", "links", "mentions", "spam", "duplicates", "caps", "emojis", "lines", "zalgo"];
// The starboard's limits and defaults (community/starboard.js).
const STARBOARD_DEFAULTS = { threshold: 3, emoji: "⭐" };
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
      { id: "problems", icon: "alert", tone: "amber", manage: true },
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
      { id: "welcome", icon: "userPlus", tone: "pink", manage: true, on: (s) => Boolean(s.welcomeChannelId || s.welcomeDm || s.welcomeDmEmbed || s.leaveChannelId || s.boostThanks) },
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
      { id: "voicetime", icon: "volume", tone: "cyan", on: (s) => s.voiceTime !== false },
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

// "?v=<version>", as this script was asked for: files fetched under it can be
// kept by the browser for good, since a deploy changes the version.
const ASSET_VERSION = new URL(import.meta.url).search;

async function loadLanguage(language) {
  const load = async (code) => (await fetch(`/locales/${code}.json${ASSET_VERSION}`)).json();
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
  // The section links in the top bar belong to the landing page; search is on every other page, for visitors too.
  const landing = Boolean(children[0]?.classList?.contains("landing"));
  if (!landing) {
    topnav.hidden = true;
  }
  document.getElementById("searchButton").hidden = landing;
  if (!(children.length === 1 && children[0] === state.shell?.element)) {
    document.body.classList.remove("in-guild");
  }
  if (!(children.length === 1 && children[0] === guideShell?.element)) {
    document.body.classList.remove("in-guide");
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
// The highest of several roles, with "+2" when there are more; null for none.
function factRoles(data, ids = []) {
  const known = data.roles.filter((role) => ids.includes(role.id));
  const first = known[0]?.id ?? ids[0];
  return first ? `${roleName(data, first)}${ids.length > 1 ? ` +${ids.length - 1}` : ""}` : null;
}
const factOnOff = (on) => ({ value: t(on ? "featureOn" : "featureOff"), state: on ? "on" : "off" });
const factCount = (count, max) => ({ value: max ? `${formatNumber(count)}/${formatNumber(max)}` : formatNumber(count), state: count > 0 ? "on" : "unset" });
// --- Plans (public/planLimits.js) -----------------------------------------------
// The open server's plan, "free" or "pro", from GET /api/guilds/:id.
const guildPlan = () => state.guild?.plan?.id ?? Plan.FREE;
// One of the open server's limits.
const planLimit = (key) => state.guild?.plan?.limits?.[key] ?? limitFor(guildPlan(), key);
// "Pro" next to a server's name.
const proBadge = () => h("span", { class: "pro-badge", title: t("planProTitle") }, icon("sparkles", "icon small"), t("planBadgePro"));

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
  voicetime: (s) => [{ icon: "volume", label: t("factVoiceTime"), ...factOnOff(s.voiceTime !== false) }],
  counters: (s) => [{ icon: "chart", label: t("factCounters"), ...factCount((s.statsCounters ?? []).length) }],
  tags: (s) => [{ icon: "tag", label: t("factSavedAnswers"), ...factCount((s.tags ?? []).length, planLimit("tags")) }],
  responders: (s) => [{ icon: "repeat", label: t("factResponders"), ...factCount((s.autoResponders ?? []).length, planLimit("autoResponders")) }],
  automation: (s) => [
    { icon: "zap", label: t("factAutomationRules"), ...factCount(AUTOMATION_LISTS.reduce((total, key) => total + (s.channelAutomation?.[key] ?? []).length, 0)) },
    { icon: "hash", label: t("factCounting"), ...factOnOff(Boolean(s.channelAutomation?.countingChannelId)) },
    { icon: "bell", label: t("factBump"), ...factOnOff(Boolean(s.channelAutomation?.bump)) },
  ],
  moderation: (s, data) => [
    { icon: "shield", label: t("factModRole"), ...factValue(factRoles(data, s.modRoleIds ?? [])) },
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
  // Rabble news by DM: off until the person turns it on (routes/news.js).
  const newsSwitch = h("input", {
    type: "checkbox",
    role: "switch",
    checked: Boolean(state.me.news),
    "aria-label": t("newsMenu"),
    onchange: async () => {
      const on = newsSwitch.checked;
      newsSwitch.disabled = true;
      try {
        state.me.news = (await api("/api/me/news", { method: "PUT", body: { on } })).on;
        toast(t(state.me.news ? "newsOnToast" : "newsOffToast"));
      } catch (error) {
        failed(error);
      } finally {
        newsSwitch.checked = Boolean(state.me.news);
        newsSwitch.disabled = false;
      }
    },
  });
  const avatar = () =>
    url
      ? h("img", { class: "avatar", src: url, alt: "" })
      : h("span", { class: "avatar placeholder", "aria-hidden": "true" }, initials(user.username).slice(0, 2));
  const menu = h(
    "div",
    { class: "menu", role: "menu", hidden: true },
    h("div", { class: "menu-user" }, avatar(), h("strong", {}, user.username)),
    h("a", { class: "menu-item", role: "menuitem", href: "/servers" }, icon("layers"), t("allServers")),
    h("a", { class: "menu-item", role: "menuitem", href: "/account" }, icon("sparkles"), t("proMenu")),
    state.me.developer ? h("a", { class: "menu-item", role: "menuitem", href: "/dev" }, icon("key"), t("devMenu")) : null,
    h("a", { class: "menu-item", role: "menuitem", href: "/news" }, icon("rss"), t("newsTitle")),
    h("a", { class: "menu-item", role: "menuitem", href: "/" }, icon("home"), t("topHome")),
    h(
      "button",
      { class: "menu-item", type: "button", role: "menuitem", onclick: () => (closeMenus(), openAppearance()) },
      icon("palette"),
      t("appearanceTitle"),
    ),
    h("label", { class: "menu-item" }, icon("globe"), languageSelect()),
    h("label", { class: "menu-item menu-switch", title: t("newsMenuHelp") }, icon("bell"), h("span", { class: "grow" }, t("newsMenu")), h("span", { class: "switch" }, newsSwitch)),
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
  // Found secrets belong to the account: put them away with it.
  syncSecrets();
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
  const money = (period, tier = "pro") => formatMoney(PLAN_PRICES[tier][period].amount, PLAN_PRICES[tier][period].currency);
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
        h("p", { class: "landing-plan-for" }, t("landingPlanYearly", { price: money("year"), percent: saving }), h("br"), t("landingPlanLifetime", { price: money("lifetime") })),
        list([["landingPlanPro1"], ["landingPlanPro2", { count: SERVERS_PER_PLAN }], ["landingPlanPro3"], ["landingPlanPro4", { days: 7 }]]),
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
      h(
        "article",
        { class: "landing-plan reveal", style: stagger(2) },
        h("h3", {}, t("tierBranding")),
        h("p", { class: "landing-plan-price" }, h("strong", {}, money("month", "branding")), h("span", {}, t("proPerMonth"))),
        h(
          "p",
          { class: "landing-plan-for" },
          t("landingPlanYearly", { price: money("year", "branding"), percent: yearlySaving(PLAN_PRICES.branding) }),
          h("br"),
          t("landingPlanLifetime", { price: money("lifetime", "branding") }),
        ),
        list([["landingPlanBrand1"], ["landingPlanBrand2"], ["landingPlanBrand3"], ["landingPlanPro2", { count: SERVERS_PER_PLAN }]]),
        h("div", { class: "landing-actions" }, h("a", { class: "button ghost big", href: "/pro?plan=branding" }, icon("bot"), t("landingGetBranding"))),
      ),
    ),
    h("p", { class: "landing-plan-note reveal" }, t("landingPricingNote")),
  );
}

// --- Partners: communities that fly with Rabble (partners.js). ------------
// The home page shows a compact card per partner; /partners shows the full
// card with every link and how to become one.
const PARTNER_LINK_ICONS = { website: "globe", discord: "message", minecraft: "cube", twitch: "tv", youtube: "play", tiktok: "music" };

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
      ...(full ? more : more.slice(0, 2)).map((link) => linkButton(link, "button ghost small")),
    ),
    full ? h("p", { class: "partner-since muted" }, t("partnerSince", { date: partnerSince(partner.since) })) : null,
  );
}

// The home page's "What servers say" section (testimonials.js). Nothing shows
// while there are none. Quotes are shown as written, never translated.
function landingTestimonials(stagger, entries = TESTIMONIALS) {
  if (!entries.length) {
    return null;
  }
  return landingSection(
    "voices",
    t("landingVoicesTitle"),
    t("landingVoicesIntro"),
    h(
      "div",
      { class: "voice-grid" },
      entries.map((entry, index) =>
        h(
          "figure",
          { class: `card voice-card tone-${entry.tone} reveal`, style: stagger(index) },
          h("blockquote", { dir: "auto" }, entry.quote),
          h(
            "figcaption",
            {},
            h("strong", { dir: "auto" }, entry.name),
            h("span", { class: "muted", dir: "auto" }, `${entry.role}, ${entry.server}`),
            entry.members ? h("span", { class: "muted" }, t("landingVoicesMembers", { count: formatNumber(entry.members) })) : null,
          ),
        ),
      ),
    ),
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

// --- Feature pages: /features and /features/<slug> (features.js) -----------------

const featureCard = (page) =>
  h(
    "article",
    { class: `landing-feature tone-${page.tone}` },
    iconChip(page.icon, page.tone),
    // The title's link covers the whole card.
    h("h3", {}, h("a", { class: "landing-feature-link", href: featurePath(page) }, page.name)),
    h("p", {}, page.description),
  );

// The two ways on from a feature page: add the bot, or read the details.
const featureActions = (guideHref) =>
  h(
    "div",
    { class: "landing-actions" },
    h("a", { class: "button primary big", href: "/invite", target: "_blank", rel: "noopener" }, icon("plus"), t("landingAdd")),
    h("a", { class: "button ghost big", href: guideHref }, icon("book"), t("featureReadGuide")),
  );

// /features: every feature page as a card.
async function showFeatures() {
  await loadMeQuietly();
  show(
    h(
      "div",
      { class: "public-page features-page" },
      publicBar(),
      h("h1", {}, t("featuresTitle")),
      h("p", { class: "landing-intro" }, t("featuresIntro")),
      h("div", { class: "landing-features feature-grid" }, FEATURE_PAGES.map(featureCard)),
      featureActions("/guide"),
      siteFooter(),
    ),
  );
}

// /features/<slug>: what one feature does, how to set it up, and where the
// Guide has the details. An unknown slug shows the list.
async function showFeature(slug) {
  const page = featurePage(slug);
  if (!page) {
    history.replaceState(null, "", "/features");
    state.lastUrl = currentUrl();
    updatePageMeta();
    return showFeatures();
  }
  await loadMeQuietly();
  const section = (titleKey, ...content) => h("section", { class: "feature-section" }, h("h2", {}, t(titleKey)), ...content);
  return show(
    h(
      "div",
      { class: "public-page feature-page" },
      publicBar(),
      h("nav", { class: "feature-crumbs", "aria-label": t("featuresTitle") }, h("a", { href: "/features" }, t("featuresTitle")), h("span", { "aria-hidden": "true" }, "›"), h("span", {}, page.name)),
      h("header", { class: `feature-head tone-${page.tone}` }, iconChip(page.icon, page.tone, "lg"), h("div", {}, h("h1", {}, page.title), h("p", { class: "landing-intro" }, guideText(page.intro)))),
      featureActions(guideLink(null, page.guide[0][0])),
      section(
        "featureWhat",
        h(
          "div",
          { class: "feature-points" },
          page.points.map(([title, text]) => h("article", { class: "card feature-point" }, h("h3", {}, title), h("p", {}, guideText(text)))),
        ),
      ),
      section("featureSetup", h("ol", { class: "feature-steps" }, page.steps.map((step) => h("li", {}, guideText(step))))),
      section("featureQuestions", h("div", { class: "landing-faq" }, page.faq.map(([question, answer]) => h("details", {}, h("summary", {}, question), h("p", {}, guideText(answer)))))),
      section("featureInGuide", h("ul", { class: "feature-links" }, page.guide.map(([id, title]) => h("li", {}, h("a", { href: guideLink(null, id) }, icon("book", "icon small"), title))))),
      section("featureMore", h("div", { class: "landing-features feature-grid" }, FEATURE_PAGES.filter((other) => other !== page).map(featureCard))),
      siteFooter(),
    ),
  );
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
        h("a", { href: "/features" }, t("featuresTitle")),
        h("a", { href: state.me ? "/servers" : "/auth/login" }, t("landingDashboard")),
        h("a", { href: "/changelog" }, t("navChangelog")),
        h("a", { href: "/news" }, t("newsTitle")),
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

// A small top bar for the public pages that aren't the landing page. (The
// Guide has these links at the foot of its sidebar instead.)
function publicBar() {
  return h(
    "div",
    { class: "public-guide-bar" },
    h("a", { class: "button ghost small", href: "/" }, icon("chevronLeft", "icon small"), t("guideBackHome")),
    h("a", { class: "button ghost small", href: state.me ? "/servers" : "/auth/login" }, icon("home", "icon small"), t("landingDashboard")),
  );
}

// --- Rabble news -------------------------------------------------------------------

// News the developers put on the site (src/news/newsStore.js), for everyone:
// /news lists it, the server list shows the newest post until it has been
// read, and the account menu and the footer link to it. News by DM is a
// separate choice each person makes (the switch in the account menu).
const NEWS_SEEN_KEY = "newsSeen";

// The posts on the site, newest first, or [] when they can't be read.
async function loadNews() {
  try {
    const response = await fetch("/api/public/news", { credentials: "same-origin" });
    return response.ok ? ((await response.json()).posts ?? []) : [];
  } catch {
    return [];
  }
}

// The newest post this browser hasn't opened the news page for (or dismissed), or null.
const unreadNews = (posts) => (posts[0] && posts[0].id > (Number(recall(NEWS_SEEN_KEY)) || 0) ? posts[0] : null);
const markNewsSeen = (posts) => posts[0] && remember(NEWS_SEEN_KEY, posts[0].id);

// The text of a post, a paragraph for each blank-line-separated block. Always set as text.
const newsParagraphs = (body) =>
  body
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => h("p", {}, part));

function newsPost(post, { newest = false } = {}) {
  return h(
    "article",
    { class: "card news-post tone-pink", id: `news-${post.id}` },
    h("div", { class: "news-post-head" }, h("h2", {}, post.title), newest ? h("span", { class: "badge badge-pink" }, t("newsNewest")) : null, h("time", { class: "muted" }, formatShortDate(post.at))),
    h("div", { class: "news-post-body" }, newsParagraphs(post.body)),
    post.link ? h("div", { class: "toolbar" }, h("a", { class: "button ghost small", href: post.link, target: "_blank", rel: "noopener noreferrer" }, icon("external", "icon small"), t("newsOpenLink"))) : null,
  );
}

// /news: every post on the site.
async function showNews() {
  await loadMeQuietly();
  const body = h("div", { class: "news-list", "aria-busy": "true" }, h("span", { class: "sk sk-stat" }));
  const page = h("div", { class: "public-page news-page" }, publicBar(), h("h1", {}, t("newsTitle")), h("p", { class: "landing-intro" }, t("newsIntro")), body, siteFooter());
  show(page);
  const posts = await loadNews();
  markNewsSeen(posts);
  body.removeAttribute("aria-busy");
  body.replaceChildren(
    ...(posts.length === 0 ? [h("p", { class: "muted empty" }, t("newsEmpty"))] : posts.map((post, index) => newsPost(post, { newest: index === 0 }))),
    h("p", { class: "muted news-dm-hint" }, icon("bell", "icon small"), t(state.me ? "newsDmHint" : "newsDmHintLogin")),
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
// Items are written like Guide text, so they are drawn with guideText: put
// one on the page as it is and its ** and ` marks show.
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
    entry.changes.map((change) => h("section", { class: "changelog-change" }, h("h3", {}, change.title), h("ul", {}, change.items.map((item) => h("li", {}, guideText(item))))));
  const versions = CHANGELOG.map((entry, index) =>
    index < CHANGELOG_OPEN
      ? h("li", { class: "card changelog-entry", id: anchor(entry.version) }, h("h2", {}, head(entry)), body(entry))
      : h(
          "li",
          { id: anchor(entry.version) },
          h(
            "details",
            { class: "card changelog-entry" },
            h("summary", {}, h("h2", {}, head(entry)), h("span", { class: "changelog-titles muted" }, guideText(entry.changes[0].items[0]))),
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
      h("div", { class: "landing-actions landing-more" }, h("a", { class: "button ghost", href: "/features" }, icon("list"), t("featuresSeeAll"))),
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
    landingSection("compare", t("compareTitle"), t("compareIntro"), h("div", { class: "reveal" }, botComparison())),
    landingTestimonials(stagger),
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
  show(h("div", { class: "public-guide" }, publicBar(), h("div", { class: "pro-sales" }, ...proContent(pro, null, () => {})), siteFooter()));
}

// The Pro page: prices and the comparison for a visitor, their own
// subscriptions and servers for someone signed in (dashboard.js).
async function showPro() {
  await loadMeQuietly();
  if (!state.me) {
    await showProVisitor();
    return;
  }
  await showProSignedIn();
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

// The "Compared to" table (compare.js): Rabble next to the most used bots,
// one row per feature, with the day it was last checked underneath.
function botComparison() {
  const usd = (amount) => formatMoney(amount, "usd");
  const mark = (state) =>
    state === CompareState.PAID
      ? h("span", { class: "compare-mark paid" }, icon("lock", "icon small"), t("comparePaid"))
      : h("span", { class: "compare-mark free" }, icon("check", "icon small"), t("compareFree"));
  const cell = (entry, className = "") => {
    if (entry.limit) {
      return h("td", { class: className }, h("span", { class: "compare-mark free" }, icon("check", "icon small"), t("compareFreeSome", { count: formatNumber(PLAN_LIMITS[entry.limit].free) })));
    }
    if (entry.state === CompareState.UNKNOWN) {
      return h("td", { class: className }, h("span", { class: "muted", title: t("compareUnknown") }, "\u2014", h("span", { class: "visually-hidden" }, t("compareUnknown"))));
    }
    return h(
      "td",
      { class: className },
      entry.state === CompareState.FREE_SOME ? h("span", { class: "compare-mark free" }, icon("check", "icon small"), t("compareFreeSome", { count: formatNumber(entry.count) })) : mark(entry.state),
      entry.note ? h("small", { class: "compare-note" }, t(`compareNote_${entry.note}`)) : null,
    );
  };
  const checked = new Intl.DateTimeFormat(state.language, { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${COMPARED_ON}T00:00:00Z`));
  return h(
    "div",
    { class: "bot-compare" },
    h(
      "div",
      { class: "bot-compare-scroll" },
      h(
        "table",
        { class: "plan-compare bot-compare-table" },
        h(
          "thead",
          {},
          h(
            "tr",
            {},
            h("th", { scope: "col" }, h("span", { class: "visually-hidden" }, t("planCompareWhat"))),
            h("th", { scope: "col", class: "plan-pro-col" }, "Rabble"),
            COMPARED_BOTS.map((bot) => h("th", { scope: "col" }, bot.name)),
          ),
        ),
        h(
          "tbody",
          {},
          h(
            "tr",
            { class: "bot-compare-price" },
            h("th", { scope: "row" }, t("compareRow_price")),
            h("td", { class: "plan-pro-col" }, h("strong", {}, usd(PRO_PRICES.month.amount)), h("small", { class: "compare-note" }, t("comparePriceServers", { count: SERVERS_PER_PLAN }))),
            COMPARED_BOTS.map((bot) =>
              bot.price === null
                ? h("td", {}, h("span", { class: "muted", title: t("compareUnknown") }, "\u2014", h("span", { class: "visually-hidden" }, t("compareUnknown"))))
                : h("td", {}, h("strong", {}, bot.from ? t("comparePriceFrom", { price: usd(bot.price) }) : usd(bot.price)), h("small", { class: "compare-note" }, t("comparePriceServer"))),
            ),
          ),
          COMPARE_ROWS.map((row) => h("tr", {}, h("th", { scope: "row" }, t(`compareRow_${row.id}`)), cell(row.rabble, "plan-pro-col"), COMPARED_BOTS.map((bot) => cell(row[bot.id])))),
        ),
      ),
    ),
    h("p", { class: "help bot-compare-foot" }, t("compareChecked", { date: checked })),
  );
}

// Shows `element` once the public stats say there is a support server
// (SUPPORT_INVITE_URL). Priority support is only promised where people with
// Pro can be answered: there they get the supporter role.
function whenSupportServer(element) {
  element.hidden = true;
  footerStats ??= loadPublicStats().catch(() => null);
  footerStats.then((stats) => {
    element.hidden = !stats?.supportServer;
  });
  return element;
}

// "Priority support" among Pro's selling points, with the way to the support server.
const prioritySupportPerk = () => whenSupportServer(h("li", {}, t("planPerkPriority"), " ", h("a", { href: "/discord", rel: "noopener" }, t("footerSupportServer"))));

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
        row(t("planCompareExtras"), h("span", { class: "compare-mark unknown" }, "—", h("span", { class: "visually-hidden" }, t("planCompareNo"))), yes()),
        whenSupportServer(row(t("planComparePriority"), h("span", { class: "compare-mark unknown" }, "—", h("span", { class: "visually-hidden" }, t("planCompareNo"))), yes())),
        row(t("planCompareSafety"), t("planCompareSame"), t("planCompareSame")),
        row(t("planCompareAds"), yes(), yes()),
        ...(first ? groupRows(first) : []),
      ),
    ),
    rest.length ? h("table", { class: "plan-compare" }, head(), h("tbody", {}, ...rest.flatMap(groupRows))) : null,
  );
}

// `own` is the person's own page (/account): their plan, its servers, gifts
// and rewards. Without it this is the public page (/pro): the plans, the
// comparisons and the questions, the same for a visitor and someone signed in.
function proContent(data, wanted, draw, { own = false } = {}) {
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
  // A member sent to back a server (/pro?back=<id>) comes back to it after logging in.
  const backParam = new URLSearchParams(location.search).get("back");
  // Someone who came with a gift code lands on their own page, where it's redeemed.
  const loginNext = encodeURIComponent(backParam && /^\d{17,20}$/.test(backParam) ? `/pro?back=${backParam}` : recall("proGiftCode") ? "/account" : "/pro");
  const checkout = (period, tier = "pro") =>
    data.visitor
      ? async () => {
          location.href = `/auth/login?next=${loginNext}`;
        }
      : openStripe("/api/pro/checkout", { period, tier, ref: recall("proRef") ?? undefined });
  // Every plan on sale: { pro: { month, year, lifetime }, branding: ... }
  // (an older answer only has Pro's `prices`).
  const plans = data.plans && Object.keys(data.plans).length > 0 ? data.plans : Object.keys(prices).length > 0 ? { pro: prices } : {};
  const tiers = ["pro", "branding"].filter((tier) => plans[tier]);
  const tierName = (tier) => (tier === "branding" ? t("tierBranding") : "Pro");
  const active = data.subscriptions.filter((entry) => entry.active);
  const subscribed = active.length > 0;
  const canBuy = data.buy.card || data.buy.discord;
  // Days free on the card for a first subscription (off unless the site turned it on).
  const cardTrialDays = !subscribed && Number.isInteger(data.buy.cardTrialDays) && data.buy.cardTrialDays > 0 ? data.buy.cardTrialDays : null;

  const perWord = (period) => t(period === "lifetime" ? "proOnce" : period === "year" ? "proPerYear" : "proPerMonth");
  const discordBuy = data.buy.discord
    ? h("a", { class: "button ghost", href: data.buy.discord, target: "_blank", rel: "noopener" }, icon("external", "icon small"), t("proBuyDiscord"))
    : null;

  // One subscription the person has: which plan, its price and what happens next.
  const subscriptionItem = (entry) => {
    const name =
      entry.provider === "discord"
        ? t("proFromDiscord")
        : entry.provider === "gift"
          ? t("proFromGift")
          : entry.provider === "reward"
            ? t("proFromReward")
            : entry.period === "lifetime" || entry.tier === "branding"
              ? entry.period
                ? t("proPlanNamed", { plan: tierName(entry.tier), period: t(`proPeriod_${entry.period}`) })
                : tierName(entry.tier)
              : entry.period === "year"
                ? t("proPlanYearly")
                : entry.period === "month"
                  ? t("proPlanMonthly")
                  : t("proFromCard");
    const price = entry.amount !== null && entry.currency ? `${formatMoney(entry.amount, entry.currency)} ${perWord(entry.period)}` : null;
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
    } else if (entry.trial && entry.renewsAt && !entry.cancels) {
      // A free trial on the card: nothing paid yet.
      status = h("span", { class: "badge badge-accent" }, t("proTrialing"));
      line = price ? t("proTrialingLine", { date: day(entry.renewsAt), price }) : t("proTrialingLineNoPrice", { date: day(entry.renewsAt) });
    } else if (entry.cancels && entry.renewsAt) {
      status = h("span", { class: "badge badge-warn" }, t("proCancels"));
      line = t("proCancelsLine", { date: day(entry.renewsAt) });
    } else if (entry.renewsAt) {
      status = h("span", { class: "badge badge-accent" }, t("proActive"));
      line = price ? t("proRenewsLine", { date: day(entry.renewsAt), price }) : t("proRenewsLineNoPrice", { date: day(entry.renewsAt) });
    } else {
      status = h("span", { class: "badge badge-accent" }, t("proActive"));
      line = entry.endsAt ? t("proCancelsLine", { date: day(entry.endsAt) }) : entry.period === "lifetime" ? t("proLifetimeLine") : entry.provider === "discord" ? t("proDiscordLine") : null;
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
      h("div", { class: "pro-subscription-meta" }, line ? h("span", {}, line) : null, // A plan from before plans covered fewer servers keeps what it had: say so, or it looks like a mistake.
        h("span", { class: "muted" }, t(entry.active && entry.servers > data.perSubscription ? "proSubscriptionServersKept" : "proSubscriptionServers", { count: entry.servers }))),
    );
  };

  const portal = data.billingPortal ? busyButton(t("proManageBilling"), "sliders", "primary", openStripe("/api/pro/portal")) : null;
  // The Your Pro tab's first card: what the person has, and its billing.
  const toPlans = (label, className) => h("a", { class: `button ${className}`, href: "/pro" }, icon(subscribed ? "plus" : "sparkles", "icon small"), label);
  const yours = card(
    t("proYourPlanTitle"),
    "sparkles",
    "purple",
    h("p", { class: "pro-lead" }, subscribed ? t("proYouHave", { count: active.length, servers: data.servers }) : data.subscriptions.length ? t("proNoActive") : t("proOnFree")),
    data.subscriptions.length ? h("ul", { class: "pro-subscriptions" }, data.subscriptions.map(subscriptionItem)) : null,
    h(
      "div",
      { class: "toolbar pro-card-foot" },
      subscribed ? portal : null,
      subscribed && active.some((entry) => entry.provider === "discord") ? discordBuy?.cloneNode(true) : null,
      tiers.length > 0 ? toPlans(subscribed ? t("proMoreServers", { count: data.perSubscription }) : t("proChooseTitle"), subscribed ? "ghost" : "primary") : null,
    ),
    subscribed && portal ? h("p", { class: "help" }, t("proManageHelp")) : null,
  );

  const picked = new Map(data.picks.map((pick) => [pick.guildId, pick]));
  const manageable = (state.me?.guilds ?? []).filter((guild) => guild.botPresent && guild.access === "manage");
  // Member backing: a server they're only a member of, opened from /pro in
  // Discord (/pro?back=<id>). Servers they manage are listed already.
  const back = data.back && !data.back.manage && !manageable.some((guild) => guild.id === data.back.guildId) ? data.back : null;
  const reload = () => api(back ? `/api/pro?back=${back.guildId}` : "/api/pro");
  const rows = [
    ...(back && !picked.has(back.guildId) ? [{ guild: { id: back.guildId, name: back.name, icon: back.icon, plan: back.plan }, backing: true }] : []),
    ...manageable.map((guild) => ({ guild, pick: picked.get(guild.id) })),
    ...data.picks.filter((pick) => !manageable.some((guild) => guild.id === pick.guildId)).map((pick) => ({ guild: { id: pick.guildId, name: pick.name ?? pick.guildId, icon: pick.icon }, pick })),
  ];
  const serverRow = ({ guild, pick, backing = false }) => {
    const status = pick
      ? pick.counted
        ? pick.branding
          ? h("span", { class: "pro-server-badges" }, proBadge(), h("span", { class: "badge badge-accent" }, t("tierBranding")))
          : proBadge()
        : h("span", { class: "badge badge-warn", title: t("proWaitingHelp") }, t("proWaiting"))
      : guild.plan === "pro" || guild.plan === "trial"
        ? h("span", { class: "badge" }, t(guild.plan === "trial" ? "planBadgeTrial" : "proProOther"))
        : h("span", { class: "badge plan-free-badge" }, t("planBadgeFree"));
    const action = pick
      ? busyButton(t("proRemove"), null, "ghost small", async () => draw(await api(`/api/pro/servers/${guild.id}`, { method: "DELETE" })))
      : backing && !back.allowed
        ? h("span", { class: "help" }, t("proBackingOffShort"))
        : room > 0 && (backing || manageable.some((entry) => entry.id === guild.id))
          ? busyButton(t("proUseHere"), "sparkles", guild.plan === "pro" ? "ghost small" : "primary small", async () => {
              await api(`/api/guilds/${guild.id}/pro`, { method: "POST", body: {} });
              toast(t("proAdded", { name: guild.name }));
              draw(await reload());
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
    back ? h("p", { class: "help pro-back-help" }, t(back.allowed ? (data.servers > 0 ? "proBackHelp" : "proBackHelpNoSub") : "proBackingOffHelp", { name: back.name, count: data.perSubscription })) : null,
    // Some of the servers get custom branding, not all: say which.
    data.brandingServers > 0 && data.brandingServers < data.servers ? h("p", { class: "help" }, t("proBrandingCovers", { count: data.brandingServers })) : null,
    rows.length > 0 ? h("ul", { class: "pro-servers" }, rows.map(serverRow)) : h("p", { class: "muted empty" }, t("proNoServers")),
  );

  const faq = [
    ["proFaqServers", { count: data.perSubscription }],
    ["proFaqMore", { count: data.perSubscription }],
    ["proFaqBacking", {}],
    ...(plans.branding ? [["proFaqBranding", {}]] : []),
    ...(tiers.some((tier) => plans[tier].lifetime) ? [["proFaqLifetime", { count: data.perSubscription }]] : []),
    ["proFaqBilling", {}],
    ["proFaqSwitch", {}],
    ["proFaqCancel", {}],
    ["proFaqFailed", {}],
    ["proFaqTrial", { days: data.trialDays ?? 7 }],
    ...(data.buy.discord ? [["proFaqDiscord", {}]] : []),
  ];
  const questions = [
    ...faq.map(([key, values], index) => h("details", index === 0 ? { open: true } : {}, h("summary", {}, t(`${key}_q`)), h("p", {}, t(`${key}_a`, values)))),
    h("details", {}, h("summary", {}, t("proFaqRefund_q")), h("p", {}, t("proFaqRefund_a"), " ", h("a", { href: "/terms" }, t("landingTerms")), ".")),
  ];
  // The public page reads as one sales page, in the home page's look: the
  // plans side by side, what Pro adds, the two comparisons, the questions.
  if (!own) {
    return proSalesPage({ data, plans, tiers, subscribed, canBuy, cardTrialDays, checkout, busyButton, discordBuy, compare: planComparison(prices), versus: botComparison(), questions, launch: data.launch && canBuy ? launchBanner(data.launch) : null });
  }

  // The person's own page in tabs, always in this order.
  const extras = proExtras(data, draw, busyButton, openStripe);
  const wide = (...cards) => cards.filter(Boolean).map((element) => (element.classList.add("pro-span"), element));
  const tabs = [
    { id: "yours", iconName: "sparkles", content: () => [...wide(extras.early), yours, servers] },
    { id: "gifts", iconName: "gift", content: () => [...(extras.referral ? [extras.gifts, extras.referral] : wide(extras.gifts)), ...wide(extras.program)] },
  ];
  const params = new URLSearchParams(location.search);
  const asked = params.get("tab");
  const start = tabs.some((tab) => tab.id === asked) ? asked : recall("proGiftCode") ? "gifts" : tabs[0].id;
  const panel = h("div", { class: "pro-panel", role: "tabpanel", id: "pro-panel" });
  const buttons = tabs.map((tab) =>
    h("button", { class: "segment", type: "button", role: "tab", id: `pro-tab-${tab.id}`, "aria-controls": "pro-panel", "aria-selected": "false", onclick: () => openTab(tab.id) }, icon(tab.iconName, "icon small"), t(`proTab_${tab.id}`)),
  );
  // Shows one tab, and keeps it in the address so a reload or a shared link
  // (and a redraw after Pro is moved) opens the same one.
  function openTab(id, remembered = true) {
    const tab = tabs.find((entry) => entry.id === id) ?? tabs[0];
    buttons.forEach((button, index) => {
      const selected = tabs[index] === tab;
      button.setAttribute("aria-selected", String(selected));
      button.tabIndex = selected ? 0 : -1;
    });
    panel.setAttribute("aria-labelledby", `pro-tab-${tab.id}`);
    panel.dataset.tab = tab.id;
    panel.replaceChildren(...tab.content());
    if (remembered) {
      const next = new URLSearchParams(location.search);
      next.delete("section");
      next.set("tab", tab.id);
      history.replaceState(null, "", `${location.pathname}?${next}`);
    }
  }
  const tabList = h(
    "div",
    {
      class: "segmented pro-tabs",
      role: "tablist",
      "aria-label": t("proTitle"),
      // Left and Right move between tabs, as tab lists do.
      onkeydown: (event) => {
        const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        if (step === 0) {
          return;
        }
        event.preventDefault();
        const current = buttons.findIndex((button) => button.getAttribute("aria-selected") === "true");
        const next = (current + (document.documentElement.dir === "rtl" ? -step : step) + tabs.length) % tabs.length;
        openTab(tabs[next].id);
        buttons[next].focus();
      },
    },
    buttons,
  );
  openTab(start, false);
  return [tabList, panel];
}


// What comes with Pro, as tiles (proFeatures.js): [text key, icon, tone].
const PRO_EXTRAS = [
  ["limits", "layers", "purple"],
  ["music", "music", "pink"],
  ["levels", "trophy", "amber"],
  ["staff", "barChart", "cyan"],
  ["forms", "inbox", "green"],
  ["quotes", "image", "blue"],
  ["looks", "palette", "pink"],
  ["support", "handshake", "purple"],
];

// /pro: the plans side by side, what Pro adds, Free next to Pro, Rabble next
// to other bots, and the questions. The same for a visitor and someone
// signed in; a visitor's buttons log them in first.
function proSalesPage({ data, plans, tiers, subscribed, canBuy, cardTrialDays, checkout, busyButton, discordBuy, compare, versus, questions, launch }) {
  const money = (price) => formatMoney(price.amount, price.currency);
  const perWord = (period) => t(period === "lifetime" ? "proOnce" : period === "year" ? "proPerYear" : "proPerMonth");
  const section = (id, title, intro, ...children) =>
    h("section", { class: "landing-section pro-section", id: `pro-${id}`, "aria-labelledby": `pro-${id}-title` }, h("div", { class: "landing-section-head" }, h("h2", { id: `pro-${id}-title` }, title), intro ? h("p", { class: "landing-intro" }, intro) : null), ...children);
  const list = (items) => h("ul", { class: "landing-plan-list" }, items.filter(Boolean).map((item) => (item instanceof Node ? item : h("li", {}, icon("check"), item))));

  // How to pay: by the month, by the year, or once. Every plan card follows it.
  const periods = ["month", "year", "lifetime"].filter((period) => tiers.some((tier) => plans[tier][period]));
  const grid = h("div", { class: "landing-plans pro-plans" });
  const saving = yearlySaving(plans.pro ?? plans[tiers[0]]);
  const periodButtons = periods.map((period) =>
    h(
      "button",
      { class: "segment", type: "button", "aria-pressed": "false", onclick: () => showPeriod(period) },
      t(period === "lifetime" ? "proLifetime" : period === "year" ? "proYearly" : "proMonthly"),
      period === "year" && saving > 0 ? h("span", { class: "badge badge-accent" }, t("proSave", { percent: saving })) : null,
    ),
  );
  const freeCard = () =>
    h(
      "article",
      { class: "landing-plan" },
      h("h3", {}, t("planCompareFree")),
      h("p", { class: "landing-plan-price" }, h("strong", {}, formatMoney(0, PRO_PRICES.month.currency)), h("span", {}, t("landingPlanForever"))),
      h("p", { class: "landing-plan-for" }, t("landingPlanFreeFor")),
      list([t("landingPlanFree1"), t("landingPlanFree2"), t("landingPlanFree3"), t("landingPlanFree4")]),
      h(
        "div",
        { class: "landing-actions" },
        data.visitor
          ? h("a", { class: "button ghost big", href: "/invite", target: "_blank", rel: "noopener" }, icon("plus"), t("landingAdd"))
          : h("a", { class: "button ghost big", href: "/servers" }, icon("home"), t("landingDashboard")),
      ),
    );
  const paidCard = (tier, wanted) => {
    // A plan that isn't sold this way shows the nearest way it is.
    const period = plans[tier][wanted] ? wanted : periods.find((entry) => plans[tier][entry]);
    const price = plans[tier][period];
    const lifetime = period === "lifetime";
    const branding = tier === "branding";
    const perMonth = period === "year" ? formatMoney(Math.round(price.amount / 12), price.currency) : null;
    // A free trial on the card is for a first subscription, never a one-time payment.
    const trialDays = lifetime ? null : cardTrialDays;
    const label = lifetime
      ? t("proBuyLifetime")
      : subscribed
        ? t(period === "year" ? "proAddYearly" : "proAddMonthly")
        : trialDays
          ? t("proTrialStart", { days: trialDays })
          : branding
            ? t("landingGetBranding")
            : t("landingGetPro");
    return h(
      "article",
      { class: `landing-plan${branding ? "" : " pro"}` },
      h("h3", {}, branding ? t("tierBranding") : ["Rabble ", proBadge()]),
      h("p", { class: "landing-plan-price" }, h("strong", {}, money(price)), h("span", {}, perWord(period))),
      h(
        "p",
        { class: "landing-plan-for" },
        lifetime ? t("proLifetimeNote") : period === "year" ? t("proYearlyNote", { price: perMonth }) : t("proMonthlyNote"),
        trialDays ? [h("br"), t("proCardTrialNote", { days: trialDays, price: `${money(price)} ${perWord(period)}` })] : null,
      ),
      branding
        ? list([t("landingPlanBrand1"), t("landingPlanBrand2"), t("landingPlanBrand3"), t("proIncludesServers", { count: data.perSubscription })])
        : list([t("landingPlanPro1"), t("proIncludesServers", { count: data.perSubscription }), t("proIncludesMove"), lifetime ? t("proIncludesLifetime") : t("proIncludesCancel")]),
      h("div", { class: "landing-actions" }, canBuy || data.visitor ? busyButton(label, branding ? "bot" : "sparkles", `${branding ? "ghost" : "primary"} big`, checkout(period, tier)) : h("p", { class: "help" }, t("planBuySoon"))),
    );
  };
  function showPeriod(period) {
    periodButtons.forEach((button, index) => button.setAttribute("aria-pressed", String(periods[index] === period)));
    grid.replaceChildren(freeCard(), ...tiers.map((tier) => paidCard(tier, period)));
    grid.dataset.count = String(tiers.length + 1);
  }
  showPeriod(periods.includes("year") ? "year" : periods[0]);

  const top = h(
    "section",
    { class: "landing-section pro-section pro-top", id: "pro-plans" },
    h("div", { class: "landing-section-head" }, h("span", { class: "pro-eyebrow" }, proBadge(), t("proTitle")), h("h1", {}, t("landingPricingTitle")), h("p", { class: "landing-intro" }, t("landingPricingIntro"))),
    launch,
    periods.length > 1 ? h("div", { class: "segmented pro-periods", role: "group", "aria-label": t("proChooseTitle") }, periodButtons) : null,
    grid,
    h(
      "p",
      { class: "landing-plan-note" },
      subscribed ? [t("proMoreServersHelp", { count: data.perSubscription }), " "] : null,
      data.buy.card || data.visitor ? t("proPriceNote") : null,
    ),
    data.visitor && !discordBuy ? null : h("div", { class: "toolbar pro-top-links" }, discordBuy, data.visitor ? null : h("a", { class: "button ghost small", href: "/account" }, icon("sparkles", "icon small"), t("proMenu"))),
  );

  const extras = section(
    "extras",
    t("proExtrasTitle"),
    t("proExtrasIntro"),
    h(
      "div",
      { class: "landing-features pro-extras" },
      PRO_EXTRAS.map(([key, iconName, tone]) => {
        const tile = h("article", { class: `landing-feature tone-${tone}` }, iconChip(iconName, tone), h("h3", {}, t(`proExtra_${key}_title`)), h("p", {}, t(`proExtra_${key}_text`)));
        // Priority support is only promised where there is a support server.
        return key === "support" ? whenSupportServer(tile) : tile;
      }),
    ),
  );
  const half = Math.ceil(questions.length / 2);
  const sections = [
    top,
    extras,
    section("compare", t("proCompareTitle"), t("proCompareIntro"), h("div", { class: "pro-sheet" }, compare)),
    section("versus", t("compareTitle"), t("compareIntro"), h("div", { class: "pro-sheet" }, versus)),
    section("faq", t("proHowTitle"), null, h("div", { class: "pro-faq-columns" }, h("div", { class: "pro-faq" }, questions.slice(0, half)), h("div", { class: "pro-faq" }, questions.slice(half)))),
  ];
  // Links that name a part of the page (/pro?section=compare) open at it.
  const wantedSection = new URLSearchParams(location.search).get("section");
  const target = wantedSection === "compare" ? sections[2] : null;
  if (target) {
    requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
  }
  return sections;
}

// The launch offer, above everything while it's on.
function launchBanner(launch) {
  const banner = h("div", { class: "pro-launch pro-span", role: "note" }, icon("gift", "icon"), h("div", {}, h("strong", {}, t("proLaunchTitle")), h("p", {}, t("proLaunchText", { date: formatShortDate(launch.endsAt - 1) }))));
  return banner;
}

// Gifts, referrals, the early-supporter badge and the free Pro program.
function proExtras(data, draw, busyButton, openStripe) {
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
  const gifts = card(
    t("proGiftsTitle"),
    "gift",
    "pink",
    h("p", { class: "help" }, t("proGiftsIntro", { count: data.perSubscription })),
    giftButtons.length ? h("div", { class: "toolbar" }, giftButtons) : h("p", { class: "help" }, t("proGiftsSoon")),
    bought.length ? h("ul", { class: "pro-gifts" }, bought) : null,
    redeem,
  );

  // Referrals: a free month for each new subscriber their link brings.
  const referral =
    data.referral && (data.buy.card || data.buy.discord)
      ? card(
          t("proReferTitle"),
          "users",
          "green",
          h("p", { class: "help" }, t("proReferIntro")),
          h("div", { class: "pro-refer" }, h("input", { type: "text", readonly: true, value: data.referral.link, "aria-label": t("proReferTitle"), onfocus: (event) => event.currentTarget.select() }), copyButton(data.referral.link)),
          h("p", { class: "muted" }, t("proReferCounts", { total: formatNumber(data.referral.total), rewarded: formatNumber(data.referral.rewarded) })),
        )
      : null;

  // Early supporters keep their badge for life.
  const early = data.earlySupporter
    ? h("div", { class: "pro-early", role: "note" }, h("span", { class: "pro-badge" }, icon("sparkles", "icon small"), t("proEarlyBadge")), h("span", {}, t("proEarlyText")))
    : null;

  return { early, gifts, referral, program: freeProProgram() };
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
          h("div", { class: "pro-program-wide" }, field("programAbout", "programAboutHelp", about)),
          h("div", { class: "pro-program-wide" }, field("programLink", "programLinkHelp", link)),
          h("div", { class: "toolbar pro-program-wide" }, send, status),
        ),
  );
}
const formatShortDate = (ms) => new Intl.DateTimeFormat(state.language, { dateStyle: "medium" }).format(new Date(ms));

const canManageGuild = (data) => data.access === "manage";

const visiblePages = (data) => PAGES.filter((page) => !page.manage || canManageGuild(data));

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
            href: page.id === "guide" ? guideLink() : `/g/${data.guild.id}/${page.id}`,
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
// Every word of a Guide page, for search: its title, summary, commands,
// steps, tips, tables and options. Not its id, icon or links.
const GUIDE_SEARCH_SKIP = new Set(["id", "icon", "tone", "page", "related", "partId", "comingSoon"]);
function guideWords(value, out = []) {
  if (typeof value === "string") {
    out.push(value);
  } else if (Array.isArray(value)) {
    value.forEach((entry) => guideWords(entry, out));
  } else if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) {
      if (!GUIDE_SEARCH_SKIP.has(key)) {
        guideWords(entry, out);
      }
    }
  }
  return out;
}

// What search can jump to, everywhere and for everyone: the site's own pages
// and every Guide page (its parts, topics and one page per command). Inside a
// server, that server's pages too; signed in, your servers. The Guide's pages
// are there once the Guide has loaded (openSearch loads it).
function searchItems() {
  const items = [];
  const data = state.guild && state.shell?.guildId === state.guild.guild.id ? state.guild : null;
  const guildId = data?.guild.id ?? null;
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
        href: page.id === "guide" ? guideLink() : `/g/${data.guild.id}/${page.id}`,
        own: true,
      });
    }
  }
  const sitePages = [
    ["/", "home", "purple", t("topHome")],
    ...(state.me ? [["/servers", "server", "blue", t("landingDashboard")]] : []),
    ["/guide", "book", "green", t("page_guide")],
    ["/pro", "sparkles", "purple", t("footerPricing")],
    ["/status", "activity", "green", t("navStatus")],
    ["/changelog", "clock", "blue", t("navChangelog")],
    ["/partners", "heart", "pink", t("navPartners")],
    ["/features", "sparkles", "purple", t("featuresTitle")],
    ...FEATURE_PAGES.map((page) => [featurePath(page), page.icon, page.tone, page.name]),
  ];
  for (const [href, iconName, tone, title] of sitePages) {
    items.push({ kind: "page", icon: iconName, tone, title, sub: t("searchSite"), text: searchable(`${title} ${pageMeta(href).description ?? ""}`), href });
  }
  for (const part of GUIDE) {
    items.push({
      kind: "page",
      icon: part.icon,
      tone: part.tone,
      title: part.part,
      sub: t("page_guide"),
      text: searchable(`${part.part} ${t("page_guide")} ${part.about}`),
      href: guidePartLink(guildId, part.id),
    });
  }
  for (const topic of GUIDE_TOPICS) {
    items.push({
      kind: "page",
      icon: topic.icon,
      tone: topic.tone,
      title: topic.title,
      sub: `${t("page_guide")} · ${topic.part}`,
      text: searchable(`${t("page_guide")} ${guideWords(topic).join(" ")}`),
      href: guideLink(guildId, topic.id),
    });
  }
  for (const guild of (state.me?.guilds ?? []).filter((entry) => entry.botPresent)) {
    items.push({ kind: "server", own: true, guild, title: guild.name, sub: t("searchServers"), text: searchable(guild.name), href: `/g/${guild.id}/overview` });
  }
  return items;
}

// The items holding every word, best first: a title that is exactly what was
// typed ("ban" finds /ban), one that starts with it, one holding every word,
// then a match in the page's text.
function searchMatches(items, words) {
  const typed = words.join(" ").replace(/^\//, "");
  const rank = (item) => {
    const title = searchable(item.title).replace(/^\//, "");
    const base = title === typed ? 0 : title.startsWith(typed) ? 1 : matchesWords(title, words) ? 2 : 3;
    // This server's own pages and your servers lead the Guide's pages of the same name.
    return base * 2 - (item.own && base < 3 ? 3 : 0);
  };
  return items
    .filter((item) => !item.recent && matchesWords(item.text, words))
    .map((item, index) => ({ item, index, rank: rank(item) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.item);
}

function openSearch() {
  if (document.querySelector("dialog.search")) {
    return;
  }
  let items = searchItems();
  let shown = [];
  let selected = 0;
  const input = h("input", { type: "search", class: "search-input", placeholder: t("searchPlaceholder2"), "aria-label": t("searchPlaceholder2"), autocomplete: "off" });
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
    shown = (words.length === 0 ? items.filter((item) => item.recent || !recentHrefs.has(item.href)) : searchMatches(items, words)).slice(0, 30);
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
  // The Guide's pages aren't known until the Guide has been read once: fetch
  // it now and search again, keeping what was typed meanwhile.
  if (GUIDE.length === 0) {
    loadGuide()
      .then(() => {
        if (dialog.isConnected) {
          items = searchItems();
          filter();
        }
      })
      .catch(() => {});
  }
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

const channelPrefix = (channel) => (channel.type === CHANNEL.CATEGORY ? "▸ " : channel.type === CHANNEL.VOICE ? "🔊 " : "#");
const channelLabel = (channel, channels) => {
  const parent = channels.find((other) => other.id === channel.parentId);
  return parent ? `${channelPrefix(channel)}${channel.name} (${parent.name})` : `${channelPrefix(channel)}${channel.name}`;
};

// Warning steps, "Automatic punishments for warnings" (moderation/warnThresholds.js):
// one row per step, read as a sentence. They run after every warning,
// automod's included.
const MAX_WARN_THRESHOLDS = 5;
const roleName = (data, id) => {
  const role = data.roles.find((entry) => entry.id === id);
  return role ? `@${role.name}` : t("unknownOption", { id });
};
const channelName = (data, id) => {
  const channel = data.channels.find((entry) => entry.id === id);
  return channel ? channelLabel(channel, data.channels) : t("unknownOption", { id });
};
const presetName = (preset) => t(preset ? `permPreset_${preset}` : "permPresetNone");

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
const AUTOMATION_LISTS = ["publish", "threads", "keepAlive", "autoDelete", "slowmode", "reactions"];
const automationOn = (value) => Boolean(value) && (AUTOMATION_LISTS.some((key) => (value[key] ?? []).length > 0) || Boolean(value.countingChannelId) || Boolean(value.bump));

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
// There is one Guide, the public one at /guide: links from a server's pages go
// there too, so a Guide address is the same for everyone and can be shared.
// (/g/<id>/guide, the old address inside a server, moves there: see route.)
// The guildId these take is no longer part of the address.
const guideRoot = () => "/guide";
const guideLink = (_guildId, topicId) => `${guideRoot()}${topicId ? `?topic=${topicId}` : ""}`;
// The command page a usage line ("/case view number") belongs to.
const commandPageOf = (usage) => COMMAND_PAGES.get(usage.split(" ")[0]);
const guidePartLink = (_guildId, partId) => `${guideRoot()}?part=${partId}`;

// Guide and changelog text: `code`, **bold** and *italic* become elements
// (pageMeta.js textParts finds them), everything else stays text.
function markedText(parts) {
  return parts.map((part) => (typeof part === "string" ? part : h(part.mark, {}, markedText(part.parts))));
}
function guideText(text) {
  return markedText(textParts(text));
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
function guideUsage({ usage, what, options }, id) {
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
    { class: "guide-usage", id },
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

// One block of a topic page under its own heading. The heading is listed in
// `headings` for the "On this page" rail.
function guideSection(headings, id, label, ...content) {
  headings.push({ id: `guide-${id}`, label });
  return h("section", { class: "guide-section", id: `guide-${id}` }, h("h2", {}, label), ...content);
}

// Everything one topic says, as headed sections. Returns the element and the
// headings in it ([{ id, label, code }]).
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
  // Headed sections before and after the usages, each list in page order.
  const first = [];
  const firstHeadings = [];
  if (topic.steps?.length) {
    first.push(guideSection(firstHeadings, "setup", t("guideSetup"), h("ol", { class: "guide-steps" }, topic.steps.map((step) => h("li", {}, guideText(step))))));
  }
  if (commands) {
    first.push(guideSection(firstHeadings, "commands", t("guideCommands"), commands, guideCommandLinks(guildId, topic)));
  }
  const usageHeadings = [];
  const usages = (topic.usages ?? []).map((usage, index) => {
    const id = `guide-usage-${index + 1}`;
    usageHeadings.push({ id, label: usage.usage, code: true });
    return guideUsage(usage, id);
  });
  const last = [];
  const lastHeadings = [];
  if (topic.example?.length) {
    last.push(guideSection(lastHeadings, "example", t("guideExample"), h("div", { class: "guide-example" }, h("pre", {}, h("code", {}, topic.example.join("\n"))))));
  }
  if (topic.tips?.length) {
    last.push(guideSection(lastHeadings, "tips", t("guideGoodToKnow"), h("ul", { class: "guide-tips" }, topic.tips.map((tip) => h("li", {}, guideText(tip))))));
  }
  const element = guideEnglish(
    "div",
    { class: "guide-body" },
    topic.who ? h("p", { class: "guide-who" }, icon("users"), h("span", {}, h("strong", {}, t("guideWho")), " ", guideText(topic.who))) : null,
    topic.native ? h("p", { class: "tip" }, icon("sparkles"), h("span", {}, h("strong", {}, t("guideNative")), " ", guideText(topic.native))) : null,
    related
      ? h("p", { class: "tip" }, icon("book"), h("span", {}, h("strong", {}, t("guideReadMore")), " ", h("a", { href: guideLink(guildId, related.id) }, related.title)))
      : null,
    topic.table ? guideTable(topic.table) : null,
    first,
    usages.length ? h("div", { class: "guide-usages" }, usages) : null,
    topic.legend ? guideTable(topic.legend) : null,
    last,
  );
  return { element, headings: [...firstHeadings, ...usageHeadings, ...lastHeadings] };
}

// A command reference part (guideCommands.js): every topic is one command.
const isCommandPart = (part) => part.sections.length > 0 && part.sections.every((section) => section.command);

// A part's name in the sidebar: the command categories sit under their own
// heading there, so "Commands: moderation" is just "Moderation".
function guideNavName(part) {
  const name = part.group ? part.part.replace(/^Commands:\s*/i, "") : part.part;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

// A page's plain header: where it is, its name and what it's about.
function guideHeader({ crumbs, iconName, tone, title, intro, extra }) {
  return h(
    "header",
    { class: `guide-head tone-${tone}` },
    crumbs,
    h("div", { class: "guide-head-row" }, iconChip(iconName, tone), guideEnglish("h1", {}, title), extra ? h("div", { class: "guide-head-extra" }, extra) : null),
    intro ? guideEnglish("p", { class: "guide-lead" }, intro) : null,
  );
}

// A list of topics, one line each: its name, then what it's about.
function guideTopicList(guildId, sections) {
  return guideEnglish(
    "ul",
    { class: "guide-topics" },
    sections.map((section) =>
      h(
        "li",
        {},
        h(
          "a",
          { class: "guide-topic", href: guideLink(guildId, section.id) },
          h(
            "span",
            { class: "guide-topic-name" },
            section.command ? h("code", {}, section.command) : section.title,
            section.comingSoon && !aiReady() ? h("span", { class: "status soon guide-soon" }, t("comingSoon")) : null,
          ),
          h("span", { class: "guide-topic-about" }, guideText(section.summary)),
          icon("chevronRight", "icon small"),
        ),
      ),
    ),
  );
}

// The guide's first page: a search over every topic, then every part with
// links to all of its topics, so any page is one click away.
function guideHome(data) {
  const guildId = data?.guild?.id ?? null;
  const searchTexts = GUIDE_TOPICS.map((topic) => ({ topic, text: guideSearchText(topic) }));
  const partBlock = (part) => {
    const commands = isCommandPart(part);
    return h(
      "section",
      { class: `card guide-home-part tone-${part.tone}` },
      h(
        "a",
        { class: "guide-home-head", href: guidePartLink(guildId, part.id) },
        iconChip(part.icon, part.tone),
        h("span", { class: "grow" }, guideEnglish("strong", {}, part.part), guideEnglish("span", { class: "muted" }, part.about)),
        h("span", { class: "guide-count" }, t(commands ? "guideCommandCount" : "guideTopicCount", { count: part.sections.length })),
      ),
      guideEnglish(
        "nav",
        { class: `guide-home-links${commands ? " commands" : ""}`, "aria-label": part.part },
        part.sections.map((section) => h("a", { href: guideLink(guildId, section.id), title: section.command ? section.summary : undefined }, section.command ?? section.title)),
      ),
    );
  };
  // The feature parts first, then each group (the command reference) under its heading.
  const groups = [...new Set(GUIDE.map((part) => part.group ?? ""))];
  const parts = h(
    "div",
    { class: "guide-groups" },
    groups.flatMap((group) => [
      group ? guideEnglish("h2", { class: "guide-group-title" }, group) : null,
      h("div", { class: "guide-home-parts" }, GUIDE.filter((part) => (part.group ?? "") === group).map(partBlock)),
    ]),
  );
  const results = h("div", { hidden: true });
  const empty = h("p", { class: "muted empty", hidden: true }, t("guideNoMatch"));
  const input = h("input", { type: "search", class: "grow", placeholder: t("guideFilter"), "aria-label": t("guideFilter"), autocomplete: "off" });
  const filter = () => {
    const words = searchWords(input.value);
    const found = words.length > 0 ? searchTexts.filter((entry) => matchesWords(entry.text, words)) : [];
    results.replaceChildren(guideTopicList(guildId, found.map((entry) => entry.topic)));
    parts.hidden = words.length > 0;
    results.hidden = found.length === 0;
    empty.hidden = words.length === 0 || found.length > 0;
  };
  input.addEventListener("input", filter);
  filterKeys(input, filter);
  return {
    content: [
      guideHeader({ iconName: "book", tone: "green", title: t("page_guide"), intro: t("guideIntro") }),
      guideEnglishNote(),
      h("div", { class: "guide-toolbar" }, icon("search", "icon small"), input),
      parts,
      results,
      empty,
    ],
  };
}

// One part: its topics, one line each.
function guidePart(data, part) {
  const guildId = data?.guild?.id ?? null;
  const index = GUIDE.indexOf(part);
  const pagerEntry = (entry) => entry && { href: guidePartLink(guildId, entry.id), title: entry.part };
  return {
    partId: part.id,
    content: [
      guideHeader({ crumbs: guideCrumbs(guildId, part), iconName: part.icon, tone: part.tone, title: part.part, intro: part.about }),
      guideEnglishNote(),
      guideTopicList(guildId, part.sections),
      guidePager(pagerEntry(GUIDE[index - 1]), pagerEntry(GUIDE[index + 1])),
    ],
  };
}

// One topic: what it says under headings, and the topics before and after it.
// The other topics of its part are in the sidebar.
function guideTopicPage(data, topic) {
  const guildId = data?.guild?.id ?? null;
  const part = GUIDE.find((entry) => entry.id === topic.partId);
  const index = GUIDE_TOPICS.indexOf(topic);
  const page = guildId && topic.page && visiblePages(data).find((entry) => entry.id === topic.page);
  const openPage = page ? h("a", { class: "button ghost small", href: `/g/${guildId}/${page.id}` }, icon(page.icon, "icon small"), t("guideOpenPage", { page: t(`page_${page.id}`) })) : null;
  const pagerEntry = (entry) => entry && { href: guideLink(guildId, entry.id), title: entry.title };
  const body = guideTopicBody(topic, guildId);
  return {
    partId: part.id,
    topicId: topic.id,
    headings: body.headings,
    content: [
      guideHeader({
        crumbs: guideCrumbs(guildId, part, topic),
        iconName: topic.icon,
        tone: topic.tone,
        title: topic.command ? h("code", {}, topic.title) : topic.title,
        intro: guideText(topic.summary),
        extra: topic.comingSoon && !aiReady() ? [h("span", { class: "status soon" }, t("comingSoon")), openPage] : openPage,
      }),
      guideEnglishNote(),
      body.element,
      guidePager(pagerEntry(GUIDE_TOPICS[index - 1]), pagerEntry(GUIDE_TOPICS[index + 1])),
    ],
  };
}

// The page a guide address asks for: ?topic=<id>, ?part=<id>, or the first page.
// Returns { content, partId, topicId, headings }.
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

// --- The Guide's frame: sidebar, page, "On this page" ---------------------------
//
// Every Guide page sits in the same frame. The sidebar lists every part and
// topic: parts fold open and shut (remembered on this device), a box at the
// top filters the links, and the page shown is marked. It stays in place and
// scrolls by itself on wide screens; on phones it is a drawer the top bar's
// menu button opens. Moving between Guide pages keeps the frame, so the
// sidebar doesn't jump back to its top.

// Which parts are folded open in the sidebar: { partId: true | false }. A part
// never touched is open, except the command categories.
const GUIDE_NAV_KEY = "rabble-guide-nav";
let guideShell = null;

function guideNavOpen(part) {
  return recall(GUIDE_NAV_KEY)?.[part.id] ?? !part.group;
}

function buildGuideShell(from, key) {
  const guildId = from?.guild?.id ?? null;
  const closeDrawer = () => document.body.classList.remove("nav-open");
  const links = [];
  const groups = [];
  const homeLink = h("a", { class: "guide-nav-link guide-nav-home", href: guideLink(guildId) }, icon("book", "icon small"), t("guideOverview"));
  const groupOf = (part) => {
    const listId = `guide-nav-${part.id}`;
    const list = guideEnglish(
      "ul",
      { class: "guide-nav-list", id: listId },
      part.sections.map((section) => {
        const link = h("a", { class: `guide-nav-link${section.command ? " command" : ""}`, href: guideLink(guildId, section.id) }, section.command ?? section.title);
        links.push({ link, id: section.id, item: null, name: null, text: null, section, part });
        const item = h("li", {}, link);
        links.at(-1).item = item;
        return item;
      }),
    );
    const partLink = guideEnglish("a", { class: "guide-nav-part", href: guidePartLink(guildId, part.id) }, guideNavName(part));
    const toggle = h("button", { class: "guide-nav-toggle", type: "button", "aria-controls": listId, "aria-label": t("guideToggleGroup", { name: part.part }) }, icon("chevronDown", "icon small"));
    const element = h("section", { class: "guide-nav-group" }, h("div", { class: "guide-nav-heading" }, partLink, toggle), list);
    const group = { part, element, list, partLink, toggle, open: true };
    group.setOpen = (open) => {
      group.open = open;
      list.hidden = !open;
      element.classList.toggle("is-closed", !open);
      toggle.setAttribute("aria-expanded", String(open));
    };
    toggle.addEventListener("click", () => {
      group.setOpen(!group.open);
      remember(GUIDE_NAV_KEY, { ...recall(GUIDE_NAV_KEY), [part.id]: group.open });
    });
    group.setOpen(guideNavOpen(part));
    groups.push(group);
    return element;
  };
  const names = [...new Set(GUIDE.map((part) => part.group ?? ""))];
  const tree = h(
    "div",
    { class: "guide-nav-tree" },
    names.flatMap((name) => [name ? guideEnglish("p", { class: "guide-nav-label" }, name) : null, ...GUIDE.filter((part) => (part.group ?? "") === name).map(groupOf)]),
  );
  const empty = h("p", { class: "muted guide-nav-empty", hidden: true }, t("guideNoMatch"));
  const input = h("input", { type: "search", placeholder: t("guideNavFilter"), "aria-label": t("guideNavFilter"), autocomplete: "off" });
  // The filter shows the links that match, in whatever part they are, and puts
  // the parts back as they were when the box is emptied.
  const filter = () => {
    const words = searchWords(input.value);
    let shown = 0;
    for (const entry of links) {
      // By name and summary: the sidebar finds pages, the search box on the
      // first page (and the top bar's) reads everything a page says.
      entry.name ??= searchable(entry.section.command ?? entry.section.title);
      entry.text ??= searchable(`${entry.section.title} ${entry.section.summary} ${entry.part.part}`);
      const match = words.length === 0 || matchesWords(entry.text, words);
      entry.item.hidden = !match;
      shown += match ? 1 : 0;
    }
    for (const group of groups) {
      const any = [...group.list.children].some((item) => !item.hidden);
      group.element.hidden = !any;
      group.list.hidden = words.length > 0 ? !any : !group.open;
      group.element.classList.toggle("is-closed", group.list.hidden);
    }
    tree.classList.toggle("is-filtered", words.length > 0);
    empty.hidden = shown > 0;
  };
  input.addEventListener("input", filter);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && input.value !== "") {
      event.preventDefault();
      input.value = "";
      filter();
    } else if (event.key === "Enter") {
      // Enter opens the first link that matches, one that matches by name before the rest.
      const words = searchWords(input.value);
      const shown = words.length > 0 ? links.filter((entry) => !entry.item.hidden) : [];
      const first = shown.find((entry) => matchesWords(entry.name, words)) ?? shown[0];
      if (first) {
        event.preventDefault();
        navigate(first.link.getAttribute("href"));
      }
    }
  });
  const nav = h(
    "nav",
    { class: "guide-nav", id: "guideNav", "aria-label": t("page_guide") },
    h("label", { class: "guide-nav-filter" }, icon("search", "icon small"), input),
    h("div", { class: "guide-nav-scroll" }, homeLink, tree, empty),
    h(
      "div",
      { class: "guide-nav-foot" },
      from
        ? h("a", { href: `/g/${from.guild.id}/overview` }, icon("chevronLeft", "icon small"), t("guideBackServer", { server: from.guild.name }))
        : h("a", { href: "/" }, icon("chevronLeft", "icon small"), t("guideBackHome")),
      h("a", { href: state.me ? "/servers" : "/auth/login" }, icon("home", "icon small"), t("landingDashboard")),
    ),
  );
  const menuName = h("span", { class: "guide-menu-name" });
  const menuButton = h(
    "button",
    { class: "guide-menu", type: "button", "aria-controls": "guideNav", onclick: () => document.body.classList.toggle("nav-open") },
    icon("menu", "icon small"),
    h("span", { class: "guide-menu-label" }, t("guideMenu")),
    menuName,
    icon("chevronRight", "icon small"),
  );
  const contentArea = h("div", { class: "guide-page" });
  const toc = h("aside", { class: "guide-toc", "aria-label": t("guideOnThisPage"), hidden: true });
  const element = h(
    "div",
    { class: "guide-shell" },
    h("button", { class: "guide-scrim", type: "button", "aria-label": t("closeMenu"), onclick: closeDrawer }),
    nav,
    h("div", { class: "guide-main" }, menuButton, contentArea, siteFooter()),
    toc,
  );
  // Marks the page shown, unfolds its part and brings its link into view.
  const mark = ({ partId, topicId }) => {
    homeLink.toggleAttribute("aria-current", !partId);
    let active = partId ? null : homeLink;
    for (const group of groups) {
      const here = group.part.id === partId;
      group.partLink.toggleAttribute("aria-current", here && !topicId);
      if (here) {
        if (!group.open) {
          group.setOpen(true);
        }
        active = group.partLink;
        menuName.replaceChildren(guideNavName(group.part));
      }
    }
    if (!partId) {
      menuName.replaceChildren(t("guideOverview"));
    }
    for (const entry of links) {
      const here = entry.id === topicId;
      entry.link.toggleAttribute("aria-current", here);
      if (here) {
        active = entry.link;
      }
    }
    if (input.value) {
      input.value = "";
    }
    filter();
    // Only when it's out of sight, and only the sidebar scrolls: the page stays put.
    const scroller = nav.querySelector(".guide-nav-scroll");
    const box = scroller.getBoundingClientRect();
    const spot = active.getBoundingClientRect();
    if (box.height > 0 && (spot.top < box.top || spot.bottom > box.bottom)) {
      scroller.scrollTop += spot.top - box.top - box.height / 3;
    }
  };
  return { key, element, contentArea, toc, mark, spy: null };
}

// "On this page": the headings of the topic shown, beside it on wide screens.
// The one being read is marked as the page scrolls.
function drawGuideToc(shell, headings = []) {
  shell.spy?.disconnect();
  shell.spy = null;
  shell.toc.hidden = headings.length < 2;
  if (shell.toc.hidden) {
    shell.toc.replaceChildren();
    return;
  }
  const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const entries = headings.map(({ id, label, code }) => {
    const link = h("a", { href: `#${id}`, class: code ? "code" : undefined }, label);
    // A same-page #link would fire popstate and re-render the page, so the
    // link moves the address and scrolls by itself.
    link.addEventListener("click", (event) => {
      event.preventDefault();
      history.replaceState(null, "", `${location.pathname}${location.search}#${id}`);
      state.lastUrl = currentUrl();
      document.getElementById(id)?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
    });
    return { id, link };
  });
  shell.toc.replaceChildren(h("p", { class: "guide-toc-title" }, t("guideOnThisPage")), guideEnglish("ul", {}, entries.map(({ link }) => h("li", {}, link))));
  if (typeof IntersectionObserver !== "function") {
    return;
  }
  // The heading nearest the top of the screen that has been reached.
  const seen = new Set();
  const update = () => {
    const current = entries.findLast(({ id }) => seen.has(id)) ?? entries[0];
    entries.forEach(({ link }) => link.toggleAttribute("aria-current", link === current.link));
  };
  shell.spy = new IntersectionObserver(
    (changes) => {
      for (const change of changes) {
        // Reached once its top is above the lower part of the screen.
        const reached = change.isIntersecting || change.boundingClientRect.top < 0;
        seen[reached ? "add" : "delete"](change.target.id);
      }
      update();
    },
    { rootMargin: "0px 0px -65% 0px" },
  );
  entries.forEach(({ id }) => {
    const target = document.getElementById(id);
    if (target) {
      shell.spy.observe(target);
    }
  });
  update();
}

// The public guide: /guide, readable without logging in. Its links stay in
// the public guide; logged in, the top bar still has the account menu.
async function showPublicGuide() {
  await Promise.all([loadMeQuietly(), loadGuide()]);
  if (!state.me && state.publicAiReady === undefined) {
    const stats = await loadPublicStats().catch(() => null);
    state.publicAiReady = stats?.aiReady === true;
  }
  // Signed in and come from a server's dashboard: topics keep their button
  // to that server's matching page, and the sidebar leads back to it.
  const from = state.me && state.guild ? state.guild : null;
  // The frame is kept between Guide pages, and rebuilt when what it shows
  // would differ: another language, another server to go back to, signed in or out.
  const key = [state.language, from?.guild?.id ?? "", state.me ? "in" : "out", aiReady() ? "ai" : ""].join("|");
  if (guideShell?.key !== key) {
    guideShell = buildGuideShell(from, key);
  }
  const shell = guideShell;
  const page = guideContent(from);
  shell.contentArea.replaceChildren(...page.content.flat(Infinity).filter((node) => node !== null && node !== undefined));
  document.body.classList.add("in-guide");
  show(shell.element);
  shell.mark(page);
  drawGuideToc(shell, page.headings);
  // An address with a #heading opens at that heading.
  const linked = location.hash.length > 1 ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
  if (linked && shell.contentArea.contains(linked)) {
    linked.scrollIntoView({ block: "start" });
  }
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
  activity: showActivity,
  problems: showProblems,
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
  voicetime: showVoiceTime,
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
const RETURN_KEY = "rabble-return";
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
  // The Guide inside a server moved to the public Guide: old links and
  // bookmarks land on the same part or topic there.
  if (match && pageId === "guide") {
    history.replaceState(null, "", `/guide${location.search}`);
    state.lastUrl = currentUrl();
    return route();
  }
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
  } else if (path === "/guide" && guideShell?.element.isConnected) {
    // Moving between Guide pages keeps its sidebar too.
    guideShell.contentArea.replaceChildren(skeleton());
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
    } else if (path === "/account") {
      await showAccount();
    } else if (path === "/pro") {
      await showPro();
    } else if (path === "/guide") {
      await showPublicGuide();
    } else if (path === "/status") {
      await showStatus();
    } else if (path === "/news") {
      await showNews();
    } else if (path === "/changelog") {
      await showChangelog();
    } else if (path === "/partners") {
      await showPartners();
    } else if (path === "/features") {
      await showFeatures();
    } else if (path.startsWith("/features/")) {
      await showFeature(path.slice("/features/".length).replace(/\/+$/, ""));
    } else if (path === "/dev") {
      await showDevOverview();
    } else if (path === "/dev/servers") {
      await showDevServers();
    } else if (path === "/dev/log") {
      await showDevLog();
    } else if (path === "/dev/incidents") {
      await showDevIncidents();
    } else if (path === "/dev/news") {
      await showDevNews();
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
  // A style unlocked by a secret comes and goes with the account that found it.
  document.addEventListener("rabble:secrets", loadAppearance);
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

// What dashboard.js uses from here.
export {
  aiReady, api, ApiError, automationOn, AUTOMOD_RULES, canManageGuild, card, CHANNEL, channelLabel, channelPrefix, closeMenus, currentUrl, DAY_MS,
  discordPermissionLabel, failed, field, fillPermissionSlot, filterKeys, formatCount, formatDate, formatDuration, formatMoney, formatNumber,
  formatShortDate, formatUptime, GUIDE_TOPICS, guideEnglish, guideEnglishNote, guideLink, guideText, guildIcon, guildPlan, hero,
  INCIDENT_STAGES, INCIDENT_TONES, incidentBadge, incidentStageName, incidentSteps, incidentTitle, incidentUpdateText, incidentWhen, initials, isMac,
  landingUptimeStrip, LANGUAGES, loadGuide, loadNews, main, markNewsSeen, matchesWords, MAX_ROLE_MULTIPLIERS, MAX_WARN_THRESHOLDS, navigate, navLinks, pageHero, PAGES,
  permissionCheck, pickOne, planLimit, presetName, prioritySupportPerk, proBadge, proContent, recall, refreshIncidentStrip, remember, renderChrome, roleName, route,
  searchable, searchWords, segmented, setBusy, show, skeleton, STARBOARD_DEFAULTS, state, t, toast, unreadNews, warnChannelName, warnPermissionName,
};
