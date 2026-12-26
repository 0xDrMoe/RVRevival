// The "Compared to" table on the home page and the Pro page (public/compare.js).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COMPARE_NOTES, COMPARE_ROWS, COMPARED_BOTS, COMPARED_ON, compareProblems, CompareState } from "../src/dashboard/public/compare.js";
import { PLAN_LIMITS } from "../src/dashboard/public/planLimits.js";

const LOCALES = ["en", "es", "de", "fr", "pt", "it", "ar"];
const text = (language) => JSON.parse(readFileSync(new URL(`../src/dashboard/public/locales/${language}.json`, import.meta.url), "utf8"));

describe("the Compared to table", () => {
  it("has a cell for every bot in every row, and the day it was checked", () => {
    expect(compareProblems(COMPARE_ROWS, COMPARED_BOTS, PLAN_LIMITS)).toEqual([]);
    expect(COMPARED_BOTS.map((bot) => bot.id)).toEqual(["mee6", "dyno", "carl", "arcane", "probot", "yagpdb"]);
    expect(Date.parse(COMPARED_ON)).toBeLessThanOrEqual(Date.now());
  });

  it("says what's wrong with a table that isn't filled in", () => {
    const problems = compareProblems([{ id: "levels", rabble: { state: "free" }, mee6: { state: "sometimes" }, dyno: { state: CompareState.FREE_SOME }, carl: { state: "paid", note: "nope" } }], COMPARED_BOTS, PLAN_LIMITS);
    // Three bad cells, and no cell at all for the three other bots.
    expect(problems).toHaveLength(6);
    expect(compareProblems([{ id: "x", rabble: { limit: "nothing" }, mee6: { state: "paid" }, dyno: { state: "paid" }, carl: { state: "paid" }, arcane: { state: "paid" }, probot: { state: "paid" }, yagpdb: { state: "paid" } }], COMPARED_BOTS, PLAN_LIMITS)).toEqual(['The row "x" needs Rabble\'s cell.']);
  });

  it("has every row and note in each language", () => {
    for (const language of LOCALES) {
      const words = text(language);
      for (const key of ["compareTitle", "compareIntro", "compareRow_price", "compareFree", "comparePaid", "compareFreeSome", "compareUnknown", "comparePriceServers", "comparePriceServer", "comparePriceFrom", "compareChecked"]) {
        expect(words[key], `${language} ${key}`).toBeTruthy();
      }
      for (const row of COMPARE_ROWS) {
        expect(words[`compareRow_${row.id}`], `${language} ${row.id}`).toBeTruthy();
      }
      for (const note of COMPARE_NOTES) {
        expect(words[`compareNote_${note}`], `${language} ${note}`).toBeTruthy();
      }
    }
  });
});
