// AI credits (ai/credits.js, dashboard/public/aiCredits.js): what a request
// costs, where a server's credits come from, and buying them by card.
import { afterEach, describe, expect, it } from "vitest";
import { AiCreditStore, creditsFor, requestCost } from "../src/ai/credits.js";
import { createTicketAssistant } from "../src/ai/ticketAssistant.js";
import { AiUsageStore } from "../src/ai/usageStore.js";
import { KnowledgeStore } from "../src/ai/knowledgeStore.js";
import { AI_TIERS, AI_TOPUPS, AiPackKind, CREDIT_USD, FREE_AI_CREDITS, MIN_MARGIN, packMargin, PRO_AI_CREDITS } from "../src/dashboard/public/aiCredits.js";
import { AI_PLAN, AI_TOPUP, createStripe, handleStripeEvent } from "../src/plans/stripe.js";
import { Provider, SubscriptionStore } from "../src/plans/subscriptions.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";

const GUILD = "300000000000000001";
const OTHER = "300000000000000002";
const USER = "200000000000000001";
const DAY = 24 * 60 * 60 * 1000;

let db;
afterEach(() => {
  if (db) {
    closeDatabase(db);
    db = null;
  }
});

function setup({ now = () => Date.UTC(2026, 11, 10) } = {}) {
  db = openDatabase();
  const subscriptions = new SubscriptionStore(db, { now });
  const credits = new AiCreditStore(db, { subscriptions, now });
  return { subscriptions, credits };
}

describe("what AI credits cost and earn", () => {
  it("keeps at least half of every plan and top-up after fees, with every credit used", () => {
    for (const pack of [...AI_TIERS, ...AI_TOPUPS]) {
      expect(packMargin(pack), pack.id).toBeGreaterThanOrEqual(MIN_MARGIN);
    }
    // Bigger packs give more credits for the money, never fewer.
    for (const packs of [AI_TIERS, AI_TOPUPS]) {
      const perCent = packs.map((pack) => pack.credits / pack.price);
      expect([...perCent].sort((a, b) => a - b)).toEqual(perCent);
    }
  });

  it("charges a request what its tokens cost, rounded up, and never nothing", () => {
    // Haiku 5.5: $0.10 in, $0.50 out per million tokens.
    expect(requestCost({ inputTokens: 4000, outputTokens: 400 }, "claude-haiku-5-5")).toBeCloseTo(0.0006);
    expect(creditsFor({ inputTokens: 4000, outputTokens: 400 }, "claude-haiku-5-5")).toBe(1);
    expect(creditsFor({ inputTokens: 0, outputTokens: 0 }, "claude-haiku-5-5")).toBe(1);
    expect(creditsFor({ inputTokens: 20_000, outputTokens: 2000 }, "claude-haiku-5-5")).toBe(3);
    expect(creditsFor({ inputTokens: 10_000, outputTokens: 0 }, "claude-haiku-5-5")).toBe(1);
    // A prompt over 100,000 tokens costs five times as much.
    expect(creditsFor({ inputTokens: 200_000, outputTokens: 0 }, "claude-haiku-5-5")).toBe(100);
    // A dearer model takes more credits, and one this bot doesn't know is charged as the dearest.
    expect(creditsFor({ inputTokens: 4000, outputTokens: 400 }, "claude-sonnet-5-6")).toBe(12);
    expect(creditsFor({ inputTokens: 4000, outputTokens: 400 }, "some-new-model")).toBe(24);
    // Whatever the model, the credits taken cover what the request cost.
    for (const model of ["claude-haiku-5-5", "claude-sonnet-5-6", "claude-opus-5-6", "some-new-model"]) {
      for (const usage of [{ inputTokens: 1, outputTokens: 1 }, { inputTokens: 3500, outputTokens: 900 }, { inputTokens: 150_000, outputTokens: 4000 }]) {
        expect(creditsFor(usage, model) * CREDIT_USD).toBeGreaterThanOrEqual(requestCost(usage, model) - 1e-12);
      }
    }
  });
});

