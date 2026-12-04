// Pro bought in Discord: an app subscription (a user subscription SKU, so it
// belongs to the person, not to one server). Discord tells the bot with
// entitlement events, and both the bot and the dashboard can ask for a
// person's entitlements. Each one is saved as a subscription
// (subscriptions.js, provider "discord").
//
// An entitlement is active while it isn't deleted and its ends_at (set when
// the person cancels, at the end of the paid month) hasn't passed. Test
// entitlements from the Developer Portal have no dates and count as active.
//
// Set DISCORD_PRO_SKU_ID in .env to the subscription SKU's ID (Developer
// Portal > your app > Monetization > Manage SKUs). Without it, nothing here runs.

import { Provider, SERVERS_PER_SUBSCRIPTION, SubscriptionStatus } from "./subscriptions.js";

const SNOWFLAKE = /^\d{17,20}$/;
// Discord answers at most this many entitlements a page.
const PAGE_SIZE = 100;
// Stop paging after this many pages (100,000 entitlements) rather than loop forever.
const MAX_PAGES = 1000;

// Where people buy the SKU: Discord's store page for the app.
export const discordStoreUrl = (applicationId, skuId) => `https://discord.com/application-directory/${applicationId}/store/${skuId}`;

const time = (value) => {
  if (value === null || value === undefined) {
    return null;
  }
  const parsed = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
};

// Discord's entitlement (REST JSON, or a discord.js Entitlement) as what to
// save, or null when it isn't the Pro SKU or has no buyer.
export function entitlementSubscription(entitlement, skuId, now = Date.now()) {
  if (!entitlement || !skuId) {
    return null;
  }
  const sku = entitlement.sku_id ?? entitlement.skuId;
  const userId = entitlement.user_id ?? entitlement.userId;
  if (String(sku) !== String(skuId) || !SNOWFLAKE.test(String(userId ?? ""))) {
    return null;
  }
  const endsAt = time(entitlement.ends_at ?? entitlement.endsTimestamp ?? entitlement.endsAt);
  const ended = entitlement.deleted === true || (endsAt !== null && endsAt <= now);
  return {
    provider: Provider.DISCORD,
    externalId: String(entitlement.id),
    userId: String(userId),
    status: ended ? SubscriptionStatus.ENDED : SubscriptionStatus.ACTIVE,
    servers: SERVERS_PER_SUBSCRIPTION,
    endsAt,
    guildId: entitlement.guild_id ?? entitlement.guildId ?? null,
  };
}

// Saves one entitlement (from an event or a list). A server it was bought
// for (a guild_id) gets the buyer's Pro when they have room. Returns the
// saved subscription, or null when it isn't Pro.
export function saveEntitlement(subscriptions, entitlement, skuId, { now = Date.now(), deleted = false } = {}) {
  const record = entitlementSubscription(deleted ? { ...entitlement, deleted: true } : entitlement, skuId, now);
  if (!record) {
    return null;
  }
  const { guildId, ...subscription } = record;
  const saved = subscriptions.save(subscription);
  if (guildId && saved.status === SubscriptionStatus.ACTIVE) {
    try {
      subscriptions.pick(saved.userId, guildId);
    } catch {
      // No room: they pick on the Pro page.
    }
  }
  return saved;
}

// Reads entitlements for the Pro SKU from Discord, page by page, and saves
// them. `list(query)` asks GET /applications/{id}/entitlements with a
// URLSearchParams. `userId` limits it to one person. Returns how many were saved.
export async function syncEntitlements({ list, subscriptions, skuId, userId = null, now = Date.now }) {
  if (!skuId) {
    return 0;
  }
  let after = null;
  let saved = 0;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query = new URLSearchParams({ sku_ids: String(skuId), limit: String(PAGE_SIZE), exclude_deleted: "false" });
    if (userId) {
      query.set("user_id", String(userId));
    }
    if (after) {
      query.set("after", after);
    }
    const entitlements = await list(query);
    if (!Array.isArray(entitlements) || entitlements.length === 0) {
      break;
    }
    for (const entitlement of entitlements) {
      if (saveEntitlement(subscriptions, entitlement, skuId, { now: now() })) {
        saved += 1;
      }
    }
    if (entitlements.length < PAGE_SIZE) {
      break;
    }
    // Pages go by ID; the next page starts after the highest one here.
    after = entitlements.map((entitlement) => BigInt(entitlement.id)).reduce((a, b) => (b > a ? b : a)).toString();
  }
  return saved;
}
