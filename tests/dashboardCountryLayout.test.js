import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/dashboard/public/style.css", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/dashboard/public/app.js", import.meta.url), "utf8");

// The Country page puts all five cards in one grid so they line up on wide
// screens. Every card needs a grid area, or it falls into an empty cell.
describe("dashboard Country page layout", () => {
  const areas = ["where", "places", "post", "guide", "preview"];

  it("tags every card with its grid area", () => {
    const page = app.slice(app.indexOf("async function showCountry("), app.indexOf("countryRoles: readCountryRoles"));
    for (const area of areas) {
      expect(page).toContain(`classList.add("country-${area}")`);
      expect(css).toMatch(new RegExp(`\\.country-${area} \\{\\s*grid-area: ${area};`));
    }
    expect(page).toMatch(/class: "country-layout span-all" \}, whereCard, placesCard, postCard, guideCard, previewCard\)/);
  });

  it("names every area in both the one-column and two-column templates", () => {
    const templates = [...css.matchAll(/\.country-layout \{[^}]*grid-template-areas:([^;]*);/g)].map((match) => match[1]);
    expect(templates).toHaveLength(2);
    for (const template of templates) {
      for (const area of areas) {
        expect(template).toContain(area);
      }
    }
  });
});
