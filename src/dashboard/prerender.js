// The words of each public page, written into the HTML the server sends.
//
// The app draws every page with JavaScript, so without this the page's
// <main> is empty: search engines that don't run scripts, AI search, bot-list
// crawlers and link checkers would read nothing. This builds plain, semantic
// HTML (headings, paragraphs, lists, tables, links) from the same sources the
// app draws from (the English strings, the guide, the changelog, the plan
// limits), so it can't drift from what visitors see.
//
// Browsers that run scripts never show it: boot.js marks the page as scripted
// before the first paint and the stylesheet hides `.prerender` there. The app
// then replaces <main>'s children as usual.

import { readFileSync } from "node:fs";
import { CHANGELOG } from "./public/changelog.js";
import { FEATURE_PAGES, featurePage, featurePath } from "./public/features.js";
import { GUIDE } from "./public/guide.js";
import { PARTNERS } from "./public/partners.js";
import { TESTIMONIALS } from "./public/testimonials.js";
import { LIMIT_KEYS, PLAN_LIMITS, PLAN_PRICES, PRO_PRICES } from "./public/planLimits.js";
import { SITE_NAME } from "./public/pageMeta.js";
import { TRIAL_DAYS } from "../plans/plans.js";
import { SERVERS_PER_SUBSCRIPTION } from "../plans/subscriptions.js";

const ENGLISH = JSON.parse(readFileSync(new URL("./public/locales/en.json", import.meta.url), "utf8"));

export const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

// An English string with its {placeholders} filled in. A missing key is a bug
// worth failing a test for, not a blank on the page.
function text(key, values = {}) {
  if (!Object.hasOwn(ENGLISH, key)) {
    throw new Error(`The page text needs the string "${key}"`);
  }
  return String(ENGLISH[key]).replace(/\{(\w+)\}/g, (whole, name) => (Object.hasOwn(values, name) ? String(values[name]) : whole));
}

// Guide text to HTML: `code`, **bold** and *italic*. Escaped first, so
// nothing in the text can become a tag.
export function inline(source) {
  return escapeHtml(source ?? "")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*\s][^*]*)\*/g, "<em>$1</em>");
}

