import { describe, expect, it, vi } from "vitest";
import { createFeedPoller, LIVE_CHECK_EVERY_MS as YOUTUBE_LIVE_EVERY_MS } from "../src/feeds/feedPoller.js";
import { FeedStore } from "../src/feeds/feedStore.js";
import { buildFeedPost } from "../src/feeds/feeds.js";
import { endedCard, ENDS_AFTER_MISSES, liveCard, REFRESH_EVERY_MS } from "../src/feeds/liveCard.js";
import { createLivePoller, LIVE_CHECK_EVERY_MS } from "../src/feeds/livePoller.js";
import { createTwitchApi } from "../src/feeds/twitch.js";
import { readLivePage } from "../src/feeds/youtubeLive.js";
import { discordError, fakeLogger } from "./helpers/fakes.js";

const GUILD_ID = "900000000000000001";
const CHANNEL_ID = "800000000000000001";
const USER_ID = "300000000000000001";
const base = { guildId: GUILD_ID, channelId: CHANNEL_ID, createdBy: USER_ID };
const START = Date.parse("2026-12-26T10:00:00Z");

// A channel that remembers what was sent and edited.
function fakeChannel({ embedLinks = true } = {}) {
  let next = 0;
  const channel = {
    id: CHANNEL_ID,
    isTextBased: () => true,
    send: vi.fn(async () => ({ id: `message-${(next += 1)}`, channelId: CHANNEL_ID })),
    messages: { edit: vi.fn(async () => ({})) },
    guild: { members: { me: { id: "bot" } } },
    permissionsFor: () => ({ has: (flags) => embedLinks || [flags].flat().length < 3 }),
  };
  return channel;
}

function fakeClient(channel) {
  const guild = { id: GUILD_ID, preferredLocale: "en-US", channels: { cache: new Map([[CHANNEL_ID, channel]]) } };
  return { guilds: { cache: new Map([[GUILD_ID, guild]]) } };
}

// A Twitch-shaped API: `live` maps a login to its stream (or nothing).
function fakeApi(live = {}) {
  return {
    live,
    channels: vi.fn(async (logins) => logins.map((login) => ({ login, name: login.toUpperCase(), avatar: `https://cdn.example/${login}.png` }))),
    streams: vi.fn(async (logins) => logins.filter((login) => live[login]).map((login) => ({ login, name: login.toUpperCase(), ...live[login] }))),
  };
}

const stream = (overrides = {}) => ({ id: "stream-1", title: "Ranked grind", game: "Chess", viewers: 1234, thumbnail: "https://cdn.example/live-1280x720.jpg", startedAt: START, ...overrides });

