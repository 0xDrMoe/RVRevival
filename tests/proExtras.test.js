import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigError, launchOfferEnds, stripeSettings, supporterRoleSettings } from "../src/config.js";
import { cleanGiftCode, GiftRefused, GiftStore, newGiftCode } from "../src/plans/gifts.js";
import { ApplicationRefused, ProApplicationStore } from "../src/plans/proApplications.js";
import { ReferralStore, RewardKind } from "../src/plans/referrals.js";
import { createStripe, handleStripeEvent } from "../src/plans/stripe.js";
import { Provider, SubscriptionStore } from "../src/plans/subscriptions.js";
import { createSupporterRoles } from "../src/plans/supporterRoles.js";
import { PlanStore, Plan } from "../src/plans/plans.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";
import { G1, ORIGIN, proDashboard, USER } from "./helpers/proDashboard.js";

const BUYER = "300000000000000009";
const FRIEND = "300000000000000008";
const DAY = 86_400_000;

function stores() {
  const db = openDatabase();
  let clock = 1_000_000_000_000;
  const now = () => clock;
  const subscriptions = new SubscriptionStore(db, { now });
  return {
    db,
    subscriptions,
    gifts: new GiftStore(db, { subscriptions, now }),
    referrals: new ReferralStore(db, { subscriptions, now }),
    applications: new ProApplicationStore(db, { now }),
    tick: (ms) => (clock += ms),
    now,
  };
}

