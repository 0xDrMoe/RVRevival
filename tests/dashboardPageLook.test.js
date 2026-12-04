import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The shared page look (page facts in headers, "Good to know" cards) reads the
// page list and the guide, so a renamed page or topic must not leave them behind.
const page = readFileSync(new URL("../src/dashboard/public/app.js", import.meta.url), "utf8");
const guide = readFileSync(new URL("../src/dashboard/public/guide.js", import.meta.url), "utf8");
const english = JSON.parse(readFileSync(new URL("../src/dashboard/public/locales/en.json", import.meta.url), "utf8"));

const navPages = [...page.match(/const NAV = \[([\s\S]*?)\n\];/)[1].matchAll(/\{ id: "(\w+)"/g)].map((match) => match[1]);
const ownLayout = JSON.parse(page.match(/const OWN_LAYOUT_PAGES = new Set\((\[[^\]]*\])\)/)[1]);
const factPages = [...page.match(/const PAGE_FACTS = \{([\s\S]*?)\n\};/)[1].matchAll(/^  (\w+): \(/gm)].map((match) => match[1]);
const guidePages = new Set([...guide.matchAll(/page: "(\w+)"/g)].map((match) => match[1]));
const withGuidePages = [...page.matchAll(/withGuide\(\s*"(\w+)"/g)].map((match) => match[1]);

describe("dashboard page look", () => {
  it("gives page facts only to real pages that keep the shared header", () => {
    expect(factPages.length).toBeGreaterThan(10);
    for (const id of factPages) {
      expect(navPages, id).toContain(id);
      expect(ownLayout, id).not.toContain(id);
    }
  });

  it("names pages that exist in the list of pages redesigned on their own", () => {
    for (const id of ownLayout) {
      expect(navPages, id).toContain(id);
    }
  });

  it("puts a Good to know card only next to pages with a guide topic", () => {
    expect(withGuidePages.length).toBeGreaterThan(0);
    for (const id of withGuidePages) {
      expect(guidePages.has(id), id).toBe(true);
    }
  });

  it("has an English label for every page fact", () => {
    const keys = [...page.match(/const PAGE_FACTS = \{([\s\S]*?)\n\};/)[1].matchAll(/\bt\("(\w+)"/g)].map((match) => match[1]);
    for (const key of keys) {
      expect(english, key).toHaveProperty(key);
    }
  });

  it("names every Appearance choice in English", () => {
    const list = (name) => JSON.parse(page.match(new RegExp(`const ${name} = (\\[[^\\]]*\\]);`))[1]);
    const choices = { STYLES: "style", THEMES: "theme", ACCENTS: "accent", DENSITIES: "density", FONTS: "font", TEXT_SIZES: "textSize", CORNERS: "corners", BACKGROUNDS: "background", HEADERS: "headers", MOTIONS: "motion" };
    for (const [name, prefix] of Object.entries(choices)) {
      for (const value of list(name)) {
        expect(english, `${prefix}_${value}`).toHaveProperty(`${prefix}_${value}`);
      }
    }
    for (const style of list("STYLES")) {
      expect(english).toHaveProperty(`styleAbout_${style}`);
    }
    for (const key of ["theme", "headers", "background", "font", "textSize", "density", "corners", "motion"]) {
      expect(english).toHaveProperty(`appearance_${key}`);
    }
  });
});