describe("live card", () => {
  const feed = { kind: "twitch", name: "Shroud", url: "https://www.twitch.tv/shroud" };

  it("shows the title, game, viewers, start and picture, with a Watch button", () => {
    const item = { id: "s", title: "Ranked", link: feed.url, author: "Shroud", game: "Chess", viewers: 1234, startedAt: START, thumbnail: "https://cdn.example/t.jpg", avatar: "https://cdn.example/a.png" };
    const { embeds, components } = liveCard(feed, item, "en", START + 120_000);
    expect(embeds).toHaveLength(1);
    expect(embeds[0]).toMatchObject({
      color: 0x9146ff,
      title: "Ranked",
      url: feed.url,
      author: { name: "Shroud", url: feed.url, icon_url: "https://cdn.example/a.png" },
      footer: { text: "🔴 Live on Twitch" },
    });
    expect(embeds[0].fields).toEqual([
      { name: "Playing", value: "Chess", inline: true },
      { name: "Viewers", value: "1,234", inline: true },
      { name: "Started", value: `<t:${START / 1000}:R>`, inline: true },
    ]);
    // A new address each minute, so Discord shows the newest picture.
    expect(embeds[0].image.url).toBe(`https://cdn.example/t.jpg?t=${Math.floor((START + 120_000) / 60_000)}`);
    expect(components[0].components[0]).toMatchObject({ label: "Watch", url: feed.url });
  });

  it("leaves out what the platform didn't say, and never links anything but https", () => {
    const { embeds, components } = liveCard({ kind: "kick", name: "rabble", url: "javascript:alert(1)" }, { id: "s", title: "", link: "http://kick.com/rabble", thumbnail: "http://x/t.jpg" }, "en");
    expect(embeds[0]).toEqual({ color: 0x53fc18, author: { name: "rabble" }, title: "(untitled)", footer: { text: "🔴 Live on Kick" } });
    expect(components).toEqual([]);
    // Kick's picture address is used as it is.
    expect(liveCard({ kind: "kick", name: "r" }, { title: "t", thumbnail: "https://k.example/t.jpg?sig=1" }, "en").embeds[0].image.url).toBe("https://k.example/t.jpg?sig=1");
  });

  it("goes on the post only for live alerts, and only when asked", () => {
    const item = { id: "s", title: "Ranked", link: feed.url, author: "Shroud" };
    expect(buildFeedPost({ ...feed, message: "{link}" }, item, "en")).toMatchObject({ content: `<${feed.url}>`, embeds: [expect.any(Object)], components: [expect.any(Object)] });
    const plain = buildFeedPost({ ...feed, message: "{link}" }, item, "en", { card: false });
    expect(plain).toEqual({ content: feed.url, allowedMentions: plain.allowedMentions });
    expect(buildFeedPost({ kind: "youtube", name: "Rabble", message: "{link}" }, item, "en")).not.toHaveProperty("embeds");
  });

  it("says a stream ended and how long it lasted", () => {
    const post = { title: "Ranked", game: "Chess", author: "Shroud", avatar: null, link: feed.url, startedAt: START, postedAt: START + 60_000 };
    const { embeds, components } = endedCard(feed, post, "en", START + (2 * 60 + 5) * 60_000);
    expect(embeds[0]).toMatchObject({ color: 0x747f8d, title: "Ranked", description: "This stream has ended.", footer: { text: "Twitch" } });
    expect(embeds[0].fields).toEqual([
      { name: "Playing", value: "Chess", inline: true },
      { name: "Lasted", value: "2h 5m", inline: true },
    ]);
    expect(embeds[0]).not.toHaveProperty("image");
    expect(components[0].components[0].label).toBe("Visit the channel");
    expect(endedCard({ ...feed, kind: "youtube_live" }, post, "en").components[0].components[0].label).toBe("Watch the replay");
  });

  it("reads Twitch's viewers, picture, start time and channel picture", async () => {
    const fetchImpl = vi.fn(async (url) => {
      const link = String(url);
      const body = link.includes("oauth2")
        ? { access_token: "t", expires_in: 3600 }
        : link.includes("/users")
          ? { data: [{ login: "Shroud", display_name: "Shroud", profile_image_url: "https://cdn.example/a.png" }] }
          : { data: [{ id: 1, user_login: "shroud", user_name: "Shroud", type: "live", title: "Ranked", game_name: "Chess", viewer_count: 77, thumbnail_url: "https://cdn.example/live-{width}x{height}.jpg", started_at: "2026-12-26T10:00:00Z" }] };
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    const twitch = createTwitchApi({ clientId: "c", clientSecret: "s", fetchImpl });
    expect(await twitch.channels(["shroud"])).toEqual([{ login: "shroud", name: "Shroud", avatar: "https://cdn.example/a.png" }]);
    expect(await twitch.streams(["shroud"])).toEqual([{ id: "1", login: "shroud", name: "Shroud", title: "Ranked", game: "Chess", viewers: 77, thumbnail: "https://cdn.example/live-1280x720.jpg", startedAt: START }]);
  });

  it("reads how many are watching a YouTube stream", () => {
    const html = `<link rel="canonical" href="https://www.youtube.com/watch?v=abcdefghijk"><meta name="title" content="Finals">"isLiveNow":true,"ownerChannelName":"Rabble","originalViewCount":"321"`;
    expect(readLivePage(html).items[0]).toMatchObject({ viewers: 321, thumbnail: "https://i.ytimg.com/vi/abcdefghijk/hqdefault_live.jpg" });
  });
});

describe("live cards on Twitch and Kick", () => {
  function setup(options) {
    const state = { time: START };
    const store = new FeedStore();
    store.add({ ...base, kind: "twitch", source: "shroud", url: "https://www.twitch.tv/shroud", name: "shroud", createdAt: 0 });
    const twitch = fakeApi({});
    const channel = fakeChannel(options);
    const poller = createLivePoller({ client: fakeClient(channel), store, providers: { twitch }, logger: fakeLogger(), now: () => state.time });
    const tick = async (ms = LIVE_CHECK_EVERY_MS) => {
      state.time += ms;
      await poller.tick();
    };
    return { state, store, twitch, channel, tick };
  }

  it("posts the card, keeps it up to date and marks it ended", async () => {
    const { state, store, twitch, channel, tick } = setup();
    twitch.live.shroud = stream();
    await tick();
    const sent = channel.send.mock.calls[0][0];
    expect(sent.content).toBe("🔴 **SHROUD** is live on Twitch: **Ranked grind**\n<https://www.twitch.tv/shroud>");
    expect(sent.embeds[0]).toMatchObject({ title: "Ranked grind", author: { name: "SHROUD", icon_url: "https://cdn.example/shroud.png" } });
    expect(twitch.channels).toHaveBeenCalledWith(["shroud"]);
    expect(store.get(1).livePost).toMatchObject({ messageId: "message-1", channelId: CHANNEL_ID, streamId: "stream-1", title: "Ranked grind", game: "Chess", startedAt: START, misses: 0 });

    // Nothing changed: no edit, and the channel picture isn't asked again.
    await tick();
    expect(channel.messages.edit).not.toHaveBeenCalled();
    expect(twitch.channels).toHaveBeenCalledTimes(1);

    // A new game: the card follows at the next check.
    twitch.live.shroud = stream({ game: "Go", viewers: 2000 });
    await tick();
    expect(channel.messages.edit).toHaveBeenCalledTimes(1);
    const [messageId, edited] = channel.messages.edit.mock.calls[0];
    expect(messageId).toBe("message-1");
    expect(edited).not.toHaveProperty("content");
    expect(edited.embeds[0].fields.slice(0, 2)).toEqual([
      { name: "Playing", value: "Go", inline: true },
      { name: "Viewers", value: "2,000", inline: true },
    ]);
    // The channel picture from the first post is kept.
    expect(edited.embeds[0].author.icon_url).toBe("https://cdn.example/shroud.png");

    // Viewers alone: only every REFRESH_EVERY_MS.
    twitch.live.shroud = stream({ game: "Go", viewers: 2500 });
    await tick();
    expect(channel.messages.edit).toHaveBeenCalledTimes(1);
    await tick(REFRESH_EVERY_MS);
    expect(channel.messages.edit).toHaveBeenCalledTimes(2);

    // Gone once: could be a hiccup. Gone twice: ended.
    delete twitch.live.shroud;
    await tick();
    expect(channel.messages.edit).toHaveBeenCalledTimes(2);
    expect(store.get(1).livePost.misses).toBe(1);
    await tick();
    expect(ENDS_AFTER_MISSES).toBe(2);
    const ended = channel.messages.edit.mock.calls[2][1];
    expect(ended.embeds[0]).toMatchObject({ description: "This stream has ended.", title: "Ranked grind" });
    expect(ended.embeds[0].fields.find((field) => field.name === "Lasted").value).toBe(`${Math.floor((state.time - START) / 60_000)}m`);
    expect(store.get(1).livePost).toBeNull();
    expect(channel.send).toHaveBeenCalledTimes(1);

    // Later checks leave the ended card alone.
    await tick();
    expect(channel.messages.edit).toHaveBeenCalledTimes(3);
  });

  it("forgets a hiccup when the stream is back", async () => {
    const { store, twitch, channel, tick } = setup();
    twitch.live.shroud = stream();
    await tick();
    delete twitch.live.shroud;
    await tick();
    twitch.live.shroud = stream();
    await tick();
    expect(store.get(1).livePost.misses).toBe(0);
    expect(channel.messages.edit).not.toHaveBeenCalled();
    expect(channel.send).toHaveBeenCalledTimes(1);
  });

  it("ends the old card at once when a new broadcast starts, and posts the new one", async () => {
    const { store, twitch, channel, tick } = setup();
    twitch.live.shroud = stream();
    await tick();
    twitch.live.shroud = stream({ id: "stream-2", title: "Round two" });
    await tick();
    expect(channel.messages.edit.mock.calls[0][1].embeds[0].description).toBe("This stream has ended.");
    expect(channel.send).toHaveBeenCalledTimes(2);
    expect(store.get(1).livePost).toMatchObject({ messageId: "message-2", streamId: "stream-2" });
  });

  it("stops following a card someone deleted, and survives Discord errors", async () => {
    const { store, twitch, channel, tick } = setup();
    twitch.live.shroud = stream();
    await tick();
    channel.messages.edit.mockRejectedValueOnce(discordError(10008));
    twitch.live.shroud = stream({ title: "New title" });
    await tick();
    expect(store.get(1).livePost).toBeNull();
    await tick();
    expect(channel.messages.edit).toHaveBeenCalledTimes(1);
    expect(store.get(1).lastError).toBeNull();
  });

  it("posts the plain alert where the bot can't embed links", async () => {
    const { store, twitch, channel, tick } = setup({ embedLinks: false });
    twitch.live.shroud = stream();
    await tick();
    const sent = channel.send.mock.calls[0][0];
    expect(sent.content).toBe("🔴 **SHROUD** is live on Twitch: **Ranked grind**\nhttps://www.twitch.tv/shroud");
    expect(sent).not.toHaveProperty("embeds");
    // The post is still remembered, so the end of the stream is shown on it.
    expect(store.get(1).livePost).toMatchObject({ messageId: "message-1" });
  });
});

describe("live cards on YouTube", () => {
  it("posts a card for a stream and ends it when the channel stops", async () => {
    let time = START;
    const store = new FeedStore();
    const url = "https://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa/live";
    store.add({ ...base, kind: "youtube_live", source: "x", url, name: "Rabble", createdAt: 0 });
    const item = { id: "abcdefghijk", title: "Finals", link: "https://www.youtube.com/watch?v=abcdefghijk", author: "Rabble", publishedAt: null, viewers: 50, thumbnail: "https://i.ytimg.com/vi/abcdefghijk/hqdefault_live.jpg" };
    let items = [item];
    const channel = fakeChannel();
    const poller = createFeedPoller({ client: fakeClient(channel), store, logger: fakeLogger(), fetchFeed: async () => ({ title: "Rabble", items }), now: () => time, proGuildIds: () => new Set() });
    const tick = async () => {
      time += YOUTUBE_LIVE_EVERY_MS;
      await poller.tick();
    };

    await tick();
    const sent = channel.send.mock.calls[0][0];
    expect(sent.content).toContain("<https://www.youtube.com/watch?v=abcdefghijk>");
    expect(sent.embeds[0]).toMatchObject({ color: 0xff0000, title: "Finals", footer: { text: "🔴 Live on YouTube" } });
    expect(store.get(1).livePost).toMatchObject({ messageId: "message-1", streamId: "abcdefghijk" });

    await tick();
    expect(channel.messages.edit).not.toHaveBeenCalled();

    items = [];
    await tick();
    await tick();
    expect(channel.messages.edit).toHaveBeenCalledTimes(1);
    const ended = channel.messages.edit.mock.calls[0][1];
    expect(ended.embeds[0].description).toBe("This stream has ended.");
    expect(ended.components[0].components[0]).toMatchObject({ label: "Watch the replay", url: item.link });
    expect(store.get(1).livePost).toBeNull();
    expect(channel.send).toHaveBeenCalledTimes(1);
  });
});
