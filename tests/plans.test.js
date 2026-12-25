import { describe, expect, it } from "vitest";
import { LIMIT_KEYS, LOWERED_LIMITS } from "../src/dashboard/public/planLimits.js";
import { checkPlanLimits, InvalidSetting } from "../src/dashboard/settingsRules.js";
import {
  ceilingFor,
  exceedsLimit,
  LEGACY_PLAN,
  legacyOf,
  limitFor,
  limitOf,
  limitPlanOf,
  limitsOf,
  limitValues,
  Plan,
  PLAN_LIMITS,
  PlanStore,
  planOf,
  proNote,
  proRaises,
  ProSource,
  refusesMore,
  TRIAL_DAYS,
  TrialUnavailable,
  usePlanStore,
} from "../src/plans/plans.js";
import { Setting } from "../src/settings/guildSettings.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";

const GUILD_ID = "900000000000000001";
const OTHER_ID = "900000000000000002";
const DEV_ID = "300000000000000001";
const DAY = 24 * 60 * 60 * 1000;

describe("plan limits", () => {
  it("gives every limit a free and a higher-or-equal Pro value, and a label", () => {
    expect(LIMIT_KEYS.length).toBeGreaterThan(25);
    for (const key of LIMIT_KEYS) {
      const { free, pro, label, group } = PLAN_LIMITS[key];
      expect(Number.isInteger(free) && free > 0, key).toBe(true);
      expect(pro, key).toBeGreaterThanOrEqual(free);
      expect(label, key).toBeTruthy();
      expect(group, key).toBeTruthy();
    }
  });

  it("uses the numbers decided for the free plan", () => {
    expect(limitFor(Plan.FREE, "feeds")).toBe(3);
    expect(limitFor(Plan.FREE, "tags")).toBe(15);
    expect(limitFor(Plan.FREE, "quotes")).toBe(1_000);
    expect(limitFor(Plan.FREE, "autoCloseHours")).toBe(14 * 24);
    expect(limitFor(Plan.FREE, "purgeMessages")).toBe(100);
    expect(limitFor(Plan.FREE, "musicQueue")).toBe(500);
    expect(limitFor(Plan.PRO, "feeds")).toBe(25);
    // Saved lists are still read up to what earlier versions allowed.
    expect(ceilingFor("feeds")).toBe(50);
    for (const entry of Object.values(PLAN_LIMITS)) {
      expect(entry.pro).toBeGreaterThan(entry.free);
      expect(entry.kept).toBeGreaterThanOrEqual(entry.pro);
      // A grandfathered server never has less than free, or more than was ever saved.
      expect(entry.legacy).toBeGreaterThanOrEqual(entry.free);
      expect(entry.kept).toBeGreaterThanOrEqual(entry.legacy);
    }
    // The free limits from before 3.62.0, for grandfathered servers.
    expect(limitFor(LEGACY_PLAN, "feeds")).toBe(10);
    expect(limitFor(LEGACY_PLAN, "tags")).toBe(25);
    expect(limitFor(LEGACY_PLAN, "quotes")).toBe(1_000);
    expect(LOWERED_LIMITS).toEqual({
      feeds: [10, 3],
      tags: [25, 15],
      autoResponders: [25, 10],
      scheduledMessages: [25, 5],
      rolePanels: [5, 3],
      levelRewards: [10, 5],
      statCounters: [5, 2],
      polls: [5, 3],
      ticketPanels: [5, 2],
    });
    expect(proRaises(LEGACY_PLAN, "feeds")).toBe(true);
    // Unknown plans count as free, unknown limits are a mistake.
    expect(limitFor("gold", "feeds")).toBe(3);
    expect(() => limitFor(Plan.FREE, "nope")).toThrow(/nope/);
  });

  it("lets a server over its limit keep what it has and remove things, but not add", () => {
    expect(exceedsLimit(11, 10)).toBe(true);
    expect(exceedsLimit(10, 10)).toBe(false);
    expect(exceedsLimit(14, 10, 15)).toBe(false);
    expect(exceedsLimit(15, 10, 15)).toBe(false);
    expect(exceedsLimit(16, 10, 15)).toBe(true);
  });
});

