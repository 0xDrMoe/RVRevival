import { afterEach, describe, expect, it } from "vitest";
import { buildRankCardSvg, loadCardFonts } from "../src/images/cards.js";
import { PlanStore, supporterBadgeOf, SupporterBadge, useLaunchOfferEnd, usePlanStore } from "../src/plans/plans.js";
import { Provider } from "../src/plans/subscriptions.js";
import { checkQuoteOptions, normalizeQuoteOptions } from "../src/quotes/options.js";
import { PRO_THEMES, shownStyle, THEME_NAMES, themesFor } from "../src/quotes/style.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";

const EARLY = "300000000000000011";
const LATER = "300000000000000012";
const NOBODY = "300000000000000013";

afterEach(() => {
  usePlanStore(null);
  useLaunchOfferEnd(null);
});

describe("supporter badges", () => {
  it("marks early supporters for life and current supporters while they have Pro", () => {
    let time = 1_000;
    const db = openDatabase();
    try {
      const plans = new PlanStore(db, { now: () => time });
      usePlanStore(plans);
      useLaunchOfferEnd(5_000);
      plans.subscriptions.save({ provider: Provider.STRIPE, externalId: "sub_early", userId: EARLY, status: "active" });
      time = 9_000;
      plans.subscriptions.save({ provider: Provider.STRIPE, externalId: "sub_later", userId: LATER, status: "active" });
      expect(supporterBadgeOf(EARLY)).toBe(SupporterBadge.EARLY);
      expect(supporterBadgeOf(LATER)).toBe(SupporterBadge.SUPPORTER);
      expect(supporterBadgeOf(NOBODY)).toBeNull();
      // The early badge stays after Pro ends; the supporter one goes.
      plans.subscriptions.save({ provider: Provider.STRIPE, externalId: "sub_early", userId: EARLY, status: "ended" });
      plans.subscriptions.save({ provider: Provider.STRIPE, externalId: "sub_later", userId: LATER, status: "ended" });
      expect(supporterBadgeOf(EARLY)).toBe(SupporterBadge.EARLY);
      expect(supporterBadgeOf(LATER)).toBeNull();
      // Without a launch offer there are only supporter badges.
      useLaunchOfferEnd(null);
      expect(supporterBadgeOf(EARLY)).toBeNull();
    } finally {
      closeDatabase(db);
    }
  });

  it("draws the badge on the rank card", async () => {
    const fonts = await loadCardFonts();
    const rank = { name: "Alex", username: "alex", level: 3, current: 5, needed: 10, place: 1, labels: { level: "Level", rank: "Rank", xp: "XP" }, numbers: String, color: "#7c5cff" };
    expect(buildRankCardSvg({ rank, avatar: null, fonts })).not.toContain("supporterBadge");
    const svg = buildRankCardSvg({ rank: { ...rank, badge: { text: "Early supporter", english: "Early supporter" } }, avatar: null, fonts });
    expect(svg).toContain("url(#supporterBadge)");
    expect(svg).toContain("EARLY SUPPORTER");
  });
});

describe("Pro quote themes", () => {
  it("lists Pro themes for Pro servers only and draws them in mono without Pro", () => {
    expect(PRO_THEMES).toEqual(["gold", "aurora", "neon", "midnight"]);
    expect(themesFor(true)).toEqual(THEME_NAMES);
    expect(themesFor(false).some((name) => PRO_THEMES.includes(name))).toBe(false);
    const gold = { theme: "gold", light: false, color: false, bold: false, font: "sans" };
    expect(shownStyle(gold, true).theme).toBe("gold");
    expect(shownStyle(gold, false).theme).toBe("mono");
    expect(shownStyle({ ...gold, theme: "ocean" }, false).theme).toBe("ocean");
  });

  it("needs Pro to pick one as the server's default, but keeps a saved one", () => {
    const server = { isRole: () => true, isChannel: () => true };
    const options = { ...normalizeQuoteOptions(null), style: { theme: "neon", light: false, color: false, bold: false, font: "sans" } };
    expect(() => checkQuoteOptions(options, server)).toThrow(/Pro extra/);
    expect(checkQuoteOptions(options, { ...server, pro: true }).style.theme).toBe("neon");
    expect(checkQuoteOptions({ ...options, enabled: false }, { ...server, saved: options }).style.theme).toBe("neon");
  });
});
