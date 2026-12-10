// The embed builder's Import from JSON: what it accepts, what it refuses and
// what it leaves out.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { exportFileName, IMPORT_ERRORS, IMPORT_LIMITS, IMPORT_NOTES, IMPORT_TYPES, MAX_JSON_LENGTH, readEmbedJson, writeEmbedJson } from "../src/dashboard/public/embedImport.js";
import { checkMessage, LIMITS } from "../src/messages/embedMessage.js";
import { dashboardSource } from "./helpers/pageSource.js";

const read = (value) => readEmbedJson(typeof value === "string" ? value : JSON.stringify(value));
const codes = (result) => result.errors.map((error) => error.code);
const paths = (result) => result.errors.map((error) => error.path);

describe("shapes it accepts", () => {
  const embed = { title: "Hello", description: "World", color: 5793266 };

  it("one embed on its own", () => {
    const result = read(embed);
    expect(result.errors).toEqual([]);
    expect(result.notes).toEqual([]);
    expect(result.message).toEqual({
      content: "",
      embed: { title: "Hello", url: "", description: "World", color: 5793266, author: { name: "", icon_url: "" }, footer: { text: "" }, image: { url: "" }, thumbnail: { url: "" }, fields: [] },
    });
  });

  it("a message with content and embeds", () => {
    const result = read({ content: " Hey ", embeds: [embed] });
    expect(result.message.content).toBe("Hey");
    expect(result.message.embed.title).toBe("Hello");
  });

  it("a list of embeds, the builder's own shape and a tool's export", () => {
    expect(read([embed]).message.embed.title).toBe("Hello");
    expect(read({ content: "Hi", embed }).message.embed.description).toBe("World");
    const exported = read({ messages: [{ data: { content: null, embeds: [embed], attachments: [] } }, { data: { content: "second" } }] });
    expect(exported.message.embed.title).toBe("Hello");
    expect(exported.notes).toEqual([
      { code: "extraMessages", count: 1 },
      { code: "unsupported", keys: "messages[0].data.attachments" },
    ]);
  });

  it("text only, and every part of an embed", () => {
    expect(read({ content: "Just text" }).message.content).toBe("Just text");
    const full = read({
      title: "T",
      url: "https://example.com/a",
      description: "D",
      color: "#FF0000",
      author: { name: "A", icon_url: "https://example.com/a.png" },
      footer: { text: "F" },
      image: { url: "https://example.com/i.png" },
      thumbnail: { url: "http://example.com/t.png" },
      fields: [{ name: "N", value: "V", inline: true }, { name: "N2", value: "V2" }],
    });
    expect(full.errors).toEqual([]);
    expect(full.message.embed).toEqual({
      title: "T",
      url: "https://example.com/a",
      description: "D",
      color: 0xff0000,
      author: { name: "A", icon_url: "https://example.com/a.png" },
      footer: { text: "F" },
      image: { url: "https://example.com/i.png" },
      thumbnail: { url: "http://example.com/t.png" },
      fields: [{ name: "N", value: "V", inline: true }, { name: "N2", value: "V2", inline: false }],
    });
  });

  it("gives a message the server accepts when it is sent", () => {
    const { message } = read({ content: "Hi", embeds: [{ ...embed, fields: [{ name: "N", value: "V" }] }] });
    expect(checkMessage(message)).toEqual({ content: "Hi", embeds: [{ title: "Hello", description: "World", color: 5793266, fields: [{ name: "N", value: "V", inline: false }] }] });
  });
});

