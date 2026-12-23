// Reading card messages (src/messages/cards.js) in tests.

import { ComponentType } from "discord.js";

const childrenOf = (part) => [
  ...(part.components ?? []),
  ...(part.accessory ? [part.accessory] : []),
  ...(part.items ?? []).flatMap((item) => item.components ?? []),
  ...(part.groups ?? []).flatMap((group) => group.components ?? []),
];

// Every part of a card message, nested ones included, top to bottom.
export function partsOf(message) {
  const all = [];
  const visit = (part) => {
    all.push(part);
    childrenOf(part).forEach(visit);
  };
  message.components.forEach(visit);
  return all;
}

const ofType = (message, type) => partsOf(message).filter((part) => part.type === type);

// All the card's text, a block per line group, folds included.
export const textOf = (message) => ofType(message, ComponentType.TextDisplay).map((part) => part.content).join("\n");

// Every line of the card's text.
export const linesOf = (message) => textOf(message).split("\n");

// The value of a fact line like "📅 **Created** 3 May 2024": what follows the
// bold label. Undefined when the card has no such line.
export function factOf(message, label) {
  const marker = `**${label}** `;
  const line = linesOf(message).find((entry) => entry.includes(marker));
  return line?.slice(line.indexOf(marker) + marker.length);
}

// Its folds: { label, description, expanded, text }.
export const foldsOf = (message) =>
  ofType(message, ComponentType.Collapsible)
    .flatMap((part) => part.items)
    .map((item) => ({
      label: item.label,
      description: item.description,
      expanded: item.expanded ?? false,
      text: textOf({ components: item.components }),
    }));

export const fold = (message, label) => foldsOf(message).find((item) => item.label === label);

export const buttonsOf = (message) => ofType(message, ComponentType.Button);
export const linksOf = (message) => buttonsOf(message).map((button) => button.url).filter(Boolean);
export const thumbnailOf = (message) => ofType(message, ComponentType.Thumbnail)[0]?.media.url;
export const colorOf = (message) => message.components.find((part) => part.type === ComponentType.Container)?.accent_color;
// The rows of buttons and menus under the card.
export const rowsBelow = (message) => message.components.filter((part) => part.type === ComponentType.ActionRow);
