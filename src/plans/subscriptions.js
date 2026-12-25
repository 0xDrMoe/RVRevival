// Pro subscriptions: one person pays, and puts Pro on a few servers of their
// choice. Bought two ways, each one a row in `subscriptions`:
//   - in Discord, as an app subscription (provider "discord", see
//     discordEntitlements.js), and
//   - with a card on the dashboard, through Stripe (provider "stripe", see
//     stripe.js).
// Each subscription gives SERVERS_PER_SUBSCRIPTION servers. The person picks
// them on the dashboard's Pro page (table pro_servers). When they have fewer
// servers than they picked (a subscription ended), the ones picked first
// keep Pro, and the others are back on free until they pay again or change
// their picks. Nothing is ever deleted because a subscription ended.
//
// Saved in data/bot.db (migrations 56, 57 and 77). The bot writes Discord's changes, the
// dashboard writes Stripe's and the picks; both read on every check.

// "gift": a gift code someone redeemed (gifts.js). "reward": a free month for
// bringing a new subscriber (referrals.js). Both are time-limited and start
// when the one before them ends (starts_at).
import { LIFETIME, normalizeTier, SERVERS_PER_PLAN, Tier, TIERS } from "../dashboard/public/planLimits.js";

// What a subscription is for: Pro, or Pro with custom branding (planLimits.js).
export { Tier, TIERS, LIFETIME };

export const Provider = Object.freeze({ DISCORD: "discord", STRIPE: "stripe", GIFT: "gift", REWARD: "reward" });
// The providers people pay through.
export const PAID_PROVIDERS = Object.freeze([Provider.DISCORD, Provider.STRIPE]);
const DAY_MS = 24 * 60 * 60 * 1000;
const PERIODS = ["month", "year", LIFETIME];
export const PROVIDERS = Object.freeze(Object.values(Provider));
export const SubscriptionStatus = Object.freeze({ ACTIVE: "active", ENDED: "ended" });
// Three until 3.63.0. A subscription from before then keeps the servers it
// had for as long as it runs (`legacy_servers`, migration 86).
export const SERVERS_PER_SUBSCRIPTION = SERVERS_PER_PLAN;
// Most servers one person can put Pro on, however many subscriptions they have.
export const MAX_PRO_SERVERS = 100;

