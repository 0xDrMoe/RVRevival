import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHANGELOG } from "../src/dashboard/public/changelog.js";

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const parts = (version) => version.split(".").map(Number);
const newer = (a, b) => {
  const [x, y] = [parts(a), parts(b)];
  const index = x.findIndex((part, i) => part !== y[i]);
  return index !== -1 && x[index] > y[index];
};

describe("changelog", () => {
  it("starts at 1.0.0 and lists versions newest first", () => {
    expect(CHANGELOG.at(-1).version).toBe("1.0.0");
    for (const [index, entry] of CHANGELOG.entries()) {
      expect(entry.version).toMatch(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
      expect(entry.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(new Date(`${entry.date}T00:00:00Z`).getTime())).toBe(false);
      const older = CHANGELOG[index + 1];
      if (older) {
        expect(newer(entry.version, older.version), `${entry.version} after ${older.version}`).toBe(true);
        expect(entry.date >= older.date, `${entry.version} dated before ${older.version}`).toBe(true);
      }
    }
  });

  it("matches the version in package.json and the lockfile", () => {
    const [latest] = CHANGELOG;
    expect(readJson("../package.json").version).toBe(latest.version);
    const lock = readJson("../package-lock.json");
    expect(lock.version).toBe(latest.version);
    expect(lock.packages[""].version).toBe(latest.version);
  });

  it("groups each version under Added, Changed, Fixed and Security, in that order", () => {
    const groups = ["Added", "Changed", "Fixed", "Security"];
    for (const entry of CHANGELOG) {
      expect(Object.keys(entry).sort()).toEqual(["changes", "date", "version"]);
      expect(entry.changes.length).toBeGreaterThan(0);
      const order = entry.changes.map((change) => groups.indexOf(change.title));
      expect(order.every((index) => index !== -1), `${entry.version}: ${entry.changes.map((change) => change.title)}`).toBe(true);
      expect(order).toEqual([...new Set(order)].sort((a, b) => a - b));
      for (const change of entry.changes) {
        expect(change.items.length).toBeGreaterThan(0);
        for (const item of change.items) {
          expect(typeof item).toBe("string");
          expect(item.trim().length).toBeGreaterThan(0);
          // Shown as text, never as HTML.
          expect(item).not.toMatch(/<\/?[a-z]/i);
          // Moe's rule: never name other bots or competitors.
          expect(item).not.toMatch(/\b(dyno|mee6|carl|jockie|disboard|ticket ?tool|color-?chan|anthropic|claude|openai)\b/i);
        }
      }
    }
  });
});
