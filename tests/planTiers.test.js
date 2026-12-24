// The Custom branding tier and lifetime plans: what a subscription is for,
// which servers get the server's own bot, and how Stripe sells and ends them.
import { createHmac } from "node:crypto";
import { ChannelType, PermissionFlagsBits } from "discord.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigError, stripeSettings } from "../src/config.js";
import { buildDashboard } from "../src/dashboard/app.js";
import { LIFETIME, PLAN_PRICES, Tier } from "../src/dashboard/public/planLimits.js";
import { CaseStore } from "../src/moderation/caseStore.js";
import { brandingOf, customBotAllowed, Plan, PlanStore, usePlanStore } from "../src/plans/plans.js";
import { createStripe, handleStripeEvent, syncStripeSubscription } from "../src/plans/stripe.js";
import { Provider, SERVERS_PER_SUBSCRIPTION, SubscriptionStore } from "../src/plans/subscriptions.js";
import { GuildSettings } from "../src/settings/guildSettings.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";

const USER = "300000000000000001";
const OTHER = "300000000000000002";
const [G1, G2, G3, G4, G5] = [1, 2, 3, 4, 5].map((n) => `90000000000000000${n}`);

function stores() {
  const db = openDatabase();
  let clock = 1_000_000_000_000;
  const now = () => clock;
  const subscriptions = new SubscriptionStore(db, { now });
  const plans = new PlanStore(db, { now, subscriptions });
  return { db, subscriptions, plans, advance: (ms) => (clock += ms) };
}

describe("plan tiers", () => {
  afterEach(() => usePlanStore(null));

  it("prices a year at ten months and keeps Pro's prices", () => {
    expect(PLAN_PRICES.pro).toMatchObject({ month: { amount: 499 }, year: { amount: 4999 }, lifetime: { amount: 19900 } });
    expect(PLAN_PRICES.branding).toMatchObject({ month: { amount: 999 }, year: { amount: 9999 }, lifetime: { amount: 39900 } });
  });

  it("gives custom branding to the servers picked first, as far as branding plans reach", () => {
    const { db, subscriptions, plans, advance } = stores();
    subscriptions.save({ provider: Provider.STRIPE, externalId: "sub_pro", userId: USER, status: "active" });
    for (const guild of [G1, G2, G3]) {
      advance(1);
      subscriptions.pick(USER, guild);
    }
    expect(subscriptions.get("stripe", "sub_pro").tier).toBe(Tier.PRO);
    expect(subscriptions.brandingServers(USER)).toBe(0);
    expect(plans.branding(G1)).toBe(false);

    subscriptions.save({ provider: Provider.STRIPE, externalId: "sub_brand", userId: USER, status: "active", tier: Tier.BRANDING });
    for (const guild of [G4, G5]) {
      advance(1);
      subscriptions.pick(USER, guild);
    }
    expect(subscriptions.servers(USER)).toBe(2 * SERVERS_PER_SUBSCRIPTION);
    expect(subscriptions.brandingServers(USER)).toBe(SERVERS_PER_SUBSCRIPTION);
    expect(subscriptions.picks(USER).map((pick) => [pick.guildId, pick.counted, pick.branding])).toEqual([
      [G1, true, true],
      [G2, true, true],
      [G3, true, true],
      [G4, true, false],
      [G5, true, false],
    ]);
    expect([G1, G4].map((guild) => plans.branding(guild))).toEqual([true, false]);
    expect(plans.plan(G4)).toBe(Plan.PRO);

    // The branding plan ends: Pro stays on the first three, the own bot goes.
    subscriptions.save({ provider: Provider.STRIPE, externalId: "sub_brand", userId: USER, status: "ended", tier: Tier.BRANDING });
    expect(plans.branding(G1)).toBe(false);
    expect(plans.plan(G1)).toBe(Plan.PRO);
    closeDatabase(db);
  });

  it("includes custom branding in a developer grant, not in a trial, and keeps older bots on Pro", () => {
    const { db, plans } = stores();
    plans.grant(G1, Plan.PRO, { by: OTHER });
    plans.startTrial(G2, { by: USER });
    expect(plans.branding(G1)).toBe(true);
    expect(plans.plan(G2)).toBe(Plan.PRO);
    expect(plans.branding(G2)).toBe(false);

    usePlanStore(plans);
    expect(brandingOf(G1)).toBe(true);
    expect(customBotAllowed(G2)).toBe(false);
    expect(customBotAllowed(G2, { kept: false })).toBe(false);
    // Set up while custom bots came with Pro: it runs while the server has Pro.
    expect(customBotAllowed(G2, { kept: true })).toBe(true);
    expect(customBotAllowed(G3, { kept: true })).toBe(false);
    closeDatabase(db);
  });

  it("reads the optional price settings and refuses one price used twice", () => {
    const base = { STRIPE_SECRET_KEY: "sk_live_a", STRIPE_WEBHOOK_SECRET: "whsec_b", STRIPE_PRICE_ID: "price_c" };
    expect(
      stripeSettings({ ...base, STRIPE_BRANDING_PRICE_ID: "price_d", STRIPE_BRANDING_PRICE_ID_YEARLY: "price_e", STRIPE_LIFETIME_PRICE_ID: "price_f", STRIPE_BRANDING_LIFETIME_PRICE_ID: "price_g" }),
    ).toMatchObject({ brandingPriceId: "price_d", brandingYearlyPriceId: "price_e", lifetimePriceId: "price_f", brandingLifetimePriceId: "price_g" });
    expect(() => stripeSettings({ ...base, STRIPE_BRANDING_PRICE_ID: "price_c" })).toThrow(ConfigError);
    expect(() => stripeSettings({ ...base, STRIPE_LIFETIME_PRICE_ID: "prod_1" })).toThrow(/STRIPE_LIFETIME_PRICE_ID/);
  });
});

