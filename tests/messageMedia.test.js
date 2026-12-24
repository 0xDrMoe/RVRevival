import { Collection, GatewayIntentBits, IntentsBitField, StickerFormatType } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLogChannelPoster } from "../src/logs/logChannel.js";
import { embedPicturesOf, isImage, mediaForEntry, safeFileName, saveAttachments, stickersOf } from "../src/logs/messageMedia.js";
import { RecentIds } from "../src/logs/recentIds.js";
import { buildMessageDeletedEmbed, createServerLog } from "../src/logs/serverLog.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { fakeLogger } from "./helpers/fakes.js";

const GUILD_ID = "900000000000000001";
const LOG_ID = "800000000000000007";
const CHANNEL_ID = "800000000000000001";
const USER_ID = "300000000000000001";

const client = { options: { intents: new IntentsBitField([GatewayIntentBits.MessageContent]) } };
const author = { id: USER_ID, tag: "member", bot: false, displayAvatarURL: () => undefined };

const attachment = (id, overrides = {}) => ({
  id,
  name: `cat ${id}.png`,
  size: 1000,
  contentType: "image/png",
  url: `https://cdn.discordapp.com/attachments/1/${id}/cat.png?ex=1`,
  proxyURL: `https://media.discordapp.net/attachments/1/${id}/cat.png?ex=1`,
  ...overrides,
});

const sticker = (id, format = StickerFormatType.PNG) => ({
  id,
  name: `wave ${id}`,
  format,
  url: format === StickerFormatType.Lottie ? `https://cdn.discordapp.com/stickers/${id}.json` : `https://cdn.discordapp.com/stickers/${id}.png`,
});

function fakeMessage(overrides = {}) {
  const { attachments = [], stickers = [], ...rest } = overrides;
  return {
    id: "600000000000000001",
    channelId: CHANNEL_ID,
    guildId: GUILD_ID,
    content: "look",
    author,
    client,
    partial: false,
    attachments: new Collection(attachments.map((item) => [item.id, item])),
    stickers: new Collection(stickers.map((item) => [item.id, item])),
    embeds: [],
    url: "https://discord.com/channels/1/2/3",
    createdTimestamp: 1_700_000_000_000,
    ...rest,
  };
}

const ok = (bytes = 1000) => ({ ok: true, arrayBuffer: async () => new Uint8Array(bytes).buffer });

