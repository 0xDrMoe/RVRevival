// Card layouts: Discord's newer way to lay a message out ("Components V2").
// Instead of an embed, the message is a coloured card made of text, a picture
// or button beside the text, dividers, folding sections and rows of buttons:
//
//   card({
//     color,
//     parts: [
//       beside("## Rabble\nAn all-in-one bot.", thumbnail(avatarUrl)),
//       divider(),
//       folds(fold({ label: "What's new", description: "3 changes" }, block("- …"))),
//       buttonRow(linkButton("Dashboard", url)),
//     ],
//   })
//
// gives a message to send as it is: { components, flags, allowedMentions }.
// Such a message can't also have `content` or `embeds`.
//
// Discord's limits for one message: 40 parts in all (nested ones count; a
// fold's own heading doesn't) and 4,000 characters of text. cardSize() counts
// both, and the tests run it over every card the bot can make.
//
// Folding sections, "more" menus and thumbnail sizes are new (December 2026).
// sendCard() sends a card and, if Discord turns that layout down, sends the
// same content again with those parts spelled out plainly (plainLayout).

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  CollapsibleBuilder,
  CollapsibleItemBuilder,
  ComponentType,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MenuActionItemBuilder,
  MenuActionItemStyle,
  MessageFlags,
  OverflowMenuBuilder,
  OverflowMenuGroupBuilder,
  RESTJSONErrorCodes,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  ThumbnailBuilder,
} from "discord.js";
import { logger as defaultLogger } from "../utils/logger.js";

export const CARD_FLAG = MessageFlags.IsComponentsV2;
export const MAX_CARD_PARTS = 40;
export const MAX_CARD_TEXT = 4000;
// One folding section holds up to 10 folds; a "more" menu up to 8 choices.
export const MAX_FOLDS = 10;
export const MAX_FOLD_LABEL = 100;
export const MAX_MENU_CHOICES = 8;
export const MAX_MENU_LABEL = 80;
// The longest address a link button or a link in a menu can open.
export const MAX_LINK_URL = 512;
const MAX_ROW_BUTTONS = 5;
// A picture or button sits beside at most three blocks of text.
const MAX_BESIDE = 3;

// Text cut to `limit` characters, ending in "…" when something was left out.
export const clip = (text, limit) => (text.length <= limit ? text : `${text.slice(0, limit - 1)}…`);

// A block of text. Markdown works, with "## " headings and "-# " small print.
export const block = (content) => new TextDisplayBuilder().setContent(content);

// A thin line between parts (or only a gap, with `line: false`).
export const divider = ({ large = false, line = true } = {}) =>
  new SeparatorBuilder().setDivider(line).setSpacing(large ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small);

// A small square picture to put beside text. `size` is one of ThumbnailSize.
export function thumbnail(url, { alt, size } = {}) {
  const picture = new ThumbnailBuilder().setURL(url);
  if (alt) {
    picture.setDescription(clip(alt, 1024));
  }
  if (size !== undefined) {
    picture.setSize(size);
  }
  return picture;
}

// One or more wide pictures.
export const gallery = (...urls) => new MediaGalleryBuilder().addItems(urls.flat().map((url) => new MediaGalleryItemBuilder().setURL(url)));

export function linkButton(label, url, emoji) {
  const button = new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(label);
  return emoji ? button.setEmoji(emoji) : button;
}

export const buttonRow = (...buttons) => new ActionRowBuilder().addComponents(buttons.flat().filter(Boolean));

// A "⋯" button that opens a menu. `groups` is a list of { label?, choices },
// each choice { label, customId or url, description?, emoji?, danger?, disabled? }.
export function moreMenu(groups) {
  return new OverflowMenuBuilder().addGroups(
    groups.map(({ label, choices }) => {
      const group = new OverflowMenuGroupBuilder().addComponents(
        choices.map((choice) => {
          const item = new MenuActionItemBuilder().setLabel(clip(choice.label, MAX_MENU_LABEL));
          if (choice.url) {
            item.setStyle(MenuActionItemStyle.Link).setURL(choice.url);
          } else {
            item.setStyle(choice.danger ? MenuActionItemStyle.Danger : MenuActionItemStyle.Default).setCustomId(choice.customId);
          }
          if (choice.description) {
            item.setDescription(clip(choice.description, 100));
          }
          if (choice.emoji) {
            item.setEmoji(typeof choice.emoji === "string" ? { name: choice.emoji } : choice.emoji);
          }
          if (choice.disabled) {
            item.setDisabled(true);
          }
          return item;
        }),
      );
      return label ? group.setLabel(clip(label, MAX_MENU_LABEL)) : group;
    }),
  );
}

