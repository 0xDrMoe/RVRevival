// Picture cards: the /rank card and the welcome card. Like the quote cards,
// they're SVG turned into PNGs by images/renderer.js with bundled fonts, so
// they look the same on every server. Characters the font can't draw (emoji,
// Chinese, Arabic...) are left out of the picture; the message under it still
// has the full text.

import { readFile } from "node:fs/promises";
import { readFontMetrics } from "../colors/fontMetrics.js";
import { drawable, fetchAvatar } from "../quotes/card.js";
import { escapeXml, renderPng } from "./renderer.js";
import { CARD_STYLES, DEFAULT_CARD_STYLE } from "./cardLook.js";

export const RANK_CARD = Object.freeze({ width: 934, height: 282 });
export const WELCOME_CARD = Object.freeze({ width: 1024, height: 450 });

const FAMILY = "Noto Sans";
const FONT_FILES = {
  regular: new URL("../quotes/fonts/NotoSans-Regular.ttf", import.meta.url),
  bold: new URL("../colors/fonts/NotoSans-Bold.ttf", import.meta.url),
};
let fontsLoading;

// Both weights and their metrics, read once.
export function loadCardFonts() {
  fontsLoading ??= Promise.all(
    Object.entries(FONT_FILES).map(async ([weight, file]) => {
      const bytes = await readFile(file);
      return [weight, { bytes, metrics: readFontMetrics(bytes) }];
    }),
  )
    .then(Object.fromEntries)
    .catch((error) => {
      fontsLoading = undefined;
      throw error;
    });
  return fontsLoading;
}

// `#rrggbb` for a Discord colour number; Discord's blurple when there's none.
export const hexColor = (value) => (Number.isInteger(value) && value >= 0 && value <= 0xffffff ? `#${value.toString(16).padStart(6, "0")}` : "#5865f2");

// `text` cut with "…" to fit `maxWidth` at `size`, drawn with `metrics`.
export function fitText(text, metrics, size, maxWidth) {
  const clean = drawable(String(text ?? ""), metrics).replace(/\n/g, " ");
  if (metrics.width(clean, size) <= maxWidth) {
    return clean;
  }
  const chars = [...clean];
  while (chars.length > 1 && metrics.width(`${chars.join("")}…`, size) > maxWidth) {
    chars.pop();
  }
  return `${chars.join("").trimEnd()}…`;
}

// The first of `texts` the font can draw in full (a translated label, else English).
const drawableLabel = (metrics, ...texts) => texts.find((text) => text && drawable(text, metrics) === text.trim()) ?? texts.at(-1);

const avatarImage = (avatar, { x, y, size, clip }) =>
  avatar
    ? `<image x="${x}" y="${y}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clip})" xlink:href="data:${avatar.type};base64,${avatar.base64}"/>`
    : `<circle cx="${x + size / 2}" cy="${y + size / 2}" r="${size / 2}" fill="#4e5058"/>`;

// The card's base, an uploaded background (under a shade so the text stays
// readable) and the style's wash, clipped to the card's rounded corners.
// `look` = { style: CARD_STYLES entry, background: { type, base64 } | null }.
function cardBase({ width, height }, radius, look, accent, id) {
  const { style, background } = look;
  const wash = style.wash.map((color) => (color === "accent" ? accent : color));
  const stop = (offset, color, opacity) => (color === "transparent" ? `<stop offset="${offset}" stop-opacity="0"/>` : `<stop offset="${offset}" stop-color="${color}" stop-opacity="${opacity}"/>`);
  const washOpacity = background ? [0.35, 0.2] : style === CARD_STYLES.classic ? [0.35, 0] : [0.55, 0.25];
  return [
    `<clipPath id="${id}-card"><rect width="${width}" height="${height}" rx="${radius}"/></clipPath>`,
    `<linearGradient id="${id}-wash" x1="0" y1="0" x2="1" y2="1">${stop(0, wash[0], washOpacity[0])}${stop(style === CARD_STYLES.classic && !background ? 0.55 : 1, wash[1], washOpacity[1])}</linearGradient>`,
    "</defs>",
    `<rect width="${width}" height="${height}" rx="${radius}" fill="${style.base}"/>`,
    background
      ? `<image width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id}-card)" xlink:href="data:${background.type};base64,${background.base64}"/><rect width="${width}" height="${height}" rx="${radius}" fill="#000000" fill-opacity="0.45"/>`
      : "",
    `<rect width="${width}" height="${height}" rx="${radius}" fill="url(#${id}-wash)"/>`,
  ].join("");
}

