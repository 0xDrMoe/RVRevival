// The objects drawn behind a calendar's days: butterflies, stars, petals,
// leaves and so on, one kind per theme (options.js CALENDAR_THEMES `decor`).
// They sit under the day boxes, which are slightly see-through, so they show
// in the title bar, between the boxes and faintly through them, and dates and
// events stay easy to read.
//
// Where each object goes is worked out from the month, so a month always
// looks the same (the picture is drawn again whenever an event changes) and
// each month looks a little different.

// A small repeatable random number maker (mulberry32).
function randomFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const hash = (text) => [...text].reduce((total, char) => (Math.imul(total, 31) + char.charCodeAt(0)) >>> 0, 7);
const round = (value) => Math.round(value * 10) / 10;

// Each shape is drawn around 0,0 and is about 24 units across.
const SHAPES = {
  butterfly: (color) =>
    `<g fill="${color}"><path d="M0,0C-3,-13 -17,-14 -15,-2C-14,4 -6,3 0,0Z"/><path d="M0,0C3,-13 17,-14 15,-2C14,4 6,3 0,0Z"/><path d="M0,1C-9,2 -12,12 -6,12C-2,12 -1,6 0,1Z"/><path d="M0,1C9,2 12,12 6,12C2,12 1,6 0,1Z"/><rect x="-1" y="-6" width="2" height="15" rx="1"/></g>`,
  sparkle: (color) => `<path fill="${color}" d="M0,-12Q1.6,-1.6 12,0Q1.6,1.6 0,12Q-1.6,1.6 -12,0Q-1.6,-1.6 0,-12Z"/>`,
  dot: (color) => `<circle r="7" fill="${color}"/>`,
  ring: (color) => `<circle r="10" fill="none" stroke="${color}" stroke-width="2.5"/>`,
  moon: (color) => `<path fill="${color}" d="M5,-11A11.5,11.5 0 1,0 5,11A9,9 0 1,1 5,-11Z"/>`,
  petal: (color) => `<path fill="${color}" d="M0,-12C8,-7 8,5 2,11L0,8L-2,11C-8,5 -8,-7 0,-12Z"/>`,
  blossom: (color) => `<g fill="${color}">${[0, 72, 144, 216, 288].map((turn) => `<path transform="rotate(${turn})" d="M0,-1C5,-5 5,-11 0,-13C-5,-11 -5,-5 0,-1Z"/>`).join("")}</g>`,
  leaf: (color) => `<g><path fill="${color}" d="M0,-13C10,-6 9,7 0,13C-9,7 -10,-6 0,-13Z"/><path d="M0,-9V13" stroke="${color}" stroke-width="1.6" stroke-opacity="0.9"/></g>`,
  triangle: (color) => `<path fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" d="M0,-12L11,8H-11Z"/>`,
  diamond: (color) => `<path fill="${color}" d="M0,-13L9,0L0,13L-9,0Z"/>`,
  cross: (color) => `<path fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" d="M-8,0H8M0,-8V8"/>`,
  cloud: (color) => `<path fill="${color}" d="M-12,6A6,6 0 0,1 -9,-5A8,8 0 0,1 6,-6A6.5,6.5 0 0,1 12,6Z"/>`,
};

// What each kind of decor scatters: [shape, share of the objects].
const SCATTER = {
  butterflies: [["butterfly", 0.6], ["sparkle", 0.4]],
  confetti: [["dot", 0.4], ["ring", 0.25], ["triangle", 0.2], ["cross", 0.15]],
  night: [["sparkle", 0.75], ["dot", 0.25]],
  aurora: [["sparkle", 0.7], ["dot", 0.3]],
  sunset: [["cloud", 0.5], ["sparkle", 0.5]],
  neon: [["triangle", 0.35], ["ring", 0.3], ["cross", 0.35]],
  petals: [["petal", 0.6], ["blossom", 0.4]],
  leaves: [["leaf", 0.75], ["dot", 0.25]],
  monarch: [["butterfly", 0.5], ["diamond", 0.25], ["sparkle", 0.25]],
};