const asBlocks = (content) => [content].flat().filter(Boolean).map((entry) => (typeof entry === "string" ? block(entry) : entry));

// Text with a picture, a button or a "more" menu on its right. Without one
// (a member with no avatar, a link that isn't set) it is just the text.
export function beside(content, accessory) {
  const blocks = asBlocks(content);
  if (!accessory) {
    return blocks;
  }
  const section = new SectionBuilder().addTextDisplayComponents(blocks.slice(0, MAX_BESIDE));
  if (accessory instanceof ThumbnailBuilder) {
    section.setThumbnailAccessory(accessory);
  } else if (accessory instanceof OverflowMenuBuilder) {
    section.setOverflowMenuAccessory(accessory);
  } else {
    section.setButtonAccessory(accessory);
  }
  return [section, ...blocks.slice(MAX_BESIDE)];
}

// Which method of a card or a fold takes which kind of part.
const ADDERS = [
  [TextDisplayBuilder, "addTextDisplayComponents"],
  [SectionBuilder, "addSectionComponents"],
  [SeparatorBuilder, "addSeparatorComponents"],
  [ActionRowBuilder, "addActionRowComponents"],
  [MediaGalleryBuilder, "addMediaGalleryComponents"],
  [CollapsibleBuilder, "addCollapsibleComponents"],
];

// Parts may be nested lists (beside() returns one) with gaps where an optional
// part was left out. Plain text becomes a block.
const flatParts = (parts) => parts.flat(Infinity).filter(Boolean).map((part) => (typeof part === "string" ? block(part) : part));

function addParts(holder, parts) {
  for (const part of flatParts(parts)) {
    const method = ADDERS.find(([kind]) => part instanceof kind)?.[1];
    if (!method || typeof holder[method] !== "function") {
      throw new TypeError(`A ${part?.constructor?.name ?? typeof part} can't go there in a card.`);
    }
    holder[method](part);
  }
  return holder;
}

// One fold of a folding section: a heading people click to show what is under
// it. `open` shows it from the start.
export function fold({ label, description, open = false }, ...parts) {
  const item = new CollapsibleItemBuilder().setLabel(clip(label, MAX_FOLD_LABEL)).setExpanded(open);
  if (description) {
    item.setDescription(clip(description, 100));
  }
  return addParts(item, parts);
}

// A folding section. More than 10 folds become several sections in a row.
export function folds(...items) {
  const all = items.flat(Infinity).filter(Boolean);
  const sections = [];
  for (let start = 0; start < all.length; start += MAX_FOLDS) {
    sections.push(new CollapsibleBuilder().addItems(all.slice(start, start + MAX_FOLDS)));
  }
  return sections;
}

// The message for a card.
//   color   the stripe down its left side (a number), or none
//   parts   what is on the card, top to bottom
//   below   rows of buttons and menus under the card
export function card({ color = null, parts, below = [] }) {
  const container = addParts(new ContainerBuilder(), parts);
  if (Number.isInteger(color)) {
    container.setAccentColor(color);
  }
  return {
    components: [container.toJSON(), ...flatParts(below).map((part) => part.toJSON())],
    flags: CARD_FLAG,
    allowedMentions: { parse: [] },
  };
}

// The same message with more flags, such as MessageFlags.Ephemeral.
export const withFlags = (message, ...flags) => ({ ...message, flags: flags.filter(Boolean).reduce((all, flag) => all | flag, message.flags ?? 0) });

const childrenOf = (component) => [
  ...(component.components ?? []),
  ...(component.accessory ? [component.accessory] : []),
  ...(component.items ?? []).flatMap((item) => item.components ?? []),
  ...(component.groups ?? []).flatMap((group) => group.components ?? []),
];

// What a card message counts towards Discord's limits: { parts, text }.
export function cardSize(message) {
  let parts = 0;
  let text = 0;
  const visit = (component) => {
    parts += 1;
    text += component.type === ComponentType.TextDisplay ? component.content.length : 0;
    // Counted to be safe: Discord doesn't say whether fold headings count.
    for (const item of component.items ?? []) {
      text += (item.label ?? "").length + (item.description ?? "").length;
    }
    childrenOf(component).forEach(visit);
  };
  message.components.forEach(visit);
  return { parts, text };
}

const NEW_PARTS = new Set([ComponentType.Collapsible, ComponentType.OverflowMenu]);

