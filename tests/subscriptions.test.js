import { createHmac } from "node:crypto";
import { ChannelType, PermissionFlagsBits } from "discord.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDashboard } from "../src/dashboard/app.js";
import { ConfigError, proSkuId, stripeSettings } from "../src/config.js";
import { discordStoreUrl, entitlementSubscription, saveEntitlement, syncEntitlements } from "../src/plans/discordEntitlements.js";
import { PlanStore, Plan, ProSource } from "../src/plans/plans.js";
import { createStripe, eventSubscriptionId, handleStripeEvent, STRIPE_API_VERSION, STRIPE_WEBHOOK_EVENTS, stripeForm, stripeSubscription, verifyStripeSignature } from "../src/plans/stripe.js";
import { MAX_PRO_SERVERS, Provider, ProServerRefused, SERVERS_PER_SUBSCRIPTION, SubscriptionStore } from "../src/plans/subscriptions.js";
import { CaseStore } from "../src/moderation/caseStore.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { LevelStore } from "../src/leveling/levelStore.js";
import { fakeLogger } from "./helpers/fakes.js";

const USER = "300000000000000001";
const OTHER = "300000000000000002";
const SKU = "400000000000000001";
const G1 = "900000000000000001";
const G2 = "900000000000000002";
const G3 = "900000000000000003";
const G4 = "900000000000000004";
const DAY = 86_400_000;

function stores() {
  const db = openDatabase();
  let clock = 1_000_000_000_000;
  const now = () => clock;
  const subscriptions = new SubscriptionStore(db, { now });
  const plans = new PlanStore(db, { now, subscriptions });
  return { db, subscriptions, plans, advance: (ms) => (clock += ms), now };
}

describe("Pro subscriptions", () => {
  it("gives each subscription's servers to the ones its buyer picks first", () => {
    const { db, subscriptions, plans, advance } = stores();
    expect(() => subscriptions.pick(USER, G1)).toThrow(ProServerRefused);
    expect(SERVERS_PER_SUBSCRIPTION).toBe(2);
    subscriptions.save({ provider: Provider.STRIPE, externalId: "sub_1", userId: USER, status: "active", customerId: "cus_1", servers: 3 });
    expect(subscriptions.servers(USER)).toBe(3);
    for (const guild of [G1, G2, G3]) {
      advance(1);
      subscriptions.pick(USER, guild);
    }
    expect(() => subscriptions.pick(USER, G4)).toThrow(expect.objectContaining({ reason: "no-servers" }));
    // Picking again changes nothing.
    expect(subscriptions.pick(USER, G1).map((pick) => pick.guildId)).toEqual([G1, G2, G3]);
    expect(plans.get(G1)).toMatchObject({ plan: Plan.PRO, source: ProSource.SUBSCRIPTION, subscriber: USER, trialAvailable: false });
    expect(plans.proGuildIds()).toEqual(new Set([G1, G2, G3]));
    expect(() => plans.startTrial(G2)).toThrow(expect.objectContaining({ reason: "has-pro" }));

    // A second subscription with a different provider adds servers.
    subscriptions.save({ provider: Provider.DISCORD, externalId: "500000000000000001", userId: USER, status: "active", servers: 3 });
    advance(1);
    subscriptions.pick(USER, G4);
    expect(plans.plan(G4)).toBe(Plan.PRO);

    // The card one ends: the first three picks keep Pro, the last waits.
    subscriptions.save({ provider: Provider.STRIPE, externalId: "sub_1", userId: USER, status: "ended", endsAt: null });
    expect(subscriptions.picks(USER).map((pick) => [pick.guildId, pick.counted])).toEqual([
      [G1, true],
      [G2, true],
      [G3, true],
      [G4, false],
    ]);
    expect(plans.plan(G4)).toBe(Plan.FREE);
    // Taking Pro off one moves the waiting one up.
    expect(subscriptions.unpick(USER, G2)).toBe(true);
    expect(subscriptions.unpick(USER, G2)).toBe(false);
    expect(plans.plan(G4)).toBe(Plan.PRO);
    // The customer stays for the billing portal.
    expect(subscriptions.customerOf(USER)).toBe("cus_1");
    expect(subscriptions.forUser(USER).map((entry) => [entry.provider, entry.active])).toEqual([
      ["discord", true],
      ["stripe", false],
    ]);
    closeDatabase(db);
  });

  it("keeps a subscription with an end date until then, and a grant shows over it", () => {
    const { db, subscriptions, plans, advance, now } = stores();
    subscriptions.save({ provider: Provider.DISCORD, externalId: "500000000000000002", userId: USER, status: "active", endsAt: now() + DAY });
    subscriptions.pick(USER, G1);
    plans.grant(G1, Plan.PRO, { note: "Partner" });
    expect(plans.get(G1)).toMatchObject({ source: ProSource.GRANT, subscriber: USER });
    plans.grant(G1, Plan.FREE);
    expect(plans.get(G1)).toMatchObject({ plan: Plan.PRO, source: ProSource.SUBSCRIPTION });
    advance(DAY + 1);
    expect(plans.get(G1)).toMatchObject({ plan: Plan.FREE, subscriber: null });
    expect(subscriptions.servers(USER)).toBe(0);
    closeDatabase(db);
  });

  it("refuses bad records, bad servers and more than the most servers", () => {
    const { db, subscriptions } = stores();
    expect(() => subscriptions.save({ provider: "paypal", externalId: "x", userId: USER, status: "active" })).toThrow(TypeError);
    expect(() => subscriptions.save({ provider: Provider.STRIPE, externalId: "x", userId: "moe", status: "active" })).toThrow(TypeError);
    expect(() => subscriptions.save({ provider: Provider.STRIPE, externalId: "x", userId: USER, status: "paused" })).toThrow(TypeError);
    subscriptions.save({ provider: Provider.STRIPE, externalId: "sub_big", userId: USER, status: "active", servers: 1000 });
    expect(subscriptions.servers(USER)).toBe(MAX_PRO_SERVERS);
    expect(() => subscriptions.pick(USER, "nope")).toThrow(expect.objectContaining({ reason: "bad-server" }));
    closeDatabase(db);
  });

  it("lets Pro servers keep 90 days of leaderboard history", () => {
    const { db } = stores();
    const levels = new LevelStore(db);
    const now = 200 * DAY;
    levels.addXp({ guildId: G1, userId: USER, amount: 10, now: now - 60 * DAY });
    levels.addXp({ guildId: G2, userId: USER, amount: 10, now: now - 60 * DAY });
    expect(levels.prune(now, new Set([G1]))).toBe(1);
    expect(levels.prune(now + 40 * DAY, new Set([G1]))).toBe(1);
    closeDatabase(db);
  });
});

