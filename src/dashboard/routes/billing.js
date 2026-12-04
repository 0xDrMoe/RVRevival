// Buying Pro and choosing where it goes (plans/subscriptions.js):
//
//   GET    /api/pro                  the signed-in person's subscriptions, how
//                                    many servers they give, the servers they
//                                    picked, and the ways to buy
//   POST   /api/guilds/:id/pro       puts their Pro on a server they manage
//   DELETE /api/pro/servers/:guildId takes it off again
//   POST   /api/pro/checkout         a Stripe Checkout page to subscribe by card,
//                                    { period: "month" | "year" } (month if left out)
//   POST   /api/pro/portal           a Stripe billing portal page (card, cancel)
//   POST   /hooks/stripe             Stripe's webhook (signed, no login)
//
// Registered by buildDashboard (../app.js).

import { discordStoreUrl, syncEntitlements } from "../../plans/discordEntitlements.js";
import { BillingPeriod, createStripe, handleStripeEvent, syncStripeSubscription, verifyStripeSignature } from "../../plans/stripe.js";
import { ProServerRefused, SERVERS_PER_SUBSCRIPTION } from "../../plans/subscriptions.js";
import { TRIAL_DAYS } from "../../plans/plans.js";
import { PRO_PRICES } from "../public/planLimits.js";
import { apiMessage } from "../apiMessages.js";

export const STRIPE_HOOK_PATH = "/hooks/stripe";
// Stripe's events are a few KB; anything far bigger isn't from Stripe.
const STRIPE_BODY_LIMIT = 256 * 1024;
// Ask Discord about one person's subscriptions at most this often.
const DISCORD_SYNC_MS = 60 * 1000;
const DISCORD_ID = /^\d{17,20}$/;
// Stripe's prices are read again after this long.
const PRICES_MS = 6 * 60 * 60 * 1000;

