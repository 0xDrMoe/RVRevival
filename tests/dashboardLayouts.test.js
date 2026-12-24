import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDashboard } from "../src/dashboard/app.js";
import { LayoutStore } from "../src/dashboard/layoutStore.js";
import {
  cleanLayout,
  hideItem,
  isDefaultLayout,
  isLayoutPage,
  MAX_HEIGHT,
  MAX_LAYOUT_ITEMS,
  MAX_LAYOUT_PAGES,
  MIN_HEIGHT,
  moveItem,
  pickLayoutCopy,
  resizeItem,
  resolveLayout,
  savedLayout,
  setItemHeight,
} from "../src/dashboard/public/layoutModel.js";
import { CaseStore } from "../src/moderation/caseStore.js";
import { GuildSettings } from "../src/settings/guildSettings.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";
import { dashboardSource } from "./helpers/pageSource.js";

const PUBLIC = new URL("../src/dashboard/public/", import.meta.url);
const DEFAULTS = [
  { id: "tiles", span: 12 },
  { id: "chart", span: 12 },
  { id: "recent", span: 7 },
  { id: "commands", span: 5 },
];
const ids = (items) => items.map((item) => item.id);

describe("layout rules", () => {
  it("gives the page's own layout when nothing is saved", () => {
    const items = resolveLayout(DEFAULTS, null);
    expect(items).toEqual(DEFAULTS.map((item) => ({ ...item, height: null, hidden: false })));
    expect(isDefaultLayout(DEFAULTS, items)).toBe(true);
  });

  it("moves, resizes and hides cards, and saves only what changed", () => {
    let items = resolveLayout(DEFAULTS, null);
    items = moveItem(items, "recent", 0);
    items = resizeItem(items, "chart", 8);
    items = setItemHeight(items, "chart", 333);
    items = hideItem(items, "commands", true);
    expect(isDefaultLayout(DEFAULTS, items)).toBe(false);
    const saved = savedLayout(DEFAULTS, items);
    expect(saved).toEqual({ v: 1, items: [{ id: "recent" }, { id: "tiles" }, { id: "chart", span: 8, height: 340 }, { id: "commands", hidden: true }] });
    expect(cleanLayout(saved)).toEqual(saved);
    expect(resolveLayout(DEFAULTS, saved)).toEqual(items);
  });

  it("keeps sizes inside the grid", () => {
    const items = resolveLayout(DEFAULTS, null);
    expect(resizeItem(items, "chart", 1)[1].span).toBe(3);
    expect(resizeItem(items, "chart", 40)[1].span).toBe(12);
    expect(resizeItem(items, "chart", 4, 6)[1].span).toBe(6);
    expect(setItemHeight(items, "chart", 10)[1].height).toBe(MIN_HEIGHT);
    expect(setItemHeight(items, "chart", 99999)[1].height).toBe(MAX_HEIGHT);
    expect(setItemHeight(setItemHeight(items, "chart", 400), "chart", null)[1].height).toBeNull();
    expect(ids(moveItem(items, "tiles", 99))).toEqual(["chart", "recent", "commands", "tiles"]);
    expect(moveItem(items, "nope", 0)).toBe(items);
  });

  it("puts cards added to a page since after the card they follow, and drops cards that are gone", () => {
    const saved = { v: 1, items: [{ id: "commands" }, { id: "gone", span: 4 }, { id: "tiles" }] };
    expect(ids(resolveLayout(DEFAULTS, saved))).toEqual(["commands", "tiles", "chart", "recent"]);
    expect(ids(resolveLayout(DEFAULTS, { v: 1, items: [{ id: "recent" }, { id: "commands" }] }))).toEqual(["tiles", "chart", "recent", "commands"]);
  });

  it("refuses anything that isn't a layout", () => {
    const bad = [
      null,
      "x",
      [],
      { v: 2, items: [] },
      { v: 1 },
      { v: 1, items: [{ id: "a" }, { id: "a" }] },
      { v: 1, items: [{ id: "<script>" }] },
      { v: 1, items: [{ id: "a", span: 2 }] },
      { v: 1, items: [{ id: "a", span: 13 }] },
      { v: 1, items: [{ id: "a", span: 4.5 }] },
      { v: 1, items: [{ id: "a", height: 50 }] },
      { v: 1, items: [{ id: "a", height: "400" }] },
      { v: 1, items: [{ id: "a", hidden: "yes" }] },
      { v: 1, items: Array.from({ length: MAX_LAYOUT_ITEMS + 1 }, (_, index) => ({ id: `c${index}` })) },
    ];
    for (const layout of bad) {
      expect(cleanLayout(layout), JSON.stringify(layout)).toBeNull();
    }
    // Unknown fields are dropped, not kept.
    expect(cleanLayout({ v: 1, extra: 1, items: [{ id: "a", span: 6, note: "x", hidden: false }] })).toEqual({ v: 1, items: [{ id: "a", span: 6 }] });
    expect(resolveLayout(DEFAULTS, { v: 1, items: [{ id: "tiles", span: 99 }] })).toEqual(resolveLayout(DEFAULTS, null));
    expect(isLayoutPage("overview")).toBe(true);
    expect(isLayoutPage("../etc")).toBe(false);
    expect(isLayoutPage("")).toBe(false);
  });

  it("lets the browser's copy win only while it holds an unsent, newer change", () => {
    const layout = { v: 1, items: [{ id: "a" }] };
    const server = { layout, updatedAt: 100 };
    expect(pickLayoutCopy(server, null)).toEqual({ use: "server", push: false });
    expect(pickLayoutCopy(server, { layout, at: 500 })).toEqual({ use: "server", push: false });
    expect(pickLayoutCopy(server, { layout, at: 500, pending: true })).toEqual({ use: "local", push: true });
    expect(pickLayoutCopy(server, { layout, at: 50, pending: true })).toEqual({ use: "server", push: false });
    expect(pickLayoutCopy(server, { layout: null, at: 500, pending: true })).toEqual({ use: "none", push: true });
    expect(pickLayoutCopy(undefined, { layout, at: 500 })).toEqual({ use: "none", push: false });
    expect(pickLayoutCopy(undefined, { layout, at: 1, pending: true })).toEqual({ use: "local", push: true });
  });
});