describe("tiers and lifetime plans with Stripe", () => {
  const options = {
    secretKey: "sk_test_1",
    priceId: "price_pm",
    yearlyPriceId: "price_py",
    lifetimePriceId: "price_pl",
    brandingPriceIds: { month: "price_bm", year: "price_by", lifetime: "price_bl" },
  };

  it("sells each tier by its own prices and pays once for a lifetime plan", async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ url: "https://checkout.stripe.com/c/1" }) }));
    const stripe = createStripe({ ...options, fetch });
    const form = () => new URLSearchParams(fetch.mock.calls.at(-1)[1].body);
    expect(stripe.sells("year", Tier.BRANDING)).toBe(true);
    expect(stripe.sells(LIFETIME)).toBe(true);
    expect(createStripe({ secretKey: "sk_test_1", priceId: "price_pm", fetch }).sells("month", Tier.BRANDING)).toBe(false);
    expect([stripe.tierOfPrice("price_by"), stripe.tierOfPrice("price_pl"), stripe.tierOfPrice("price_x"), stripe.tierOfPrice(null)]).toEqual([Tier.BRANDING, Tier.PRO, null, null]);

    await stripe.checkout({ userId: USER, successUrl: "https://a/pro?paid=1", cancelUrl: "https://a/pro", period: "year", tier: Tier.BRANDING });
    expect(form().get("line_items[0][price]")).toBe("price_by");
    expect(form().get("subscription_data[metadata][tier]")).toBe(Tier.BRANDING);
    // A subscription is never a lifetime plan.
    await expect(stripe.checkout({ userId: USER, period: LIFETIME })).rejects.toThrow(TypeError);

    await stripe.lifetimeCheckout({ userId: USER, successUrl: "https://a/pro?paid=1", cancelUrl: "https://a/pro", tier: Tier.BRANDING });
    expect(form().get("mode")).toBe("payment");
    expect(form().get("line_items[0][price]")).toBe("price_bl");
    expect(form().get("metadata[kind]")).toBe(LIFETIME);
    expect(form().get("metadata[tier]")).toBe(Tier.BRANDING);
    expect(form().get("metadata[user_id]")).toBe(USER);
    expect(form().get("customer_creation")).toBe("always");
    expect(form().has("subscription_data[metadata][user_id]")).toBe(false);
    await expect(createStripe({ secretKey: "sk_test_1", priceId: "price_pm", fetch }).lifetimeCheckout({ userId: USER })).rejects.toThrow(TypeError);
  });

  it("saves a paid lifetime plan once, and ends it on a full refund or a dispute", async () => {
    const { db, subscriptions, plans } = stores();
    const stripe = {};
    const session = (extra = {}) => ({
      type: "checkout.session.completed",
      data: { object: { id: "cs_1", payment_status: "paid", payment_intent: "pi_1", customer: "cus_1", amount_total: 25000, currency: "usd", metadata: { kind: LIFETIME, user_id: USER, tier: Tier.BRANDING }, ...extra } },
    });
    // Not paid yet (a bank transfer on its way): nothing.
    expect(await handleStripeEvent(session({ payment_status: "unpaid" }), { stripe, subscriptions })).toBeNull();
    expect(await handleStripeEvent(session({ metadata: { kind: LIFETIME, user_id: "someone" } }), { stripe, subscriptions })).toBeNull();
    const saved = await handleStripeEvent(session(), { stripe, subscriptions });
    expect(saved).toMatchObject({ externalId: "pi_1", userId: USER, status: "active", period: LIFETIME, tier: Tier.BRANDING, amount: 25000, currency: "usd", endsAt: null, renewsAt: null, customerId: "cus_1" });
    expect(subscriptions.servers(USER)).toBe(SERVERS_PER_SUBSCRIPTION);
    subscriptions.pick(USER, G1);
    expect(plans.branding(G1)).toBe(true);
    expect(subscriptions.forUser(USER)[0].active).toBe(true);

    // Part of the money back changes nothing; someone else's payment neither.
    const onRisk = vi.fn();
    expect(await handleStripeEvent({ type: "charge.refunded", data: { object: { id: "ch_1", payment_intent: "pi_1", refunded: false } } }, { stripe, subscriptions, onRisk })).toBeNull();
    expect(await handleStripeEvent({ type: "charge.refunded", data: { object: { id: "ch_2", payment_intent: "pi_other", refunded: true } } }, { stripe, subscriptions, onRisk })).toBeNull();
    expect(plans.branding(G1)).toBe(true);
    expect(await handleStripeEvent({ type: "charge.refunded", data: { object: { id: "ch_1", payment_intent: "pi_1", refunded: true } } }, { stripe, subscriptions, onRisk })).toMatchObject({ status: "ended", providerStatus: "refunded" });
    expect(onRisk).toHaveBeenCalledTimes(3);
    expect(plans.plan(G1)).toBe(Plan.FREE);
    // Stripe sends the paid event again: the refunded plan stays ended.
    expect(await handleStripeEvent(session(), { stripe, subscriptions })).toMatchObject({ status: "ended" });

    // Without a payment ID the Checkout Session's own ID names it; a dispute ends one too.
    const second = session({ id: "cs_2", payment_intent: "pi_2", metadata: { kind: LIFETIME, user_id: OTHER } });
    expect(await handleStripeEvent(second, { stripe, subscriptions })).toMatchObject({ userId: OTHER, tier: Tier.PRO });
    expect(await handleStripeEvent({ type: "charge.dispute.created", data: { object: { id: "dp_1", payment_intent: "pi_2" } } }, { stripe, subscriptions })).toMatchObject({ status: "ended", providerStatus: "disputed" });
    expect(await handleStripeEvent(session({ id: "cs_3", payment_intent: null, metadata: { kind: LIFETIME, user_id: OTHER } }), { stripe, subscriptions })).toMatchObject({ externalId: "cs_3" });
    closeDatabase(db);
  });

  it("follows a plan changed in the billing portal by its price", async () => {
    const { db, subscriptions } = stores();
    const real = createStripe({ ...options, fetch: async () => ({ ok: true, json: async () => ({}) }) });
    const subscription = (price, metadata) => ({ id: "sub_1", status: "active", customer: "cus_1", metadata, items: { data: [{ quantity: 1, price: { id: price, unit_amount: 999, currency: "usd", recurring: { interval: "month" } } }] } });
    const stripe = { tierOfPrice: real.tierOfPrice, subscription: vi.fn(async () => subscription("price_pm", { user_id: USER, tier: Tier.PRO })) };
    expect(await syncStripeSubscription("sub_1", { stripe, subscriptions })).toMatchObject({ tier: Tier.PRO });
    // Moved to Custom branding in the portal: the metadata still says Pro.
    stripe.subscription.mockResolvedValueOnce(subscription("price_bm", { user_id: USER, tier: Tier.PRO }));
    expect(await syncStripeSubscription("sub_1", { stripe, subscriptions })).toMatchObject({ tier: Tier.BRANDING, userId: USER });
    // A price that isn't one of ours: what Checkout wrote, else what was saved.
    stripe.subscription.mockResolvedValueOnce(subscription("price_other", { user_id: USER }));
    expect(await syncStripeSubscription("sub_1", { stripe, subscriptions })).toMatchObject({ tier: Tier.BRANDING });
    closeDatabase(db);
  });
});