describe("a server's AI credits", () => {
  it("starts with the free credits, once, and pauses when they're gone", () => {
    const { credits } = setup();
    expect(credits.balance(GUILD)).toMatchObject({ free: FREE_AI_CREDITS, topup: 0, monthly: 0, left: 25, out: false, low: false });
    expect(credits.spend(GUILD, 20)).toBe(20);
    expect(credits.has(GUILD)).toBe(true);
    // The last request may cost more than what's left: only what's there is taken.
    expect(credits.spend(GUILD, 9)).toBe(5);
    expect(credits.balance(GUILD)).toMatchObject({ free: 0, left: 0, out: true, used: 25 });
    expect(credits.has(GUILD)).toBe(false);
    expect(credits.spend(GUILD, 3)).toBe(0);
    // Next month brings no new free credits.
    expect(credits.balance(GUILD, Date.UTC(2027, 0, 5))).toMatchObject({ free: 0, left: 0, used: 0 });
  });

  it("spends Pro's monthly credits, then the plan's, then free, then bought ones", () => {
    const { credits, subscriptions } = setup();
    subscriptions.save({ provider: Provider.STRIPE, externalId: "sub_pro", userId: USER, status: "active", period: "month" });
    subscriptions.pick(USER, GUILD);
    credits.saveAddon({ externalId: "sub_ai", userId: USER, guildId: GUILD, tier: "starter", status: "active", periodStart: 1 });
    expect(credits.addTopup({ id: "cs_1", paymentIntent: "pi_1", guildId: GUILD, userId: USER, pack: "small" })).toBe(1500);
    expect(credits.balance(GUILD)).toMatchObject({ pro: PRO_AI_CREDITS, monthly: 1100, monthLeft: 1100, free: 25, topup: 1500, left: 2625 });
    credits.spend(GUILD, 150);
    expect(credits.balance(GUILD)).toMatchObject({ proLeft: 0, monthLeft: 950, monthUsed: 150, free: 25, topup: 1500 });
    expect(credits.balance(GUILD).plans).toMatchObject([{ tier: "starter", credits: 1000, used: 50 }]);
    credits.spend(GUILD, 960);
    expect(credits.balance(GUILD)).toMatchObject({ monthLeft: 0, free: 15, topup: 1500 });
    credits.spend(GUILD, 20);
    expect(credits.balance(GUILD)).toMatchObject({ free: 0, topup: 1495, left: 1495, used: 1130 });
    // A new calendar month brings Pro's credits back, but not the plan's: those wait for its next payment.
    const january = Date.UTC(2027, 0, 2);
    expect(credits.balance(GUILD, january)).toMatchObject({ proLeft: 100, monthLeft: 100, topup: 1495 });
  });

  it("gives Pro's credits only for Pro paid monthly or yearly", () => {
    const { credits, subscriptions } = setup();
    subscriptions.save({ provider: Provider.STRIPE, externalId: "pi_life", userId: USER, status: "active", period: "lifetime" });
    subscriptions.pick(USER, GUILD);
    expect(credits.proCredits(GUILD)).toBe(0);
    subscriptions.save({ provider: Provider.STRIPE, externalId: "sub_year", userId: USER, status: "active", period: "year" });
    expect(credits.proCredits(GUILD)).toBe(PRO_AI_CREDITS);
    expect(credits.proCredits(OTHER)).toBe(0);
  });

  it("starts a plan's credits again only when a new paid month starts", () => {
    const { credits } = setup();
    const save = (periodStart, more = {}) => credits.saveAddon({ externalId: "sub_ai", userId: USER, guildId: GUILD, tier: "plus", status: "active", periodStart, ...more });
    save(1000);
    credits.spend(GUILD, 1825);
    expect(credits.balance(GUILD)).toMatchObject({ monthLeft: 0, free: 0, out: true });
    // Stripe says the same month again (a card update, say): nothing comes back.
    save(1000);
    expect(credits.balance(GUILD).left).toBe(0);
    // The next payment: a full month again.
    save(2000);
    expect(credits.balance(GUILD)).toMatchObject({ monthLeft: 1800, left: 1800, low: false });
    credits.spend(GUILD, 1500);
    expect(credits.balance(GUILD).low).toBe(true);
    // Ended: its credits go with it.
    save(2000, { status: "ended" });
    expect(credits.balance(GUILD)).toMatchObject({ monthly: 0, left: 0, plans: [] });
  });

  it("moves a plan to another server with what's used of it, and only for its owner", () => {
    const { credits } = setup();
    credits.saveAddon({ externalId: "sub_ai", userId: USER, guildId: GUILD, tier: "starter", status: "active", periodStart: 1 });
    credits.spend(GUILD, 400);
    expect(credits.moveAddon("sub_ai", "200000000000000009", OTHER)).toBe(false);
    expect(credits.moveAddon("sub_ai", USER, OTHER)).toBe(true);
    expect(credits.balance(GUILD).monthly).toBe(0);
    expect(credits.balance(OTHER)).toMatchObject({ monthly: 1000, monthLeft: 600 });
    // What Stripe says later doesn't move it back.
    credits.saveAddon({ externalId: "sub_ai", userId: USER, guildId: GUILD, tier: "starter", status: "active", periodStart: 1 });
    expect(credits.addon("sub_ai").guildId).toBe(OTHER);
  });

  it("counts a paid top-up once, and takes back what's left of one that was refunded", () => {
    const { credits } = setup();
    expect(credits.addTopup({ id: "cs_1", paymentIntent: "pi_1", guildId: GUILD, userId: USER, pack: "medium" })).toBe(3500);
    expect(credits.addTopup({ id: "cs_1", paymentIntent: "pi_1", guildId: GUILD, userId: USER, pack: "medium" })).toBe(0);
    expect(credits.addTopup({ id: "cs_2", guildId: GUILD, userId: USER, pack: "nope" })).toBe(0);
    credits.spend(GUILD, 1025);
    expect(credits.refundTopup("pi_1")).toBe(2500);
    expect(credits.refundTopup("pi_1")).toBe(0);
    expect(credits.balance(GUILD)).toMatchObject({ topup: 0, left: 0 });
    expect(credits.refundTopup("pi_unknown")).toBe(0);
  });
});

