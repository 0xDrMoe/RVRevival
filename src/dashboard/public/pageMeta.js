// What each address on the site is called: its title, description and
// canonical address. The server puts these in the page's <head> (seo.js) so
// link previews (Discord, Slack, X) and search engines see the right page
// without running JavaScript, and app.js updates them as the reader moves
// around. Runs in the browser and in Node, so it only uses plain JavaScript.
//
// pageMeta(pathname, search, pageLabel) returns:
//   title        the browser tab and search result title
//   heading      the link preview's title (og:title)
//   description  one or two sentences, at most 160 characters
//   path         the canonical address (the path, plus the query that picks a
//                guide page), or null for a page that belongs to one server
//   index        false for pages behind a login, which search engines skip
//   crumbs       [{ name, path }] on guide pages, for breadcrumbs
//   landing      true on the home page
//
// pageLabel(pageId) names a dashboard page ("cases" is "Cases"); it returns
// nothing for a page it doesn't know.
//
// The guide and the changelog are big, so this file doesn't import them: the
// server hands them over at startup (seo.js), and the browser as soon as it has
// loaded them (app.js loads them only when a page needs them). Until then, guide
// addresses are named like the guide's first page.

import { FEATURE_PAGES, featurePage, featurePath } from "./features.js";

// Hands over the guide (guide.js GUIDE) and/or the changelog (changelog.js CHANGELOG).
export function usePageContent({ guide, changelog } = {}) {
  if (guide) {
    PARTS = new Map(guide.map((part) => [part.id, part]));
    TOPICS = new Map(guide.flatMap((part) => part.sections.map((section) => [section.id, { section, part }])));
  }
  if (changelog) {
    [latest] = changelog;
    PUBLIC_PAGES["/changelog"].description = changelogDescription();
  }
}

export const SITE_NAME = "Rabble";
export const SITE_DESCRIPTION =
  "The all-in-one Discord bot for your community. Moderation, automod, tickets, leveling and more, all set up from one dashboard.";
// Search results and link previews cut longer text off mid-sentence.
const DESCRIPTION_LENGTH = 160;
// Guide text shorter than this gets a closing line (see describeGuide).
const SHORT_DESCRIPTION = 100;

// Guide and changelog text as pieces, so a page can draw them: plain strings,
// and { mark, parts } for `code`, **bold** and *italic* ("code", "strong" or
// "em"). Bold and italic can hold code, as in **`/whois`**.
const MARKED = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/;
export function textParts(text) {
  return String(text ?? "")
    .split(MARKED)
    .filter(Boolean)
    .map((part) => {
      if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) {
        return { mark: "code", parts: [part.slice(1, -1)] };
      }
      if (part.length > 4 && part.startsWith("**") && part.endsWith("**")) {
        return { mark: "strong", parts: textParts(part.slice(2, -2)) };
      }
      if (part.length > 2 && part.startsWith("*") && part.endsWith("*")) {
        return { mark: "em", parts: textParts(part.slice(1, -1)) };
      }
      return part;
    });
}

