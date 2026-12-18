// Rabble's partners: communities and creators shown on the home page and on
// /partners. Runs in the browser and in Node (tests), so plain JavaScript only.
//
// To add a partner:
//   1. Add an entry below. Order here is the order on the site.
//   2. Put its logo in public/partner-logos/<id>.svg (or .png/.webp), square,
//      at least 256 × 256. It shows as a 64 px rounded tile.
//   3. Add partner_<id>_tagline (one short line) and partner_<id>_text (one or
//      two sentences) to every file in public/locales/.
// tests/partners.test.js checks the fields, the logo file and the strings.
//
// Fields:
//   id      lowercase letters and digits, used in keys and as the card's anchor
//   name    the community's own name, never translated
//   by      who runs it (optional), shown under the name
//   tone    the card's color: pink, purple, blue, cyan, green or amber
//   logo    path of the logo under public/
//   since   "YYYY-MM", when the partnership started
//   links   [{ kind, url }], https only, first one is the main button.
//           kind is website, discord, twitch, youtube or tiktok.

export const PARTNER_TONES = ["pink", "purple", "blue", "cyan", "green", "amber"];
export const PARTNER_LINK_KINDS = ["website", "discord", "twitch", "youtube", "tiktok"];

export const PARTNERS = [
  {
    id: "alsbutterflies",
    name: "Al's Butterflies",
    by: "Sweet Al",
    tone: "pink",
    logo: "/partner-logos/alsbutterflies.svg",
    since: "2026-12",
    links: [
      { kind: "website", url: "https://sweetal.rabble.bot" },
      { kind: "discord", url: "https://discord.gg/alsbutterflies" },
      { kind: "twitch", url: "https://twitch.tv/sweet_algc" },
      { kind: "youtube", url: "https://www.youtube.com/@ButterflyAL2" },
    ],
  },
  {
    id: "sweetalsmp",
    name: "Sweet Al's SMP",
    by: "Sweet Al",
    tone: "green",
    logo: "/partner-logos/sweetalsmp.svg",
    since: "2026-12",
    links: [
      { kind: "website", url: "https://sweetal.rabble.bot/minecraft" },
      { kind: "discord", url: "https://discord.gg/alsbutterflies" },
    ],
  },
];