describe("mistakes it reports", () => {
  it("nothing pasted, too much pasted and broken JSON with its place", () => {
    expect(codes(read(""))).toEqual(["empty"]);
    expect(codes(read("   "))).toEqual(["empty"]);
    expect(codes(readEmbedJson(undefined))).toEqual(["empty"]);
    expect(codes(read(`"${"a".repeat(MAX_JSON_LENGTH)}"`))).toEqual(["tooBig"]);
    const broken = read('{\n  "title": "Hello",\n  "description" "World"\n}');
    expect(broken.message).toBeNull();
    expect(broken.errors).toEqual([{ code: "badJson", line: 3, column: 17 }]);
  });

  it("JSON that isn't an embed or a message", () => {
    expect(codes(read("42"))).toEqual(["shape"]);
    expect(codes(read('"text"'))).toEqual(["shape"]);
    expect(codes(read("null"))).toEqual(["shape"]);
    expect(codes(read("[]"))).toEqual(["nothing"]);
    expect(codes(read("{}"))).toEqual(["nothing"]);
    expect(codes(read({ embeds: [] }))).toEqual(["nothing"]);
    expect(codes(read({ color: 5 }))).toEqual(["nothing"]);
    expect(read({ embeds: ["nope"] }).errors).toEqual([{ code: "type", path: "embeds[0]", expected: "object" }]);
    expect(read({ embeds: {} }).errors).toEqual([{ code: "type", path: "embeds", expected: "list" }]);
  });

  it("wrong types, each with its path", () => {
    const result = read({ content: 5, embeds: [{ title: 1, description: [], author: "me", footer: { text: {} }, fields: [{ name: "N", value: "V", inline: "yes" }, "x"] }] });
    expect(result.message).toBeNull();
    expect(result.errors).toEqual([
      { code: "type", path: "content", expected: "text" },
      { code: "type", path: "embeds[0].title", expected: "text" },
      { code: "type", path: "embeds[0].description", expected: "text" },
      { code: "type", path: "embeds[0].author", expected: "object" },
      { code: "type", path: "embeds[0].footer.text", expected: "text" },
      { code: "type", path: "embeds[0].fields[0].inline", expected: "boolean" },
      { code: "type", path: "embeds[0].fields[1]", expected: "object" },
    ]);
  });

  it("Discord's limits", () => {
    const long = (count) => "a".repeat(count);
    expect(read({ title: long(257) }).errors).toEqual([{ code: "tooLong", path: "title", max: 256, length: 257 }]);
    expect(read({ title: long(256) }).errors).toEqual([]);
    expect(paths(read({ content: long(2001), embeds: [{ description: long(4097), author: { name: long(257) }, footer: { text: long(2049) }, fields: [{ name: long(257), value: long(1025) }] }] }))).toEqual([
      "content",
      "embeds[0].description",
      "embeds[0].author.name",
      "embeds[0].footer.text",
      "embeds[0].fields[0].name",
      "embeds[0].fields[0].value",
      undefined, // the total
    ]);
    const fields = (count) => Array.from({ length: count }, () => ({ name: "N", value: "V" }));
    expect(read({ fields: fields(26) }).errors).toEqual([{ code: "tooManyFields", path: "fields", max: 25, count: 26 }]);
    expect(read({ fields: fields(25) }).errors).toEqual([]);
    const total = read({ description: long(4096), footer: { text: long(1900) }, fields: [{ name: "N", value: long(4) }] });
    expect(total.errors).toEqual([{ code: "total", max: 6000, total: 6001 }]);
  });

  it("fields without a name or a value", () => {
    expect(read({ fields: [{ name: "N" }] }).errors).toEqual([{ code: "fieldParts", path: "fields[0]" }]);
    expect(read({ fields: [{ name: " ", value: "V" }] }).errors).toEqual([{ code: "fieldParts", path: "fields[0]" }]);
  });

  it("colors and links", () => {
    for (const color of [-1, 0x1000000, 1.5, "red", "#fff", true]) {
      expect(read({ title: "T", color }).errors, String(color)).toEqual([{ code: "color", path: "color" }]);
    }
    expect(read({ title: "T", color: 0 }).message.embed.color).toBe(0);
    expect(read({ title: "T", color: "5865f2" }).message.embed.color).toBe(0x5865f2);
    expect(read({ title: "T", color: null }).message.embed.color).toBeNull();
    for (const url of ["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "example.com/a.png", "ftp://example.com/a", "https://exa mple.com", "//example.com"]) {
      expect(read({ title: "T", image: { url } }).errors, url).toEqual([{ code: "url", path: "image.url" }]);
    }
    expect(read({ title: "T", url: `https://example.com/${"a".repeat(2000)}` }).errors).toEqual([{ code: "urlLong", path: "url", max: 2000 }]);
    expect(read({ url: "https://example.com", description: "D" }).errors).toEqual([{ code: "urlNeedsTitle", path: "url" }]);
  });
});

describe("what it leaves out, and says so", () => {
  it("more embeds, parts the builder has no place for and names it doesn't know", () => {
    const result = read({
      username: "Bot",
      components: [],
      wat: 1,
      embeds: [
        { title: "T", timestamp: "2026-01-01T00:00:00.000Z", footer: { text: "F", icon_url: "https://example.com/f.png" }, author: { name: "A", url: "https://example.com" }, extra: true, fields: [{ name: "N", value: "V", bold: true }] },
        { title: "Second" },
        { title: "Third" },
      ],
    });
    expect(result.errors).toEqual([]);
    expect(result.message.embed.title).toBe("T");
    expect(result.notes).toEqual([
      { code: "extraEmbeds", count: 2 },
      { code: "unsupported", keys: "username, components, embeds[0].timestamp, embeds[0].author.url, embeds[0].footer.icon_url" },
      { code: "unknown", keys: "wat, embeds[0].extra, embeds[0].fields[0].bold" },
    ]);
  });

  it("keeps a long list of unknown names short", () => {
    const many = Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`k${index}${"x".repeat(100)}`, 1]));
    const [note] = read({ title: "T", ...many }).notes;
    expect(note.code).toBe("unknown");
    expect(note.keys.split(", ")).toHaveLength(13);
    expect(note.keys.endsWith(", …")).toBe(true);
    expect(note.keys.length).toBeLessThan(600);
  });

  it("still lists them next to the mistakes", () => {
    const result = read({ title: 5, wat: 1 });
    expect(codes(result)).toEqual(["type"]);
    expect(result.notes).toEqual([{ code: "unknown", keys: "wat" }]);
  });
});

