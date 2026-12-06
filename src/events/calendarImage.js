// A calendar month as a picture: a title bar, the weekdays, and a box per
// day with the day's events as coloured chips ("6pm Raid night"), over a
// colourful background with the theme's objects (calendarDecor.js). Today is
// ringed. Built as SVG and turned into a PNG by images/renderer.js with the
// bundled Noto Sans, like the rank card, so it looks the same everywhere.
// Characters the font can't draw (emoji, Chinese, Arabic...) are left out of
// the picture; the list under it in Discord has every title in full.

import { fitText, loadCardFonts } from "../images/cards.js";
import { escapeXml, renderPng } from "../images/renderer.js";
import { calendarDecor } from "./calendarDecor.js";
import { CALENDAR_THEMES, Clock, DEFAULT_THEME, WeekStart } from "./options.js";
import { clockText, dayKey, monthGrid, partsIn } from "./time.js";

const FAMILY = "Noto Sans";

export const LAYOUT = Object.freeze({
  width: 1200,
  padding: 28,
  header: 96,
  weekdays: 40,
  cellHeight: 132,
  gap: 8,
  radius: 12,
  chipHeight: 26,
  chipGap: 5,
  // Chips a day shows; with more events the last line reads "+3 more".
  maxChips: 3,
});

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Month and weekday names in `language` when the font can draw them, else English.
function namesFor(language, metrics) {
  const canDraw = (text) => [...text].every((char) => char === " " || metrics.has(char));
  let months = MONTHS;
  let weekdays = WEEKDAYS;
  try {
    const monthFormat = new Intl.DateTimeFormat(language, { month: "long", timeZone: "UTC" });
    const dayFormat = new Intl.DateTimeFormat(language, { weekday: "short", timeZone: "UTC" });
    const localMonths = MONTHS.map((_, index) => monthFormat.format(new Date(Date.UTC(2024, index, 1))));
    // 2024-09-01 was a Sunday.
    const localDays = WEEKDAYS.map((_, index) => dayFormat.format(new Date(Date.UTC(2024, 8, 1 + index))).replace(/\.$/, ""));
    if (localMonths.every(canDraw) && localDays.every(canDraw)) {
      months = localMonths.map((name) => name.charAt(0).toLocaleUpperCase(language) + name.slice(1));
      weekdays = localDays.map((name) => name.charAt(0).toLocaleUpperCase(language) + name.slice(1));
    }
  } catch {
    // An unknown language: English.
  }
  return { months, weekdays };
}

// Black or white, whichever reads better on `hex`.
function inkOn(hex) {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#14101f" : "#ffffff";
}

