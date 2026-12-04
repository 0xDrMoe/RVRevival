// How the /rank card and the welcome card look in a server: a style, and on
// Pro a background picture the server uploads. Saved under Setting.CARD_LOOK
// as { rank: { style }, welcome: { style } } and changed on the dashboard
// (Leveling page for the rank card, Welcome & leave for the welcome card).
//
// Free styles are for every server. Pro styles and backgrounds are a Pro
// extra: a server that loses Pro keeps what it picked (nothing is deleted),
// and its cards are drawn in the classic style without the picture until it
// has Pro again.
//
// Backgrounds are kept in data/bot.db (table card_backgrounds, migration 58),
// one per server and card, at most MAX_BACKGROUND_BYTES. The dashboard shrinks
// and crops them in the browser first. The bot and the dashboard each call
// useCardBackgrounds(store) when they start; until then (tests, `npm run
// register`) no server has a background.

import { planOf, Plan } from "../plans/plans.js";
import { Setting } from "../settings/guildSettings.js";

export const CardKind = Object.freeze({ RANK: "rank", WELCOME: "welcome" });
export const CARD_KINDS = Object.freeze(Object.values(CardKind));
export const DEFAULT_CARD_STYLE = "classic";
export const MAX_BACKGROUND_BYTES = 600 * 1024;

// Each style: whether it's Pro, the card's base colour, a wash over it (two
// colours, top-left to bottom-right; "accent" = the server's embed colour), the
// main and muted text colours, the colour of the ring around the avatar and of
// the bar (null = the accent), and the empty part of the bar.
export const CARD_STYLES = Object.freeze({
  classic: { pro: false, base: "#1e1f22", wash: ["accent", "transparent"], text: "#ffffff", muted: "#b5bac1", ring: null, track: "#4e5058" },
  aurora: { pro: false, base: "#0b1622", wash: ["#2dd4bf", "#6366f1"], text: "#ffffff", muted: "#b8c7d9", ring: "#5eead4", track: "#334155" },
  monarch: { pro: true, base: "#1a0f2e", wash: ["#f5b83d", "#a855f7"], text: "#fff7e6", muted: "#e9cfff", ring: "#f5b83d", track: "#3b2a55" },
  midnight: { pro: true, base: "#05060a", wash: ["#1e3a8a", "#020617"], text: "#e0e7ff", muted: "#94a3b8", ring: "#818cf8", track: "#1e293b" },
  sunset: { pro: true, base: "#2a0f0a", wash: ["#fb7185", "#f59e0b"], text: "#fff1ea", muted: "#fcd0b4", ring: "#fde68a", track: "#5a2a1c" },
  neon: { pro: true, base: "#0a0014", wash: ["#ff2bd6", "#00e5ff"], text: "#ffffff", muted: "#d4c6ff", ring: "#00e5ff", track: "#2a1840" },
  sakura: { pro: true, base: "#2b1220", wash: ["#f9a8d4", "#fbcfe8"], text: "#fff5fa", muted: "#f5c2dc", ring: "#fbcfe8", track: "#4a2337" },
});
export const CARD_STYLE_NAMES = Object.freeze(Object.keys(CARD_STYLES));
export const PRO_CARD_STYLES = Object.freeze(CARD_STYLE_NAMES.filter((name) => CARD_STYLES[name].pro));

export class InvalidCardLook extends Error {
  name = "InvalidCardLook";
}

const styleOrDefault = (value) => (CARD_STYLE_NAMES.includes(value) ? value : DEFAULT_CARD_STYLE);

// The saved look with every default filled in. Never throws.
export function normalizeCardLook(saved) {
  const value = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  return Object.fromEntries(CARD_KINDS.map((kind) => [kind, { style: styleOrDefault(value[kind]?.style) }]));
}

export const isDefaultCardLook = (look) => CARD_KINDS.every((kind) => look[kind].style === DEFAULT_CARD_STYLE);

// Checks a look sent by the dashboard. A Pro style needs Pro, unless the
// server already had it saved (it lost Pro and is changing the other card).
export function checkCardLook(value, { plan = Plan.FREE, saved = null } = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new InvalidCardLook("Send the card look as an object.");
  }
  const before = normalizeCardLook(saved);
  const look = {};
  for (const kind of CARD_KINDS) {
    const style = value[kind]?.style ?? DEFAULT_CARD_STYLE;
    if (!CARD_STYLE_NAMES.includes(style)) {
      throw new InvalidCardLook(`"${style}" isn't a card style.`);
    }
    if (CARD_STYLES[style].pro && plan !== Plan.PRO && before[kind].style !== style) {
      throw new InvalidCardLook(`The ${style} style is a Pro extra.`);
    }
    look[kind] = { style };
  }
  return look;
}

