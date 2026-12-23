import { MessageFlags, MessageFlagsBitField } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { buildGuideCommandData, buildGuidePages, createGuideCommand, createHelpCommand, findGuidePage, renderGuidePage } from "../src/commands/guide.js";
import { rememberCommands } from "../src/commands/commandMentions.js";
import { GUIDE } from "../src/dashboard/public/guide.js";
import { SUPPORTED_LANGUAGES } from "../src/i18n/i18n.js";
import { cardSize, MAX_CARD_PARTS, MAX_CARD_TEXT, MAX_FOLDS, plainLayout } from "../src/messages/cards.js";
import { foldsOf, partsOf, rowsBelow, textOf } from "./helpers/cards.js";

const GUILD_ID = "900000000000000001";
const DASHBOARD = "https://rabble.example.com";
const PAGES = buildGuidePages();
const topics = GUIDE.flatMap((part) => part.sections);

// The card's own text, without its folds.
const headingOf = (message) => message.components[0].components.find((part) => part.content).content;

// `card: false` is a button on a guide message from before the cards.
function fakeInteraction({ topic = null, locale = "en-US", customId, values, card = true } = {}) {
  return {
    locale,
    guildId: GUILD_ID,
    customId,
    values,
    message: { flags: new MessageFlagsBitField(card ? MessageFlags.IsComponentsV2 : 0) },
    options: { getString: () => topic, getFocused: () => topic ?? "" },
    isStringSelectMenu: () => values !== undefined,
    isAnySelectMenu: () => values !== undefined,
    reply: vi.fn(async () => {}),
    update: vi.fn(async () => {}),
    respond: vi.fn(async () => {}),
  };
}

const buttonsOf = (message) => message.components.at(-1).components;
const titleOf = (message) => headingOf(message);

