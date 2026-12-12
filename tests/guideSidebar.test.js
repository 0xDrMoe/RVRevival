import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { shellSource } from "./helpers/pageSource.js";

const css = readFileSync(new URL("../src/dashboard/public/style.css", import.meta.url), "utf8");
const page = shellSource();
const locale = (name) => JSON.parse(readFileSync(new URL(`../src/dashboard/public/locales/${name}.json`, import.meta.url), "utf8"));

// Every Guide page sits in one frame with a sidebar (buildGuideShell in
// app.js): no rows of topic buttons, and the frame is kept between pages.
describe("guide sidebar", () => {
  it("lists every part and topic in the sidebar instead of a row of buttons", () => {
    expect(page).toContain("function buildGuideShell(");
    expect(page).not.toContain("guide-siblings");
    expect(css).not.toContain(".guide-siblings");
  });

  it("keeps the frame when moving between Guide pages", () => {
    const route = page.slice(page.indexOf("async function route()"), page.indexOf("function navigate("));
    expect(route).toMatch(/path === "\/guide" && guideShell\?\.element\.isConnected/);
    expect(route).toContain("guideShell.contentArea.replaceChildren(skeleton())");
  });

  it("keeps the Guide's addresses", () => {
    expect(page).toContain("const guideLink = (_guildId, topicId) => `${guideRoot()}${topicId ? `?topic=${topicId}` : \"\"}`;");
    expect(page).toContain("const guidePartLink = (_guildId, partId) => `${guideRoot()}?part=${partId}`;");
  });

  it("stays in place and scrolls by itself on wide screens", () => {
    const rule = css.match(/\n\.guide-nav \{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toContain("position: sticky");
    const scroller = css.match(/\n\.guide-nav-scroll \{([^}]*)\}/)?.[1] ?? "";
    expect(scroller).toMatch(/overflow-y:\s*auto/);
    expect(scroller).toMatch(/overscroll-behavior:\s*contain/);
  });

  // A fixed box with both insets set still follows align-self, so the drawer
  // must stretch or it grows to all its links and can't scroll (see .sidebar).
  it("is a drawer that can scroll on phones", () => {
    const block = css.slice(css.indexOf("/* Phones and tablets: the sidebar is a drawer"));
    const rule = block.match(/\n {2}\.guide-nav \{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toContain("position: fixed");
    expect(rule).toMatch(/align-self:\s*stretch/);
    expect(block).toContain(".in-guide .nav-toggle");
    expect(block).toContain(".nav-open .guide-nav");
  });

  it("has its words in every language", () => {
    for (const name of ["en", "es", "de", "fr", "pt", "it", "ar"]) {
      const strings = locale(name);
      for (const key of ["guideSetup", "guideCommands", "guideOverview", "guideNavFilter", "guideMenu", "guideOnThisPage", "guideToggleGroup"]) {
        expect(strings[key], `${name} ${key}`).toBeTruthy();
      }
      expect(strings.guideToggleGroup, name).toContain("{name}");
    }
  });
});
