import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (file) => readFileSync(new URL(`../src/dashboard/public/${file}`, import.meta.url), "utf8");

// The bar charts (Staff statistics, Overview, Raid protection) once stretched
// an SVG across the card, so 7 or 14 bars became slabs. They now share one
// HTML chart whose bars have a capped width.
describe("dashboard bar charts", () => {
  const script = read("dashboard.js");
  const styles = read("style.css");

  it("draws every bar chart with the shared capped-width chart", () => {
    expect(script).not.toContain("bar-hit");
    expect(script.match(/barChart\(\{/g)).toHaveLength(4); // the helper and its three charts
  });

  it("caps the bar width and lines the labels up with the bars", () => {
    expect(styles).toMatch(/\.chart \{[^}]*--bar-max: \d+px;/);
    expect(styles).toMatch(/\.chart \.bar-stack \{[^}]*width: min\(70%, var\(--bar-max\)\);/);
    expect(styles).toMatch(/\.chart-bars,\s*\.chart-axis \{[^}]*grid-template-columns: repeat\(var\(--bars, 1\), minmax\(0, 1fr\)\);/);
  });
});