describe("each server's plan", () => {
  const withStore = (run) => {
    const db = openDatabase();
    let clock = 1_000_000;
    const store = new PlanStore(db, { now: () => clock });
    try {
      run(store, (ms) => (clock += ms), () => clock);
    } finally {
      closeDatabase(db);
    }
  };

  it("starts every server on free, with its trial available", () => {
    withStore((store) => {
      expect(store.get(GUILD_ID)).toMatchObject({ plan: Plan.FREE, source: null, trialUsed: false, trialAvailable: true });
      expect(store.proGuildIds()).toEqual(new Set());
    });
  });

  it("gives Pro by a developer grant, with or without an end, and takes it away", () => {
    withStore((store, advance, now) => {
      store.grant(GUILD_ID, Plan.PRO, { by: DEV_ID, note: `  Partner ${"x".repeat(300)}` });
      const granted = store.get(GUILD_ID);
      expect(granted).toMatchObject({ plan: Plan.PRO, source: ProSource.GRANT, expiresAt: null, updatedBy: DEV_ID, trialAvailable: false });
      expect(granted.note).toHaveLength(200);
      expect(store.proGuildIds()).toEqual(new Set([GUILD_ID]));

      store.grant(OTHER_ID, Plan.PRO, { expiresAt: now() + DAY });
      advance(DAY + 1);
      expect(store.plan(OTHER_ID)).toBe(Plan.FREE);
      expect(store.proGuildIds()).toEqual(new Set([GUILD_ID]));

      store.grant(GUILD_ID, Plan.FREE, { by: DEV_ID });
      expect(store.get(GUILD_ID)).toMatchObject({ plan: Plan.FREE, trialAvailable: true });
    });
  });

  it("gives each server one free trial", () => {
    withStore((store, advance, now) => {
      const started = store.startTrial(GUILD_ID, { by: DEV_ID });
      expect(started).toMatchObject({ plan: Plan.PRO, source: ProSource.TRIAL, expiresAt: now() + TRIAL_DAYS * DAY, trialUsed: true });
      expect(() => store.startTrial(GUILD_ID)).toThrow(expect.objectContaining({ reason: "has-pro" }));

      advance(TRIAL_DAYS * DAY + 1);
      expect(store.get(GUILD_ID)).toMatchObject({ plan: Plan.FREE, trialUsed: true, trialAvailable: false });
      expect(() => store.startTrial(GUILD_ID)).toThrow(TrialUnavailable);

      // A grant and taking it away again don't give the trial back.
      store.grant(GUILD_ID, Plan.PRO);
      store.grant(GUILD_ID, Plan.FREE);
      expect(store.get(GUILD_ID)).toMatchObject({ plan: Plan.FREE, trialUsed: true, trialAvailable: false });

      store.grant(OTHER_ID, Plan.PRO);
      expect(() => store.startTrial(OTHER_ID)).toThrow(expect.objectContaining({ reason: "has-pro" }));
    });
  });

  it("is read by every check, and reads as free when it can't be read", () => {
    expect(planOf(GUILD_ID)).toBe(Plan.FREE);
    expect(limitOf(GUILD_ID, "tags")).toBe(15);
    usePlanStore({ plan: (id) => (id === GUILD_ID ? Plan.PRO : Plan.FREE) });
    expect(limitOf(GUILD_ID, "tags")).toBe(100);
    expect(limitOf(OTHER_ID, "tags")).toBe(15);
    expect(planOf(null)).toBe(Plan.FREE);
    usePlanStore({
      plan: () => {
        throw new Error("database is locked");
      },
    });
    expect(planOf(GUILD_ID)).toBe(Plan.FREE);
  });

  it("says Pro raises a limit only to servers without it", () => {
    expect(proNote("en", OTHER_ID, "tags")).toBe(" Pro raises this to 100.");
    expect(limitValues("en", OTHER_ID, "tags", { name: "x" })).toEqual({ name: "x", max: 15, note: " Pro raises this to 100." });
    expect(refusesMore(OTHER_ID, "tags", 16, 0)).toBe(true);
    usePlanStore({ plan: () => Plan.PRO });
    expect(proNote("en", GUILD_ID, "tags")).toBe("");
    expect(refusesMore(GUILD_ID, "tags", 26, 0)).toBe(false);
  });

  it("keeps the earlier free limits for a grandfathered server, until it has Pro", () => {
    usePlanStore({ plan: () => Plan.FREE, legacy: (id) => id === GUILD_ID });
    expect(legacyOf(GUILD_ID)).toBe(true);
    expect(limitPlanOf(GUILD_ID)).toBe(LEGACY_PLAN);
    expect(limitPlanOf(OTHER_ID)).toBe(Plan.FREE);
    expect(limitOf(GUILD_ID, "tags")).toBe(25);
    expect(limitOf(OTHER_ID, "tags")).toBe(15);
    expect(limitsOf(GUILD_ID)).toMatchObject({ feeds: 10, ticketPanels: 5, quotes: 1_000 });
    expect(refusesMore(GUILD_ID, "tags", 25, 0)).toBe(false);
    expect(refusesMore(GUILD_ID, "tags", 26, 0)).toBe(true);
    expect(proNote("en", GUILD_ID, "tags")).toBe(" Pro raises this to 100.");
    // Pro's limits are higher still.
    usePlanStore({ plan: () => Plan.PRO, legacy: () => true });
    expect(limitPlanOf(GUILD_ID)).toBe(Plan.PRO);
    expect(limitOf(GUILD_ID, "tags")).toBe(100);
    // A store that can't be read takes nothing away and gives nothing.
    usePlanStore({
      plan: () => Plan.FREE,
      legacy: () => {
        throw new Error("database is locked");
      },
    });
    expect(legacyOf(GUILD_ID)).toBe(false);
    expect(legacyOf(null)).toBe(false);
  });
});

