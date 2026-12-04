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
// Needs STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and STRIPE_PRICE_ID in .env
// (config.js stripeSettings). Card details never reach Rabble.

import { createHmac, timingSafeEqual } from "node:crypto";
import { Provider, SERVERS_PER_SUBSCRIPTION, SubscriptionStatus } from "./subscriptions.js";

const API = "https://api.stripe.com/v1";
// The Stripe API version these requests and the fields read below are written for.
export const STRIPE_API_VERSION = "2025-06-30.basil";
// How old a webhook's signature may be (Stripe's own default).
export const SIGNATURE_TOLERANCE_SECONDS = 300;
// Statuses that keep Pro. past_due keeps it while Stripe retries the card.
const KEEPS_PRO = new Set(["active", "trialing", "past_due"]);
// Events that change a subscription.
export const STRIPE_EVENTS = Object.freeze(["checkout.session.completed", "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"]);

const SNOWFLAKE = /^\d{17,20}$/;

export class StripeError extends Error {
  name = "StripeError";
  constructor(status, message) {
    super(message);
    this.status = status;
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
export function stripeSubscription(subscription) {
  const userId = subscription?.metadata?.user_id;
  if (!subscription?.id || !SNOWFLAKE.test(String(userId ?? ""))) {
    return null;
  }
  const quantity = subscription.items?.data?.[0]?.quantity;
  const keeps = KEEPS_PRO.has(subscription.status);
  const endedAt = subscription.ended_at ?? subscription.canceled_at;
  return {
    provider: Provider.STRIPE,
    externalId: String(subscription.id),
    userId: String(userId),
    status: keeps ? SubscriptionStatus.ACTIVE : SubscriptionStatus.ENDED,
    servers: SERVERS_PER_SUBSCRIPTION * (Number.isInteger(quantity) && quantity > 0 ? quantity : 1),
    endsAt: keeps ? null : Number.isFinite(endedAt) ? endedAt * 1000 : null,
    customerId: typeof subscription.customer === "string" ? subscription.customer : (subscription.customer?.id ?? null),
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

// Options: secretKey, priceId, fetch (replaceable in tests).
export function createStripe({ secretKey, priceId, fetch = globalThis.fetch }) {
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
      throw new StripeError(response.status, data?.error?.message ?? `Stripe answered ${response.status}`);
    }
    return data;
  }

  return {
    // A Checkout page for one Pro subscription. `customerId`: the person's
    // Stripe customer from an earlier subscription, so their card is there.
    async checkout({ userId, successUrl, cancelUrl, customerId = null }) {
      const session = await request("POST", "/checkout/sessions", {
        mode: "subscription",
        line_items: [{ price: priceId, quantity: 1 }],
        success_url: successUrl,
        cancel_url: cancelUrl,
        client_reference_id: String(userId),
        customer: customerId ?? undefined,
        allow_promotion_codes: "true",
        metadata: { user_id: String(userId) },
        subscription_data: { metadata: { user_id: String(userId) } },
      });
      return session.url;
    },
    // A billing portal page for the person's Stripe customer.
    async portal({ customerId, returnUrl }) {
      const session = await request("POST", "/billing_portal/sessions", { customer: customerId, return_url: returnUrl });
      return session.url;
    },
    subscription: (id) => request("GET", `/subscriptions/${encodeURIComponent(id)}`),
  };
}

// Handles one verified webhook event: reads the subscription it's about again
// from Stripe and saves it. Returns the saved subscription, or null when the
// event isn't about a Pro subscription.
export async function handleStripeEvent(event, { stripe, subscriptions }) {
  if (!STRIPE_EVENTS.includes(event?.type)) {
    return null;
  }
  const object = event.data?.object ?? {};
  const id = event.type === "checkout.session.completed" ? object.subscription : object.id;
  const subscriptionId = typeof id === "string" ? id : id?.id;
  if (!subscriptionId) {
    return null;
  }
  const record = stripeSubscription(await stripe.subscription(subscriptionId));
  return record ? subscriptions.save(record) : null;
}