// The big set pieces some themes have, drawn before the scattered objects.
const SCENES = {
  night: ({ width, colors }) =>
    `<g transform="translate(${Math.round(width * 0.6)},68) rotate(-18) scale(3.8)" opacity="0.55">${SHAPES.moon(colors[0])}</g>`,
  aurora: ({ width, height, colors, random }) =>
    [0, 1, 2]
      .map((index) => {
        const y = height * (0.16 + index * 0.27 + random() * 0.06);
        const lift = 60 + random() * 70;
        return `<path d="M-40,${round(y)}C${round(width * 0.25)},${round(y - lift)} ${round(width * 0.45)},${round(y + lift)} ${round(width * 0.7)},${round(y - lift * 0.4)}S${round(width * 0.95)},${round(y + lift * 0.5)} ${width + 40},${round(y - lift * 0.6)}" fill="none" stroke="${colors[index % colors.length]}" stroke-width="${70 - index * 14}" stroke-linecap="round" stroke-opacity="0.2"/>`;
      })
      .join(""),
  sunset: ({ width, height, colors }) =>
    `<g opacity="0.9"><circle cx="${width - 190}" cy="${height + 30}" r="330" fill="${colors[0]}" fill-opacity="0.16"/><circle cx="${width - 190}" cy="${height + 30}" r="240" fill="${colors[1]}" fill-opacity="0.18"/><circle cx="${width - 190}" cy="${height + 30}" r="150" fill="${colors[2]}" fill-opacity="0.22"/></g>`,
  neon: ({ width, height, colors }) => {
    const lines = [];
    for (let x = -height; x < width; x += 90) {
      lines.push(`<path d="M${x},${height}L${x + height},0" stroke="${colors[0]}" stroke-width="1.5" stroke-opacity="0.16"/>`);
    }
    for (let y = 60; y < height; y += 90) {
      lines.push(`<path d="M0,${y}H${width}" stroke="${colors[1]}" stroke-width="1.5" stroke-opacity="0.12"/>`);
    }
    return lines.join("");
  },
};

// The SVG for a theme's background objects, to put right after the
// background. `theme` is an entry of CALENDAR_THEMES.
export function calendarDecor({ theme, themeName, month, width, height }) {
  const kinds = SCATTER[theme.decor];
  if (!kinds) {
    return "";
  }
  const colors = theme.decorColors ?? theme.chips;
  const random = randomFrom(hash(`${themeName}:${month.year}-${month.month}`));
  const parts = [SCENES[theme.decor]?.({ width, height, colors, random }) ?? ""];
  const pick = () => {
    let roll = random();
    for (const [shape, share] of kinds) {
      roll -= share;
      if (roll <= 0) {
        return shape;
      }
    }
    return kinds[0][0];
  };
  // A loose grid with each object nudged inside its square, so they spread
  // over the whole picture instead of clumping.
  const columns = 8;
  const rows = Math.max(4, Math.round((height / width) * columns));
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      if (random() < 0.22) {
        continue;
      }
      const x = ((column + 0.15 + random() * 0.7) / columns) * width;
      const y = ((row + 0.15 + random() * 0.7) / rows) * height;
      const big = random() < 0.2;
      const scale = big ? 2.6 + random() * 1.8 : 0.9 + random() * 1.3;
      const opacity = (big ? 0.2 : 0.3) + random() * 0.22;
      const turn = Math.round(random() * 70 - 35);
      const color = colors[Math.floor(random() * colors.length)];
      parts.push(`<g transform="translate(${round(x)},${round(y)}) rotate(${turn}) scale(${round(scale)})" opacity="${round(opacity * (theme.decorStrength ?? 1))}">${SHAPES[pick()](color)}</g>`);
    }
  }
  return `<g>${parts.join("")}</g>`;
}
