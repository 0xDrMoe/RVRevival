import { ButtonStyle, ComponentType, MessageFlags, RESTJSONErrorCodes, ThumbnailSize } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import {
  beside,
  block,
  buttonRow,
  card,
  CARD_FLAG,
  cardSize,
  clip,
  divider,
  fold,
  folds,
  gallery,
  linkButton,
  moreMenu,
  PLAIN_LAYOUT_FOR_MS,
  plainLayout,
  sendCard,
  thumbnail,
  withFlags,
} from "../src/messages/cards.js";
import { buttonsOf, foldsOf, partsOf, rowsBelow, textOf } from "./helpers/cards.js";

const LINK = "https://rabble.example/x";
const typesOf = (parts) => parts.map((part) => part.type);

function sample() {
  return card({
    color: 0x7c5cff,
    parts: [
      beside("## Rabble\nAn all-in-one bot.", thumbnail("https://cdn.example/a.png", { alt: "Rabble", size: ThumbnailSize.Medium })),
      "-# 12 servers",
      divider(),
      beside("### What's new", linkButton("Changelog", LINK)),
      folds(fold({ label: "Other changes", description: "2 more" }, block("- one\n- two")), fold({ label: "Status", open: true }, "Online", buttonRow(linkButton("Site", LINK)))),
      beside("Queue", moreMenu([{ label: "More", choices: [{ label: "Loop", customId: "music:loop", emoji: "🔁" }, { label: "Stop", customId: "music:stop", danger: true }] }])),
      buttonRow(linkButton("Dashboard", LINK, "🦋"), moreMenu([{ choices: [{ label: "Shuffle", customId: "music:shuffle" }, { label: "Lyrics", url: LINK }] }])),
    ],
    below: [buttonRow(linkButton("Below", LINK))],
  });
}

