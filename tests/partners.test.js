import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { partnerApplyUrl } from "../src/config.js";
import { PARTNER_LINK_KINDS, PARTNER_TONES, PARTNERS } from "../src/dashboard/public/partners.js";

const english = JSON.parse(readFileSync(new URL("../src/dashboard/public/locales/en.json", import.meta.url), "utf8"));
const publicFile = (path) => new URL(`../src/dashboard/public${path}`, import.meta.url);

describe("partners", () => {
  it("has well-formed entries with unique ids", () => {
    const ids = PARTNERS.map((partner) => partner.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const partner of PARTNERS) {
      expect(partner.id).toMatch(/^[a-z0-9]+$/);
      expect(partner.name.trim()).not.toBe("");
      expect(PARTNER_TONES, partner.id).toContain(partner.tone);
      expect(partner.since, partner.id).toMatch(/^\d{4}-(0[1-9]|1[0-2])$/);
      expect(partner.links.length, partner.id).toBeGreaterThan(0);
      for (const link of partner.links) {
        expect(PARTNER_LINK_KINDS, partner.id).toContain(link.kind);
        expect(() => new URL(link.url)).not.toThrow();
        expect(new URL(link.url).protocol, link.url).toBe("https:");
      }
    }
  });

  it("has a logo file for every partner", () => {
    for (const partner of PARTNERS) {
      expect(partner.logo, partner.id).toMatch(/^\/partner-logos\/[a-z0-9-]+\.(svg|png|webp)$/);
      expect(existsSync(publicFile(partner.logo)), partner.logo).toBe(true);
    }
  });

  it("has a tagline, a description and a name for every link kind in the language files", () => {
    for (const partner of PARTNERS) {
      expect(english, partner.id).toHaveProperty(`partner_${partner.id}_tagline`);
      expect(english, partner.id).toHaveProperty(`partner_${partner.id}_text`);
    }
    for (const kind of PARTNER_LINK_KINDS) {
      expect(english).toHaveProperty(`partnerLink_${kind}`);
    }
  });

  it("sends Become a partner to PARTNER_APPLY_URL, else an email to the contact address", () => {
    expect(partnerApplyUrl({ PARTNER_APPLY_URL: " https://discord.gg/rabble " })).toBe("https://discord.gg/rabble");
    expect(() => partnerApplyUrl({ PARTNER_APPLY_URL: "javascript:alert(1)" })).toThrow(/https/);
    expect(() => partnerApplyUrl({ PARTNER_APPLY_URL: "http://example.com" })).toThrow(/https/);
    expect(partnerApplyUrl({})).toBe("mailto:support@cedartechsolutions.ca?subject=Rabble%20partnership");
    expect(partnerApplyUrl({ LEGAL_CONTACT: "team@example.com" })).toBe("mailto:team@example.com?subject=Rabble%20partnership");
    expect(partnerApplyUrl({ LEGAL_CONTACT: "Ask us on Discord" })).toBeNull();
    expect(partnerApplyUrl({ LEGAL_CONTACT: "https://discord.gg/x" })).toBeNull();
  });
});
