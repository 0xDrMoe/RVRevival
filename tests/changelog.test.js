import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pageBody } from "../src/dashboard/prerender.js";
import { CHANGELOG } from "../src/dashboard/public/changelog.js";
import { pageMeta, plainText, textParts } from "../src/dashboard/public/pageMeta.js";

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

// Items are written with `code` and **bold** marks, like Guide text. Every
// place that shows one has to draw the marks, not print them.
describe("changelog text", () => {
  const items = CHANGELOG.flatMap((entry) => entry.changes.flatMap((change) => change.items.map((item) => [entry.version, item])));
  // The pieces a reader sees, with code kept apart: `BACKUP_S3_*` may hold a star.
  const shown = (parts, inCode = false) =>
    parts.flatMap((part) => (typeof part === "string" ? [{ text: part, inCode }] : shown(part.parts, inCode || part.mark === "code")));

  it("splits text into plain pieces, code, bold and italic", () => {
    expect(textParts("Plain words.")).toEqual(["Plain words."]);
    expect(textParts("Run `/vote` and **Remind me**, *once*.")).toEqual([
      "Run ",
      { mark: "code", parts: ["/vote"] },
      " and ",
      { mark: "strong", parts: ["Remind me"] },
      ", ",
      { mark: "em", parts: ["once"] },
      ".",
    ]);
    // Bold can hold code.
    expect(textParts("**`/whois`**: another name.")).toEqual([{ mark: "strong", parts: [{ mark: "code", parts: ["/whois"] }] }, ": another name."]);
    expect(textParts("**Messages on `/userinfo`**")).toEqual([{ mark: "strong", parts: ["Messages on ", { mark: "code", parts: ["/userinfo"] }] }]);
    // A mark without its pair is only text, and nothing is lost.
    expect(textParts("5 * 3 and a lone ` here")).toEqual(["5 * 3 and a lone ` here"]);
    expect(textParts(undefined)).toEqual([]);
  });

  it("leaves no ** or ` showing in any version, past or present", () => {
    expect(items.some(([, item]) => item.includes("**"))).toBe(true);
    expect(items.some(([, item]) => item.includes("`"))).toBe(true);
    for (const [version, item] of items) {
      const pieces = shown(textParts(item));
      for (const piece of pieces) {
        expect(piece.text, `${version}: ${item}`).not.toContain("`");
        if (!piece.inCode) {
          expect(piece.text, `${version}: ${item}`).not.toContain("**");
        }
      }
      // The page says what the plain text (search results, link previews) says.
      expect(pieces.map((piece) => piece.text).join("").replace(/\s+/g, " ").trim(), version).toBe(plainText(item));
    }
  });

  it("draws the marks on the changelog page, open or folded", () => {
    const shell = readFileSync(new URL("../src/dashboard/public/app.js", import.meta.url), "utf8");
    const page = shell.slice(shell.indexOf("async function showChangelog("), shell.indexOf("siteFooter(),", shell.indexOf("async function showChangelog(")));
    expect(page).toContain('h("li", {}, guideText(item))');
    expect(page).toContain("guideText(entry.changes[0].items[0])");
    // No item goes on the page as it is written.
    expect(page).not.toMatch(/h\("li", \{\}, item\)/);
    expect(page).not.toMatch(/\}, entry\.changes\[0\]\.items\[0\]\)/);
    // guideText is the one formatter, and it draws what textParts finds.
    expect(shell).toMatch(/function guideText\(text\) \{\s+return markedText\(textParts\(text\)\);/);
  });

  it("writes the page without JavaScript the same way", () => {
    const html = pageBody(pageMeta("/changelog"));
    expect(html).toContain("<strong>");
    expect(html).toContain("<code>");
    expect(html).not.toContain("**");
    expect(html).not.toContain("`");
  });
});