describe("the Pro page's tiers", () => {
  const URL_ORIGIN = "https://dash.example.com";
  let db;
  let app;
  let stripe;

  async function start() {
    db = openDatabase();
    stripe = {
      sells: (period, tier = Tier.PRO) => tier === Tier.BRANDING || period !== LIFETIME,
      checkout: vi.fn(async () => "https://checkout.stripe.com/c/1"),
      lifetimeCheckout: vi.fn(async () => "https://checkout.stripe.com/c/2"),
      portal: vi.fn(async () => "https://billing.stripe.com/p/1"),
      subscription: vi.fn(async (id) => ({ id, status: "active", customer: "cus_1", metadata: { user_id: USER } })),
    };
    const discord = {
      clientId: "100000000000000001",
      authorizeUrl: (state) => `https://discord.com/oauth2/authorize?state=${state}`,
      exchangeCode: vi.fn(async () => ({ accessToken: "token", expiresInSeconds: 604800 })),
      revokeToken: vi.fn(async () => {}),
      fetchUser: vi.fn(async () => ({ id: USER, username: "moe", avatar: null })),
      fetchUserGuilds: vi.fn(async () => [{ id: G1, name: "One", icon: null, owner: true, permissions: String(PermissionFlagsBits.Administrator) }]),
      botGuildIds: vi.fn(async () => new Set([G1])),
      application: vi.fn(async () => ({ owner: { id: OTHER } })),
      guild: vi.fn(async (id) => ({ id, name: "A server", icon: null, owner_id: USER, roles: [{ id, name: "@everyone", permissions: "0", position: 0 }] })),
      channels: vi.fn(async () => [{ id: "800000000000000001", name: "general", type: ChannelType.GuildText, position: 0 }]),
      member: vi.fn(async () => null),
      botMember: vi.fn(async () => ({ roles: [] })),
      postMessage: vi.fn(async () => ({})),
      entitlements: vi.fn(async () => []),
    };
    app = await buildDashboard({
      config: {
        token: ["a".repeat(24), "b".repeat(6), "c".repeat(27)].join("."),
        clientId: "100000000000000001",
        clientSecret: "client-secret",
        url: URL_ORIGIN,
        port: 3080,
        sessionSecret: "x".repeat(40),
        stripe: { secretKey: "sk_test_1", webhookSecret: "whsec_test", priceId: "price_1" },
      },
      db,
      discord,
      guildSettings: new GuildSettings(db),
      store: new CaseStore(db),
      logger: fakeLogger(),
      stripe,
    });
  }

  afterEach(async () => {
    await app.close();
    closeDatabase(db);
  });

  async function login() {
    const begin = await app.inject({ method: "GET", url: "/auth/login" });
    const stateCookie = begin.cookies.find((cookie) => cookie.name === "rabble_oauth_state");
    const state = new URL(begin.headers.location).searchParams.get("state");
    const callback = await app.inject({ method: "GET", url: `/auth/callback?code=abc&state=${state}`, cookies: { rabble_oauth_state: stateCookie.value } });
    return { rabble_session: callback.cookies.find((cookie) => cookie.name === "rabble_session").value };
  }
  const send = (cookies, method, url, payload) => app.inject({ method, url, cookies, payload, headers: { origin: URL_ORIGIN } });
  const hook = (body) => {
    const time = Math.floor(Date.now() / 1000);
    const signature = `t=${time},v1=${createHmac("sha256", "whsec_test").update(`${time}.${body}`).digest("hex")}`;
    return app.inject({ method: "POST", url: "/hooks/stripe", payload: body, headers: { "content-type": "application/json", "stripe-signature": signature } });
  };

  it("lists the plans on sale, opens the right Checkout, and shows a lifetime plan", async () => {
    await start();
    const cookies = await login();
    const before = (await send(cookies, "GET", "/api/pro")).json();
    expect(Object.keys(before.plans.pro)).toEqual(["month", "year"]);
    expect(before.plans.branding).toEqual(PLAN_PRICES.branding);
    expect(before.brandingServers).toBe(0);

    expect((await send(cookies, "POST", "/api/pro/checkout", { period: "year", tier: "branding" })).json()).toEqual({ url: "https://checkout.stripe.com/c/1" });
    expect(stripe.checkout).toHaveBeenLastCalledWith(expect.objectContaining({ userId: USER, period: "year", tier: "branding", coupon: null }));
    expect((await send(cookies, "POST", "/api/pro/checkout", { period: "lifetime", tier: "branding" })).json()).toEqual({ url: "https://checkout.stripe.com/c/2" });
    expect(stripe.lifetimeCheckout).toHaveBeenCalledWith(expect.objectContaining({ userId: USER, tier: "branding", successUrl: `${URL_ORIGIN}/pro?paid=1` }));
    // Lifetime Pro has no price here, and made-up tiers are refused.
    expect((await send(cookies, "POST", "/api/pro/checkout", { period: "lifetime" })).statusCode).toBe(400);
    expect((await send(cookies, "POST", "/api/pro/checkout", { tier: "gold" })).statusCode).toBe(400);

    const paid = JSON.stringify({
      id: "evt_1",
      type: "checkout.session.completed",
      data: { object: { id: "cs_1", payment_status: "paid", payment_intent: "pi_1", customer: "cus_1", amount_total: 25000, currency: "usd", metadata: { kind: "lifetime", user_id: USER, tier: "branding" } } },
    });
    expect((await hook(paid)).json()).toEqual({ received: true });
    expect((await send(cookies, "POST", `/api/guilds/${G1}/pro`, {})).json().plan).toMatchObject({ id: "pro", branding: true });
    const after = (await send(cookies, "GET", "/api/pro")).json();
    expect(after).toMatchObject({ servers: SERVERS_PER_SUBSCRIPTION, brandingServers: SERVERS_PER_SUBSCRIPTION, billingPortal: true, picks: [{ guildId: G1, counted: true, branding: true }] });
    expect(after.subscriptions).toEqual([expect.objectContaining({ provider: "stripe", tier: "branding", period: "lifetime", amount: 25000, active: true, renewsAt: null, endsAt: null, cancels: false })]);

    const refund = JSON.stringify({ id: "evt_2", type: "charge.refunded", data: { object: { id: "ch_1", payment_intent: "pi_1", refunded: true } } });
    expect((await hook(refund)).json()).toEqual({ received: true });
    expect((await send(cookies, "GET", `/api/guilds/${G1}`)).json().plan).toMatchObject({ id: "free", branding: false });
  });
});
