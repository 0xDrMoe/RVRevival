// /guide [topic] (and /help [topic], the same thing under the name new users
// try first): the dashboard's Guide (dashboard/public/guide.js) in Discord,
// as a private card you page through with buttons and menus. The text is the
// same English as on the dashboard; only the buttons and labels are translated.
//
// Pages, in reading order: the contents, then each part's page followed by its
// topics. The contents fold every part away under its name; a topic folds its
// steps, commands, example and tips, and a command page folds each way to run
// the command. A topic too long for one message is split over several pages.
// Every button and menu carries the page it leads to, so they keep working
// after a restart.

import { ActionRowBuilder, ButtonBuilder, ButtonStyle, InteractionContextType, MessageFlags, SlashCommandBuilder, StringSelectMenuBuilder } from "discord.js";
import { aiReady } from "../config.js";
import { GUIDE } from "../dashboard/public/guide.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { block, card, cardSize, clip, fold, folds, MAX_CARD_TEXT, MAX_FOLD_LABEL, sendCard, withFlags } from "../messages/cards.js";
import { linkCommands } from "./commandMentions.js";
import { withDescription } from "./moderation.js";

const COMMAND_NAME = "guide";
const PREFIX = "guide:";
const PART_MENU = `${PREFIX}part`;
const TOPIC_MENU = `${PREFIX}topic`;
const HOME = "home";

// A card holds 4,000 characters of text and 40 parts (messages/cards.js). A
// page's own text gets less, leaving room for its heading, its footer and the
// labels, which are longer in some languages. A part's page has only a short
// heading and footer around its list.
const PAGE_TEXT = 3400;
const PART_TEXT = 3800;
const INTRO_LIMIT = 1500;
const LINE_LIMIT = 1000;
// Each fold is one part of the card, next to the menus and buttons.
const MAX_PAGE_FOLDS = 15;
const MAX_CHOICES = 25;
// The shortest a topic's summary is cut to on a part's page.
const MIN_SUMMARY = 40;

const EMOJI = {
  alert: "⚠️",
  archive: "🗄️",
  bell: "🔔",
  book: "📖",
  bot: "🤖",
  cake: "🎂",
  calendar: "📅",
  chart: "📊",
  check: "✅",
  clock: "⏰",
  edit: "✏️",
  eye: "👁️",
  folder: "📁",
  gavel: "🔨",
  gift: "🎁",
  globe: "🌍",
  home: "🏠",
  image: "🖼️",
  inbox: "📥",
  key: "🔑",
  layers: "🗂️",
  list: "📋",
  lock: "🔒",
  message: "💬",
  pin: "📌",
  repeat: "🔁",
  rss: "📰",
  shield: "🛡️",
  sliders: "🎛️",
  sparkles: "✨",
  star: "⭐",
  tag: "🏷️",
  ticket: "🎫",
  trophy: "🏆",
  users: "👥",
  volume: "🔊",
};
const emojiOf = (icon) => EMOJI[icon] ?? "📘";

const COLORS = {
  amber: 0xf59e0b,
  blue: 0x3b82f6,
  cyan: 0x06b6d4,
  green: 0x22c55e,
  pink: 0xec4899,
  purple: 0x8b5cf6,
  red: 0xef4444,
};
const colorOf = (tone) => COLORS[tone] ?? COLORS.green;

// A text's length with every command counted as its longest clickable form,
// so pages split the same way whether or not commands are clickable yet
// (commandMentions.js loads their IDs once the bot is online).
const COMMAND_TEXT = /<\/([^:>]+):\d+>|`\/([a-z0-9_-]+(?: [a-z0-9_-]+){0,2})`/g;
const measure = (text) => text.replace(COMMAND_TEXT, (_, mention, code) => "x".repeat((mention ?? code).length + 25)).length;

// A command reference part (guideCommands.js): every topic is one command.
export const isCommandPart = (part) => part.sections.length > 0 && part.sections.every((topic) => topic.command);

const TOPICS = new Map(GUIDE.flatMap((part) => part.sections).map((topic) => [topic.id, topic]));

// A fold's heading has room for one short line under its label. Longer text
// stays inside the fold instead of being cut.
const HEADING_LINE = 100;
// A fold's label holds 100 characters; a section carried over to the next
// page adds " (2)" to it.
const USAGE_LABEL = MAX_FOLD_LABEL - 6;
const headingLine = (text) => (text.length <= HEADING_LINE ? text : undefined);

