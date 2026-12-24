import { describe, expect, it, vi } from "vitest";
import { createRoleCounts } from "../src/members/roleCounts.js";

const GUILD_ID = "900000000000000001";
const quiet = { warn: vi.fn() };
const guildWith = (fetchMemberCounts, memberCount = 40) => ({ id: GUILD_ID, memberCount, roles: { fetchMemberCounts } });

describe("role member counts", () => {
  it("asks Discord once and keeps the answer for a minute", async () => {
    let time = 1_000_000;
    const fetch = vi.fn(async () => new Map([["5", 12], ["6", "3"]]));
    const counts = createRoleCounts({ now: () => time, logger: quiet });
    const guild = guildWith(fetch);
    expect(await counts.count(guild, "5")).toBe(12);
    // Discord's numbers arrive as they are in the JSON; they become numbers.
    expect(await counts.count(guild, "6")).toBe(3);
    expect([...(await counts.of(guild))]).toEqual([["5", 12], ["6", 3]]);
    expect(fetch).toHaveBeenCalledTimes(1);

    time += 60_001;
    await counts.count(guild, "5");
    expect(fetch).toHaveBeenCalledTimes(2);
    // forget() drops a server's answer at once.
    counts.forget(GUILD_ID);
    await counts.count(guild, "5");
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("counts a role Discord leaves out as empty, and @everyone as the whole server", async () => {
    const fetch = vi.fn(async () => new Map([["5", 12]]));
    const counts = createRoleCounts({ logger: quiet });
    const guild = guildWith(fetch, 77);
    expect(await counts.count(guild, "404")).toBe(0);
    expect(await counts.count(guild, GUILD_ID)).toBe(77);
    // @everyone needs no request of its own.
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("answers null when Discord can't say, and tries again next time", async () => {
    const logger = { warn: vi.fn() };
    const fetch = vi.fn().mockRejectedValueOnce(new Error("Missing Access")).mockResolvedValueOnce(new Map([["5", 2]]));
    const counts = createRoleCounts({ logger });
    const guild = guildWith(fetch);
    expect(await counts.of(guild)).toBeNull();
    expect(await counts.count(guild, "5")).toBe(2);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    // A server whose roles can't be counted at all (an old test double).
    expect(await createRoleCounts({ logger: quiet }).count({ id: "1", roles: {} }, "5")).toBeNull();
  });

  it("holds a limited number of servers", async () => {
    const counts = createRoleCounts({ logger: quiet });
    const fetches = [];
    for (let index = 0; index < 201; index += 1) {
      const fetch = vi.fn(async () => new Map([["5", index]]));
      fetches.push(fetch);
      await counts.count({ id: `server-${index}`, roles: { fetchMemberCounts: fetch } }, "5");
    }
    // The first server made room for the newest one, so it is asked again.
    await counts.count({ id: "server-0", roles: { fetchMemberCounts: fetches[0] } }, "5");
    expect(fetches[0]).toHaveBeenCalledTimes(2);
    await counts.count({ id: "server-200", roles: { fetchMemberCounts: fetches[200] } }, "5");
    expect(fetches[200]).toHaveBeenCalledTimes(1);
  });
});
