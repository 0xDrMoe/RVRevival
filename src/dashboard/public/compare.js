// The "Compared to" table on the home page and the Pro page: Rabble next to
// the most used general-purpose bots, row by row. Runs in the browser and in
// Node (tests, prerender): plain JavaScript only.
//
// Every cell about another bot is a claim about someone else's product, shown
// in public, so each one must come from that bot's own published plans:
//   - Only write what a source says. Where a bot's pages don't say, use
//     UNKNOWN (shown as a dash), never a guess.
//   - When a price or a plan changes, change it here, and set COMPARED_ON to
//     the day you checked every row again. The date is shown under the table.
//   - Rabble's own price and limits are not written here: they are read from
//     planLimits.js, so they can't fall out of step.
// tests/compare.test.js checks the shape.
//
// Sources (checked on COMPARED_ON):
//   MEE6      https://help.mee6.xyz/en/articles/710936-mee6-free-vs-premium-plans-comparison
//             and https://mee6.xyz/premium
//   Dyno      https://dyno.gg/premium
//   Carl-bot  https://carl.gg/get-premium (its Free vs Premium table)
//   Arcane    https://arcane.bot/premium (prices and its table of free and
//             premium limits) and https://docs.arcane.bot/premium
//   ProBot    https://probot.io/premium (prices, "Free for Everyone" list)
//   YAGPDB    https://yagpdb.xyz/premium-perks (its table of free and premium
//             limits) and its store page in Discord's app directory (price)
// Dyno and ProBot publish the same kind of page: what's under "Free for
// Everyone" is free, what's only listed under a paid plan is paid.

export const COMPARED_ON = "2026-12-26";

// What a cell says. A cell is { state, note?, count? }.
export const CompareState = Object.freeze({
  FREE: "free", // on the free plan
  FREE_SOME: "freeSome", // on the free plan, up to `count`
  PAID: "paid", // only on a paid plan
  UNKNOWN: "unknown", // their pages don't say, or they don't have it
});
export const COMPARE_STATES = Object.freeze(Object.values(CompareState));

// Notes under a cell (the dashboard's text is compareNote_<note>).
export const COMPARE_NOTES = Object.freeze(["advancedPaid", "transcriptsPaid", "leavePaid", "voicePaid", "ownBot"]);

// The bots Rabble is compared to, in column order. `price` is the cheapest
// paid plan for one server by the month, in US cents (null when it couldn't
// be confirmed: shown as a dash); `from` when dearer plans exist.
export const COMPARED_BOTS = Object.freeze([
  Object.freeze({ id: "mee6", name: "MEE6", price: 1199, from: false }),
  Object.freeze({ id: "dyno", name: "Dyno", price: 599, from: true }),
  Object.freeze({ id: "carl", name: "Carl-bot", price: 799, from: false }),
  Object.freeze({ id: "arcane", name: "Arcane", price: 700, from: false }),
  Object.freeze({ id: "probot", name: "ProBot", price: 599, from: true }),
  Object.freeze({ id: "yagpdb", name: "YAGPDB", price: 499, from: false }),
]);

const free = (note) => Object.freeze(note ? { state: CompareState.FREE, note } : { state: CompareState.FREE });
const some = (count) => Object.freeze({ state: CompareState.FREE_SOME, count });
const paid = (note) => Object.freeze(note ? { state: CompareState.PAID, note } : { state: CompareState.PAID });
const unknown = Object.freeze({ state: CompareState.UNKNOWN });

