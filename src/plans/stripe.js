// Pro bought with a card on the dashboard, through Stripe. Uses Stripe's HTTP
// API with fetch (no Stripe library):
//   - Checkout: a Stripe-hosted page where the person subscribes. The
//     subscription carries their Discord user ID in its metadata.
//   - Webhook (POST /hooks/stripe): Stripe says a subscription changed. The
//     signature is checked, then the subscription is read again from Stripe,
//     so events that arrive late or out of order can't undo newer changes.
//   - Billing portal: a Stripe page where the person changes their card or
//     cancels.
// Each Stripe subscription is saved as a subscription (subscriptions.js,
// provider "stripe").
//
// Two tiers are sold, Pro and custom branding (Pro with the server's own bot),
// each by the month, by the year, or once for life ("lifetime": a one-time
// payment saved as a subscription that never ends; a full refund or a dispute
// ends it). Which tier a subscription is comes from its price, so a plan
// changed in the billing portal is followed.
//
// Needs STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and STRIPE_PRICE_ID (monthly)
// in .env, and STRIPE_PRICE_ID_YEARLY for a yearly choice (config.js
// stripeSettings). STRIPE_CARD_TRIAL=on starts a person's first card
// subscription with a free trial (routes/billing.js decides who gets it).
// STRIPE_MANAGED_PAYMENTS=on turns on Managed
// Payments: Stripe is the merchant of record and handles sales tax, VAT and
// GST, so Checkout must not set tax or payment method options itself (it
// doesn't). Card details never reach Rabble.

import { createHmac, timingSafeEqual } from "node:crypto";
import { aiPack, AiPackKind } from "../dashboard/public/aiCredits.js";
import { LIFETIME, Provider, SERVERS_PER_SUBSCRIPTION, SubscriptionStatus, Tier, TIERS } from "./subscriptions.js";

const API = "https://api.stripe.com/v1";
// The Stripe API version these requests and the fields read below are written for.
export const STRIPE_API_VERSION = "2026-11-18.endive";
// Tags our Checkout Sessions in the Stripe Dashboard (integration_identifier).
export const CHECKOUT_IDENTIFIER = "rabble_pro_kqzmvtwe";
// How old a webhook's signature may be (Stripe's own default).
export const SIGNATURE_TOLERANCE_SECONDS = 300;
// Statuses that keep Pro. past_due keeps it while Stripe retries the card.
const KEEPS_PRO = new Set(["active", "trialing", "past_due"]);
// What Checkout writes as metadata.kind for AI credits: an AI plan (a
// subscription) and a top-up (paid once).
export const AI_PLAN = "ai";
export const AI_TOPUP = "ai_topup";
// Events that change a subscription: each one is resolved to its subscription,
// which is read again from Stripe.
export const STRIPE_EVENTS = Object.freeze([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
]);
// Money at risk: logged for the developers to act on in the Stripe Dashboard
// (refunds, disputes, fraud warnings). A refund or dispute that ends the
// subscription arrives as customer.subscription.* too.
export const STRIPE_RISK_EVENTS = Object.freeze(["charge.refunded", "charge.dispute.created", "radar.early_fraud_warning.created"]);
export const STRIPE_WEBHOOK_EVENTS = Object.freeze([...STRIPE_EVENTS, ...STRIPE_RISK_EVENTS]);

const SNOWFLAKE = /^\d{17,20}$/;
// How often a card subscription renews: Checkout uses that period's price.
export const BillingPeriod = Object.freeze({ MONTH: "month", YEAR: "year" });

export class StripeError extends Error {
  name = "StripeError";
  constructor(status, message, { code = null, param = null } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.param = param;
  }
}

// Whether `rawBody` (the request's exact bytes) was signed by Stripe with
// `secret`: the Stripe-Signature header is "t=<time>,v1=<hex>[,v1=...]",
// and v1 is HMAC-SHA256 of "<time>.<body>". Too old (or from the future) fails.
export function verifyStripeSignature(header, rawBody, secret, { now = Date.now(), tolerance = SIGNATURE_TOLERANCE_SECONDS } = {}) {
  if (typeof header !== "string" || !secret || rawBody === undefined || rawBody === null) {
    return false;
  }
  let timestamp = null;
  const signatures = [];
  for (const part of header.split(",")) {
    const at = part.indexOf("=");
    if (at < 0) {
      continue;
    }
    const key = part.slice(0, at).trim();
    const value = part.slice(at + 1).trim();
    if (key === "t" && /^\d{1,12}$/.test(value)) {
      timestamp = Number(value);
    } else if (key === "v1" && /^[0-9a-f]{64}$/i.test(value)) {
      signatures.push(Buffer.from(value, "hex"));
    }
  }
  if (timestamp === null || signatures.length === 0 || Math.abs(now / 1000 - timestamp) > tolerance) {
    return false;
  }
  const expected = createHmac("sha256", secret).update(`${timestamp}.`).update(Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody))).digest();
  return signatures.some((signature) => signature.length === expected.length && timingSafeEqual(signature, expected));
}

