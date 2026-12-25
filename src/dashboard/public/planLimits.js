// What a server can have on each plan: the free plan every server starts on,
// and Pro. Shared by the bot, the dashboard API and the dashboard page, so
// every check and every counter reads the same numbers.
//
// Safety stays free: automod, raid protection, anti-nuke, moderation, cases,
// logs and transcripts work the same on both plans. Only how much of a thing a
// server can keep changes.
//
// A server that already has more than its plan allows (it had more before
// these limits, or Pro ended) keeps everything it has, and it all keeps
// working. It just can't add more until it's back under the limit
// (exceedsLimit below). Nothing is ever deleted because of a plan.
//
// `kept` (the fifth value of each line) is never below what the bot allowed
// before, so the code that reads saved lists (the normalize* functions) can
// trim to ceilingFor(key) without cutting anything a server already saved.
//
// Grandfathered servers: on 3.62.0 some free limits went down (and Pro's went
// up). A server that had more than a new free limit on the day of that update
// keeps the free limits from before it, for good (`legacy`, the last value of
// a line; plans/plans.js limitPlanOf). LEGACY_PLAN is only ever a name for
// which limits apply: a server's plan is still free or Pro.

export const Plan = Object.freeze({ FREE: "free", PRO: "pro" });
export const PLANS = Object.freeze(Object.values(Plan));
export const LEGACY_PLAN = "legacy";

// `kept`: the most saved lists are trimmed to when read, never below what an
// earlier version allowed, so lowering a limit never cuts what a server saved.
// `legacy`: the free limit before 3.62.0, where it was higher than today's.
const limit = (free, pro, label, group, kept = pro, legacy = free) => Object.freeze({ free, pro, label, group, kept: Math.max(kept, pro, legacy), legacy: Math.max(legacy, free) });

export const LimitGroup = Object.freeze({
  COMMUNITY: "Community",
  TICKETS: "Tickets and staff",
  MODERATION: "Moderation",
  MUSIC: "Music",
  HISTORY: "History",
});

// Each limit: the free and Pro value, and how the Guide names it.
export const PLAN_LIMITS = Object.freeze({
  feeds: limit(3, 25, "Feeds", LimitGroup.COMMUNITY, 50, 10),
  formFeeds: limit(10, 20, "Form feeds", LimitGroup.COMMUNITY, 25),
  tags: limit(15, 100, "Tags (saved answers)", LimitGroup.COMMUNITY, 100, 25),
  autoResponders: limit(10, 100, "Auto-responders", LimitGroup.COMMUNITY, 100, 25),
  scheduledMessages: limit(5, 100, "Scheduled messages", LimitGroup.COMMUNITY, 100, 25),
  rolePanels: limit(3, 15, "Role panels", LimitGroup.COMMUNITY, 25, 5),
  autoroles: limit(5, 10, "Autoroles (for members, and for bots)", LimitGroup.COMMUNITY, 20),
  colorRoles: limit(25, 100, "Color roles", LimitGroup.COMMUNITY, 100),
  levelRewards: limit(5, 50, "Level rewards", LimitGroup.COMMUNITY, 50, 10),
  statCounters: limit(2, 15, "Stat counters", LimitGroup.COMMUNITY, 15, 5),
  quotes: limit(1_000, 2_000, "Saved quotes", LimitGroup.COMMUNITY, 10_000),
  polls: limit(3, 15, "Open polls", LimitGroup.COMMUNITY, 15, 5),
  calendars: limit(1, 5, "Event calendars", LimitGroup.COMMUNITY, 5),
  calendarEvents: limit(15, 60, "Upcoming events", LimitGroup.COMMUNITY, 100),
  remindersPerMember: limit(5, 10, "Reminders per member", LimitGroup.COMMUNITY, 25),
  ticketPanels: limit(2, 15, "Ticket panels", LimitGroup.TICKETS, 20, 5),
  ticketCategories: limit(10, 20, "Ticket categories per panel", LimitGroup.TICKETS, 25),
  autoCloseHours: limit(14 * 24, 30 * 24, "Ticket auto-close (hours)", LimitGroup.TICKETS, 30 * 24),
  aiPanels: limit(5, 10, "AI assistant panels", LimitGroup.TICKETS, 20),
  aiArticles: limit(50, 100, "AI knowledge articles", LimitGroup.TICKETS, 250),
  aiRequests: limit(200, 500, "AI requests a month", LimitGroup.TICKETS, 5_000),
  dashboardRoles: limit(5, 10, "Dashboard roles", LimitGroup.TICKETS, 25),
  aiAccessRoles: limit(5, 10, "Staff assist access roles", LimitGroup.TICKETS, 25),
  bannedWords: limit(50, 250, "Banned words", LimitGroup.MODERATION, 250),
  allowedDomains: limit(50, 100, "Allowed link domains", LimitGroup.MODERATION, 200),
  exemptChannels: limit(25, 50, "Automod exempt channels", LimitGroup.MODERATION, 100),
  exemptRoles: limit(25, 50, "Automod exempt roles", LimitGroup.MODERATION, 100),
  purgeMessages: limit(100, 200, "Messages per /purge", LimitGroup.MODERATION, 500),
  massBan: limit(50, 100, "Accounts per /massban", LimitGroup.MODERATION, 200),
  musicQueue: limit(500, 1_000, "Music queue (songs)", LimitGroup.MUSIC, 1_000),
  playlists: limit(5, 10, "Playlists per person", LimitGroup.MUSIC, 25),
  playlistSongs: limit(100, 200, "Songs per playlist", LimitGroup.MUSIC, 250),
  // Stays 90 on Pro: the 90-day leaderboard needs it.
  leaderboardDays: limit(30, 90, "Leaderboard history (days)", LimitGroup.HISTORY, 90),
  reportDays: limit(30, 60, "Message report history (days)", LimitGroup.HISTORY, 90),
});

