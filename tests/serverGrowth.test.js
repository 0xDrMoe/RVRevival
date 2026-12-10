// Servers added, set up and removed per week (stats/serverGrowth.js).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isSetupCommand, ServerGrowthStore, SETUP_WINDOW_MS, weekOf } from "../src/stats/serverGrowth.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";

const DAY = 24 * 60 * 60 * 1000;
// Wednesday 9 December 2026, noon UTC.
const NOW = Date.UTC(2026, 11, 9, 12);

describe("server growth", () => {
  let db;
  let growth;
  beforeEach(() => {
    db = openDatabase();
    growth = new ServerGrowthStore(db);
  });
  afterEach(() => closeDatabase(db));

  it("weeks begin on Monday at midnight UTC", () => {
    expect(new Date(weekOf(NOW)).toISOString()).toBe("2026-12-07T00:00:00.000Z");
    expect(weekOf(Date.UTC(2026, 11, 7))).toBe(Date.UTC(2026, 11, 7));
    expect(weekOf(Date.UTC(2026, 11, 7) - 1)).toBe(Date.UTC(2026, 10, 30));
  });

  it("counts servers added, set up within the window and removed, in their weeks", () => {
    growth.joined("1", NOW - 8 * DAY);
    growth.joined("2", NOW - 8 * DAY);
    growth.joined("3", NOW);
    expect(growth.setUp("1", NOW - 7 * DAY)).toBe(true);
    // Only the first change counts.
    expect(growth.setUp("1", NOW)).toBe(false);
    // Too late to count, though it is remembered as set up.
    expect(growth.setUp("2", NOW - 8 * DAY + SETUP_WINDOW_MS + 1)).toBe(true);
    // A server that was there before this was built has no arrival.
    expect(growth.setUp("9", NOW)).toBe(false);
    growth.left("2", NOW);

    const report = growth.report({ weeks: 3, now: NOW });
    expect(report.weeks.map((week) => new Date(week.week).toISOString().slice(0, 10))).toEqual(["2026-11-23", "2026-11-30", "2026-12-07"]);
    expect(report.weeks[0]).toMatchObject({ added: 0, setUp: 0, removed: 0 });
    expect(report.weeks[1]).toMatchObject({ added: 2, setUp: 1, removed: 0 });
    expect(report.weeks[2]).toMatchObject({ added: 1, setUp: 0, removed: 1 });
    // Server 3 arrived this week and hasn't been set up.
    expect(report.waiting).toBe(1);
    expect(report.setupDays).toBe(7);
  });

  it("a server that comes back starts again", () => {
    growth.joined("1", NOW - 20 * DAY);
    growth.setUp("1", NOW - 19 * DAY);
    growth.left("1", NOW - 10 * DAY);
    growth.joined("1", NOW);
    expect(growth.setUp("1", NOW + DAY)).toBe(true);
    const weeks = growth.report({ weeks: 4, now: NOW }).weeks;
    expect(weeks.at(-1)).toMatchObject({ added: 1, setUp: 1 });
  });

  it("knows which commands set a feature up", () => {
    expect(isSetupCommand("/welcome channel")).toBe(true);
    expect(isSetupCommand("/settings")).toBe(true);
    expect(isSetupCommand("/ban")).toBe(false);
    expect(isSetupCommand("Report message")).toBe(false);
    expect(isSetupCommand(undefined)).toBe(false);
  });
});