// Guide text without its `code`, **bold** and *italic* marks.
export function plainText(text) {
  return String(text ?? "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*\s][^*]*)\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

// Shortens text to at most `max` characters: whole sentences when they fill a
// fair part of the space, otherwise cut at a word break with an ellipsis.
export function clip(text, max = DESCRIPTION_LENGTH) {
  if (text.length <= max) {
    return text;
  }
  const sentenceEnd = Math.max(...[". ", "? ", "! "].map((mark) => text.lastIndexOf(mark, max - 1)));
  if (sentenceEnd >= max * 0.4) {
    return text.slice(0, sentenceEnd + 1);
  }
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

const describe = (text) => clip(plainText(text));

// A short summary gets a closing line, so the preview says where it's from
// and a search result has enough to show.
function describeGuide(text, closing) {
  const summary = describe(text);
  return summary.length < SHORT_DESCRIPTION && !summary.endsWith("…") ? `${summary} ${closing}` : summary;
}

// "2026-11-09" as "9 November 2026", like the legal pages write dates.
function longDate(date) {
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? date : new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" }).format(parsed);
}

// --- The guide: /guide, /guide?part=<id>, /guide?topic=<id> -------------------

const GUIDE_NAME = `${SITE_NAME} Guide`;
const GUIDE_HOME = {
  title: `Guide · ${SITE_NAME}`,
  heading: GUIDE_NAME,
  description: "How to set up and use Rabble: every feature explained step by step, and a page for every slash command with all its options.",
  path: "/guide",
  index: true,
  crumbs: [{ name: "Guide", path: "/guide" }],
};

let PARTS = new Map();
let TOPICS = new Map();

const partPath = (part) => `/guide?part=${encodeURIComponent(part.id)}`;
const topicPath = (section) => `/guide?topic=${encodeURIComponent(section.id)}`;

function guidePartMeta(part) {
  const title = `${part.part} · ${GUIDE_NAME}`;
  return {
    title,
    heading: title,
    description: describeGuide(part.about, "Explained in the Rabble Guide."),
    path: partPath(part),
    index: true,
    crumbs: [...GUIDE_HOME.crumbs, { name: part.part, path: partPath(part) }],
  };
}

function guideTopicMeta({ section, part }) {
  const name = section.command ? `${section.command} command` : section.title;
  const title = `${name} · ${GUIDE_NAME}`;
  const summary = section.summary || part.about;
  return {
    title,
    heading: title,
    // A command's page starts with the command, so it never reads the same as
    // the feature topic it belongs to.
    description: section.command
      ? describeGuide(`${section.command}: ${summary}`, "Every option, with examples, in the Rabble Guide.")
      : describeGuide(summary, "Step by step in the Rabble Guide."),
    path: topicPath(section),
    index: true,
    crumbs: [...GUIDE_HOME.crumbs, { name: part.part, path: partPath(part) }, { name, path: topicPath(section) }],
  };
}

// An unknown id is the guide's first page, which is also what the app shows.
function guideMeta(search) {
  const query = new URLSearchParams(search);
  const topic = TOPICS.get(query.get("topic"));
  if (topic) {
    return guideTopicMeta(topic);
  }
  // The landing page links a part as ?topic=<part id> too (app.js landingGuideHref).
  const part = PARTS.get(query.get("part") ?? query.get("topic"));
  return part ? guidePartMeta(part) : GUIDE_HOME;
}

// --- The other public pages ---------------------------------------------------

let latest;
const changelogDescription = () =>
  describe(
    latest
      ? `Every Rabble release since 1.0.0, newest first: new features, changes and fixes. Latest, ${longDate(latest.date)}: version ${latest.version}.`
      : "Every Rabble release since 1.0.0, newest first: new features, changes and fixes for the bot and its dashboard.",
  );
const PUBLIC_PAGES = {
  "/": {
    title: `${SITE_NAME}: Discord bot and dashboard`,
    heading: `${SITE_NAME}: the all-in-one Discord bot`,
    description: SITE_DESCRIPTION,
    landing: true,
  },
  // Plans and prices, open to visitors. Signed in, the same address is where
  // Pro is bought and its servers are picked.
  "/pro": {
    title: `Rabble Pro: plans and pricing · ${SITE_NAME}`,
    heading: `Rabble Pro: plans and pricing`,
    description: "Rabble is free to use. Pro raises each server's limits, covers two servers per subscription and has a free 7-day trial.",
  },
  "/status": {
    title: `Status · ${SITE_NAME}`,
    heading: `${SITE_NAME} status`,
    description: "Is Rabble online right now? Live bot status, ping and uptime for each of the last 30 days.",
  },
  "/news": {
    title: `News · ${SITE_NAME}`,
    heading: `${SITE_NAME} news`,
    description: "News from the Rabble team: new features, changes and announcements for every server that uses the all-in-one Discord bot.",
  },
  "/changelog": {
    title: `Changelog · ${SITE_NAME}`,
    heading: `${SITE_NAME} changelog`,
    description: changelogDescription(),
  },
  "/partners": {
    title: `Partners · ${SITE_NAME}`,
    heading: `${SITE_NAME} partners`,
    description: "Communities and creators that partner with Rabble, the all-in-one Discord bot. Visit them, join their servers, or apply to become a partner.",
  },
  "/terms": {
    title: `Terms of Service · ${SITE_NAME}`,
    heading: `${SITE_NAME} Terms of Service`,
    description: "The rules for using the Rabble Discord bot and dashboard: acceptable use, running a server with it, your content, and the limits of the service.",
  },
  "/privacy": {
    title: `Privacy Policy · ${SITE_NAME}`,
    heading: `${SITE_NAME} Privacy Policy`,
    description: "What the Rabble Discord bot and dashboard store, why, who can see it, how long it's kept, and how to have it deleted.",
  },
};

// --- The feature pages: /features and /features/<slug> (features.js) -----------

const FEATURES_HOME = {
  title: `Features · ${SITE_NAME}`,
  heading: `${SITE_NAME} features`,
  description: "Everything Rabble does for a Discord server: moderation, automod, tickets, leveling, welcome messages, logs, role panels, feeds, music and more. All free.",
  path: "/features",
  index: true,
  crumbs: [{ name: "Features", path: "/features" }],
};

function featureMeta(feature) {
  return {
    title: `${feature.title} · ${SITE_NAME}`,
    heading: `${feature.title} · ${SITE_NAME}`,
    description: feature.description,
    path: featurePath(feature),
    index: true,
    crumbs: [...FEATURES_HOME.crumbs, { name: feature.name, path: featurePath(feature) }],
    // The page's slug, for its questions and answers (seo.js).
    feature: feature.slug,
  };
}

// --- Pages behind a login -----------------------------------------------------
// Named, so a link pasted in Discord says which page it opens, but kept out of
// search results. Nothing here names a server: anyone can ask for these pages.

const SERVERS = {
  title: `Your servers · ${SITE_NAME}`,
  heading: `Your servers · ${SITE_NAME}`,
  description: "Pick a server to manage with the Rabble dashboard. Sign in with Discord to see the ones you can manage.",
  path: "/servers",
  index: false,
};
// The signed-in person's own Pro: their plan, its servers, gifts and rewards.
const ACCOUNT = {
  title: `Your Pro and billing · ${SITE_NAME}`,
  heading: `Your Pro and billing · ${SITE_NAME}`,
  description: "Your Rabble Pro plan, the servers it covers, billing, gifts and rewards. Sign in with Discord to see yours.",
  path: "/account",
  index: false,
};
const APPEAL = {
  title: `Appeal a ban · ${SITE_NAME}`,
  heading: `Appeal a ban · ${SITE_NAME}`,
  description: "Banned from a server that uses Rabble? Sign in with Discord and ask its staff to take another look.",
  path: null,
  index: false,
};
// The Developer section, for the bot's own developers.
const DEVELOPER = {
  title: `Developer · ${SITE_NAME}`,
  heading: `Developer · ${SITE_NAME}`,
  description: "The Rabble developer pages, for the people who run the bot.",
  path: null,
  index: false,
};
const DASHBOARD_NAME = `${SITE_NAME} dashboard`;
// Addresses from older versions of the dashboard, and the page each one is now.
export const PAGE_ALIASES = new Map([
  ["settings", "moderation"],
  ["community", "welcome"],
]);

function dashboardMeta(pageId, pageLabel) {
  const label = pageLabel?.(pageId);
  const named = typeof label === "string" && label.length > 0;
  const title = named ? `${label} · ${DASHBOARD_NAME}` : `Dashboard · ${SITE_NAME}`;
  return {
    title,
    heading: title,
    description: named
      ? `The ${label} page of the Rabble dashboard. Sign in with Discord to manage your server.`
      : "Manage your server with the Rabble dashboard. Sign in with Discord to open it.",
    path: null,
    index: false,
  };
}

export function pageMeta(pathname, search = "", pageLabel) {
  // Without any trailing slashes ("/guide/" is "/guide"); "/" stays as it is.
  let end = pathname.length;
  while (end > 1 && pathname[end - 1] === "/") {
    end -= 1;
  }
  const path = pathname.slice(0, end);
  if (path === "/guide") {
    return guideMeta(search);
  }
  if (Object.hasOwn(PUBLIC_PAGES, path)) {
    return { ...PUBLIC_PAGES[path], path, index: true };
  }
  if (path === "/features") {
    return FEATURES_HOME;
  }
  if (path.startsWith("/features/")) {
    // An unknown feature is the list, which is also what the app shows.
    const feature = featurePage(path.slice("/features/".length));
    return feature ? featureMeta(feature) : FEATURES_HOME;
  }
  if (path === "/servers") {
    return SERVERS;
  }
  if (path === "/account") {
    return ACCOUNT;
  }
  if (/^\/appeal\/\d+$/.test(path)) {
    return APPEAL;
  }
  if (/^\/dev(?:\/\w+)?$/.test(path)) {
    return DEVELOPER;
  }
  const dashboard = path.match(/^\/g\/\d+(?:\/(\w+))?$/);
  if (dashboard) {
    const pageId = PAGE_ALIASES.get(dashboard[1]) ?? dashboard[1] ?? "overview";
    // The guide inside a server is a copy of the public one, so its canonical
    // address is the public page.
    return pageId === "guide" ? guideMeta(search) : dashboardMeta(pageId, pageLabel);
  }
  return { ...PUBLIC_PAGES["/"], path: "/", index: true };
}

// Every address worth listing in the sitemap: the site's pages, the feature
// pages, then each guide part and topic.
export function publicPaths() {
  return [
    ...Object.keys(PUBLIC_PAGES),
    FEATURES_HOME.path,
    ...FEATURE_PAGES.map(featurePath),
    GUIDE_HOME.path,
    ...[...PARTS.values()].map(partPath),
    ...[...TOPICS.values()].map(({ section }) => topicPath(section)),
  ];
}
