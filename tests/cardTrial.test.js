// The optional free trial on the card (STRIPE_CARD_TRIAL=on): a person's
// first card subscription starts free, the card is charged when it ends.
// Off by default; the free trial without a card on each server is separate.
import { afterEach, describe, expect, it, vi } from "vitest";
import { TRIAL_DAYS } from "../src/plans/plans.js";
import { createStripe } from "../src/plans/stripe.js";
import { PlanStore } from "../src/plans/plans.js";
import { proDashboard, USER } from "./helpers/proDashboard.js";

const STRIPE = { secretKey: "sk_test_1", webhookSecret: "whsec_test", priceId: "price_1" };
const fakeStripe = () => ({
  sells: (period) => period === "month",
  checkout: vi.fn(async () => "https://checkout.stripe.com/c/1"),
  portal: vi.fn(async () => "https://billing.stripe.com/p/1"),
});

describe("Checkout with a free trial", () => {
  const sent = async (options) => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ url: "https://checkout.stripe.com/c/1" }) }));
    const stripe = createStripe({ secretKey: "sk_test_1", priceId: "price_1", fetch });
    await stripe.checkout({ userId: USER, successUrl: "https://x/ok", cancelUrl: "https://x/no", ...options });
    return new URLSearchParams(fetch.mock.calls[0][1].body);
  };

  it("asks Stripe for the trial only when told to", async () => {
    expect((await sent({})).has("subscription_data[trial_period_days]")).toBe(false);
    expect((await sent({ trialDays: null })).has("subscription_data[trial_period_days]")).toBe(false);
    expect((await sent({ trialDays: 0 })).has("subscription_data[trial_period_days]")).toBe(false);
    const form = await sent({ trialDays: 7 });
    expect(form.get("subscription_data[trial_period_days]")).toBe("7");
    // Still a subscription for the same person, and the card is taken (no "if_required").
    expect(form.get("mode")).toBe("subscription");
    expect(form.get("subscription_data[metadata][user_id]")).toBe(USER);
    expect(form.has("payment_method_collection")).toBe(false);
  });
});

describe("who gets the trial on the card", () => {
  let app;
  afterEach(async () => {
    await app?.close();
  });

  it("is off unless switched on: Checkout charges at once and the page offers no trial", async () => {
    const stripe = fakeStripe();
    const dashboard = await proDashboard({ config: { stripe: STRIPE }, stripe });
    app = dashboard.app;
    const cookies = await dashboard.login();
    expect((await dashboard.send(cookies, "GET", "/api/pro")).json().buy.cardTrialDays).toBeNull();
    expect((await dashboard.send({}, "GET", "/api/public/pro")).json().buy.cardTrialDays).toBeNull();
    await dashboard.send(cookies, "POST", "/api/pro/checkout", {});
    expect(stripe.checkout.mock.calls[0][0].trialDays).toBeNull();
  });

  it("gives a first subscription the trial, and never a second one", async () => {
    const stripe = fakeStripe();
    const dashboard = await proDashboard({ config: { stripe: { ...STRIPE, cardTrial: true } }, stripe });
    app = dashboard.app;
    const cookies = await dashboard.login();
    expect((await dashboard.send({}, "GET", "/api/public/pro")).json().buy.cardTrialDays).toBe(TRIAL_DAYS);
    expect((await dashboard.send(cookies, "GET", "/api/pro")).json().buy.cardTrialDays).toBe(TRIAL_DAYS);
    await dashboard.send(cookies, "POST", "/api/pro/checkout", {});
    expect(stripe.checkout.mock.calls[0][0].trialDays).toBe(TRIAL_DAYS);

    // The trial started (Stripe says "trialing") and was then cancelled: it was their one trial.
    const subscriptions = new PlanStore(dashboard.db).subscriptions;
    subscriptions.save({ provider: "stripe", externalId: "sub_1", userId: USER, status: "active", servers: 3, endsAt: null, customerId: "cus_1", renewsAt: Date.now() + 5 * 86_400_000, providerStatus: "trialing" });
    const during = (await dashboard.send(cookies, "GET", "/api/pro")).json();
    expect(during.buy.cardTrialDays).toBeNull();
    expect(during.subscriptions[0]).toMatchObject({ active: true, trial: true, paymentIssue: false });
    subscriptions.save({ provider: "stripe", externalId: "sub_1", userId: USER, status: "ended", servers: 3, endsAt: Date.now() - 1000, customerId: "cus_1", providerStatus: "canceled" });
    await dashboard.send(cookies, "POST", "/api/pro/checkout", {});
    expect(stripe.checkout.mock.calls[1][0].trialDays).toBeNull();
  });
});
