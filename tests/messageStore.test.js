import { Collection, GatewayIntentBits, IntentsBitField } from "discord.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLogChannelPoster } from "../src/logs/logChannel.js";
import { MessageStore, restoreMessage, rowOf } from "../src/logs/messageStore.js";
import { RecentIds } from "../src/logs/recentIds.js";
import { createServerLog } from "../src/logs/serverLog.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";

const GUILD_ID = "900000000000000001";
const OTHER_GUILD = "900000000000000002";
const LOG_ID = "800000000000000007";
const CHANNEL_ID = "800000000000000001";
const USER_ID = "300000000000000001";
const DAY = 24 * 60 * 60 * 1000;

const client = { options: { intents: new IntentsBitField([GatewayIntentBits.MessageContent]) }, users: { cache: new Map() } };
const author = { id: USER_ID, tag: "member", username: "member", bot: false, displayAvatarURL: () => "https://cdn.example/a.png" };

function fakeMessage(overrides = {}) {
  return {
    id: "1500000000000000001",
    guildId: GUILD_ID,
    channelId: CHANNEL_ID,
    content: "hello",
    author,
    client,
    partial: false,
    attachments: new Collection(),
    stickers: new Collection(),
    embeds: [],
    url: "https://discord.com/channels/1/2/3",
    createdTimestamp: Date.now(),
    ...overrides,
  };
}

describe("MessageStore", () => {
  let db;
  let now;
  let store;

  beforeEach(() => {
    db = openDatabase();
    now = 1_700_000_000_000;
    store = new MessageStore(db, { now: () => now, maxPerGuild: 3 });
  });
  afterEach(() => closeDatabase(db));

  it("keeps a message and gives it back after the batch is written", () => {
    const attachment = { id: "1", name: "cat.png", url: "https://cdn/cat.png", proxyURL: "https://media/cat.png", size: 10, contentType: "image/png", spoiler: false };
    store.remember(fakeMessage({ attachments: new Collection([["1", attachment]]), reference: { messageId: "42", channelId: CHANNEL_ID } }));
    expect(store.recall("1500000000000000001").content).toBe("hello"); // still waiting
    store.flush();
    const row = store.recall("1500000000000000001");
    expect(row).toMatchObject({ guild_id: GUILD_ID, author_id: USER_ID, author_name: "member", content: "hello" });
    const restored = restoreMessage({ client, guild: undefined }, row);
    expect(restored.partial).toBe(false);
    expect(restored.author.tag).toBe("member");
    expect(restored.author.displayAvatarURL()).toBe("https://cdn.example/a.png");
    expect([...restored.attachments.values()][0]).toMatchObject({ name: "cat.png", proxyURL: "https://media/cat.png" });
    expect(restored.reference.messageId).toBe("42");
  });

  it("updates a kept message on edit and forgets it on delete", () => {
    store.remember(fakeMessage());
    store.flush();
    store.remember(fakeMessage({ content: "edited", editedTimestamp: now }));
    store.flush();
    expect(store.recall("1500000000000000001")).toMatchObject({ content: "edited", edited_at: now });
    store.forget("1500000000000000001");
    expect(store.recall("1500000000000000001")).toBeUndefined();
  });

  it("deletes messages past 7 days, beyond the cap, and of servers that stopped", () => {
    store.remember(fakeMessage({ id: "1", createdTimestamp: now - 8 * DAY }));
    for (const id of ["2", "3", "4", "5"]) {
      store.remember(fakeMessage({ id, createdTimestamp: now - Number(id) }));
    }
    store.remember(fakeMessage({ id: "9", guildId: OTHER_GUILD }));
    expect(store.recall("1")).toBeUndefined(); // too old even before the purge
    store.purge((guildId) => guildId === GUILD_ID);
    expect(db.prepare("SELECT id FROM recent_messages ORDER BY id").all().map((row) => row.id)).toEqual(["2", "3", "4"]);
  });

  it("forgets a server or a channel at once", () => {
    store.remember(fakeMessage({ id: "1" }));
    store.remember(fakeMessage({ id: "2", channelId: "800000000000000002" }));
    store.flush();
    store.forgetChannel(CHANNEL_ID);
    expect(store.recall("1")).toBeUndefined();
    expect(store.forgetGuild(GUILD_ID)).toBe(1);
  });

  it("keeps only what the log needs", () => {
    const row = rowOf(fakeMessage({ content: "x".repeat(5000), embeds: [{ data: { type: "rich", description: "secret" } }] }));
    expect(row.content).toHaveLength(4000);
    expect(row.embeds).toBeNull();
  });
});