// A Stripe subscription as what to save, or null when it has no Discord user.
// Its tier is metadata.tier (Checkout sets it; syncStripeSubscription corrects
// it from the price).
export function stripeSubscription(subscription) {
  const userId = subscription?.metadata?.user_id;
  if (!subscription?.id || !SNOWFLAKE.test(String(userId ?? ""))) {
    return null;
  }
  const item = subscription.items?.data?.[0];
  const quantity = item?.quantity;
  const keeps = KEEPS_PRO.has(subscription.status);
  const endedAt = subscription.ended_at ?? subscription.canceled_at;
  const seconds = (value) => (Number.isFinite(value) ? value * 1000 : null);
  // The paid period's end: on each item since the 2025 API versions.
  const periodEnd = seconds(item?.current_period_end ?? subscription.current_period_end);
  // Set to stop at the end of the period (cancelled in the billing portal).
  const cancelAt = seconds(subscription.cancel_at) ?? (subscription.cancel_at_period_end === true ? periodEnd : null);
  const price = item?.price ?? item?.plan;
  const interval = price?.recurring?.interval ?? price?.interval;
  return {
    provider: Provider.STRIPE,
    externalId: String(subscription.id),
    userId: String(userId),
    status: keeps ? SubscriptionStatus.ACTIVE : SubscriptionStatus.ENDED,
    servers: SERVERS_PER_SUBSCRIPTION * (Number.isInteger(quantity) && quantity > 0 ? quantity : 1),
    // A cancelled subscription keeps Pro until the end of what was paid.
    endsAt: keeps ? cancelAt : seconds(endedAt),
    customerId: typeof subscription.customer === "string" ? subscription.customer : (subscription.customer?.id ?? null),
    period: interval === "month" || interval === "year" ? interval : null,
    amount: Number.isInteger(price?.unit_amount) ? price.unit_amount : Number.isInteger(price?.amount) ? price.amount : null,
    currency: typeof price?.currency === "string" ? price.currency : null,
    renewsAt: keeps ? (cancelAt ?? periodEnd) : null,
    cancels: keeps && cancelAt !== null,
    providerStatus: typeof subscription.status === "string" ? subscription.status : null,
    tier: subscription.metadata?.tier === Tier.BRANDING ? Tier.BRANDING : Tier.PRO,
  };
}

// Form-encodes nested values the way Stripe reads them: a[b][0][c]=x.
export function stripeForm(values, prefix = "", form = new URLSearchParams()) {
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null) {
      continue;
    }
    const name = prefix ? `${prefix}[${key}]` : key;
    if (typeof value === "object") {
      stripeForm(value, name, form);
    } else {
      form.append(name, String(value));
    }
  }
  return form;
}