// One row per feature (the dashboard's text is compareRow_<id>). `rabble` is
// Rabble's cell; { limit: key } reads the free limit from planLimits.js.
export const COMPARE_ROWS = Object.freeze([
  Object.freeze({ id: "moderation", rabble: free(), mee6: paid(), dyno: free("advancedPaid"), carl: free(), arcane: free(), probot: free("advancedPaid"), yagpdb: free() }),
  Object.freeze({ id: "levels", rabble: free(), mee6: paid(), dyno: paid(), carl: paid(), arcane: free("voicePaid"), probot: paid(), yagpdb: unknown }),
  Object.freeze({ id: "welcome", rabble: free(), mee6: paid(), dyno: free(), carl: free("leavePaid"), arcane: free(), probot: unknown, yagpdb: unknown }),
  Object.freeze({ id: "tickets", rabble: free(), mee6: free("transcriptsPaid"), dyno: free(), carl: unknown, arcane: unknown, probot: free(), yagpdb: free() }),
  Object.freeze({ id: "rolePanels", rabble: Object.freeze({ limit: "rolePanels" }), mee6: paid(), dyno: some(3), carl: free(), arcane: some(10), probot: some(3), yagpdb: unknown }),
  Object.freeze({ id: "alerts", rabble: Object.freeze({ limit: "feeds" }), mee6: paid(), dyno: paid(), carl: some(7), arcane: some(2), probot: paid(), yagpdb: some(15) }),
  Object.freeze({ id: "customCommands", rabble: Object.freeze({ limit: "tags" }), mee6: paid(), dyno: some(25), carl: unknown, arcane: some(5), probot: some(25), yagpdb: some(100) }),
  Object.freeze({ id: "autoroles", rabble: Object.freeze({ limit: "autoroles" }), mee6: unknown, dyno: some(3), carl: unknown, arcane: some(1), probot: some(3), yagpdb: some(1) }),
  Object.freeze({ id: "counters", rabble: Object.freeze({ limit: "statCounters" }), mee6: paid(), dyno: unknown, carl: unknown, arcane: some(3), probot: unknown, yagpdb: unknown }),
  Object.freeze({ id: "giveaways", rabble: free(), mee6: paid(), dyno: some(3), carl: unknown, arcane: unknown, probot: some(3), yagpdb: unknown }),
  Object.freeze({ id: "birthdays", rabble: free(), mee6: paid(), dyno: unknown, carl: unknown, arcane: unknown, probot: unknown, yagpdb: unknown }),
  Object.freeze({ id: "sticky", rabble: free(), mee6: unknown, dyno: unknown, carl: paid(), arcane: unknown, probot: unknown, yagpdb: unknown }),
  Object.freeze({ id: "branding", rabble: paid("ownBot"), mee6: paid(), dyno: paid(), carl: paid(), arcane: paid(), probot: unknown, yagpdb: paid() }),
]);

// What's wrong with the table, as a list of plain sentences (empty when fine).
export function compareProblems(rows = COMPARE_ROWS, bots = COMPARED_BOTS, limits = {}) {
  const problems = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(COMPARED_ON) || Number.isNaN(Date.parse(COMPARED_ON))) {
    problems.push("COMPARED_ON should be a day, like 2026-12-25.");
  }
  for (const bot of bots) {
    if (!/^[a-z0-9]+$/.test(bot.id) || !bot.name || (bot.price !== null && (!Number.isInteger(bot.price) || bot.price <= 0))) {
      problems.push(`The bot "${bot.id}" needs an id, a name and a price in cents (or null).`);
    }
  }
  const cellOk = (cell) =>
    Boolean(cell) &&
    COMPARE_STATES.includes(cell.state) &&
    (cell.note === undefined || COMPARE_NOTES.includes(cell.note)) &&
    (cell.state !== CompareState.FREE_SOME || (Number.isInteger(cell.count) && cell.count > 0));
  const seen = new Set();
  for (const row of rows) {
    if (!/^[a-zA-Z]+$/.test(row.id ?? "") || seen.has(row.id)) {
      problems.push(`The row "${row.id}" needs an id of its own.`);
    }
    seen.add(row.id);
    if (!(row.rabble?.limit ? row.rabble.limit in limits : cellOk(row.rabble))) {
      problems.push(`The row "${row.id}" needs Rabble's cell.`);
    }
    for (const bot of bots) {
      if (!cellOk(row[bot.id])) {
        problems.push(`The row "${row.id}" needs a cell for ${bot.name}.`);
      }
    }
  }
  return problems;
}
