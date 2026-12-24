import { describe, expect, it } from "vitest";
import { SAFE_NEXT } from "../src/dashboard/app.js";
import { PLAN_PRICES, PRO_PRICES } from "../src/dashboard/public/planLimits.js";
import { TRIAL_DAYS } from "../src/plans/plans.js";
import { SERVERS_PER_SUBSCRIPTION } from "../src/plans/subscriptions.js";
import { closeDatabase } from "../src/storage/database.js";
import { proDashboard } from "./helpers/proDashboard.js";

describe("the Pro page for visitors", () => {
  it("gives a visitor the prices without a login, and nothing about anyone", async () => {
    const dash = await proDashboard();
    const response = await dash.send({}, "GET", "/api/public/pro");
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      visitor: true,
      buy: { discord: null, card: false, yearly: false, gifts: [], cardTrialDays: null },
      launch: null,
      prices: PRO_PRICES,
      plans: PLAN_PRICES,
      brandingServers: 0,
      trialDays: TRIAL_DAYS,
      perSubscription: SERVERS_PER_SUBSCRIPTION,
      servers: 0,
      billingPortal: false,
      subscriptions: [],
      picks: [],
    });
    // The page itself is served to everyone, with its words in the HTML.
    const page = await dash.send({}, "GET", "/pro");
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('<div class="prerender"><h1>Rabble Pro</h1>');
    expect(page.body).not.toContain('name="robots"');
    // The private Pro state still needs a login.
    expect((await dash.send({}, "GET", "/api/pro")).statusCode).toBe(401);
    await dash.app.close();
    closeDatabase(dash.db);
  });

  it("brings a visitor back to the Pro page after logging in", async () => {
    const dash = await proDashboard();
    const begin = await dash.app.inject({ method: "GET", url: "/auth/login?next=%2Fpro" });
    const cookie = (name) => begin.cookies.find((entry) => entry.name === name).value;
    const state = new URL(begin.headers.location).searchParams.get("state");
    const callback = await dash.app.inject({
      method: "GET",
      url: `/auth/callback?code=abc&state=${state}`,
      cookies: { rabble_oauth_state: cookie("rabble_oauth_state"), rabble_next: cookie("rabble_next") },
    });
    expect(callback.headers.location).toBe("/pro");
    for (const next of ["/pro/../dev", "//evil.example.com/pro", "/pro?section=x", "/prox"]) {
      expect(SAFE_NEXT.test(next), next).toBe(false);
    }
    await dash.app.close();
    closeDatabase(dash.db);
  });

  it("answers the quiet login check without an error for visitors", async () => {
    const dash = await proDashboard();
    const quiet = await dash.send({}, "GET", "/api/me?quiet=1");
    expect(quiet.statusCode).toBe(200);
    expect(quiet.json()).toEqual({ anonymous: true });
    expect((await dash.send({}, "GET", "/api/me")).statusCode).toBe(401);
    const cookies = await dash.login();
    const me = (await dash.send(cookies, "GET", "/api/me?quiet=1")).json();
    expect(me.anonymous).toBeUndefined();
    expect(me.user.id).toBeDefined();
    await dash.app.close();
    closeDatabase(dash.db);
  });
});