export const LIMIT_KEYS = Object.freeze(Object.keys(PLAN_LIMITS));

// How many servers one subscription covers (plans/subscriptions.js gives a
// subscription from before 3.62.0 the three it had).
export const SERVERS_PER_PLAN = 2;

// What Pro costs, in the currency's smallest unit (cents), shown on the
// landing page and on the Pro page when Stripe's own prices can't be read.
// Keep these the same as the prices in the Stripe Dashboard: Checkout always
// charges Stripe's.
export const PRO_PRICES = Object.freeze({
  month: Object.freeze({ amount: 499, currency: "usd" }),
  year: Object.freeze({ amount: 4999, currency: "usd" }),
});

// What a subscription is for: Pro, or Pro with custom branding (the server's
// own bot: its name, picture and profile on everything Rabble does).
export const Tier = Object.freeze({ PRO: "pro", BRANDING: "branding" });
export const TIERS = Object.freeze(Object.values(Tier));
export const normalizeTier = (value) => (value === Tier.BRANDING ? Tier.BRANDING : Tier.PRO);
// "lifetime" is paid once and never renews.
export const LIFETIME = "lifetime";
export const BUY_PERIODS = Object.freeze(["month", "year", LIFETIME]);

// Every price, per tier and period (same rule as PRO_PRICES: keep them the
// same as the prices in the Stripe Dashboard). A year costs ten months.
const usd = (amount) => Object.freeze({ amount, currency: "usd" });
export const PLAN_PRICES = Object.freeze({
  [Tier.PRO]: Object.freeze({ month: PRO_PRICES.month, year: PRO_PRICES.year, [LIFETIME]: usd(19900) }),
  [Tier.BRANDING]: Object.freeze({ month: usd(999), year: usd(9999), [LIFETIME]: usd(39900) }),
});

export const isPlan = (value) => PLANS.includes(value);
export const normalizePlan = (value) => (value === Plan.PRO ? Plan.PRO : Plan.FREE);

// One limit on a plan. Unknown plans count as free.
export function limitFor(plan, key) {
  const entry = PLAN_LIMITS[key];
  if (!entry) {
    throw new Error(`Unknown plan limit "${key}"`);
  }
  if (plan === LEGACY_PLAN) {
    return entry.legacy;
  }
  return normalizePlan(plan) === Plan.PRO ? entry.pro : entry.free;
}

// Every limit on a plan, { feeds: 10, tags: 25, ... }.
export const limitsFor = (plan) => Object.fromEntries(LIMIT_KEYS.map((key) => [key, limitFor(plan, key)]));

// What saved lists are trimmed to when read: at least what any plan allows.
export function ceilingFor(key) {
  const entry = PLAN_LIMITS[key];
  if (!entry) {
    throw new Error(`Unknown plan limit "${key}"`);
  }
  return entry.kept;
}

// Whether a new count (or value) is refused: it's over the plan's limit AND
// bigger than what the server already had. So a server over its limit can keep
// what it has and remove things, but not add more.
export const exceedsLimit = (next, limit, previous = 0) => next > limit && next > previous;

// Whether Pro would allow more than this plan does.
export const proRaises = (plan, key) => normalizePlan(plan) !== Plan.PRO && PLAN_LIMITS[key].pro > limitFor(plan, key);

// The limits that went down for free servers on 3.62.0: { key: [before, now] }.
export const LOWERED_LIMITS = Object.freeze(Object.fromEntries(Object.entries(PLAN_LIMITS).filter(([, entry]) => entry.legacy > entry.free).map(([key, entry]) => [key, Object.freeze([entry.legacy, entry.free])])));