describe("message media helpers", () => {
  it("tells images from other files", () => {
    expect(isImage({ contentType: "image/gif" })).toBe(true);
    expect(isImage({ contentType: "image/svg+xml" })).toBe(false);
    expect(isImage({ contentType: "video/mp4" })).toBe(false);
    expect(isImage({ name: "photo.JPG" })).toBe(true);
    expect(isImage({ name: "notes.txt" })).toBe(false);
  });

  it("makes file names Discord accepts in attachment links", () => {
    expect(safeFileName("my cat (1).png", 0)).toBe("1-my_cat_1_.png");
    expect(safeFileName("SPOILER_secret.png", 2)).toBe("3-secret.png");
    expect(safeFileName("", 0)).toBe("1-file");
  });

  it("shows picture stickers and names Lottie ones", () => {
    const message = fakeMessage({ stickers: [sticker("1"), sticker("2", StickerFormatType.Lottie)] });
    expect(stickersOf(message)).toEqual([
      { id: "1", name: "wave 1", url: "https://cdn.discordapp.com/stickers/1.png", lottie: false },
      { id: "2", name: "wave 2", url: null, lottie: true },
    ]);
  });

  it("takes pictures from image links and GIFs, not article thumbnails", () => {
    const message = fakeMessage({
      embeds: [
        { data: { type: "image", url: "https://i.example/a.png", thumbnail: { url: "https://i.example/a.png", proxy_url: "https://media.discordapp.net/external/a" } } },
        { data: { type: "gifv", url: "https://tenor.com/view/x", thumbnail: { url: "https://media.tenor.com/x.png" } } },
        { data: { type: "article", url: "https://news.example", thumbnail: { url: "https://news.example/t.png" } } },
      ],
    });
    expect(embedPicturesOf(message)).toEqual([
      { url: "https://media.discordapp.net/external/a", link: "https://i.example/a.png", gif: false },
      { url: "https://media.tenor.com/x.png", link: "https://tenor.com/view/x", gif: true },
    ]);
  });

  it("downloads through the media proxy first, then the file's own link", async () => {
    const fetchFile = vi.fn(async (url) => (url.includes("media.discordapp.net") ? { ok: false, status: 404 } : ok()));
    const [saved] = await saveAttachments([attachment("1")], { fetchFile });
    expect(fetchFile.mock.calls.map(([url]) => url)).toEqual([attachment("1").proxyURL, attachment("1").url]);
    expect(saved.data).toHaveLength(1000);
  });

  it("says when Discord already removed a file", async () => {
    const [saved] = await saveAttachments([attachment("1")], { fetchFile: async () => ({ ok: false, status: 404 }) });
    expect(saved.data).toBeUndefined();
    expect(saved.reason).toBe("Discord already removed it");
  });

  it("keeps images first within the upload room and file count", async () => {
    // Room for 19 MB: the image goes first, and the 18 MB video no longer fits beside it.
    const big = attachment("1", { name: "movie.mp4", contentType: "video/mp4", size: 18 * 1024 * 1024 });
    const image = attachment("2", { size: 2 * 1024 * 1024 });
    const saved = await saveAttachments([big, image], { fetchFile: async () => ok(2 * 1024 * 1024) });
    expect(saved[0].reason).toBe("too large to keep");
    expect(saved[1].data).toBeDefined();

    const many = Array.from({ length: 12 }, (_, index) => attachment(String(index)));
    const result = await saveAttachments(many, { fetchFile: async () => ok() });
    expect(result.filter((entry) => entry.data)).toHaveLength(9);
    expect(result.filter((entry) => entry.reason === "too many files to keep")).toHaveLength(3);
  });

  it("refuses a download much bigger than Discord said", async () => {
    const [saved] = await saveAttachments([attachment("1", { size: 10 })], { fetchFile: async () => ok(20 * 1024 * 1024) });
    expect(saved.data).toBeUndefined();
  });

  it("puts up to 4 pictures in a gallery and attaches the rest", async () => {
    const saved = await saveAttachments(
      Array.from({ length: 6 }, (_, index) => attachment(String(index))),
      { fetchFile: async () => ok() },
    );
    const media = mediaForEntry({ saved, canAttach: true, galleryUrl: "https://discord.com/channels/1/2/3", color: 1 });
    expect(media.files).toHaveLength(6);
    expect(media.image).toBe("attachment://1-cat_0.png");
    expect(media.extraEmbeds).toHaveLength(3);
    expect(media.extraEmbeds.map((embed) => embed.toJSON().url)).toEqual(Array(3).fill("https://discord.com/channels/1/2/3"));
    expect(media.lines.filter((line) => line.includes("shown below"))).toHaveLength(4);
    expect(media.lines.filter((line) => line.includes("attached below"))).toHaveLength(2);
  });

  it("keeps spoilers hidden: attached as spoilers, never in the embed", async () => {
    const saved = await saveAttachments([attachment("1", { spoiler: true, name: "SPOILER_end.png" })], { fetchFile: async () => ok() });
    const media = mediaForEntry({ saved, canAttach: true, galleryUrl: "https://x.test/1" });
    expect(media.files[0].name).toBe("SPOILER_1-end.png");
    expect(media.image).toBeUndefined();
    expect(media.lines.join("\n")).toContain("spoiler");
  });

  it("shows a sticker big alone and in the corner next to pictures", async () => {
    const stickers = [sticker("5")];
    expect(mediaForEntry({ stickers }).image).toBe("https://cdn.discordapp.com/stickers/5.png");
    const saved = await saveAttachments([attachment("1")], { fetchFile: async () => ok() });
    const media = mediaForEntry({ saved, stickers, galleryUrl: "https://x.test/1" });
    expect(media.image).toBe("attachment://1-cat_1.png");
    expect(media.thumbnail).toBe("https://cdn.discordapp.com/stickers/5.png");
  });

  it("falls back to links when files can't be attached", async () => {
    const saved = await saveAttachments([attachment("1")], { fetchFile: async () => ok() });
    const media = mediaForEntry({ saved, canAttach: false, galleryUrl: "https://x.test/1" });
    expect(media.files).toEqual([]);
    expect(media.image).toBe(attachment("1").proxyURL);
    expect(media.lines.join("\n")).toContain("can't attach files here");
  });
});