describe("/guide pages", () => {
  it("has the contents, every part and every topic, in reading order", () => {
    expect(PAGES[0].key).toBe("home");
    const keys = PAGES.map((page) => page.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const part of GUIDE) {
      const start = keys.indexOf(`p.${part.id}`);
      expect(start, part.id).toBeGreaterThan(0);
      expect(PAGES[start + 1].topic).toBe(part.sections[0]);
    }
    for (const topic of topics) {
      expect(keys, topic.id).toContain(`t.${topic.id}.0`);
    }
  });

  it.each(SUPPORTED_LANGUAGES)("fits every page in Discord's limits (%s)", (language) => {
    for (let index = 0; index < PAGES.length; index += 1) {
      const message = renderGuidePage(index, { language, dashboardUrl: DASHBOARD, guildId: GUILD_ID });
      const where = `${language} ${PAGES[index].key}`;
      // The card, and the plain layout it falls back to.
      for (const layout of [message, plainLayout(message)]) {
        expect(cardSize(layout).text, where).toBeLessThanOrEqual(MAX_CARD_TEXT);
        expect(cardSize(layout).parts, where).toBeLessThanOrEqual(MAX_CARD_PARTS);
      }
      expect(message).not.toHaveProperty("embeds");
      for (const part of partsOf(message)) {
        if (part.content !== undefined) {
          expect(part.content.length, where).toBeGreaterThan(0);
        }
        if (part.items) {
          expect(part.items.length, where).toBeLessThanOrEqual(MAX_FOLDS);
        }
      }
      for (const item of foldsOf(message)) {
        expect(item.label.length, where).toBeGreaterThan(0);
        expect(item.label.length, where).toBeLessThanOrEqual(100);
        expect((item.description ?? "").length, where).toBeLessThanOrEqual(100);
        // A heading is never cut short: what doesn't fit goes inside the fold.
        expect(item.description ?? "", where).not.toMatch(/…$/);
        expect(item.text.length, where).toBeGreaterThan(0);
      }

      const rows = rowsBelow(message);
      expect(rows.length, where).toBeLessThanOrEqual(3);
      const ids = rows.flatMap((row) => row.components).map((component) => component.custom_id).filter(Boolean);
      expect(new Set(ids).size, where).toBe(ids.length);
      for (const id of ids) {
        expect(id.length, where).toBeLessThanOrEqual(100);
      }
      for (const row of rows) {
        expect(row.components.length, where).toBeLessThanOrEqual(5);
        for (const menu of row.components.filter((component) => component.options)) {
          expect(menu.options.length, where).toBeGreaterThan(0);
          expect(menu.options.length, where).toBeLessThanOrEqual(25);
          expect(menu.options.filter((option) => option.default).length, where).toBeLessThanOrEqual(1);
          for (const option of menu.options) {
            expect(option.label.length, where).toBeLessThanOrEqual(100);
            expect((option.description ?? "").length, where).toBeLessThanOrEqual(100);
          }
        }
      }
    }
  });

  it("still fits when every command is a clickable mention", () => {
    const names = new Set(topics.filter((topic) => topic.command).map((topic) => topic.command.slice(1)));
    rememberCommands([...names].map((name) => ({ name, id: "1234567890123456789", options: [] })));
    try {
      for (let index = 0; index < PAGES.length; index += 1) {
        const message = renderGuidePage(index, { language: "de", dashboardUrl: DASHBOARD, guildId: GUILD_ID });
        expect(cardSize(message).text, PAGES[index].key).toBeLessThanOrEqual(MAX_CARD_TEXT);
      }
      expect(textOf(renderGuidePage(findGuidePage("cmdmod")))).toContain("</ban:1234567890123456789>");
    } finally {
      rememberCommands([]);
    }
  });

  it("folds every part away on the contents page, with what is in it", () => {
    const home = renderGuidePage(0);
    expect(headingOf(home)).toContain("Guide");
    const items = foldsOf(home);
    expect(items.map((item) => item.label)).toEqual(GUIDE.map((part) => expect.stringContaining(part.part)));
    expect(items.every((item) => item.expanded === false)).toBe(true);
    // The feature parts come first, the command reference after them.
    const kinds = GUIDE.map((part) => part.sections.every((topic) => topic.command));
    expect(kinds).toEqual([...kinds].sort());
  });

  it("lists every command under its category on the contents page", () => {
    const items = foldsOf(renderGuidePage(0));
    const commandParts = GUIDE.filter((part) => part.sections.every((topic) => topic.command));
    expect(commandParts.length).toBeGreaterThan(0);
    for (const part of commandParts) {
      const shown = items.find((item) => item.label.includes(part.part));
      expect(shown.description, part.id).toBe(`${part.sections.length} commands`);
      for (const topic of part.sections) {
        expect(shown.text.split(/\s+/), `${part.id} ${topic.command}`).toContain(`\`${topic.command}\``);
      }
    }
    // A feature part says what it covers and names its topics.
    const feature = GUIDE.find((part) => !part.sections.some((topic) => topic.command));
    const shown = items.find((item) => item.label.includes(feature.part));
    expect(shown.description).toBe(`${feature.sections.length} topics`);
    expect(shown.text).toContain(feature.about);
    for (const topic of feature.sections) {
      expect(shown.text).toContain(topic.title);
    }
  });

  it("lists a part's topics with their summaries on its page", () => {
    for (const part of GUIDE) {
      const message = renderGuidePage(findGuidePage(`p.${part.id}`));
      expect(headingOf(message), part.id).toContain(part.part);
      expect(headingOf(message), part.id).toContain(part.about);
      for (const topic of part.sections) {
        expect(textOf(message), `${part.id} ${topic.id}`).toContain(topic.command ? `\`${topic.command}\`: ` : `**${topic.title}**: `);
        expect(textOf(message), `${part.id} ${topic.id}`).toContain(topic.summary.slice(0, 40));
      }
      expect(foldsOf(message)).toEqual([]);
    }
  });

  it("says the AI assistant is coming soon until the bot's AI_ASSISTANT is on", () => {
    const index = PAGES.findIndex((page) => page.key === "t.ai.0");
    const render = () => headingOf(renderGuidePage(index, { language: "en", dashboardUrl: DASHBOARD, guildId: GUILD_ID }));
    vi.stubEnv("AI_ASSISTANT", "");
    expect(render()).toContain("\n🕒 **Coming soon.**");
    vi.stubEnv("AI_ASSISTANT", "on");
    expect(render()).not.toContain("Coming soon");
    vi.unstubAllEnvs();
  });

  it("opens a topic's first fold and keeps the rest folded", () => {
    const message = renderGuidePage(findGuidePage("moderation"));
    const items = foldsOf(message);
    expect(items.length).toBeGreaterThan(1);
    expect(items.map((item) => item.expanded)).toEqual([true, ...items.slice(1).map(() => false)]);
    expect(headingOf(message)).toMatch(/^-# .+ Moderation\n## .+ Moderation commands/);
  });

  it("shows every command a topic explains", () => {
    const shown = PAGES.filter((page) => page.topic)
      .map((page) => textOf(renderGuidePage(PAGES.indexOf(page))))
      .join("\n");
    for (const topic of topics) {
      for (const [usage] of topic.commands ?? []) {
        expect(shown, `${topic.id} ${usage}`).toContain(`\`${usage}\``);
      }
    }
  });

  it("gives every way to run a command its own fold, marking the optional options", () => {
    for (const topic of topics.filter((entry) => entry.usages)) {
      const items = PAGES.filter((page) => page.topic === topic).flatMap((page) => foldsOf(renderGuidePage(PAGES.indexOf(page))));
      for (const { usage, what, options } of topic.usages) {
        // A usage too long for a label is inside the fold, in full.
        const pieces = items.filter((item) => item.label === usage || item.label.startsWith(`${usage} (`) || item.text.includes(`\`${usage}\``));
        expect(pieces.length, usage).toBeGreaterThan(0);
        expect(pieces[0].label, usage).not.toMatch(/…$/);
        // Several ways to run a command stay folded, as a list to pick from.
        expect(pieces[0].expanded, usage).toBe(topic.usages.length === 1 && items[0] === pieces[0]);
        const shown = pieces.map((item) => `${item.description ?? ""}\n${item.text}`).join("\n");
        expect(shown.replace(/[`*]/g, ""), usage).toContain(what.replace(/[`*]/g, ""));
        for (const [name] of options) {
          const optional = usage.includes(`[${name}]`);
          expect(shown, `${usage} ${name}`).toContain(optional ? `\`${name}\` *(optional)*` : `\`${name}\`:`);
        }
      }
    }
  });

  it("says what a way to run a command does on its heading when that fits", () => {
    const items = foldsOf(renderGuidePage(findGuidePage("cmdpurge")));
    const any = items.find((item) => item.label === "/purge any amount");
    expect(any.description).toBe("Deletes the last messages, whatever they are.");
    expect(any.text).toBe("• `amount`: How many to delete, 1 to 500.");
  });

  it("points a command page to the feature it belongs to", () => {
    const page = findGuidePage("cmdban");
    const heading = headingOf(renderGuidePage(page));
    expect(heading).toContain("/ban");
    expect(heading).toContain("Read more:");
    expect(heading).toContain("/guide topic:moderation");
  });

  it("finds pages by key, topic, part and words, and falls back to the contents", () => {
    expect(PAGES[findGuidePage("t.moderation.0")].topic.id).toBe("moderation");
    expect(PAGES[findGuidePage("tickets")].topic.id).toBe("tickets");
    expect(PAGES[findGuidePage("protection")].part.id).toBe("protection");
    expect(PAGES[findGuidePage("protection")].topic).toBeUndefined();
    expect(PAGES[findGuidePage("Troubleshoot")].topic.id).toBe("troubleshooting");
    expect(findGuidePage("nothing like this")).toBe(0);
    expect(findGuidePage(null)).toBe(0);
  });

  it("disables Previous on the first page and Next on the last", () => {
    const first = renderGuidePage(0);
    expect(buttonsOf(first)[0].disabled).toBe(true);
    expect(buttonsOf(first)[2].disabled).toBe(false);
    expect(rowsBelow(first)).toHaveLength(2);
    const last = renderGuidePage(PAGES.length - 1);
    expect(buttonsOf(last)[0].disabled).toBe(false);
    expect(buttonsOf(last)[2].disabled).toBe(true);
    expect(rowsBelow(last)).toHaveLength(3);
  });

  it("links to the same page on the dashboard only when it has an address", () => {
    const index = findGuidePage("tickets");
    expect(buttonsOf(renderGuidePage(index))).toHaveLength(3);
    const link = buttonsOf(renderGuidePage(index, { dashboardUrl: DASHBOARD, guildId: GUILD_ID }))[3];
    expect(link.url).toBe(`${DASHBOARD}/g/${GUILD_ID}/guide?topic=tickets`);
  });

  it("notes the guide is in English for other languages", () => {
    const footerOf = (message) => message.components[0].components.at(-1).content;
    expect(footerOf(renderGuidePage(0, { language: "en" }))).toBe(`-# Page 1 of ${PAGES.length}`);
    expect(footerOf(renderGuidePage(0, { language: "es" }))).toContain("inglés");
  });
});

describe("/guide command", () => {
  const command = createGuideCommand({ dashboardUrl: DASHBOARD });

  it("registers with an optional, autocompleted topic", () => {
    expect(buildGuideCommandData()).toMatchObject({
      name: "guide",
      options: [{ name: "topic", required: false, autocomplete: true }],
    });
  });

  it("replies privately with the contents, or the topic asked for", async () => {
    const plain = fakeInteraction();
    await expect(command.execute(plain)).resolves.toMatchObject({ status: "success" });
    const [reply] = plain.reply.mock.calls[0];
    expect(reply.flags).toBe(MessageFlags.Ephemeral | MessageFlags.IsComponentsV2);
    expect(reply.allowedMentions).toEqual({ parse: [] });
    expect(titleOf(reply)).toContain("Guide");

    const topic = fakeInteraction({ topic: "t.tickets.0" });
    await command.execute(topic);
    expect(titleOf(topic.reply.mock.calls[0][0])).toContain("Support tickets");
  });

  it("opens the same guide as /help, which leaves the buttons to /guide", async () => {
    const help = createHelpCommand({ dashboardUrl: DASHBOARD });
    expect(help.name).toBe("help");
    expect(help.data).toMatchObject({ name: "help", options: [{ name: "topic", required: false, autocomplete: true }] });
    expect(help.data.description).not.toBe(command.data.description);
    expect(help.componentPrefixes).toBeUndefined();
    const asked = fakeInteraction({ topic: "t.tickets.0" });
    await expect(help.execute(asked)).resolves.toMatchObject({ status: "success" });
    const viaGuide = fakeInteraction({ topic: "t.tickets.0" });
    await command.execute(viaGuide);
    expect(asked.reply.mock.calls[0][0]).toEqual(viaGuide.reply.mock.calls[0][0]);
  });

  it("pages with the buttons and jumps with the menus", async () => {
    const handle = command.componentPrefixes["guide:"].handle;
    const first = renderGuidePage(0);

    const next = fakeInteraction({ customId: buttonsOf(first)[2].custom_id });
    await expect(handle(next)).resolves.toBeNull();
    const second = next.update.mock.calls[0][0];
    expect(titleOf(second)).toContain(GUIDE[0].part);
    // The card stays a card: a page never brings an embed or plain text along.
    expect(second.flags).toBe(MessageFlags.IsComponentsV2);

    const back = fakeInteraction({ customId: buttonsOf(second)[0].custom_id });
    await handle(back);
    expect(titleOf(back.update.mock.calls[0][0])).toContain("Guide");

    const part = fakeInteraction({ customId: "guide:part", values: ["p.messages"] });
    await handle(part);
    const messages = part.update.mock.calls[0][0];
    expect(titleOf(messages)).toContain("Messages");
    const topicMenu = rowsBelow(messages)[1].components[0];
    expect(topicMenu.options.map((option) => option.value)).toEqual(GUIDE.find((entry) => entry.id === "messages").sections.map((topic) => `t.${topic.id}.0`));

    const topic = fakeInteraction({ customId: "guide:topic", values: ["t.feeds.0"] });
    await handle(topic);
    expect(titleOf(topic.update.mock.calls[0][0])).toContain("Feeds");

    // A button from a guide that has since changed lands on the contents.
    const stale = fakeInteraction({ customId: "guide:go:t.gone.0:next" });
    await handle(stale);
    expect(titleOf(stale.update.mock.calls[0][0])).toContain("Guide");
  });

  it("opens the page as a new private message from a guide posted before the cards", async () => {
    const handle = command.componentPrefixes["guide:"].handle;
    const old = fakeInteraction({ customId: "guide:part", values: ["p.messages"], card: false });
    await expect(handle(old)).resolves.toBeNull();
    expect(old.update).not.toHaveBeenCalled();
    const [reply] = old.reply.mock.calls[0];
    expect(reply.flags).toBe(MessageFlags.Ephemeral | MessageFlags.IsComponentsV2);
    expect(titleOf(reply)).toContain("Messages");
  });

  it("suggests parts and topics that match what's typed", async () => {
    const typed = fakeInteraction({ topic: "ban" });
    await command.autocomplete(typed);
    const [choices] = typed.respond.mock.calls[0];
    expect(choices.length).toBeGreaterThan(0);
    expect(choices.length).toBeLessThanOrEqual(25);
    expect(choices.map((choice) => choice.value)).toContain("t.moderation.0");

    const empty = fakeInteraction();
    await command.autocomplete(empty);
    expect(empty.respond.mock.calls[0][0]).toHaveLength(25);
  });
});