// The SVG for a month. Exported for tests.
//   month        { year, month }
//   occurrences  [{ eventId, title, startsAt }]: each event date in (or near)
//                the month
//   look         { theme, accent, title, weekStart, clock } (options.js lookFor)
//   name         the calendar's name, shown when the look has no title
//   timeZone, now, language
//   fonts        from loadCardFonts()
export function buildCalendarSvg({ month, occurrences = [], look, name = "Events", timeZone = "UTC", now = Date.now(), language = "en", fonts, layout = LAYOUT }) {
  const themeName = Object.hasOwn(CALENDAR_THEMES, look?.theme ?? "") ? look.theme : DEFAULT_THEME;
  const theme = CALENDAR_THEMES[themeName];
  const accent = look?.accent ?? theme.accent;
  const bold = fonts.bold.metrics;
  const regular = fonts.regular.metrics;
  const mondayFirst = look?.weekStart === WeekStart.MONDAY;
  const hour12 = look?.clock !== Clock.H24;
  const weeks = monthGrid(month, mondayFirst);
  const { months, weekdays } = namesFor(language, bold);
  const dayNames = mondayFirst ? [...weekdays.slice(1), weekdays[0]] : weekdays;
  const today = dayKey(partsIn(now, timeZone));

  const { width, padding, gap } = layout;
  const cellWidth = (width - padding * 2 - gap * 6) / 7;
  const gridTop = padding + layout.header + layout.weekdays;
  const height = gridTop + weeks.length * layout.cellHeight + (weeks.length - 1) * gap + padding;

  // Each day's events, earliest first.
  const byDay = new Map();
  for (const occurrence of [...occurrences].sort((a, b) => a.startsAt - b.startsAt)) {
    const key = dayKey(partsIn(occurrence.startsAt, timeZone));
    byDay.set(key, [...(byDay.get(key) ?? []), occurrence]);
  }

  const title = fitText(look?.title ?? name, bold, 40, width - padding * 2 - 420) || "Events";
  const monthLabel = `${months[month.month - 1]} ${month.year}`;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    "<defs>",
    `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">${theme.bg.map((color, index) => `<stop offset="${index / (theme.bg.length - 1)}" stop-color="${color}"/>`).join("")}</linearGradient>`,
    ...theme.glows.map(([, , , color, strength], index) => `<radialGradient id="glow${index}"><stop offset="0" stop-color="${color}" stop-opacity="${strength}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`),
    `<clipPath id="frame"><rect width="${width}" height="${height}" rx="24"/></clipPath>`,
    "</defs>",
    `<g clip-path="url(#frame)">`,
    `<rect width="${width}" height="${height}" fill="url(#bg)"/>`,
    ...theme.glows.map(([x, y, size], index) => `<circle cx="${Math.round(x * width)}" cy="${Math.round(y * height)}" r="${Math.round(size * width)}" fill="url(#glow${index})"/>`),
    calendarDecor({ theme, themeName, month, width, height }),
    "</g>",
    `<g font-family="${FAMILY}">`,
    `<rect x="${padding}" y="${padding + 14}" width="8" height="52" rx="4" fill="${accent}"/>`,
    `<text x="${padding + 24}" y="${padding + 56}" font-size="40" font-weight="700" fill="${theme.text}">${escapeXml(title)}</text>`,
    `<text x="${width - padding}" y="${padding + 56}" font-size="34" font-weight="700" fill="${accent}" text-anchor="end">${escapeXml(monthLabel)}</text>`,
  ];

  dayNames.forEach((label, column) => {
    const x = padding + column * (cellWidth + gap) + cellWidth / 2;
    parts.push(`<text x="${x}" y="${padding + layout.header + 24}" font-size="18" font-weight="700" fill="${theme.muted}" text-anchor="middle">${escapeXml(label.toLocaleUpperCase(language))}</text>`);
  });

  weeks.forEach((week, row) => {
    week.forEach((cell, column) => {
      const x = padding + column * (cellWidth + gap);
      const y = gridTop + row * (layout.cellHeight + gap);
      const key = dayKey(cell);
      const isToday = key === today;
      parts.push(
        `<rect x="${x}" y="${y}" width="${cellWidth}" height="${layout.cellHeight}" rx="${layout.radius}" fill="${cell.inMonth ? theme.cell : theme.dim}" fill-opacity="${cell.inMonth ? theme.cellOpacity : theme.cellOpacity * 0.62}" stroke="${isToday ? accent : theme.line}" stroke-opacity="${isToday ? 1 : 0.55}" stroke-width="${isToday ? 3 : 1}"/>`,
      );
      if (isToday) {
        parts.push(`<circle cx="${x + 24}" cy="${y + 23}" r="16" fill="${accent}"/>`);
        parts.push(`<text x="${x + 24}" y="${y + 30}" font-size="18" font-weight="700" fill="${inkOn(accent)}" text-anchor="middle">${cell.day}</text>`);
      } else {
        parts.push(`<text x="${x + 12}" y="${y + 30}" font-size="18" font-weight="700" fill="${cell.inMonth ? theme.text : theme.muted}" fill-opacity="${cell.inMonth ? 1 : 0.55}">${cell.day}</text>`);
      }
      const events = byDay.get(key) ?? [];
      const shown = events.length > layout.maxChips ? events.slice(0, layout.maxChips - 1) : events;
      const chipWidth = cellWidth - 12;
      shown.forEach((event, index) => {
        const chipY = y + 42 + index * (layout.chipHeight + layout.chipGap);
        const color = theme.chips[event.eventId % theme.chips.length];
        const time = clockText(event.startsAt, timeZone, hour12);
        const timeWidth = bold.width(time, 14);
        const label = fitText(event.title, regular, 14, chipWidth - timeWidth - 22);
        parts.push(
          `<rect x="${x + 6}" y="${chipY}" width="${chipWidth}" height="${layout.chipHeight}" rx="7" fill="${color}" fill-opacity="${cell.inMonth ? 1 : 0.5}"/>`,
          `<text x="${x + 13}" y="${chipY + 18}" font-size="14" fill="${inkOn(color)}"><tspan font-weight="700">${escapeXml(time)}</tspan><tspan dx="6">${escapeXml(label)}</tspan></text>`,
        );
      });
      if (events.length > shown.length) {
        const moreY = y + 42 + shown.length * (layout.chipHeight + layout.chipGap);
        parts.push(`<text x="${x + 13}" y="${moreY + 18}" font-size="14" font-weight="700" fill="${theme.muted}">+${events.length - shown.length}</text>`);
      }
    });
  });

  parts.push("</g></svg>");
  return { svg: parts.join(""), width, height };
}

// The PNG (a Buffer) for a month; the options are buildCalendarSvg's.
export async function renderCalendar(options) {
  const fonts = await loadCardFonts();
  const { svg } = buildCalendarSvg({ ...options, fonts });
  return renderPng(svg, { fonts: [fonts.regular.bytes, fonts.bold.bytes], defaultFontFamily: FAMILY });
}
