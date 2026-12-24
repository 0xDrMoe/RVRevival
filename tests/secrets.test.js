import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDashboard } from "../src/dashboard/app.js";
import { SECRETS } from "../src/dashboard/public/fun.js";
import { SecretStore } from "../src/dashboard/secretStore.js";
import { createPersonalData } from "../src/members/personalData.js";
import { CaseStore } from "../src/moderation/caseStore.js";
import { GuildSettings } from "../src/settings/guildSettings.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";

const USER = "300000000000000001";
const OTHER = "300000000000000002";
const ORIGIN = "https://dash.example.com";

describe("secret store", () => {
  let db;
  beforeEach(() => {
    db = openDatabase();
  });
  afterEach(() => closeDatabase(db));

  it("keeps each person's found secrets, once each, in the site's order", () => {
    const store = new SecretStore(db);
    expect(store.list(USER)).toEqual([]);
    expect(store.add(USER, ["sleepy", "konami"], 10)).toEqual(["konami", "sleepy"]);
    expect(store.add(USER, ["konami", "logo", "not-a-secret", 7], 20)).toEqual(["konami", "logo", "sleepy"]);
    expect(store.add(USER, "konami")).toEqual(["konami", "logo", "sleepy"]);
    expect(db.prepare("SELECT found_at FROM dashboard_secrets WHERE user_id = ? AND secret = 'konami'").get(USER).found_at).toBe(10);
    expect(store.list(OTHER)).toEqual([]);
  });

  it("is listed and deleted by /mydata", () => {
    const store = new SecretStore(db);
    store.add(USER, ["konami", "logo"]);
    store.add(OTHER, ["logo"]);
    const data = createPersonalData({ database: db });
    expect(data.summary(USER).find((row) => row.key === "secrets")).toEqual({ key: "secrets", count: 2 });
    expect(data.deleteAll(USER)).toBe(2);
    expect(store.list(USER)).toEqual([]);
    expect(store.list(OTHER)).toEqual(["logo"]);
  });
});

