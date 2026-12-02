import { describe, expect, it, vi } from "vitest";
import { buildRankCardSvg, buildWelcomeCardSvg, fitText, hexColor, loadCardFonts, renderRankCard, renderWelcomeCard } from "../src/images/cards.js";
import { welcomeCardData } from "../src/community/welcomeCard.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";

const rank = (overrides = {}) => ({
  name: "Alex 🦋",
  username: "alex",
  level: 12,
  current: 450,
  needed: 900,
  place: 3,
  labels: { level: "Level", rank: "Rank", xp: "XP" },
  numbers: (value) => new Intl.NumberFormat("en").format(value),
  color: "#7c5cff",
  ...overrides,
});

describe("picture cards", () => {
  it("draws the rank card with a bar as full as the level", async () => {
    const fonts = await loadCardFonts();
    const svg = buildRankCardSvg({ rank: rank(), avatar: null, fonts });
    expect(svg).toContain(">Alex<");
    expect(svg).toContain(">@alex<");
    expect(svg).toContain("450 / 900 XP");
    expect(svg).toContain(">#3<");
    expect(svg).toContain(">12<");
    // Half of the 632-pixel track.
    expect(svg).toMatch(/<rect x="262" y="208" width="316" height="36" rx="18" fill="#7c5cff"\/>/);
    expect(buildRankCardSvg({ rank: rank({ current: 0 }), avatar: null, fonts })).not.toMatch(/width="\d+" height="36" rx="18" fill="#7c5cff"/);
  });

  it("falls back to English labels the font can't draw, and cuts long names", async () => {
    const fonts = await loadCardFonts();
    const svg = buildRankCardSvg({ rank: rank({ labels: { level: "المستوى", rank: "الترتيب", xp: "XP" } }), avatar: null, fonts });
    expect(svg).toContain(">LEVEL <");
    expect(svg).toContain(">RANK <");
    const long = fitText("A".repeat(200), fonts.bold.metrics, 38, 400);
    expect(long.endsWith("…")).toBe(true);
    expect(fonts.bold.metrics.width(long, 38)).toBeLessThanOrEqual(400);
  });

  it("escapes names and renders real PNGs", async () => {
    const fonts = await loadCardFonts();
    expect(buildWelcomeCardSvg({ welcome: { title: "WELCOME", name: "<b>&", subtitle: "Member #5 of Test", color: "#000000" }, avatar: null, fonts })).toContain("&#60;b&#62;&#38;");
    const png = await renderRankCard(rank());
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    const welcome = await renderWelcomeCard({ title: "WELCOME", name: "Alex", subtitle: "Member #5 of Test", color: "#7c5cff" });
    expect(welcome.subarray(1, 4).toString()).toBe("PNG");
  }, 20_000);

  it("fills the welcome card in the server's language and colour", () => {
    const settings = new GuildSettings();
    settings.set("1", Setting.BRANDING, { color: 0x112233 });
    const member = { displayName: "Alex", displayAvatarURL: vi.fn(() => "https://cdn.discordapp.com/avatars/1/a.png") };
    expect(welcomeCardData(settings, { id: "1", name: "Rumble", memberCount: 1234, preferredLocale: "de" }, member)).toMatchObject({
      title: "WILLKOMMEN",
      name: "Alex",
      subtitle: "Mitglied Nr. 1.234 von Rumble",
      avatarUrl: "https://cdn.discordapp.com/avatars/1/a.png",
    });
    expect(welcomeCardData(new GuildSettings(), { id: "1", name: "Rumble", memberCount: null, preferredLocale: "en-US" }, member)).toMatchObject({ subtitle: "to Rumble", color: "#7c5cff" });
    expect(hexColor(undefined)).toBe("#5865f2");
  });
});