const tag = (name, content, attributes = "") => `<${name}${attributes}>${content}</${name}>`;
const link = (href, label) => `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
const list = (items, ordered = false) => (items.length ? tag(ordered ? "ol" : "ul", items.map((item) => tag("li", item)).join("")) : "");
const table = ({ head, rows }) =>
  tag(
    "table",
    (head ? tag("thead", tag("tr", head.map((cell) => tag("th", inline(cell))).join(""))) : "") +
      tag("tbody", rows.map((row) => tag("tr", row.map((cell) => tag("td", inline(cell))).join(""))).join("")),
  );

// "$4.99" from an amount in cents.
export function money({ amount, currency }) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(amount / 100);
}

// How much the yearly price saves against twelve months, in whole percent.
export const yearlySaving = (prices = PRO_PRICES) => Math.max(0, Math.round((1 - prices.year.amount / (prices.month.amount * 12)) * 100));

const FEATURES = [
  ["landingModeration", "moderation"],
  ["landingAutomod", "automod"],
  ["landingProtection", "raid"],
  ["landingTickets", "tickets"],
  ["landingLeveling", "levels"],
  ["landingCommunity", "community"],
  ["landingLogs", "logs"],
  ["landingMessages", "messages"],
  ["landingGiveaways", "giveaways"],
  ["landingTags", "tags"],
  ["landingVoice", "voice"],
  ["landingTools", "reminders"],
];
const PROMISES = ["landingWhyFree", "landingWhyNative", "landingWhyNoAdmin", "landingWhyPrivacy"];
const STEPS = ["landingStepAdd", "landingStepLogin", "landingStepSetup"];
export const LANDING_FAQ = ["landingFaqNative", "landingFaqAccess", "landingFaqCommands", "landingFaqPermissions"];
// The billing questions a visitor can be asked (the Discord one needs a store).
export const PRO_FAQ = [
  ["proFaqServers", { count: SERVERS_PER_SUBSCRIPTION }],
  ["proFaqMore", { count: SERVERS_PER_SUBSCRIPTION }],
  ["proFaqBilling", {}],
  ["proFaqSwitch", {}],
  ["proFaqCancel", {}],
  ["proFaqFailed", {}],
  ["proFaqTrial", { days: TRIAL_DAYS }],
];

// Question and answer pairs as plain text, for the page and its search data.
export const faqPairs = (entries) =>
  entries.map((entry) => {
    const [key, values] = Array.isArray(entry) ? entry : [entry, {}];
    return { question: text(`${key}_q`, values), answer: text(`${key}_a`, values) };
  });

const faqHtml = (pairs) => pairs.map(({ question, answer }) => tag("h3", escapeHtml(question)) + tag("p", escapeHtml(answer))).join("");

function pricingSummary() {
  const month = money(PRO_PRICES.month);
  const year = money(PRO_PRICES.year);
  return [
    tag("h3", "Free"),
    list(["landingPlanFree1", "landingPlanFree2", "landingPlanFree3", "landingPlanFree4"].map((key) => escapeHtml(text(key)))),
    tag("h3", "Pro"),
    tag("p", escapeHtml(`${month} ${text("proPerMonth")}, ${text("landingPlanYearly", { price: year, percent: yearlySaving() })}, ${text("landingPlanLifetime", { price: money(PLAN_PRICES.pro.lifetime) })}.`)),
    list([
      escapeHtml(text("landingPlanPro1")),
      escapeHtml(text("landingPlanPro2", { count: SERVERS_PER_SUBSCRIPTION })),
      escapeHtml(text("landingPlanPro3")),
      escapeHtml(text("landingPlanPro4", { days: TRIAL_DAYS })),
    ]),
    tag("h3", escapeHtml(text("tierBranding"))),
    tag(
      "p",
      escapeHtml(
        `${money(PLAN_PRICES.branding.month)} ${text("proPerMonth")}, ${text("landingPlanYearly", { price: money(PLAN_PRICES.branding.year), percent: yearlySaving(PLAN_PRICES.branding) })}, ${text("landingPlanLifetime", { price: money(PLAN_PRICES.branding.lifetime) })}.`,
      ),
    ),
    list(["landingPlanBrand1", "landingPlanBrand2", "landingPlanBrand3"].map((key) => escapeHtml(text(key)))),
  ].join("");
}

function landing() {
  return [
    tag("h1", escapeHtml(`${SITE_NAME}: ${text("landingLead")}`)),
    tag("p", escapeHtml(text("landingTagline"))),
    tag("p", `${link("/guide", text("landingOpenGuide"))} · ${link("/pro", text("landingNavPricing"))} · ${link("/status", "Status")} · ${link("/changelog", "Changelog")}`),
    list(PROMISES.map((key) => `${tag("strong", escapeHtml(text(`${key}_title`)))}: ${escapeHtml(text(`${key}_text`))}`)),
    tag("h2", escapeHtml(text("landingFeaturesTitle"))),
    tag("p", escapeHtml(text("landingFeaturesIntro"))),
    list(FEATURES.map(([key, topic]) => `${link(`/guide?topic=${topic}`, text(`${key}_title`))}: ${escapeHtml(text(`${key}_text`))}`)),
    tag("p", `${link("/features", text("featuresSeeAll"))}: ${FEATURE_PAGES.map((page) => link(featurePath(page), page.name)).join(", ")}`),
    // What server owners say (testimonials.js): nothing while there are none.
    TESTIMONIALS.length
      ? tag("h2", escapeHtml(text("landingVoicesTitle"))) +
        TESTIMONIALS.map((entry) => tag("blockquote", `${tag("p", escapeHtml(entry.quote))}${tag("cite", escapeHtml(`${entry.name}, ${entry.role}, ${entry.server}`))}`)).join("")
      : "",
    tag("h2", escapeHtml(text("landingStepsTitle"))),
    list(STEPS.map((key) => `${tag("strong", escapeHtml(text(`${key}_title`)))}: ${escapeHtml(text(`${key}_text`))}`), true),
    tag("h2", escapeHtml(text("landingPricingTitle"))),
    tag("p", escapeHtml(text("landingPricingIntro"))),
    pricingSummary(),
    tag("p", link("/pro", text("proCompareTitle"))),
    tag("h2", escapeHtml(text("landingFaqTitle"))),
    faqHtml(faqPairs(LANDING_FAQ)),
    tag("p", `${link("/partners", "Partners")} · ${link("/terms", text("landingTerms"))} · ${link("/privacy", text("landingPrivacy"))}`),
  ].join("");
}

function pro() {
  const rows = LIMIT_KEYS.map((key) => [PLAN_LIMITS[key].label, PLAN_LIMITS[key].free.toLocaleString("en-US"), PLAN_LIMITS[key].pro.toLocaleString("en-US")]);
  return [
    tag("h1", escapeHtml(text("proTitle"))),
    tag("p", escapeHtml(text("proIntro"))),
    pricingSummary(),
    tag("h2", escapeHtml(text("proCompareTitle"))),
    tag("p", escapeHtml(text("proCompareIntro"))),
    table({ head: ["", "Free", "Pro"], rows }),
    tag("h2", escapeHtml(text("proHowTitle"))),
    faqHtml(faqPairs(PRO_FAQ)),
    tag("p", `${link("/guide?topic=plans", text("landingOpenGuide"))} · ${link("/terms", text("landingTerms"))}`),
  ].join("");
}

const topicLink = (section) => link(`/guide?topic=${section.id}`, section.command ?? section.title);

function guideHome() {
  return [
    tag("h1", `${SITE_NAME} Guide`),
    ...GUIDE.map((part) => tag("h2", link(`/guide?part=${part.id}`, part.part)) + tag("p", inline(part.about)) + list(part.sections.map(topicLink))),
  ].join("");
}

function guidePart(part) {
  return [
    tag("p", link("/guide", "Guide")),
    tag("h1", escapeHtml(part.part)),
    tag("p", inline(part.about)),
    list(part.sections.map((section) => `${topicLink(section)}: ${inline(section.summary)}`)),
  ].join("");
}

function guideTopic({ section, part }) {
  const out = [
    tag("p", `${link("/guide", "Guide")} › ${link(`/guide?part=${part.id}`, part.part)}`),
    tag("h1", escapeHtml(section.command ?? section.title)),
    tag("p", inline(section.summary)),
  ];
  if (section.who) {
    out.push(tag("p", `${tag("strong", "Who:")} ${inline(section.who)}`));
  }
  if (section.native) {
    out.push(tag("p", inline(section.native)));
  }
  if (section.steps) {
    out.push(list(section.steps.map(inline), true));
  }
  if (section.usages) {
    for (const usage of section.usages) {
      out.push(tag("h2", tag("code", escapeHtml(usage.usage))), tag("p", inline(usage.what)));
      if (usage.options?.length) {
        out.push(list(usage.options.map(([name, what]) => `${tag("code", escapeHtml(name))}: ${inline(what)}`)));
      }
    }
  }
  if (section.commands) {
    out.push(tag("h2", "Commands"), list(section.commands.map(([name, what]) => `${tag("code", escapeHtml(name))}: ${inline(what)}`)));
  }
  if (section.table) {
    out.push(table(section.table));
  }
  if (section.legend) {
    out.push(table(section.legend));
  }
  if (section.example) {
    out.push(tag("h2", "Examples"), list(section.example.map((line) => tag("code", escapeHtml(line)))));
  }
  if (section.tips) {
    out.push(tag("h2", "Good to know"), list(section.tips.map(inline)));
  }
  return out.join("");
}

function guide(search) {
  const query = new URLSearchParams(search);
  const topics = new Map(GUIDE.flatMap((part) => part.sections.map((section) => [section.id, { section, part }])));
  const topic = topics.get(query.get("topic"));
  if (topic) {
    return guideTopic(topic);
  }
  const part = GUIDE.find((entry) => entry.id === (query.get("part") ?? query.get("topic")));
  return part ? guidePart(part) : guideHome();
}

function changelog() {
  return [
    tag("h1", `${SITE_NAME} changelog`),
    ...CHANGELOG.map(
      (release) =>
        tag("h2", escapeHtml(`v${release.version} (${release.date})`), ` id="v${escapeHtml(release.version)}"`) +
        release.changes.map((group) => tag("h3", escapeHtml(group.title)) + list(group.items.map(inline))).join(""),
    ),
  ].join("");
}

function partners() {
  return [
    tag("h1", `${SITE_NAME} partners`),
    list(PARTNERS.map((partner) => `${tag("strong", escapeHtml(partner.name))}${partner.by ? ` by ${escapeHtml(partner.by)}` : ""}: ${partner.links.map(({ kind, url }) => link(url, kind)).join(", ")}`)),
    tag("p", link("/", SITE_NAME)),
  ].join("");
}

function status() {
  return [
    tag("h1", `${SITE_NAME} status`),
    tag("p", "Live bot status, ping and uptime for each of the last 30 days, with past incidents and what caused them."),
    tag("p", `${link("/", SITE_NAME)} · ${link("/changelog", "Changelog")}`),
  ].join("");
}

// /news: what the page is for (the posts themselves are read from the database by the page).
function news() {
  return [
    tag("h1", `${SITE_NAME} news`),
    tag("p", "New features, changes and announcements from the Rabble team, newest first. Every release is also listed in the changelog."),
    tag("p", `${link("/", SITE_NAME)} · ${link("/changelog", "Changelog")} · ${link("/status", "Status")}`),
  ].join("");
}

// /features: every feature page, with what it covers.
function features() {
  return [
    tag("h1", `${SITE_NAME} features`),
    tag("p", "Everything here is free. Pick a feature to see what it does and how to set it up."),
    list(FEATURE_PAGES.map((page) => `${link(featurePath(page), page.name)}: ${escapeHtml(page.description)}`)),
    tag("p", `${link("/", SITE_NAME)} · ${link("/guide", "Guide")} · ${link("/pro", "Pricing")}`),
  ].join("");
}

// /features/<slug>: one feature in full, with links to its Guide topics.
function feature(page) {
  return [
    tag("p", `${link("/features", "Features")} › ${escapeHtml(page.name)}`),
    tag("h1", escapeHtml(page.title)),
    tag("p", inline(page.intro)),
    tag("h2", "What you get"),
    list(page.points.map(([title, body]) => `${tag("strong", escapeHtml(title))}: ${inline(body)}`)),
    tag("h2", "How to set it up"),
    list(page.steps.map(inline), true),
    tag("h2", "Questions"),
    page.faq.map(([question, answer]) => tag("h3", escapeHtml(question)) + tag("p", inline(answer))).join(""),
    tag("h2", "In the Guide"),
    list(page.guide.map(([id, title]) => link(`/guide?topic=${encodeURIComponent(id)}`, title))),
    tag("h2", "More features"),
    list(FEATURE_PAGES.filter((other) => other !== page).map((other) => link(featurePath(other), other.name))),
    tag("p", `${link("/invite", `Add ${SITE_NAME} to your server`)} · ${link("/", SITE_NAME)}`),
  ].join("");
}

// The page text for a public address (`meta` from pageMeta), or "" for pages
// behind a login, which have nothing to say to a visitor.
export function pageBody(meta, search = "") {
  if (!meta.index || meta.path === null) {
    return "";
  }
  const path = meta.path.split("?")[0];
  const body =
    path === "/"
      ? landing()
      : path === "/pro"
        ? pro()
        : path === "/guide"
          ? guide(meta.path.includes("?") ? meta.path.slice(meta.path.indexOf("?")) : search)
          : path === "/changelog"
            ? changelog()
            : path === "/partners"
              ? partners()
              : path === "/status"
                ? status()
                : path === "/news"
                  ? news()
                : path === "/features"
                  ? features()
                  : meta.feature
                    ? feature(featurePage(meta.feature))
                    : "";
  return body ? `<div class="prerender">${body}</div>` : "";
}
