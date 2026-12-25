// A color preview as a picture (/colorpreview): a swatch with its hex code,
// and a name written in the color on Discord's dark and light chat
// backgrounds, so someone can judge how a name color reads before using it.
// A second color makes it a left-to-right gradient, as gradient roles are.
//
// Plain data in, PNG out: no Discord calls and nothing from a server, so it
// works anywhere. Drawn like the color list (listImage.js): SVG, turned into a
// PNG by resvg with the bundled Noto Sans Bold. The only words in the picture
// are the hex code and the name, so it reads the same in every language;
// characters the font can't draw (emoji, Chinese, Arabic...) are left out.

import { readFile } from "node:fs/promises";
import { escapeXml, renderPng } from "../images/renderer.js";
import { PACKS } from "./packs.js";
import { hexToHsl, hexToRgb, luminance, parseColor, randomColor } from "./colors.js";
import { nearestName } from "./drafts.js";
import { readFontMetrics } from "./fontMetrics.js";

const FONT_FILE = new URL("./fonts/NotoSans-Bold.ttf", import.meta.url);
const FONT_FAMILY = "Noto Sans";

// Discord's chat backgrounds.
export const DARK_BACKGROUND = "#313338";
export const LIGHT_BACKGROUND = "#ffffff";

export const PREVIEW_LAYOUT = Object.freeze({
  width: 880,
  height: 320,
  padding: 24,
  swatch: 272,
  gap: 24,
  panelGap: 16,
  nameSize: 34,
  hexSize: 30,
});

// The word for "pick one for me".
export const RANDOM_WORD = "random";

// Every ready-made color by its lower-case name ("light teal" -> "#8fd8cf");
// the first pack that has a name wins.
const NAMED = new Map();
for (const [name, hex] of Object.values(PACKS).flat()) {
  if (!NAMED.has(name.toLowerCase())) {
    NAMED.set(name.toLowerCase(), { name, hex });
  }
}
export const NAMED_COLORS = Object.freeze([...NAMED.values()]);

// What someone typed as "#rrggbb": a hex code, an rgb triple, the name of a
// ready-made color, or "random". Undefined when it is none of those.
export function readPreviewColor(text, random = Math.random) {
  const value = String(text ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!value) {
    return undefined;
  }
  if (value === RANDOM_WORD) {
    return randomColor(random);
  }
  return parseColor(value) ?? NAMED.get(value)?.hex;
}

// Suggestions while typing: the typed color itself when it is one, then the
// ready-made colors whose name starts with, then contains, what was typed.
// [{ label, value }], at most `max`; `value` is always something
// readPreviewColor understands.
export function previewChoices(typed, max = 25) {
  const query = String(typeof typed === "string" ? typed : "").replace(/\s+/g, " ").trim().toLowerCase();
  const choices = [];
  const hex = parseColor(query);
  if (hex) {
    choices.push({ label: `${hex} (${nearestName(hex)})`, value: hex });
  }
  if (!query || RANDOM_WORD.startsWith(query)) {
    choices.push({ label: RANDOM_WORD, value: RANDOM_WORD });
  }
  const starts = NAMED_COLORS.filter((color) => color.name.toLowerCase().startsWith(query));
  const contains = NAMED_COLORS.filter((color) => !color.name.toLowerCase().startsWith(query) && color.name.toLowerCase().includes(query));
  for (const color of [...starts, ...contains]) {
    choices.push({ label: `${color.name} (${color.hex})`, value: color.hex });
  }
  return choices.slice(0, max);
}