const CLASSIC_LOOK = Object.freeze({ style: CARD_STYLES[DEFAULT_CARD_STYLE], background: null });

const svgStart = ({ width, height }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;

// --- /rank -----------------------------------------------------------------------

// A pill above the name: gold-violet for members who support Rabble with Pro,
// teal-blue for the thank-you after a vote on a bot list (`kind` "voter").
// `badge` = { text, english, kind } (english when the font can't draw the text) or null.
const BADGE_COLORS = { voter: ["#5eead4", "#60a5fa"] };
const SUPPORTER_COLORS = ["#f5b83d", "#c084fc"];
function supporterBadge(badge, bold, x) {
  const text = badge ? drawableLabel(bold, badge.text?.toLocaleUpperCase(), badge.english?.toLocaleUpperCase()) : "";
  const label = text ? fitText(text, bold, 16, 240) : "";
  if (!label) {
    return "";
  }
  const width = Math.ceil(bold.width(label, 16)) + 28;
  const [from, to] = BADGE_COLORS[badge.kind] ?? SUPPORTER_COLORS;
  return [
    `<defs><linearGradient id="supporterBadge" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>`,
    `<rect x="${x}" y="44" width="${width}" height="28" rx="14" fill="url(#supporterBadge)"/>`,
    `<text x="${x + 14}" y="64" font-family="${FAMILY}" font-size="16" font-weight="700" fill="#1a0f2e">${escapeXml(label)}</text>`,
  ].join("");
}

// The SVG for a rank card. `rank` = { name, username, level, current, needed,
// place, labels: { level, rank, xp }, numbers: (n) => text, color: "#rrggbb",
// look: see cardBase (classic when left out), badge: the member's supporter
// badge as { text, english } or null }; `avatar` = { type, base64 } or null. Exported
// for tests.
export function buildRankCardSvg({ rank, avatar, fonts }) {
  const look = rank.look ?? CLASSIC_LOOK;
  const { style } = look;
  const { width, height } = RANK_CARD;
  const bold = fonts.bold.metrics;
  const regular = fonts.regular.metrics;
  const accent = rank.color;
  const highlight = style.ring ?? accent;
  const left = 262;
  const right = width - 40;
  const barY = 196;
  const barHeight = 36;
  const share = rank.needed > 0 ? Math.min(1, Math.max(0, rank.current / rank.needed)) : 0;
  const barWidth = share > 0 ? Math.max(barHeight, Math.round((right - left) * share)) : 0;
  const levelLabel = drawableLabel(regular, rank.labels.level?.toLocaleUpperCase(), "LEVEL");
  const rankLabel = drawableLabel(regular, rank.labels.rank?.toLocaleUpperCase(), "RANK");
  const xpText = `${rank.numbers(rank.current)} / ${rank.numbers(rank.needed)} ${drawableLabel(regular, rank.labels.xp, "XP")}`;
  const xpWidth = regular.width(xpText, 24);
  const name = fitText(rank.name, bold, 38, right - left - xpWidth - 24) || fitText(rank.username, bold, 38, right - left - xpWidth - 24) || "?";
  const username = rank.username ? fitText(`@${rank.username}`, regular, 22, right - left - xpWidth - 24) : "";
  return [
    svgStart(RANK_CARD),
    "<defs>",
    '<clipPath id="avatar"><circle cx="131" cy="141" r="91"/></clipPath>',
    cardBase(RANK_CARD, 28, look, accent, "rank"),
    `<circle cx="131" cy="141" r="98" fill="${highlight}"/>`,
    avatarImage(avatar, { x: 40, y: 50, size: 182, clip: "avatar" }),
    `<g font-family="${FAMILY}">`,
    `<text x="${right}" y="88" text-anchor="end">`,
    `<tspan fill="${style.muted}" font-size="22">${escapeXml(rankLabel)} </tspan><tspan fill="${style.text}" font-size="50" font-weight="700">#${escapeXml(rank.numbers(rank.place))}</tspan>`,
    `<tspan dx="28" fill="${highlight}" font-size="22">${escapeXml(levelLabel)} </tspan><tspan fill="${highlight}" font-size="50" font-weight="700">${escapeXml(rank.numbers(rank.level))}</tspan>`,
    "</text>",
    supporterBadge(rank.badge, bold, left),
    `<text x="${left}" y="${username ? 160 : 176}" fill="${style.text}" font-size="38" font-weight="700">${escapeXml(name)}</text>`,
    username ? `<text x="${left}" y="184" fill="${style.muted}" font-size="22">${escapeXml(username)}</text>` : "",
    `<text x="${right}" y="182" text-anchor="end" fill="${style.muted}" font-size="24">${escapeXml(xpText)}</text>`,
    "</g>",
    `<rect x="${left}" y="${barY + 12}" width="${right - left}" height="${barHeight}" rx="${barHeight / 2}" fill="${style.track}"/>`,
    barWidth > 0 ? `<rect x="${left}" y="${barY + 12}" width="${barWidth}" height="${barHeight}" rx="${barHeight / 2}" fill="${highlight}"/>` : "",
    "</svg>",
  ].join("");
}

// The rank card as a PNG Buffer. `rank` as in buildRankCardSvg plus avatarUrl.
export async function renderRankCard(rank, { fetchImpl } = {}) {
  const [fonts, avatar] = await Promise.all([loadCardFonts(), rank.avatarUrl ? fetchAvatar(rank.avatarUrl, { fetchImpl }) : null]);
  return renderPng(buildRankCardSvg({ rank, avatar, fonts }), { fonts: [fonts.regular.bytes, fonts.bold.bytes], defaultFontFamily: FAMILY });
}

// --- Welcome -------------------------------------------------------------------

// The SVG for a welcome card. `welcome` = { title, name, subtitle, color, look
// (see cardBase; classic when left out) }; `avatar` = { type, base64 } or null.
// Exported for tests.
export function buildWelcomeCardSvg({ welcome, avatar, fonts }) {
  const look = welcome.look ?? null;
  const style = look?.style ?? null;
  const { width, height } = WELCOME_CARD;
  const bold = fonts.bold.metrics;
  const regular = fonts.regular.metrics;
  const center = width / 2;
  const accent = welcome.color;
  const title = fitText(welcome.title, bold, 52, width - 120) || "WELCOME";
  const name = fitText(welcome.name, bold, 38, width - 120) || "?";
  const subtitle = fitText(welcome.subtitle, regular, 26, width - 120);
  return [
    svgStart(WELCOME_CARD),
    "<defs>",
    `<clipPath id="avatar"><circle cx="${center}" cy="140" r="96"/></clipPath>`,
    // The classic welcome card (no look, or classic without a picture) keeps its own top-down wash.
    look && (style !== CARD_STYLES.classic || look.background)
      ? cardBase(WELCOME_CARD, 32, look, accent, "welcome")
      : [
          `<linearGradient id="wash" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${accent}" stop-opacity="0.55"/><stop offset="1" stop-color="${accent}" stop-opacity="0.08"/></linearGradient>`,
          "</defs>",
          `<rect width="${width}" height="${height}" rx="32" fill="#141517"/>`,
          `<rect width="${width}" height="${height}" rx="32" fill="url(#wash)"/>`,
        ].join(""),
    `<circle cx="${center}" cy="140" r="104" fill="${style && style !== CARD_STYLES.classic ? style.ring : "#ffffff"}"/>`,
    avatarImage(avatar, { x: center - 96, y: 44, size: 192, clip: "avatar" }),
    `<g font-family="${FAMILY}" text-anchor="middle">`,
    `<text x="${center}" y="312" fill="${style?.text ?? "#ffffff"}" font-size="52" font-weight="700" letter-spacing="3">${escapeXml(title)}</text>`,
    `<text x="${center}" y="364" fill="${style?.text ?? "#ffffff"}" font-size="38" font-weight="700">${escapeXml(name)}</text>`,
    subtitle ? `<text x="${center}" y="408" fill="${style && style !== CARD_STYLES.classic ? style.muted : "#dbdee1"}" font-size="26">${escapeXml(subtitle)}</text>` : "",
    "</g>",
    "</svg>",
  ].join("");
}

// The welcome card as a PNG Buffer. `welcome` as in buildWelcomeCardSvg plus avatarUrl.
export async function renderWelcomeCard(welcome, { fetchImpl } = {}) {
  const [fonts, avatar] = await Promise.all([loadCardFonts(), welcome.avatarUrl ? fetchAvatar(welcome.avatarUrl, { fetchImpl }) : null]);
  return renderPng(buildWelcomeCardSvg({ welcome, avatar, fonts }), { fonts: [fonts.regular.bytes, fonts.bold.bytes], defaultFontFamily: FAMILY });
}
