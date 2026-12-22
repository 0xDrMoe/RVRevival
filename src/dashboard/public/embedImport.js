// Reads JSON pasted into the embed builder's import box and turns it into the
// builder's own message ({ content, embeds }). The text is only ever parsed with
// JSON.parse and read as plain data: nothing in it is run, and only the parts
// named below are copied out, each checked for its type and Discord's limits.
//
// Shapes understood:
//   one embed            { "title": "…", "description": "…" }
//   a message            { "content": "…", "embeds": [ { … } ] }
//   a list of embeds     [ { … } ]
//   a message, one embed { "content": "…", "embed": { … } }
//   a tool's export      { "messages": [ { "data": { "content": "…", "embeds": [ … ] } } ] }
//
// The builder holds one message with up to ten embeds (Discord's limit), so
// anything else that is valid in Discord (more messages, a timestamp, a footer
// icon…) is left out and listed in `notes`, and anything that isn't part of a
// Discord message at all is listed as not recognised.

// The same numbers as LIMITS in src/messages/embedMessage.js, which checks the
// message again when it is sent (tests/embedImport.test.js keeps them equal).
export const IMPORT_LIMITS = Object.freeze({
  content: 2000,
  title: 256,
  description: 4096,
  authorName: 256,
  footerText: 2048,
  fields: 25,
  fieldName: 256,
  fieldValue: 1024,
  embeds: 10,
  total: 6000,
  url: 2000,
});

// Far more than the biggest message Discord takes; stops a huge paste from
// freezing the page.
export const MAX_JSON_LENGTH = 100_000;

// Every error and note this file can give, so the page's language files can be
// checked against it.
export const IMPORT_ERRORS = Object.freeze(["empty", "tooBig", "badJson", "badJsonPlain", "shape", "nothing", "type", "tooLong", "tooManyFields", "fieldParts", "url", "urlLong", "color", "urlNeedsTitle", "total"]);
export const IMPORT_NOTES = Object.freeze(["extraEmbeds", "extraMessages", "unsupported", "unknown"]);
export const IMPORT_TYPES = Object.freeze(["text", "object", "list", "boolean"]);

// Valid in Discord, but the builder has no place for them.
const MESSAGE_UNSUPPORTED = new Set(["username", "avatar_url", "tts", "allowed_mentions", "components", "attachments", "files", "flags", "thread_name", "applied_tags", "poll", "message_reference", "sticker_ids", "nonce"]);
const EMBED_UNSUPPORTED = new Set(["timestamp", "type", "video", "provider"]);
const PART_UNSUPPORTED = {
  author: new Set(["url", "proxy_icon_url"]),
  footer: new Set(["icon_url", "proxy_icon_url"]),
  image: new Set(["proxy_url", "height", "width"]),
  thumbnail: new Set(["proxy_url", "height", "width"]),
};
const PART_KNOWN = {
  author: ["name", "icon_url"],
  footer: ["text"],
  image: ["url"],
  thumbnail: ["url"],
};
const EMBED_KNOWN = ["title", "url", "description", "color", "author", "footer", "image", "thumbnail", "fields"];
const MESSAGE_KEYS = ["content", "embeds", "embed", "messages", "data"];

// How many names one note lists, and how long a name may be shown.
const MAX_LISTED_KEYS = 12;
const MAX_KEY_LENGTH = 40;

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const has = (object, key) => Object.hasOwn(object, key) && object[key] !== null && object[key] !== undefined;
const join = (path, key) => (path ? `${path}.${key}` : key);
const clean = (value) => value.replace(/\r\n?/g, "\n").trim();
// Whether Discord would show anything for an embed; a color alone shows nothing.
const shows = (embed) =>
  Boolean(embed.title || embed.description || embed.author.name || embed.footer.text || embed.image.url || embed.thumbnail.url || embed.fields.length > 0);
const textLength = (embed) =>
  [embed.title, embed.description, embed.author.name, embed.footer.text, ...embed.fields.flatMap((entry) => [entry.name, entry.value])].reduce((sum, part) => sum + part.length, 0);

