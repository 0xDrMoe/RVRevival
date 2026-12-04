import { describe, expect, it } from "vitest";
import { LIMIT_KEYS } from "../src/dashboard/public/planLimits.js";
import { checkPlanLimits, InvalidSetting } from "../src/dashboard/settingsRules.js";
import {
  ceilingFor,
  exceedsLimit,
  limitFor,
  limitOf,
  limitValues,
  Plan,
  PLAN_LIMITS,
  PlanStore,
  planOf,
  proNote,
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
    expect(limitFor(Plan.FREE, "feeds")).toBe(10);
    expect(limitFor(Plan.FREE, "tags")).toBe(25);
    expect(limitFor(Plan.FREE, "quotes")).toBe(1_000);
    expect(limitFor(Plan.FREE, "autoCloseHours")).toBe(14 * 24);
    expect(limitFor(Plan.FREE, "purgeMessages")).toBe(100);
    expect(limitFor(Plan.FREE, "musicQueue")).toBe(500);
    expect(limitFor(Plan.PRO, "feeds")).toBe(20);
    // Saved lists are still read up to what earlier versions allowed.
    expect(ceilingFor("feeds")).toBe(50);
    for (const entry of Object.values(PLAN_LIMITS)) {
      expect(entry.pro).toBeGreaterThan(entry.free);
      expect(entry.kept).toBeGreaterThanOrEqual(entry.pro);
    }
    // Unknown plans count as free, unknown limits are a mistake.
    expect(limitFor("gold", "feeds")).toBe(10);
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
    expect(limitOf(GUILD_ID, "tags")).toBe(25);
    usePlanStore({ plan: (id) => (id === GUILD_ID ? Plan.PRO : Plan.FREE) });
    expect(limitOf(GUILD_ID, "tags")).toBe(50);
    expect(limitOf(OTHER_ID, "tags")).toBe(25);
    expect(planOf(null)).toBe(Plan.FREE);
    usePlanStore({
      plan: () => {
        throw new Error("database is locked");
      },
    });
    expect(planOf(GUILD_ID)).toBe(Plan.FREE);
  });

  it("says Pro raises a limit only to servers without it", () => {
    expect(proNote("en", OTHER_ID, "tags")).toBe(" Pro raises this to 50.");
    expect(limitValues("en", OTHER_ID, "tags", { name: "x" })).toEqual({ name: "x", max: 25, note: " Pro raises this to 50." });
    expect(refusesMore(OTHER_ID, "tags", 26, 0)).toBe(true);
    usePlanStore({ plan: () => Plan.PRO });
    expect(proNote("en", GUILD_ID, "tags")).toBe("");
    expect(refusesMore(GUILD_ID, "tags", 26, 0)).toBe(false);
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
    expect(error).toMatchObject({ key: "api_planLimit", values: { limit: 50, pro: 100 } });
  });

  it("lets Pro add more, and lets a server over its limit keep what it has", () => {
    expect(() => checkPlanLimits(Setting.AUTOMOD, automod(100), { plan: Plan.PRO })).not.toThrow();
    expect(() => checkPlanLimits(Setting.AUTOMOD, automod(101), { plan: Plan.PRO })).toThrow(expect.objectContaining({ key: "api_planLimitPro" }));
    const saved = () => automod(80);
    expect(() => checkPlanLimits(Setting.AUTOMOD, automod(80), { saved })).not.toThrow();
    expect(() => checkPlanLimits(Setting.AUTOMOD, automod(70), { saved })).not.toThrow();
    expect(() => checkPlanLimits(Setting.AUTOMOD, automod(81), { saved })).toThrow(InvalidSetting);
    expect(() => checkPlanLimits(Setting.TAGS, Array.from({ length: 26 }, () => ({})))).toThrow(InvalidSetting);
    expect(() => checkPlanLimits(Setting.TICKET_SUPPORT, { autoCloseHours: 15 * 24 })).toThrow(InvalidSetting);
    expect(() => checkPlanLimits(Setting.TICKET_SUPPORT, { autoCloseHours: 15 * 24 }, { plan: Plan.PRO })).not.toThrow();
  });
});
