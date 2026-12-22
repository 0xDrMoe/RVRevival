// Messages written in the dashboard's embed builder: some text and up to ten
// embeds, checked against Discord's limits before the bot posts or edits them.

export const LIMITS = Object.freeze({
  content: 2000,
  title: 256,
  description: 4096,
  authorName: 256,
  footerText: 2048,
  fields: 25,
  fieldName: 256,
  fieldValue: 1024,
  // Embeds in one message.
  embeds: 10,
  // The text of all the message's embeds together.
  total: 6000,
  url: 2000,
});

export class InvalidMessage extends Error {
  name = "InvalidMessage";
}

const text = (value) => (typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : "");

function url(value, what) {
  const trimmed = text(value);
  if (!trimmed) {
    return null;
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new InvalidMessage(`The ${what} must be a full link starting with https://.`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new InvalidMessage(`The ${what} must be a full link starting with https://.`);
  }
  if (trimmed.length > LIMITS.url) {
    throw new InvalidMessage(`The ${what} is too long.`);
  }
  return trimmed;
}

function limited(value, max, what) {
  const trimmed = text(value);
  if (trimmed.length > max) {
    throw new InvalidMessage(`The ${what} is at most ${max} characters.`);
  }
  return trimmed;
}

// How many characters of an embed count towards Discord's total.
const embedLength = (embed) =>
  [embed.title, embed.description, embed.author?.name, embed.footer?.text, ...(embed.fields ?? []).flatMap((field) => [field.name, field.value])]
    .filter(Boolean)
    .reduce((sum, part) => sum + part.length, 0);

// Refuses embeds whose text together is more than one message may hold.
export function checkEmbedsTotal(embeds) {
  const total = embeds.reduce((sum, embed) => sum + embedLength(embed), 0);
  if (total > LIMITS.total) {
    const whose = embeds.length > 1 ? "the embeds'" : "the embed's";
    throw new InvalidMessage(`All ${whose} text together is at most ${LIMITS.total} characters (now ${total}).`);
  }
}

// The message's embeds as sent: a list, or the single `embed` that /embed and
// dashboard pages opened before the builder held several still send.
function embedList(value) {
  if (value.embeds === undefined || value.embeds === null) {
    return value.embed ? [value.embed] : [];
  }
  if (!Array.isArray(value.embeds)) {
    throw new InvalidMessage("The embeds must be a list.");
  }
  return value.embeds;
}

// Checks { content, embeds } from the dashboard. Returns the Discord message
// body with empty parts, and embeds with nothing in them, left out.
export function checkMessage(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new InvalidMessage("Send the message as an object.");
  }
  const content = limited(value.content, LIMITS.content, "message text");
  const list = embedList(value);
  const embeds = list
    .map((embed, index) => {
      try {
        return checkEmbed(embed);
      } catch (error) {
        // Say which one, by its number in the builder.
        if (error instanceof InvalidMessage && list.length > 1) {
          throw new InvalidMessage(`Embed ${index + 1}: ${error.message}`);
        }
        throw error;
      }
    })
    .filter(Boolean);
  if (!content && embeds.length === 0) {
    throw new InvalidMessage("Write some text or fill in an embed.");
  }
  if (embeds.length > LIMITS.embeds) {
    throw new InvalidMessage(`A message has at most ${LIMITS.embeds} embeds.`);
  }
  checkEmbedsTotal(embeds);
  return { content, embeds };
}

// Checks one embed. Returns it in Discord's shape, or null when nothing in it
// would show.
export function checkEmbed(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new InvalidMessage("The embed must be an object.");
  }
  const embed = {};
  const title = limited(value.title, LIMITS.title, "title");
  if (title) {
    embed.title = title;
  }
  const link = url(value.url, "title link");
  if (link) {
    if (!title) {
      throw new InvalidMessage("A title link needs a title.");
    }
    embed.url = link;
  }
  const description = limited(value.description, LIMITS.description, "description");
  if (description) {
    embed.description = description;
  }
  if (value.color !== null && value.color !== undefined) {
    if (!Number.isInteger(value.color) || value.color < 0 || value.color > 0xffffff) {
      throw new InvalidMessage("Pick a color.");
    }
    embed.color = value.color;
  }
  const authorName = limited(value.author?.name, LIMITS.authorName, "author");
  if (authorName) {
    embed.author = { name: authorName };
    const authorIcon = url(value.author?.icon_url, "author icon");
    if (authorIcon) {
      embed.author.icon_url = authorIcon;
    }
  }
  const footerText = limited(value.footer?.text, LIMITS.footerText, "footer");
  if (footerText) {
    embed.footer = { text: footerText };
  }
  const image = url(value.image?.url, "image");
  if (image) {
    embed.image = { url: image };
  }
  const thumbnail = url(value.thumbnail?.url, "thumbnail");
  if (thumbnail) {
    embed.thumbnail = { url: thumbnail };
  }
  const fields = Array.isArray(value.fields) ? value.fields : [];
  if (fields.length > LIMITS.fields) {
    throw new InvalidMessage(`An embed has at most ${LIMITS.fields} fields.`);
  }
  const checkedFields = fields
    .map((field) => ({
      name: limited(field?.name, LIMITS.fieldName, "field name"),
      value: limited(field?.value, LIMITS.fieldValue, "field value"),
      inline: field?.inline === true,
    }))
    .filter((field) => field.name || field.value);
  if (checkedFields.some((field) => !field.name || !field.value)) {
    throw new InvalidMessage("Each field needs a name and a value.");
  }
  if (checkedFields.length > 0) {
    embed.fields = checkedFields;
  }
  checkEmbedsTotal([embed]);
  // Only a color, or nothing, isn't an embed Discord will show.
  const visible = ["title", "description", "author", "footer", "image", "thumbnail", "fields"].some((key) => key in embed);
  return visible ? embed : null;
}

// One posted embed with every part the editor has a box for.
const editableEmbed = (embed) => ({
  title: embed.title ?? "",
  url: embed.url ?? "",
  description: embed.description ?? "",
  color: Number.isInteger(embed.color) ? embed.color : null,
  author: { name: embed.author?.name ?? "", icon_url: embed.author?.icon_url ?? "" },
  footer: { text: embed.footer?.text ?? "" },
  image: { url: embed.image?.url ?? "" },
  thumbnail: { url: embed.thumbnail?.url ?? "" },
  fields: (embed.fields ?? []).map((field) => ({ name: field.name, value: field.value, inline: Boolean(field.inline) })),
});

// What the editor shows for a message the bot posted: its text and embeds.
// Previews Discord added for links in the text aren't the bot's own embeds
// (those are "rich"), and Discord adds them again by itself.
export function editableMessage(message) {
  return {
    content: message.content ?? "",
    embeds: (message.embeds ?? []).filter((embed) => (embed.type ?? "rich") === "rich").map(editableEmbed),
  };
}

// A short label for the list of sent messages.
export function messageSummary(body) {
  const first = (pick) => body.embeds.map(pick).find(Boolean);
  const label = first((embed) => embed.title || embed.author?.name) || body.content || first((embed) => embed.description) || "Embed";
  return label.replace(/\s+/g, " ").slice(0, 100);
}

// "https://discord.com/channels/<guild>/<channel>/<message>" → its IDs.
export function parseMessageLink(link) {
  const match = typeof link === "string" && link.trim().match(/^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/channels\/(\d{17,20})\/(\d{17,20})\/(\d{17,20})\/?$/);
  return match ? { guildId: match[1], channelId: match[2], messageId: match[3] } : null;
}
