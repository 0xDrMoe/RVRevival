import { Collection, DiscordjsErrorCodes, MessageSearchSortMode, SnowflakeUtil } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { createMessageSearch, isSearchTimeout, SEARCH_PAGE } from "../src/moderation/messageSearch.js";

const NOW = 1_700_000_000_000;
const USER = "700000000000000001";

const found = (messages, totalResults = messages.length) => ({ messages: new Collection(messages.map((message) => [message.id, message])), totalResults });
const guildWith = (searchMessages, id = "g1") => ({ id, searchMessages: vi.fn(searchMessages) });
// `count` messages, numbered from `from`.
const numbered = (from, count) => Array.from({ length: count }, (_, index) => ({ id: String(from + index) }));

describe("a member's activity", () => {
  it("asks Discord for one result and reads the total and the newest message", async () => {
    const guild = guildWith(async () => found([{ id: "9", createdTimestamp: NOW - 5000 }], 1234));
    const search = createMessageSearch({ now: () => NOW });
    expect(await search.activityOf(guild, USER)).toEqual({ total: 1234, lastAt: NOW - 5000 });
    expect(guild.searchMessages).toHaveBeenCalledWith(
      expect.objectContaining({ authorIds: [USER], limit: 1, includeNsfw: true, sortBy: MessageSearchSortMode.Timestamp, sortOrder: "desc", cache: false, retryIfIndexNotYetAvailable: false }),
    );
    expect(guild.searchMessages.mock.calls[0][0].signal).toBeInstanceOf(AbortSignal);
  });

  it("says a member who never wrote has no messages", async () => {
    const search = createMessageSearch({ now: () => NOW });
    expect(await search.activityOf(guildWith(async () => found([], 0)), USER)).toEqual({ total: 0, lastAt: null });
  });

  it("remembers the answer for a few minutes, per member and server", async () => {
    let time = NOW;
    const guild = guildWith(async () => found([{ id: "9", createdTimestamp: 1 }], 7));
    const search = createMessageSearch({ now: () => time });
    await search.activityOf(guild, USER);
    time += 4 * 60_000;
    await search.activityOf(guild, USER);
    expect(guild.searchMessages).toHaveBeenCalledTimes(1);
    await search.activityOf(guild, "700000000000000002");
    await search.activityOf({ ...guild, id: "g2" }, USER);
    expect(guild.searchMessages).toHaveBeenCalledTimes(3);
    time += 2 * 60_000;
    await search.activityOf(guild, USER);
    expect(guild.searchMessages).toHaveBeenCalledTimes(4);
  });

  it("gives nothing, and asks again next time, when Discord can't answer", async () => {
    const guild = guildWith(async () => Promise.reject(Object.assign(new Error("Missing Access"), { code: 50001 })));
    const search = createMessageSearch({ now: () => NOW });
    expect(await search.activityOf(guild, USER)).toBeNull();
    expect(await search.activityOf(guild, USER)).toBeNull();
    expect(guild.searchMessages).toHaveBeenCalledTimes(2);
    // A server object without search (an older discord.js, a test fake).
    expect(await search.activityOf({ id: "g" }, USER)).toBeNull();
    expect(await search.activityOf(null, USER)).toBeNull();
  });
});

describe("a member's recent messages", () => {
  it("reads page after page until it has enough, newest first", async () => {
    const guild = guildWith(async ({ offset }) => found(numbered(offset, SEARCH_PAGE), 500));
    const search = createMessageSearch({ now: () => NOW });
    const { messages, indexing } = await search.recentFrom(guild, USER, { amount: 60, newerThan: NOW - 1000 });
    expect(indexing).toBe(false);
    expect(messages.map((message) => message.id)).toEqual(numbered(0, 60).map((message) => message.id));
    expect(guild.searchMessages.mock.calls.map(([options]) => options.offset)).toEqual([0, 25, 50]);
    expect(guild.searchMessages.mock.calls[0][0]).toMatchObject({
      authorIds: [USER],
      pinned: false,
      includeNsfw: true,
      limit: SEARCH_PAGE,
      sortBy: MessageSearchSortMode.Timestamp,
      sortOrder: "desc",
      cache: false,
      retryIfIndexNotYetAvailable: false,
    });
    // Nothing older than asked for: the oldest ID Discord may return is from that moment.
    expect(SnowflakeUtil.timestampFrom(guild.searchMessages.mock.calls[0][0].minId)).toBe(NOW - 1000);
  });

  it("stops when there are no more results", async () => {
    const guild = guildWith(async ({ offset }) => found(offset === 0 ? numbered(0, 10) : []));
    const { messages } = await createMessageSearch().recentFrom(guild, USER, { amount: 100, newerThan: NOW });
    expect(messages).toHaveLength(10);
    expect(guild.searchMessages).toHaveBeenCalledTimes(2);
  });

  it("counts a message once when it shows up on two pages", async () => {
    // New messages push older ones onto the next page while the bot reads.
    const guild = guildWith(async ({ offset }) => found(offset === 0 ? numbered(0, 25) : offset === 25 ? numbered(20, 10) : []));
    const { messages } = await createMessageSearch().recentFrom(guild, USER, { amount: 100, newerThan: NOW });
    expect(messages).toHaveLength(30);
  });

  it("says when Discord is still indexing the server", async () => {
    const guild = guildWith(async () => Promise.reject(Object.assign(new Error("Index not yet available"), { code: DiscordjsErrorCodes.SearchIndexNotYetAvailable })));
    expect(await createMessageSearch().recentFrom(guild, USER, { amount: 10, newerThan: NOW })).toEqual({ messages: [], indexing: true });
  });

  it("passes any other failure on, and knows a timeout", async () => {
    const guild = guildWith(async () => Promise.reject(Object.assign(new Error("Missing Access"), { code: 50001 })));
    await expect(createMessageSearch().recentFrom(guild, USER, { amount: 10, newerThan: NOW })).rejects.toThrow("Missing Access");
    expect(isSearchTimeout(Object.assign(new Error("aborted"), { name: "AbortError" }))).toBe(true);
    expect(isSearchTimeout(Object.assign(new Error("timed out"), { name: "TimeoutError" }))).toBe(true);
    expect(isSearchTimeout(new Error("other"))).toBe(false);
  });
});