// Text for a fold's heading or a menu, which show no formatting.
const plain = (text) => text.replace(/[`*🕒]/gu, "").trim();

// One way to run a command (a command page's usage) as a section: the usage as
// the label, what it does on the heading when it fits there (else as the first
// line), then each option. An option in [brackets] in the usage is optional.
// A usage too long for a label is headed by the command alone ("/music
// settings"), with the whole usage as the first line inside.
function usageSection({ usage, what, options }, text) {
  const optional = new Set([...usage.matchAll(/\[([^\]]+)\]/g)].map((match) => match[1]));
  const names = new Set(options.map(([name]) => name));
  const words = usage.split(" ");
  const firstOption = words.findIndex((word, index) => index > 0 && (word.startsWith("[") || names.has(word)));
  const short = usage.length <= USAGE_LABEL;
  const description = headingLine(plain(what));
  const lines = options.map(([name, about]) => `• \`${name}\`${optional.has(name) ? ` *(${text("guideOptional")})*` : ""}: ${about}`);
  return {
    label: short ? usage : words.slice(0, firstOption === -1 ? 1 : firstOption).join(" "),
    description,
    lines: [...(short ? [] : [`\`${usage}\``]), ...(description && lines.length > 0 ? [] : [what]), ...lines],
  };
}

// A topic's summary, saying "Coming soon" for a feature that isn't out yet
// (comingSoon in guide.js: the AI assistant, until AI_ASSISTANT is on).
const summaryOf = (topic) => (topic.comingSoon && !aiReady() ? `🕒 **Coming soon.** ${topic.summary}` : topic.summary);

// A table as a section: its headings as the label, a line per row.
const tableSection = (table, text) => ({
  label: table.head.filter(Boolean).join(" · ") || text("guideDetails"),
  lines: table.rows.map((row) => `• ${row.join(" · ")}`),
});