// Options: config (url, clientId, proSkuId, stripe), discord, plans (PlanStore),
// and from buildDashboard requireSession, requireGuild, knownGuilds,
// withDiscordLogin, logAction, planJson, logger. `stripe` replaces the Stripe
// client in tests.
export function registerBillingRoutes(app, options) {
  const { config, discord, plans, requireSession, requireGuild, knownGuilds, withDiscordLogin, logAction, planJson, logger } = options;
  const subscriptions = plans.subscriptions;
  const stripe = config.stripe ? (options.stripe ?? createStripe({
        secretKey: config.stripe.secretKey,
        priceId: config.stripe.priceId,
        yearlyPriceId: config.stripe.yearlyPriceId ?? null,
        managedPayments: config.stripe.managedPayments === true,
      })) : null;
  const storeUrl = config.proSkuId ? discordStoreUrl(config.clientId, config.proSkuId) : null;
  const syncedAt = new Map();
  // Card subscriptions saved before the Pro page showed their price and
  // renewal date, read again from Stripe once each.
  const filledIn = new Set();
  let priceCache = null;

  // What each period costs: Stripe's own prices when the key may read them,
  // else PRO_PRICES. Only the periods Checkout sells.
  async function prices() {
    if (!stripe) {
      return {};
    }
    if (!priceCache || Date.now() - priceCache.at > PRICES_MS) {
      const read = typeof stripe.prices === "function" ? await stripe.prices().catch(() => ({})) : {};
      priceCache = { at: Date.now(), read };
    }
    const sold = Object.values(BillingPeriod).filter((period) => typeof stripe.sells !== "function" || stripe.sells(period));
    return Object.fromEntries(sold.map((period) => [period, priceCache.read[period] ?? PRO_PRICES[period]]));
  }

  async function fillIn(userId) {
    if (!stripe) {
      return;
    }
    const missing = subscriptions.forUser(userId).filter((entry) => entry.provider === "stripe" && entry.active && entry.period === null && !filledIn.has(entry.externalId));
    for (const entry of missing.slice(0, 5)) {
      filledIn.add(entry.externalId);
      await syncStripeSubscription(entry.externalId, { stripe, subscriptions }).catch((error) => logger.warn("Couldn't read a Pro subscription from Stripe", { userId, error }));
    }
  }

  // Catches up on what Discord says about this person's Pro, now and then.
  async function syncDiscord(userId) {
    if (!config.proSkuId || typeof discord.entitlements !== "function") {
      return;
    }
    const last = syncedAt.get(userId);
    if (last && Date.now() - last < DISCORD_SYNC_MS) {
      return;
    }
    syncedAt.set(userId, Date.now());
    if (syncedAt.size > 10_000) {
      syncedAt.clear();
    }
    await syncEntitlements({ list: (query) => discord.entitlements(query), subscriptions, skuId: config.proSkuId, userId }).catch((error) =>
      logger.warn("Couldn't read someone's Pro subscriptions from Discord", { userId, error }),
    );
  }

  async function proState(session) {
    await Promise.all([syncDiscord(session.userId), fillIn(session.userId)]);
    const guilds = await knownGuilds(session).catch(() => []);
    const byId = new Map(guilds.map((guild) => [guild.id, guild]));
    const botGuilds = await discord.botGuildIds().catch(() => new Set());
    return {
      buy: { discord: storeUrl, card: Boolean(stripe), yearly: Boolean(stripe?.sells(BillingPeriod.YEAR)) },
      prices: await prices(),
      trialDays: TRIAL_DAYS,
      perSubscription: SERVERS_PER_SUBSCRIPTION,
      servers: subscriptions.servers(session.userId),
      billingPortal: Boolean(stripe && subscriptions.customerOf(session.userId)),
      subscriptions: subscriptions.forUser(session.userId).map((entry) => ({
        provider: entry.provider,
        active: entry.active,
        servers: entry.servers,
        endsAt: entry.endsAt,
        period: entry.period,
        amount: entry.amount,
        currency: entry.currency,
        renewsAt: entry.renewsAt,
        cancels: entry.cancels,
        // A payment failed and the provider is trying again.
        paymentIssue: entry.active && entry.providerStatus === "past_due",
        createdAt: entry.createdAt,
      })),
      picks: subscriptions.picks(session.userId).map((pick) => {
        const guild = byId.get(pick.guildId);
        return { guildId: pick.guildId, name: guild?.name ?? null, icon: guild?.icon ?? null, counted: pick.counted, botPresent: botGuilds.has(pick.guildId) };
      }),
    };
  }

  app.get("/api/pro", async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) {
      return reply;
    }
    return withDiscordLogin(session, reply, () => proState(session));
  });

  app.post("/api/guilds/:id/pro", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const { guildId, session } = access;
    await syncDiscord(session.userId);
    try {
      subscriptions.pick(session.userId, guildId);
    } catch (error) {
      if (error instanceof ProServerRefused) {
        return reply.code(409).send({ error: error.reason, ...apiMessage(subscriptions.servers(session.userId) > 0 ? "proServersFull" : "proNoSubscription") });
      }
      throw error;
    }
    logger.info("Pro put on a server", { guildId, userId: session.userId });
    await logAction(guildId, session, "**Pro added** with their subscription", []);
    return { plan: planJson(guildId) };
  });

  app.delete("/api/pro/servers/:guildId", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) {
      return reply;
    }
    const { guildId } = request.params;
    if (!DISCORD_ID.test(guildId) || !subscriptions.unpick(session.userId, guildId)) {
      return reply.code(404).send({ error: "not-found" });
    }
    logger.info("Pro taken off a server", { guildId, userId: session.userId });
    if ((await discord.botGuildIds().catch(() => new Set())).has(guildId)) {
      await logAction(guildId, session, "**Pro removed**: their subscription no longer covers this server", []);
    }
    return withDiscordLogin(session, reply, () => proState(session));
  });

  const stripeLimit = { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } };

  app.post("/api/pro/checkout", stripeLimit, async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) {
      return reply;
    }
    if (!stripe) {
      return reply.code(404).send({ error: "no-card", ...apiMessage("proNoCard") });
    }
    const period = request.body?.period ?? BillingPeriod.MONTH;
    if (!Object.values(BillingPeriod).includes(period) || !stripe.sells(period)) {
      return reply.code(400).send({ error: "bad-period" });
    }
    try {
      const url = await stripe.checkout({
        period,
        userId: session.userId,
        successUrl: `${config.url}/pro?paid=1`,
        cancelUrl: `${config.url}/pro`,
        customerId: subscriptions.customerOf(session.userId),
      });
      return { url };
    } catch (error) {
      logger.error("Couldn't open Stripe Checkout", { userId: session.userId, error });
      return reply.code(502).send({ error: "stripe", ...apiMessage("proStripeDown") });
    }
  });

  app.post("/api/pro/portal", stripeLimit, async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) {
      return reply;
    }
    const customerId = stripe ? subscriptions.customerOf(session.userId) : null;
    if (!customerId) {
      return reply.code(404).send({ error: "no-billing", ...apiMessage("proNoBilling") });
    }
    try {
      return { url: await stripe.portal({ customerId, returnUrl: `${config.url}/pro` }) };
    } catch (error) {
      logger.error("Couldn't open the Stripe billing portal", { userId: session.userId, error });
      return reply.code(502).send({ error: "stripe", ...apiMessage("proStripeDown") });
    }
  });

  // Stripe signs the exact bytes it sent, so this route keeps the body raw.
  app.register(async (hooks) => {
    hooks.addContentTypeParser("application/json", { parseAs: "buffer", bodyLimit: STRIPE_BODY_LIMIT }, (_request, body, done) => done(null, body));
    hooks.post(STRIPE_HOOK_PATH, { bodyLimit: STRIPE_BODY_LIMIT, config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (request, reply) => {
      if (!stripe) {
        return reply.code(404).send({ error: "not-found" });
      }
      const raw = Buffer.isBuffer(request.body) ? request.body : null;
      if (!raw || !verifyStripeSignature(request.headers["stripe-signature"], raw, config.stripe.webhookSecret)) {
        logger.warn("Refused a Stripe webhook with a bad signature");
        return reply.code(400).send({ error: "bad-signature" });
      }
      let event;
      try {
        event = JSON.parse(raw.toString("utf8"));
      } catch {
        return reply.code(400).send({ error: "bad-json" });
      }
      try {
        const onRisk = (details) => logger.warn("Stripe reported a refund, dispute or fraud warning: check it in the Stripe Dashboard", details);
        const saved = await handleStripeEvent(event, { stripe, subscriptions, onRisk });
        if (saved) {
          logger.info("Pro subscription by card changed", { userId: saved.userId, status: saved.status, event: event.type });
        }
      } catch (error) {
        // Stripe tries again later.
        logger.error("Couldn't handle a Stripe webhook", { event: event?.type, error });
        return reply.code(500).send({ error: "failed" });
      }
      return { received: true };
    });
  });
}
