// The card under a live alert (Twitch, Kick and YouTube live): the stream's
// title, game, viewers and picture, with a Watch button. While the stream is
// on, the card is brought up to date now and then; when it ends, the card says
// so and how long it lasted.
//
// A feed remembers its card in `livePost` (feeds/feedStore.js):
//   { messageId, channelId, streamId, title, game, author, avatar, link,
//     startedAt, postedAt, refreshedAt, misses }
// `misses` counts checks in a row that didn't find the stream: one could be the
// platform hiccuping, so the card only ends after ENDS_AFTER_MISSES.

import { ButtonStyle, ComponentType, RESTJSONErrorCodes } from "discord.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { formatDuration } from "../utils/duration.js";

export const LIVE_KINDS = Object.freeze(["twitch", "kick", "youtube_live"]);
export const isLiveKind = (kind) => LIVE_KINDS.includes(kind);

// A live card is refreshed when its title or game changes, and this often
// anyway (viewers, picture).
export const REFRESH_EVERY_MS = 10 * 60 * 1000;
export const ENDS_AFTER_MISSES = 2;

const COLORS = { twitch: 0x9146ff, kick: 0x53fc18, youtube_live: 0xff0000 };
const ENDED_COLOR = 0x747f8d;
const PLATFORMS = { twitch: "Twitch", kick: "Kick", youtube_live: "YouTube" };
// Discord's limits for an embed's title, author name and field value.
const TITLE_MAX = 256;
const NAME_MAX = 256;
const FIELD_MAX = 1024;

const isHttps = (url) => typeof url === "string" && /^https:\/\/[^\s<>]+$/.test(url);
const cut = (text, max) => String(text ?? "").slice(0, max);

// Discord keeps a picture by its address, so a picture that changes (a live
// stream's) gets a new address each time it's shown. Kick's addresses are
// left alone: a signed link stops working when changed.
function freshPicture(kind, url, now) {
  if (!isHttps(url)) {
    return null;
  }
  if (kind === "kick") {
    return url;
  }
  try {
    const link = new URL(url);
    link.searchParams.set("t", String(Math.floor(now / 60_000)));
    return link.href;
  } catch {
    return null;
  }
}

function linkButton(label, url) {
  return { type: ComponentType.ActionRow, components: [{ type: ComponentType.Button, style: ButtonStyle.Link, label: cut(label, 80), url }] };
}

function author(feed, item) {
  const name = cut(item.author || feed.name, NAME_MAX);
  if (!name) {
    return {};
  }
  return { author: { name, ...(isHttps(feed.url) ? { url: feed.url } : {}), ...(isHttps(item.avatar) ? { icon_url: item.avatar } : {}) } };
}

// The card for a stream that's on. `item` is what the feed's post is written
// from ({ title, link, author, game, viewers, thumbnail, startedAt, avatar });
// anything the platform didn't say is left out. Returns { embeds, components }.
export function liveCard(feed, item, language, now = Date.now()) {
  const text = (key, values) => translate(language, key, values);
  const link = isHttps(item.link) ? item.link : isHttps(feed.url) ? feed.url : null;
  const fields = [];
  if (item.game) {
    fields.push({ name: text("liveCardGame"), value: cut(item.game, FIELD_MAX), inline: true });
  }
  if (Number.isFinite(item.viewers) && item.viewers >= 0) {
    fields.push({ name: text("liveCardViewers"), value: Math.round(item.viewers).toLocaleString("en-US"), inline: true });
  }
  if (Number.isFinite(item.startedAt) && item.startedAt > 0) {
    fields.push({ name: text("liveCardStarted"), value: `<t:${Math.floor(item.startedAt / 1000)}:R>`, inline: true });
  }
  const picture = freshPicture(feed.kind, item.thumbnail, now);
  const embed = {
    color: COLORS[feed.kind] ?? COLORS.twitch,
    ...author(feed, item),
    title: cut(item.title || text("liveCardUntitled"), TITLE_MAX),
    ...(link ? { url: link } : {}),
    ...(fields.length > 0 ? { fields } : {}),
    ...(picture ? { image: { url: picture } } : {}),
    footer: { text: text("liveCardLive", { platform: PLATFORMS[feed.kind] ?? "" }) },
  };
  return { embeds: [embed], components: link ? [linkButton(text("liveCardWatch"), link)] : [] };
}