describe("the assistant on credits", () => {
  it("takes credits for each request and stops when the server has none", async () => {
    const { credits } = setup();
    const guildSettings = new GuildSettings(db);
    await guildSettings.set(GUILD, Setting.TICKET_AI, { enabled: true });
    const ai = { available: true, model: "claude-haiku-5-5", ask: async () => ({ text: "Summary.", usage: { inputTokens: 30_000, outputTokens: 4000 } }) };
    const assistant = createTicketAssistant({ ai, knowledge: new KnowledgeStore(db), usage: new AiUsageStore(db), credits, guildSettings, logger: fakeLogger() });
    const ask = () => assistant.summarize({ guildId: GUILD, guildName: "G", ticket: { number: 1, panelId: null, subject: "Help" }, conversation: [{ author: "A", text: "Hi" }] });
    expect(assistant.blocked(GUILD, null, "helpers")).toBe(null);
    // 30,000 in and 4,000 out is half a cent: 5 credits.
    for (let turn = 0; turn < 5; turn += 1) {
      await ask();
    }
    expect(assistant.status(GUILD)).toMatchObject({ requests: 5, credits: { free: 0, left: 0, out: true } });
    expect(assistant.blocked(GUILD, null, "helpers")).toBe("limit");
    await expect(ask()).rejects.toMatchObject({ code: "limit" });
    credits.addTopup({ id: "cs_1", guildId: GUILD, userId: USER, pack: "small" });
    expect(assistant.blocked(GUILD, null, "helpers")).toBe(null);
  });
});

