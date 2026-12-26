import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Pro is two pages (public/app.js proContent): /pro sells it (the same tabs
// for a visitor and someone signed in), and /account is the signed-in
// person's own Pro. These read the source, like tests/phoneWidth.test.js, so
// a tab can't ship without its name in every language, slip in out of
// order, or put something personal on the public page.
const read = (path) => readFileSync(new URL(`../src/dashboard/public/${path}`, import.meta.url), "utf8");
const LOCALES = ["en", "es", "de", "fr", "pt", "it", "ar"];
const OWN_TABS = ["yours", "gifts"];
const PUBLIC_TABS = ["plans", "compare", "faq"];

describe("the Pro pages' tabs", () => {
  const source = read("app.js");
  const start = source.indexOf("const tabs = own", source.indexOf("function proContent("));
  const block = source.slice(start, source.indexOf("];\n  const params", start));
  const [ownBlock, publicBlock] = block.split("\n    : [");
  const idsIn = (text) => [...text.matchAll(/\{ id: "([a-z]+)"/g)].map((match) => match[1]);
  const ids = idsIn(block);

  it("keep what is personal on the person's own page, in a fixed order", () => {
    expect(idsIn(ownBlock)).toEqual(OWN_TABS);
    expect(idsIn(publicBlock)).toEqual(PUBLIC_TABS);
    expect(publicBlock).not.toMatch(/yours|servers|extras/);
  });

  it("have a name in every language", () => {
    for (const locale of LOCALES) {
      const text = JSON.parse(read(`locales/${locale}.json`));
      for (const id of ids) {
        expect(text[`proTab_${id}`], `${locale} proTab_${id}`).toEqual(expect.any(String));
      }
    }
  });

  it("serve the person's own page, out of search engines", async () => {
    const { PAGE_PATHS, SAFE_NEXT } = await import("../src/dashboard/app.js");
    const { pageMeta } = await import("../src/dashboard/public/pageMeta.js");
    expect(PAGE_PATHS).toContain("/account");
    expect(pageMeta("/account")).toMatchObject({ index: false, path: "/account" });
    expect(SAFE_NEXT.test("/account")).toBe(true);
    expect(SAFE_NEXT.test("/account/../dev")).toBe(false);
  });

  it("keep cards in a row the same height, and the row of tabs on one line", () => {
    const css = read("style.css");
    expect(css).toMatch(/\.pro-panel \{[^}]*align-items: stretch;/);
    expect(css).toMatch(/\.pro-tabs \{[^}]*flex-wrap: nowrap;[^}]*overflow-x: auto;/);
    expect(css).toMatch(/\.pro-option \{[^}]*grid-template-rows: subgrid;/);
  });
});