// For the logs: "rank: monarch, welcome: classic".
export function describeCardLook(value) {
  const look = normalizeCardLook(value);
  return CARD_KINDS.map((kind) => `${kind}: ${look[kind].style}`).join(", ");
}

// --- Backgrounds -----------------------------------------------------------------

const IMAGE_MAGIC = {
  "image/png": (bytes) => bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/jpeg": (bytes) => bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  "image/webp": (bytes) => bytes.length > 12 && bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP",
};
const DATA_URL = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

// A background sent as a data: URL → { type, bytes }, or throws InvalidCardLook.
// resvg draws PNG, JPEG and WebP; GIFs would only show their first frame, so
// the dashboard sends a still JPEG.
export function checkBackground(dataUrl) {
  const match = typeof dataUrl === "string" ? DATA_URL.exec(dataUrl) : null;
  if (!match) {
    throw new InvalidCardLook("The background must be a PNG, JPEG or WebP image.");
  }
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.length > MAX_BACKGROUND_BYTES) {
    throw new InvalidCardLook("The background is too big. Use a smaller picture.");
  }
  if (!IMAGE_MAGIC[match[1]](bytes)) {
    throw new InvalidCardLook("The background isn't a real picture.");
  }
  return { type: match[1], bytes };
}

export class CardBackgroundStore {
  #statements;
  #now;

  constructor(db, { now = Date.now } = {}) {
    this.#now = now;
    this.#statements = {
      get: db.prepare("SELECT mime, data, updated_at FROM card_backgrounds WHERE guild_id = ? AND kind = ?"),
      has: db.prepare("SELECT kind, updated_at FROM card_backgrounds WHERE guild_id = ?"),
      set: db.prepare(
        `INSERT INTO card_backgrounds (guild_id, kind, mime, data, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (guild_id, kind) DO UPDATE SET mime = excluded.mime, data = excluded.data, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      ),
      remove: db.prepare("DELETE FROM card_backgrounds WHERE guild_id = ? AND kind = ?"),
      removeGuild: db.prepare("DELETE FROM card_backgrounds WHERE guild_id = ?"),
    };
  }

  // { type, bytes, updatedAt } or null.
  get(guildId, kind) {
    const row = this.#statements.get.get(String(guildId), kind);
    return row ? { type: row.mime, bytes: Buffer.from(row.data), updatedAt: row.updated_at } : null;
  }

  // { rank: updatedAt | null, welcome: updatedAt | null }.
  saved(guildId) {
    const found = Object.fromEntries(CARD_KINDS.map((kind) => [kind, null]));
    for (const row of this.#statements.has.all(String(guildId))) {
      if (CARD_KINDS.includes(row.kind)) {
        found[row.kind] = row.updated_at;
      }
    }
    return found;
  }

  set(guildId, kind, { type, bytes }, { by = null } = {}) {
    if (!CARD_KINDS.includes(kind)) {
      throw new InvalidCardLook("Unknown card.");
    }
    this.#statements.set.run(String(guildId), kind, type, bytes, by, this.#now());
  }

  remove(guildId, kind) {
    return Number(this.#statements.remove.run(String(guildId), kind).changes) > 0;
  }

  // Everything a server uploaded, for "delete my server's data".
  removeGuild(guildId) {
    this.#statements.removeGuild.run(String(guildId));
  }
}

let backgrounds = null;

// Where cards read backgrounds from (a CardBackgroundStore, or null for none).
export function useCardBackgrounds(store) {
  backgrounds = store ?? null;
}

// What a card is drawn with in this server right now: { style, background }
// where `style` is a CARD_STYLES entry and `background` is { type, base64 }
// or null. Pro styles and backgrounds only show while the server has Pro.
export function cardLookFor(guildSettings, guildId, kind) {
  const look = normalizeCardLook(guildSettings?.get(guildId, Setting.CARD_LOOK))[kind] ?? { style: DEFAULT_CARD_STYLE };
  const pro = planOf(guildId) === Plan.PRO;
  const name = CARD_STYLES[look.style].pro && !pro ? DEFAULT_CARD_STYLE : look.style;
  let background = null;
  if (pro && backgrounds) {
    try {
      const saved = backgrounds.get(guildId, kind);
      background = saved ? { type: saved.type, base64: saved.bytes.toString("base64") } : null;
    } catch {
      // A database hiccup only means no picture this time.
      background = null;
    }
  }
  return { name, style: CARD_STYLES[name], background };
}

// For previews: a style by name, without asking the server's plan.
export const cardStyle = (name) => ({ name: styleOrDefault(name), style: CARD_STYLES[styleOrDefault(name)] });