describe("layout store", () => {
  const USER = "300000000000000001";
  const layout = { v: 1, items: [{ id: "chart", span: 8 }] };

  it("keeps one layout per person and page", () => {
    const store = new LayoutStore();
    expect(store.list(USER)).toEqual({});
    expect(store.set(USER, "overview", layout, 10)).toEqual({ layout, updatedAt: 10 });
    store.set(USER, "overview", { v: 1, items: [{ id: "chart", hidden: true }] }, 20);
    store.set("300000000000000002", "overview", layout, 30);
    expect(store.list(USER)).toEqual({ overview: { layout: { v: 1, items: [{ id: "chart", hidden: true }] }, updatedAt: 20 } });
    expect(store.delete(USER, "overview")).toBe(true);
    expect(store.delete(USER, "overview")).toBe(false);
    expect(store.list("300000000000000002")).toHaveProperty("overview");
  });

  it("refuses bad pages, bad layouts and too many pages", () => {
    const store = new LayoutStore();
    expect(store.set(USER, "Not A Page", layout)).toEqual({ error: "bad-page" });
    expect(store.set(USER, "overview", { v: 1, items: [{ id: "a", span: 1 }] })).toEqual({ error: "bad-layout" });
    for (let index = 0; index < MAX_LAYOUT_PAGES; index += 1) {
      expect(store.set(USER, `page${index}`, layout).error).toBeUndefined();
    }
    expect(store.set(USER, "onemore", layout)).toEqual({ error: "too-many" });
    // A page they already arranged can still change.
    expect(store.set(USER, "page0", layout).error).toBeUndefined();
  });
});

