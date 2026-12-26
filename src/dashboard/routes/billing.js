// Buying Pro and choosing where it goes (plans/subscriptions.js):
//
//   GET    /api/pro                  the signed-in person's subscriptions, how
//                                    many servers they give, the servers they
//                                    picked, and the ways to buy
//   POST   /api/guilds/:id/pro       puts their Pro on a server they manage,
//                                    or (member backing) a server they're a
//                                    member of, unless its managers turned
//                                    that off (Setting.MEMBER_BACKING)
//   DELETE /api/pro/servers/:guildId takes it off again
//   POST   /api/pro/checkout         a Stripe Checkout page to pay by card,
//                                    { period: "month" | "year" | "lifetime",
//                                    tier: "pro" | "branding" } (monthly Pro
//                                    if left out; lifetime is paid once)
//   POST   /api/pro/portal           a Stripe billing portal page (card, cancel)
//   POST   /api/pro/gift-checkout    a Stripe Checkout page to buy a gift code,
//                                    { period: "month" | "year" }
//   POST   /api/pro/redeem           redeems a gift code, { code }
//   GET    /api/guilds/:id/pro-application   the server's latest free Pro request
//   POST   /api/guilds/:id/pro-application   asks for free Pro (non-profit,
//                                    education, partner or community servers)
//   POST   /hooks/stripe             Stripe's webhook (signed, no login)
//
// Registered by buildDashboard (../app.js).

