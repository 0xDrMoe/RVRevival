// Errors counted per message across restarts (logs/errorGroups.js).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALERT_WINDOW_MS, createErrorAlerts, createErrorTracker, ErrorGroupStore, errorWebhookUrl, groupKey, KEEP_DAYS, MAX_ALERTS } from "../src/logs/errorGroups.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";

const NOW = Date.UTC(2026, 11, 10, 12);
const DAY = 24 * 60 * 60 * 1000;
const WEBHOOK = `https://discord.com/api/webhooks/900000000000000001/${"a".repeat(68)}`;

describe("error groups", () => {
  let db;
  let store;
  beforeEach(() => {
    db = openDatabase();
    store = new ErrorGroupStore(db);
  });
  afterEach(() => closeDatabase(db));

  it("names a group by its message with numbers and IDs blanked", () => {
    expect(groupKey("Couldn't post in 800000000000000001 after 3 tries")).toBe("Couldn't post in # after # tries");
    expect(groupKey("Command crashed (ref E-7F3A9C)")).toBe("Command crashed (ref #)");
    expect(groupKey("  spaced \n out  ")).toBe("spaced out");
    expect(groupKey("x".repeat(500))).toHaveLength(200);
  });

  it("counts sightings, and says when a group is new", () => {
    expect(store.add({ source: "bot", message: "Sending a reminder crashed", firstAt: NOW - DAY, lastAt: NOW - DAY })).toBe(true);
    expect(store.add({ source: "bot", message: "Sending a reminder crashed", count: 4, firstAt: NOW, lastAt: NOW })).toBe(false);
    // The same message from the dashboard is its own group.
    expect(store.add({ source: "dashboard", message: "Sending a reminder crashed", firstAt: NOW + 1, lastAt: NOW + 1 })).toBe(true);
    expect(store.list()).toEqual([
      { source: "dashboard", message: "Sending a reminder crashed", count: 1, firstAt: NOW + 1, lastAt: NOW + 1 },
      { source: "bot", message: "Sending a reminder crashed", count: 5, firstAt: NOW - DAY, lastAt: NOW },
    ]);
  });

  it("forgets groups not seen for a month", () => {
    store.add({ source: "bot", message: "old", firstAt: NOW - (KEEP_DAYS + 1) * DAY, lastAt: NOW - (KEEP_DAYS + 1) * DAY });
    store.add({ source: "bot", message: "new", firstAt: NOW, lastAt: NOW });
    expect(store.prune(NOW)).toBe(1);
    expect(store.list().map((group) => group.message)).toEqual(["new"]);
  });

  it("gathers a process's errors and writes them in one go", () => {
    const alert = vi.fn();
    let now = NOW;
    const tracker = createErrorTracker({ store, source: "bot", alert, now: () => now });
    tracker.record("warn", "Rate limited by Discord");
    tracker.record("error", "Couldn't post in 800000000000000001");
    now += 1000;
    tracker.record("error", "Couldn't post in 800000000000000002");
    expect(store.list()).toEqual([]);
    tracker.flush();
    expect(store.list()).toEqual([{ source: "bot", message: "Couldn't post in #", count: 2, firstAt: NOW, lastAt: NOW + 1000 }]);
    expect(alert).toHaveBeenCalledWith("New error in the bot: Couldn't post in #");
    // Seen again later: counted, no second alert.
    tracker.record("error", "Couldn't post in 800000000000000003");
    tracker.flush();
    expect(store.list()[0].count).toBe(3);
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it("never throws when the database is gone", () => {
    const tracker = createErrorTracker({ store, source: "bot" });
    tracker.record("error", "late");
    closeDatabase(db);
    expect(() => tracker.flush()).not.toThrow();
    db = openDatabase();
  });
});

describe("error alerts", () => {
  it("accepts only a Discord webhook address", () => {
    expect(errorWebhookUrl({})).toBeNull();
    expect(errorWebhookUrl({ ERROR_WEBHOOK_URL: ` ${WEBHOOK} ` })).toBe(WEBHOOK);
    expect(() => errorWebhookUrl({ ERROR_WEBHOOK_URL: "https://example.com/hook" })).toThrow(/Discord webhook/);
    expect(() => errorWebhookUrl({ ERROR_WEBHOOK_URL: WEBHOOK.replace("https", "http") })).toThrow();
  });

  it("posts a short note without mentions, a few at most per window", async () => {
    const fetch = vi.fn(async () => ({ ok: true }));
    let now = NOW;
    const alerts = createErrorAlerts({ url: WEBHOOK, fetch, now: () => now });
    expect(await alerts.send("New error in the bot: @everyone boom")).toBe(true);
    const [url, request] = fetch.mock.calls[0];
    expect(url).toBe(WEBHOOK);
    expect(JSON.parse(request.body)).toEqual({ content: "New error in the bot: @everyone boom", allowed_mentions: { parse: [] } });
    for (let n = 1; n < MAX_ALERTS; n += 1) {
      await alerts.send(`error ${n}`);
    }
    expect(await alerts.send("one too many")).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(MAX_ALERTS);
    now += ALERT_WINDOW_MS;
    expect(await alerts.send("later")).toBe(true);
  });

  it("stays quiet when the webhook fails or isn't set", async () => {
    const failing = createErrorAlerts({ url: WEBHOOK, fetch: async () => Promise.reject(new Error("offline")) });
    expect(await failing.send("x")).toBe(false);
    const fetch = vi.fn();
    expect(await createErrorAlerts({ url: null, fetch }).send("x")).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
});