describe("Pro bought in Discord", () => {
  it("reads an entitlement for the Pro SKU", () => {
    const now = Date.parse("2026-12-04T00:00:00Z");
    expect(entitlementSubscription({ id: "1", sku_id: "other", user_id: USER }, SKU)).toBeNull();
    expect(entitlementSubscription({ id: "1", sku_id: SKU }, SKU)).toBeNull();
    expect(entitlementSubscription({ id: "11", sku_id: SKU, user_id: USER, ends_at: null }, SKU, now)).toMatchObject({ provider: "discord", externalId: "11", userId: USER, status: "active", endsAt: null });
    expect(entitlementSubscription({ id: "12", sku_id: SKU, user_id: USER, ends_at: "2026-12-20T00:00:00Z" }, SKU, now)).toMatchObject({ status: "active", endsAt: Date.parse("2026-12-20T00:00:00Z") });
    expect(entitlementSubscription({ id: "13", sku_id: SKU, user_id: USER, ends_at: "2026-12-01T00:00:00Z" }, SKU, now)).toMatchObject({ status: "ended" });
    expect(entitlementSubscription({ id: "14", sku_id: SKU, user_id: USER, deleted: true }, SKU, now)).toMatchObject({ status: "ended" });
    // A discord.js Entitlement.
    expect(entitlementSubscription({ id: "15", skuId: SKU, userId: USER, endsTimestamp: null, guildId: G1 }, SKU, now)).toMatchObject({ status: "active", guildId: G1 });
    expect(discordStoreUrl("100000000000000001", SKU)).toBe(`https://discord.com/application-directory/100000000000000001/store/${SKU}`);
  });

  it("saves events, puts Pro on a server it was bought in, and ends it when deleted", () => {
    const { db, subscriptions, plans } = stores();
    saveEntitlement(subscriptions, { id: "21", skuId: SKU, userId: USER, guildId: G1 }, SKU);
    expect(plans.plan(G1)).toBe(Plan.PRO);
    saveEntitlement(subscriptions, { id: "21", skuId: SKU, userId: USER, guildId: G1 }, SKU, { deleted: true });
    expect(plans.plan(G1)).toBe(Plan.FREE);
    expect(saveEntitlement(subscriptions, { id: "22", skuId: "other", userId: USER }, SKU)).toBeNull();
    closeDatabase(db);
  });

  it("reads every page of entitlements", async () => {
    const { db, subscriptions } = stores();
    const all = Array.from({ length: 150 }, (_, index) => ({ id: String(600000000000000000n + BigInt(index)), sku_id: SKU, user_id: index % 2 ? USER : OTHER }));
    const list = vi.fn(async (query) => {
      const after = query.get("after");
      expect(query.get("sku_ids")).toBe(SKU);
      return all.filter((entry) => !after || BigInt(entry.id) > BigInt(after)).slice(0, Number(query.get("limit")));
    });
    expect(await syncEntitlements({ list, subscriptions, skuId: SKU })).toBe(150);
    expect(list).toHaveBeenCalledTimes(2);
    expect(subscriptions.servers(USER)).toBe(75 * SERVERS_PER_SUBSCRIPTION > MAX_PRO_SERVERS ? MAX_PRO_SERVERS : 75 * SERVERS_PER_SUBSCRIPTION);
    expect(await syncEntitlements({ list, subscriptions, skuId: undefined })).toBe(0);
    closeDatabase(db);
  });
});

