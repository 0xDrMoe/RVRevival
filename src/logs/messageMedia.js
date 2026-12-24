// The pictures on a message, for the server log: its image attachments,
// pictures from its embeds (a pasted image link, a GIF from the GIF picker)
// and its stickers.
//
// A deleted message's attachments are deleted from Discord with it, so their
// links stop working. saveMessageMedia() downloads them right away (through
// Discord's media proxy first, which often still has a copy, then the file's
// own link) so the log entry can re-upload them. Stickers and embed pictures
// stay online after the message is gone, so they're shown by link.
//
// mediaForEntry() turns that into what a log entry shows: up to 4 pictures in
// a gallery (the entry's embed plus image-only embeds sharing its URL, which
// Discord shows side by side), the rest of the saved files attached below, a
// line per attachment and sticker, and the sticker in the corner.
//
// Nothing is kept: the files only pass through memory on their way to the log
// channel.

import { AttachmentBuilder, EmbedBuilder, StickerFormatType } from "discord.js";

// Discord lets a message carry 10 files and 10 embeds, and shows 4 pictures in one gallery.
export const MAX_FILES = 10;
export const MAX_GALLERY = 4;
// Upload room per message: 20 MB on most servers (10 MB until September
// 2026), 50 MB from boost level 2. A little is left for message.txt; big
// servers are capped so a burst of deletions can't hold too much in memory.
const BUDGET_BYTES = 19 * 1024 * 1024;
const BOOSTED_BUDGET_BYTES = 25 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 10_000;

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|avif|bmp)$/i;

export function isImage(attachment) {
  const type = String(attachment.contentType ?? "").toLowerCase();
  if (type) {
    return type.startsWith("image/") && !type.includes("svg");
  }
  return IMAGE_EXTENSIONS.test(String(attachment.name ?? ""));
}

export const uploadBudget = (guild) => ((guild?.premiumTier ?? 0) >= 2 ? BOOSTED_BUDGET_BYTES : BUDGET_BYTES);

// A file name Discord accepts in "attachment://" links: letters, digits, "-", "_" and ".".
export function safeFileName(name, index) {
  const cleaned = String(name ?? "")
    .replace(/^SPOILER_/i, "")
    .replace(/[^\w.-]+/g, "_")
    .replace(/^[._]+/, "")
    .slice(-80);
  return `${index + 1}-${cleaned || "file"}`;
}

// A message's stickers, each with the picture to show, if it can be shown.
// Lottie stickers (Discord's own animated ones) are drawings, not pictures.
export function stickersOf(message) {
  return [...(message.stickers?.values?.() ?? [])].map((sticker) => {
    const lottie = sticker.format === StickerFormatType.Lottie;
    let url = null;
    if (!lottie) {
      try {
        url = sticker.url ?? null;
      } catch {
        url = null;
      }
    }
    return { id: sticker.id, name: sticker.name ?? "sticker", url, lottie };
  });
}

// Pictures from a message's embeds: a link to an image, a GIF from the GIF
// picker (its still frame), or a bot embed's image. Article thumbnails aren't
// pictures the person posted, so they're left out.
export function embedPicturesOf(message) {
  const pictures = [];
  for (const embed of message.embeds ?? []) {
    const data = embed?.data ?? embed ?? {};
    const type = data.type;
    const thumbnail = data.thumbnail;
    const image = data.image;
    if ((type === "image" || type === "gifv") && thumbnail?.url) {
      pictures.push({ url: thumbnail.proxy_url ?? thumbnail.url, link: data.url ?? thumbnail.url, gif: type === "gifv" });
    } else if (image?.url) {
      pictures.push({ url: image.proxy_url ?? image.url, link: image.url, gif: false });
    }
  }
  return pictures;
}

