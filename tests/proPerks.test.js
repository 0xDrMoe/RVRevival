import { afterEach, describe, expect, it, vi } from "vitest";
import { ACTIVITY_SHOWN_FREE, ActivityStore } from "../src/dashboard/activityStore.js";
import { AUTO_BACKUP_EVERY, AUTO_BACKUP_KEEP, AutoBackupStore, runDueBackups } from "../src/dashboard/autoBackups.js";
import { CHECK_EVERY_MS, createFeedPoller, PRO_CHECK_EVERY_MS } from "../src/feeds/feedPoller.js";
import { FeedStore } from "../src/feeds/feedStore.js";
import { Plan, PlanStore, usePlanStore } from "../src/plans/plans.js";
import { MIN_INTERVAL_MS, minIntervalFor, PRO_MIN_INTERVAL_MS } from "../src/scheduled/scheduler.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";
import { G1, proDashboard } from "./helpers/proDashboard.js";

const PRO_GUILD = "900000000000000011";
const FREE_GUILD = "900000000000000012";
const CHANNEL_ID = "800000000000000001";

afterEach(() => usePlanStore(null));

describe("longer dashboard history", () => {
  it("keeps everything but shows free servers only the newest entries", () => {
    const activity = new ActivityStore();
    for (let index = 0; index < ACTIVITY_SHOWN_FREE + 3; index += 1) {
      activity.add({ guildId: "1", userId: "9", userName: "Moe", summary: `change ${index}` });
    }
    const free = activity.page("1", { limit: 1000, shown: ACTIVITY_SHOWN_FREE });
    expect(free.entries).toHaveLength(ACTIVITY_SHOWN_FREE);
    expect(free.entries.at(-1).summary).toBe("change 3");
    expect(free.capped).toBe(true);
    const pro = activity.page("1", { limit: 1000 });
    expect(pro.entries).toHaveLength(ACTIVITY_SHOWN_FREE + 3);
    expect(pro.capped).toBe(false);
    // Paging back stops at the same place.
    const firstPage = activity.page("1", { limit: ACTIVITY_SHOWN_FREE - 1, shown: ACTIVITY_SHOWN_FREE });
    const lastPage = activity.page("1", { before: firstPage.next, limit: 10, shown: ACTIVITY_SHOWN_FREE });
    expect(lastPage.entries.map((entry) => entry.summary)).toEqual(["change 3"]);
    expect(lastPage).toMatchObject({ next: null, capped: true });
  });
});

describe("AI on Pro", () => {
  it("is counted in AI credits, not as a plan limit", async () => {
    const { PLAN_LIMITS } = await import("../src/dashboard/public/planLimits.js");
    const { PRO_AI_CREDITS } = await import("../src/dashboard/public/aiCredits.js");
    expect(PLAN_LIMITS.aiRequests).toBeUndefined();
    expect(PRO_AI_CREDITS).toBe(100);
  });
});

describe("faster checks and repeats on Pro", () => {
  it("lets Pro servers repeat every 15 minutes", () => {
    const db = openDatabase();
    try {
      const plans = new PlanStore(db);
      usePlanStore(plans);
      plans.grant(PRO_GUILD, Plan.PRO);
      expect(minIntervalFor(PRO_GUILD)).toBe(PRO_MIN_INTERVAL_MS);
      expect(minIntervalFor(FREE_GUILD)).toBe(MIN_INTERVAL_MS);
    } finally {
      closeDatabase(db);
    }
  });

  it("checks Pro servers' feeds every 2 minutes, others every 10", async () => {
    let time = 0;
    const store = new FeedStore();
    const base = { kind: "rss", name: "News", channelId: CHANNEL_ID, createdBy: "1", createdAt: 0 };
    store.add({ ...base, guildId: PRO_GUILD, source: "https://example.com/pro", url: "https://example.com/pro" });
    store.add({ ...base, guildId: FREE_GUILD, source: "https://example.com/free", url: "https://example.com/free" });
    const channel = { isTextBased: () => true, send: vi.fn(async () => {}) };
    const guild = (id) => ({ id, preferredLocale: "en-US", channels: { cache: new Map([[CHANNEL_ID, channel]]) } });
    const client = { guilds: { cache: new Map([PRO_GUILD, FREE_GUILD].map((id) => [id, guild(id)])) } };
    const fetchFeed = vi.fn(async () => ({ title: "x", items: [] }));
    const poller = createFeedPoller({ client, store, logger: fakeLogger(), fetchFeed, now: () => time, proGuildIds: () => new Set([PRO_GUILD]) });

    time = PRO_CHECK_EVERY_MS;
    await poller.tick();
    expect(fetchFeed.mock.calls.map(([url]) => url)).toEqual(["https://example.com/pro"]);

    time = CHECK_EVERY_MS;
    await poller.tick();
    expect(fetchFeed.mock.calls.map(([url]) => url).sort()).toEqual(["https://example.com/free", "https://example.com/pro", "https://example.com/pro"]);
  });
});