describe("card messages", () => {
  it("builds a card that can't ping anyone, with rows under it", () => {
    const message = sample();
    expect(message.flags).toBe(MessageFlags.IsComponentsV2);
    expect(message.allowedMentions).toEqual({ parse: [] });
    expect(message).not.toHaveProperty("embeds");
    expect(message).not.toHaveProperty("content");
    const [container, row] = message.components;
    expect(container).toMatchObject({ type: ComponentType.Container, accent_color: 0x7c5cff });
    expect(row.type).toBe(ComponentType.ActionRow);
    expect(rowsBelow(message)).toHaveLength(1);
    expect(typesOf(container.components)).toEqual([
      ComponentType.Section,
      ComponentType.TextDisplay,
      ComponentType.Separator,
      ComponentType.Section,
      ComponentType.Collapsible,
      ComponentType.Section,
      ComponentType.ActionRow,
    ]);
    expect(container.components[0].accessory).toMatchObject({ type: ComponentType.Thumbnail, description: "Rabble", size: ThumbnailSize.Medium });
    expect(container.components[3].accessory).toMatchObject({ type: ComponentType.Button, style: ButtonStyle.Link, url: LINK });
    expect(container.components[5].accessory.type).toBe(ComponentType.OverflowMenu);
  });

  it("has no colour stripe without a colour, and leaves gaps out", () => {
    const message = card({ parts: ["Hello", null, [undefined, "World"], beside("No picture", null)] });
    expect(message.components[0]).not.toHaveProperty("accent_color");
    expect(textOf(message)).toBe("Hello\nWorld\nNo picture");
  });

  it("reads folds with their heading and whether they start open", () => {
    expect(foldsOf(sample())).toEqual([
      { label: "Other changes", description: "2 more", expanded: false, text: "- one\n- two" },
      { label: "Status", description: undefined, expanded: true, text: "Online" },
    ]);
  });

  it("splits more than ten folds over several folding sections", () => {
    const many = Array.from({ length: 23 }, (_, index) => fold({ label: `Fold ${index + 1}` }, `Text ${index + 1}`));
    const message = card({ parts: [folds(many)] });
    const sections = message.components[0].components;
    expect(sections.map((section) => section.items.length)).toEqual([10, 10, 3]);
    expect(folds()).toEqual([]);
  });

  it("puts a second and third block beside a picture, and the rest under it", () => {
    const message = card({ parts: [beside(["one", "two", "three", "four"], thumbnail(LINK))] });
    const [section, after] = message.components[0].components;
    expect(section.components.map((part) => part.content)).toEqual(["one", "two", "three"]);
    expect(after.content).toBe("four");
  });

  it("builds a menu of choices: actions, a dangerous one and a link", () => {
    const menu = moreMenu([
      { label: "Queue", choices: [{ label: "Shuffle", customId: "q:shuffle", description: "Mix the queue", emoji: "🔀" }, { label: "Clear", customId: "q:clear", danger: true, disabled: true }] },
      { choices: [{ label: "Lyrics", url: LINK }] },
    ]).toJSON();
    expect(menu.type).toBe(ComponentType.OverflowMenu);
    expect(menu.groups[0].label).toBe("Queue");
    expect(menu.groups[0].components[0]).toMatchObject({ type: ComponentType.MenuActionItem, custom_id: "q:shuffle", label: "Shuffle", description: "Mix the queue", emoji: { name: "🔀" }, style: 1 });
    expect(menu.groups[0].components[1]).toMatchObject({ custom_id: "q:clear", style: 2, disabled: true });
    expect(menu.groups[1]).not.toHaveProperty("label");
    expect(menu.groups[1].components[0]).toMatchObject({ url: LINK, style: 3 });
    expect(menu.groups[1].components[0]).not.toHaveProperty("custom_id");
  });

  it("refuses a part where Discord doesn't allow it", () => {
    expect(() => fold({ label: "Outer" }, folds(fold({ label: "Inner" }, "x")))).toThrow(TypeError);
    expect(() => card({ parts: [{ nope: true }] })).toThrow(TypeError);
    expect(() => fold({ label: "" }, "x")).toThrow();
  });

  it("cuts text that is too long for a heading", () => {
    expect(clip("short", 10)).toBe("short");
    expect(clip("a".repeat(20), 10)).toBe(`${"a".repeat(9)}…`);
    const [item] = foldsOf(card({ parts: [folds(fold({ label: "L".repeat(150), description: "D".repeat(150) }, "x"))] }));
    expect(item.label).toHaveLength(100);
    expect(item.description).toHaveLength(100);
  });

  it("counts parts and text the way Discord's limits do", () => {
    const message = card({ parts: ["12345", folds(fold({ label: "abc", description: "de" }, "678", gallery(LINK)))], below: [buttonRow(linkButton("x", LINK))] });
    // Container, text, folding section, the fold's text and gallery, the row and its button.
    expect(cardSize(message)).toEqual({ parts: 7, text: 5 + 3 + 3 + 2 });
    expect(partsOf(message)).toHaveLength(7);
  });

  it("adds flags without losing the card flag", () => {
    const message = sample();
    expect(withFlags(message, MessageFlags.Ephemeral).flags).toBe(CARD_FLAG | MessageFlags.Ephemeral);
    expect(withFlags(message, null, undefined).flags).toBe(CARD_FLAG);
    expect(message.flags).toBe(CARD_FLAG);
  });
});

