import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The Pro page is five tabs in one fixed order (public/app.js proContent).
// These read the source, like tests/phoneWidth.test.js, so a new tab can't
// ship without its name in every language or slip in out of order.
const read = (path) => readFileSync(new URL(`../src/dashboard/public/${path}`, import.meta.url), "utf8");
const LOCALES = ["en", "es", "de", "fr", "pt", "it", "ar"];
const TAB_ORDER = ["plans", "yours", "compare", "gifts", "faq"];

describe("the Pro page's tabs", () => {
  const source = read("app.js");
  const start = source.indexOf("const tabs = [", source.indexOf("function proContent("));
  const block = source.slice(start, source.indexOf("];", start));
  const ids = [...block.matchAll(/\{ id: "([a-z]+)"/g)].map((match) => match[1]);

  it("are in the same order for everyone", () => {
    expect(ids).toEqual(TAB_ORDER);
  });

  it("have a name in every language", () => {
    for (const locale of LOCALES) {
      const text = JSON.parse(read(`locales/${locale}.json`));
      for (const id of ids) {
        expect(text[`proTab_${id}`], `${locale} proTab_${id}`).toEqual(expect.any(String));
      }
    }
  });

  it("only show a visitor the tabs that need no account", () => {
    const personal = [...block.matchAll(/data\.visitor \? \[\] : \[\{ id: "([a-z]+)"/g)].map((match) => match[1]);
    expect(personal).toEqual(["yours", "gifts"]);
  });

  it("keep cards in a row the same height, and the row of tabs on one line", () => {
    const css = read("style.css");
    expect(css).toMatch(/\.pro-panel \{[^}]*align-items: stretch;/);
    expect(css).toMatch(/\.pro-tabs \{[^}]*flex-wrap: nowrap;[^}]*overflow-x: auto;/);
    expect(css).toMatch(/\.pro-option \{[^}]*grid-template-rows: subgrid;/);
  });
});
