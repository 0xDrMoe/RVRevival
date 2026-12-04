// Recent messages kept on disk (the recent_messages table), so the server log
// can still show what a deleted or edited message said after the bot restarts
// or drops the message from memory (index.js sweeps messages older than 12
// hours). Discord's delete event only says which message went, never what it
// said, so without this a deletion can only say "Not available".
//
// Only messages the server log would log are kept (serverLog.js decides): in a
// server with a server-log channel, the message deleted, edited or bulk deleted
// events switched on and "Remember recent messages" on, not in an ignored
// channel, not from an ignored role, not from the bot itself, and not from
// other bots unless the server logs bots. What's kept is what the log entry
// needs: the text, the author's ID, name and avatar, file names and links,
// sticker and picture links, the message it replied to, and when it was sent
// and edited.
//
// A message is kept for RETENTION_MS at most, MAX_PER_GUILD per server
// (the oldest go first), and is deleted as soon as its deletion is logged,
// when its server switches the log or the option off, and when the bot leaves.
// Daily backups never contain it (storage/backups.js empties the table in the
// copy).
//
// New messages are written in batches (every FLUSH_MS, or at FLUSH_AT), so a
// busy server costs one write a second, not one per message.

import { SnowflakeUtil } from "discord.js";
import { inTransaction } from "../storage/database.js";

export const RETENTION_DAYS = 7;
export const RETENTION_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;
export const MAX_PER_GUILD = 25_000;
// How often the old ones are deleted (index.js).
export const PURGE_EVERY_MS = 60 * 60 * 1000;
const FLUSH_MS = 1000;
const FLUSH_AT = 500;
// Discord allows 4000 characters (with Nitro); anything longer isn't a real message.
const MAX_CONTENT = 4000;
const MAX_ATTACHMENTS = 10;
const MAX_URL = 1024;

