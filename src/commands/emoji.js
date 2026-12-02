// Adding emoji and stickers to the server from where you see them:
//
//   Apps > Add emoji           on a message: its custom emoji and stickers
//   /emoji add emojis [name]   custom emoji pasted into the command
//
// One emoji is added at once; with more, a menu asks which ones (up to 25).
// Needs Create Expressions (or Manage Expressions), and the bot needs Create
// Expressions too. Discord's own built-in emoji and stickers can't be added.

import {
  ActionRowBuilder,
  ApplicationCommandType,
  ContextMenuCommandBuilder,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StickerFormatType,
  StringSelectMenuBuilder,
} from "discord.js";
import { discordLocalizations, pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { withDescription } from "./moderation.js";

export const ADD_EMOJI_COMMAND = "Add emoji";
export const EMOJI_PICK_ID = "emoji:pick";
const MAX_CHOICES = 25;
const CUSTOM_EMOJI = /<(a?):(\w{2,32}):(\d{17,20})>/g;
// Either permission lets a member add expressions.
const EXPRESSION_PERMISSIONS = [PermissionFlagsBits.CreateGuildExpressions, PermissionFlagsBits.ManageGuildExpressions];
// Discord's errors for a full emoji or sticker list, and a file it refused.
const FULL_ERRORS = new Set([30008, 30039]);
const BAD_FILE_ERRORS = new Set([50045, 50046, 50138, 50035]);

// Custom emoji in some text, each once: [{ kind: "emoji", id, name, animated }].
export function findCustomEmoji(text) {
  const found = new Map();
  for (const [, animated, name, id] of String(text ?? "").matchAll(CUSTOM_EMOJI)) {
    if (!found.has(id)) {
      found.set(id, { kind: "emoji", id, name, animated: animated === "a" });
    }
  }
  return [...found.values()];
}

// What a message has that can be added: custom emoji, then guild stickers
// (Discord's own stickers and Lottie ones can't be uploaded by a server).
export function addableFrom(message) {
  const stickers = [...(message.stickers?.values?.() ?? [])]
    .filter((sticker) => sticker.guildId !== null && sticker.format !== StickerFormatType.Lottie)
    .map((sticker) => ({ kind: "sticker", id: sticker.id, name: sticker.name }));
  return [...findCustomEmoji(message.content), ...stickers].slice(0, MAX_CHOICES);
}

// Menu values: "e:<id>:<a or s>:<name>" or "s:<id>:<name>" (at most 100 characters).
export const encodeItem = (item) => (item.kind === "emoji" ? `e:${item.id}:${item.animated ? "a" : "s"}:${item.name}` : `s:${item.id}:${item.name.slice(0, 60)}`);

export function decodeItem(value) {
  const emoji = /^e:(\d{17,20}):([as]):(\w{2,32})$/.exec(value);
  if (emoji) {
    return { kind: "emoji", id: emoji[1], animated: emoji[2] === "a", name: emoji[3] };
  }
  const sticker = /^s:(\d{17,20}):(.{1,60})$/.exec(value);
  return sticker ? { kind: "sticker", id: sticker[1], name: sticker[2] } : null;
}

// A name Discord accepts for an emoji: 2 to 32 letters, digits or _.
export function cleanEmojiName(name, fallback = "emoji") {
  const cleaned = String(name ?? "").replace(/[^\w]/g, "_").replace(/_+/g, "_").slice(0, 32);
  return cleaned.length >= 2 ? cleaned : fallback;
}

const emojiUrl = (item) => `https://cdn.discordapp.com/emojis/${item.id}.${item.animated ? "gif" : "png"}?size=128&quality=lossless`;

export function buildEmojiCommandData() {
  const command = new SlashCommandBuilder()
    .setName("emoji")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.CreateGuildExpressions);
  return withDescription(command, "emojiCommandDescription")
    .addSubcommand((sub) =>
      withDescription(sub.setName("add"), "emojiAddDescription")
        .addStringOption((option) => withDescription(option.setName("emojis"), "emojiEmojisOptionDescription").setRequired(true).setMaxLength(1000))
        .addStringOption((option) => withDescription(option.setName("name"), "emojiNameOptionDescription").setMinLength(2).setMaxLength(32)),
    )
    .toJSON();
}

function buildMenuData() {
  return new ContextMenuCommandBuilder()
    .setName(ADD_EMOJI_COMMAND)
    .setNameLocalizations(discordLocalizations("contextAddEmoji"))
    .setType(ApplicationCommandType.Message)
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.CreateGuildExpressions)
    .toJSON();
}

