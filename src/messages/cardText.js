// Reads a card message back. A card (Discord's "Components V2") has text,
// sections, pictures, files, folding sections and buttons in place of
// `content` and `embeds`, so anything that shows a message after it is gone,
// such as a transcript, has to read those parts or the message looks empty.

import { ComponentType, MessageFlags } from "discord.js";

// discord.js gives a received message's parts as objects with toJSON(); the
// bot's own cards and the tests have them as plain data already.
const plain = (component) => (typeof component?.toJSON === "function" ? component.toJSON() : component);

// "photo.png" from a link to it, or null.
function fileName(url) {
  try {
    return decodeURIComponent(new URL(url).pathname.split("/").pop()) || null;
  } catch {
    return null;
  }
}

// Whether the message is laid out as a card.
export const isCardMessage = (message) =>
  Boolean(message?.flags?.has?.(MessageFlags.IsComponentsV2)) ||
  (message?.components ?? []).some((component) => {
    const type = plain(component)?.type;
    return type !== undefined && type !== ComponentType.ActionRow;
  });

// A button, a menu or a "more" menu as short markdown: a link stays a link,
// anything else is its label in a code span.
function controlLabels(part) {
  switch (part?.type) {
    case ComponentType.Button: {
      const label = part.label ?? part.emoji?.name;
      if (!label) {
        return [];
      }
      return [part.url ? `[${label.replace(/[[\]]/g, "")}](<${part.url}>)` : `\`${label.replace(/`/g, "'")}\``];
    }
    case ComponentType.OverflowMenu:
      return (part.groups ?? []).flatMap((group) => group.components ?? []).flatMap((item) => controlLabels({ ...item, type: ComponentType.Button }));
    case ComponentType.StringSelect:
    case ComponentType.UserSelect:
    case ComponentType.RoleSelect:
    case ComponentType.MentionableSelect:
    case ComponentType.ChannelSelect:
      return part.placeholder ? [`\`${part.placeholder.replace(/`/g, "'")}\``] : [];
    default:
      return [];
  }
}

// What a message's parts hold, top to bottom:
//   { text, color, pictures: [url], files: [{ name, size, url }] }
// `text` is markdown. A fold is its heading in bold with what is under it, and
// a row of buttons is one small line. `color` is the first card's stripe, or
// null. `size` is in bytes, or null when Discord doesn't say.
export function readCard(components) {
  const lines = [];
  const pictures = [];
  const files = [];
  let color = null;

  const controls = (parts) => {
    const labels = parts.flatMap(controlLabels);
    if (labels.length > 0) {
      lines.push(`-# ${labels.join(" · ")}`);
    }
  };
  const visit = (component) => {
    const part = plain(component);
    switch (part?.type) {
      case ComponentType.TextDisplay:
        lines.push(part.content ?? "");
        break;
      case ComponentType.Container:
        color ??= part.accent_color ?? null;
        (part.components ?? []).forEach(visit);
        break;
      case ComponentType.Section:
        (part.components ?? []).forEach(visit);
        if (part.accessory?.type === ComponentType.Thumbnail) {
          visit(part.accessory);
        } else if (part.accessory) {
          controls([part.accessory]);
        }
        break;
      case ComponentType.Thumbnail:
        if (part.media?.url) {
          pictures.push(part.media.url);
        }
        break;
      case ComponentType.MediaGallery:
        pictures.push(...(part.items ?? []).map((item) => item.media?.url).filter(Boolean));
        break;
      case ComponentType.File:
        files.push({ name: part.name ?? fileName(part.file?.url) ?? "file", size: part.size ?? null, url: part.file?.url ?? null });
        break;
      case ComponentType.Collapsible:
        for (const item of part.items ?? []) {
          lines.push(`**${item.label}**${item.description ? `\n-# ${item.description}` : ""}`);
          (item.components ?? []).forEach(visit);
        }
        break;
      case ComponentType.ActionRow:
        controls(part.components ?? []);
        break;
      default:
        // Dividers, and kinds of part newer than this.
        break;
    }
  };
  (components ?? []).forEach(visit);
  return { text: lines.join("\n"), color, pictures, files };
}
