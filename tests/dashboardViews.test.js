import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The sidebar groups and the Basic/Advanced views (public/app.js) are read
// from the source, like the other dashboard page tests.
const page = readFileSync(new URL("../src/dashboard/public/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/dashboard/public/style.css", import.meta.url), "utf8");
const english = JSON.parse(readFileSync(new URL("../src/dashboard/public/locales/en.json", import.meta.url), "utf8"));
const nav = page.match(/const NAV = \[([\s\S]*?)\n\];/)[1];
const groups = [...nav.matchAll(/group: "(\w+)"/g)].map((match) => match[1]);
const navPages = [...nav.matchAll(/\{ id: "(\w+)"/g)].map((match) => match[1]);

describe("dashboard organisation", () => {
  it("names every sidebar group, and lists each page once", () => {
    for (const group of groups) {
      expect(english, group).toHaveProperty(`navGroup_${group}`);
    }
    expect(new Set(navPages).size).toBe(navPages.length);
  });

  it("keeps sidebar groups short enough to scan", () => {
    for (const block of nav.split(/\n  \{\n    group: /).slice(1)) {
      expect([...block.matchAll(/\{ id: "/g)].length, block.slice(0, 20)).toBeLessThanOrEqual(6);
    }
  });

  it("gives Basic/Advanced only to real pages, each hiding something in Basic", () => {
    const viewPages = [...page.matchAll(/pageViews\("(\w+)"/g)].map((match) => match[1]);
    expect(viewPages.length).toBeGreaterThanOrEqual(8);
    for (const id of viewPages) {
      expect(navPages, id).toContain(id);
      const start = page.indexOf(`pageViews("${id}"`);
      const body = page.slice(start, page.indexOf("\n}\n", start));
      expect(body, id).toMatch(/onlyIn\("(advanced|setup)"/);
    }
  });

  it("hides each view's blocks in the other view", () => {
    for (const [view, other] of [
      ["basic", "advanced"],
      ["advanced", "basic"],
      ["list", "setup"],
      ["setup", "list"],
    ]) {
      expect(css).toContain(`.content[data-view="${view}"] .only-${other}`);
    }
  });
});
