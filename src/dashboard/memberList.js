// The Members page's list: reads the filters from the address, then filters,
// sorts and pages a server's member list (from discordApi.memberList) or the
// people who left (from MemberEventStore.listLeft). Pure functions, so they are
// easy to test and cheap to run on every page turn.

const DAY_MS = 24 * 60 * 60 * 1000;
const DISCORD_ID = /^\d{17,20}$/;
const DISCORD_EPOCH = 1420070400000n;

export const MEMBER_SHOWS = ["all", "people", "bots", "left"];
// Joined in the last day, week, month or three months, or over a year ago.
export const MEMBER_JOINED = { "1d": 1, "7d": 7, "30d": 30, "90d": 90, "1y+": -365 };
export const MEMBER_FLAGS = ["cases", "warnings", "timedout", "newaccount", "boosting", "pending", "noroles"];
export const MEMBER_SORTS = [
  "joined-desc",
  "joined-asc",
  "name-asc",
  "name-desc",
  "created-desc",
  "created-asc",
  "roles-desc",
  "roles-asc",
  "cases-desc",
  "cases-asc",
  "voice-desc",
  "voice-asc",
];
export const LEFT_SORTS = ["left-desc", "left-asc", "created-desc", "created-asc", "cases-desc", "cases-asc", "voice-desc", "voice-asc"];
// Flags that make sense for people who left (the rest need them in the server).
const LEFT_FLAGS = new Set(["cases", "warnings", "newaccount"]);
export const MEMBER_PAGE_SIZES = [25, 50, 100];
export const MAX_LIST_QUERY = 32;
// Accounts younger than this count as new, like the server log's join message.
export const NEW_ACCOUNT_DAYS = 7;

const idCreatedAt = (id) => Number((BigInt(id) >> 22n) + DISCORD_EPOCH);
const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