describe("Pro bought with a card (Stripe)", () => {
  const SECRET = "whsec_test";
  const sign = (body, time = Math.floor(Date.now() / 1000), secret = SECRET) => `t=${time},v1=${createHmac("sha256", secret).update(`${time}.${body}`).digest("hex")}`;

  it("checks Stripe's signature, its age and the exact body", () => {
    const body = JSON.stringify({ id: "evt_1" });
    const now = Date.now();
    expect(verifyStripeSignature(sign(body), Buffer.from(body), SECRET, { now })).toBe(true);
    expect(verifyStripeSignature(`${sign(body)},v1=${"0".repeat(64)}`, body, SECRET, { now })).toBe(true);
    expect(verifyStripeSignature(sign(body), Buffer.from(`${body} `), SECRET, { now })).toBe(false);
    expect(verifyStripeSignature(sign(body, undefined, "whsec_other"), body, SECRET, { now })).toBe(false);
    expect(verifyStripeSignature(sign(body, Math.floor(now / 1000) - 301), body, SECRET, { now })).toBe(false);
    expect(verifyStripeSignature("t=1", body, SECRET, { now })).toBe(false);
    expect(verifyStripeSignature(undefined, body, SECRET, { now })).toBe(false);
  });

  it("reads a subscription, keeping Pro while Stripe retries a card", () => {
    const base = { id: "sub_1", customer: "cus_1", metadata: { user_id: USER }, items: { data: [{ quantity: 2 }] } };
    expect(stripeSubscription({ ...base, status: "active" })).toMatchObject({ status: "active", servers: 2 * SERVERS_PER_SUBSCRIPTION, customerId: "cus_1", endsAt: null });
    expect(stripeSubscription({ ...base, status: "past_due" }).status).toBe("active");
    // What the Pro page shows: the plan's period and price, when it renews, and a cancel at the period's end.
    const yearly = {
      ...base,
      status: "active",
      items: { data: [{ quantity: 1, current_period_end: 1_900_000_000, price: { unit_amount: 4999, currency: "usd", recurring: { interval: "year" } } }] },
    };
    expect(stripeSubscription(yearly)).toMatchObject({ period: "year", amount: 4999, currency: "usd", renewsAt: 1_900_000_000_000, cancels: false, endsAt: null, providerStatus: "active" });
    expect(stripeSubscription({ ...yearly, cancel_at_period_end: true })).toMatchObject({ status: "active", cancels: true, endsAt: 1_900_000_000_000, renewsAt: 1_900_000_000_000 });
    expect(stripeSubscription({ ...yearly, cancel_at: 1_850_000_000 })).toMatchObject({ cancels: true, endsAt: 1_850_000_000_000 });
    expect(stripeSubscription({ ...base, status: "canceled", ended_at: 1_800_000_000 })).toMatchObject({ status: "ended", endsAt: 1_800_000_000_000 });
    expect(stripeSubscription({ ...base, status: "active", metadata: {} })).toBeNull();
    expect(stripeForm({ a: [{ b: 1 }], c: { d: "x" }, e: undefined }).toString()).toBe("a%5B0%5D%5Bb%5D=1&c%5Bd%5D=x");
  });

  it("asks Stripe for Checkout, the portal and subscriptions", async () => {
    const fetch = vi.fn(async (url) => ({ ok: true, json: async () => (url.endsWith("/sub_1") ? { id: "sub_1" } : { url: "https://checkout.stripe.com/c/1" }) }));
    const stripe = createStripe({ secretKey: "sk_test_1", priceId: "price_1", fetch });
    expect(await stripe.checkout({ userId: USER, successUrl: "https://a/pro?paid=1", cancelUrl: "https://a/pro" })).toBe("https://checkout.stripe.com/c/1");
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://api.stripe.com/v1/checkout/sessions");
    expect(init.headers.Authorization).toBe("Bearer sk_test_1");
    const form = new URLSearchParams(init.body);
    expect(form.get("mode")).toBe("subscription");
    expect(form.get("line_items[0][price]")).toBe("price_1");
    expect(form.get("subscription_data[metadata][user_id]")).toBe(USER);
    expect(form.get("client_reference_id")).toBe(USER);
    expect(form.has("customer")).toBe(false);
    expect(form.has("managed_payments[enabled]")).toBe(false);
    expect(form.get("integration_identifier")).toMatch(/^rabble_pro_[a-z]{8}$/);
    // Stripe picks payment methods, and Managed Payments handles tax.
    expect([...form.keys()].some((key) => /payment_method_types|automatic_tax|tax_id_collection/.test(key))).toBe(false);
    expect(init.headers["Stripe-Version"]).toBe(STRIPE_API_VERSION);
    await stripe.portal({ customerId: "cus_1", returnUrl: "https://a/pro" });
    expect(new URLSearchParams(fetch.mock.calls[1][1].body).get("customer")).toBe("cus_1");
    expect(await stripe.subscription("sub_1")).toEqual({ id: "sub_1" });

    const managed = createStripe({ secretKey: "rk_live_1", priceId: "price_1", managedPayments: true, fetch });
    await managed.checkout({ userId: USER, successUrl: "https://a/pro?paid=1", cancelUrl: "https://a/pro", customerId: "cus_1" });
    const managedForm = new URLSearchParams(fetch.mock.calls.at(-1)[1].body);
    expect(managedForm.get("managed_payments[enabled]")).toBe("true");
    expect(managedForm.get("customer")).toBe("cus_1");

    expect(stripe.sells("month")).toBe(true);
    expect(stripe.sells("year")).toBe(false);
    await expect(stripe.checkout({ userId: USER, period: "year" })).rejects.toThrow(TypeError);
    const yearly = createStripe({ secretKey: "sk_test_1", priceId: "price_1", yearlyPriceId: "price_2", fetch });
    expect(yearly.sells("year")).toBe(true);
    await yearly.checkout({ userId: USER, successUrl: "https://a/pro?paid=1", cancelUrl: "https://a/pro", period: "year" });
    expect(new URLSearchParams(fetch.mock.calls.at(-1)[1].body).get("line_items[0][price]")).toBe("price_2");
    await yearly.checkout({ userId: USER, successUrl: "https://a/pro?paid=1", cancelUrl: "https://a/pro" });
    expect(new URLSearchParams(fetch.mock.calls.at(-1)[1].body).get("line_items[0][price]")).toBe("price_1");

    // A customer from a sandbox, after the switch to live keys: Checkout starts without it.
    const calls = [];
    const missing = createStripe({
      secretKey: "sk_test_1",
      priceId: "price_1",
      fetch: async (url, init) => {
        calls.push(new URLSearchParams(init.body));
        return calls.length === 1
          ? { ok: false, status: 400, json: async () => ({ error: { code: "resource_missing", param: "customer", message: "No such customer" } }) }
          : { ok: true, json: async () => ({ url: "https://checkout.stripe.com/c/2" }) };
      },
    });
    expect(await missing.checkout({ userId: USER, successUrl: "https://a/pro?paid=1", cancelUrl: "https://a/pro", customerId: "cus_old" })).toBe("https://checkout.stripe.com/c/2");
    expect(calls[0].get("customer")).toBe("cus_old");
    expect(calls[1].has("customer")).toBe(false);

    const failing = createStripe({ secretKey: "sk_test_1", priceId: "price_1", fetch: async () => ({ ok: false, status: 400, json: async () => ({ error: { message: "No such price" } }) }) });
    await expect(failing.checkout({ userId: USER })).rejects.toMatchObject({ name: "StripeError", status: 400 });
  });

  it("saves the subscription an event is about, read again from Stripe", async () => {
    const { db, subscriptions } = stores();
    const stripe = { subscription: vi.fn(async (id) => ({ id, status: "active", customer: "cus_9", metadata: { user_id: USER } })) };
    expect(await handleStripeEvent({ type: "invoice.paid", data: { object: {} } }, { stripe, subscriptions })).toBeNull();
    expect(await handleStripeEvent({ type: "checkout.session.completed", data: { object: { subscription: "sub_9" } } }, { stripe, subscriptions })).toMatchObject({ externalId: "sub_9", status: "active" });
    stripe.subscription.mockResolvedValueOnce({ id: "sub_9", status: "canceled", metadata: { user_id: USER } });
    await handleStripeEvent({ type: "customer.subscription.deleted", data: { object: { id: "sub_9" } } }, { stripe, subscriptions });
    expect(subscriptions.get("stripe", "sub_9")).toMatchObject({ status: "ended", customerId: "cus_9" });

    // An invoice (2025+ API shape) and a subscription without metadata: the
    // subscription's owner comes from our own record of it.
    stripe.subscription.mockResolvedValueOnce({ id: "sub_9", status: "past_due", customer: "cus_9", metadata: {} });
    const invoice = { type: "invoice.payment_failed", data: { object: { parent: { subscription_details: { subscription: "sub_9" } } } } };
    expect(eventSubscriptionId(invoice)).toBe("sub_9");
    expect(await handleStripeEvent(invoice, { stripe, subscriptions })).toMatchObject({ userId: USER, status: "active" });
    // A new subscription for a known customer, without metadata.
    stripe.subscription.mockResolvedValueOnce({ id: "sub_10", status: "active", customer: "cus_9", metadata: {} });
    expect(await handleStripeEvent({ type: "invoice.paid", data: { object: { subscription: "sub_10" } } }, { stripe, subscriptions })).toMatchObject({ userId: USER, externalId: "sub_10" });
    // Someone else's metadata never moves a known subscription.
    stripe.subscription.mockResolvedValueOnce({ id: "sub_10", status: "active", customer: "cus_9", metadata: { user_id: OTHER } });
    expect(await handleStripeEvent({ type: "customer.subscription.updated", data: { object: { id: "sub_10" } } }, { stripe, subscriptions })).toMatchObject({ userId: USER });

    const onRisk = vi.fn();
    expect(await handleStripeEvent({ type: "charge.dispute.created", data: { object: { id: "dp_1", charge: "ch_1", amount: 300 } } }, { stripe, subscriptions, onRisk })).toBeNull();
    expect(onRisk).toHaveBeenCalledWith({ type: "charge.dispute.created", id: "dp_1", charge: "ch_1", customer: null, amount: 300 });
    expect(STRIPE_WEBHOOK_EVENTS).toEqual(expect.arrayContaining(["invoice.paid", "charge.refunded", "radar.early_fraud_warning.created"]));
    closeDatabase(db);
  });

  it("lists every webhook event it handles in the setup steps", async () => {
    const { readFile } = await import("node:fs/promises");
    const steps = await readFile(new URL("../.env.example", import.meta.url), "utf8");
    for (const event of STRIPE_WEBHOOK_EVENTS) {
      expect(steps, event).toContain(event);
    }
  });

  it("reads the keys from .env, all three or none", () => {
    expect(stripeSettings({})).toBeUndefined();
    expect(stripeSettings({ STRIPE_SECRET_KEY: "sk_live_a", STRIPE_WEBHOOK_SECRET: "whsec_b", STRIPE_PRICE_ID: "price_c" })).toEqual({
      secretKey: "sk_live_a",
      webhookSecret: "whsec_b",
      priceId: "price_c",
      yearlyPriceId: null,
      managedPayments: false,
      giftPriceIds: { month: null, year: null },
      launchCoupon: null,
      cardTrial: false,
      brandingPriceId: null,
      brandingYearlyPriceId: null,
      lifetimePriceId: null,
      brandingLifetimePriceId: null,
      aiPriceIds: { tiers: { starter: null, plus: null, max: null, ultra: null }, topups: { small: null, medium: null, large: null } },
    });
    expect(stripeSettings({ STRIPE_SECRET_KEY: "sk_live_a", STRIPE_WEBHOOK_SECRET: "whsec_b", STRIPE_PRICE_ID: "price_c", STRIPE_CARD_TRIAL: "on" }).cardTrial).toBe(true);
    expect(stripeSettings({ STRIPE_SECRET_KEY: "sk_live_a", STRIPE_WEBHOOK_SECRET: "whsec_b", STRIPE_PRICE_ID: "price_c", STRIPE_PRICE_ID_YEARLY: " price_d " }).yearlyPriceId).toBe("price_d");
    expect(() => stripeSettings({ STRIPE_SECRET_KEY: "sk_live_a", STRIPE_WEBHOOK_SECRET: "whsec_b", STRIPE_PRICE_ID: "price_c", STRIPE_PRICE_ID_YEARLY: "pro_yearly" })).toThrow(/STRIPE_PRICE_ID_YEARLY/);
    expect(() => stripeSettings({ STRIPE_SECRET_KEY: "sk_live_a", STRIPE_WEBHOOK_SECRET: "whsec_b", STRIPE_PRICE_ID: "price_c", STRIPE_PRICE_ID_YEARLY: "price_c" })).toThrow(/different price/);
    expect(stripeSettings({ STRIPE_SECRET_KEY: "rk_live_a", STRIPE_WEBHOOK_SECRET: "whsec_b", STRIPE_PRICE_ID: "price_c", STRIPE_MANAGED_PAYMENTS: "on" }).managedPayments).toBe(true);
    expect(() => stripeSettings({ STRIPE_SECRET_KEY: "sk_live_a" })).toThrow(ConfigError);
    expect(() => stripeSettings({ STRIPE_SECRET_KEY: "pk_live_a", STRIPE_WEBHOOK_SECRET: "whsec_b", STRIPE_PRICE_ID: "price_c" })).toThrow(/sk_live_/);
    expect(proSkuId({ DISCORD_PRO_SKU_ID: SKU })).toBe(SKU);
    expect(proSkuId({})).toBeUndefined();
    expect(() => proSkuId({ DISCORD_PRO_SKU_ID: "pro" })).toThrow(ConfigError);
  });
});

