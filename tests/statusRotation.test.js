import { describe, expect, it, vi } from "vitest";
import { createStatusRotation, MAX_STATUS_LENGTH, seasonalLines, shortNumber, statusLines, statusRotationOn } from "../src/stats/statusRotation.js";
import { fakeLogger } from "./helpers/fakes.js";

const JUNE = Date.UTC(2026, 5, 15, 12);
const FULL = {
  servers: 1250,
  members: 98_760,
  commandsRun: 1_234_567,
  cases: 4200,
  tickets: 310,
  uptimePercent: 99.98,
  ping: 42,
  musicPlayers: 3,
  upSince: JUNE - 5 * 24 * 60 * 60 * 1000,
  version: "3.62.0",
  site: "rabble.bot",
};

describe("rotating status", () => {
  it("rounds numbers down and keeps them short", () => {
    expect(shortNumber(950)).toBe("950");
    expect(shortNumber(1999)).toBe("1.9K");
    expect(shortNumber(12_480)).toBe("12.4K");
    expect(shortNumber(1_234_567)).toBe("1.2M");
  });

  it("is on unless BOT_STATUS says off", () => {
    expect(statusRotationOn({})).toBe(true);
    expect(statusRotationOn({ BOT_STATUS: "" })).toBe(true);
    expect(statusRotationOn({ BOT_STATUS: " OFF " })).toBe(false);
    expect(statusRotationOn({ BOT_STATUS: "false" })).toBe(false);
  });

  it("builds lines from the bot's numbers", () => {
    const lines = statusLines(FULL, JUNE);
    expect(lines).toContain("🦋 Fluttering through 1.2K servers");
    expect(lines).toContain("👀 Watching over 98.7K members");
    expect(lines).toContain("⚡ 1.2M commands run and counting");
    expect(lines).toContain("📈 99.98% uptime over the last 30 days");
    expect(lines).toContain("🏓 42 ms ping. Blink and you miss it");
    expect(lines).toContain("🎶 Playing music in 3 servers right now");
    expect(lines).toContain("☀️ Awake for 5 days straight");
    expect(lines).toContain("💜 /help · rabble.bot");
    expect(new Set(lines).size).toBe(lines.length);
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(MAX_STATUS_LENGTH);
    }
  });

  it("leaves out numbers that are missing, tiny or nothing to boast about", () => {
    const lines = statusLines({ servers: 1, members: null, commandsRun: 0, uptimePercent: 91.2, ping: -1, musicPlayers: 0, upSince: null }, JUNE);
    expect(lines.length).toBeGreaterThan(3);
    expect(lines.join("\n")).not.toMatch(/\d/);
    expect(lines).toContain("💜 /help to get started");
    // A slow ping isn't shown either.
    expect(statusLines({ ping: 480 }, JUNE).join("\n")).not.toContain("ms ping");
    expect(statusLines(undefined, JUNE).length).toBeGreaterThan(3);
  });

  it("adds lines for a few days of the year", () => {
    expect(seasonalLines(new Date(JUNE))).toEqual([]);
    expect(seasonalLines(new Date(Date.UTC(2026, 11, 25)))[0]).toContain("holidays");
    expect(seasonalLines(new Date(Date.UTC(2026, 11, 31)))[0]).toContain("New Year");
    expect(seasonalLines(new Date(Date.UTC(2027, 0, 1)))[0]).toContain("New Year");
    expect(seasonalLines(new Date(Date.UTC(2026, 10, 8)))[0]).toContain("birthday");
    expect(statusLines({}, Date.UTC(2026, 9, 31)).some((line) => line.includes("Boo"))).toBe(true);
  });

  it("shows every line once before repeating, and never the same twice in a row", () => {
    const shown = [];
    const rotation = createStatusRotation({ read: () => FULL, show: (text) => shown.push(text), now: () => JUNE });
    const total = statusLines(FULL, JUNE).length;
    for (let turn = 0; turn < total * 3; turn += 1) {
      expect(rotation.next()).toBe(shown.at(-1));
    }
    expect(new Set(shown.slice(0, total)).size).toBe(total);
    expect(new Set(shown.slice(total, total * 2)).size).toBe(total);
    for (let index = 1; index < shown.length; index += 1) {
      expect(shown[index]).not.toBe(shown[index - 1]);
    }
    expect(rotation.current).toBe(shown.at(-1));
  });

  it("uses fresh numbers on every turn", () => {
    let servers = 10;
    const shown = [];
    // Always the first line left: the server count comes first.
    const rotation = createStatusRotation({ read: () => ({ servers }), show: (text) => shown.push(text), random: () => 0.999, now: () => JUNE });
    const total = statusLines({ servers }, JUNE).length;
    for (let turn = 0; turn < total; turn += 1) {
      rotation.next();
    }
    expect(shown).toContain("🦋 Fluttering through 10 servers");
    servers = 11;
    for (let turn = 0; turn < total; turn += 1) {
      rotation.next();
    }
    expect(shown).toContain("🦋 Fluttering through 11 servers");
  });

  it("changes on a timer, and stops", () => {
    vi.useFakeTimers();
    try {
      const show = vi.fn();
      const rotation = createStatusRotation({ read: () => FULL, show, everyMs: 1000 });
      rotation.start();
      expect(show).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(3000);
      expect(show).toHaveBeenCalledTimes(4);
      // Starting again doesn't leave two timers running.
      rotation.start();
      vi.advanceTimersByTime(1000);
      expect(show).toHaveBeenCalledTimes(6);
      rotation.stop();
      vi.advanceTimersByTime(5000);
      expect(show).toHaveBeenCalledTimes(6);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps going when Discord or the numbers fail", () => {
    const logger = fakeLogger();
    let broken = true;
    const show = vi.fn(() => {
      if (broken) {
        throw new Error("not connected");
      }
    });
    const rotation = createStatusRotation({ read: () => FULL, show, logger, now: () => JUNE });
    expect(rotation.next()).toBeNull();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(rotation.current).toBeNull();
    broken = false;
    expect(rotation.next()).toEqual(expect.any(String));
    const failing = createStatusRotation({ read: () => { throw new Error("db closed"); }, show, logger });
    expect(failing.next()).toBeNull();
  });
});