describe("layout routes", () => {
  const ORIGIN = "https://dash.example.com";
  const config = { token: ["a".repeat(24), "b".repeat(6), "c".repeat(27)].join("."), clientId: "100000000000000001", clientSecret: "s", url: ORIGIN, port: 3080, sessionSecret: "x".repeat(40) };
  let db;
  let app;
  let userId;

  beforeEach(async () => {
    userId = "300000000000000001";
    db = openDatabase();
    const discord = {
      clientId: config.clientId,
      authorizeUrl: (state) => `https://discord.com/oauth2/authorize?state=${state}`,
      exchangeCode: vi.fn(async () => ({ accessToken: "t", expiresInSeconds: 604800 })),
      revokeToken: vi.fn(async () => {}),
      fetchUser: vi.fn(async () => ({ id: userId, username: "moe", global_name: "Moe", avatar: null })),
      fetchUserGuilds: vi.fn(async () => []),
      botGuildIds: vi.fn(async () => new Set()),
    };
    app = await buildDashboard({ config, db, discord, guildSettings: new GuildSettings(db), store: new CaseStore(db), logger: fakeLogger() });
  });

  afterEach(async () => {
    await app.close();
    closeDatabase(db);
  });

  async function login() {
    const start = await app.inject({ method: "GET", url: "/auth/login" });
    const state = new URL(start.headers.location).searchParams.get("state");
    const callback = await app.inject({ method: "GET", url: `/auth/callback?code=abc&state=${state}`, cookies: { rabble_oauth_state: start.cookies.find((cookie) => cookie.name === "rabble_oauth_state").value } });
    return { rabble_session: callback.cookies.find((cookie) => cookie.name === "rabble_session").value };
  }
  const send = (cookies, method, url, payload) => app.inject({ method, url, cookies, payload, headers: { origin: ORIGIN } });

  it("needs a login, and changes only come from the dashboard itself", async () => {
    expect((await app.inject({ method: "GET", url: "/api/me/layouts" })).statusCode).toBe(401);
    expect((await send({}, "PUT", "/api/me/layouts/overview", { layout: { v: 1, items: [] } })).statusCode).toBe(401);
    const cookies = await login();
    const foreign = await app.inject({ method: "PUT", url: "/api/me/layouts/overview", cookies, payload: { layout: { v: 1, items: [] } }, headers: { origin: "https://evil.example" } });
    expect(foreign.statusCode).toBe(403);
  });

  it("saves, lists and resets a person's layouts, apart from anyone else's", async () => {
    const cookies = await login();
    const layout = { v: 1, items: [{ id: "chart", span: 8, height: 400 }, { id: "tiles", hidden: true }] };
    const saved = await send(cookies, "PUT", "/api/me/layouts/overview", { layout });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().layout).toEqual(layout);
    expect((await app.inject({ method: "GET", url: "/api/me/layouts", cookies })).json().layouts.overview.layout).toEqual(layout);

    userId = "300000000000000002";
    const other = await login();
    expect((await app.inject({ method: "GET", url: "/api/me/layouts", cookies: other })).json()).toEqual({ layouts: {} });
    expect((await send(other, "DELETE", "/api/me/layouts/overview")).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/api/me/layouts", cookies })).json().layouts).toHaveProperty("overview");

    expect((await send(cookies, "DELETE", "/api/me/layouts/overview")).json()).toEqual({ ok: true });
    expect((await app.inject({ method: "GET", url: "/api/me/layouts", cookies })).json()).toEqual({ layouts: {} });
  });

  it("refuses a layout that breaks the rules", async () => {
    const cookies = await login();
    for (const [page, layout] of [
      ["overview", { v: 1, items: [{ id: "a", span: 99 }] }],
      ["overview", "nope"],
      ["Bad%20Page", { v: 1, items: [] }],
    ]) {
      const answer = await send(cookies, "PUT", `/api/me/layouts/${page}`, { layout });
      expect(answer.statusCode).toBe(400);
      expect(answer.json()).toMatchObject({ key: "api_layoutNotSaved" });
    }
    expect((await app.inject({ method: "GET", url: "/api/me/layouts", cookies })).json()).toEqual({ layouts: {} });
  });
});

describe("the Edit layout page code", () => {
  const board = readFileSync(new URL("layoutBoard.js", PUBLIC), "utf8");

  it("has every string it asks for, in every language", () => {
    const named = new Set([...board.matchAll(/\bt\(\s*"(\w+)"/g)].map((match) => match[1]));
    for (const pair of board.matchAll(/\? "(layout\w+)" : "(layout\w+)"/g)) {
      named.add(pair[1]).add(pair[2]);
    }
    expect(named.size).toBeGreaterThan(25);
    for (const file of readdirSync(new URL("locales/", PUBLIC))) {
      const strings = JSON.parse(readFileSync(new URL(`locales/${file}`, PUBLIC), "utf8"));
      for (const key of named) {
        expect(strings, `${file} ${key}`).toHaveProperty(key);
      }
    }
  });

  it("is wired into the Overview and the settings pages, and only loaded with the dashboard", () => {
    const page = dashboardSource();
    expect(page).toContain('import { createLayoutBoards } from "./layoutBoard.js";');
    expect(page).toMatch(/layoutBoard\(\{\s*page: "overview"/);
    expect(page).toContain("layoutBoard({ page: pageId, container: cardArea");
    expect(readFileSync(new URL("app.js", PUBLIC), "utf8")).not.toContain("layoutBoard");
    // Styles go through classes and CSS variables: the page's security policy allows no inline styles.
    expect(board).not.toMatch(/setAttribute\("style"|style:\s/);
  });

  it("has a rule for every width a card can have", () => {
    const css = readFileSync(new URL("style.css", PUBLIC), "utf8");
    for (let span = 3; span <= 12; span += 1) {
      expect(css).toContain(`.layout-board > [data-span="${span}"] { grid-column: span ${span}; }`);
    }
  });
});