// The same card once the stream is over, from what the feed remembered.
export function endedCard(feed, post, language, endedAt = Date.now()) {
  const text = (key, values) => translate(language, key, values);
  const link = isHttps(post.link) ? post.link : isHttps(feed.url) ? feed.url : null;
  const fields = [];
  if (post.game) {
    fields.push({ name: text("liveCardGame"), value: cut(post.game, FIELD_MAX), inline: true });
  }
  const began = Number.isFinite(post.startedAt) && post.startedAt > 0 ? post.startedAt : post.postedAt;
  if (Number.isFinite(began) && endedAt > began) {
    fields.push({ name: text("liveCardLasted"), value: formatDuration(endedAt - began), inline: true });
  }
  const embed = {
    color: ENDED_COLOR,
    ...author(feed, post),
    title: cut(post.title || text("liveCardUntitled"), TITLE_MAX),
    ...(link ? { url: link } : {}),
    description: text("liveCardEnded"),
    ...(fields.length > 0 ? { fields } : {}),
    footer: { text: PLATFORMS[feed.kind] ?? "" },
    timestamp: new Date(endedAt).toISOString(),
  };
  // A YouTube stream stays up as a video; Twitch and Kick links go to the channel.
  const label = text(feed.kind === "youtube_live" ? "liveCardReplay" : "liveCardChannel");
  return { embeds: [embed], components: link ? [linkButton(label, link)] : [] };
}

// What a feed remembers about the card it just posted.
export function livePostOf(item, message, now) {
  return {
    messageId: message.id,
    channelId: message.channelId ?? message.channel?.id ?? null,
    streamId: item.id,
    title: cut(item.title, TITLE_MAX),
    game: cut(item.game, FIELD_MAX),
    author: cut(item.author, NAME_MAX),
    avatar: isHttps(item.avatar) ? item.avatar : null,
    link: isHttps(item.link) ? item.link : null,
    startedAt: Number.isFinite(item.startedAt) ? item.startedAt : null,
    postedAt: now,
    refreshedAt: now,
    misses: 0,
  };
}

// The message is gone (deleted, or its channel was): nothing left to keep up.
const GONE = new Set([RESTJSONErrorCodes.UnknownMessage, RESTJSONErrorCodes.UnknownChannel, RESTJSONErrorCodes.MissingAccess, RESTJSONErrorCodes.MissingPermissions]);

// Keeps posted cards up to date. Options: client, store (FeedStore), logger,
// forcedLanguage, now.
export function createLiveCards({ client, store, logger, forcedLanguage, now = Date.now }) {
  // Edits the card's message. Answers false when the message is gone.
  async function edit(feed, post, card) {
    const channel = client.guilds.cache.get(feed.guildId)?.channels.cache.get(post.channelId);
    if (!channel?.messages?.edit) {
      return false;
    }
    try {
      await channel.messages.edit(post.messageId, card);
      return true;
    } catch (error) {
      if (GONE.has(error?.code)) {
        return false;
      }
      throw error;
    }
  }

  const languageOf = (feed) => pickLanguage(client.guilds.cache.get(feed.guildId)?.preferredLocale, forcedLanguage);

  return {
    // After a live alert went out: remembers its card. `message` is what
    // channel.send answered (nothing to remember without an ID).
    posted(feed, item, message) {
      if (message?.id && isLiveKind(feed.kind)) {
        store.setLivePost(feed.id, livePostOf(item, message, now()));
      }
    },

    // Called on every good check of a feed with a card. `stream` is what's
    // live on the channel now (the same shape as an item), or null. Brings the
    // card up to date, or ends it. Never throws.
    async follow(feed, stream) {
      const post = feed.livePost;
      if (!post) {
        return;
      }
      try {
        if (stream && stream.id === post.streamId) {
          const changed = cut(stream.title, TITLE_MAX) !== post.title || cut(stream.game, FIELD_MAX) !== post.game;
          if (!changed && now() - post.refreshedAt < REFRESH_EVERY_MS) {
            if (post.misses > 0) {
              store.setLivePost(feed.id, { ...post, misses: 0 });
            }
            return;
          }
          const item = { ...stream, link: stream.link || post.link, author: stream.author || stream.name || post.author, avatar: stream.avatar || post.avatar, startedAt: stream.startedAt ?? post.startedAt };
          const kept = await edit(feed, post, liveCard(feed, item, languageOf(feed), now()));
          store.setLivePost(feed.id, kept ? { ...post, title: cut(stream.title, TITLE_MAX), game: cut(stream.game, FIELD_MAX), refreshedAt: now(), misses: 0 } : null);
          return;
        }
        // Another broadcast started, or this one wasn't found often enough.
        const misses = post.misses + 1;
        if (!stream && misses < ENDS_AFTER_MISSES) {
          store.setLivePost(feed.id, { ...post, misses });
          return;
        }
        store.setLivePost(feed.id, null);
        await edit(feed, post, endedCard(feed, post, languageOf(feed), now()));
      } catch (error) {
        logger.warn("Couldn't update a live card", { guildId: feed.guildId, feedId: feed.id, error });
      }
    },
  };
}
