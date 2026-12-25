// The leaderboard archive (leveling/boardArchive.js): each month's top members, saved once, on Pro.
import { describe, expect, it } from "vitest";
import { ARCHIVE_SIZE, BoardArchiveStore, createBoardArchive, monthLabel, monthNumber, monthStartDay } from "../src/leveling/boardArchive.js";
import { LevelStore } from "../src/leveling/levelStore.js";
import { Plan, usePlanStore } from "../src/plans/plans.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { openDatabase } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";

const DAY = 24 * 60 * 60 * 1000;
const GUILD = "900000000000000001";
const OTHER = "900000000000000002";
const user = (n) => `70000000000000${String(n).padStart(4, "0")}`;
const NOVEMBER = Date.UTC(2026, 10, 10, 12);
const DECEMBER = Date.UTC(2026, 11, 2, 12);

function setup({ plan = Plan.PRO } = {}) {
  const db = openDatabase();
  const guildSettings = new GuildSettings(db);
  const levels = new LevelStore(db);
  const store = new BoardArchiveStore(db);
  const clock = { now: DECEMBER };
  const plans = { plan };
  usePlanStore({ plan: () => plans.plan });
  for (const id of [GUILD, OTHER]) {
    guildSettings.set(id, Setting.LEVELING, { enabled: true });
  }
  const client = { guilds: { cache: new Map([GUILD, OTHER].map((id) => [id, { id }])) } };
  const archive = createBoardArchive({ client, guildSettings, levels, store, logger: fakeLogger(), now: () => clock.now });
  return { db, guildSettings, levels, store, clock, plans, archive };
}

describe("leaderboard archive", () => {
  it("counts months and finds their first day", () => {
    const month = monthNumber(DECEMBER);
    expect(monthLabel(month)).toBe("2026-12");
    expect(monthLabel(month + 1)).toBe("2027-01");
    expect(monthStartDay(month) * DAY).toBe(Date.UTC(2026, 11, 1));
    expect(monthStartDay(month + 1) * DAY).toBe(Date.UTC(2027, 0, 1));
  });

  it("saves last month's top members once, in order, and only that month's XP", () => {
    const { levels, store, archive, clock } = setup();
    levels.addXp({ guildId: GUILD, userId: user(1), amount: 50, userTag: "one", now: NOVEMBER });
    levels.addXp({ guildId: GUILD, userId: user(2), amount: 80, userTag: "two", now: NOVEMBER + DAY });
    levels.addXp({ guildId: GUILD, userId: user(2), amount: 500, userTag: "two", now: DECEMBER }); // this month: not counted
    levels.addXp({ guildId: GUILD, userId: user(3), amount: 900, userTag: "three", now: Date.UTC(2026, 9, 31, 23) }); // October: not counted
    expect(archive.sweep()).toBe(1);
    expect(store.list(GUILD)).toEqual([
      {
        month: monthNumber(NOVEMBER),
        label: "2026-11",
        top: [
          { place: 1, userId: user(2), userTag: "two", xp: 80 },
          { place: 2, userId: user(1), userTag: "one", xp: 50 },
        ],
      },
    ]);
    expect(store.list(OTHER)).toEqual([]);
    // Looked at once: more XP landing in November later changes nothing.
    levels.addXp({ guildId: GUILD, userId: user(1), amount: 999, userTag: "one", now: NOVEMBER });
    expect(archive.sweep()).toBe(0);
    expect(store.list(GUILD)[0].top[0].userId).toBe(user(2));
    // Next month, December is saved too, newest first.
    clock.now = Date.UTC(2027, 0, 1, 0, 5);
    expect(archive.sweep()).toBe(1);
    expect(store.list(GUILD).map((entry) => entry.label)).toEqual(["2026-12", "2026-11"]);
    expect(store.list(GUILD)[0].top[0]).toEqual({ place: 1, userId: user(2), userTag: "two", xp: 500 });
  });

  it("keeps at most the top 10", () => {
    const { levels, store, archive } = setup();
    for (let n = 1; n <= ARCHIVE_SIZE + 3; n += 1) {
      levels.addXp({ guildId: GUILD, userId: user(n), amount: n * 10, userTag: null, now: NOVEMBER });
    }
    archive.sweep();
    const [{ top }] = store.list(GUILD);
    expect(top).toHaveLength(ARCHIVE_SIZE);
    expect(top[0]).toMatchObject({ place: 1, userId: user(ARCHIVE_SIZE + 3) });
  });

  it("saves nothing without Pro or with leveling off, and starts when Pro does", () => {
    const { levels, store, archive, plans, guildSettings } = setup({ plan: Plan.FREE });
    levels.addXp({ guildId: GUILD, userId: user(1), amount: 50, userTag: "one", now: NOVEMBER });
    expect(archive.sweep()).toBe(0);
    expect(store.mark(GUILD)).toBeUndefined();
    plans.plan = Plan.PRO;
    guildSettings.set(GUILD, Setting.LEVELING, { enabled: false });
    expect(archive.sweep()).toBe(0);
    guildSettings.set(GUILD, Setting.LEVELING, { enabled: true });
    expect(archive.sweep()).toBe(1);
    expect(store.list(GUILD)).toHaveLength(1);
  });
});