describe("server log pictures", () => {
  let logChannel;
  let guild;
  let serverLog;
  let fetchFile;

  beforeEach(async () => {
    logChannel = { isTextBased: () => true, permissionsFor: () => ({ has: () => true }), send: vi.fn(async () => ({})) };
    guild = { id: GUILD_ID, members: { me: {} }, channels: { cache: new Map([[LOG_ID, logChannel]]) } };
    const settings = new GuildSettings();
    await settings.set(GUILD_ID, Setting.SERVER_LOG_CHANNEL, LOG_ID);
    fetchFile = vi.fn(async () => ok());
    serverLog = createServerLog({
      poster: createLogChannelPoster({ guildSettings: settings, logger: fakeLogger() }),
      botDeletions: new RecentIds(),
      guildSettings: settings,
      fetchFile,
    });
  });

  it("re-uploads a deleted message's images and shows them in the entry", async () => {
    await serverLog.messageDeleted(fakeMessage({ guild, attachments: [attachment("1"), attachment("2")], stickers: [sticker("5")] }));
    const [payload] = logChannel.send.mock.calls.map(([call]) => call);
    const [main, extra] = payload.embeds.map((embed) => embed.toJSON());
    expect(main.image.url).toBe("attachment://1-cat_1.png");
    expect(main.thumbnail.url).toBe("https://cdn.discordapp.com/stickers/5.png");
    expect(main.url).toBe(`https://discord.com/channels/${GUILD_ID}/${CHANNEL_ID}/600000000000000001`);
    expect(extra.image.url).toBe("attachment://2-cat_2.png");
    expect(extra.url).toBe(main.url);
    expect(payload.files.map((file) => file.name)).toEqual(["1-cat_1.png", "2-cat_2.png"]);
    expect(main.description).toContain("**Sticker:**");
    expect(main.description).toContain("shown below");
  });

  it("shows a sticker-only message's sticker", async () => {
    await serverLog.messageDeleted(fakeMessage({ guild, content: "", stickers: [sticker("5")] }));
    const embed = logChannel.send.mock.calls[0][0].embeds[0].toJSON();
    expect(embed.image.url).toBe("https://cdn.discordapp.com/stickers/5.png");
    expect(fetchFile).not.toHaveBeenCalled();
  });

  it("shows the images an edit removed", async () => {
    const before = fakeMessage({ guild, attachments: [attachment("1"), attachment("2")] });
    const after = fakeMessage({ guild, content: "look again", attachments: [attachment("2")], editedTimestamp: 1 });
    await serverLog.messageEdited(before, after);
    const payload = logChannel.send.mock.calls[0][0];
    const embed = payload.embeds[0].toJSON();
    expect(embed.description).toContain("**Attachments removed (1)**");
    expect(embed.image.url).toBe("attachment://1-cat_1.png");
    expect(payload.files.map((file) => file.name)).toEqual(["1-cat_1.png"]);
  });

  it("lists pictures by name when nothing was downloaded", () => {
    const embed = buildMessageDeletedEmbed(fakeMessage({ attachments: [attachment("1")] })).toJSON();
    expect(embed.description).toContain("cat 1.png");
    expect(embed.image.url).toBe(attachment("1").proxyURL);
  });
});