// Options: secretKey, priceId (monthly), yearlyPriceId (or null for monthly
// only), brandingPriceIds { month, year, lifetime } and lifetimePriceId (each
// optional), managedPayments (Stripe as merchant of record), fetch
// (replaceable in tests).
export function createStripe({
  secretKey,
  priceId,
  yearlyPriceId = null,
  lifetimePriceId = null,
  brandingPriceIds = {},
  managedPayments = false,
  giftPriceIds = {},
  aiPriceIds = {},
  fetch = globalThis.fetch,
}) {
  // AI credits: a monthly price per AI plan, a one-time price per top-up.
  const aiPrices = { [AiPackKind.TIER]: aiPriceIds?.tiers ?? {}, [AiPackKind.TOPUP]: aiPriceIds?.topups ?? {} };
  const aiPriceOf = (kind, id) => (aiPack(kind, id) ? (aiPrices[kind]?.[id] ?? null) : null);
  const tierPrices = {
    [Tier.PRO]: { [BillingPeriod.MONTH]: priceId, [BillingPeriod.YEAR]: yearlyPriceId, [LIFETIME]: lifetimePriceId },
    [Tier.BRANDING]: {
      [BillingPeriod.MONTH]: brandingPriceIds?.month ?? null,
      [BillingPeriod.YEAR]: brandingPriceIds?.year ?? null,
      [LIFETIME]: brandingPriceIds?.lifetime ?? null,
    },
  };
  const priceOf = (period, tier = Tier.PRO) => tierPrices[TIERS.includes(tier) ? tier : Tier.PRO]?.[period] ?? null;
  // Runs a Checkout request, and once more without a customer Stripe no
  // longer has (say, one from a sandbox before the switch to live keys):
  // Checkout then makes a new one.
  async function openCheckout(values, customerId) {
    try {
      return (await request("POST", "/checkout/sessions", values)).url;
    } catch (error) {
      if (customerId && error instanceof StripeError && error.code === "resource_missing" && error.param === "customer") {
        return (await request("POST", "/checkout/sessions", { ...values, customer: undefined })).url;
      }
      throw error;
    }
  }
  const giftPrices = { [BillingPeriod.MONTH]: giftPriceIds?.month ?? null, [BillingPeriod.YEAR]: giftPriceIds?.year ?? null };
  async function request(method, path, values) {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Stripe-Version": STRIPE_API_VERSION,
        ...(values ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      },
      ...(values ? { body: stripeForm(values).toString() } : {}),
      signal: AbortSignal.timeout(15_000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      // Stripe's own message can name the key or the price; it goes to the log only.
      throw new StripeError(response.status, data?.error?.message ?? `Stripe answered ${response.status}`, { code: data?.error?.code ?? null, param: data?.error?.param ?? null });
    }
    return data;
  }

  return {
    // Whether Checkout can sell this period ("month", "year" or "lifetime") of a tier.
    sells: (period, tier = Tier.PRO) => Boolean(priceOf(period, tier)),
    // Which tier a price belongs to, or null when it's none of ours.
    tierOfPrice: (id) => (id ? (TIERS.find((tier) => Object.values(tierPrices[tier]).includes(id)) ?? null) : null),
    // Whether Checkout can sell a gift of this period.
    sellsGift: (period) => Boolean(giftPrices[period]),
    // A Checkout page for one Pro subscription, billed each `period`.
    // `customerId`: the person's Stripe customer from an earlier
    // subscription, so their card is there. `coupon`: the launch offer's
    // coupon (then promotion codes can't be typed in too: Stripe allows one or
    // the other). `referrer`: the Discord user ID whose link brought them.
    // `trialDays`: start with a free trial this long (the card is taken now
    // and charged when the trial ends, unless they cancel first); null = pay now.
    async checkout({ userId, successUrl, cancelUrl, customerId = null, period = BillingPeriod.MONTH, tier = Tier.PRO, coupon = null, referrer = null, trialDays = null }) {
      const price = period === LIFETIME ? null : priceOf(period, tier);
      if (!price) {
        throw new TypeError(`No Stripe price for a ${period}ly ${tier} subscription.`);
      }
      const values = {
        mode: "subscription",
        line_items: [{ price, quantity: 1 }],
        // No payment_method_types and no tax settings: Stripe picks payment
        // methods from the Dashboard, and Managed Payments handles tax.
        managed_payments: managedPayments ? { enabled: "true" } : undefined,
        integration_identifier: CHECKOUT_IDENTIFIER,
        success_url: successUrl,
        cancel_url: cancelUrl,
        client_reference_id: String(userId),
        customer: customerId ?? undefined,
        allow_promotion_codes: coupon ? undefined : "true",
        discounts: coupon ? [{ coupon }] : undefined,
        metadata: { user_id: String(userId), period, tier, referrer: referrer ?? undefined },
        subscription_data: {
          metadata: { user_id: String(userId), tier, referrer: referrer ?? undefined },
          trial_period_days: Number.isInteger(trialDays) && trialDays > 0 ? trialDays : undefined,
        },
      };
      return openCheckout(values, customerId);
    },
    // A Checkout page to pay once for a tier for life. The plan is saved when
    // Stripe says it's paid (handleStripeEvent).
    async lifetimeCheckout({ userId, successUrl, cancelUrl, customerId = null, tier = Tier.PRO }) {
      const price = priceOf(LIFETIME, tier);
      if (!price) {
        throw new TypeError(`No Stripe price for lifetime ${tier}.`);
      }
      const values = {
        mode: "payment",
        line_items: [{ price, quantity: 1 }],
        managed_payments: managedPayments ? { enabled: "true" } : undefined,
        integration_identifier: CHECKOUT_IDENTIFIER,
        success_url: successUrl,
        cancel_url: cancelUrl,
        client_reference_id: String(userId),
        customer: customerId ?? undefined,
        // Without a saved customer, make one, so the billing portal has the
        // receipt (Managed Payments looks after customers itself).
        customer_creation: customerId || managedPayments ? undefined : "always",
        metadata: { kind: LIFETIME, user_id: String(userId), tier },
        payment_intent_data: managedPayments ? undefined : { metadata: { kind: LIFETIME, user_id: String(userId), tier } },
      };
      return openCheckout(values, customerId);
    },
    // A Checkout page to pay once for a gift of Pro (`period` long). The code
    // is made when Stripe says it's paid (handleStripeEvent).
    async giftCheckout({ userId, successUrl, cancelUrl, customerId = null, period = BillingPeriod.MONTH }) {
      const price = giftPrices[period];
      if (!price) {
        throw new TypeError(`No Stripe price for a ${period} gift.`);
      }
      const values = {
        mode: "payment",
        line_items: [{ price, quantity: 1 }],
        managed_payments: managedPayments ? { enabled: "true" } : undefined,
        integration_identifier: CHECKOUT_IDENTIFIER,
        success_url: successUrl,
        cancel_url: cancelUrl,
        client_reference_id: String(userId),
        customer: customerId ?? undefined,
        allow_promotion_codes: "true",
        metadata: { kind: "gift", user_id: String(userId), period },
      };
      return openCheckout(values, customerId);
    },
    // Whether Checkout can sell this AI plan ("tier") or top-up ("topup").
    sellsAi: (kind, id) => Boolean(aiPriceOf(kind, id)),
    // Which AI plan a price is, or null when it's none of them.
    aiTierOfPrice: (priceId) => (priceId ? (Object.entries(aiPrices[AiPackKind.TIER]).find(([, value]) => value === priceId)?.[0] ?? null) : null),
    // A Checkout page for AI credits on one server: an AI plan billed each
    // month, or a top-up paid once. The credits arrive when Stripe says it's
    // paid (handleStripeEvent).
    async aiCheckout({ userId, guildId, kind, id, successUrl, cancelUrl, customerId = null }) {
      const price = aiPriceOf(kind, id);
      if (!price) {
        throw new TypeError(`No Stripe price for the AI ${kind} "${id}".`);
      }
      const plan = kind === AiPackKind.TIER;
      const metadata = { kind: plan ? AI_PLAN : AI_TOPUP, user_id: String(userId), guild_id: String(guildId), pack: id };
      const values = {
        mode: plan ? "subscription" : "payment",
        line_items: [{ price, quantity: 1 }],
        managed_payments: managedPayments ? { enabled: "true" } : undefined,
        integration_identifier: CHECKOUT_IDENTIFIER,
        success_url: successUrl,
        cancel_url: cancelUrl,
        client_reference_id: String(userId),
        customer: customerId ?? undefined,
        customer_creation: plan || customerId || managedPayments ? undefined : "always",
        metadata,
        subscription_data: plan ? { metadata } : undefined,
        payment_intent_data: plan || managedPayments ? undefined : { metadata },
      };
      return openCheckout(values, customerId);
    },
    // Takes `amount` (smallest unit, e.g. cents) off the customer's next
    // invoices: a referral's free month.
    credit: ({ customerId, amount, currency, description }) =>
      request("POST", `/customers/${encodeURIComponent(customerId)}/balance_transactions`, { amount: -Math.abs(amount), currency, description }),
    // A billing portal page for the person's Stripe customer.
    async portal({ customerId, returnUrl }) {
      const session = await request("POST", "/billing_portal/sessions", { customer: customerId, return_url: returnUrl });
      return session.url;
    },
    subscription: (id) => request("GET", `/subscriptions/${encodeURIComponent(id)}`),
    // What each period of a tier costs, { month: { amount, currency }, year:
    // ..., lifetime: ... }, read from Stripe (needs Read on Prices; the page
    // falls back to PLAN_PRICES without it).
    async prices(tier = Tier.PRO) {
      const result = {};
      for (const [period, id] of Object.entries(tierPrices[TIERS.includes(tier) ? tier : Tier.PRO])) {
        if (id) {
          const price = await request("GET", `/prices/${encodeURIComponent(id)}`);
          if (Number.isInteger(price?.unit_amount) && typeof price?.currency === "string") {
            result[period] = { amount: price.unit_amount, currency: price.currency };
          }
        }
      }
      return result;
    },
  };
}

