import { afterEach, describe, expect, it } from "vitest";
import {
  CardBackgroundStore,
  cardLookFor,
  CARD_STYLES,
  checkBackground,
  checkCardLook,
  describeCardLook,
  InvalidCardLook,
  MAX_BACKGROUND_BYTES,
  normalizeCardLook,
  useCardBackgrounds,
} from "../src/images/cardLook.js";
import { buildRankCardSvg, buildWelcomeCardSvg, loadCardFonts, renderRankCard } from "../src/images/cards.js";
import { Plan, usePlanStore } from "../src/plans/plans.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { checkSettingChanges } from "../src/dashboard/settingsRules.js";

const GUILD_ID = "900000000000000001";
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const PNG = `data:image/png;base64,${PNG_BYTES.toString("base64")}`;
const server = (plan, saved = null) => ({ guildId: GUILD_ID, channels: [], roles: [], plan, saved: () => saved });

afterEach(() => {
  useCardBackgrounds(null);
  usePlanStore(null);
});

describe("card looks", () => {
  it("fills in classic for anything unknown", () => {
    expect(normalizeCardLook(undefined)).toEqual({ rank: { style: "classic" }, welcome: { style: "classic" } });
    expect(normalizeCardLook({ rank: { style: "monarch" }, welcome: { style: "nope" } })).toEqual({ rank: { style: "monarch" }, welcome: { style: "classic" } });
    expect(describeCardLook({ rank: { style: "aurora" } })).toBe("rank: aurora, welcome: classic");
  });

  it("lets every server pick the free styles and only Pro pick the Pro ones", () => {
    expect(checkCardLook({ rank: { style: "aurora" } })).toEqual({ rank: { style: "aurora" }, welcome: { style: "classic" } });
    expect(() => checkCardLook({ rank: { style: "monarch" } })).toThrow(/Pro extra/);
    expect(checkCardLook({ rank: { style: "monarch" } }, { plan: Plan.PRO }).rank.style).toBe("monarch");
    expect(() => checkCardLook({ rank: { style: "bogus" } }, { plan: Plan.PRO })).toThrow(InvalidCardLook);
    // Pro ended: the saved Pro style can stay while the other card changes.
    expect(checkCardLook({ rank: { style: "monarch" }, welcome: { style: "aurora" } }, { saved: { rank: { style: "monarch" } } })).toEqual({
      rank: { style: "monarch" },
      welcome: { style: "aurora" },
    });
  });

  it("is checked by the dashboard's settings rules", () => {
    expect(checkSettingChanges({ [Setting.CARD_LOOK]: { welcome: { style: "aurora" } } }, server(Plan.FREE))[Setting.CARD_LOOK].welcome.style).toBe("aurora");
    expect(() => checkSettingChanges({ [Setting.CARD_LOOK]: { welcome: { style: "neon" } } }, server(Plan.FREE))).toThrow(/Pro extra/);
    expect(checkSettingChanges({ [Setting.CARD_LOOK]: { welcome: { style: "neon" } } }, server(Plan.PRO))[Setting.CARD_LOOK].welcome.style).toBe("neon");
  });

  it("accepts real PNG, JPEG and WebP backgrounds only", () => {
    expect(checkBackground(PNG)).toEqual({ type: "image/png", bytes: PNG_BYTES });
    expect(() => checkBackground("data:image/gif;base64,R0lGODlh")).toThrow(InvalidCardLook);
    expect(() => checkBackground(`data:image/jpeg;base64,${PNG_BYTES.toString("base64")}`)).toThrow(/real picture/);
    const huge = `data:image/png;base64,${Buffer.concat([PNG_BYTES, Buffer.alloc(MAX_BACKGROUND_BYTES)]).toString("base64")}`;
    expect(() => checkBackground(huge)).toThrow(/too big/);
  });

  it("draws Pro styles and backgrounds only while the server has Pro, and keeps them saved", async () => {
    const db = openDatabase();
    try {
      const store = new CardBackgroundStore(db, { now: () => 1000 });
      useCardBackgrounds(store);
      store.set(GUILD_ID, "rank", checkBackground(PNG), { by: "1" });
      expect(store.saved(GUILD_ID)).toEqual({ rank: 1000, welcome: null });
      const settings = new GuildSettings();
      await settings.set(GUILD_ID, Setting.CARD_LOOK, { rank: { style: "monarch" } });

      const free = cardLookFor(settings, GUILD_ID, "rank");
      expect(free.name).toBe("classic");
      expect(free.background).toBeNull();

      usePlanStore({ plan: () => Plan.PRO });
      const pro = cardLookFor(settings, GUILD_ID, "rank");
      expect(pro.name).toBe("monarch");
      expect(pro.style).toBe(CARD_STYLES.monarch);
      expect(pro.background).toEqual({ type: "image/png", base64: PNG_BYTES.toString("base64") });
      expect(cardLookFor(settings, GUILD_ID, "welcome").background).toBeNull();

      expect(store.remove(GUILD_ID, "rank")).toBe(true);
      expect(store.remove(GUILD_ID, "rank")).toBe(false);
    } finally {
      closeDatabase(db);
    }
  });

  it("puts the style's colours and the picture into the cards", async () => {
    const fonts = await loadCardFonts();
    const rank = {
      name: "Alex",
      username: "alex",
      level: 3,
      current: 5,
      needed: 10,
      place: 1,
      labels: { level: "Level", rank: "Rank", xp: "XP" },
      numbers: String,
      color: "#7c5cff",
      look: { style: CARD_STYLES.monarch, background: { type: "image/png", base64: "AAAA" } },
    };
    const svg = buildRankCardSvg({ rank, avatar: null, fonts });
    expect(svg).toContain(`fill="${CARD_STYLES.monarch.base}"`);
    expect(svg).toContain("data:image/png;base64,AAAA");
    expect(svg).toContain(`fill="${CARD_STYLES.monarch.ring}"`);
    const welcome = buildWelcomeCardSvg({ welcome: { title: "WELCOME", name: "Alex", subtitle: "Hi", color: "#7c5cff", look: { style: CARD_STYLES.neon, background: null } }, avatar: null, fonts });
    expect(welcome).toContain(CARD_STYLES.neon.base);
    // The classic look is the card as it always was.
    const classic = buildWelcomeCardSvg({ welcome: { title: "WELCOME", name: "Alex", subtitle: "Hi", color: "#7c5cff", look: { style: CARD_STYLES.classic, background: null } }, avatar: null, fonts });
    expect(classic).toBe(buildWelcomeCardSvg({ welcome: { title: "WELCOME", name: "Alex", subtitle: "Hi", color: "#7c5cff" }, avatar: null, fonts }));
    const png = await renderRankCard({ ...rank, look: { style: CARD_STYLES.aurora, background: null } });
    expect(png.subarray(1, 4).toString()).toBe("PNG");
  }, 20_000);
});
