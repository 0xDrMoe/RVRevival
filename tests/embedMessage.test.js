import { describe, expect, it } from "vitest";
import { checkMessage, editableMessage, InvalidMessage, LIMITS, messageSummary, parseMessageLink } from "../src/messages/embedMessage.js";
import { SentMessageStore, SENT_KEEP } from "../src/messages/sentMessageStore.js";

const GUILD_ID = "900000000000000001";

describe("embed builder messages", () => {
  it("keeps only the parts that were filled in", () => {
    const body = checkMessage({
      content: "  Hi  ",
      embed: { title: "Patch", url: "https://example.com", description: "", color: 0xff0000, author: { name: "", icon_url: "https://x.test/a.png" }, footer: { text: "" }, image: { url: "" }, thumbnail: { url: "" }, fields: [{ name: "A", value: "1", inline: true }, { name: "", value: "" }] },
    });
    expect(body).toEqual({ content: "Hi", embeds: [{ title: "Patch", url: "https://example.com", color: 0xff0000, fields: [{ name: "A", value: "1", inline: true }] }] });
    expect(checkMessage({ content: "Just text", embed: { title: "", color: 5 } })).toEqual({ content: "Just text", embeds: [] });
  });

  it("refuses what Discord would refuse", () => {
    const bad = [
      {},
      { content: "" },
      { content: "x".repeat(2001) },
      { embed: { title: "x".repeat(257) } },
      { embed: { url: "https://example.com", description: "no title" } },
      { embed: { title: "T", image: { url: "javascript:alert(1)" } } },
      { embed: { title: "T", color: 0x1000000 } },
      { embed: { title: "T", fields: [{ name: "only a name", value: "" }] } },
      { embed: { title: "T", fields: Array.from({ length: 26 }, () => ({ name: "a", value: "b" })) } },
      { embed: { description: "x".repeat(4000), fields: Array.from({ length: 3 }, () => ({ name: "a", value: "x".repeat(1000) })) } },
    ];
    for (const value of bad) {
      expect(() => checkMessage(value)).toThrow(InvalidMessage);
    }
  });

  it("takes up to ten embeds, in order, and drops the empty ones", () => {
    const body = checkMessage({ content: "", embeds: [{ title: "One" }, { title: "", color: 5 }, { description: "Two", color: 0 }] });
    expect(body).toEqual({ content: "", embeds: [{ title: "One" }, { description: "Two", color: 0 }] });
    const many = (count) => Array.from({ length: count }, (_, index) => ({ title: `#${index}` }));
    expect(checkMessage({ embeds: many(LIMITS.embeds) }).embeds).toHaveLength(10);
    expect(() => checkMessage({ embeds: many(LIMITS.embeds + 1) })).toThrow("A message has at most 10 embeds.");
    expect(checkMessage({ content: "Just text", embeds: [] })).toEqual({ content: "Just text", embeds: [] });
    // The list wins over the single `embed` older pages send.
    expect(checkMessage({ embeds: [{ title: "list" }], embed: { title: "single" } }).embeds).toEqual([{ title: "list" }]);
  });

  it("says which embed has the mistake", () => {
    expect(() => checkMessage({ embeds: [{ title: "ok" }, { title: "x".repeat(257) }] })).toThrow("Embed 2: The title is at most 256 characters.");
    expect(() => checkMessage({ embeds: [{ title: "x".repeat(257) }] })).toThrow(/^The title/);
    for (const embeds of ["no", {}, 5, [null], ["text"], [[]]]) {
      expect(() => checkMessage({ content: "Hi", embeds }), JSON.stringify(embeds)).toThrow(InvalidMessage);
    }
  });

  it("counts the text of all the embeds together", () => {
    const half = { description: "x".repeat(3000) };
    expect(checkMessage({ embeds: [half, half] }).embeds).toHaveLength(2);
    expect(() => checkMessage({ embeds: [half, half, { title: "x" }] })).toThrow("All the embeds' text together is at most 6000 characters (now 6001).");
  });

  it("loads a posted message back into the editor, with every embed", () => {
    const loaded = editableMessage({ content: "Hi", embeds: [{ type: "rich", title: "T", fields: [{ name: "a", value: "b" }] }, { title: "second" }] });
    expect(loaded.embeds).toHaveLength(2);
    expect(loaded).toMatchObject({ content: "Hi", embeds: [{ title: "T", color: null, author: { name: "" }, fields: [{ name: "a", value: "b", inline: false }] }, { title: "second" }] });
    expect(checkMessage(loaded)).toEqual({ content: "Hi", embeds: [{ title: "T", fields: [{ name: "a", value: "b", inline: false }] }, { title: "second" }] });
    expect(editableMessage({ content: "Plain" })).toEqual({ content: "Plain", embeds: [] });
  });

  it("leaves out the previews Discord makes for links", () => {
    const loaded = editableMessage({ content: "https://example.com", embeds: [{ type: "link", title: "Example" }, { type: "rich", title: "Ours" }, { type: "video", title: "Clip" }] });
    expect(loaded.embeds.map((embed) => embed.title)).toEqual(["Ours"]);
  });

  it("reads message links and names messages", () => {
    expect(parseMessageLink("https://discord.com/channels/900000000000000001/800000000000000001/810000000000000001")).toEqual({
      guildId: GUILD_ID,
      channelId: "800000000000000001",
      messageId: "810000000000000001",
    });
    expect(parseMessageLink("https://ptb.discord.com/channels/900000000000000001/800000000000000001/810000000000000001")).not.toBeNull();
    expect(parseMessageLink("https://evil.com/channels/1/2/3")).toBeNull();
    expect(messageSummary({ content: "", embeds: [{ description: "Line one\nline two" }] })).toBe("Line one line two");
    // A banner without text first: named after the embed under it.
    expect(messageSummary({ content: "", embeds: [{ image: { url: "https://example.com/a.png" } }, { title: "Rules" }] })).toBe("Rules");
  });

  it("remembers the newest sent messages", () => {
    const store = new SentMessageStore();
    for (let index = 0; index < SENT_KEEP + 2; index += 1) {
      store.add({ guildId: GUILD_ID, channelId: "800000000000000001", messageId: String(810000000000000000n + BigInt(index)), summary: `#${index}`, sentBy: "1", sentAt: index });
    }
    const list = store.list(GUILD_ID, 200);
    expect(list).toHaveLength(SENT_KEEP);
    expect(list[0].summary).toBe(`#${SENT_KEEP + 1}`);
    expect(store.edited(GUILD_ID, list[0].messageId, { summary: "new", editedBy: "2", editedAt: 9 })).toBe(true);
    expect(store.get(GUILD_ID, list[0].messageId)).toMatchObject({ summary: "new", editedBy: "2", editedAt: 9 });
    expect(store.edited(GUILD_ID, "999999999999999999", { summary: "x", editedBy: "2" })).toBe(false);
  });
});