export class ProServerRefused extends Error {
  name = "ProServerRefused";
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

const SNOWFLAKE = /^\d{17,20}$/;

// "Active now": active, started, and not past its end date.
const ACTIVE = "status = 'active' AND (ends_at IS NULL OR ends_at > :now) AND (starts_at IS NULL OR starts_at <= :now)";
// Each person's picks, numbered by when they were made, against how many
// servers their active subscriptions give. A pick counts while its number fits.
const COUNTED_PICKS = `
  WITH totals AS (
    SELECT user_id, SUM(servers) AS servers, SUM(CASE WHEN tier = 'branding' THEN servers ELSE 0 END) AS branding
    FROM subscriptions WHERE ${ACTIVE} GROUP BY user_id),
  picks AS (SELECT user_id, guild_id, added_at, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY added_at, guild_id) AS n FROM pro_servers)
  SELECT picks.user_id, picks.guild_id, picks.added_at, picks.n <= COALESCE(totals.servers, 0) AS counted,
    picks.n <= COALESCE(totals.branding, 0) AS branding
  FROM picks LEFT JOIN totals ON totals.user_id = picks.user_id`;

const toSubscription = (row) => ({
  id: row.id,
  provider: row.provider,
  externalId: row.external_id,
  userId: row.user_id,
  status: row.status,
  servers: row.servers,
  endsAt: row.ends_at,
  customerId: row.customer_id,
  period: row.period ?? null,
  amount: row.amount ?? null,
  currency: row.currency ?? null,
  renewsAt: row.renews_at ?? null,
  startsAt: row.starts_at ?? null,
  cancels: row.cancels === 1,
  providerStatus: row.provider_status ?? null,
  tier: normalizeTier(row.tier),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export class SubscriptionStore {
  #statements;
  #now;

  constructor(db, { now = Date.now } = {}) {
    this.#now = now;
    this.#statements = {
      upsert: db.prepare(
        `INSERT INTO subscriptions (provider, external_id, user_id, status, servers, ends_at, customer_id, period, amount, currency, renews_at, cancels, provider_status, tier, created_at, updated_at)
         VALUES (:provider, :externalId, :userId, :status, :servers, :endsAt, :customerId, :period, :amount, :currency, :renewsAt, :cancels, :providerStatus, :tier, :at, :at)
         ON CONFLICT (provider, external_id) DO UPDATE SET user_id = excluded.user_id, status = excluded.status,
           servers = MAX(excluded.servers, COALESCE(subscriptions.legacy_servers, 0)),
           ends_at = excluded.ends_at, customer_id = COALESCE(excluded.customer_id, subscriptions.customer_id),
           period = COALESCE(excluded.period, subscriptions.period), amount = COALESCE(excluded.amount, subscriptions.amount),
           currency = COALESCE(excluded.currency, subscriptions.currency), renews_at = excluded.renews_at, cancels = excluded.cancels,
           provider_status = excluded.provider_status, tier = excluded.tier, updated_at = excluded.updated_at`,
      ),
      get: db.prepare("SELECT * FROM subscriptions WHERE provider = ? AND external_id = ?"),
      forUser: db.prepare("SELECT * FROM subscriptions WHERE user_id = ? ORDER BY created_at DESC, id DESC"),
      servers: db.prepare(`SELECT COALESCE(SUM(servers), 0) AS servers FROM subscriptions WHERE user_id = :userId AND ${ACTIVE}`),
      brandingServers: db.prepare(`SELECT COALESCE(SUM(servers), 0) AS servers FROM subscriptions WHERE user_id = :userId AND tier = 'branding' AND ${ACTIVE}`),
      guildBranding: db.prepare(`SELECT 1 FROM (${COUNTED_PICKS}) WHERE guild_id = :guildId AND counted AND branding LIMIT 1`),
      customer: db.prepare("SELECT customer_id FROM subscriptions WHERE user_id = ? AND provider = 'stripe' AND customer_id IS NOT NULL ORDER BY updated_at DESC LIMIT 1"),
      customerUser: db.prepare("SELECT user_id FROM subscriptions WHERE provider = 'stripe' AND customer_id = ? ORDER BY updated_at DESC LIMIT 1"),
      picks: db.prepare(`SELECT * FROM (${COUNTED_PICKS}) WHERE user_id = :userId ORDER BY added_at, guild_id`),
      pickCount: db.prepare("SELECT COUNT(*) AS total FROM pro_servers WHERE user_id = ?"),
      hasPick: db.prepare("SELECT 1 FROM pro_servers WHERE user_id = ? AND guild_id = ?"),
      pick: db.prepare("INSERT INTO pro_servers (user_id, guild_id, added_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING"),
      unpick: db.prepare("DELETE FROM pro_servers WHERE user_id = ? AND guild_id = ?"),
      guildPro: db.prepare(`SELECT user_id FROM (${COUNTED_PICKS}) WHERE guild_id = :guildId AND counted ORDER BY added_at LIMIT 1`),
      proGuilds: db.prepare(`SELECT DISTINCT guild_id FROM (${COUNTED_PICKS}) WHERE counted`),
      activeUsers: db.prepare(`SELECT DISTINCT user_id FROM subscriptions WHERE ${ACTIVE}`),
      timedEnd: db.prepare("SELECT MAX(ends_at) AS ends FROM subscriptions WHERE user_id = ? AND provider IN ('gift', 'reward') AND status = 'active'"),
      timed: db.prepare(
        `INSERT INTO subscriptions (provider, external_id, user_id, status, servers, ends_at, starts_at, created_at, updated_at)
         VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?) ON CONFLICT (provider, external_id) DO NOTHING`,
      ),
      firstPaid: db.prepare("SELECT MIN(created_at) AS first FROM subscriptions WHERE user_id = ? AND provider IN ('discord', 'stripe')"),
    };
  }

  // Saves what a provider says about one subscription. `customerId`,
  // `period`, `amount` and `currency` left out keep the ones saved. `tier`
  // left out is Pro. Returns the saved subscription.
  save({
    provider,
    externalId,
    userId,
    status,
    servers = SERVERS_PER_SUBSCRIPTION,
    endsAt = null,
    customerId = null,
    period = null,
    amount = null,
    currency = null,
    renewsAt = null,
    cancels = false,
    providerStatus = null,
    tier = Tier.PRO,
  }) {
    if (!PROVIDERS.includes(provider) || typeof externalId !== "string" || !externalId || !SNOWFLAKE.test(String(userId))) {
      throw new TypeError("A subscription needs a provider, its ID there and the buyer's Discord user ID.");
    }
    if (!Object.values(SubscriptionStatus).includes(status) || !Number.isInteger(servers) || servers < 1) {
      throw new TypeError("A subscription's status is active or ended, for one server or more.");
    }
    const whole = (value) => (Number.isInteger(value) && value >= 0 ? value : null);
    this.#statements.upsert.run({
      provider,
      externalId,
      userId: String(userId),
      status,
      servers,
      endsAt,
      customerId,
      period: PERIODS.includes(period) ? period : null,
      amount: whole(amount),
      currency: typeof currency === "string" && /^[a-z]{3}$/i.test(currency) ? currency.toLowerCase() : null,
      renewsAt: whole(renewsAt),
      cancels: cancels ? 1 : 0,
      providerStatus: typeof providerStatus === "string" ? providerStatus.slice(0, 32) : null,
      tier: normalizeTier(tier),
      at: this.#now(),
    });
    return toSubscription(this.#statements.get.get(provider, externalId));
  }

  // Gives a person Pro for `days` (a gift or a reward, never charged). It
  // starts when their last gift or reward ends, so two in a row add up instead
  // of overlapping. Does nothing when this one was already given. Returns it.
  grantDays({ provider, externalId, userId, days, servers = SERVERS_PER_SUBSCRIPTION }) {
    if (![Provider.GIFT, Provider.REWARD].includes(provider) || !SNOWFLAKE.test(String(userId)) || !Number.isInteger(days) || days < 1) {
      throw new TypeError("Only a gift or a reward gives days of Pro, to a Discord user.");
    }
    const now = this.#now();
    const user = String(userId);
    const start = Math.max(now, Number(this.#statements.timedEnd.get(user).ends ?? 0));
    this.#statements.timed.run(provider, String(externalId), user, servers, start + days * DAY_MS, start > now ? start : null, now, now);
    return this.get(provider, externalId);
  }

  // Everyone with Pro from a subscription, gift or reward right now.
  activeUserIds() {
    return new Set(this.#statements.activeUsers.all({ now: this.#now() }).map((row) => row.user_id));
  }

  // When the person first paid for Pro (Discord or a card), or null.
  firstPaidAt(userId) {
    return this.#statements.firstPaid.get(String(userId))?.first ?? null;
  }

  get(provider, externalId) {
    const row = this.#statements.get.get(provider, String(externalId));
    return row ? toSubscription(row) : null;
  }

  // A person's subscriptions, newest first, each with `active` (counts now).
  forUser(userId) {
    const now = this.#now();
    return this.#statements.forUser.all(String(userId)).map((row) => ({
      ...toSubscription(row),
      active: row.status === SubscriptionStatus.ACTIVE && (row.ends_at === null || row.ends_at > now) && (row.starts_at === null || row.starts_at === undefined || row.starts_at <= now),
    }));
  }

  // How many servers a person's active subscriptions give.
  servers(userId) {
    return Math.min(Number(this.#statements.servers.get({ userId: String(userId), now: this.#now() }).servers), MAX_PRO_SERVERS);
  }

  // How many of those servers also get custom branding: the ones picked first.
  brandingServers(userId) {
    return Math.min(Number(this.#statements.brandingServers.get({ userId: String(userId), now: this.#now() }).servers), MAX_PRO_SERVERS);
  }

  // The person's Stripe customer, for the billing portal, or null.
  customerOf(userId) {
    return this.#statements.customer.get(String(userId))?.customer_id ?? null;
  }

  // Whose Stripe customer this is, or null.
  userOfCustomer(customerId) {
    return customerId ? (this.#statements.customerUser.get(String(customerId))?.user_id ?? null) : null;
  }

  // The servers a person picked, oldest pick first:
  // [{ guildId, addedAt, counted, branding }].
  picks(userId) {
    return this.#statements.picks.all({ userId: String(userId), now: this.#now() }).map((row) => ({ guildId: row.guild_id, addedAt: row.added_at, counted: Boolean(row.counted), branding: Boolean(row.branding) }));
  }

  // Puts the person's Pro on a server. Refuses ("no-servers") when every
  // server their subscriptions give is taken, and does nothing when it's
  // already picked.
  pick(userId, guildId) {
    const user = String(userId);
    const guild = String(guildId);
    if (!SNOWFLAKE.test(guild)) {
      throw new ProServerRefused("bad-server");
    }
    if (this.#statements.hasPick.get(user, guild)) {
      return this.picks(user);
    }
    const taken = this.picks(user).filter((entry) => entry.counted).length;
    if (taken >= this.servers(user) || Number(this.#statements.pickCount.get(user).total) >= MAX_PRO_SERVERS) {
      throw new ProServerRefused("no-servers");
    }
    this.#statements.pick.run(user, guild, this.#now());
    return this.picks(user);
  }

  // Takes the person's Pro off a server (true when it was on it).
  unpick(userId, guildId) {
    return Number(this.#statements.unpick.run(String(userId), String(guildId)).changes) > 0;
  }

  // Who gives this server Pro right now, or null.
  proFrom(guildId) {
    return this.#statements.guildPro.get({ guildId: String(guildId), now: this.#now() })?.user_id ?? null;
  }

  // Whether someone's custom branding subscription covers this server right now.
  brandingFrom(guildId) {
    return Boolean(this.#statements.guildBranding.get({ guildId: String(guildId), now: this.#now() }));
  }

  // Every server that has Pro from a subscription right now.
  proGuildIds() {
    return new Set(this.#statements.proGuilds.all({ now: this.#now() }).map((row) => row.guild_id));
  }
}
