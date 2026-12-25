// AI credits: what the AI assistant runs on. Shared by the bot and the
// dashboard, like planLimits.js.
//
// The assistant costs money on every request, so it is sold apart from Pro. A
// credit is worth CREDIT_USD of what the model charges, and each request takes
// as many credits as its real tokens cost (ai/credits.js creditsFor), never
// fewer than one. So a server can never spend more of the model than its
// credits paid for, whatever its tickets look like.
//
// Every pack keeps at least MIN_MARGIN of what's left of its price after the
// payment fees, even when every credit in it is used (tests/aiCredits.test.js).
// Change a price or a size here, in Stripe, and nowhere else.

export const CREDIT_USD = 0.001;

// Monthly plans, per server. The credits are for the month and don't carry over.
export const AI_TIERS = Object.freeze([
  Object.freeze({ id: "starter", credits: 1_000, price: 299 }),
  Object.freeze({ id: "plus", credits: 1_800, price: 499 }),
  Object.freeze({ id: "max", credits: 4_000, price: 999 }),
  Object.freeze({ id: "ultra", credits: 8_500, price: 1_999 }),
]);

// Paid once, per server. These credits never run out by date.
export const AI_TOPUPS = Object.freeze([
  Object.freeze({ id: "small", credits: 1_500, price: 499 }),
  Object.freeze({ id: "medium", credits: 3_500, price: 999 }),
  Object.freeze({ id: "large", credits: 10_000, price: 2_499 }),
]);

export const AiPackKind = Object.freeze({ TIER: "tier", TOPUP: "topup" });

// Free credits a server gets once, to try the assistant.
export const FREE_AI_CREDITS = 25;
// Credits a month that come with Pro paid monthly or yearly (not with a
// lifetime plan, a trial or a grant: nothing recurring pays for those).
export const PRO_AI_CREDITS = 100;

// From this share of the month's credits used, the dashboard warns.
export const AI_LOW_SHARE = 0.8;

export const MIN_MARGIN = 0.5;
// Card fees taken from each payment: Stripe's 2.9% + 30 cents, and 3.5% for
// Managed Payments (Stripe as the merchant of record).
export const PAYMENT_FEE_SHARE = 0.029 + 0.035;
export const PAYMENT_FEE_CENTS = 30;

export const aiTier = (id) => AI_TIERS.find((tier) => tier.id === id) ?? null;
export const aiTopup = (id) => AI_TOPUPS.find((pack) => pack.id === id) ?? null;
export const aiPack = (kind, id) => (kind === AiPackKind.TIER ? aiTier(id) : kind === AiPackKind.TOPUP ? aiTopup(id) : null);

// What's left of a pack's price after fees, as a share, when every credit in
// it is spent: 0.5 = half of the money that arrives is kept.
export function packMargin(pack) {
  const arrives = pack.price * (1 - PAYMENT_FEE_SHARE) - PAYMENT_FEE_CENTS;
  const cost = pack.credits * CREDIT_USD * 100;
  return arrives > 0 ? (arrives - cost) / arrives : -Infinity;
}
