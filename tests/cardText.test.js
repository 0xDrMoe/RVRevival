import { ComponentType, MessageFlags, MessageFlagsBitField } from "discord.js";
import { describe, expect, it } from "vitest";
import { beside, block, buttonRow, card, divider, fold, folds, gallery, linkButton, moreMenu, thumbnail } from "../src/messages/cards.js";
import { isCardMessage, readCard } from "../src/messages/cardText.js";
import { nowPlayingMessage } from "../src/music/nowPlaying.js";
import { makeTrack, Source } from "../src/music/track.js";
import { deletedMessagesPage } from "../src/transcripts/deletedPage.js";
import { renderMarkdown } from "../src/transcripts/render.js";
import { buildTranscriptData, snapshotMessage } from "../src/transcripts/snapshot.js";

const NOW = 1_700_000_000_000;
const ART = "https://cdn.example.com/art.png";
const PHOTO = "https://cdn.example.com/photos/second%20photo.jpg";

// A card as Discord sends it back: the kit's own data, with a file part added.
function sampleCard() {
  const built = card({
    color: 0x7c5cff,
    parts: [
      beside(["## Rabble", "An all-in-one bot."], thumbnail(ART)),
      divider(),
      folds(fold({ label: "What's new", description: "2 changes" }, block("- Cards\n- Folds in <#800000000000000009>"))),
      gallery(PHOTO, "https://cdn.example.com/third.png"),
      beside("Queue", moreMenu([{ choices: [{ label: "Shuffle", customId: "x:shuffle" }, { label: "Open", url: "https://example.com/open" }] }])),
      buttonRow(linkButton("Dashboard", "https://example.com/dash")),
    ],
  });
  built.components[0].components.push({ type: ComponentType.File, file: { url: "https://cdn.example.com/files/report.pdf" }, name: "report.pdf", size: 204_800 });
  return built.components;
}

const asMessage = (components, overrides = {}) => ({
  id: "1",
  author: { id: "42", username: "rabble", bot: true },
  createdTimestamp: NOW,
  content: "",
  embeds: [],
  components,
  flags: new MessageFlagsBitField(MessageFlags.IsComponentsV2),
  ...overrides,
});

describe("reading a card back", () => {
  it("gives the text top to bottom, with folds, buttons and menus spelled out", () => {
    const read = readCard(sampleCard());
    expect(read.text.split("\n")).toEqual([
      "## Rabble",
      "An all-in-one bot.",
      "**What's new**",
      "-# 2 changes",
      "- Cards",
      "- Folds in <#800000000000000009>",
      "Queue",
      "-# `Shuffle` · [Open](<https://example.com/open>)",
      "-# [Dashboard](<https://example.com/dash>)",
    ]);
    expect(read.color).toBe(0x7c5cff);
    expect(read.pictures).toEqual([ART, PHOTO, "https://cdn.example.com/third.png"]);
    expect(read.files).toEqual([{ name: "report.pdf", size: 204_800, url: "https://cdn.example.com/files/report.pdf" }]);
  });

  it("reads the parts discord.js hands over as well as plain data", () => {
    const wrapped = sampleCard().map((part) => ({ toJSON: () => part }));
    expect(readCard(wrapped)).toEqual(readCard(sampleCard()));
  });

  it("names a file from its link when Discord gives no name, and copes with odd parts", () => {
    const read = readCard([
      { type: ComponentType.File, file: { url: "https://cdn.example.com/a/my%20notes.txt?ex=1" } },
      { type: ComponentType.File, file: { url: "attachment-without-a-link" } },
      { type: ComponentType.TextDisplay },
      { type: 999, content: "from the future" },
      null,
      { type: ComponentType.ActionRow, components: [{ type: ComponentType.Button, emoji: { name: "▶️" }, custom_id: "play" }, { type: ComponentType.StringSelect, placeholder: "Pick a `role`" }, { type: ComponentType.Button, sku_id: "1" }] },
    ]);
    expect(read.files).toEqual([
      { name: "my notes.txt", size: null, url: "https://cdn.example.com/a/my%20notes.txt?ex=1" },
      { name: "file", size: null, url: "attachment-without-a-link" },
    ]);
    expect(read.text).toBe("\n-# `▶️` · `Pick a 'role'`");
    expect(readCard(undefined)).toEqual({ text: "", color: null, pictures: [], files: [] });
  });

  it("knows a card from an ordinary message with buttons", () => {
    expect(isCardMessage(asMessage(sampleCard()))).toBe(true);
    // The flag isn't always there (a message kept from before a restart).
    expect(isCardMessage({ components: sampleCard() })).toBe(true);
    expect(isCardMessage({ content: "hi", components: [{ type: ComponentType.ActionRow, components: [] }] })).toBe(false);
    expect(isCardMessage({ content: "hi" })).toBe(false);
    expect(isCardMessage(null)).toBe(false);
  });
});

