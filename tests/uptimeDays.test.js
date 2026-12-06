import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { barDays, barForKey, DAY_MS, incidentsOnDay, utcDayStart } from "../src/dashboard/public/uptimeDays.js";

const DAY = Date.UTC(2026, 11, 6);
const HOUR = 60 * 60 * 1000;

describe("the days behind the uptime bars", () => {
  it("gives each bar its UTC day, oldest first, ending today", () => {
    const days = barDays(30, DAY + 5 * HOUR);
    expect(days).toHaveLength(30);
    expect(days.at(-1)).toBe(DAY);
    expect(days[0]).toBe(DAY - 29 * DAY_MS);
    expect(utcDayStart(DAY + DAY_MS - 1)).toBe(DAY);
  });

  it("finds the incidents that touched a day, earliest first", () => {
    const lists = {
      active: [{ id: 4, startedAt: DAY + 20 * HOUR, resolvedAt: null }],
      past: [
        { id: 3, startedAt: DAY + 3 * HOUR, resolvedAt: DAY + 4 * HOUR },
        // Began the evening before and ran past midnight.
        { id: 2, startedAt: DAY - HOUR, resolvedAt: DAY + HOUR },
        { id: 1, startedAt: DAY - 3 * DAY_MS, resolvedAt: DAY - 3 * DAY_MS + HOUR },
      ],
    };
    const now = DAY + DAY_MS + 2 * HOUR;
    expect(incidentsOnDay(lists, DAY, now).map((incident) => incident.id)).toEqual([2, 3, 4]);
    expect(incidentsOnDay(lists, DAY - DAY_MS, now).map((incident) => incident.id)).toEqual([2]);
    // One still open counts for every day up to now.
    expect(incidentsOnDay(lists, DAY + DAY_MS, now).map((incident) => incident.id)).toEqual([4]);
    expect(incidentsOnDay(lists, DAY - 10 * DAY_MS, now)).toEqual([]);
    expect(incidentsOnDay(null, DAY, now)).toEqual([]);
  });

  it("moves between bars with the arrow keys, Home and End, mirrored right to left", () => {
    expect(barForKey("ArrowRight", 3, 30)).toBe(4);
    expect(barForKey("ArrowLeft", 0, 30)).toBe(0);
    expect(barForKey("ArrowRight", 29, 30)).toBe(29);
    expect(barForKey("ArrowLeft", 3, 30, { rtl: true })).toBe(4);
    expect(barForKey("Home", 12, 30)).toBe(0);
    expect(barForKey("End", 12, 30)).toBe(29);
    expect(barForKey("Enter", 12, 30)).toBeNull();
  });

  it("draws every bar as a button that says what it opens", () => {
    const page = readFileSync(new URL("../src/dashboard/public/app.js", import.meta.url), "utf8");
    const strip = page.slice(page.indexOf("function landingUptimeStrip"), page.indexOf("// The numbers band under the hero"));
    expect(strip).toMatch(/h\("button", \{\s*class: `uptime-bar/);
    expect(strip).toContain('"aria-expanded"');
    expect(strip).toContain('"aria-controls": panel.id');
    expect(strip).toContain("/status#incident-");
  });
});
