// Discord's own message search (Guild#searchMessages), used for two things:
//
//   activityOf   how many messages a member has sent in the server and when
//                the last one was, for /userinfo
//   recentFrom   a member's newest messages in every channel, for
//                /purge everywhere
//
// The bot needs Read Message History. Discord indexes a server's messages the
// first time it is searched, and until that is done nothing can be found.

import { DiscordjsErrorCodes, MessageSearchSortMode, SnowflakeUtil } from "discord.js";

// Discord gives at most this many results per request.
export const SEARCH_PAGE = 25;
// And looks no further than this far into the results.
const MAX_OFFSET = 9975;

const ACTIVITY_TIMEOUT_MS = 1500;
const ACTIVITY_CACHE_MS = 5 * 60_000;
const ACTIVITY_CACHE_SIZE = 500;
const FIND_TIMEOUT_MS = 20_000;

const isIndexing = (error) => error?.code === DiscordjsErrorCodes.SearchIndexNotYetAvailable;
export const isSearchTimeout = (error) => error?.name === "AbortError" || error?.name === "TimeoutError";

// Options: now (the clock, for tests).
export function createMessageSearch({ now = Date.now } = {}) {
  // "guild:user" → { at, activity }, so asking about the same member again
  // within a few minutes doesn't search again.
  const remembered = new Map();

  // { total, lastAt } for the member's messages, or null when it can't be
  // found out quickly (no permission, still indexing, Discord is slow).
  async function activityOf(guild, userId) {
    if (typeof guild?.searchMessages !== "function") {
      return null;
    }
    const key = `${guild.id}:${userId}`;
    const known = remembered.get(key);
    if (known && now() - known.at < ACTIVITY_CACHE_MS) {
      return known.activity;
    }
    let activity = null;
    try {
      const found = await guild.searchMessages({
        authorIds: [userId],
        includeNsfw: true,
        sortBy: MessageSearchSortMode.Timestamp,
        sortOrder: "desc",
        limit: 1,
        cache: false,
        retryIfIndexNotYetAvailable: false,
        signal: AbortSignal.timeout(ACTIVITY_TIMEOUT_MS),
      });
      activity = { total: found.totalResults ?? 0, lastAt: found.messages.first()?.createdTimestamp ?? null };
    } catch {
      return null;
    }
    if (remembered.size >= ACTIVITY_CACHE_SIZE) {
      remembered.delete(remembered.keys().next().value);
    }
    remembered.set(key, { at: now(), activity });
    return activity;
  }

  // Up to `amount` of the member's messages sent after `newerThan` (a time in
  // ms), newest first, pinned ones left out. Returns { messages, indexing };
  // `indexing` means Discord hasn't finished indexing the server yet.
  async function recentFrom(guild, userId, { amount, newerThan, timeoutMs = FIND_TIMEOUT_MS }) {
    const signal = AbortSignal.timeout(timeoutMs);
    const minId = SnowflakeUtil.generate({ timestamp: newerThan }).toString();
    const found = new Map();
    for (let offset = 0; found.size < amount && offset <= MAX_OFFSET; offset += SEARCH_PAGE) {
      let page;
      try {
        page = await guild.searchMessages({
          authorIds: [userId],
          minId,
          pinned: false,
          includeNsfw: true,
          sortBy: MessageSearchSortMode.Timestamp,
          sortOrder: "desc",
          limit: SEARCH_PAGE,
          offset,
          cache: false,
          retryIfIndexNotYetAvailable: false,
          signal,
        });
      } catch (error) {
        if (isIndexing(error)) {
          return { messages: [], indexing: true };
        }
        throw error;
      }
      if (page.messages.size === 0) {
        break;
      }
      for (const message of page.messages.values()) {
        found.set(message.id, message);
      }
    }
    return { messages: [...found.values()].slice(0, amount), indexing: false };
  }

  return { activityOf, recentFrom };
}
