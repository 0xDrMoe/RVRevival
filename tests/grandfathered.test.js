// Migration 86 (3.63.0): a subscription covers two servers and some free
// limits went down, and neither takes anything from who was already here.
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { LEGACY_PLAN, limitOf, limitPlanOf, Plan, PlanStore, usePlanStore } from "../src/plans/plans.js";
import { Provider, SERVERS_PER_SUBSCRIPTION, SubscriptionStore } from "../src/plans/subscriptions.js";
import { stripeSubscription } from "../src/plans/stripe.js";
import { closeDatabase, openDatabase, SCHEMA_VERSION } from "../src/storage/database.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const USER = "200000000000000001";
const guild = (n) => `30000000000000${String(n).padStart(4, "0")}`;
const list = (count) => JSON.stringify(Array.from({ length: count }, (_, index) => ({ name: `n${index}` })));

let dir;
afterEach(() => {
  usePlanStore(null);
  if (dir) {
    rmSync(dir, { recursive: true, force: true });
    dir = null;
  }
});

// A database as it was just before migration 86, filled by `fill`, then upgraded.
function upgraded(fill) {
  dir = mkdtempSync(join(tmpdir(), "rabble-legacy-"));
  const file = join(dir, "bot.db");
  closeDatabase(openDatabase(file));
  const raw = new DatabaseSync(file);
  raw.exec("DROP TABLE legacy_guilds; ALTER TABLE subscriptions DROP COLUMN legacy_servers; PRAGMA user_version = 85;");
  fill(raw);
  raw.close();
  return openDatabase(file);
}

describe("grandfathered servers and subscriptions", () => {
  it("is the migration this test was written for", () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(86);
  });

  it("grandfathers every server that has more than a new free limit, and only those", () => {
    const setting = (raw, guildId, key, value) => raw.prepare("INSERT INTO guild_settings (guild_id, key, value) VALUES (?, ?, ?)").run(guildId, key, value);
    const db = upgraded((raw) => {
      setting(raw, guild(1), "tags", list(16));
      setting(raw, guild(2), "tags", list(15));
      setting(raw, guild(3), "autoResponders", list(11));
      setting(raw, guild(4), "rolePanels", list(4));
      // The first ticket panel is saved apart: two more make three.
      setting(raw, guild(5), "ticketPanels", list(2));
      setting(raw, guild(6), "ticketPanels", list(1));
      setting(raw, guild(7), "leveling", JSON.stringify({ enabled: true, rewards: Array.from({ length: 6 }, (_, level) => ({ level: level + 1, roleId: "1" })) }));
      setting(raw, guild(8), "leveling", JSON.stringify({ enabled: true }));
      setting(raw, guild(9), "statsCounters", list(3));
      // A value that isn't a list is passed over.
      setting(raw, guild(10), "tags", JSON.stringify({ not: "a list" }));
      const feed = raw.prepare("INSERT INTO feeds (guild_id, kind, source, url, name, channel_id, created_by, created_at) VALUES (?, 'rss', ?, ?, 'Feed', '1', '2', 1)");
      for (let index = 0; index < 4; index += 1) {
        feed.run(guild(11), `https://example.com/${index}`, `https://example.com/${index}`);
      }
      feed.run(guild(12), "https://example.com/only", "https://example.com/only");
    });
    const rows = db.prepare("SELECT guild_id, reason FROM legacy_guilds ORDER BY guild_id").all();
    expect(rows.map((row) => [row.guild_id, row.reason])).toEqual([
      [guild(1), "tags"],
      [guild(3), "autoResponders"],
      [guild(4), "rolePanels"],
      [guild(5), "ticketPanels"],
      [guild(7), "levelRewards"],
      [guild(9), "statCounters"],
      [guild(11), "feeds"],
    ]);

    const plans = new PlanStore(db);
    usePlanStore(plans);
    expect(plans.legacy(guild(1))).toBe(true);
    expect(plans.legacy(guild(2))).toBe(false);
    // Grandfathered for one limit keeps every earlier free limit.
    expect(limitPlanOf(guild(1))).toBe(LEGACY_PLAN);
    expect(limitOf(guild(1), "feeds")).toBe(10);
    expect(limitOf(guild(2), "feeds")).toBe(10);
    // With Pro it has Pro's limits; when Pro ends it is grandfathered again.
    plans.grant(guild(1), Plan.PRO);
    expect(limitOf(guild(1), "feeds")).toBe(50);
    plans.grant(guild(1), Plan.FREE);
    expect(limitOf(guild(1), "feeds")).toBe(10);
    closeDatabase(db);
  });

  it("keeps three servers on a subscription from before, and gives two to a new one", () => {
    const db = upgraded((raw) => {
      raw
        .prepare("INSERT INTO subscriptions (provider, external_id, user_id, status, servers, created_at, updated_at) VALUES ('stripe', 'sub_old', ?, 'active', 3, 1, 1)")
        .run(USER);
    });
    const subscriptions = new SubscriptionStore(db);
    expect(SERVERS_PER_SUBSCRIPTION).toBe(2);
    expect(subscriptions.servers(USER)).toBe(3);
    // Stripe says it renewed: what it's saved as now would be two servers.
    const renewed = stripeSubscription({ id: "sub_old", status: "active", metadata: { user_id: USER }, items: { data: [{ quantity: 1 }] } });
    expect(renewed.servers).toBe(2);
    expect(subscriptions.save(renewed).servers).toBe(3);
    // A new subscription covers two.
    expect(subscriptions.save({ provider: Provider.STRIPE, externalId: "sub_new", userId: USER, status: "active" }).servers).toBe(2);
    expect(subscriptions.servers(USER)).toBe(5);
    closeDatabase(db);
  });
});
