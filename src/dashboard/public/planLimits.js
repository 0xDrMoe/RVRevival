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
// `pro` is never below what the bot allowed before plans existed, so the
// code that reads saved lists (the normalize* functions) can trim to
// ceilingFor(key) without cutting anything a server already saved.

export const Plan = Object.freeze({ FREE: "free", PRO: "pro" });
export const PLANS = Object.freeze(Object.values(Plan));

const limit = (free, pro, label, group) => Object.freeze({ free, pro, label, group });

export const LimitGroup = Object.freeze({
  COMMUNITY: "Community",
  TICKETS: "Tickets and staff",
  MODERATION: "Moderation",
  MUSIC: "Music",
  HISTORY: "History",
});

// Each limit: the free and Pro value, and how the Guide names it.
export const PLAN_LIMITS = Object.freeze({
  feeds: limit(10, 50, "Feeds", LimitGroup.COMMUNITY),
  formFeeds: limit(10, 25, "Form feeds", LimitGroup.COMMUNITY),
  tags: limit(25, 100, "Tags (saved answers)", LimitGroup.COMMUNITY),
  autoResponders: limit(25, 100, "Auto-responders", LimitGroup.COMMUNITY),
  scheduledMessages: limit(25, 100, "Scheduled messages", LimitGroup.COMMUNITY),
  rolePanels: limit(5, 25, "Role panels", LimitGroup.COMMUNITY),
  autoroles: limit(5, 20, "Autoroles (for members, and for bots)", LimitGroup.COMMUNITY),
  colorRoles: limit(25, 100, "Color roles", LimitGroup.COMMUNITY),
  levelRewards: limit(10, 50, "Level rewards", LimitGroup.COMMUNITY),
  statCounters: limit(5, 15, "Stat counters", LimitGroup.COMMUNITY),
  quotes: limit(1_000, 10_000, "Saved quotes", LimitGroup.COMMUNITY),
  remindersPerMember: limit(5, 25, "Reminders per member", LimitGroup.COMMUNITY),
  ticketPanels: limit(5, 20, "Ticket panels", LimitGroup.TICKETS),
  ticketCategories: limit(10, 25, "Ticket categories per panel", LimitGroup.TICKETS),
  autoCloseHours: limit(14 * 24, 30 * 24, "Ticket auto-close (hours)", LimitGroup.TICKETS),
  aiPanels: limit(5, 20, "AI assistant panels", LimitGroup.TICKETS),
  aiArticles: limit(50, 250, "AI knowledge articles", LimitGroup.TICKETS),
  dashboardRoles: limit(5, 25, "Dashboard roles", LimitGroup.TICKETS),
  aiAccessRoles: limit(5, 25, "Staff assist access roles", LimitGroup.TICKETS),
  bannedWords: limit(50, 250, "Banned words", LimitGroup.MODERATION),
  allowedDomains: limit(50, 200, "Allowed link domains", LimitGroup.MODERATION),
  exemptChannels: limit(25, 100, "Automod exempt channels", LimitGroup.MODERATION),
  exemptRoles: limit(25, 100, "Automod exempt roles", LimitGroup.MODERATION),
  purgeMessages: limit(100, 500, "Messages per /purge", LimitGroup.MODERATION),
  massBan: limit(50, 200, "Accounts per /massban", LimitGroup.MODERATION),
  musicQueue: limit(500, 1_000, "Music queue (songs)", LimitGroup.MUSIC),
  playlists: limit(5, 25, "Playlists per person", LimitGroup.MUSIC),
  playlistSongs: limit(100, 250, "Songs per playlist", LimitGroup.MUSIC),
  leaderboardDays: limit(30, 90, "Leaderboard history (days)", LimitGroup.HISTORY),
  reportDays: limit(30, 90, "Message report history (days)", LimitGroup.HISTORY),
});

export const LIMIT_KEYS = Object.freeze(Object.keys(PLAN_LIMITS));

export const isPlan = (value) => PLANS.includes(value);
export const normalizePlan = (value) => (value === Plan.PRO ? Plan.PRO : Plan.FREE);

// One limit on a plan. Unknown plans count as free.
export function limitFor(plan, key) {
  const entry = PLAN_LIMITS[key];
  if (!entry) {
    throw new Error(`Unknown plan limit "${key}"`);
  }
  return normalizePlan(plan) === Plan.PRO ? entry.pro : entry.free;
}

// Every limit on a plan, { feeds: 10, tags: 25, ... }.
export const limitsFor = (plan) => Object.fromEntries(LIMIT_KEYS.map((key) => [key, limitFor(plan, key)]));

// The most any plan allows: what saved lists are trimmed to when read.
export const ceilingFor = (key) => limitFor(Plan.PRO, key);

// Whether a new count (or value) is refused: it's over the plan's limit AND
// bigger than what the server already had. So a server over its limit can keep
// what it has and remove things, but not add more.
export const exceedsLimit = (next, limit, previous = 0) => next > limit && next > previous;

// Whether Pro would allow more than this plan does.
export const proRaises = (plan, key) => normalizePlan(plan) !== Plan.PRO && PLAN_LIMITS[key].pro > PLAN_LIMITS[key].free;
