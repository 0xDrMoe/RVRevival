// The home page's "What servers say" section (public/testimonials.js).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pageBody } from "../src/dashboard/prerender.js";
import { pageMeta } from "../src/dashboard/public/pageMeta.js";
import { MAX_QUOTE_LENGTH, testimonialProblems, TESTIMONIALS } from "../src/dashboard/public/testimonials.js";

const good = { quote: "Setup took ten minutes.", name: "Sam", role: "Owner", server: "Butterfly Garden", members: 1200, tone: "purple" };

describe("testimonials", () => {
  it("accepts a complete entry and says what's wrong with a bad one", () => {
    expect(testimonialProblems(good)).toEqual([]);
    expect(testimonialProblems({ ...good, members: undefined })).toEqual([]);
    expect(testimonialProblems({ ...good, quote: "x".repeat(MAX_QUOTE_LENGTH + 1) })).toHaveLength(1);
    expect(testimonialProblems({ ...good, quote: " padded " })).toHaveLength(1);
    expect(testimonialProblems({ ...good, name: "" })).toHaveLength(1);
    expect(testimonialProblems({ ...good, members: 0 })).toHaveLength(1);
    expect(testimonialProblems({ ...good, tone: "red" })).toHaveLength(1);
    expect(testimonialProblems(null).length).toBeGreaterThan(3);
  });

  it("holds only complete entries", () => {
    for (const entry of TESTIMONIALS) {
      expect(testimonialProblems(entry), entry.name).toEqual([]);
    }
  });

  it("shows the section only when someone has said something", () => {
    const landing = pageBody(pageMeta("/"));
    expect(landing.includes("What servers say")).toBe(TESTIMONIALS.length > 0);
    const shell = readFileSync(new URL("../src/dashboard/public/app.js", import.meta.url), "utf8");
    const section = shell.slice(shell.indexOf("function landingTestimonials("), shell.indexOf("// The home page's partners section."));
    expect(section).toMatch(/if \(!entries\.length\) \{\s+return null;/);
  });
});