// WCAG contrast between two colors, 1 (the same) to 21 (black on white).
export function contrastRatio(hex, otherHex) {
  const [light, dark] = [luminance(hex), luminance(otherHex)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

// How easily text in the color reads on a background: "good" (4.5 and up,
// the usual bar for body text), "ok" (3 and up, fine for a bold name) or "poor".
export const readability = (ratio) => (ratio >= 4.5 ? "good" : ratio >= 3 ? "ok" : "poor");

// The facts shown next to the picture.
export function describeColor(hex) {
  const [r, g, b] = hexToRgb(hex);
  const hsl = hexToHsl(hex);
  return {
    hex,
    rgb: `${r}, ${g}, ${b}`,
    hsl: `${Math.round(hsl.h) % 360}°, ${Math.round(hsl.s * 100)}%, ${Math.round(hsl.l * 100)}%`,
    name: nearestName(hex),
    onDark: contrastRatio(hex, DARK_BACKGROUND),
    onLight: contrastRatio(hex, LIGHT_BACKGROUND),
  };
}

// `text` without characters the font lacks, cut with "…" to fit `maxWidth`.
// Nothing drawable left gives `fallback`.
export function fitText(text, metrics, fontSize, maxWidth, fallback) {
  const drawable = [...String(text ?? "")].filter((char) => metrics.has(char)).join("").replace(/\s+/g, " ").trim();
  const whole = drawable || fallback;
  if (metrics.width(whole, fontSize) <= maxWidth) {
    return whole;
  }
  const chars = [...whole];
  while (chars.length > 1 && metrics.width(`${chars.join("").trimEnd()}…`, fontSize) > maxWidth) {
    chars.pop();
  }
  return `${chars.join("").trimEnd()}…`;
}

// Black or white, whichever reads better on the color.
const inkOn = (hex) => (contrastRatio(hex, "#000000") >= contrastRatio(hex, "#ffffff") ? "#000000" : "#ffffff");

// The SVG for a preview of `hex` (and `hex2` for a gradient) with `name` as
// the sample name, and its size.
export function buildPreviewSvg({ hex, hex2 = null, name }, metrics, layout = PREVIEW_LAYOUT) {
  const { width, height, padding, swatch, gap, panelGap, nameSize, hexSize } = layout;
  // The swatch runs its gradient across its own width; names and avatars
  // run theirs across their own.
  const swatchFill = hex2 ? "url(#c)" : hex;
  const nameFill = hex2 ? "url(#n)" : hex;
  const panelX = padding + swatch + gap;
  const panelWidth = width - panelX - padding;
  const panelHeight = (height - padding * 2 - panelGap) / 2;
  const avatar = 56;
  const textX = panelX + 24 + avatar + 18;
  const label = fitText(name, metrics, nameSize, panelX + panelWidth - 24 - textX, nearestName(hex));
  // The hex code sits on the swatch, in whichever of black and white reads
  // on it; a gradient shows both ends, each over its own half.
  const codes = hex2 ? [hex, hex2] : [hex];
  const codeSize = hex2 ? hexSize - 6 : hexSize;
  const codeTexts = codes.map((code, index) => {
    const x = padding + (swatch * (index * 2 + 1)) / (codes.length * 2);
    const y = padding + swatch - 24;
    return `<text x="${x}" y="${y}" font-size="${codeSize}" text-anchor="middle" fill="${inkOn(code)}">${escapeXml(code)}</text>`;
  });
  const panel = (index, background, border, line) => {
    const y = padding + index * (panelHeight + panelGap);
    const middle = y + panelHeight / 2;
    return [
      `<rect x="${panelX}" y="${y}" width="${panelWidth}" height="${panelHeight}" rx="18" fill="${background}"${border ? ` stroke="${border}" stroke-width="2"` : ""}/>`,
      `<circle cx="${panelX + 24 + avatar / 2}" cy="${middle}" r="${avatar / 2}" fill="${nameFill}"/>`,
      `<text x="${textX}" y="${middle - 2}" font-size="${nameSize}" fill="${nameFill}">${escapeXml(label)}</text>`,
      // A grey bar where the message would be, so no words need translating.
      `<rect x="${textX}" y="${middle + 16}" width="${Math.round(panelWidth * 0.46)}" height="14" rx="7" fill="${line}"/>`,
    ].join("");
  };
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    hex2 ? `<defs><linearGradient id="c" gradientUnits="userSpaceOnUse" x1="${padding}" y1="0" x2="${padding + swatch}" y2="0"><stop offset="0" stop-color="${hex}"/><stop offset="1" stop-color="${hex2}"/></linearGradient><linearGradient id="n" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${hex}"/><stop offset="1" stop-color="${hex2}"/></linearGradient></defs>` : "",
    `<g font-family="${FONT_FAMILY}" font-weight="700">`,
    `<rect x="${padding}" y="${padding}" width="${swatch}" height="${swatch}" rx="28" fill="${swatchFill}" stroke="#80848e" stroke-opacity="0.35" stroke-width="2"/>`,
    ...codeTexts,
    panel(0, DARK_BACKGROUND, null, "#4e5058"),
    panel(1, LIGHT_BACKGROUND, "#d7d9dc", "#d7d9dc"),
    "</g></svg>",
  ].join("");
  return { svg, width, height };
}

let ready;

// Loads the font once, on first use.
function load() {
  ready ??= readFile(FONT_FILE)
    .then((font) => ({ font, metrics: readFontMetrics(font) }))
    .catch((error) => {
      ready = undefined;
      throw error;
    });
  return ready;
}

// The PNG (a Buffer) for a preview of { hex, hex2, name }.
export async function renderColorPreview(preview) {
  const { font, metrics } = await load();
  const { svg } = buildPreviewSvg(preview, metrics);
  return renderPng(svg, { fonts: [font], defaultFontFamily: FONT_FAMILY });
}