const idOf = (value) => (typeof value === "string" ? value : (value?.id ?? null));

// Saves a Stripe subscription that is an AI plan. Its tier is what its price
// says (a plan changed in the billing portal keeps its old metadata), else
// what Checkout wrote. The server is the one it was bought for, unless it
// was moved since.
function saveAiPlan(subscription, tierOfPrice, aiCredits) {
  const before = aiCredits.addon(subscription.id);
  const item = subscription.items?.data?.[0];
  // Stricter than Pro: a payment that failed gives no credits while Stripe retries it.
  const keeps = subscription.status === "active" || subscription.status === "trialing";
  const seconds = (value) => (Number.isFinite(value) ? value * 1000 : null);
  const periodEnd = seconds(item?.current_period_end ?? subscription.current_period_end);
  const cancelAt = seconds(subscription.cancel_at) ?? (subscription.cancel_at_period_end === true ? periodEnd : null);
  return aiCredits.saveAddon({
    periodStart: seconds(item?.current_period_start ?? subscription.current_period_start),
    externalId: String(subscription.id),
    userId: before?.userId ?? subscription.metadata?.user_id,
    guildId: before?.guildId ?? subscription.metadata?.guild_id,
    tier: tierOfPrice ?? subscription.metadata?.pack ?? before?.tier,
    status: keeps ? "active" : "ended",
    renewsAt: keeps ? (cancelAt ?? periodEnd) : null,
    endsAt: keeps ? cancelAt : (seconds(subscription.ended_at ?? subscription.canceled_at) ?? Date.now()),
    cancels: keeps && cancelAt !== null,
    customerId: idOf(subscription.customer),
  });
}