const clip = (text, max) => (typeof text === "string" ? text.slice(0, max) : null);
const json = (value) => (value.length > 0 ? JSON.stringify(value) : null);
const parse = (text) => {
  if (!text) {
    return [];
  }
  try {
    const value = JSON.parse(text);
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
};

// When a message was sent, from its ID (works for messages the bot never saw).
export function sentAt(messageId) {
  try {
    return Number(SnowflakeUtil.timestampFrom(messageId));
  } catch {
    return null;
  }
}

// What's kept of `message` (a discord.js Message), as a table row.
export function rowOf(message) {
  const author = message.author;
  const attachments = [...(message.attachments?.values?.() ?? [])].slice(0, MAX_ATTACHMENTS).map((attachment) => ({
    id: String(attachment.id),
    name: clip(attachment.name ?? "file", 200),
    url: clip(attachment.url, MAX_URL),
    proxyURL: clip(attachment.proxyURL, MAX_URL),
    size: Number.isFinite(attachment.size) ? attachment.size : null,
    contentType: clip(attachment.contentType, 100),
    spoiler: Boolean(attachment.spoiler),
  }));
  const stickers = [...(message.stickers?.values?.() ?? [])].slice(0, 3).map((sticker) => {
    let url = null;
    try {
      url = sticker.url ?? null;
    } catch {
      url = null;
    }
    return { id: String(sticker.id), name: clip(sticker.name ?? "sticker", 60), format: sticker.format ?? null, url: clip(url, MAX_URL) };
  });
  // Only picture embeds (a pasted GIF or image link): the log shows those.
  const pictures = [];
  for (const embed of message.embeds ?? []) {
    const data = embed?.data ?? embed ?? {};
    if ((data.type === "image" || data.type === "gifv") && data.thumbnail?.url) {
      pictures.push({ type: data.type, url: clip(data.url, MAX_URL), thumbnail: { url: clip(data.thumbnail.url, MAX_URL), proxy_url: clip(data.thumbnail.proxy_url, MAX_URL) } });
    }
  }
  return {
    id: String(message.id),
    guildId: String(message.guildId ?? message.guild?.id),
    channelId: String(message.channelId),
    authorId: author?.id ? String(author.id) : null,
    authorName: clip(author?.tag ?? author?.username ?? null, 100),
    authorAvatar: clip(author?.displayAvatarURL?.() ?? null, MAX_URL),
    authorBot: author?.bot ? 1 : 0,
    webhookId: message.webhookId ? String(message.webhookId) : null,
    content: clip(message.content ?? "", MAX_CONTENT) ?? "",
    attachments: json(attachments),
    stickers: json(stickers),
    embeds: json(pictures.slice(0, 4)),
    replyTo: message.reference?.messageId ? JSON.stringify({ channelId: message.reference.channelId ?? null, messageId: message.reference.messageId }) : null,
    createdAt: message.createdTimestamp ?? sentAt(message.id) ?? Date.now(),
    editedAt: message.editedTimestamp ?? null,
  };
}

// A kept row made back into something shaped like the partial discord.js
// Message the bot got (`partial`), so the log's embed builders can use it.
export function restoreMessage(partial, row) {
  const attachments = new Map(parse(row.attachments).map((attachment) => [attachment.id, attachment]));
  const stickers = new Map(parse(row.stickers).map((sticker) => [sticker.id, sticker]));
  const author = row.author_id
    ? (partial.client?.users?.cache?.get?.(row.author_id) ?? {
        id: row.author_id,
        tag: row.author_name ?? undefined,
        username: row.author_name ?? undefined,
        bot: Boolean(row.author_bot),
        displayAvatarURL: () => row.author_avatar ?? undefined,
      })
    : null;
  let reference = null;
  try {
    reference = row.reply_to ? JSON.parse(row.reply_to) : null;
  } catch {
    reference = null;
  }
  return {
    id: row.id,
    guildId: row.guild_id,
    channelId: row.channel_id,
    guild: partial.guild,
    channel: partial.channel,
    client: partial.client,
    member: author ? (partial.guild?.members?.cache?.get?.(author.id) ?? null) : null,
    partial: false,
    restored: true,
    author,
    webhookId: row.webhook_id,
    content: row.content ?? "",
    attachments,
    stickers,
    embeds: parse(row.embeds),
    reference,
    mentions: undefined,
    system: false,
    createdTimestamp: row.created_at,
    editedTimestamp: row.edited_at,
    url: partial.url,
  };
}

export class MessageStore {
  #db;
  #statements;
  #pending = new Map();
  #timer = null;
  #now;
  #retentionMs;
  #maxPerGuild;
  #onError;

  // `onError(error)` hears about a batch that couldn't be written (it's dropped).
  constructor(db, { now = Date.now, retentionMs = RETENTION_MS, maxPerGuild = MAX_PER_GUILD, onError = () => {} } = {}) {
    this.#db = db;
    this.#onError = onError;
    this.#now = now;
    this.#retentionMs = retentionMs;
    this.#maxPerGuild = maxPerGuild;
    this.#statements = {
      save: db.prepare(`
        INSERT INTO recent_messages (id, guild_id, channel_id, author_id, author_name, author_avatar, author_bot, webhook_id,
                                     content, attachments, stickers, embeds, reply_to, created_at, edited_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET content = excluded.content, attachments = excluded.attachments,
          stickers = excluded.stickers, embeds = excluded.embeds, edited_at = excluded.edited_at,
          author_name = excluded.author_name, author_avatar = excluded.author_avatar`),
      get: db.prepare("SELECT * FROM recent_messages WHERE id = ?"),
      forget: db.prepare("DELETE FROM recent_messages WHERE id = ?"),
      forgetGuild: db.prepare("DELETE FROM recent_messages WHERE guild_id = ?"),
      forgetChannel: db.prepare("DELETE FROM recent_messages WHERE channel_id = ?"),
      purgeOld: db.prepare("DELETE FROM recent_messages WHERE created_at < ?"),
      guilds: db.prepare("SELECT guild_id, COUNT(*) AS kept FROM recent_messages GROUP BY guild_id"),
      trim: db.prepare(`
        DELETE FROM recent_messages WHERE guild_id = ? AND created_at <= (
          SELECT created_at FROM recent_messages WHERE guild_id = ? ORDER BY created_at DESC LIMIT 1 OFFSET ?)`),
    };
  }

  // Keeps `message` (new, or its latest version after an edit).
  remember(message) {
    if (!message?.id || !(message.guildId ?? message.guild?.id) || !message.channelId) {
      return;
    }
    this.#pending.set(String(message.id), rowOf(message));
    if (this.#pending.size >= FLUSH_AT) {
      try {
        this.flush();
      } catch (error) {
        this.#onError(error);
      }
    } else if (!this.#timer) {
      this.#timer = setTimeout(() => {
        try {
          this.flush();
        } catch (error) {
          this.#onError(error);
        }
      }, FLUSH_MS);
      this.#timer.unref?.();
    }
  }

  // Writes what's waiting. Called on its own; also on shutdown.
  flush() {
    clearTimeout(this.#timer);
    this.#timer = null;
    if (this.#pending.size === 0) {
      return;
    }
    const rows = [...this.#pending.values()];
    this.#pending.clear();
    inTransaction(this.#db, () => {
      for (const row of rows) {
        this.#statements.save.run(
          row.id, row.guildId, row.channelId, row.authorId, row.authorName, row.authorAvatar, row.authorBot, row.webhookId,
          row.content, row.attachments, row.stickers, row.embeds, row.replyTo, row.createdAt, row.editedAt,
        );
      }
    });
  }

  // The kept row for `messageId` (database column names), or undefined.
  recall(messageId) {
    const row = this.#readRow(messageId);
    return row && row.created_at >= this.#now() - this.#retentionMs ? row : undefined;
  }

  #readRow(messageId) {
    const waiting = this.#pending.get(String(messageId));
    if (waiting) {
      return {
        id: waiting.id, guild_id: waiting.guildId, channel_id: waiting.channelId, author_id: waiting.authorId,
        author_name: waiting.authorName, author_avatar: waiting.authorAvatar, author_bot: waiting.authorBot,
        webhook_id: waiting.webhookId, content: waiting.content, attachments: waiting.attachments, stickers: waiting.stickers,
        embeds: waiting.embeds, reply_to: waiting.replyTo, created_at: waiting.createdAt, edited_at: waiting.editedAt,
      };
    }
    const row = this.#statements.get.get(String(messageId));
    return row ? { ...row } : undefined;
  }

  forget(messageId) {
    this.#pending.delete(String(messageId));
    this.#statements.forget.run(String(messageId));
  }

  forgetMany(messageIds) {
    const ids = [...messageIds].map(String);
    ids.forEach((id) => this.#pending.delete(id));
    inTransaction(this.#db, () => ids.forEach((id) => this.#statements.forget.run(id)));
  }

  forgetGuild(guildId) {
    for (const [id, row] of this.#pending) {
      if (row.guildId === guildId) {
        this.#pending.delete(id);
      }
    }
    return Number(this.#statements.forgetGuild.run(String(guildId)).changes);
  }

  forgetChannel(channelId) {
    for (const [id, row] of this.#pending) {
      if (row.channelId === channelId) {
        this.#pending.delete(id);
      }
    }
    return Number(this.#statements.forgetChannel.run(String(channelId)).changes);
  }

  // Deletes messages past the retention time, every server's beyond its cap,
  // and every message of a server for which `keeps(guildId)` is false (it
  // switched the log or the option off). Returns how many went.
  purge(keeps = () => true) {
    this.flush();
    let removed = Number(this.#statements.purgeOld.run(this.#now() - this.#retentionMs).changes);
    for (const { guild_id: guildId, kept } of this.#statements.guilds.all()) {
      if (!keeps(guildId)) {
        removed += Number(this.#statements.forgetGuild.run(guildId).changes);
      } else if (Number(kept) > this.#maxPerGuild) {
        removed += Number(this.#statements.trim.run(guildId, guildId, this.#maxPerGuild).changes);
      }
    }
    return removed;
  }
}

// For tests and custom setups without a database: keeps nothing.
export const noMessageStore = {
  remember() {},
  flush() {},
  recall: () => undefined,
  forget() {},
  forgetMany() {},
  forgetGuild: () => 0,
  forgetChannel: () => 0,
  purge: () => 0,
};