describe("pasted text is only ever data", () => {
  it("takes nothing from __proto__ or constructor and changes no prototype", () => {
    const result = read('{"__proto__": {"title": "Polluted", "polluted": true}, "constructor": {"prototype": {"polluted": true}}, "description": "D"}');
    expect(result.errors).toEqual([]);
    expect(result.message.embed.title).toBe("");
    expect(result.message.embed.description).toBe("D");
    expect({}.polluted).toBeUndefined();
    expect(result.notes).toEqual([{ code: "unknown", keys: "__proto__, constructor" }]);
  });

  it("keeps markup as plain text", () => {
    const title = '<img src=x onerror="alert(1)">';
    expect(read({ title }).message.embed.title).toBe(title);
  });

  it("the page and the reader never run text as code", () => {
    const reader = readFileSync(new URL("../src/dashboard/public/embedImport.js", import.meta.url), "utf8");
    const page = dashboardSource();
    const card = page.slice(page.indexOf("// Import from JSON"), page.indexOf("const sentList"));
    expect(card.length).toBeGreaterThan(500);
    for (const source of [reader, card]) {
      expect(source).not.toMatch(/\beval\s*\(|new Function|innerHTML|outerHTML|insertAdjacentHTML|document\.write|setTimeout\s*\(\s*["'`]/);
    }
  });
});

describe("in step with the rest", () => {
  it("uses the limits the server checks", () => {
    expect({ ...IMPORT_LIMITS }).toEqual({ ...LIMITS });
  });

  it("every language has every error, note and type", () => {
    const folder = new URL("../src/dashboard/public/locales/", import.meta.url);
    const keys = [...IMPORT_ERRORS.map((code) => `embedJsonErr_${code}`), ...IMPORT_NOTES.map((code) => `embedJsonNote_${code}`), ...IMPORT_TYPES.map((type) => `embedJsonType_${type}`)];
    for (const file of readdirSync(folder)) {
      const strings = JSON.parse(readFileSync(new URL(file, folder), "utf8"));
      for (const key of keys) {
        expect(strings, `${file} ${key}`).toHaveProperty(key);
      }
    }
    const named = Object.keys(JSON.parse(readFileSync(new URL("en.json", folder), "utf8"))).filter((key) => /^embedJson(Err|Note|Type)_/.test(key));
    expect(named.sort()).toEqual([...keys].sort());
  });

  it("the page has the box, Validate and Import", () => {
    const page = dashboardSource();
    expect(page).toContain('import { exportFileName, MAX_JSON_LENGTH, readEmbedJson, writeEmbedJson } from "./embedImport.js";');
    expect(page).toMatch(/id: "embedJson"/);
    expect(page).toContain('t("embedJsonValidate")');
    expect(page).toContain('t("embedJsonImport")');
  });
});

describe("export as JSON", () => {
  const blank = { title: "", url: "", description: "", color: null, author: { name: "", icon_url: "" }, footer: { text: "" }, image: { url: "" }, thumbnail: { url: "" }, fields: [] };
  const full = {
    content: "Hey @everyone\nsecond line",
    embed: {
      title: "Server rules",
      url: "https://example.com/rules",
      description: 'Be kind. "Quotes", <b>markup</b> and emoji 🦋 stay as they are.',
      color: 0,
      author: { name: "Rabble", icon_url: "https://example.com/icon.png" },
      footer: { text: "Updated today" },
      image: { url: "https://example.com/banner.png" },
      thumbnail: { url: "https://example.com/thumb.png" },
      fields: [
        { name: "One", value: "First", inline: true },
        { name: "Two", value: "Second", inline: false },
      ],
    },
  };

  it("writes a Discord message: content and embeds", () => {
    const json = JSON.parse(writeEmbedJson(full));
    expect(Object.keys(json)).toEqual(["content", "embeds"]);
    expect(json.embeds).toHaveLength(1);
    expect(json.embeds[0]).toEqual(full.embed);
  });

  it("an export imports back as the same message, with nothing left out", () => {
    const cases = [
      full,
      { content: "Only text", embed: blank },
      { content: "", embed: { ...blank, description: "Only a description" } },
      { content: "", embed: { ...blank, title: "Colored", color: 0xff73fa } },
      { content: "", embed: { ...blank, image: { url: "https://example.com/a.png" } } },
      { content: "", embed: { ...blank, fields: [{ name: "A", value: "B", inline: false }] } },
    ];
    for (const message of cases) {
      const result = readEmbedJson(writeEmbedJson(message));
      expect(result.errors).toEqual([]);
      expect(result.notes).toEqual([]);
      expect(result.message).toEqual(message);
      expect(() => checkMessage(result.message)).not.toThrow();
    }
  });

  it("writes only what is filled in", () => {
    expect(JSON.parse(writeEmbedJson({ content: " Hi ", embed: blank }))).toEqual({ content: "Hi" });
    expect(JSON.parse(writeEmbedJson({ content: "", embed: { ...blank, title: "T", fields: [{ name: "", value: "", inline: false }] } }))).toEqual({ embeds: [{ title: "T" }] });
    // A color with nothing to show is not an embed.
    expect(JSON.parse(writeEmbedJson({ content: "Hi", embed: { ...blank, color: 255 } }))).toEqual({ content: "Hi" });
  });

  it("gives nothing for an empty builder", () => {
    expect(writeEmbedJson({ content: "", embed: blank })).toBeNull();
    expect(writeEmbedJson({ content: "  ", embed: { ...blank, color: 255 } })).toBeNull();
    expect(writeEmbedJson(null)).toBeNull();
  });

  it("names the file after the title", () => {
    expect(exportFileName(full)).toBe("embed-server-rules.json");
    expect(exportFileName({ embed: { title: "Événement: ../../etc/passwd <x>" } })).toBe("embed-evenement-etc-passwd-x.json");
    expect(exportFileName({ embed: { title: "🦋🦋" } })).toBe("embed.json");
    expect(exportFileName({ embed: { title: "a".repeat(200) } })).toBe(`embed-${"a".repeat(40)}.json`);
    expect(exportFileName(null)).toBe("embed.json");
  });

  it("the page has Copy and Download, in every language", () => {
    const page = dashboardSource();
    const keys = ["embedExportCopy", "embedExportDownload", "embedExportCopied", "embedExportEmpty", "embedExportCopyFailed"];
    for (const key of keys) {
      expect(page).toContain(`t("${key}")`);
    }
    const folder = new URL("../src/dashboard/public/locales/", import.meta.url);
    for (const file of readdirSync(folder)) {
      const strings = JSON.parse(readFileSync(new URL(file, folder), "utf8"));
      for (const key of keys) {
        expect(strings, `${file} ${key}`).toHaveProperty(key);
      }
    }
  });
});
