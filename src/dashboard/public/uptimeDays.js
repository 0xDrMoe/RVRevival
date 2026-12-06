// The days behind the uptime bars. A bar is one UTC day; choosing it shows
// that day's uptime and the incidents that touched it (public/app.js).

export const DAY_MS = 24 * 60 * 60 * 1000;

// Midnight UTC at the start of the day `at` falls in.
export const utcDayStart = (at) => Math.floor(at / DAY_MS) * DAY_MS;

// The start of each bar's day, oldest first, for `count` bars ending today.
export function barDays(count, now = Date.now()) {
  const today = utcDayStart(now);
  return Array.from({ length: count }, (_, index) => today - (count - 1 - index) * DAY_MS);
}

// The incidents going on at any moment of the day starting at `dayStart`,
// earliest first. One still open runs until `now`. `lists` is what
// /api/public/incidents gave ({ active, past }), or null.
export function incidentsOnDay(lists, dayStart, now = Date.now()) {
  const dayEnd = dayStart + DAY_MS;
  return [...(lists?.active ?? []), ...(lists?.past ?? [])]
    .filter((incident) => incident.startedAt < dayEnd && (incident.resolvedAt ?? now) >= dayStart)
    .sort((a, b) => a.startedAt - b.startedAt || a.id - b.id);
}

// The bar to move to from `index` for a key, or null when the key isn't one of ours.
export function barForKey(key, index, count, { rtl = false } = {}) {
  const step = { ArrowLeft: rtl ? 1 : -1, ArrowRight: rtl ? -1 : 1 }[key];
  if (step !== undefined) {
    return Math.min(count - 1, Math.max(0, index + step));
  }
  return key === "Home" ? 0 : key === "End" ? count - 1 : null;
}
