import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Pro is two pages (public/app.js): /pro sells it (one page of sections, the
// same for a visitor and someone signed in), and /account is the signed-in
// person's own Pro, in tabs. These read the source, like
// tests/phoneWidth.test.js, so a tab or a tile can't ship without its words
// in every language, and nothing personal lands on the public page.
const read = (path) => readFileSync(new URL(`../src/dashboard/public/${path}`, import.meta.url), "utf8");
const LOCALES = ["en", "es", "de", "fr", "pt", "it", "ar"];
const OWN_TABS = ["yours", "gifts"];

describe("the Pro pages", () => {
  const source = read("app.js");
  const start = source.indexOf("const tabs = [", source.indexOf("function proContent("));
  const ids = [...source.slice(start, source.indexOf("];", start)).matchAll(/\{ id: "([a-z]+)"/g)].map((match) => match[1]);
  const sales = source.slice(source.indexOf("function proSalesPage("), source.indexOf("// The launch offer, above everything"));

  it("keep the person's own page in tabs, in a fixed order", () => {
    expect(ids).toEqual(OWN_TABS);
  });

  it("show nothing personal on the public page, and its sections in a fixed order", () => {
    expect(sales).not.toMatch(/proExtras\(|subscriptionItem|serverRow|data\.picks|data\.gifts|data\.referral/);
    expect([...sales.matchAll(/section\(\s*"([a-z]+)"/g)].map((match) => match[1])).toEqual(["extras", "compare", "versus", "faq"]);
  });

  it("have every tab and every Pro extra in every language", () => {
    const extras = [...source.slice(source.indexOf("const PRO_EXTRAS = ["), source.indexOf("];", source.indexOf("const PRO_EXTRAS = ["))).matchAll(/\["([a-z]+)", "/g)].map((match) => match[1]);
    expect(extras.length).toBeGreaterThan(4);
    for (const locale of LOCALES) {
      const text = JSON.parse(read(`locales/${locale}.json`));
      for (const key of [...ids.map((id) => `proTab_${id}`), "proExtrasTitle", "proExtrasIntro", "proSubscriptionServersKept", ...extras.flatMap((id) => [`proExtra_${id}_title`, `proExtra_${id}_text`])]) {
        expect(text[key], `${locale} ${key}`).toEqual(expect.any(String));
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

  it("keep cards in a row the same height, and the plans on shared rows", () => {
    const css = read("style.css");
    expect(css).toMatch(/\.pro-panel \{[^}]*align-items: stretch;/);
    expect(css).toMatch(/\.pro-plans \.landing-plan \{[^}]*grid-template-rows: subgrid;/);
  });
});