import { discordStoreUrl, syncEntitlements } from "../../plans/discordEntitlements.js";
import { BillingPeriod, createStripe, handleStripeEvent, syncStripeSubscription, verifyStripeSignature } from "../../plans/stripe.js";
import { ProServerRefused, SERVERS_PER_SUBSCRIPTION } from "../../plans/subscriptions.js";
import { GiftRefused, GiftStore } from "../../plans/gifts.js";
import { cleanReferralCode, ReferralStore } from "../../plans/referrals.js";
import { ApplicationRefused, APPLICATION_KINDS, MAX_ABOUT, MIN_ABOUT } from "../../plans/proApplications.js";
import { TRIAL_DAYS } from "../../plans/plans.js";
import { BUY_PERIODS, LIFETIME, PLAN_PRICES, PRO_PRICES, Tier, TIERS } from "../public/planLimits.js";
import { AI_TIERS, AI_TOPUPS, aiPack, AiPackKind, FREE_AI_CREDITS, PRO_AI_CREDITS } from "../public/aiCredits.js";
import { apiMessage } from "../apiMessages.js";
import { Setting } from "../../settings/guildSettings.js";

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
  const { db, config, discord, plans, applications, guildSettings, requireSession, requireGuild, knownGuilds, withDiscordLogin, logAction, planJson, logger, aiCredits = null, aiOpen = false } = options;
  // Whether members who don't manage the server may put their Pro on it.
  const backingAllowed = (guildId) => guildSettings?.get(guildId, Setting.MEMBER_BACKING) !== false;
  const subscriptions = plans.subscriptions;
  const gifts = new GiftStore(db, { subscriptions });
  const referrals = new ReferralStore(db, { subscriptions });
  const stripe = config.stripe ? (options.stripe ?? createStripe({
        secretKey: config.stripe.secretKey,
        priceId: config.stripe.priceId,
        yearlyPriceId: config.stripe.yearlyPriceId ?? null,
        managedPayments: config.stripe.managedPayments === true,
        giftPriceIds: config.stripe.giftPriceIds ?? {},
        lifetimePriceId: config.stripe.lifetimePriceId ?? null,
        brandingPriceIds: { month: config.stripe.brandingPriceId ?? null, year: config.stripe.brandingYearlyPriceId ?? null, lifetime: config.stripe.brandingLifetimePriceId ?? null },
        aiPriceIds: config.stripe.aiPriceIds ?? {},
      })) : null;
  // The launch offer: on while its coupon is set and its last day hasn't passed.
  const launchOn = () => Boolean(stripe && config.stripe?.launchCoupon && config.launchEndsAt && Date.now() < config.launchEndsAt);
  // Whether the person gets the launch offer: they've never paid for Pro.
  const launchFor = (userId) => launchOn() && subscriptions.firstPaidAt(userId) === null;
  // A free trial on the card (STRIPE_CARD_TRIAL=on): once per person, for
  // their first subscription. A trial that was started counts as that first
  // one, so cancelling and subscribing again doesn't give another.
  const cardTrialOn = Boolean(stripe && config.stripe?.cardTrial);
  const cardTrialFor = (userId) => cardTrialOn && subscriptions.firstPaidAt(userId) === null;
  // Early supporters: their first paid subscription started before the launch offer ended.
  const earlySupporter = (userId) => {
    const first = subscriptions.firstPaidAt(userId);
    return Boolean(config.launchEndsAt && first !== null && first < config.launchEndsAt);
  };
  // A referral's free month as a credit on the referrer's next card invoice,
  // when they pay by card; false sends a month of Pro instead.
  async function referralCredit(referrerId) {
    const paying = subscriptions.forUser(referrerId).find((entry) => entry.provider === "stripe" && entry.active && !entry.cancels && entry.period !== LIFETIME);
    const customerId = paying ? subscriptions.customerOf(referrerId) : null;
    if (!customerId || typeof stripe?.credit !== "function") {
      return false;
    }
    const monthly = paying.period === "month" && Number.isInteger(paying.amount) ? { amount: paying.amount, currency: paying.currency ?? "usd" } : PRO_PRICES.month;
    await stripe.credit({ customerId, amount: monthly.amount, currency: monthly.currency, description: "Rabble Pro: a free month for a referral. Thank you!" });
    return true;
  }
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

  // Every plan Checkout sells, { pro: { month, year, lifetime }, branding: ... }
  // with each one's price: Stripe's own when the key may read it, else
  // PLAN_PRICES. A visitor (`all`) sees every plan there is, to know what it
  // costs before card payments are set up.
  let planCache = null;
  async function planPrices({ all = false } = {}) {
    const sells = (period, tier) => (stripe ? (typeof stripe.sells !== "function" ? tier === Tier.PRO && period !== LIFETIME : stripe.sells(period, tier)) : false);
    if (stripe && (!planCache || Date.now() - planCache.at > PRICES_MS)) {
      const read = {};
      for (const tier of TIERS) {
        read[tier] = typeof stripe.prices === "function" ? await stripe.prices(tier).catch(() => ({})) : {};
      }
      planCache = { at: Date.now(), read };
    }
    const anySold = TIERS.some((tier) => BUY_PERIODS.some((period) => sells(period, tier)));
    const result = {};
    for (const tier of TIERS) {
      const periods = BUY_PERIODS.filter((period) => sells(period, tier) || (all && !anySold));
      if (periods.length > 0) {
        result[tier] = Object.fromEntries(periods.map((period) => [period, planCache?.read?.[tier]?.[period] ?? PLAN_PRICES[tier][period]]));
      }
    }
    return result;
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

  // A server the person is a member of and was sent to back (/pro?back=<id>,
  // from /pro in Discord): its name, plan and whether they may put Pro on it.
  // null when they aren't in it or the bot isn't.
  function backTarget(guildId, byId, botGuilds, userId) {
    const guild = DISCORD_ID.test(String(guildId ?? "")) ? byId.get(guildId) : undefined;
    if (!guild || !botGuilds.has(guild.id)) {
      return null;
    }
    const plan = plans.get(guild.id);
    return {
      guildId: guild.id,
      name: guild.name,
      icon: guild.icon ?? null,
      manage: Boolean(guild.manage),
      allowed: Boolean(guild.manage) || backingAllowed(guild.id),
      plan: plan.plan === "pro" ? (plan.source === "trial" ? "trial" : "pro") : "free",
      fromYou: plan.subscriber === userId,
    };
  }

  async function proState(session, backId = null) {
    await Promise.all([syncDiscord(session.userId), fillIn(session.userId)]);
    const guilds = await knownGuilds(session).catch(() => []);
    const byId = new Map(guilds.map((guild) => [guild.id, guild]));
    const botGuilds = await discord.botGuildIds().catch(() => new Set());
    return {
      back: backId ? backTarget(backId, byId, botGuilds, session.userId) : null,
      buy: {
        discord: storeUrl,
        card: Boolean(stripe),
        yearly: Boolean(stripe?.sells(BillingPeriod.YEAR)),
        gifts: Object.values(BillingPeriod).filter((period) => Boolean(stripe?.sellsGift?.(period))),
        // Days free before the card is charged, when this person's first subscription starts with a trial.
        cardTrialDays: cardTrialFor(session.userId) ? TRIAL_DAYS : null,
      },
      // The launch offer, when it's on and this person can still get it.
      launch: launchFor(session.userId) ? { endsAt: config.launchEndsAt } : null,
      earlySupporter: earlySupporter(session.userId),
      gifts: gifts.boughtBy(session.userId).map((gift) => ({ code: gift.code, period: gift.period, createdAt: gift.createdAt, redeemed: Boolean(gift.redeemedBy), redeemedAt: gift.redeemedAt })),
      referral: { code: referrals.codeFor(session.userId), link: `${config.url}/pro?ref=${referrals.codeFor(session.userId)}`, ...referrals.counts(session.userId) },
      prices: await prices(),
      plans: await planPrices(),
      trialDays: TRIAL_DAYS,
      perSubscription: SERVERS_PER_SUBSCRIPTION,
      servers: subscriptions.servers(session.userId),
      // How many of those servers also get custom branding (the first picked).
      brandingServers: subscriptions.brandingServers(session.userId),
      billingPortal: Boolean(stripe && subscriptions.customerOf(session.userId)),
      subscriptions: subscriptions.forUser(session.userId).map((entry) => ({
        provider: entry.provider,
        tier: entry.tier,
        startsAt: entry.startsAt,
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
        // In its free trial on the card: the first payment is at renewsAt.
        trial: entry.active && entry.providerStatus === "trialing",
        createdAt: entry.createdAt,
      })),
      picks: subscriptions.picks(session.userId).map((pick) => {
        const guild = byId.get(pick.guildId);
        return { guildId: pick.guildId, name: guild?.name ?? null, icon: guild?.icon ?? null, counted: pick.counted, branding: pick.counted && pick.branding, botPresent: botGuilds.has(pick.guildId) };
      }),
    };
  }

  // What a visitor's Pro page shows: the prices and how Pro is sold. Nothing
  // here is about a person, so it needs no login.
  app.get("/api/public/pro", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (request, reply) => {
    const shown = await prices();
    return reply.header("Cache-Control", "public, max-age=300").send({
      visitor: true,
      buy: { discord: null, card: Boolean(stripe), yearly: Boolean(stripe?.sells(BillingPeriod.YEAR)), gifts: [], cardTrialDays: cardTrialOn ? TRIAL_DAYS : null },
      launch: launchOn() ? { endsAt: config.launchEndsAt } : null,
      // Without a way to pay yet, the page still says what Pro will cost.
      prices: Object.keys(shown).length > 0 ? shown : PRO_PRICES,
      plans: await planPrices({ all: true }),
      brandingServers: 0,
      trialDays: TRIAL_DAYS,
      perSubscription: SERVERS_PER_SUBSCRIPTION,
      servers: 0,
      billingPortal: false,
      subscriptions: [],
      picks: [],
    });
  });

  app.get("/api/pro", async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) {
      return reply;
    }
    const back = typeof request.query?.back === "string" ? request.query.back : null;
    return withDiscordLogin(session, reply, () => proState(session, back));
  });

  // Managers put their Pro on the server as before. A member who doesn't
  // manage it may too (member backing), while the bot is there and its
  // managers haven't turned that off: it's their own subscription, and it
  // only ever adds Pro.
  app.post("/api/guilds/:id/pro", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) {
      return reply;
    }
    const guildId = request.params.id;
    if (!DISCORD_ID.test(guildId)) {
      return reply.code(404).send({ error: "not-found" });
    }
    const guilds = await withDiscordLogin(session, reply, () => knownGuilds(session));
    if (reply.sent) {
      return reply;
    }
    const guild = guilds.find((entry) => entry.id === guildId);
    if (!guild || !(await discord.botGuildIds()).has(guildId)) {
      return reply.code(404).send({ error: "not-found" });
    }
    const manager = Boolean(guild.manage);
    if (!manager && !backingAllowed(guildId)) {
      return reply.code(403).send({ error: "backing-off", ...apiMessage("proBackingOff") });
    }
    await syncDiscord(session.userId);
    try {
      subscriptions.pick(session.userId, guildId);
    } catch (error) {
      if (error instanceof ProServerRefused) {
        return reply.code(409).send({ error: error.reason, ...apiMessage(subscriptions.servers(session.userId) > 0 ? "proServersFull" : "proNoSubscription") });
      }
      throw error;
    }
    logger.info("Pro put on a server", { guildId, userId: session.userId, member: !manager });
    await logAction(guildId, session, manager ? "**Pro added** with their subscription" : "**Pro added** by a member, with their own subscription (member backing)", []);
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
    const tier = request.body?.tier ?? Tier.PRO;
    if (!BUY_PERIODS.includes(period) || !TIERS.includes(tier) || !stripe.sells(period, tier)) {
      return reply.code(400).send({ error: "bad-period" });
    }
    if (period === LIFETIME) {
      try {
        const url = await stripe.lifetimeCheckout({
          tier,
          userId: session.userId,
          successUrl: `${config.url}/pro?paid=1`,
          cancelUrl: `${config.url}/pro`,
          customerId: subscriptions.customerOf(session.userId),
        });
        return { url };
      } catch (error) {
        logger.error("Couldn't open Stripe Checkout for a lifetime plan", { userId: session.userId, error });
        return reply.code(502).send({ error: "stripe", ...apiMessage("proStripeDown") });
      }
    }
    // A referral only counts for someone who never paid for Pro, and never for yourself.
    const ref = typeof request.body?.ref === "string" ? cleanReferralCode(request.body.ref) : null;
    const referrer = ref ? referrals.referrerFor(ref, session.userId) : null;
    try {
      const url = await stripe.checkout({
        period,
        tier,
        userId: session.userId,
        successUrl: `${config.url}/pro?paid=1`,
        cancelUrl: `${config.url}/pro`,
        customerId: subscriptions.customerOf(session.userId),
        coupon: period === BillingPeriod.MONTH && tier === Tier.PRO && launchFor(session.userId) ? config.stripe.launchCoupon : null,
        referrer,
        trialDays: cardTrialFor(session.userId) ? TRIAL_DAYS : null,
      });
      return { url };
    } catch (error) {
      logger.error("Couldn't open Stripe Checkout", { userId: session.userId, error });
      return reply.code(502).send({ error: "stripe", ...apiMessage("proStripeDown") });
    }
  });

  app.post("/api/pro/gift-checkout", stripeLimit, async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) {
      return reply;
    }
    const period = request.body?.period ?? BillingPeriod.MONTH;
    if (!stripe || !Object.values(BillingPeriod).includes(period) || !stripe.sellsGift?.(period)) {
      return reply.code(400).send({ error: "no-gift", ...apiMessage("proNoGift") });
    }
    try {
      const url = await stripe.giftCheckout({
        period,
        userId: session.userId,
        successUrl: `${config.url}/pro?gift=paid`,
        cancelUrl: `${config.url}/pro`,
        customerId: subscriptions.customerOf(session.userId),
      });
      return { url };
    } catch (error) {
      logger.error("Couldn't open Stripe Checkout for a gift", { userId: session.userId, error });
      return reply.code(502).send({ error: "stripe", ...apiMessage("proStripeDown") });
    }
  });

  // Guessing codes is pointless (59 random bits), but slow it down anyway.
  app.post("/api/pro/redeem", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) {
      return reply;
    }
    try {
      const { gift } = gifts.redeem(request.body?.code, session.userId);
      logger.info("Gift code redeemed", { userId: session.userId, buyerId: gift.buyerId, period: gift.period });
    } catch (error) {
      if (error instanceof GiftRefused) {
        return reply.code(error.reason === "used" ? 409 : 404).send({ error: error.reason, ...apiMessage(error.reason === "used" ? "giftUsed" : "giftNotFound") });
      }
      throw error;
    }
    return withDiscordLogin(session, reply, () => proState(session));
  });

  const applicationJson = (entry) => (entry ? { kind: entry.kind, status: entry.status, createdAt: entry.createdAt, decidedAt: entry.decidedAt } : null);

  app.get("/api/guilds/:id/pro-application", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    return { application: applicationJson(applications.latest(access.guildId)), kinds: APPLICATION_KINDS, minAbout: MIN_ABOUT, maxAbout: MAX_ABOUT };
  });

  app.post("/api/guilds/:id/pro-application", { config: { rateLimit: { max: 3, timeWindow: "1 minute" } } }, async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const { guildId, session } = access;
    try {
      const saved = applications.apply({ guildId, userId: session.userId, kind: request.body?.kind, about: request.body?.about, link: request.body?.link ?? null });
      logger.info("Free Pro requested", { guildId, userId: session.userId, kind: saved.kind });
      await logAction(guildId, session, "**Asked for free Pro** (free Pro program)", []);
      return { application: applicationJson(saved) };
    } catch (error) {
      if (error instanceof ApplicationRefused) {
        const values = { min: MIN_ABOUT, max: MAX_ABOUT };
        return reply.code(error.reason === "pending" ? 409 : 400).send({ error: error.reason, ...apiMessage(`proApplication_${error.reason.replace("-", "_")}`, values) });
      }
      throw error;
    }
  });

  // AI credits (ai/credits.js): what a server has, and what can be bought.
  // `sold` is false for a plan or top-up this bot has no Stripe price for.
  // The person's Stripe customer: from a Pro subscription, else an AI plan.
  const customerOf = (userId) => subscriptions.customerOf(userId) ?? aiCredits?.customerOf(userId) ?? null;
  const aiSells = (kind, id) => Boolean(stripe?.sellsAi?.(kind, id));
  const aiShop = () => ({
    tiers: AI_TIERS.map((tier) => ({ ...tier, sold: aiSells(AiPackKind.TIER, tier.id) })),
    topups: AI_TOPUPS.map((pack) => ({ ...pack, sold: aiSells(AiPackKind.TOPUP, pack.id) })),
    free: FREE_AI_CREDITS,
    pro: PRO_AI_CREDITS,
  });
  const aiClosed = (reply) => {
    if (aiOpen && aiCredits) {
      return false;
    }
    reply.code(404).send({ error: "coming-soon", ...apiMessage("aiComingSoon") });
    return true;
  };

  app.get("/api/guilds/:id/ai/credits", async (request, reply) => {
    if (aiClosed(reply)) {
      return reply;
    }
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const userId = access.session?.userId ?? null;
    const balance = aiCredits.balance(access.guildId);
    return {
      ...balance,
      // Whose plan each one is stays private: only "yours or not".
      plans: balance.plans.map(({ userId: owner, ...plan }) => ({ ...plan, mine: owner === userId })),
      // The reader's own AI plans on other servers, which they can move here.
      elsewhere: userId
        ? aiCredits
            .addonsOf(userId)
            .filter((addon) => addon.status === "active" && addon.guildId !== access.guildId)
            .map((addon) => ({ externalId: addon.externalId, tier: addon.tier, guildId: addon.guildId, credits: addon.credits, used: Math.min(addon.used, addon.credits) }))
        : [],
      shop: aiShop(),
      billing: Boolean(stripe && userId && customerOf(userId)),
    };
  });

  app.post("/api/guilds/:id/ai/checkout", stripeLimit, async (request, reply) => {
    if (aiClosed(reply)) {
      return reply;
    }
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    if (access.devView || !access.session?.userId) {
      return reply.code(403).send({ error: "read-only" });
    }
    const kind = request.body?.kind;
    const id = request.body?.id;
    if (!aiPack(kind, id)) {
      return reply.code(400).send({ error: "bad-pack" });
    }
    if (!aiSells(kind, id)) {
      return reply.code(404).send({ error: "no-card", ...apiMessage("proNoCard") });
    }
    const userId = access.session.userId;
    const back = `${config.url}/g/${access.guildId}/ai`;
    try {
      const url = await stripe.aiCheckout({ userId, guildId: access.guildId, kind, id, successUrl: `${back}?credits=1`, cancelUrl: back, customerId: customerOf(userId) });
      return { url };
    } catch (error) {
      logger.error("Couldn't open Stripe Checkout for AI credits", { userId, guildId: access.guildId, kind, id, error });
      return reply.code(502).send({ error: "stripe", ...apiMessage("proStripeDown") });
    }
  });

  // Moves one of the reader's own AI plans to this server. What's used of
  // its month moves with it.
  app.post("/api/guilds/:id/ai/plans/:plan/move", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    if (aiClosed(reply)) {
      return reply;
    }
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    if (access.devView || !access.session?.userId) {
      return reply.code(403).send({ error: "read-only" });
    }
    const addon = aiCredits.addon(request.params.plan);
    if (!addon || addon.userId !== access.session.userId || addon.status !== "active") {
      return reply.code(404).send({ error: "not-found" });
    }
    const from = addon.guildId;
    aiCredits.moveAddon(addon.externalId, access.session.userId, access.guildId);
    if (from !== access.guildId) {
      await logAction(access.guildId, access.session, `**AI plan moved here** (${addon.tier})`, []);
    }
    return { moved: true };
  });

  app.post("/api/pro/portal", stripeLimit, async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) {
      return reply;
    }
    const customerId = stripe ? customerOf(session.userId) : null;
    if (!customerId) {
      return reply.code(404).send({ error: "no-billing", ...apiMessage("proNoBilling") });
    }
    try {
      return { url: await stripe.portal({ customerId, returnUrl: `${config.url}/account` }) };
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
        const onReward = ({ kind }) => logger.info("Referral rewarded", { kind });
        const onAi = (details) => logger.info("AI credits by card changed", { ...details, event: event.type });
        const saved = await handleStripeEvent(event, { stripe, subscriptions, gifts, referrals, aiCredits, credit: referralCredit, onRisk, onReward, onAi });
        if (saved) {
          logger.info("Pro subscription by card changed", { userId: saved.userId, status: saved.status, tier: saved.tier, period: saved.period, event: event.type });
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