describe("secret routes", () => {
  const config = {
    token: ["a".repeat(24), "b".repeat(6), "c".repeat(27)].join("."),
    clientId: "100000000000000001",
    clientSecret: "client-secret",
    url: ORIGIN,
    port: 3080,
    sessionSecret: "x".repeat(40),
  };
  let db;
  let app;
  let userId;

  beforeEach(async () => {
    userId = USER;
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
  const read = (cookies = {}) => app.inject({ method: "GET", url: "/api/me/secrets", cookies });
  const add = (cookies, secrets, origin = ORIGIN) => app.inject({ method: "POST", url: "/api/me/secrets", cookies, payload: { secrets }, headers: { origin } });

  it("tells a visitor nobody is logged in, without an error, and saves nothing for them", async () => {
    const visitor = await read();
    expect(visitor.statusCode).toBe(200);
    expect(visitor.json()).toEqual({ userId: null, secrets: [] });
    expect((await add({}, ["konami"])).statusCode).toBe(401);
    expect((await add(await login(), ["konami"], "https://evil.example")).statusCode).toBe(403);
    expect(db.prepare("SELECT COUNT(*) AS total FROM dashboard_secrets").get().total).toBe(0);
  });

  it("saves found secrets to the account that is logged in, apart from anyone else's", async () => {
    const cookies = await login();
    expect((await read(cookies)).json()).toEqual({ userId: USER, secrets: [] });
    expect((await add(cookies, ["logo", "konami", "made-up"])).json()).toEqual({ userId: USER, secrets: ["konami", "logo"] });
    // Another browser, same account.
    expect((await read(await login())).json()).toEqual({ userId: USER, secrets: ["konami", "logo"] });

    userId = OTHER;
    const other = await login();
    expect((await read(other)).json()).toEqual({ userId: OTHER, secrets: [] });
    expect((await add(other, ["sleepy"])).json()).toEqual({ userId: OTHER, secrets: ["sleepy"] });
    expect((await read(cookies)).json().secrets).toEqual(["konami", "logo"]);
  });

  it("refuses anything that isn't a short list of names", async () => {
    const cookies = await login();
    for (const secrets of [undefined, "konami", [1], Array(SECRETS.length + 1).fill("konami")]) {
      expect((await add(cookies, secrets)).statusCode, JSON.stringify(secrets)).toBe(400);
    }
  });
});

// fun.js in a pretend browser: localStorage, a server that answers like the
// routes above, and a document that only counts events.
describe("found secrets in the browser", () => {
  let fun;
  let storage;
  let server;
  let events;

  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  beforeEach(async () => {
    vi.resetModules();
    storage = new Map();
    // loggedIn: the account's id, or null. found: what each account has.
    server = { loggedIn: null, found: { [USER]: [], [OTHER]: [] }, calls: [], down: false };
    events = [];
    vi.stubGlobal("localStorage", {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
    });
    vi.stubGlobal("document", { dispatchEvent: (event) => events.push(event.type) });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, { method, body }) => {
        server.calls.push(`${method} ${url}`);
        if (server.down) {
          throw new TypeError("offline");
        }
        const id = server.loggedIn;
        if (method === "POST") {
          if (!id) {
            return { status: 401, ok: false, json: async () => ({ error: "login" }) };
          }
          const added = JSON.parse(body).secrets;
          server.found[id] = SECRETS.filter((secret) => server.found[id].includes(secret) || added.includes(secret));
        }
        return { status: 200, ok: true, json: async () => ({ userId: id, secrets: id ? server.found[id] : [] }) };
      }),
    );
    fun = await import("../src/dashboard/public/fun.js");
  });

  afterEach(() => vi.unstubAllGlobals());

  const waiting = () => JSON.parse(storage.get("rabble-secrets") ?? "[]");

  it("moves secrets found in this browser to the account on the first load after logging in", async () => {
    // What the site kept before secrets were tied to accounts.
    storage.set("rabble-secrets", JSON.stringify(["logo", "konami"]));
    server.loggedIn = USER;
    server.found[USER] = ["sleepy"];
    expect(await fun.syncSecrets()).toEqual(["konami", "logo", "sleepy"]);
    expect(server.found[USER]).toEqual(["konami", "logo", "sleepy"]);
    expect(waiting()).toEqual([]);
    expect(server.calls).toEqual(["GET /api/me/secrets", "POST /api/me/secrets"]);
    // Nothing left to hand over next time.
    await fun.syncSecrets();
    expect(server.calls.slice(2)).toEqual(["GET /api/me/secrets"]);
  });

  it("shows the account's secrets in a browser that never found any", async () => {
    server.loggedIn = USER;
    server.found[USER] = ["logo"];
    expect(fun.foundSecrets()).toEqual([]);
    await fun.syncSecrets();
    expect(fun.hasSecret("logo")).toBe(true);
    expect(events).toEqual(["rabble:secrets"]);
  });

  it("saves a new secret to the account right away, and only once", async () => {
    server.loggedIn = USER;
    await fun.syncSecrets();
    expect(fun.noteSecret("konami")).toBe(true);
    expect(fun.hasSecret("konami")).toBe(true);
    await settle();
    expect(server.found[USER]).toEqual(["konami"]);
    expect(waiting()).toEqual([]);
    expect(fun.noteSecret("konami")).toBe(false);
    expect(fun.noteSecret("not-a-secret")).toBe(false);
    await settle();
    expect(server.calls.filter((call) => call.startsWith("POST"))).toHaveLength(1);
  });

  it("puts the secrets away on logging out, and gives each account its own", async () => {
    server.loggedIn = USER;
    server.found[USER] = ["logo", "konami"];
    await fun.syncSecrets();
    expect(fun.foundSecrets()).toEqual(["konami", "logo"]);

    server.loggedIn = null;
    expect(await fun.syncSecrets()).toEqual([]);

    server.loggedIn = OTHER;
    expect(await fun.syncSecrets()).toEqual([]);
    expect(server.found[OTHER]).toEqual([]);

    server.loggedIn = USER;
    expect(await fun.syncSecrets()).toEqual(["konami", "logo"]);
  });

  it("holds what a visitor finds until they log in", async () => {
    await fun.syncSecrets();
    expect(fun.noteSecret("flutter")).toBe(true);
    await settle();
    expect(server.calls.filter((call) => call.startsWith("POST"))).toHaveLength(0);
    expect(fun.foundSecrets()).toEqual(["flutter"]);
    server.loggedIn = USER;
    await fun.syncSecrets();
    expect(server.found[USER]).toEqual(["flutter"]);
    expect(waiting()).toEqual([]);
  });

  it("keeps a secret waiting while the site can't be reached, and sends it on the next load", async () => {
    server.loggedIn = USER;
    await fun.syncSecrets();
    server.down = true;
    expect(fun.noteSecret("pulse")).toBe(true);
    await settle();
    expect(await fun.syncSecrets()).toEqual(["pulse"]);
    expect(waiting()).toEqual(["pulse"]);
    server.down = false;
    await fun.syncSecrets();
    expect(server.found[USER]).toEqual(["pulse"]);
    expect(waiting()).toEqual([]);
  });

  it("still works where the browser refuses storage", async () => {
    const refuse = () => {
      throw new Error("denied");
    };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
    server.loggedIn = USER;
    server.found[USER] = ["logo"];
    expect(await fun.syncSecrets()).toEqual(["logo"]);
    expect(fun.noteSecret("konami")).toBe(true);
    await settle();
    expect(server.found[USER]).toEqual(["konami", "logo"]);
  });
});