async function download(fetchFile, urls, maxBytes) {
  for (const url of urls) {
    if (!url) {
      continue;
    }
    try {
      const response = await fetchFile(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
      if (!response.ok) {
        continue;
      }
      const data = Buffer.from(await response.arrayBuffer());
      if (data.length > 0 && data.length <= maxBytes) {
        return data;
      }
    } catch {
      // Try the next link.
    }
  }
  return null;
}

// Downloads `attachments` (a message's, or the ones an edit removed) to
// re-upload them. Images come first, then other files, within the server's
// upload room and Discord's 10 files (`reserved` files are already taken,
// like message.txt). Never throws.
// Returns [{ attachment, image, spoiler, name, data?, reason? }] in the message's order.
export async function saveAttachments(attachments, { guild, fetchFile = fetch, reserved = 1 } = {}) {
  const list = [...(attachments ?? [])].map((attachment, index) => ({
    attachment,
    image: isImage(attachment),
    spoiler: Boolean(attachment.spoiler) || /^SPOILER_/i.test(String(attachment.name ?? "")),
    name: safeFileName(attachment.name, index),
  }));
  let room = uploadBudget(guild);
  let slots = MAX_FILES - reserved;
  const picked = [];
  // Pictures are what people want to see, so they get the room first.
  for (const entry of [...list.filter((item) => item.image), ...list.filter((item) => !item.image)]) {
    const size = entry.attachment.size ?? 0;
    if (slots <= 0) {
      entry.reason = "too many files to keep";
    } else if (size > room) {
      entry.reason = "too large to keep";
    } else {
      room -= size;
      slots -= 1;
      picked.push(entry);
    }
  }
  await Promise.all(
    picked.map(async (entry) => {
      const { attachment } = entry;
      // Allow some slack over the size Discord reported, never past the room left.
      const data = await download(fetchFile, [attachment.proxyURL, attachment.url], (attachment.size ?? 0) + room);
      if (data) {
        entry.data = data;
        room -= Math.max(0, data.length - (attachment.size ?? 0));
      } else {
        entry.reason = "Discord already removed it";
      }
    }),
  );
  return list;
}

const fileLine = (entry, { canAttach }) => {
  const { attachment } = entry;
  const size = attachment.size ? ` · ${formatSize(attachment.size)}` : "";
  const kind = entry.image ? "🖼️" : "📎";
  const status = entry.data && canAttach ? (entry.shown ? "shown below" : "attached below") : (entry.reason ?? (canAttach ? "not kept" : "can't attach files here"));
  return `${kind} ${escapeName(attachment.name ?? "file")}${size} · ${entry.spoiler ? "spoiler · " : ""}${status}`;
};

const escapeName = (name) => String(name).replace(/[\\`*_~|[\]()<>#@]/g, "\\$&");

function formatSize(bytes) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// What a log entry shows for a message's pictures, stickers and files:
//   saved       saveAttachments() results (attachments that were downloaded or not)
//   stickers    stickersOf(message)
//   pictures    embedPicturesOf(message)
//   canAttach   whether the entry can upload files
//   galleryUrl  a link unique to this entry, so its gallery embeds group together
//   color       the entry's colour, for the extra gallery embeds
//   heading     the line above the attachment list
// Returns { lines, image, thumbnail, extraEmbeds, files }: call applyMedia()
// on the entry's embed with it.
export function mediaForEntry({ saved = [], stickers = [], pictures = [], canAttach = true, galleryUrl, color, heading = "Attachments" }) {
  const files = [];
  const gallery = [];
  for (const entry of saved) {
    entry.shown = false;
    if (!entry.data || !canAttach) {
      continue;
    }
    // A spoiler stays hidden: it's attached as a spoiler, never put in the embed.
    const name = entry.spoiler ? `SPOILER_${entry.name}` : entry.name;
    files.push(new AttachmentBuilder(entry.data, { name, description: entry.attachment.description ?? undefined }));
    if (entry.image && !entry.spoiler && gallery.length < MAX_GALLERY) {
      entry.shown = true;
      gallery.push(`attachment://${name}`);
    }
  }
  // Pictures that couldn't be re-uploaded are still shown by link while it lasts.
  for (const entry of saved) {
    if (!entry.shown && entry.image && !entry.spoiler && !(entry.data && canAttach) && entry.reason !== "Discord already removed it" && gallery.length < MAX_GALLERY) {
      const url = entry.attachment.proxyURL ?? entry.attachment.url;
      if (url) {
        entry.shown = true;
        gallery.push(url);
      }
    }
  }
  for (const picture of pictures) {
    if (gallery.length < MAX_GALLERY) {
      gallery.push(picture.url);
    }
  }

  const lines = [];
  if (saved.length > 0) {
    lines.push(`**${heading} (${saved.length})**`);
    for (const entry of saved) {
      lines.push(`- ${fileLine(entry, { canAttach })}`);
    }
  }
  if (pictures.length > 0) {
    lines.push(`**Linked ${pictures.length === 1 ? "picture" : "pictures"}:** ${pictures.map((picture, index) => `[${picture.gif ? "GIF" : "picture"}${pictures.length > 1 ? ` ${index + 1}` : ""}](${picture.link})`).join(" · ")}`);
  }
  if (stickers.length > 0) {
    const named = stickers.map((sticker) => {
      const name = `\`${String(sticker.name).replace(/`/g, "'")}\``;
      if (sticker.lottie) {
        return `${name} (animated, can't be shown as a picture)`;
      }
      return sticker.url ? `[${name}](${sticker.url})` : name;
    });
    lines.push(`**${stickers.length === 1 ? "Sticker" : "Stickers"}:** ${named.join(", ")}`);
  }

  const shownSticker = stickers.find((sticker) => sticker.url)?.url;
  // A sticker alone is shown big; next to other pictures it goes in the corner.
  const image = gallery[0] ?? shownSticker;
  const thumbnail = gallery.length > 0 ? shownSticker : undefined;
  const extraEmbeds = galleryUrl
    ? gallery.slice(1).map((url) => {
        const embed = new EmbedBuilder().setURL(galleryUrl).setImage(url);
        return color === undefined ? embed : embed.setColor(color);
      })
    : [];
  return { lines, image, thumbnail, extraEmbeds, files };
}

// Puts the main picture and the sticker on `embed`. Extra gallery embeds only
// group with it when it carries the same URL.
export function applyMedia(embed, media, galleryUrl) {
  if (media.image) {
    embed.setImage(media.image);
  }
  if (media.thumbnail) {
    embed.setThumbnail(media.thumbnail);
  }
  if (galleryUrl && media.extraEmbeds.length > 0) {
    embed.setURL(galleryUrl);
  }
  return embed;
}