describe("server log with kept messages", () => {
  let db;
  let store;
  let logChannel;
  let guild;
  let settings;
  let serverLog;

  beforeEach(async () => {
    db = openDatabase();
    store = new MessageStore(db);
    logChannel = { id: LOG_ID, isTextBased: () => true, permissionsFor: () => ({ has: () => true }), send: vi.fn(async () => ({})) };
    guild = { id: GUILD_ID, members: { me: { id: "100" }, cache: new Map() }, channels: { cache: new Map([[LOG_ID, logChannel]]) } };
    settings = new GuildSettings();
    await settings.set(GUILD_ID, Setting.SERVER_LOG_CHANNEL, LOG_ID);
    serverLog = createServerLog({
      poster: createLogChannelPoster({ guildSettings: settings, logger: fakeLogger() }),
      botDeletions: new RecentIds(),
      guildSettings: settings,
      messageStore: store,
      fetchFile: async () => {
        throw new Error("offline");
      },
    });
  });
  afterEach(() => closeDatabase(db));

  const posted = () => logChannel.send.mock.calls.map((call) => call[0].embeds[0].toJSON());
  const partial = (overrides = {}) => ({ id: "1500000000000000001", channelId: CHANNEL_ID, guild, client, partial: true, author: null, ...overrides });

  it("shows a deleted message's text after a restart, then forgets it", async () => {
    serverLog.messageCreated(fakeMessage({ guild }));
    await serverLog.messageDeleted(partial());
    const [embed] = posted();
    expect(embed.description).toContain("hello");
    expect(embed.description).toContain(`<@${USER_ID}>`);
    expect(embed.author.name).toBe("member");
    expect(store.recall("1500000000000000001")).toBeUndefined();
  });

  it("shows an edited message's old text after a restart", async () => {
    serverLog.messageCreated(fakeMessage({ guild }));
    await serverLog.messageEdited(partial(), fakeMessage({ guild, content: "hello there", editedTimestamp: 1 }));
    expect(posted()[0].description).toMatch(/\*\*Before\*\*\n```\nhello\n```/);
    expect(store.recall("1500000000000000001").content).toBe("hello there");
  });

  it("fills a bulk delete's transcript from kept messages", async () => {
    serverLog.messageCreated(fakeMessage({ guild }));
    const channel = { id: CHANNEL_ID, guild };
    await serverLog.messagesBulkDeleted(new Collection([["1500000000000000001", partial()], ["1500000000000000002", partial({ id: "1500000000000000002" })]]), channel);
    expect(posted()[0].description).toContain("1 was older than 7 days");
  });

  it("keeps nothing when the server turned it off, the event is off, or for the bot and log channels", async () => {
    await settings.set(GUILD_ID, Setting.LOG_OPTIONS, { keepMessages: false });
    serverLog.messageCreated(fakeMessage({ guild, id: "1" }));
    await settings.clear(GUILD_ID, Setting.LOG_OPTIONS);
    serverLog.messageCreated(fakeMessage({ guild, id: "2", author: { ...author, id: "100" } }));
    serverLog.messageCreated(fakeMessage({ guild, id: "3", author: { ...author, bot: true } }));
    serverLog.messageCreated(fakeMessage({ guild, id: "4", channelId: LOG_ID, channel: logChannel }));
    await settings.set(GUILD_ID, Setting.LOG_IGNORED_CHANNELS, [CHANNEL_ID]);
    serverLog.messageCreated(fakeMessage({ guild, id: "5" }));
    for (const id of ["1", "2", "3", "4", "5"]) {
      expect(store.recall(id)).toBeUndefined();
    }
  });

  it("doesn't log deletions in its own log channel", async () => {
    await serverLog.messageDeleted(partial({ channelId: LOG_ID, channel: logChannel }));
    await serverLog.messageDeleted(fakeMessage({ guild, channelId: LOG_ID, channel: logChannel, webhookId: "77" }));
    expect(logChannel.send).not.toHaveBeenCalled();
  });

  it("says how to keep messages when the option is off", async () => {
    await settings.set(GUILD_ID, Setting.LOG_OPTIONS, { keepMessages: false });
    await serverLog.messageDeleted(partial());
    expect(posted()[0].description).toContain("Remember recent messages");
  });

  it("purges servers that stopped logging", async () => {
    serverLog.messageCreated(fakeMessage({ guild }));
    store.flush();
    await settings.clear(GUILD_ID, Setting.SERVER_LOG_CHANNEL);
    expect(serverLog.purgeKeptMessages(new Map([[GUILD_ID, guild]]))).toBe(1);
  });
});