// A topic's text as an intro and sections, in the dashboard's order. Each
// section becomes a fold: { label, description?, lines, closed? }.
function topicContent(topic, text) {
  const related = topic.related && TOPICS.get(topic.related);
  const intro = [
    summaryOf(topic),
    topic.who ? `**${text("guideWho")}** ${topic.who}` : null,
    topic.native ? `✨ **${text("guideNative")}** ${topic.native}` : null,
    related ? `📘 **${text("guideReadMore")}** ${related.title} (\`/guide topic:${related.id}\`)` : null,
  ]
    .filter(Boolean)
    .join("\n\n");
  const usages = topic.usages ?? [];
  const sections = [
    topic.steps?.length ? { label: text("guideSteps"), lines: topic.steps.map((step, index) => `${index + 1}. ${step}`) } : null,
    topic.table ? tableSection(topic.table, text) : null,
    topic.commands?.length
      ? {
          label: text("guideCommands"),
          // "/ban, /kick, /timeout": each command once, without its options.
          description: headingLine([...new Set(topic.commands.map(([usage]) => usage.split(" ")[0]))].join(", ")),
          lines: topic.commands.map(([usage, what]) => `\`${usage}\`\n${what}`),
        }
      : null,
    // A command with several ways to run it lists them all folded, to pick from.
    ...usages.map((usage) => ({ ...usageSection(usage, text), closed: usages.length > 1 })),
    topic.legend ? tableSection(topic.legend, text) : null,
    // Code blocks can't be split, so each example line is its own code line.
    topic.example?.length ? { label: text("guideExample"), lines: topic.example.map((line) => `\`${line.replaceAll("`", "'")}\``) } : null,
    topic.tips?.length ? { label: text("guideGoodToKnow"), lines: topic.tips.map((tip) => `• ${tip}`) } : null,
  ].filter(Boolean);
  return { intro: clip(intro, INTRO_LIMIT), sections };
}

// The sections split into pages that each fit in one message. A section too
// long for the room left carries on, on the next page, as "Label (2)".
function splitSections(intro, sections) {
  const pages = [[]];
  let room = PAGE_TEXT - measure(intro);
  for (const section of sections) {
    let piece = 0;
    let current = null;
    for (const line of section.lines.map((entry) => clip(entry, LINE_LIMIT))) {
      const size = measure(line) + 1;
      const label = piece === 0 ? section.label : `${section.label} (${piece + 1})`;
      const heading = current ? 0 : label.length + (section.description?.length ?? 0);
      const page = pages.at(-1);
      const full = current ? size > room : page.length === MAX_PAGE_FOLDS || heading + size > room;
      if (full && page.length > 0) {
        pages.push([]);
        room = PAGE_TEXT;
        current = null;
      }
      if (!current) {
        piece += 1;
        current = { ...section, label: piece === 1 ? section.label : `${section.label} (${piece})`, lines: [] };
        pages.at(-1).push(current);
        room -= current.label.length + (section.description?.length ?? 0);
      }
      current.lines.push(line);
      room -= size;
    }
  }
  return pages;
}

const topicKey = (topic, chunk) => `t.${topic.id}.${chunk}`;
const partKey = (part) => `p.${part.id}`;

// Every page in reading order: { key, part?, topic?, chunk, chunks }.
export function buildGuidePages(guide = GUIDE) {
  const pages = [{ key: HOME, chunk: 0, chunks: 1 }];
  for (const part of guide) {
    pages.push({ key: partKey(part), part, chunk: 0, chunks: 1 });
    for (const topic of part.sections) {
      // Measured without translation: the labels are short in every language.
      const { intro, sections } = topicContent(topic, (key) => key);
      const chunks = splitSections(intro, sections).length;
      for (let chunk = 0; chunk < chunks; chunk += 1) {
        pages.push({ key: topicKey(topic, chunk), part, topic, chunk, chunks });
      }
    }
  }
  return pages;
}

const PAGES = buildGuidePages();
const INDEX = new Map(PAGES.map((page, index) => [page.key, index]));

// The page index for a key, a topic id or a part id; the contents otherwise.
export function findGuidePage(value) {
  const wanted = String(value ?? "").trim().toLowerCase();
  if (INDEX.has(wanted)) {
    return INDEX.get(wanted);
  }
  const topic = PAGES.findIndex((page) => page.topic?.id === wanted && page.chunk === 0);
  if (topic !== -1) {
    return topic;
  }
  const part = PAGES.findIndex((page) => page.part?.id === wanted && !page.topic);
  if (part !== -1) {
    return part;
  }
  // Typed words instead of a pick: the first title that contains them.
  const match = wanted ? PAGES.findIndex((page) => page.chunk === 0 && pageTitle(page).toLowerCase().includes(wanted)) : -1;
  return match === -1 ? 0 : match;
}

function pageTitle(page) {
  if (page.topic) {
    return page.topic.title;
  }
  return page.part ? page.part.part : "";
}

// A topic's page: its part, its title, the intro (on its first page) and its
// sections as folds. The first one is open, so the page starts with something
// to read; a command's ways to run it stay folded as a list to pick from.
function topicParts(page, text) {
  const { intro, sections } = topicContent(page.topic, text);
  const pages = splitSections(intro, sections);
  const suffix = page.chunks > 1 ? ` (${page.chunk + 1}/${page.chunks})` : "";
  const heading = [`-# ${emojiOf(page.part.icon)} ${page.part.part}`, `## ${emojiOf(page.topic.icon)} ${clip(page.topic.title, 200)}${suffix}`];
  if (page.chunk === 0) {
    heading.push(linkCommands(intro));
  }
  return [
    heading.join("\n"),
    folds(
      pages[Math.min(page.chunk, pages.length - 1)].map((section, index) =>
        fold(
          { label: section.label, description: section.description, open: index === 0 && !section.closed },
          block(section.lines.map((line) => linkCommands(line)).join("\n")),
        ),
      ),
    ),
  ];
}

// A part's page: what it covers, then its topics with their summaries.
// Commands are clickable once the bot knows their IDs. Should a part outgrow
// the card, every summary is cut to an equal share of the room.
function partParts(part, text) {
  const names = part.sections.map((topic) => (topic.command ? `\`${topic.command}\`` : `${emojiOf(topic.icon)} **${topic.title}**`));
  const summaries = part.sections.map(summaryOf);
  const room = PART_TEXT - part.about.length - names.reduce((total, name) => total + measure(name) + 3, 0);
  const fits = summaries.reduce((total, summary) => total + summary.length, 0) <= room;
  const each = fits ? Infinity : Math.max(MIN_SUMMARY, Math.floor(room / part.sections.length));
  const lines = part.sections.map((topic, index) => `${linkCommands(names[index])}: ${clip(summaries[index], each)}`);
  return [`## ${emojiOf(part.icon)} ${part.part}\n${part.about}`, `**${text(isCommandPart(part) ? "guideCommands" : "guideTopics")}**\n${lines.join("\n")}`];
}

// The contents: every part folded away under its name and how much is in it,
// the feature parts first and the command reference after them. A feature part
// opens to what it covers and its topics, a command part to every command in
// it. `topicTitles: false` leaves the topics out.
function homeParts(text, { topicTitles }) {
  const partFold = (part, body) =>
    fold(
      { label: `${emojiOf(part.icon)} ${part.part}`, description: text(isCommandPart(part) ? "guideCommandCount" : "guideTopicCount", { count: part.sections.length }) },
      block(body),
    );
  return [
    `## 📖 ${text("guideTitle")}\n${text("guideHomeIntro")}`,
    folds(
      GUIDE.filter((part) => !isCommandPart(part)).map((part) =>
        partFold(part, topicTitles ? `${part.about}\n${part.sections.map((topic) => topic.title).join(" · ")}` : part.about),
      ),
    ),
    folds(GUIDE.filter(isCommandPart).map((part) => partFold(part, part.sections.map((topic) => `\`${topic.command}\``).join(" ")))),
  ];
}

function componentsFor(index, text, { dashboardUrl, guildId }) {
  const page = PAGES[index];
  const partMenu = new StringSelectMenuBuilder()
    .setCustomId(PART_MENU)
    .setPlaceholder(text("guidePickPart"))
    .addOptions(
      { label: text("guideContents"), value: HOME, emoji: "📖", default: !page.part },
      ...GUIDE.map((part) => ({
        label: clip(part.part, 100),
        description: clip(part.about, 100),
        value: partKey(part),
        emoji: emojiOf(part.icon),
        default: page.part?.id === part.id && !page.topic,
      })),
    );
  const rows = [new ActionRowBuilder().addComponents(partMenu)];

  if (page.part) {
    const topicMenu = new StringSelectMenuBuilder()
      .setCustomId(TOPIC_MENU)
      .setPlaceholder(text("guidePickTopic"))
      .addOptions(
        page.part.sections.slice(0, MAX_CHOICES).map((topic) => ({
          label: clip(topic.title, 100),
          description: clip(plain(summaryOf(topic)), 100),
          value: topicKey(topic, 0),
          emoji: emojiOf(topic.icon),
          default: page.topic?.id === topic.id,
        })),
      );
    rows.push(new ActionRowBuilder().addComponents(topicMenu));
  }

  const previous = PAGES[index - 1];
  const next = PAGES[index + 1];
  const buttons = [
    new ButtonBuilder()
      .setCustomId(previous ? `${PREFIX}go:${previous.key}:prev` : `${PREFIX}first`)
      .setLabel(text("guidePrevious"))
      .setEmoji("◀️")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!previous),
    new ButtonBuilder()
      .setCustomId(`${PREFIX}go:${HOME}:home`)
      .setLabel(text("guideContents"))
      .setEmoji("📖")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(index === 0),
    new ButtonBuilder()
      .setCustomId(next ? `${PREFIX}go:${next.key}:next` : `${PREFIX}last`)
      .setLabel(text("guideNext"))
      .setEmoji("▶️")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(!next),
  ];
  if (dashboardUrl && guildId) {
    const target = page.topic ? `?topic=${page.topic.id}` : page.part ? `?part=${page.part.id}` : "";
    buttons.push(
      new ButtonBuilder().setURL(`${dashboardUrl}/g/${guildId}/guide${target}`).setLabel(text("guideOpenDashboard")).setStyle(ButtonStyle.Link),
    );
  }
  rows.push(new ActionRowBuilder().addComponents(buttons));
  return rows;
}

// The message for one page: a card (messages/cards.js) with the menus and
// buttons under it.
export function renderGuidePage(index, { language = "en", dashboardUrl, guildId } = {}) {
  const safeIndex = Number.isInteger(index) && PAGES[index] ? index : 0;
  const page = PAGES[safeIndex];
  const text = (key, values) => translate(language, key, values);
  const footer = [text("guidePage", { page: safeIndex + 1, pages: PAGES.length })];
  if (language !== "en") {
    footer.push(text("guideEnglishNote"));
  }
  const build = (parts) =>
    card({
      color: colorOf(page.topic?.tone ?? page.part?.tone ?? "green"),
      parts: [parts, `-# ${footer.join(" · ")}`],
      below: componentsFor(safeIndex, text, { dashboardUrl, guildId }),
    });
  if (page.topic) {
    return build(topicParts(page, text));
  }
  if (page.part) {
    return build(partParts(page.part, text));
  }
  // The contents list each part's topics while they fit on the card.
  const full = build(homeParts(text, { topicTitles: true }));
  return cardSize(full).text <= MAX_CARD_TEXT - 100 ? full : build(homeParts(text, { topicTitles: false }));
}

// "guide:go:<key>:<which>" from a button, the picked value from a menu.
function targetOf(interaction) {
  if (interaction.isStringSelectMenu?.()) {
    return interaction.values?.[0];
  }
  return interaction.customId.slice(`${PREFIX}go:`.length).split(":")[0];
}

const searchText = (page) =>
  [
    pageTitle(page),
    page.topic?.summary,
    page.part?.part,
    ...(page.topic?.commands ?? []).map(([usage]) => usage),
    ...(page.topic?.usages ?? []).map(({ usage }) => usage),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

// /help opens the same guide as /guide.
const HELP_COMMAND_NAME = "help";

export function buildGuideCommandData(name = COMMAND_NAME) {
  const descriptionKey = name === HELP_COMMAND_NAME ? "helpAliasCommandDescription" : "guideCommandDescription";
  return withDescription(new SlashCommandBuilder().setName(name).setContexts(InteractionContextType.Guild), descriptionKey)
    .addStringOption((option) => withDescription(option.setName("topic"), "guideTopicOptionDescription").setAutocomplete(true).setMaxLength(100))
    .toJSON();
}

// Options: forcedLanguage, dashboardUrl (adds a link to the same page on the dashboard),
// name ("guide", or "help" for the alias; only /guide registers the buttons and
// menus, which both share).
export function createGuideCommand({ forcedLanguage, dashboardUrl, name = COMMAND_NAME } = {}) {
  const render = (interaction, index) =>
    renderGuidePage(index, {
      language: pickLanguage(interaction.locale, forcedLanguage),
      dashboardUrl,
      guildId: interaction.guildId,
    });

  async function execute(interaction) {
    const index = findGuidePage(interaction.options.getString("topic"));
    await sendCard((layout) => interaction.reply(withFlags(layout, MessageFlags.Ephemeral)), render(interaction, index));
    return result(Status.SUCCESS);
  }

  async function autocomplete(interaction) {
    const typed = String(interaction.options.getFocused() ?? "").trim().toLowerCase();
    const choices = PAGES.filter((page) => page.chunk === 0 && page.key !== HOME)
      .filter((page) => !typed || searchText(page).includes(typed))
      .slice(0, MAX_CHOICES)
      .map((page) => ({
        name: clip(page.topic ? `${page.part.part}: ${page.topic.title}` : page.part.part, 100),
        value: page.key,
      }));
    await interaction.respond(choices);
  }

  // Moving around the guide: not worth a line in the logs channel. A guide
  // message from before the cards can't turn into one (Discord keeps a
  // message's kind of layout), so its buttons open the page as a new message.
  async function handle(interaction) {
    const isCard = Boolean(interaction.message?.flags?.has?.(MessageFlags.IsComponentsV2));
    const send = (layout) => (isCard ? interaction.update(layout) : interaction.reply(withFlags(layout, MessageFlags.Ephemeral)));
    await sendCard(send, render(interaction, findGuidePage(targetOf(interaction))));
    return null;
  }

  const command = { name, data: buildGuideCommandData(name), execute, autocomplete };
  return name === COMMAND_NAME ? { ...command, componentPrefixes: { [PREFIX]: { label: "Guide page", handle } } } : command;
}

// /help: the guide under the name new members type first.
export const createHelpCommand = (options = {}) => createGuideCommand({ ...options, name: HELP_COMMAND_NAME });