describe("gifts", () => {
  let s;
  afterEach(() => closeDatabase(s.db));

  it("makes one readable code per paid Checkout, redeemed once for Pro", () => {
    s = stores();
    expect(newGiftCode()).toMatch(/^RBL-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const gift = s.gifts.createForSession({ sessionId: "cs_1", buyerId: BUYER, period: "month" });
    expect(s.gifts.createForSession({ sessionId: "cs_1", buyerId: BUYER, period: "month" }).code).toBe(gift.code);
    expect(s.gifts.boughtBy(BUYER)).toHaveLength(1);
    expect(cleanGiftCode(` ${gift.code.toLowerCase().replaceAll("-", " ")} `)).toBe(gift.code);
    expect(cleanGiftCode("RBL-0000-0000-0000")).toBeNull();

    expect(() => s.gifts.redeem("RBL-AAAA-AAAA-AAAA", FRIEND)).toThrow(GiftRefused);
    const { subscription } = s.gifts.redeem(gift.code, FRIEND);
    expect(subscription).toMatchObject({ provider: Provider.GIFT, userId: FRIEND, servers: 3, startsAt: null, endsAt: s.now() + 31 * DAY });
    expect(s.subscriptions.servers(FRIEND)).toBe(3);
    expect(() => s.gifts.redeem(gift.code, BUYER)).toThrow(expect.objectContaining({ reason: "used" }));
  });

  it("starts a second gift when the first one ends, so they add up", () => {
    s = stores();
    const first = s.gifts.createForSession({ sessionId: "cs_1", buyerId: BUYER, period: "month" });
    const second = s.gifts.createForSession({ sessionId: "cs_2", buyerId: BUYER, period: "year" });
    s.gifts.redeem(first.code, FRIEND);
    const later = s.gifts.redeem(second.code, FRIEND).subscription;
    expect(later.startsAt).toBe(s.now() + 31 * DAY);
    expect(later.endsAt).toBe(s.now() + (31 + 366) * DAY);
    // Only one counts at a time.
    expect(s.subscriptions.servers(FRIEND)).toBe(3);
    expect(s.subscriptions.forUser(FRIEND).filter((entry) => entry.active)).toHaveLength(1);
    s.tick(40 * DAY);
    expect(s.subscriptions.servers(FRIEND)).toBe(3);
    expect(s.subscriptions.activeUserIds()).toEqual(new Set([FRIEND]));
    s.tick(400 * DAY);
    expect(s.subscriptions.servers(FRIEND)).toBe(0);
  });
});

describe("referrals", () => {
  let s;
  afterEach(() => closeDatabase(s.db));

  it("rewards the referrer once, by credit when it works and with a month otherwise", async () => {
    s = stores();
    const code = s.referrals.codeFor(BUYER);
    expect(s.referrals.codeFor(BUYER)).toBe(code);
    expect(s.referrals.referrerOf(code.toUpperCase())).toBe(BUYER);
    expect(s.referrals.referrerFor(code, BUYER)).toBeNull();
    expect(s.referrals.referrerFor(code, FRIEND)).toBe(BUYER);

    expect(s.referrals.record({ referredId: FRIEND, referrerId: BUYER, subscriptionId: "sub_1" })).toBe(true);
    expect(s.referrals.record({ referredId: FRIEND, referrerId: BUYER, subscriptionId: "sub_2" })).toBe(false);
    expect(await s.referrals.reward(s.referrals.pendingFor("sub_1"), { credit: async () => false })).toBe(RewardKind.MONTH);
    expect(await s.referrals.reward({ subscriptionId: "sub_1" })).toBeNull();
    expect(s.subscriptions.forUser(BUYER)[0]).toMatchObject({ provider: Provider.REWARD, active: true });
    expect(s.referrals.counts(BUYER)).toEqual({ total: 1, rewarded: 1 });

    const third = "300000000000000007";
    s.referrals.record({ referredId: third, referrerId: BUYER, subscriptionId: "sub_3" });
    const credit = vi.fn(async () => true);
    expect(await s.referrals.reward(s.referrals.pendingFor("sub_3"), { credit })).toBe(RewardKind.CREDIT);
    expect(credit).toHaveBeenCalledWith(BUYER);
    expect(s.subscriptions.forUser(BUYER)).toHaveLength(1);

    // Someone who already paid can't be referred.
    s.subscriptions.save({ provider: Provider.STRIPE, externalId: "sub_9", userId: "300000000000000006", status: "active" });
    expect(s.referrals.referrerFor(code, "300000000000000006")).toBeNull();
  });
});

describe("the free Pro program", () => {
  let s;
  afterEach(() => closeDatabase(s.db));

  it("takes one request per server and lets the developers decide", () => {
    s = stores();
    const about = "A study group for first-year nursing students in Montreal.";
    expect(() => s.applications.apply({ guildId: G1, userId: USER, kind: "school", about })).toThrow(expect.objectContaining({ reason: "bad-kind" }));
    expect(() => s.applications.apply({ guildId: G1, userId: USER, kind: "education", about: "short" })).toThrow(expect.objectContaining({ reason: "too-short" }));
    expect(() => s.applications.apply({ guildId: G1, userId: USER, kind: "education", about, link: "http://example.com" })).toThrow(expect.objectContaining({ reason: "bad-link" }));
    const saved = s.applications.apply({ guildId: G1, userId: USER, kind: "education", about, link: "https://example.com/group" });
    expect(saved).toMatchObject({ status: "pending", link: "https://example.com/group" });
    expect(() => s.applications.apply({ guildId: G1, userId: USER, kind: "education", about })).toThrow(ApplicationRefused);
    expect(s.applications.pending()).toHaveLength(1);
    expect(s.applications.decide(saved.id, "declined", { by: BUYER })).toMatchObject({ status: "declined" });
    expect(s.applications.decide(saved.id, "approved", { by: BUYER })).toBeNull();
    expect(() => s.applications.apply({ guildId: G1, userId: USER, kind: "education", about })).toThrow(expect.objectContaining({ reason: "too-soon" }));
    s.tick(31 * DAY);
    expect(s.applications.apply({ guildId: G1, userId: USER, kind: "education", about }).status).toBe("pending");
  });
});

describe("Stripe for gifts, referrals and the launch offer", () => {
  it("reads the new settings", () => {
    const keys = { STRIPE_SECRET_KEY: "sk_live_a", STRIPE_WEBHOOK_SECRET: "whsec_b", STRIPE_PRICE_ID: "price_c" };
    expect(stripeSettings({ ...keys, STRIPE_GIFT_PRICE_ID_MONTH: "price_g1", STRIPE_LAUNCH_COUPON: "launch1" })).toMatchObject({ giftPriceIds: { month: "price_g1", year: null }, launchCoupon: "launch1" });
    expect(() => stripeSettings({ ...keys, STRIPE_GIFT_PRICE_ID_YEAR: "nope" })).toThrow(/STRIPE_GIFT_PRICE_ID_YEAR/);
    expect(launchOfferEnds({ LAUNCH_OFFER_ENDS: "2027-01-31" })).toBe(Date.UTC(2027, 1, 1));
    expect(launchOfferEnds({})).toBeNull();
    expect(() => launchOfferEnds({ LAUNCH_OFFER_ENDS: "2027-02-30" })).toThrow(ConfigError);
    expect(supporterRoleSettings({ SUPPORT_GUILD_ID: "900000000000000001", SUPPORTER_ROLE_ID: "800000000000000001" })).toEqual({ guildId: "900000000000000001", roleId: "800000000000000001" });
    expect(supporterRoleSettings({})).toBeNull();
    expect(() => supporterRoleSettings({ SUPPORT_GUILD_ID: "900000000000000001" })).toThrow(ConfigError);
  });

  it("sends the coupon, the referrer and one-time gifts to Checkout", async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ url: "https://checkout.stripe.com/c/1" }) }));
    const stripe = createStripe({ secretKey: "sk_test_1", priceId: "price_1", giftPriceIds: { month: "price_g1" }, fetch });
    await stripe.checkout({ userId: USER, successUrl: "https://a/pro?paid=1", cancelUrl: "https://a/pro", coupon: "launch1", referrer: BUYER });
    const form = new URLSearchParams(fetch.mock.calls[0][1].body);
    expect(form.get("discounts[0][coupon]")).toBe("launch1");
    expect(form.has("allow_promotion_codes")).toBe(false);
    expect(form.get("subscription_data[metadata][referrer]")).toBe(BUYER);
    expect(stripe.sellsGift("month")).toBe(true);
    expect(stripe.sellsGift("year")).toBe(false);
    await stripe.giftCheckout({ userId: USER, successUrl: "https://a/pro?gift=paid", cancelUrl: "https://a/pro" });
    const gift = new URLSearchParams(fetch.mock.calls[1][1].body);
    expect(gift.get("mode")).toBe("payment");
    expect(gift.get("line_items[0][price]")).toBe("price_g1");
    expect(gift.get("metadata[kind]")).toBe("gift");
    await stripe.credit({ customerId: "cus_1", amount: 499, currency: "usd", description: "x" });
    expect(fetch.mock.calls[2][0]).toBe("https://api.stripe.com/v1/customers/cus_1/balance_transactions");
    expect(new URLSearchParams(fetch.mock.calls[2][1].body).get("amount")).toBe("-499");
  });

  it("makes gift codes and rewards referrals from webhooks", async () => {
    const s = stores();
    try {
      const stripe = { subscription: vi.fn(async (id) => ({ id, status: "active", customer: "cus_2", metadata: { user_id: FRIEND, referrer: BUYER } })) };
      const options = { stripe, subscriptions: s.subscriptions, gifts: s.gifts, referrals: s.referrals, credit: async () => false };
      const giftEvent = { type: "checkout.session.completed", data: { object: { id: "cs_9", payment_status: "paid", metadata: { kind: "gift", user_id: BUYER, period: "year" } } } };
      expect(await handleStripeEvent(giftEvent, options)).toBeNull();
      expect(await handleStripeEvent(giftEvent, options)).toBeNull();
      expect(s.gifts.boughtBy(BUYER)).toEqual([expect.objectContaining({ period: "year", redeemedBy: null })]);
      expect(stripe.subscription).not.toHaveBeenCalled();

      await handleStripeEvent({ type: "checkout.session.completed", data: { object: { subscription: "sub_5", metadata: { user_id: FRIEND, referrer: BUYER } } } }, options);
      expect(s.referrals.pendingFor("sub_5")).toEqual({ referredId: FRIEND, referrerId: BUYER, subscriptionId: "sub_5" });
      // A free invoice doesn't reward; the first paid one does.
      await handleStripeEvent({ type: "invoice.paid", data: { object: { amount_paid: 0, parent: { subscription_details: { subscription: "sub_5" } } } } }, options);
      expect(s.referrals.counts(BUYER).rewarded).toBe(0);
      await handleStripeEvent({ type: "invoice.paid", data: { object: { amount_paid: 499, parent: { subscription_details: { subscription: "sub_5" } } } } }, options);
      expect(s.referrals.counts(BUYER).rewarded).toBe(1);
      expect(s.subscriptions.servers(BUYER)).toBe(3);
    } finally {
      closeDatabase(s.db);
    }
  });
});

