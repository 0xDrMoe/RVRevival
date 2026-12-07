// A person's own layout of a dashboard page: the order of its cards, how wide
// and tall each one is, and which are hidden. This file is the rules only
// (no page elements), shared by the page (layoutBoard.js) and the server,
// which checks a layout with cleanLayout before keeping it (layoutStore.js).
//
// A page's cards sit on a grid of 12 columns. A card's `span` is how many
// columns it takes; its `height` is in pixels, or absent to be as tall as its
// content. A saved layout lists only what the person changed from the page's
// own layout, in their order:
//
//   { v: 1, items: [{ id: "chart", span: 8 }, { id: "recent", hidden: true }] }

export const LAYOUT_VERSION = 1;
export const GRID_COLUMNS = 12;
export const MIN_SPAN = 3;
export const MIN_HEIGHT = 120;
export const MAX_HEIGHT = 1600;
export const HEIGHT_STEP = 20;
export const MAX_LAYOUT_ITEMS = 60;
export const MAX_LAYOUT_PAGES = 100;

const ITEM_ID = /^[A-Za-z0-9_.:~-]{1,64}$/;
const PAGE_ID = /^[a-z][A-Za-z0-9_-]{0,39}$/;

export const isLayoutPage = (page) => typeof page === "string" && PAGE_ID.test(page);

const whole = (value) => typeof value === "number" && Number.isInteger(value);
export const clampSpan = (span, min = MIN_SPAN) => Math.min(GRID_COLUMNS, Math.max(min, Math.round(span)));
export const clampHeight = (height) => Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.round(height / HEIGHT_STEP) * HEIGHT_STEP));

// A layout from outside (a request, browser storage) made safe to keep: only
// known fields with allowed values, each card once. Returns null when it isn't
// a layout at all, so the caller can refuse it.
export function cleanLayout(raw) {
  if (!raw || typeof raw !== "object" || raw.v !== LAYOUT_VERSION || !Array.isArray(raw.items) || raw.items.length > MAX_LAYOUT_ITEMS) {
    return null;
  }
  const seen = new Set();
  const items = [];
  for (const entry of raw.items) {
    if (!entry || typeof entry !== "object" || typeof entry.id !== "string" || !ITEM_ID.test(entry.id) || seen.has(entry.id)) {
      return null;
    }
    seen.add(entry.id);
    const item = { id: entry.id };
    if (entry.span !== undefined) {
      if (!whole(entry.span) || entry.span < MIN_SPAN || entry.span > GRID_COLUMNS) {
        return null;
      }
      item.span = entry.span;
    }
    if (entry.height !== undefined) {
      if (!whole(entry.height) || entry.height < MIN_HEIGHT || entry.height > MAX_HEIGHT) {
        return null;
      }
      item.height = entry.height;
    }
    if (entry.hidden !== undefined) {
      if (typeof entry.hidden !== "boolean") {
        return null;
      }
      if (entry.hidden) {
        item.hidden = true;
      }
    }
    items.push(item);
  }
  return { v: LAYOUT_VERSION, items };
}

// The page's cards as this person arranged them: [{ id, span, height, hidden }].
// `defaults` is the page's own layout, [{ id, span }] in order. Cards the saved
// layout doesn't know (added to the page since) go after the card they follow
// on the page; cards it knows that are gone are dropped.
export function resolveLayout(defaults, saved) {
  const byId = new Map(defaults.map((item) => [item.id, item]));
  const result = [];
  const placed = new Set();
  for (const entry of cleanLayout(saved)?.items ?? []) {
    const base = byId.get(entry.id);
    if (base) {
      placed.add(entry.id);
      result.push({ id: entry.id, span: entry.span ?? base.span, height: entry.height ?? null, hidden: entry.hidden === true });
    }
  }
  defaults.forEach((base, index) => {
    if (placed.has(base.id)) {
      return;
    }
    const before = defaults.slice(0, index).map((item) => item.id);
    let at = 0;
    for (let i = result.length - 1; i >= 0; i -= 1) {
      if (before.includes(result[i].id)) {
        at = i + 1;
        break;
      }
    }
    result.splice(at, 0, { id: base.id, span: base.span, height: null, hidden: false });
  });
  return result;
}

// True when `items` (from resolveLayout) is just the page's own layout.
export function isDefaultLayout(defaults, items) {
  return (
    defaults.length === items.length &&
    defaults.every((base, index) => {
      const item = items[index];
      return item.id === base.id && item.span === base.span && item.height === null && !item.hidden;
    })
  );
}

// What to save for `items`: every card in order, with only its changes.
export function savedLayout(defaults, items) {
  const byId = new Map(defaults.map((item) => [item.id, item]));
  return {
    v: LAYOUT_VERSION,
    items: items.slice(0, MAX_LAYOUT_ITEMS).map((item) => ({
      id: item.id,
      ...(item.span !== byId.get(item.id)?.span ? { span: item.span } : {}),
      ...(item.height !== null ? { height: item.height } : {}),
      ...(item.hidden ? { hidden: true } : {}),
    })),
  };
}

// The changes below return a new list and leave `items` alone.

// Moves the card `id` to position `to` (0 is first).
export function moveItem(items, id, to) {
  const from = items.findIndex((item) => item.id === id);
  if (from === -1) {
    return items;
  }
  const next = items.filter((item) => item.id !== id);
  next.splice(Math.min(next.length, Math.max(0, to)), 0, items[from]);
  return next;
}

const change = (items, id, values) => items.map((item) => (item.id === id ? { ...item, ...values } : item));

export const resizeItem = (items, id, span, min = MIN_SPAN) => change(items, id, { span: clampSpan(span, min) });
// A height of null means "as tall as its content".
export const setItemHeight = (items, id, height) => change(items, id, { height: height === null ? null : clampHeight(height) });
export const hideItem = (items, id, hidden) => change(items, id, { hidden: Boolean(hidden) });

// Which of two copies of a page's layout to use: the server's ({ layout,
// updatedAt } or undefined) or this browser's ({ layout, at, pending } or
// null; a null layout there means "reset"). The browser's copy wins only while
// it holds a change the server never received and is the newer one.
// Returns { use: "server" | "local" | "none", push } where `push` says the
// local copy should be sent to the server.
export function pickLayoutCopy(server, local) {
  const localWins = Boolean(local?.pending) && (!server || (local.at ?? 0) > server.updatedAt);
  if (localWins) {
    return { use: local.layout ? "local" : "none", push: true };
  }
  return { use: server ? "server" : "none", push: false };
}
