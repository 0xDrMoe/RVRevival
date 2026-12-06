import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDashboard } from "../src/dashboard/app.js";
import { badgeFor, SECRET_STYLES, SECRETS, seasonFor } from "../src/dashboard/public/fun.js";
import { CaseStore } from "../src/moderation/caseStore.js";
import { GuildSettings } from "../src/settings/guildSettings.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";
import { pageSource } from "./helpers/pageSource.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const english = JSON.parse(read("../src/dashboard/public/locales/en.json"));
const page = pageSource();
const fun = read("../src/dashboard/public/fun.js");

describe("easter eggs and the loader", () => {
  it("finds the special days", () => {
    expect(seasonFor(new Date(2027, 10, 8))).toBe("birthday");
    expect(seasonFor(new Date(2027, 9, 31))).toBe("spooky");
    expect(seasonFor(new Date(2026, 11, 2))).toBe("winter");
    expect(seasonFor(new Date(2026, 11, 31))).toBe("newyear");
    expect(seasonFor(new Date(2027, 0, 1))).toBe("newyear");
    expect(seasonFor(new Date(2027, 5, 15))).toBeNull();
  });

  it("puts a moon on the logo late at night, unless it's a special day", () => {
    expect(badgeFor(new Date(2027, 5, 15, 2, 30))).toBe("night");
    expect(badgeFor(new Date(2027, 5, 15, 5, 0))).toBeNull();
    expect(badgeFor(new Date(2027, 10, 8, 2, 0))).toBe("birthday");
  });

  it("lists each secret once and explains how to find it at the top of fun.js", () => {
    expect(new Set(SECRETS).size).toBe(SECRETS.length);
    expect(SECRETS.length).toBeGreaterThanOrEqual(16);
    const howTo = fun.split("const SVG")[0];
    for (const id of SECRETS) {
      expect(howTo, id).toMatch(new RegExp(`//\\s+${id}\\s`));
    }
  });

  it("has a message for every secret in English, in the page's strings and in fun.js", () => {
    for (const id of SECRETS.filter((secret) => secret !== "season")) {
      expect(english).toHaveProperty(`fun_secret_${id}`);
      expect(fun).toContain(`secret_${id}:`);
    }
    for (const season of ["birthday", "spooky", "winter", "newyear"]) {
      expect(english).toHaveProperty(`fun_season_${season}`);
    }
  });

  it("has every loader tip the page asks for", () => {
    const count = Number(page.match(/const FUN_TIPS = (\d+);/)[1]);
    for (let i = 1; i <= count; i += 1) {
      expect(english).toHaveProperty(`fun_tip${i}`);
    }
    expect(english).not.toHaveProperty(`fun_tip${count + 1}`);
  });

  it("names each secret style and ties it to a real secret", () => {
    for (const [style, secret] of Object.entries(SECRET_STYLES)) {
      expect(SECRETS).toContain(secret);
      expect(english).toHaveProperty(`style_${style}`);
      expect(english).toHaveProperty(`styleAbout_${style}`);
      expect(read("../src/dashboard/public/style.css")).toContain(`[data-style="${style}"]`);
    }
  });

  it("loads the easter eggs on the Terms and Privacy pages", () => {
    for (const name of ["terms", "privacy"]) {
      expect(read(`../src/dashboard/legal/${name}.html`)).toContain('src="/funPage.js"');
    }
  });
});

describe("the 404 page", () => {
  let db;
  let app;

  beforeEach(async () => {
    db = openDatabase();
    const config = {
      token: ["a".repeat(24), "b".repeat(6), "c".repeat(27)].join("."),
      clientId: "100000000000000001",
      clientSecret: "client-secret",
      url: "https://dash.example.com",
      port: 3080,
      sessionSecret: "x".repeat(40),
    };
    const discord = { clientId: config.clientId, botReach: vi.fn(async () => ({ servers: 0, members: 0 })) };
    app = await buildDashboard({ config, db, discord, guildSettings: new GuildSettings(db), store: new CaseStore(db), logger: fakeLogger() });
  });

  afterEach(async () => {
    await app.close();
    closeDatabase(db);
  });

  it("shows a page with the game to browsers", async () => {
    const response = await app.inject({ method: "GET", url: "/no-such-page?x=1", headers: { accept: "text/html,application/xhtml+xml" } });
    expect(response.statusCode).toBe(404);
    expect(response.headers["content-type"]).toContain("text/html");
    expect(response.body).toContain("This page fluttered away");
    expect(response.body).toContain('class="catch-game"');
    expect(response.body).toMatch(/\/funPage\.js\?v=[0-9a-f]{12}/);
    expect(response.headers["content-security-policy"]).toContain("script-src 'self'");
  });

  it("keeps a plain 404 for API calls and anything not asking for HTML", async () => {
    for (const [url, accept] of [
      ["/api/nothing", "text/html"],
      ["/auth/nothing", "text/html"],
      ["/missing.png", "image/png"],
      ["/no-such-page", undefined],
    ]) {
      const response = await app.inject({ method: "GET", url, headers: accept ? { accept } : {} });
      expect(response.statusCode, url).toBe(404);
      expect(response.headers["content-type"], url).toContain("application/json");
    }
  });
});
