import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commandCounts, commandsHash, recordRegistration, registrationPayload, syncCommands } from "../src/commands/registration.js";
import { createDepartedGuildCleanup, DepartedGuilds } from "../src/guilds/departedGuilds.js";
import { GuildSettings } from "../src/settings/guildSettings.js";
import { BACKUP_REPORT, BotHealthStore, COMMANDS_REPORT } from "../src/stats/botHealth.js";
import { backupDatabase, backupSettings, createBackupScheduler, listBackups } from "../src/storage/backups.js";
import { openDatabase } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const GUILD_ID = "900000000000000001";
const OTHER_GUILD_ID = "900000000000000002";
const USER_ID = "300000000000000001";
const NOON = Date.parse("2026-12-03T12:00:00Z");

describe("database backups", () => {
  let dir;
  let db;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "rabble-backup-"));
    db = openDatabase(join(dir, "bot.db"));
    db.prepare("INSERT INTO guild_settings (guild_id, key, value) VALUES (?, ?, ?)").run(GUILD_ID, "language", '"en"');
  });

  afterEach(async () => {
    db.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("makes a working copy and keeps only the last days", async () => {
    const backups = join(dir, "backups");
    for (let day = 1; day <= 20; day += 1) {
      await backupDatabase(db, { dir: backups, keepDays: 14, now: NOON - (20 - day) * DAY_MS });
    }
    const kept = await listBackups(backups);
    expect(kept).toHaveLength(14);
    expect(kept[0].day).toBe("2026-12-03");
    expect(kept.at(-1).day).toBe("2026-11-20");
    const copy = new DatabaseSync(kept[0].file, { readOnly: true });
    expect(copy.prepare("SELECT value FROM guild_settings WHERE guild_id = ?").get(GUILD_ID).value).toBe('"en"');
    copy.close();
    // No temporary files are left behind.
    expect((await readdir(backups)).every((name) => name.startsWith("bot-"))).toBe(true);
  });

  it("never keeps a broken copy under a backup's name", async () => {
    const backups = join(dir, "backups");
    const broken = async (_db, file) => writeFile(file, "not a database");
    await expect(backupDatabase(db, { dir: backups, now: NOON, backupImpl: broken })).rejects.toThrow();
    expect(await readdir(backups)).toEqual([]);
  });

  it("backs up once a day and reports to the Developer page", async () => {
    const health = new BotHealthStore(db);
    const logger = fakeLogger();
    let now = NOON;
    const scheduler = createBackupScheduler({ db, health, logger, dir: join(dir, "backups"), keepDays: 3, now: () => now });
    expect(await scheduler.check()).toMatchObject({ day: "2026-12-03" });
    expect(await scheduler.check()).toBeUndefined();
    now += DAY_MS;
    expect(await scheduler.check()).toMatchObject({ day: "2026-12-04" });
    expect(health.readHealth(BACKUP_REPORT).report).toMatchObject({ keepDays: 3, count: 2, latest: { day: "2026-12-04" }, lastError: null });

    const failing = createBackupScheduler({ db, health, logger, dir: join(dir, "backups"), now: () => now + DAY_MS, backupImpl: async () => Promise.reject(new Error("disk full")) });
    await failing.check();
    expect(health.readHealth(BACKUP_REPORT).report.lastError).toMatchObject({ message: "disk full" });
    expect(logger.error).toHaveBeenCalled();
  });

  it("reads its settings from .env", () => {
    expect(backupSettings({})).toMatchObject({ keepDays: 14 });
    expect(backupSettings({ BACKUP_KEEP_DAYS: "0", BACKUP_DIR: "/srv/backups" })).toEqual({ keepDays: 0, dir: "/srv/backups" });
    expect(() => backupSettings({ BACKUP_KEEP_DAYS: "two" })).toThrow();
  });
});

describe("slash command registration", () => {
  const payload = registrationPayload(fakeLogger());

  it("fingerprints the commands the same way every time", () => {
    expect(commandsHash(payload)).toBe(commandsHash(registrationPayload(fakeLogger())));
    expect(commandsHash([{ name: "a", description: "b" }])).toBe(commandsHash([{ description: "b", name: "a" }]));
    expect(commandsHash([{ name: "a", description: "b" }])).not.toBe(commandsHash([{ name: "a", description: "c" }]));
  });

  it("registers changed commands on start, once", async () => {
    const health = new BotHealthStore(":memory:");
    const application = { commands: { set: vi.fn(async () => []) } };
    const logger = fakeLogger();
    expect(await syncCommands({ application, health, logger, payload })).toBe("registered");
    expect(application.commands.set).toHaveBeenCalledWith(payload);
    expect(await syncCommands({ application, health, logger, payload })).toBe("up-to-date");
    expect(application.commands.set).toHaveBeenCalledTimes(1);
    expect(health.readHealth(COMMANDS_REPORT).report).toMatchObject({ state: "up-to-date", counts: commandCounts(payload) });
  });

  it("trusts npm run register, and only warns when auto-registering is off", async () => {
    const health = new BotHealthStore(":memory:");
    const application = { commands: { set: vi.fn() } };
    const logger = fakeLogger();
    recordRegistration(health, { hash: commandsHash(payload), counts: commandCounts(payload), by: "register" });
    expect(await syncCommands({ application, health, logger, payload, auto: false })).toBe("up-to-date");
    expect(await syncCommands({ application, health, logger, payload: payload.slice(1), auto: false })).toBe("stale");
    expect(application.commands.set).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("npm run register -- --global"));
  });

  it("says so when registering fails", async () => {
    const health = new BotHealthStore(":memory:");
    const application = { commands: { set: vi.fn(async () => Promise.reject(new Error("Missing Access"))) } };
    expect(await syncCommands({ application, health, logger: fakeLogger(), payload })).toBe("failed");
    expect(health.readHealth(COMMANDS_REPORT).report).toMatchObject({ state: "failed", error: "Missing Access" });
  });
});