describe("buying AI credits by card", () => {
  const prices = { tiers: { starter: "price_ai_starter", ultra: "price_ai_ultra" }, topups: { small: "price_ai_small" } };
  function stripeWith(subscription) {
    const calls = [];
    const fetch = async (url, init) => {
      calls.push({ url, body: Object.fromEntries(new URLSearchParams(init.body ?? "")) });
      const data = url.includes("/subscriptions/") ? subscription : { url: "https://checkout.stripe.test/c/1" };
      return { ok: true, status: 200, json: async () => data };
    };
    return { stripe: createStripe({ secretKey: "sk_test_x", priceId: "price_pro", aiPriceIds: prices, fetch }), calls };
  }

  it("opens Checkout for a plan as a subscription and for a top-up as one payment", async () => {
    const { stripe, calls } = stripeWith(null);
    expect(stripe.sellsAi(AiPackKind.TIER, "starter")).toBe(true);
    expect(stripe.sellsAi(AiPackKind.TIER, "plus")).toBe(false);
    expect(stripe.sellsAi(AiPackKind.TOPUP, "small")).toBe(true);
    expect(stripe.sellsAi("gift", "small")).toBe(false);
    const common = { userId: USER, guildId: GUILD, successUrl: "https://rabble.test/ok", cancelUrl: "https://rabble.test/no" };
    await stripe.aiCheckout({ ...common, kind: AiPackKind.TIER, id: "starter" });
    expect(calls[0].body).toMatchObject({ mode: "subscription", "line_items[0][price]": "price_ai_starter", "metadata[kind]": AI_PLAN, "metadata[guild_id]": GUILD, "subscription_data[metadata][kind]": AI_PLAN, "subscription_data[metadata][guild_id]": GUILD, "subscription_data[metadata][pack]": "starter" });
    await stripe.aiCheckout({ ...common, kind: AiPackKind.TOPUP, id: "small" });
    expect(calls[1].body).toMatchObject({ mode: "payment", "line_items[0][price]": "price_ai_small", "metadata[kind]": AI_TOPUP, "metadata[pack]": "small", "metadata[user_id]": USER });
    await expect(stripe.aiCheckout({ ...common, kind: AiPackKind.TIER, id: "plus" })).rejects.toThrow(TypeError);
  });

  it("saves a paid plan with the AI credits, never as Pro", async () => {
    const { credits, subscriptions } = setup();
    const start = Math.floor(Date.UTC(2026, 11, 1) / 1000);
    const subscription = {
      id: "sub_ai1",
      status: "active",
      customer: "cus_1",
      metadata: { kind: AI_PLAN, user_id: USER, guild_id: GUILD, pack: "starter" },
      items: { data: [{ quantity: 1, price: { id: "price_ai_starter", recurring: { interval: "month" } }, current_period_start: start, current_period_end: start + 31 * 86400 }] },
    };
    const { stripe } = stripeWith(subscription);
    const seen = [];
    const handle = (event) => handleStripeEvent(event, { stripe, subscriptions, aiCredits: credits, onAi: (details) => seen.push(details) });
    expect(await handle({ type: "customer.subscription.created", data: { object: subscription } })).toBe(null);
    expect(subscriptions.forUser(USER)).toEqual([]);
    expect(subscriptions.servers(USER)).toBe(0);
    expect(credits.balance(GUILD)).toMatchObject({ monthly: 1000, monthLeft: 1000 });
    expect(seen).toEqual([{ kind: AI_PLAN, guildId: GUILD, tier: "starter", status: "active" }]);
    expect(credits.customerOf(USER)).toBe("cus_1");
    // The price says which plan it is, also after a change in the billing portal.
    subscription.items.data[0].price.id = "price_ai_ultra";
    await handle({ type: "customer.subscription.updated", data: { object: subscription } });
    expect(credits.balance(GUILD).monthly).toBe(8500);
    // A payment that failed gives no credits while Stripe retries it.
    subscription.status = "past_due";
    await handle({ type: "invoice.payment_failed", data: { object: { parent: { subscription_details: { subscription: "sub_ai1" } } } } });
    expect(credits.balance(GUILD)).toMatchObject({ monthly: 0, left: FREE_AI_CREDITS });
    expect(subscriptions.forUser(USER)).toEqual([]);
  });

  it("adds a paid top-up once and takes it back on a refund", async () => {
    const { credits, subscriptions } = setup();
    const { stripe } = stripeWith(null);
    const handle = (event) => handleStripeEvent(event, { stripe, subscriptions, aiCredits: credits });
    const session = { id: "cs_9", payment_status: "paid", payment_intent: "pi_9", metadata: { kind: AI_TOPUP, user_id: USER, guild_id: GUILD, pack: "small" } };
    await handle({ type: "checkout.session.completed", data: { object: { ...session, payment_status: "unpaid" } } });
    expect(credits.balance(GUILD).topup).toBe(0);
    await handle({ type: "checkout.session.completed", data: { object: session } });
    await handle({ type: "checkout.session.completed", data: { object: session } });
    expect(credits.balance(GUILD).topup).toBe(1500);
    expect(subscriptions.forUser(USER)).toEqual([]);
    await handle({ type: "charge.refunded", data: { object: { id: "ch_1", payment_intent: "pi_9", refunded: true } } });
    expect(credits.balance(GUILD).topup).toBe(0);
  });
});