describe("cards in transcripts", () => {
  it("saves a card like an embed, with its files and other pictures as attachments", () => {
    const saved = snapshotMessage(asMessage(sampleCard()));
    expect(saved.content).toBe("");
    expect(saved.embeds).toHaveLength(1);
    expect(saved.embeds[0]).toMatchObject({ color: "#7c5cff", image: ART, title: null, fields: [] });
    expect(saved.embeds[0].description).toContain("**What's new**\n-# 2 changes\n- Cards");
    expect(saved.attachments).toEqual([
      { name: "report.pdf", url: "https://cdn.example.com/files/report.pdf", size: 204_800, contentType: null, width: null, height: null },
      { name: "image", url: PHOTO, size: null, contentType: "image/*", width: null, height: null },
      { name: "image", url: "https://cdn.example.com/third.png", size: null, contentType: "image/*", width: null, height: null },
    ]);
  });

  it("doesn't list an upload twice when the card shows it", () => {
    const upload = { name: "report.pdf", url: "https://cdn.example.com/files/report.pdf", size: 204_800, contentType: "application/pdf" };
    const saved = snapshotMessage(asMessage(sampleCard(), { attachments: new Map([["9", upload]]) }));
    expect(saved.attachments.filter((entry) => entry.url === upload.url)).toHaveLength(1);
    expect(saved.attachments[0]).toMatchObject({ name: "report.pdf", contentType: "application/pdf" });
  });

  it("leaves ordinary messages as they were", () => {
    const row = { type: ComponentType.ActionRow, components: [{ type: ComponentType.Button, label: "Open a ticket", custom_id: "t" }] };
    const saved = snapshotMessage({ id: "2", author: { id: "42" }, createdTimestamp: NOW, content: "Hello", embeds: [{ data: { title: "Rules" } }], components: [row] });
    expect(saved.content).toBe("Hello");
    expect(saved.embeds).toHaveLength(1);
    expect(saved.embeds[0].title).toBe("Rules");
    expect(saved.attachments).toEqual([]);
  });

  it("draws the card on the page: text, fold, file with its size, and channel names", () => {
    const guild = { id: "g", name: "Server", channels: { cache: new Map([["800000000000000009", { name: "updates" }]]) } };
    const data = buildTranscriptData({ guild, channel: { id: "c", name: "general" }, messages: [asMessage(sampleCard())] });
    expect(data.channels).toEqual({ "800000000000000009": "updates" });

    const page = deletedMessagesPage({ guild, channel: { id: "c", name: "general" }, messages: [asMessage(sampleCard())], title: "Messages purged" });
    expect(page).not.toContain("No text");
    expect(page).toContain("An all-in-one bot.");
    expect(page).toContain("<strong>What&#39;s new</strong>");
    expect(page).toContain("#updates");
    expect(page).toContain("report.pdf");
    expect(page).toContain("200 KB");
    expect(page).toContain("--embed:#7c5cff");
    expect(page).toContain(`src="${ART}"`);
    expect(page).toContain('href="https://example.com/dash"');
  });

  it("links what Discord links: masked links and links in <…>, with or without a hidden preview", () => {
    const link = (url, label = url) => `<a href="${url}" rel="noopener noreferrer nofollow" target="_blank">${label}</a>`;
    expect(renderMarkdown("[Song](<https://example.com/a?b=1&c=2>)")).toBe(link("https://example.com/a?b=1&amp;c=2", "Song"));
    expect(renderMarkdown("[Song](https://example.com/a)")).toBe(link("https://example.com/a", "Song"));
    expect(renderMarkdown("See <https://example.com/a> and https://example.com/b.")).toBe(`See ${link("https://example.com/a")} and ${link("https://example.com/b")}.`);
    // Not links: other schemes, and a bracket that only looks like one.
    expect(renderMarkdown("[x](<javascript:alert(1)>)")).not.toContain("<a ");
    expect(renderMarkdown("<not a link>")).toBe("&lt;not a link&gt;");
  });

  it("keeps the bot's own Now playing card readable", () => {
    const state = {
      guildId: "g",
      current: { ...makeTrack({ title: "Night Drive", artist: "Band", durationMs: 100_000, source: Source.SOUNDCLOUD, url: "https://example.com/song", artworkUrl: ART }), requestedBy: "42" },
      queue: [makeTrack({ title: "Next", artist: "Band", durationMs: 60_000, source: Source.SOUNDCLOUD })],
      history: [],
      loop: "off",
      paused: false,
      volume: 80,
      positionMs: 50_000,
    };
    const message = nowPlayingMessage(state, { language: "en", guildSettings: { get: () => null } });
    const saved = snapshotMessage(asMessage(message.components));
    expect(saved.embeds[0].image).toBe(ART);
    expect(saved.embeds[0].description).toContain("### [Night Drive](<https://example.com/song>)\nBand");
    expect(saved.embeds[0].description).toContain("**Up next**\n-# 1 in the queue\n1. Band - Next · 1:00");
    expect(saved.embeds[0].description).toContain("-# `Pause` · `Skip` · `Stop` · `Queue` · `Back` · `Shuffle` · `Loop off` · `Lyrics` · `Send to my DMs` · [Open the song](<https://example.com/song>)");
  });
});