describe("servers that removed the bot", () => {
  const seed = (db, guildId) => {
    db.prepare("INSERT INTO guild_settings (guild_id, key, value) VALUES (?, 'language', '\"en\"')").run(guildId);
    db.prepare("INSERT INTO member_xp (guild_id, user_id, xp, messages, last_xp_at) VALUES (?, ?, 10, 1, 0)").run(guildId, USER_ID);
    const { id } = db
      .prepare("INSERT INTO giveaways (guild_id, channel_id, host_id, prize, winner_count, ends_at, created_at) VALUES (?, '1', ?, 'prize', 1, 0, 0) RETURNING id")
      .get(guildId, USER_ID);
    db.prepare("INSERT INTO giveaway_entries (giveaway_id, user_id) VALUES (?, ?)").run(id, USER_ID);
  };
  const count = (db, table, guildId) => db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE guild_id = ?`).get(guildId).n;

  it("deletes a server's data everywhere after the grace period, and only then", () => {
    const db = openDatabase();
    seed(db, GUILD_ID);
    seed(db, OTHER_GUILD_ID);
    const store = new DepartedGuilds(db);
    expect(store.guildTables()).toContain("cases");
    expect(store.guildTables()).not.toContain("dev_actions");
    store.markLeft(GUILD_ID, NOON);
    expect(store.purgeExpired({ now: NOON + 29 * DAY_MS })).toEqual([]);
    const purged = store.purgeExpired({ now: NOON + 31 * DAY_MS });
    expect(purged).toMatchObject([{ guildId: GUILD_ID }]);
    expect(count(db, "guild_settings", GUILD_ID)).toBe(0);
    expect(count(db, "member_xp", GUILD_ID)).toBe(0);
    expect(count(db, "giveaways", GUILD_ID)).toBe(0);
    expect(db.prepare("SELECT COUNT(*) AS n FROM giveaway_entries").get().n).toBe(1);
    expect(count(db, "guild_settings", OTHER_GUILD_ID)).toBe(1);
    expect(store.list()).toEqual([]);
  });

  it("never treats people's own reminders as a server that left", () => {
    const db = openDatabase();
    seed(db, GUILD_ID);
    db.prepare("UPDATE guild_settings SET guild_id = '0' WHERE guild_id = ?").run(GUILD_ID);
    const store = new DepartedGuilds(db);
    expect(store.guildsWithData().has("0")).toBe(false);
  });

  it("forgets a server that added the bot back", () => {
    const db = openDatabase();
    seed(db, GUILD_ID);
    const store = new DepartedGuilds(db);
    const cleanup = createDepartedGuildCleanup({ store, logger: fakeLogger(), now: () => NOON });
    cleanup.guildLeft({ id: GUILD_ID, available: false });
    expect(store.list()).toEqual([]);
    cleanup.guildLeft({ id: GUILD_ID, available: true });
    expect(store.list()).toHaveLength(1);
    cleanup.guildJoined({ id: GUILD_ID });
    expect(store.list()).toEqual([]);
    // Back during the grace period, but the note was missed: still not deleted.
    store.markLeft(GUILD_ID, NOON - 40 * DAY_MS);
    expect(store.purgeExpired({ now: NOON, currentIds: [GUILD_ID] })).toEqual([]);
    expect(count(db, "guild_settings", GUILD_ID)).toBe(1);
  });

  it("notices servers that removed the bot while it was offline, but not a wrong token", () => {
    const db = openDatabase();
    const ids = Array.from({ length: 10 }, (_, index) => `90000000000000010${index}`);
    for (const id of ids) {
      seed(db, id);
    }
    const store = new DepartedGuilds(db);
    expect(store.reconcile(ids.slice(1), NOON)).toEqual({ marked: 1, back: 0, skipped: 0 });
    expect(store.list()).toEqual([{ guildId: ids[0], leftAt: NOON }]);
    expect(store.reconcile(ids, NOON)).toMatchObject({ back: 1 });
    // Another bot's token sees none of these servers: nothing is marked.
    expect(store.reconcile(["900000000000000999"], NOON)).toMatchObject({ marked: 0, skipped: 10 });
    expect(store.reconcile([], NOON)).toMatchObject({ marked: 0 });
    expect(store.list()).toEqual([]);
  });

  it("drops the bot's cached settings for a deleted server", async () => {
    const db = openDatabase();
    seed(db, GUILD_ID);
    const settings = await GuildSettings.load(db);
    expect(settings.guildIds()).toContain(GUILD_ID);
    const store = new DepartedGuilds(db);
    store.markLeft(GUILD_ID, NOON - 31 * DAY_MS);
    const cleanup = createDepartedGuildCleanup({ store, logger: fakeLogger(), now: () => NOON, onPurged: (id) => settings.refreshGuild(id) });
    cleanup.start({ guilds: { cache: new Map([[OTHER_GUILD_ID, {}]]) } });
    cleanup.stop();
    expect(settings.guildIds()).not.toContain(GUILD_ID);
  });
});