describe("automatic backups", () => {
  it("backs up Pro servers on their schedule, keeps the newest, and skips unchanged ones", async () => {
    const db = openDatabase();
    try {
      let time = 1_000_000;
      const store = new AutoBackupStore(db, { now: () => time });
      const guildSettings = new GuildSettings(db);
      const plans = { [PRO_GUILD]: Plan.PRO, [FREE_GUILD]: Plan.FREE };
      const planOf = (id) => plans[id] ?? Plan.FREE;
      const run = () => runDueBackups({ store, guildSettings, planOf, secret: "s".repeat(40), now: time });
      store.setSchedule(PRO_GUILD, "daily");
      store.setSchedule(FREE_GUILD, "daily");
      expect(() => store.setSchedule(PRO_GUILD, "hourly")).toThrow(/daily or weekly/);

      await guildSettings.set(PRO_GUILD, Setting.STARBOARD, { channelId: CHANNEL_ID, threshold: 3, emoji: "⭐" });
      expect(await run()).toBe(1);
      expect(store.list(PRO_GUILD)).toHaveLength(1);
      // A free server's schedule waits until it has Pro.
      expect(store.list(FREE_GUILD)).toHaveLength(0);
      // Not due again yet.
      time += 60 * 60 * 1000;
      expect(await run()).toBe(0);
      // Due, but nothing changed.
      time += AUTO_BACKUP_EVERY.daily;
      expect(await run()).toBe(0);
      expect(store.schedule(PRO_GUILD).lastRunAt).toBe(time);

      for (let index = 0; index < AUTO_BACKUP_KEEP + 2; index += 1) {
        await guildSettings.set(PRO_GUILD, Setting.STARBOARD, { channelId: CHANNEL_ID, threshold: index + 4, emoji: "⭐" });
        time += AUTO_BACKUP_EVERY.daily;
        expect(await run()).toBe(1);
      }
      const kept = store.list(PRO_GUILD);
      expect(kept).toHaveLength(AUTO_BACKUP_KEEP);
      expect(store.get(PRO_GUILD, kept[0].id).backup.settings).toEqual(expect.objectContaining({}));
      expect(store.get(FREE_GUILD, kept[0].id)).toBeNull();
    } finally {
      closeDatabase(db);
    }
  });

  it("turns on for Pro only and restores a saved backup with one click", async () => {
    const dash = await proDashboard();
    try {
      const cookies = await dash.login();
      const { send } = dash;
      expect((await send(cookies, "GET", `/api/guilds/${G1}/backup/auto`)).json()).toEqual({ schedule: null, backups: [], keep: AUTO_BACKUP_KEEP, pro: false });
      const refused = await send(cookies, "PUT", `/api/guilds/${G1}/backup/auto`, { every: "daily" });
      expect(refused.statusCode).toBe(403);
      expect(refused.json()).toMatchObject({ key: "api_proOnly" });

      new PlanStore(dash.db).grant(G1, Plan.PRO);
      expect((await send(cookies, "PUT", `/api/guilds/${G1}/backup/auto`, { every: "hourly" })).statusCode).toBe(400);
      await dash.guildSettings.set(G1, Setting.STARBOARD, { channelId: CHANNEL_ID, threshold: 3, emoji: "⭐" });
      const on = (await send(cookies, "PUT", `/api/guilds/${G1}/backup/auto`, { every: "weekly" })).json();
      expect(on.schedule).toMatchObject({ every: "weekly" });
      expect(on.backups).toHaveLength(1);
      const id = on.backups[0].id;

      const file = await send(cookies, "GET", `/api/guilds/${G1}/backup/auto/${id}`);
      expect(file.statusCode).toBe(200);
      expect(file.json().settings).toHaveProperty(Setting.STARBOARD);

      await dash.guildSettings.clear(G1, Setting.STARBOARD);
      const review = (await send(cookies, "POST", `/api/guilds/${G1}/backup/auto/${id}/restore`, { dryRun: true })).json();
      expect(review).toMatchObject({ dryRun: true, changes: [expect.objectContaining({ setting: Setting.STARBOARD })] });
      expect(dash.guildSettings.get(G1, Setting.STARBOARD)).toBeUndefined();
      const restored = (await send(cookies, "POST", `/api/guilds/${G1}/backup/auto/${id}/restore`, { dryRun: false })).json();
      expect(restored).toMatchObject({ dryRun: false, changes: [expect.objectContaining({ setting: Setting.STARBOARD })] });
      expect(dash.guildSettings.get(G1, Setting.STARBOARD)).toMatchObject({ channelId: CHANNEL_ID });
      expect((await send(cookies, "POST", `/api/guilds/${G1}/backup/auto/99999/restore`, {})).statusCode).toBe(404);

      // Off works without Pro, and the saved backups stay.
      new PlanStore(dash.db).grant(G1, Plan.FREE);
      const off = (await send(cookies, "PUT", `/api/guilds/${G1}/backup/auto`, { every: null })).json();
      expect(off).toMatchObject({ schedule: null, pro: false });
      expect(off.backups).toHaveLength(1);
    } finally {
      await dash.app.close();
      closeDatabase(dash.db);
    }
  });
});