describe("the dashboard's gifts, referrals, launch offer and free Pro program", () => {
  let dash;
  afterEach(async () => {
    await dash.app.close();
    closeDatabase(dash.db);
  });

  const stripeFake = () => ({
    sells: (period) => period === "month",
    sellsGift: (period) => period === "month",
    checkout: vi.fn(async () => "https://checkout.stripe.com/c/1"),
    giftCheckout: vi.fn(async () => "https://checkout.stripe.com/c/gift"),
    portal: vi.fn(async () => "https://billing.stripe.com/p/1"),
    subscription: vi.fn(async (id) => ({ id, status: "active", customer: "cus_1", metadata: { user_id: USER } })),
  });

  it("sells and redeems gifts, and shares a referral link", async () => {
    const stripe = stripeFake();
    dash = await proDashboard({
      stripe,
      config: { stripe: { secretKey: "sk_test_1", webhookSecret: "whsec_test", priceId: "price_1", launchCoupon: "launch1" }, launchEndsAt: Date.now() + DAY },
    });
    const cookies = await dash.login();
    const state = (await dash.send(cookies, "GET", "/api/pro")).json();
    expect(state.buy.gifts).toEqual(["month"]);
    expect(state.launch).toEqual({ endsAt: expect.any(Number) });
    expect(state.referral.link).toMatch(new RegExp(`^${ORIGIN}/pro\\?ref=[a-z2-9]{8}$`));
    expect(state.earlySupporter).toBe(false);

    expect((await dash.send(cookies, "POST", "/api/pro/gift-checkout", { period: "year" })).json()).toMatchObject({ error: "no-gift" });
    expect((await dash.send(cookies, "POST", "/api/pro/gift-checkout", { period: "month" })).json()).toEqual({ url: "https://checkout.stripe.com/c/gift" });

    // The launch offer goes to first-time monthly subscribers; their own link doesn't count.
    await dash.send(cookies, "POST", "/api/pro/checkout", { period: "month", ref: state.referral.code });
    expect(stripe.checkout).toHaveBeenLastCalledWith(expect.objectContaining({ coupon: "launch1", referrer: null }));

    const gifts = new GiftStore(dash.db, { subscriptions: new SubscriptionStore(dash.db) });
    const gift = gifts.createForSession({ sessionId: "cs_1", buyerId: BUYER, period: "month" });
    expect((await dash.send(cookies, "POST", "/api/pro/redeem", { code: "RBL-AAAA-AAAA-AAAA" })).json()).toMatchObject({ error: "not-found", key: "api_giftNotFound" });
    const redeemed = (await dash.send(cookies, "POST", "/api/pro/redeem", { code: gift.code })).json();
    expect(redeemed.servers).toBe(3);
    expect(redeemed.subscriptions[0]).toMatchObject({ provider: "gift" });
    expect((await dash.send(cookies, "POST", "/api/pro/redeem", { code: gift.code })).json()).toMatchObject({ error: "used" });
    expect((await dash.send(cookies, "GET", "/api/me")).json().supporter).toEqual({ active: true, early: false });
  });

  it("takes free Pro requests that a developer approves", async () => {
    dash = await proDashboard({ developerIds: [USER] });
    const cookies = await dash.login();
    const about = "A charity server that coordinates food bank volunteers each week.";
    expect((await dash.send(cookies, "POST", `/api/guilds/${G1}/pro-application`, { kind: "nonprofit", about: "hi" })).json()).toMatchObject({ error: "too-short", key: "api_proApplication_too_short" });
    expect((await dash.send(cookies, "POST", `/api/guilds/${G1}/pro-application`, { kind: "nonprofit", about })).json().application).toMatchObject({ status: "pending" });
    expect((await dash.send(cookies, "GET", `/api/guilds/${G1}/pro-application`)).json().application.status).toBe("pending");
    const list = (await dash.send(cookies, "GET", "/api/dev/pro-applications")).json();
    expect(list.pending).toHaveLength(1);
    const decided = (await dash.send(cookies, "POST", `/api/dev/pro-applications/${list.pending[0].id}`, { decision: "approved" })).json();
    expect(decided.status).toBe("approved");
    expect(new PlanStore(dash.db).get(G1)).toMatchObject({ plan: Plan.PRO, source: "grant", expiresAt: null, note: "Free Pro program: nonprofit" });
    expect((await dash.send(cookies, "POST", `/api/dev/pro-applications/${list.pending[0].id}`, { decision: "approved" })).statusCode).toBe(404);
  });
});

