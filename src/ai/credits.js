// AI credits per server (dashboard/public/aiCredits.js says what they are).
//
// A server's credits come from three places, spent in this order:
//   1. the credits Pro gives each calendar month, when Pro is paid monthly or
//      yearly.
//   2. its AI plan's credits, which are for the plan's own paid month (from
//      one payment to the next, not the calendar's), so one payment never
//      gives two months of credits.
//   3. its free credits, given once.
//   4. credits bought as a top-up, which never run out by date.
// Pro's and the plan's credits don't carry over.
//
// The check is before a request and the charge after it, when its tokens are
// known, so the last request of a balance can cost a little more than what
// was left. That difference is let go.

import { AI_LOW_SHARE, AI_TIERS, aiTier, aiTopup, CREDIT_USD, FREE_AI_CREDITS, PRO_AI_CREDITS } from "../dashboard/public/aiCredits.js";
import { openDatabase } from "../storage/database.js";
import { monthOf } from "./usageStore.js";

// US dollars per million tokens: [input, output]. `long` is the price of a
// request whose prompt is over `over` tokens.
const MODEL_PRICES = Object.freeze({
  "claude-haiku-5-5": { input: 0.1, output: 0.5, long: { over: 100_000, input: 0.5, output: 2.5 } },
  "claude-haiku-4-5": { input: 1, output: 5 },
  "claude-sonnet-5-6": { input: 2, output: 10 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-opus-5-6": { input: 4, output: 20 },
  "claude-opus-5-5": { input: 4, output: 20 },
});
// A model this file doesn't know is charged as the dearest one it does, so a
// new AI_MODEL can never cost more than the credits it takes.
const DEAREST = Object.values(MODEL_PRICES).reduce((most, price) => (price.input > most.input ? price : most));

export const modelPrice = (model) => MODEL_PRICES[model] ?? DEAREST;

// What one request cost, in US dollars.
export function requestCost({ inputTokens = 0, outputTokens = 0 } = {}, model) {
  const price = modelPrice(model);
  const rate = price.long && inputTokens > price.long.over ? price.long : price;
  return (Math.max(0, inputTokens) * rate.input + Math.max(0, outputTokens) * rate.output) / 1_000_000;
}

// The credits a request takes: its cost, rounded up, and at least one.
export function creditsFor(usage, model) {
  // The tiny subtraction keeps 0.003 / 0.001 from rounding up to 4.
  return Math.max(1, Math.ceil(requestCost(usage, model) / CREDIT_USD - 1e-9));
}

export const AddonStatus = Object.freeze({ ACTIVE: "active", ENDED: "ended" });
const SNOWFLAKE = /^\d{17,20}$/;

const toAddon = (row) =>
  row
    ? {
        externalId: row.external_id,
        userId: row.user_id,
        guildId: row.guild_id,
        tier: row.tier,
        status: row.status,
        renewsAt: row.renews_at,
        used: row.used,
        credits: aiTier(row.tier)?.credits ?? 0,
        cancels: Boolean(row.cancels),
        customerId: row.customer_id,
        updatedAt: row.updated_at,
      }
    : null;

export class AiCreditStore {
  #statements;
  #subscriptions;
  #now;

  // `subscriptions`: the SubscriptionStore, to know whether a server's Pro is
  // paid monthly or yearly. Without it Pro adds no credits.
  constructor(database = ":memory:", { subscriptions = null, now = Date.now } = {}) {
    const db = typeof database === "string" ? openDatabase(database) : database;
    this.#subscriptions = subscriptions;
    this.#now = now;
    this.#statements = {
      row: db.prepare("SELECT * FROM ai_credits WHERE guild_id = ?"),
      start: db.prepare("INSERT INTO ai_credits (guild_id, free, topup, created_at) VALUES (?, ?, 0, ?) ON CONFLICT DO NOTHING"),
      take: db.prepare("UPDATE ai_credits SET free = free - :free, topup = topup - :topup WHERE guild_id = :guildId"),
      addTopup: db.prepare("UPDATE ai_credits SET topup = topup + ? WHERE guild_id = ?"),
      month: db.prepare("SELECT credits, month_credits FROM ai_usage WHERE guild_id = ? AND month = ?"),
      useAddon: db.prepare("UPDATE ai_addons SET used = used + ? WHERE external_id = ?"),
      spend: db.prepare(`
        INSERT INTO ai_usage (guild_id, month, requests, credits, month_credits) VALUES (:guildId, :month, 0, :credits, :monthCredits)
        ON CONFLICT (guild_id, month) DO UPDATE SET credits = credits + excluded.credits, month_credits = month_credits + excluded.month_credits`),
      addon: db.prepare("SELECT * FROM ai_addons WHERE external_id = ?"),
      guildAddons: db.prepare("SELECT * FROM ai_addons WHERE guild_id = ? AND status = 'active' AND (ends_at IS NULL OR ends_at > ?) ORDER BY created_at"),
      userAddons: db.prepare("SELECT * FROM ai_addons WHERE user_id = ? ORDER BY created_at DESC"),
      saveAddon: db.prepare(`
        INSERT INTO ai_addons (external_id, user_id, guild_id, tier, status, renews_at, ends_at, cancels, period_start, customer_id, created_at, updated_at)
        VALUES (:externalId, :userId, :guildId, :tier, :status, :renewsAt, :endsAt, :cancels, :periodStart, :customerId, :at, :at)
        ON CONFLICT (external_id) DO UPDATE SET tier = excluded.tier, status = excluded.status, renews_at = excluded.renews_at, ends_at = excluded.ends_at,
          used = CASE WHEN excluded.period_start IS NOT NULL AND excluded.period_start IS NOT ai_addons.period_start THEN 0 ELSE ai_addons.used END,
          period_start = COALESCE(excluded.period_start, ai_addons.period_start),
          cancels = excluded.cancels, customer_id = COALESCE(excluded.customer_id, ai_addons.customer_id), updated_at = excluded.updated_at`),
      customer: db.prepare("SELECT customer_id FROM ai_addons WHERE user_id = ? AND customer_id IS NOT NULL ORDER BY updated_at DESC LIMIT 1"),
      moveAddon: db.prepare("UPDATE ai_addons SET guild_id = ?, updated_at = ? WHERE external_id = ? AND user_id = ?"),
      payment: db.prepare("SELECT * FROM ai_payments WHERE id = ? OR (payment_intent IS NOT NULL AND payment_intent = ?)"),
      addPayment: db.prepare("INSERT INTO ai_payments (id, payment_intent, guild_id, user_id, pack, credits, at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING"),
      refund: db.prepare("UPDATE ai_payments SET refunded_at = ? WHERE id = ? AND refunded_at IS NULL"),
    };
  }

  #row(guildId) {
    const id = String(guildId);
    // The free credits arrive the first time anything asks about the server.
    this.#statements.start.run(id, FREE_AI_CREDITS, this.#now());
    return this.#statements.row.get(id);
  }

  // The AI plans on a server right now (usually one; two add up).
  addons(guildId) {
    return this.#statements.guildAddons.all(String(guildId), this.#now()).map(toAddon);
  }

  // Every AI plan a person bought, newest first.
  addonsOf(userId) {
    return this.#statements.userAddons.all(String(userId)).map(toAddon);
  }

  // The person's Stripe customer from an AI plan, for the billing portal, or null.
  customerOf(userId) {
    return this.#statements.customer.get(String(userId))?.customer_id ?? null;
  }

  addon(externalId) {
    return toAddon(this.#statements.addon.get(String(externalId)));
  }

  // Credits a month that Pro brings this server: only Pro from a
  // subscription paid monthly or yearly.
  proCredits(guildId) {
    const subscriber = this.#subscriptions?.proFrom(guildId);
    if (!subscriber) {
      return 0;
    }
    return this.#subscriptions.forUser(subscriber).some((entry) => entry.active && (entry.period === "month" || entry.period === "year")) ? PRO_AI_CREDITS : 0;
  }

  // Where a server stands:
  // { month, monthly, monthUsed, monthLeft, free, topup, left, used, low, out, plans, pro, proLeft }.
  // `monthly` is what Pro and its AI plans give each month and `monthUsed`
  // how much of that is spent; `left` is everything it can still spend;
  // `used` is what it spent this calendar month from anywhere; `plans` is its
  // AI plans, each { externalId, tier, credits, used, renewsAt, cancels }.
  balance(guildId, at = this.#now()) {
    const row = this.#row(guildId);
    const month = monthOf(at);
    const spent = this.#statements.month.get(String(guildId), month);
    const plans = this.addons(guildId).map((addon) => ({ ...addon, used: Math.min(addon.used, addon.credits) }));
    const pro = this.proCredits(guildId);
    const proLeft = Math.max(0, pro - (spent?.month_credits ?? 0));
    const monthly = pro + plans.reduce((sum, plan) => sum + plan.credits, 0);
    const monthLeft = proLeft + plans.reduce((sum, plan) => sum + plan.credits - plan.used, 0);
    const left = monthLeft + row.free + row.topup;
    return {
      month,
      monthly,
      monthUsed: monthly - monthLeft,
      monthLeft,
      free: row.free,
      topup: row.topup,
      left,
      used: spent?.credits ?? 0,
      low: left > 0 && monthly > 0 && row.free + row.topup === 0 && monthly - monthLeft >= monthly * AI_LOW_SHARE,
      out: left <= 0,
      plans: plans.map(({ externalId, userId, tier, credits, used, renewsAt, cancels }) => ({ externalId, userId, tier, credits, used, renewsAt, cancels })),
      pro,
      proLeft,
    };
  }

  // Whether the server can make another request.
  has(guildId, at = this.#now()) {
    return this.balance(guildId, at).left > 0;
  }

  // Takes `credits` from the server: Pro's for the month first, then its AI
  // plans', then free, then bought. Returns what was really taken (less when
  // it ran out).
  spend(guildId, credits, at = this.#now()) {
    let wanted = Math.max(0, Math.ceil(credits));
    const before = this.balance(guildId, at);
    const take = (available) => {
      const part = Math.min(wanted, available);
      wanted -= part;
      return part;
    };
    const fromPro = take(before.proLeft);
    let fromPlans = 0;
    for (const plan of before.plans) {
      const part = take(plan.credits - plan.used);
      if (part > 0) {
        this.#statements.useAddon.run(part, plan.externalId);
        fromPlans += part;
      }
    }
    const fromFree = take(before.free);
    const fromTopup = take(before.topup);
    const taken = fromPro + fromPlans + fromFree + fromTopup;
    if (taken > 0) {
      this.#statements.spend.run({ guildId: String(guildId), month: before.month, credits: taken, monthCredits: fromPro });
      if (fromFree + fromTopup > 0) {
        this.#statements.take.run({ guildId: String(guildId), free: fromFree, topup: fromTopup });
      }
    }
    return taken;
  }

  // A paid top-up, once per payment (`id` is the Checkout Session). Returns
  // the credits added, or 0 when this payment was already counted.
  addTopup({ id, paymentIntent = null, guildId, userId, pack }) {
    const bought = aiTopup(pack);
    if (!bought || !SNOWFLAKE.test(String(guildId ?? "")) || !id) {
      return 0;
    }
    this.#row(guildId);
    const added = this.#statements.addPayment.run(String(id), paymentIntent, String(guildId), userId ? String(userId) : null, bought.id, bought.credits, this.#now());
    if (Number(added.changes) === 0) {
      return 0;
    }
    this.#statements.addTopup.run(bought.credits, String(guildId));
    return bought.credits;
  }

  // Money back for a top-up, or a dispute over it: what's left of its
  // credits goes. Returns the credits taken back.
  refundTopup(paymentIntent) {
    const payment = paymentIntent ? this.#statements.payment.get(String(paymentIntent), String(paymentIntent)) : null;
    if (!payment || payment.refunded_at !== null) {
      return 0;
    }
    this.#statements.refund.run(this.#now(), payment.id);
    const back = Math.min(payment.credits, this.#row(payment.guild_id).topup);
    if (back > 0) {
      this.#statements.take.run({ guildId: payment.guild_id, free: 0, topup: back });
    }
    return back;
  }

  // Saves what Stripe says about an AI plan. Which server it's on is ours to
  // keep: set when it's bought and by moveAddon, never by a later save.
  // `periodStart` is when the paid month began: a new one starts its credits again.
  saveAddon({ externalId, userId, guildId, tier, status, renewsAt = null, endsAt = null, cancels = false, periodStart = null, customerId = null }) {
    if (!externalId || !SNOWFLAKE.test(String(userId ?? "")) || !SNOWFLAKE.test(String(guildId ?? "")) || !AI_TIERS.some((entry) => entry.id === tier)) {
      return null;
    }
    this.#statements.saveAddon.run({
      externalId: String(externalId),
      userId: String(userId),
      guildId: String(guildId),
      tier,
      status: status === AddonStatus.ACTIVE ? AddonStatus.ACTIVE : AddonStatus.ENDED,
      renewsAt,
      endsAt,
      cancels: cancels ? 1 : 0,
      periodStart,
      customerId,
      at: this.#now(),
    });
    return this.addon(externalId);
  }

  // Moves a person's AI plan to another server (true when it was theirs).
  moveAddon(externalId, userId, guildId) {
    if (!SNOWFLAKE.test(String(guildId ?? ""))) {
      return false;
    }
    return Number(this.#statements.moveAddon.run(String(guildId), this.#now(), String(externalId), String(userId)).changes) > 0;
  }
}