// The subscription an event is about: a Checkout Session's, an invoice's
// (parent.subscription_details since the 2025 API versions), or the
// subscription itself.
export function eventSubscriptionId(event) {
  const object = event?.data?.object ?? {};
  if (event?.type?.startsWith("checkout.session.")) {
    return idOf(object.subscription);
  }
  if (event?.type?.startsWith("invoice.")) {
    return idOf(object.parent?.subscription_details?.subscription) ?? idOf(object.subscription);
  }
  if (event?.type?.startsWith("customer.subscription.")) {
    return idOf(object.id);
  }
  return null;
}

// Handles one verified webhook event: reads the subscription it's about again
// from Stripe and saves it. Who it belongs to comes from our own record of
// that subscription first, then the Discord user ID Checkout put on it, then
// the person whose Stripe customer it is. Returns the saved subscription, or
// null when the event isn't about a Pro subscription. Risk events are only
// logged (`onRisk`).
//
// A paid lifetime Checkout is saved as a subscription that never ends, under
// its payment's ID; a full refund of that payment, or a dispute, ends it.
//
// Also: a paid gift Checkout makes the gift's code (`gifts`); a Checkout from a
// referral link notes the referral, and the subscription's first paid invoice
// rewards it (`referrals`, with `credit(referrerId)` trying a Stripe credit).
export async function handleStripeEvent(event, { stripe, subscriptions, gifts = null, referrals = null, aiCredits = null, credit = null, onRisk = () => {}, onReward = () => {}, onAi = () => {} }) {
  if (STRIPE_RISK_EVENTS.includes(event?.type)) {
    const object = event.data?.object ?? {};
    onRisk({ type: event.type, id: object.id ?? null, charge: idOf(object.charge), customer: idOf(object.customer), amount: object.amount ?? null });
    // Money back for a lifetime plan (all of it), or a dispute over it: the plan ends.
    const payment = idOf(object.payment_intent);
    // The same for an AI top-up: what's left of its credits goes.
    if (aiCredits && payment && (event.type === "charge.dispute.created" || (event.type === "charge.refunded" && object.refunded === true))) {
      const back = aiCredits.refundTopup(payment);
      if (back > 0) {
        onAi({ kind: AI_TOPUP, refunded: back });
      }
    }
    const lifetime = payment ? subscriptions.get(Provider.STRIPE, payment) : null;
    const takenBack = event.type === "charge.dispute.created" || (event.type === "charge.refunded" && object.refunded === true);
    if (lifetime?.period === LIFETIME && lifetime.status === SubscriptionStatus.ACTIVE && takenBack) {
      return subscriptions.save({ ...lifetime, status: SubscriptionStatus.ENDED, endsAt: Date.now(), providerStatus: event.type === "charge.refunded" ? "refunded" : "disputed" });
    }
    return null;
  }
  if (!STRIPE_EVENTS.includes(event?.type)) {
    return null;
  }
  const object = event.data?.object ?? {};
  if (event.type.startsWith("checkout.session.") && object.metadata?.kind === "gift") {
    if (gifts && object.payment_status === "paid" && object.id) {
      gifts.createForSession({ sessionId: String(object.id), buyerId: object.metadata.user_id, period: object.metadata.period });
    }
    return null;
  }
  if (event.type.startsWith("checkout.session.") && object.metadata?.kind === AI_TOPUP) {
    if (aiCredits && object.payment_status === "paid" && object.id) {
      const added = aiCredits.addTopup({ id: String(object.id), paymentIntent: idOf(object.payment_intent), guildId: object.metadata.guild_id, userId: object.metadata.user_id, pack: object.metadata.pack });
      if (added > 0) {
        onAi({ kind: AI_TOPUP, guildId: object.metadata.guild_id, credits: added });
      }
    }
    return null;
  }
  if (event.type.startsWith("checkout.session.") && object.metadata?.kind === LIFETIME) {
    const userId = object.metadata.user_id;
    if (object.payment_status !== "paid" || !object.id || !SNOWFLAKE.test(String(userId ?? ""))) {
      return null;
    }
    const externalId = String(idOf(object.payment_intent) ?? object.id);
    // Stripe sends an event again now and then: a plan that was refunded stays ended.
    const before = subscriptions.get(Provider.STRIPE, externalId);
    if (before) {
      return before;
    }
    return subscriptions.save({
      provider: Provider.STRIPE,
      externalId,
      userId: String(userId),
      status: SubscriptionStatus.ACTIVE,
      customerId: idOf(object.customer),
      period: LIFETIME,
      amount: Number.isInteger(object.amount_total) ? object.amount_total : null,
      currency: typeof object.currency === "string" ? object.currency : null,
      providerStatus: "paid",
      tier: object.metadata.tier === Tier.BRANDING ? Tier.BRANDING : Tier.PRO,
    });
  }
  const subscriptionId = eventSubscriptionId(event);
  if (!subscriptionId) {
    return null;
  }
  const saved = await syncStripeSubscription(subscriptionId, { stripe, subscriptions, aiCredits, onAi });
  if (referrals && saved && event.type.startsWith("checkout.session.") && object.metadata?.referrer) {
    referrals.record({ referredId: saved.userId, referrerId: object.metadata.referrer, subscriptionId });
  }
  if (referrals && event.type === "invoice.paid" && Number(object.amount_paid) > 0 && referrals.pendingFor(subscriptionId)) {
    const kind = await referrals.reward(referrals.pendingFor(subscriptionId), { credit });
    if (kind) {
      onReward({ subscriptionId, kind });
    }
  }
  return saved;
}

