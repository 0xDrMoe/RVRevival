import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/dashboard/public/style.css", import.meta.url), "utf8");

const rule = (selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return css.match(new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`))?.[1] ?? "";
};

// A wide table must scroll inside its own box on a phone, not widen the page.
// Two things let it escape, and each one cut the home page or the Pro page off
// at the side.
describe("wide tables on phones", () => {
  it("lets landing sections shrink below their widest content", () => {
    // Grid items default to min-width: auto, which is the table's full width.
    expect(rule(".landing > *,\n.landing-section > *")).toMatch(/min-width:\s*0/);
  });

  it.each([".bot-compare-scroll", ".plan-compare-wrap"])("%s holds its hidden labels", (selector) => {
    // .visually-hidden is position: absolute, so a scroller that is not
    // positioned does not clip it and the label widens the page.
    expect(rule(selector)).toMatch(/overflow-x:\s*auto/);
    expect(rule(selector)).toMatch(/position:\s*relative/);
  });
});