describe("secrets earned by visiting pages", () => {
  let fun;
  let toasts;

  beforeEach(async () => {
    vi.resetModules();
    toasts = [];
    const session = new Map();
    const local = new Map();
    const store = (map) => ({ getItem: (key) => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value)), removeItem: (key) => map.delete(key) });
    vi.stubGlobal("localStorage", store(local));
    vi.stubGlobal("sessionStorage", store(session));
    const element = () => ({ setAttribute() {}, append() {}, replaceChildren() {}, set textContent(value) { if (value) toasts.push(value); }, className: "", hidden: false });
    vi.stubGlobal("document", {
      dispatchEvent() {},
      querySelector: () => null,
      createElement: element,
      createElementNS: element,
      body: { append() {} },
    });
    vi.stubGlobal("fetch", vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ userId: null, secrets: [] }) })));
    fun = await import("../src/dashboard/public/fun.js");
  });

  afterEach(() => vi.unstubAllGlobals());

  const visit = (page) => fun.notePage({ pathname: `/g/123456789012345678/${page}`, search: "" });

  it("announces the dashboard explorer secret once, not on every page after it", () => {
    for (let i = 1; i <= 14; i += 1) {
      visit(`page${i}`);
    }
    expect(toasts).toEqual([]);
    visit("page15");
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toContain("Fifteen dashboard pages visited");
    // Pages seen before, and new ones, say nothing more.
    visit("page3");
    visit("page15");
    visit("page16");
    expect(toasts).toHaveLength(1);
    expect(fun.hasSecret("explorer")).toBe(true);
  });

  it("stays quiet in a later visit once the secret is found", () => {
    for (let i = 1; i <= 15; i += 1) {
      visit(`page${i}`);
    }
    // A new tab: the visit's own count starts again, the found secret doesn't.
    sessionStorage.removeItem("rabble-pages-123456789012345678");
    for (let i = 1; i <= 15; i += 1) {
      visit(`page${i}`);
    }
    expect(toasts).toHaveLength(1);
  });
});