describe("plan limits on dashboard settings", () => {
  const words = (count) => Array.from({ length: count }, (_, index) => `word${index}`);
  const automod = (count) => ({ rules: { bannedWords: { words: words(count) } } });

  it("refuses adding over the free limit, with a note that Pro raises it", () => {
    expect(() => checkPlanLimits(Setting.AUTOMOD, automod(50))).not.toThrow();
    let error;
    try {
      checkPlanLimits(Setting.AUTOMOD, automod(51));
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(InvalidSetting);
    expect(error).toMatchObject({ key: "api_planLimit", values: { limit: 50, pro: 250 } });
  });

  it("lets Pro add more, and lets a server over its limit keep what it has", () => {
    expect(() => checkPlanLimits(Setting.AUTOMOD, automod(250), { plan: Plan.PRO })).not.toThrow();
    expect(() => checkPlanLimits(Setting.AUTOMOD, automod(251), { plan: Plan.PRO })).toThrow(expect.objectContaining({ key: "api_planLimitPro" }));
    // A grandfathered server adds up to the earlier free limit.
    expect(() => checkPlanLimits(Setting.TAGS, Array.from({ length: 16 }, () => ({})))).toThrow(InvalidSetting);
    expect(() => checkPlanLimits(Setting.TAGS, Array.from({ length: 25 }, () => ({})), { plan: LEGACY_PLAN })).not.toThrow();
    const saved = () => automod(80);
    expect(() => checkPlanLimits(Setting.AUTOMOD, automod(80), { saved })).not.toThrow();
    expect(() => checkPlanLimits(Setting.AUTOMOD, automod(70), { saved })).not.toThrow();
    expect(() => checkPlanLimits(Setting.AUTOMOD, automod(81), { saved })).toThrow(InvalidSetting);
    expect(() => checkPlanLimits(Setting.TAGS, Array.from({ length: 26 }, () => ({})))).toThrow(InvalidSetting);
    expect(() => checkPlanLimits(Setting.TICKET_SUPPORT, { autoCloseHours: 15 * 24 })).toThrow(InvalidSetting);
    expect(() => checkPlanLimits(Setting.TICKET_SUPPORT, { autoCloseHours: 15 * 24 }, { plan: Plan.PRO })).not.toThrow();
  });
});
