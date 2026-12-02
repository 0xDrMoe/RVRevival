// Message link previews: when someone posts a link to a message in this
// server (https://discord.com/channels/<server>/<channel>/<message>), the bot
// shows what it says, who wrote it and when, with a Jump button. Discord shows
// nothing for these links on its own. Off until Setting.LINK_PREVIEWS is on.
//
// Privacy: a message is only previewed when the person who posted the link can
// read it, and the channel it came from is one @everyone can see, or the same
// channel (or its thread or parent) as the link. Age-restricted messages are
// only previewed in age-restricted channels. Links in <angle brackets>, from
// bots and to other servers are ignored. At most 2 previews per message and
// a few per channel every 10 seconds, so links can't be used to flood.

import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, PermissionFlagsBits } from "discord.js";
import { accentColor } from "../branding/branding.js";
import { BRAND_COLOR } from "../guilds/guildJoin.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { Setting } from "../settings/guildSettings.js";

export const MAX_PREVIEWS_PER_MESSAGE = 2;
const PREVIEWS_PER_CHANNEL = 4;
const CHANNEL_WINDOW_MS = 10_000;
const LINK = /(<)?https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/channels\/(\d{17,20})\/(\d{17,20})\/(\d{17,20})(>)?/g;
const IMAGE = /\.(?:png|jpe?g|gif|webp)(?:\?|$)/i;
const READ = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory];

// The message links in `content` worth previewing: same server, not wrapped
// in <…>, each once, at most MAX_PREVIEWS_PER_MESSAGE.
export function findMessageLinks(content, guildId) {
  const links = [];
  for (const match of String(content ?? "").matchAll(LINK)) {
    const [, open, linkGuildId, channelId, messageId, close] = match;
    if ((open && close) || linkGuildId !== guildId || links.some((link) => link.messageId === messageId)) {
      continue;
    }
    links.push({ channelId, messageId });
    if (links.length === MAX_PREVIEWS_PER_MESSAGE) {
      break;
    }
  }
  return links;
}

const isNsfw = (channel) => Boolean(channel?.nsfw ?? channel?.parent?.nsfw);
// The channel itself, or the channel a thread is in.
const home = (channel) => (channel?.isThread?.() ? channel.parentId : channel?.id);

// Whether the message in `source` may be shown in `target` for `member` (see the top).
export function mayPreview({ source, target, member, guild }) {
  if (!source?.permissionsFor || !member) {
    return false;
  }
  if (!source.permissionsFor(member)?.has(READ)) {
    return false;
  }
  if (!source.permissionsFor(guild.members.me)?.has(READ)) {
    return false;
  }
  if (isNsfw(source) && !isNsfw(target)) {
    return false;
  }
  const everyoneCanSee = Boolean(source.permissionsFor(guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel));
  return everyoneCanSee || home(source) === home(target);
}

// The first picture in a message, from its files or its embeds.
function firstImage(message) {
  const file = [...(message.attachments?.values?.() ?? [])].find(
    (attachment) => attachment.contentType?.startsWith("image/") || IMAGE.test(attachment.name ?? attachment.url ?? ""),
  );
  if (file) {
    return file.url;
  }
  const embed = (message.embeds ?? []).find((item) => item.image?.url || item.thumbnail?.url);
  return embed?.image?.url ?? embed?.thumbnail?.url ?? null;
}

// The preview: author, the whole text (a message is at most 4,000
// characters, which an embed holds), the first picture, channel and date.
export function buildPreview(message, { language = "en", color } = {}) {
  const text = (key, values) => translate(language, key, values);
  const author = message.member?.displayName ?? message.author?.globalName ?? message.author?.username ?? "?";
  let description = message.content?.trim() ?? "";
  if (!description) {
    const embed = (message.embeds ?? [])[0];
    description = [embed?.title, embed?.description].filter(Boolean).join("\n").trim();
  }
  const files = [...(message.attachments?.values?.() ?? [])].map((attachment) => attachment.name).filter(Boolean);
  if (!description && files.length > 0) {
    description = text("linkPreviewFiles", { files: files.join(", ") });
  }
  const embed = new EmbedBuilder()
    .setColor(color ?? 0x5865f2)
    .setAuthor({ name: author, iconURL: message.author?.displayAvatarURL?.() ?? undefined })
    .setDescription(description.slice(0, 4096) || text("linkPreviewEmpty"))
    .setFooter({ text: `#${message.channel?.name ?? "?"}` })
    .setTimestamp(message.createdTimestamp ?? null);
  const image = firstImage(message);
  if (image) {
    embed.setImage(image);
  }
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(text("linkPreviewJump")).setURL(message.url),
  );
  return { embeds: [embed], components: [row] };
}

// Options: guildSettings, logger, forcedLanguage
export function createLinkPreviews({ guildSettings, logger, forcedLanguage, now = Date.now }) {
  // channel ID -> times previews were posted there, for the flood limit.
  const recent = new Map();

  function allowed(channelId) {
    const since = now() - CHANNEL_WINDOW_MS;
    const times = (recent.get(channelId) ?? []).filter((at) => at > since);
    if (times.length >= PREVIEWS_PER_CHANNEL) {
      recent.set(channelId, times);
      return false;
    }
    times.push(now());
    recent.set(channelId, times);
    if (recent.size > 5000) {
      recent.clear();
    }
    return true;
  }

  async function messageCreated(message) {
    const guild = message.guild;
    if (!guild || message.author?.bot || message.webhookId || !message.content?.includes("/channels/")) {
      return;
    }
    if (guildSettings.get(guild.id, Setting.LINK_PREVIEWS) !== true) {
      return;
    }
    const target = message.channel;
    if (!target?.permissionsFor?.(guild.members.me)?.has([PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
      return;
    }
    const member = message.member ?? (await guild.members.fetch(message.author.id).catch(() => null));
    const language = pickLanguage(guild.preferredLocale, forcedLanguage);
    for (const link of findMessageLinks(message.content, guild.id)) {
      const source = guild.channels.cache.get(link.channelId) ?? (await guild.channels.fetch(link.channelId).catch(() => null));
      if (!mayPreview({ source, target, member, guild })) {
        continue;
      }
      const linked = await source.messages?.fetch(link.messageId).catch(() => null);
      if (!linked || !allowed(target.id)) {
        continue;
      }
      await target
        .send({
          ...buildPreview(linked, { language, color: accentColor(guildSettings, guild.id, BRAND_COLOR) }),
          reply: { messageReference: message.id, failIfNotExists: false },
          allowedMentions: { parse: [], repliedUser: false },
        })
        .catch((error) => logger.warn("Couldn't post a message link preview", { guildId: guild.id, error }));
    }
  }

  return { messageCreated };
}