// Where JSON.parse gave up, as a line and column, when the browser says.
function parsePosition(text, error) {
  const message = String(error?.message ?? "");
  const lineColumn = message.match(/line (\d+) column (\d+)/);
  if (lineColumn) {
    return { line: Number(lineColumn[1]), column: Number(lineColumn[2]) };
  }
  const position = message.match(/position (\d+)/);
  if (!position) {
    return null;
  }
  const before = text.slice(0, Number(position[1]));
  const lines = before.split("\n");
  return { line: lines.length, column: lines.at(-1).length + 1 };
}

// Checks pasted JSON. Returns { errors, notes, message }: `message` is the
// builder's { content, embeds } when there are no errors, else null. Errors and
// notes are { code, ...values } for the page to put into words.
export function readEmbedJson(source) {
  const errors = [];
  const notes = [];
  const fail = (code, values = {}) => ({ errors: [{ code, ...values }], notes: [], message: null });

  const text = typeof source === "string" ? source.trim() : "";
  if (!text) {
    return fail("empty");
  }
  if (text.length > MAX_JSON_LENGTH) {
    return fail("tooBig", { max: MAX_JSON_LENGTH });
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const position = parsePosition(text, error);
    return position ? fail("badJson", position) : fail("badJsonPlain");
  }

  const unsupported = [];
  const unknown = [];
  const leftOut = (object, path, known, unsupportedKeys) => {
    for (const key of Object.keys(object)) {
      if (known.includes(key)) {
        continue;
      }
      // A null is what tools write for "not set": nothing was left out.
      if (object[key] === null) {
        continue;
      }
      (unsupportedKeys.has(key) ? unsupported : unknown).push(join(path, key.slice(0, MAX_KEY_LENGTH)));
    }
  };

  // --- Find the message and its embeds, whatever the shape. ---
  let message = parsed;
  let path = "";
  if (isObject(message) && has(message, "messages")) {
    if (!Array.isArray(message.messages)) {
      return fail("type", { path: "messages", expected: "list" });
    }
    if (message.messages.length === 0) {
      return fail("nothing");
    }
    if (message.messages.length > 1) {
      notes.push({ code: "extraMessages", count: message.messages.length - 1 });
    }
    path = "messages[0]";
    message = message.messages[0];
  }
  if (isObject(message) && has(message, "data") && !has(message, "embeds") && !has(message, "content")) {
    path = join(path, "data");
    message = message.data;
  }

  let content = "";
  // The embeds to read, each with where it is in the JSON.
  let sources = [];
  const takeList = (list, where) => {
    if (list.length > IMPORT_LIMITS.embeds) {
      notes.push({ code: "extraEmbeds", count: list.length - IMPORT_LIMITS.embeds, max: IMPORT_LIMITS.embeds });
    }
    sources = list.slice(0, IMPORT_LIMITS.embeds).map((source, index) => ({ source, path: `${where}[${index}]` }));
  };
  if (Array.isArray(message)) {
    // A bare list of embeds.
    if (message.length === 0) {
      return fail("nothing");
    }
    takeList(message, path);
  } else if (!isObject(message)) {
    return path ? fail("type", { path, expected: "object" }) : fail("shape");
  } else if (MESSAGE_KEYS.some((key) => Object.hasOwn(message, key))) {
    leftOut(message, path, MESSAGE_KEYS, MESSAGE_UNSUPPORTED);
    if (has(message, "content")) {
      const where = join(path, "content");
      if (typeof message.content !== "string") {
        errors.push({ code: "type", path: where, expected: "text" });
      } else {
        content = clean(message.content);
        if (content.length > IMPORT_LIMITS.content) {
          errors.push({ code: "tooLong", path: where, max: IMPORT_LIMITS.content, length: content.length });
        }
      }
    }
    if (has(message, "embeds")) {
      const where = join(path, "embeds");
      if (!Array.isArray(message.embeds)) {
        errors.push({ code: "type", path: where, expected: "list" });
      } else {
        takeList(message.embeds, where);
      }
    } else if (has(message, "embed")) {
      sources = [{ source: message.embed, path: join(path, "embed") }];
    }
  } else {
    // One embed on its own.
    sources = [{ source: message, path }];
  }

  // --- Check the embeds. ---
  const readText = (object, key, where, max) => {
    if (!has(object, key)) {
      return "";
    }
    if (typeof object[key] !== "string") {
      errors.push({ code: "type", path: where, expected: "text" });
      return "";
    }
    const value = clean(object[key]);
    if (value.length > max) {
      errors.push({ code: "tooLong", path: where, max, length: value.length });
    }
    return value;
  };
  const readUrl = (object, key, where) => {
    if (!has(object, key)) {
      return "";
    }
    if (typeof object[key] !== "string") {
      errors.push({ code: "type", path: where, expected: "text" });
      return "";
    }
    const value = object[key].trim();
    if (!value) {
      return "";
    }
    let link = null;
    try {
      link = new URL(value);
    } catch {
      // Not a link at all.
    }
    // Only web links: never javascript:, data: or anything else a browser could act on.
    if (!link || (link.protocol !== "https:" && link.protocol !== "http:") || /\s/.test(value)) {
      errors.push({ code: "url", path: where });
      return "";
    }
    if (value.length > IMPORT_LIMITS.url) {
      errors.push({ code: "urlLong", path: where, max: IMPORT_LIMITS.url });
      return "";
    }
    return value;
  };
  const readEmbed = ({ source, path: embedPath }) => {
    const embed = { title: "", url: "", description: "", color: null, author: { name: "", icon_url: "" }, footer: { text: "" }, image: { url: "" }, thumbnail: { url: "" }, fields: [] };
    if (!isObject(source)) {
      errors.push({ code: "type", path: embedPath, expected: "object" });
      return embed;
    }
    const at = (key) => join(embedPath, key);
    const readPart = (key) => {
      if (!has(source, key)) {
        return null;
      }
      if (!isObject(source[key])) {
        errors.push({ code: "type", path: at(key), expected: "object" });
        return null;
      }
      leftOut(source[key], at(key), PART_KNOWN[key], PART_UNSUPPORTED[key]);
      return source[key];
    };

    leftOut(source, embedPath, EMBED_KNOWN, EMBED_UNSUPPORTED);
    embed.title = readText(source, "title", at("title"), IMPORT_LIMITS.title);
    embed.url = readUrl(source, "url", at("url"));
    if (embed.url && !embed.title) {
      errors.push({ code: "urlNeedsTitle", path: at("url") });
    }
    embed.description = readText(source, "description", at("description"), IMPORT_LIMITS.description);

    if (has(source, "color")) {
      const color = source.color;
      const hex = typeof color === "string" ? color.trim().match(/^#?([0-9a-f]{6})$/i) : null;
      if (hex) {
        embed.color = Number.parseInt(hex[1], 16);
      } else if (Number.isInteger(color) && color >= 0 && color <= 0xffffff) {
        embed.color = color;
      } else {
        errors.push({ code: "color", path: at("color") });
      }
    }

    const author = readPart("author");
    if (author) {
      embed.author.name = readText(author, "name", at("author.name"), IMPORT_LIMITS.authorName);
      embed.author.icon_url = readUrl(author, "icon_url", at("author.icon_url"));
    }
    const footer = readPart("footer");
    if (footer) {
      embed.footer.text = readText(footer, "text", at("footer.text"), IMPORT_LIMITS.footerText);
    }
    const image = readPart("image");
    if (image) {
      embed.image.url = readUrl(image, "url", at("image.url"));
    }
    const thumbnail = readPart("thumbnail");
    if (thumbnail) {
      embed.thumbnail.url = readUrl(thumbnail, "url", at("thumbnail.url"));
    }

    if (has(source, "fields")) {
      const list = source.fields;
      if (!Array.isArray(list)) {
        errors.push({ code: "type", path: at("fields"), expected: "list" });
      } else if (list.length > IMPORT_LIMITS.fields) {
        errors.push({ code: "tooManyFields", path: at("fields"), max: IMPORT_LIMITS.fields, count: list.length });
      } else {
        list.forEach((entry, index) => {
          const where = `${at("fields")}[${index}]`;
          if (!isObject(entry)) {
            errors.push({ code: "type", path: where, expected: "object" });
            return;
          }
          leftOut(entry, where, ["name", "value", "inline"], new Set());
          const before = errors.length;
          const name = readText(entry, "name", `${where}.name`, IMPORT_LIMITS.fieldName);
          const value = readText(entry, "value", `${where}.value`, IMPORT_LIMITS.fieldValue);
          if (has(entry, "inline") && typeof entry.inline !== "boolean") {
            errors.push({ code: "type", path: `${where}.inline`, expected: "boolean" });
          }
          if (errors.length === before && (!name || !value)) {
            errors.push({ code: "fieldParts", path: where });
          }
          embed.fields.push({ name, value, inline: entry.inline === true });
        });
      }
    }
    return embed;
  };

  const embeds = sources.map(readEmbed);
  // Discord counts the text of all the message's embeds together.
  const total = embeds.reduce((sum, embed) => sum + textLength(embed), 0);
  if (total > IMPORT_LIMITS.total) {
    errors.push({ code: "total", max: IMPORT_LIMITS.total, total });
  }

  const list = (keys) => {
    const unique = [...new Set(keys)];
    return { keys: unique.slice(0, MAX_LISTED_KEYS).join(", ") + (unique.length > MAX_LISTED_KEYS ? ", …" : "") };
  };
  if (unsupported.length > 0) {
    notes.push({ code: "unsupported", ...list(unsupported) });
  }
  if (unknown.length > 0) {
    notes.push({ code: "unknown", ...list(unknown) });
  }
  if (errors.length > 0) {
    return { errors, notes, message: null };
  }

  const shown = embeds.filter(shows);
  if (!content && shown.length === 0) {
    return { errors: [{ code: "nothing" }], notes, message: null };
  }
  return { errors, notes, message: { content, embeds: shown } };
}

// One of the builder's embeds with only what is filled in, or null when it
// would show nothing in Discord.
function writeEmbed(source) {
  const text = (value) => (typeof value === "string" ? clean(value) : "");
  const embed = {};
  const put = (key, value) => {
    if (value) {
      embed[key] = value;
    }
  };
  put("title", text(source.title));
  put("url", text(source.url));
  put("description", text(source.description));
  if (Number.isInteger(source.color) && source.color >= 0 && source.color <= 0xffffff) {
    embed.color = source.color;
  }
  const authorName = text(source.author?.name);
  const authorIcon = text(source.author?.icon_url);
  if (authorName || authorIcon) {
    embed.author = { ...(authorName ? { name: authorName } : {}), ...(authorIcon ? { icon_url: authorIcon } : {}) };
  }
  put("footer", text(source.footer?.text) ? { text: text(source.footer.text) } : null);
  put("image", text(source.image?.url) ? { url: text(source.image.url) } : null);
  put("thumbnail", text(source.thumbnail?.url) ? { url: text(source.thumbnail.url) } : null);
  // Rows left empty in the builder are not fields; a half-filled one is kept,
  // so nothing typed is lost (Import then says what it still needs).
  const fields = (Array.isArray(source.fields) ? source.fields : [])
    .map((field) => ({ name: text(field?.name), value: text(field?.value), inline: field?.inline === true }))
    .filter((field) => field.name || field.value);
  if (fields.length > 0) {
    embed.fields = fields;
  }
  return Object.keys(embed).some((key) => key !== "color") ? embed : null;
}

const embedsOf = (message) => (Array.isArray(message?.embeds) ? message.embeds.filter(isObject) : []);

// The builder's message ({ content, embeds }) as the JSON Discord and other
// embed tools use: { "content": "…", "embeds": [ { … } ] }. Only what is
// filled in is written, so readEmbedJson gives the same message back. Returns
// null when there is nothing to export.
export function writeEmbedJson(message) {
  const content = typeof message?.content === "string" ? clean(message.content) : "";
  const embeds = embedsOf(message).map(writeEmbed).filter(Boolean);
  if (!content && embeds.length === 0) {
    return null;
  }
  return JSON.stringify({ ...(content ? { content } : {}), ...(embeds.length > 0 ? { embeds } : {}) }, null, 2);
}

// A file name for the export, from the first embed title there is:
// "Server rules!" → "embed-server-rules.json".
export function exportFileName(message) {
  const title = embedsOf(message).find((embed) => typeof embed.title === "string" && embed.title.trim())?.title ?? "";
  const slug = title
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return slug ? `embed-${slug}.json` : "embed.json";
}
