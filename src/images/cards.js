// Picture cards: the /rank card and the welcome card. Like the quote cards,
// they're SVG turned into PNGs by images/renderer.js with bundled fonts, so
// they look the same on every server. Characters the font can't draw (emoji,
// Chinese, Arabic...) are left out of the picture; the message under it still
// has the full text.

import { readFile } from "node:fs/promises";
import { readFontMetrics } from "../colors/fontMetrics.js";
import { drawable, fetchAvatar } from "../quotes/card.js";
import { escapeXml, renderPng } from "./renderer.js";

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

const svgStart = ({ width, height }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;

// --- /rank -----------------------------------------------------------------------

// The SVG for a rank card. `rank` = { name, username, level, current, needed,
// place, labels: { level, rank, xp }, numbers: (n) => text, color: "#rrggbb" };
// `avatar` = { type, base64 } or null. Exported for tests.
export function buildRankCardSvg({ rank, avatar, fonts }) {
  const { width, height } = RANK_CARD;
  const bold = fonts.bold.metrics;
  const regular = fonts.regular.metrics;
  const accent = rank.color;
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
    `<linearGradient id="glow" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${accent}" stop-opacity="0.35"/><stop offset="0.55" stop-color="${accent}" stop-opacity="0"/></linearGradient>`,
    "</defs>",
    `<rect width="${width}" height="${height}" rx="28" fill="#1e1f22"/>`,
    `<rect width="${width}" height="${height}" rx="28" fill="url(#glow)"/>`,
    `<circle cx="131" cy="141" r="98" fill="${accent}"/>`,
    avatarImage(avatar, { x: 40, y: 50, size: 182, clip: "avatar" }),
    `<g font-family="${FAMILY}">`,
    `<text x="${right}" y="88" text-anchor="end">`,
    `<tspan fill="#b5bac1" font-size="22">${escapeXml(rankLabel)} </tspan><tspan fill="#ffffff" font-size="50" font-weight="700">#${escapeXml(rank.numbers(rank.place))}</tspan>`,
    `<tspan dx="28" fill="${accent}" font-size="22">${escapeXml(levelLabel)} </tspan><tspan fill="${accent}" font-size="50" font-weight="700">${escapeXml(rank.numbers(rank.level))}</tspan>`,
    "</text>",
    `<text x="${left}" y="${username ? 160 : 176}" fill="#ffffff" font-size="38" font-weight="700">${escapeXml(name)}</text>`,
    username ? `<text x="${left}" y="184" fill="#b5bac1" font-size="22">${escapeXml(username)}</text>` : "",
    `<text x="${right}" y="182" text-anchor="end" fill="#b5bac1" font-size="24">${escapeXml(xpText)}</text>`,
    "</g>",
    `<rect x="${left}" y="${barY + 12}" width="${right - left}" height="${barHeight}" rx="${barHeight / 2}" fill="#4e5058"/>`,
    barWidth > 0 ? `<rect x="${left}" y="${barY + 12}" width="${barWidth}" height="${barHeight}" rx="${barHeight / 2}" fill="${accent}"/>` : "",
    "</svg>",
  ].join("");
}

// The rank card as a PNG Buffer. `rank` as in buildRankCardSvg plus avatarUrl.
export async function renderRankCard(rank, { fetchImpl } = {}) {
  const [fonts, avatar] = await Promise.all([loadCardFonts(), rank.avatarUrl ? fetchAvatar(rank.avatarUrl, { fetchImpl }) : null]);
  return renderPng(buildRankCardSvg({ rank, avatar, fonts }), { fonts: [fonts.regular.bytes, fonts.bold.bytes], defaultFontFamily: FAMILY });
}

// --- Welcome -------------------------------------------------------------------

// The SVG for a welcome card. `welcome` = { title, name, subtitle, color };
// `avatar` = { type, base64 } or null. Exported for tests.
export function buildWelcomeCardSvg({ welcome, avatar, fonts }) {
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
    `<linearGradient id="wash" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${accent}" stop-opacity="0.55"/><stop offset="1" stop-color="${accent}" stop-opacity="0.08"/></linearGradient>`,
    "</defs>",
    `<rect width="${width}" height="${height}" rx="32" fill="#141517"/>`,
    `<rect width="${width}" height="${height}" rx="32" fill="url(#wash)"/>`,
    `<circle cx="${center}" cy="140" r="104" fill="#ffffff"/>`,
    avatarImage(avatar, { x: center - 96, y: 44, size: 192, clip: "avatar" }),
    `<g font-family="${FAMILY}" text-anchor="middle">`,
    `<text x="${center}" y="312" fill="#ffffff" font-size="52" font-weight="700" letter-spacing="3">${escapeXml(title)}</text>`,
    `<text x="${center}" y="364" fill="#ffffff" font-size="38" font-weight="700">${escapeXml(name)}</text>`,
    subtitle ? `<text x="${center}" y="408" fill="#dbdee1" font-size="26">${escapeXml(subtitle)}</text>` : "",
    "</g>",
    "</svg>",
  ].join("");
}

// The welcome card as a PNG Buffer. `welcome` as in buildWelcomeCardSvg plus avatarUrl.
export async function renderWelcomeCard(welcome, { fetchImpl } = {}) {
  const [fonts, avatar] = await Promise.all([loadCardFonts(), welcome.avatarUrl ? fetchAvatar(welcome.avatarUrl, { fetchImpl }) : null]);
  return renderPng(buildWelcomeCardSvg({ welcome, avatar, fonts }), { fonts: [fonts.regular.bytes, fonts.bold.bytes], defaultFontFamily: FAMILY });
}