describe("the dashboard's Pro page", () => {
  const URL_ORIGIN = "https://dash.example.com";
  let db;
  let app;
  let stripe;
  let discord;
  let settings;

  async function start({ card = true, sku = SKU, yearly = false } = {}) {
    db = openDatabase();
    stripe = {
      sells: (period) => period === "month" || (yearly && period === "year"),
      checkout: vi.fn(async () => "https://checkout.stripe.com/c/1"),
      portal: vi.fn(async () => "https://billing.stripe.com/p/1"),
      subscription: vi.fn(async (id) => ({ id, status: "active", customer: "cus_1", metadata: { user_id: USER } })),
    };
    discord = {
      clientId: "100000000000000001",
      authorizeUrl: (state) => `https://discord.com/oauth2/authorize?state=${state}`,
      exchangeCode: vi.fn(async () => ({ accessToken: "token", expiresInSeconds: 604800 })),
      revokeToken: vi.fn(async () => {}),
      fetchUser: vi.fn(async () => ({ id: USER, username: "moe", avatar: null })),
      fetchUserGuilds: vi.fn(async () => [
        { id: G1, name: "One", icon: null, owner: true, permissions: String(PermissionFlagsBits.Administrator) },
        { id: G2, name: "Two", icon: null, owner: false, permissions: "0" },
      ]),
      botGuildIds: vi.fn(async () => new Set([G1, G2])),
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
        proSkuId: sku,
        stripe: card ? { secretKey: "sk_test_1", webhookSecret: "whsec_test", priceId: "price_1" } : undefined,
      },
      db,
      discord,
      guildSettings: (settings = new GuildSettings(db)),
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
  const hook = (body, signature) => app.inject({ method: "POST", url: "/hooks/stripe", payload: body, headers: { "content-type": "application/json", "stripe-signature": signature } });
  const sign = (body) => {
    const time = Math.floor(Date.now() / 1000);
    return `t=${time},v1=${createHmac("sha256", "whsec_test").update(`${time}.${body}`).digest("hex")}`;
  };

  it("subscribes by card through a signed webhook, then puts Pro on a server", async () => {
    await start();
    const cookies = await login();
    const empty = (await send(cookies, "GET", "/api/pro")).json();
    expect(empty).toMatchObject({ buy: { discord: `https://discord.com/application-directory/100000000000000001/store/${SKU}`, card: true, yearly: false }, servers: 0, picks: [], billingPortal: false });
    expect(discord.entitlements).toHaveBeenCalledTimes(1);
    expect((await send(cookies, "POST", `/api/guilds/${G1}/pro`, {})).json()).toMatchObject({ error: "no-servers", key: "api_proNoSubscription" });
    expect((await send(cookies, "POST", "/api/pro/checkout", {})).json()).toEqual({ url: "https://checkout.stripe.com/c/1" });
    expect(stripe.checkout).toHaveBeenCalledWith(expect.objectContaining({ userId: USER, successUrl: `${URL_ORIGIN}/pro?paid=1`, customerId: null, period: "month" }));
    // No yearly price set: only monthly.
    expect((await send(cookies, "POST", "/api/pro/checkout", { period: "year" })).json()).toEqual({ error: "bad-period" });

    const body = JSON.stringify({ id: "evt_1", type: "checkout.session.completed", data: { object: { subscription: "sub_1" } } });
    expect((await hook(body, "t=1,v1=00")).statusCode).toBe(400);
    expect((await hook(body, sign(body))).json()).toEqual({ received: true });
    expect(stripe.subscription).toHaveBeenCalledWith("sub_1");

    const added = await send(cookies, "POST", `/api/guilds/${G1}/pro`, {});
    expect(added.statusCode).toBe(200);
    expect(added.json().plan).toMatchObject({ id: "pro", source: "subscription" });
    expect((await send(cookies, "GET", `/api/guilds/${G1}`)).json().plan).toMatchObject({ id: "pro", fromYou: true, canBuy: true });
    // Member backing: a server they're only a member of, opened from /pro in Discord.
    expect((await send(cookies, "GET", `/api/pro?back=${G2}`)).json().back).toEqual({ guildId: G2, name: "Two", icon: null, manage: false, allowed: true, plan: "free", fromYou: false });
    expect((await send(cookies, "GET", "/api/pro?back=nope")).json().back).toBeNull();
    expect((await send(cookies, "POST", `/api/guilds/${G2}/pro`, {})).statusCode).toBe(200);
    expect((await send(cookies, "GET", `/api/pro?back=${G2}`)).json().back).toMatchObject({ plan: "pro", fromYou: true });
    expect((await send(cookies, "DELETE", `/api/pro/servers/${G2}`)).statusCode).toBe(200);
    // Its managers can turn that off.
    await settings.set(G2, Setting.MEMBER_BACKING, false);
    expect((await send(cookies, "GET", `/api/pro?back=${G2}`)).json().back).toMatchObject({ allowed: false });
    expect((await send(cookies, "POST", `/api/guilds/${G2}/pro`, {})).json()).toMatchObject({ error: "backing-off", key: "api_proBackingOff" });
    // Never a server the bot isn't in, or one they aren't in.
    expect((await send(cookies, "POST", `/api/guilds/${"9".repeat(18)}/pro`, {})).statusCode).toBe(404);
    const state = (await send(cookies, "GET", "/api/pro")).json();
    expect(state).toMatchObject({ servers: SERVERS_PER_SUBSCRIPTION, billingPortal: true, back: null, picks: [{ guildId: G1, name: "One", counted: true, botPresent: true }] });
    expect((await send(cookies, "POST", "/api/pro/portal", {})).json()).toEqual({ url: "https://billing.stripe.com/p/1" });

    expect((await send(cookies, "DELETE", `/api/pro/servers/${G1}`)).json().picks).toEqual([]);
    expect((await send(cookies, "DELETE", `/api/pro/servers/${G1}`)).statusCode).toBe(404);
  });

  it("offers a yearly subscription when it has a yearly price", async () => {
    await start({ yearly: true });
    const cookies = await login();
    expect((await send(cookies, "GET", "/api/pro")).json().buy).toMatchObject({ card: true, yearly: true });
    expect((await send(cookies, "POST", "/api/pro/checkout", { period: "year" })).json()).toEqual({ url: "https://checkout.stripe.com/c/1" });
    expect(stripe.checkout).toHaveBeenLastCalledWith(expect.objectContaining({ userId: USER, period: "year" }));
    for (const period of ["week", 12, { a: 1 }]) {
      expect((await send(cookies, "POST", "/api/pro/checkout", { period })).statusCode).toBe(400);
    }
  });

  it("shows each card subscription's plan, price and renewal, and what Pro costs", async () => {
    await start({ yearly: true });
    const cookies = await login();
    const fresh = (await send(cookies, "GET", "/api/pro")).json();
    // Stripe's prices can't be read here, so the page shows the usual ones.
    expect(fresh).toMatchObject({ prices: { month: { amount: 499, currency: "usd" }, year: { amount: 4999, currency: "usd" } }, trialDays: 7 });
    stripe.subscription.mockResolvedValue({
      id: "sub_7",
      status: "active",
      customer: "cus_1",
      cancel_at_period_end: true,
      metadata: { user_id: USER },
      items: { data: [{ quantity: 1, current_period_end: 1_900_000_000, price: { unit_amount: 499, currency: "usd", recurring: { interval: "month" } } }] },
    });
    const body = JSON.stringify({ id: "evt_7", type: "customer.subscription.updated", data: { object: { id: "sub_7" } } });
    expect((await hook(body, sign(body))).statusCode).toBe(200);
    const state = (await send(cookies, "GET", "/api/pro")).json();
    expect(state.subscriptions).toEqual([
      expect.objectContaining({ provider: "stripe", active: true, period: "month", amount: 499, currency: "usd", renewsAt: 1_900_000_000_000, cancels: true, paymentIssue: false }),
    ]);
  });

  it("fills in a card subscription saved before the Pro page showed prices", async () => {
    await start();
    new SubscriptionStore(db).save({ provider: Provider.STRIPE, externalId: "sub_old", userId: USER, status: "active", customerId: "cus_1" });
    stripe.subscription.mockResolvedValue({
      id: "sub_old",
      status: "past_due",
      customer: "cus_1",
      metadata: { user_id: USER },
      items: { data: [{ quantity: 1, current_period_end: 1_900_000_000, price: { unit_amount: 4999, currency: "usd", recurring: { interval: "year" } } }] },
    });
    const cookies = await login();
    const state = (await send(cookies, "GET", "/api/pro")).json();
    expect(stripe.subscription).toHaveBeenCalledWith("sub_old");
    expect(state.subscriptions[0]).toMatchObject({ period: "year", amount: 4999, paymentIssue: true });
    // Read once, not on every visit.
    await send(cookies, "GET", "/api/pro");
    expect(stripe.subscription).toHaveBeenCalledTimes(1);
  });

  it("says buying is coming soon without keys, and refuses card routes", async () => {
    await start({ card: false, sku: null });
    const cookies = await login();
    expect((await send(cookies, "GET", "/api/pro")).json().buy).toEqual({ discord: null, card: false, yearly: false, gifts: [], cardTrialDays: null });
    expect((await send(cookies, "POST", "/api/pro/checkout", {})).statusCode).toBe(404);
    expect((await send(cookies, "POST", "/api/pro/portal", {})).statusCode).toBe(404);
    expect((await hook("{}", "t=1,v1=00")).statusCode).toBe(404);
    expect((await send(cookies, "GET", `/api/guilds/${G1}`)).json().plan.canBuy).toBe(false);
    expect((await app.inject({ method: "GET", url: "/api/pro" })).statusCode).toBe(401);
  });
});