// Options: forcedLanguage, logger
export function createEmojiCommands({ forcedLanguage, logger }) {
  const languageOf = (interaction) => pickLanguage(interaction.locale, forcedLanguage);

  async function answer(interaction, status, key, values = {}) {
    const payload = { content: translate(languageOf(interaction), key, values), allowedMentions: { parse: [] } };
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply({ ...payload, components: [] });
    } else {
      await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
    }
    return result(status, key, values);
  }

  // Why this member or the bot can't add anything here, as a reply; else null.
  function refusal(interaction) {
    if (!interaction.inCachedGuild()) {
      return () => answer(interaction, Status.REFUSED, "guildOnly");
    }
    if (!EXPRESSION_PERMISSIONS.some((bit) => interaction.memberPermissions?.has(bit))) {
      return () => answer(interaction, Status.REFUSED, "emojiNoPermission");
    }
    if (!EXPRESSION_PERMISSIONS.some((bit) => interaction.guild.members.me?.permissions.has(bit))) {
      return () => answer(interaction, Status.FAILED, "emojiBotNoPermission");
    }
    return null;
  }

  // Adds each item; returns the mentions of what was added and what failed.
  async function addItems(guild, items, { by, rename } = {}) {
    const added = [];
    const failed = [];
    let full = false;
    for (const item of items) {
      const reason = `Added by ${by}`;
      try {
        if (item.kind === "emoji") {
          const name = cleanEmojiName(rename ?? item.name);
          const emoji = await guild.emojis.create({ attachment: emojiUrl(item), name, reason });
          added.push(emoji.toString());
        } else {
          const original = await guild.client.fetchSticker(item.id);
          const sticker = await guild.stickers.create({
            file: original.url,
            name: (rename ?? original.name).slice(0, 30).padEnd(2, "_"),
            tags: original.tags || "⭐",
            description: original.description ?? "",
            reason,
          });
          added.push(`**${sticker.name}** (sticker)`);
        }
      } catch (error) {
        if (FULL_ERRORS.has(error?.code)) {
          full = true;
          break;
        }
        if (!BAD_FILE_ERRORS.has(error?.code) && error?.status !== 404) {
          logger?.warn("Couldn't add an emoji or sticker", { guildId: guild.id, error });
        }
        failed.push(item.kind === "emoji" ? `:${item.name}:` : item.name);
      }
    }
    return { added, failed, full };
  }

  async function finish(interaction, outcome) {
    const text = (key, values) => translate(languageOf(interaction), key, values);
    const lines = [];
    if (outcome.added.length > 0) {
      lines.push(text("emojiAdded", { list: outcome.added.join(" ") }));
    }
    if (outcome.failed.length > 0) {
      lines.push(text("emojiFailed", { list: outcome.failed.join(", ") }));
    }
    if (outcome.full) {
      lines.push(text("emojiFull"));
    }
    const payload = { content: lines.join("\n"), allowedMentions: { parse: [] }, components: [] };
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(payload);
    } else {
      await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
    }
    return result(outcome.added.length > 0 ? Status.SUCCESS : Status.FAILED, outcome.added.length > 0 ? "emojiAdded" : "emojiFailed");
  }

  // One item: add it now. More: ask which with a menu.
  async function offer(interaction, items, { rename } = {}) {
    if (items.length === 0) {
      return answer(interaction, Status.REFUSED, "emojiNoneFound");
    }
    if (items.length === 1) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      return finish(interaction, await addItems(interaction.guild, items, { by: interaction.user.tag ?? interaction.user.id, rename }));
    }
    const text = (key, values) => translate(languageOf(interaction), key, values);
    const menu = new StringSelectMenuBuilder()
      .setCustomId(EMOJI_PICK_ID)
      .setPlaceholder(text("emojiPickPlaceholder"))
      .setMinValues(1)
      .setMaxValues(items.length)
      .addOptions(
        items.map((item) => ({
          label: item.kind === "emoji" ? `:${item.name}:` : `${item.name} (sticker)`.slice(0, 100),
          value: encodeItem(item),
          ...(item.kind === "emoji" ? { emoji: { id: item.id, name: item.name, animated: item.animated } } : {}),
        })),
      );
    await interaction.reply({
      content: text("emojiPick", { count: items.length }),
      components: [new ActionRowBuilder().addComponents(menu)],
      flags: MessageFlags.Ephemeral,
    });
    return result(Status.SUCCESS);
  }

  async function fromMessage(interaction) {
    const refuse = refusal(interaction);
    if (refuse) {
      return refuse();
    }
    return offer(interaction, addableFrom(interaction.targetMessage));
  }

  async function fromCommand(interaction) {
    const refuse = refusal(interaction);
    if (refuse) {
      return refuse();
    }
    const items = findCustomEmoji(interaction.options.getString("emojis", true)).slice(0, MAX_CHOICES);
    const rename = interaction.options.getString("name") ?? undefined;
    if (rename && items.length > 1) {
      return answer(interaction, Status.REFUSED, "emojiNameOnlyOne");
    }
    if (items.length > 1) {
      // Pasted on purpose, so all of them are added.
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      return finish(interaction, await addItems(interaction.guild, items, { by: interaction.user.tag ?? interaction.user.id }));
    }
    return offer(interaction, items, { rename });
  }

  async function picked(interaction) {
    const refuse = refusal(interaction);
    if (refuse) {
      return refuse();
    }
    const items = (interaction.values ?? []).map(decodeItem).filter(Boolean);
    await interaction.deferUpdate();
    return finish(interaction, await addItems(interaction.guild, items, { by: interaction.user.tag ?? interaction.user.id }));
  }

  return [
    { name: "emoji", data: buildEmojiCommandData(), execute: fromCommand },
    {
      name: ADD_EMOJI_COMMAND,
      data: buildMenuData(),
      execute: fromMessage,
      components: { [EMOJI_PICK_ID]: { label: "Add emoji menu", handle: picked } },
    },
  ];
}