describe("the plain layout", () => {
  it("spells folds out as headings, menus as buttons, and drops thumbnail sizes", () => {
    const message = sample();
    const plain = plainLayout(message);
    const kinds = new Set(typesOf(partsOf(plain)));
    expect(kinds.has(ComponentType.Collapsible)).toBe(false);
    expect(kinds.has(ComponentType.OverflowMenu)).toBe(false);
    expect(kinds.has(ComponentType.MenuActionItem)).toBe(false);
    expect(partsOf(plain).find((part) => part.type === ComponentType.Thumbnail)).not.toHaveProperty("size");
    expect(textOf(plain)).toContain("### Other changes\n-# 2 more\n- one\n- two");
    expect(textOf(plain)).toContain("### Status\nOnline");
    // Everything that was on the card is still there.
    for (const line of ["## Rabble", "-# 12 servers", "### What's new", "Queue"]) {
      expect(textOf(plain)).toContain(line);
    }
    const buttons = buttonsOf(plain);
    expect(buttons.find((button) => button.custom_id === "music:loop")).toMatchObject({ style: ButtonStyle.Secondary, label: "Loop", emoji: { name: "🔁" } });
    expect(buttons.find((button) => button.custom_id === "music:stop").style).toBe(ButtonStyle.Danger);
    expect(buttons.find((button) => button.label === "Lyrics")).toMatchObject({ style: ButtonStyle.Link, url: LINK });
    expect(plain.flags).toBe(message.flags);
    expect(cardSize(plain).parts).toBeLessThanOrEqual(cardSize(message).parts);
  });

  it("keeps rows to five buttons", () => {
    const choices = Array.from({ length: 8 }, (_, index) => ({ label: `Choice ${index + 1}`, customId: `c:${index}` }));
    const plain = plainLayout(card({ parts: [buttonRow(linkButton("A", LINK), linkButton("B", LINK), moreMenu([{ choices }]))] }));
    expect(plain.components[0].components.map((row) => row.components.length)).toEqual([5, 5]);
  });

  it("gives a fold that starts with something other than text its own heading", () => {
    const plain = plainLayout(card({ parts: [folds(fold({ label: "Pictures" }, gallery(LINK)))] }));
    expect(typesOf(plain.components[0].components)).toEqual([ComponentType.TextDisplay, ComponentType.MediaGallery]);
    expect(plain.components[0].components[0].content).toBe("### Pictures");
  });
});

describe("sendCard", () => {
  // Discord's "Invalid Form Body", by its number so a wrong name can't hide here.
  const refused = Object.assign(new Error("Invalid Form Body"), { code: 50035 });
  const logger = { warn: vi.fn() };

  it("sends the card as it is when Discord takes it", async () => {
    const send = vi.fn(async () => "sent");
    const message = sample();
    await expect(sendCard(send, message, { logger })).resolves.toBe("sent");
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(message);
  });

  it("sends the plain layout when Discord turns the newest parts down", async () => {
    const send = vi.fn(async () => "sent").mockRejectedValueOnce(refused);
    const message = sample();
    await expect(sendCard(send, message, { logger })).resolves.toBe("sent");
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0]).toEqual(plainLayout(message));
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("keeps to the plain layout for ten minutes after a refusal, then tries the full one again", async () => {
    const logger = { warn: vi.fn() };
    const message = sample();
    const start = 1_000_000;
    const send = vi.fn(async () => "sent").mockRejectedValueOnce(refused);
    await sendCard(send, message, { logger, now: start });
    expect(send).toHaveBeenCalledTimes(2);

    // Meanwhile: one request per card, in the plain layout.
    await sendCard(send, message, { logger, now: start + PLAIN_LAYOUT_FOR_MS - 1 });
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[2][0]).toEqual(plainLayout(message));
    // A card without the newest parts is never changed.
    const simple = card({ parts: [beside("Hello", thumbnail(LINK))] });
    await sendCard(send, simple, { logger, now: start + 1 });
    expect(send.mock.calls[3][0]).toBe(simple);

    await sendCard(send, message, { logger, now: start + PLAIN_LAYOUT_FOR_MS });
    expect(send.mock.calls[4][0]).toBe(message);
    // The console heard about it once.
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("blames the card, not the newest parts, when the plain layout is refused too", async () => {
    const message = sample();
    const send = vi.fn(async () => Promise.reject(refused));
    await expect(sendCard(send, message, { logger, now: 5 })).rejects.toBe(refused);
    expect(send).toHaveBeenCalledTimes(2);
    // The next card is tried in full again.
    const next = vi.fn(async () => "sent");
    await sendCard(next, message, { logger, now: 6 });
    expect(next).toHaveBeenCalledWith(message);
  });

  it("doesn't try again for another error, or for a card without the newest parts", async () => {
    const missing = Object.assign(new Error("Missing Permissions"), { code: RESTJSONErrorCodes.MissingPermissions });
    await expect(sendCard(vi.fn(async () => Promise.reject(missing)), sample(), { logger })).rejects.toBe(missing);
    const simple = card({ parts: [beside("Hello", thumbnail(LINK))] });
    const send = vi.fn(async () => Promise.reject(refused));
    await expect(sendCard(send, simple, { logger })).rejects.toBe(refused);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