// The list options from a request's query string. Anything unknown falls back
// to the default, so an old or hand-edited link still shows something.
export function parseListQuery(query = {}) {
  const show = pick(query.show, MEMBER_SHOWS, "all");
  const left = show === "left";
  const text = typeof query.q === "string" ? query.q.trim().slice(0, MAX_LIST_QUERY) : "";
  const role = typeof query.role === "string" && (query.role === "none" || DISCORD_ID.test(query.role)) ? query.role : null;
  const flags = [...new Set(String(query.flags ?? "").split(","))].filter(
    (flag) => MEMBER_FLAGS.includes(flag) && (!left || LEFT_FLAGS.has(flag)),
  );
  const size = Number(query.size);
  const page = Number.parseInt(query.page ?? "", 10);
  return {
    show,
    q: text,
    role: left ? null : role,
    joined: left ? null : (Object.hasOwn(MEMBER_JOINED, query.joined) ? query.joined : null),
    flags,
    sort: left ? pick(query.sort, LEFT_SORTS, "left-desc") : pick(query.sort, MEMBER_SORTS, "joined-desc"),
    size: MEMBER_PAGE_SIZES.includes(size) ? size : MEMBER_PAGE_SIZES[0],
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

// Whether a member or a person who left matches the text: part of a name, or their exact ID.
function matchesText(entry, text) {
  if (!text) {
    return true;
  }
  if (DISCORD_ID.test(text)) {
    return entry.id === text;
  }
  const lower = text.toLowerCase();
  return [entry.displayName, entry.username].some((name) => typeof name === "string" && name.toLowerCase().includes(lower));
}

function matchesFlags(entry, flags, counts, now) {
  return flags.every((flag) => {
    switch (flag) {
      case "cases":
        return (counts?.total ?? 0) > 0;
      case "warnings":
        return (counts?.warns ?? 0) > 0;
      case "timedout":
        return entry.timedOutUntil !== null && entry.timedOutUntil > now;
      case "newaccount":
        return now - idCreatedAt(entry.id) < NEW_ACCOUNT_DAYS * DAY_MS;
      case "boosting":
        return entry.boostingSince !== null;
      case "pending":
        return entry.pending === true;
      case "noroles":
        return entry.roles.length === 0;
      default:
        return true;
    }
  });
}

function matchesJoined(entry, joined, now) {
  if (!joined) {
    return true;
  }
  if (entry.joinedAt === null) {
    return false;
  }
  const days = MEMBER_JOINED[joined];
  return days > 0 ? now - entry.joinedAt <= days * DAY_MS : now - entry.joinedAt >= -days * DAY_MS;
}

// Missing dates sort last whichever way the list is sorted.
const byNumber = (key, direction) => (a, b) => {
  const x = a[key];
  const y = b[key];
  if (x === null || x === undefined) {
    return y === null || y === undefined ? 0 : 1;
  }
  if (y === null || y === undefined) {
    return -1;
  }
  return (x - y) * direction;
};

const byName = (a, b) => collator.compare(a.displayName ?? "", b.displayName ?? "") || collator.compare(a.id, b.id);

// By highest role (its place in the server's role list), then by how many
// roles someone has. People with no roles count as the lowest.
const byRoles = (direction) => (a, b) =>
  (a.topRole - b.topRole) * direction || (a.roles.length - b.roles.length) * direction || byName(a, b);

function sorter(sort) {
  switch (sort) {
    case "joined-asc":
      return byNumber("joinedAt", 1);
    case "name-asc":
      return byName;
    case "name-desc":
      return (a, b) => collator.compare(b.displayName ?? "", a.displayName ?? "") || collator.compare(a.id, b.id);
    case "created-desc":
      return byNumber("createdAt", -1);
    case "created-asc":
      return byNumber("createdAt", 1);
    case "roles-desc":
      return byRoles(-1);
    case "roles-asc":
      return byRoles(1);
    case "cases-desc":
      return (a, b) => b.cases - a.cases || b.warns - a.warns || byNumber("joinedAt", -1)(a, b);
    case "cases-asc":
      return (a, b) => a.cases - b.cases || a.warns - b.warns || byNumber("joinedAt", -1)(a, b);
    // Most (or least) time in voice channels; ties by name, so the order is steady.
    case "voice-desc":
      return (a, b) => b.voiceMs - a.voiceMs || byName(a, b);
    case "voice-asc":
      return (a, b) => a.voiceMs - b.voiceMs || byName(a, b);
    case "left-desc":
      return byNumber("leftAt", -1);
    case "left-asc":
      return byNumber("leftAt", 1);
    default:
      return byNumber("joinedAt", -1);
  }
}

// One page of the list. `members` is the slimmed member list; `left` the
// people who left ([{ userId, leftAt }]); `caseCounts` a Map of user ID ->
// { total, warns }; `rolePositions` a Map of role ID -> position, for sorting
// by roles; `voiceTimes` a Map of user ID -> milliseconds in voice channels
// (voice/voiceTimeStore.js totals). Returns { entries, total, page, pages } where page is clamped to
// the last page.
export function listMembers({
  members = [],
  left = [],
  caseCounts = new Map(),
  rolePositions = new Map(),
  voiceTimes = new Map(),
  options,
  now = Date.now(),
}) {
  const byRoleSort = options.sort.startsWith("roles-");
  const decorate = (entry) => {
    const counts = caseCounts.get(entry.id);
    const decorated = { ...entry, createdAt: idCreatedAt(entry.id), cases: counts?.total ?? 0, warns: counts?.warns ?? 0, voiceMs: voiceTimes.get(entry.id) ?? 0 };
    if (byRoleSort) {
      decorated.topRole = (entry.roles ?? []).reduce((top, id) => Math.max(top, rolePositions.get(id) ?? 0), -1);
    }
    return decorated;
  };
  let found;
  if (options.show === "left") {
    const inServer = new Set(members.map((member) => member.id));
    found = left
      .filter((entry) => !inServer.has(entry.userId))
      .map((entry) => ({ id: entry.userId, leftAt: entry.leftAt }))
      .filter((entry) => matchesText(entry, options.q) && matchesFlags(entry, options.flags, caseCounts.get(entry.id), now))
      .map(decorate);
  } else {
    found = members
      .filter(
        (member) =>
          (options.show === "all" || (options.show === "bots") === member.bot) &&
          matchesText(member, options.q) &&
          (options.role === null ||
            (options.role === "none" ? member.roles.length === 0 : member.roles.includes(options.role))) &&
          matchesJoined(member, options.joined, now) &&
          matchesFlags(member, options.flags, caseCounts.get(member.id), now),
      )
      .map(decorate);
  }
  found.sort(sorter(options.sort));
  const pages = Math.max(1, Math.ceil(found.length / options.size));
  const page = Math.min(options.page, pages);
  return { entries: found.slice((page - 1) * options.size, page * options.size), total: found.length, page, pages };
}

// Numbers for the tiles above the list, over the whole server.
export function memberSummary({ members = [], left = [], caseCounts = new Map(), now = Date.now() }) {
  const inServer = new Set(members.map((member) => member.id));
  let bots = 0;
  let joinedWeek = 0;
  let withCases = 0;
  for (const member of members) {
    if (member.bot) {
      bots += 1;
    }
    if (member.joinedAt !== null && now - member.joinedAt <= 7 * DAY_MS) {
      joinedWeek += 1;
    }
    if (caseCounts.has(member.id)) {
      withCases += 1;
    }
  }
  return {
    members: members.length,
    people: members.length - bots,
    bots,
    joinedWeek,
    withCases,
    left: left.filter((entry) => !inServer.has(entry.userId)).length,
    leftWeek: left.filter((entry) => !inServer.has(entry.userId) && now - entry.leftAt <= 7 * DAY_MS).length,
  };
}
