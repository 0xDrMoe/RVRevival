// What the bot couldn't do for lack of a permission, kept for the Problems page.
import { PermissionFlagsBits } from "discord.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BotProblemStore, KEEP_DAYS, NOTE_EVERY_MS } from "../src/logs/botProblems.js";
import { reportMissingPermissions, setPermissionReportRecorder, setPermissionReportSink } from "../src/permissions/botAccess.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { G1, G2, ORIGIN, proDashboard } from "./helpers/proDashboard.js";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 10, 12);

describe("the problems store", () => {
  let db;
  let store;
  beforeEach(() => {
    db = openDatabase();
    store = new BotProblemStore(db);
  });
  afterEach(() => closeDatabase(db));

  it("keeps one row per problem, with when it first and last happened", () => {
    const problem = { guildId: "1", feature: "welcome", channelId: "5", permissions: ["ViewChannel", "SendMessages"] };
    expect(store.note(problem, NOW - DAY)).toBe(true);
    // The same problem moments later isn't written again.
    expect(store.note(problem, NOW - DAY + 1000)).toBe(false);
    // The same permissions in another order are the same problem.
    expect(store.note({ ...problem, permissions: ["SendMessages", "ViewChannel"] }, NOW - DAY + NOTE_EVERY_MS)).toBe(true);
    store.note({ guildId: "1", feature: "levels", permissions: ["ManageRoles"] }, NOW);
    store.note({ guildId: "2", feature: "levels", permissions: ["ManageRoles"] }, NOW);
    expect(store.list("1", NOW)).toEqual([
      { feature: "levels", channelId: null, permissions: ["ManageRoles"], firstAt: NOW, lastAt: NOW },
      { feature: "welcome", channelId: "5", permissions: ["SendMessages", "ViewChannel"], firstAt: NOW - DAY, lastAt: NOW - DAY + NOTE_EVERY_MS },
    ]);
  });

  it("ignores a report with nothing in it", () => {
    expect(store.note({ guildId: "1", feature: "welcome", permissions: [] }, NOW)).toBe(false);
    expect(store.note({ guildId: "1", feature: "", permissions: ["ManageRoles"] }, NOW)).toBe(false);
    expect(store.list("1", NOW)).toEqual([]);
  });

  it("drops problems not seen for a month, and clears one server's list", () => {
    store.note({ guildId: "1", feature: "welcome", permissions: ["SendMessages"] }, NOW - (KEEP_DAYS + 1) * DAY);
    store.note({ guildId: "1", feature: "levels", permissions: ["ManageRoles"] }, NOW);
    store.note({ guildId: "2", feature: "levels", permissions: ["ManageRoles"] }, NOW);
    expect(store.list("1", NOW).map((problem) => problem.feature)).toEqual(["levels"]);
    expect(store.prune(NOW)).toBe(1);
    expect(store.clear("1")).toBe(1);
    expect(store.list("1", NOW)).toEqual([]);
    expect(store.list("2", NOW)).toHaveLength(1);
    // Still wrong after a clear: it comes straight back.
    expect(store.note({ guildId: "1", feature: "levels", permissions: ["ManageRoles"] }, NOW + 1000)).toBe(true);
  });
});

describe("a skipped action", () => {
  afterEach(() => {
    setPermissionReportRecorder(null);
    setPermissionReportSink(null);
  });

  it("is handed to the recorder every time, not only when staff are told", () => {
    const seen = [];
    setPermissionReportSink(null);
    setPermissionReportRecorder((problem) => seen.push(problem));
    const guild = { id: "1", preferredLocale: "en-US" };
    const report = () => reportMissingPermissions(guild, { feature: "automod", permissions: [PermissionFlagsBits.ManageMessages], channel: { id: "5" } });
    expect(report()).toBe(true);
    // Staff were told moments ago, so this one is quiet, but still recorded.
    expect(report()).toBe(false);
    expect(seen).toEqual([
      { guildId: "1", feature: "automod", channelId: "5", permissions: ["ManageMessages"] },
      { guildId: "1", feature: "automod", channelId: "5", permissions: ["ManageMessages"] },
    ]);
  });

  it("is still reported when the recorder fails", () => {
    setPermissionReportRecorder(() => {
      throw new Error("disk full");
    });
    expect(reportMissingPermissions({ id: "9", preferredLocale: "en-US" }, { feature: "levels", permissions: ["ManageRoles"] })).toBe(true);
  });
});

describe("the Problems page's API", () => {
  let app;
  afterEach(async () => {
    await app?.close();
  });

  it("lists a server's problems for people who manage it, and clears them", async () => {
    let db;
    let login;
    ({ app, db, login } = await proDashboard());
    new BotProblemStore(db).note({ guildId: G1, feature: "welcome", channelId: "800000000000000001", permissions: ["SendMessages"] });
    const cookies = await login();
    const listed = await app.inject({ method: "GET", url: `/api/guilds/${G1}/problems`, cookies });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toMatchObject({ keepDays: KEEP_DAYS, problems: [{ feature: "welcome", channelId: "800000000000000001", permissions: ["SendMessages"] }] });
    expect((await app.inject({ method: "GET", url: `/api/guilds/${G2}/problems`, cookies })).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: `/api/guilds/${G1}/problems` })).statusCode).toBe(401);
    const cleared = await app.inject({ method: "DELETE", url: `/api/guilds/${G1}/problems`, cookies, headers: { origin: ORIGIN } });
    expect(cleared.json()).toEqual({ problems: [], cleared: 1 });
    expect((await app.inject({ method: "GET", url: `/api/guilds/${G1}/problems`, cookies })).json().problems).toEqual([]);
  });
});