function usesNewParts(components) {
  return components.some(
    (component) => NEW_PARTS.has(component.type) || (component.type === ComponentType.Thumbnail && component.size !== undefined) || usesNewParts(childrenOf(component)),
  );
}

// A "more" menu's choices as ordinary buttons, five to a row.
function menuButtons(menu) {
  return menu.groups
    .flatMap((group) => group.components)
    .map((item) => ({
      type: ComponentType.Button,
      label: item.label,
      ...(item.emoji ? { emoji: item.emoji } : {}),
      ...(item.disabled ? { disabled: true } : {}),
      ...(item.url
        ? { style: ButtonStyle.Link, url: item.url }
        : { style: item.style === MenuActionItemStyle.Danger ? ButtonStyle.Danger : ButtonStyle.Secondary, custom_id: item.custom_id }),
    }));
}

function buttonRows(buttons) {
  const rows = [];
  for (let start = 0; start < buttons.length; start += MAX_ROW_BUTTONS) {
    rows.push({ type: ComponentType.ActionRow, components: buttons.slice(start, start + MAX_ROW_BUTTONS) });
  }
  return rows;
}

// One part without the newest kinds, as a list of parts.
function plainPart(component) {
  switch (component.type) {
    case ComponentType.Collapsible:
      return component.items.flatMap((item) => {
        const heading = `### ${item.label}${item.description ? `\n-# ${item.description}` : ""}`;
        const [first, ...rest] = item.components.flatMap(plainPart);
        // The heading joins the text under it, so the card has no more parts than before.
        const under = (text) => ({ ...text, content: `${heading}\n${text.content}` });
        if (first?.type === ComponentType.TextDisplay) {
          return [under(first), ...rest];
        }
        // Text with a button or a picture beside it: the heading joins that text.
        if (first?.type === ComponentType.Section && first.components[0]?.type === ComponentType.TextDisplay) {
          return [{ ...first, components: [under(first.components[0]), ...first.components.slice(1)] }, ...rest];
        }
        return [{ type: ComponentType.TextDisplay, content: heading }, ...(first ? [first] : []), ...rest];
      });
    case ComponentType.Container:
      return [{ ...component, components: component.components.flatMap(plainPart) }];
    case ComponentType.Section: {
      if (component.accessory?.type === ComponentType.OverflowMenu) {
        return [...component.components, ...buttonRows(menuButtons(component.accessory))];
      }
      return [{ ...component, accessory: plainPart(component.accessory)[0] }];
    }
    case ComponentType.ActionRow:
      return buttonRows(component.components.flatMap((child) => (child.type === ComponentType.OverflowMenu ? menuButtons(child) : [child])));
    case ComponentType.Thumbnail: {
      const { size: _size, ...rest } = component;
      return [rest];
    }
    default:
      return [component];
  }
}

// A card with its folds turned into headings with their content under them,
// its "more" menus into ordinary buttons, and its thumbnails at Discord's
// usual size. Everything on the card is still there.
export const plainLayout = (message) => ({ ...message, components: message.components.flatMap(plainPart) });

// After Discord turns the newest parts down, cards go out in the plain layout
// for this long, then the bot tries the full layout again.
export const PLAIN_LAYOUT_FOR_MS = 10 * 60_000;
let plainUntil = 0;
let warned = false;

// Forgets that Discord turned a card down (tests).
export function resetCardFallback() {
  plainUntil = 0;
  warned = false;
}

// Sends a card: `send(message)` is the call that does it, such as
// (message) => interaction.reply(message). If Discord turns the layout down
// and takes the plain one, the plain layout is used for the next cards too
// (for PLAIN_LAYOUT_FOR_MS), and the bot's console says so once.
export async function sendCard(send, message, { logger = defaultLogger, now = Date.now() } = {}) {
  const newParts = usesNewParts(message.components ?? []);
  if (newParts && now < plainUntil) {
    return send(plainLayout(message));
  }
  try {
    return await send(message);
  } catch (error) {
    if (error?.code !== RESTJSONErrorCodes.InvalidFormBodyOrContentType || !newParts) {
      throw error;
    }
    // If the plain layout fails too, the newest parts weren't the problem.
    const sent = await send(plainLayout(message));
    plainUntil = now + PLAIN_LAYOUT_FOR_MS;
    if (!warned) {
      warned = true;
      logger.warn("Discord turned down a card with folding sections or a menu, so cards are sent in the plain layout for now", { error });
    }
    return sent;
  }
}