describe("supporter roles", () => {
  it("gives the support server's role to everyone with Pro, and each server's role to its subscriber", async () => {
    const db = openDatabase();
    try {
      const plans = new PlanStore(db);
      plans.subscriptions.save({ provider: Provider.STRIPE, externalId: "sub_1", userId: USER, status: "active" });
      plans.subscriptions.pick(USER, G1);
      const guildSettings = new GuildSettings(db);
      await guildSettings.set(G1, Setting.PRO_SUPPORTER_ROLE, "700000000000000001");

      const fakeGuild = (id, roleId, holders) => {
        const role = { id: roleId, managed: false, comparePositionTo: () => -1, members: new Map() };
        const members = new Map();
        const makeMember = (userId) => {
          const member = {
            id: userId,
            roles: {
              cache: new Map(),
              add: vi.fn(async () => {
                member.roles.cache.set(roleId, role);
                role.members.set(userId, member);
              }),
              remove: vi.fn(async () => {
                member.roles.cache.delete(roleId);
                role.members.delete(userId);
              }),
            },
          };
          members.set(userId, member);
          return member;
        };
        for (const userId of holders) {
          const member = makeMember(userId);
          member.roles.cache.set(roleId, role);
          role.members.set(userId, member);
        }
        makeMember(USER);
        return {
          id,
          role,
          members: {
            me: { permissions: { has: () => true }, roles: { highest: {} } },
            fetch: vi.fn(async ({ user }) => new Map(user.filter((userId) => members.has(userId)).map((userId) => [userId, members.get(userId)]))),
            get: (userId) => members.get(userId),
          },
          roles: { cache: new Map([[roleId, role]]) },
        };
      };
      const support = fakeGuild("900000000000000005", "700000000000000005", [FRIEND]);
      const server = fakeGuild(G1, "700000000000000001", [BUYER]);
      const client = { guilds: { cache: new Map([[support.id, support], [G1, server]]) }, on: vi.fn(), off: vi.fn() };
      const roles = createSupporterRoles({ client, plans, guildSettings, supportServer: { guildId: support.id, roleId: support.role.id }, logger: fakeLogger() });
      await roles.sync();
      expect([...support.role.members.keys()]).toEqual([USER]);
      expect([...server.role.members.keys()]).toEqual([USER]);
    } finally {
      closeDatabase(db);
    }
  });
});