// Reads one subscription from Stripe and saves it (from a webhook, or to fill
// in what an older save didn't keep). Returns the saved subscription, or null.
//
// An AI plan is a Stripe subscription too, but never Pro: it is saved with the
// AI credits (`aiCredits`), and this returns null for it.
export async function syncStripeSubscription(subscriptionId, { stripe, subscriptions, aiCredits = null, onAi = () => {} }) {
  const subscription = await stripe.subscription(subscriptionId);
  const aiItem = subscription?.items?.data?.[0];
  const aiTier = stripe.aiTierOfPrice?.(idOf(aiItem?.price) ?? idOf(aiItem?.plan)) ?? null;
  if (subscription?.metadata?.kind === AI_PLAN || aiTier) {
    const addon = aiCredits ? saveAiPlan(subscription, aiTier, aiCredits) : null;
    if (addon) {
      onAi({ kind: AI_PLAN, guildId: addon.guildId, tier: addon.tier, status: addon.status });
    }
    return null;
  }
  const before = subscriptions.get("stripe", subscriptionId);
  const known = before?.userId ?? subscriptions.userOfCustomer?.(idOf(subscription?.customer)) ?? null;
  const userId = known ?? subscription?.metadata?.user_id;
  // The tier: what the price says (a plan changed in the billing portal keeps
  // its old metadata), else what Checkout wrote, else what was saved before.
  const item = subscription?.items?.data?.[0];
  const tier = stripe.tierOfPrice?.(idOf(item?.price) ?? idOf(item?.plan)) ?? subscription?.metadata?.tier ?? before?.tier;
  const record = stripeSubscription(subscription ? { ...subscription, metadata: { ...subscription.metadata, user_id: userId, tier } } : subscription);
  return record ? subscriptions.save(record) : null;
}
