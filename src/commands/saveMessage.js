// Two small helpers for finding messages again:
//
//   Save message (Apps menu on a message)   DMs you a copy with a link back to it
//   /firstmessage [channel]                  links the first message in a channel
//
// Save message works for everyone, so it never posts in the channel. Its DM
// has a Delete button, so saved copies can be tidied up from the DM. If your
// DMs are closed, the copy is shown only to you instead.

import {
  ActionRowBuilder,
  ApplicationCommandType,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ContextMenuCommandBuilder,
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { discordLocalizations, pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { sendDm } from "../utils/dms.js";

export const SAVE_COMMAND = "Save message";
export const SAVE_DELETE_ID = "save:delete";
const SAVE_COLOR = 0x5865f2;
const IMAGE = /\.(png|jpe?g|gif|webp)(\?|$)/i;

export function buildSaveMenuData() {
  return new ContextMenuCommandBuilder()
    .setName(SAVE_COMMAND)
    .setNameLocalizations(discordLocalizations("contextSaveMessage"))
    .setType(ApplicationCommandType.Message)
    .setContexts(InteractionContextType.Guild)
    .toJSON();
}

export function buildFirstMessageCommandData() {
  return new SlashCommandBuilder()
    .setName("firstmessage")
    .setDescription(translate("en", "firstMessageCommandDescription"))
    .setDescriptionLocalizations(discordLocalizations("firstMessageCommandDescription"))
    .setContexts(InteractionContextType.Guild)
    .addChannelOption((option) =>
      option
        .setName("channel")
        .setDescription(translate("en", "firstMessageChannelOption"))
        .setDescriptionLocalizations(discordLocalizations("firstMessageChannelOption"))
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.PublicThread, ChannelType.PrivateThread, ChannelType.AnnouncementThread),
    )
    .toJSON();
}

const jumpRow = (url, label) => new ActionRowBuilder().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(label));

// The saved copy: author, text, first image, other files as links, where and when.
export function buildSavedCopy(message, language) {
  const text = (key, values) => translate(language, key, values);
  const attachments = [...(message.attachments?.values?.() ?? [])];
  const image = attachments.find((file) => file.contentType?.startsWith("image/") || IMAGE.test(file.name ?? file.url ?? ""));
  const files = attachments.filter((file) => file !== image).map((file) => `[${file.name ?? "file"}](${file.url})`);
  const body = [message.content || (message.embeds?.length ? text("saveOnlyEmbeds") : ""), files.length > 0 ? files.join("\n") : ""]
    .filter(Boolean)
    .join("\n\n");
  const embed = new EmbedBuilder()
    .setColor(SAVE_COLOR)
    .setAuthor({ name: message.author?.displayName ?? message.author?.username ?? "?", iconURL: message.author?.displayAvatarURL?.() || undefined })
    .setDescription(body.slice(0, 4096) || text("saveEmpty"))
    .addFields({ name: text("saveWhere"), value: `${message.guild?.name ?? ""} › <#${message.channelId}>`.slice(0, 1024) })
    .setTimestamp(message.createdTimestamp ?? null);
  if (image) {
    embed.setImage(image.url);
  }
  const row = jumpRow(message.url, text("starboardJump")).addComponents(
    new ButtonBuilder().setCustomId(SAVE_DELETE_ID).setStyle(ButtonStyle.Secondary).setLabel(text("saveDeleteButton")),
  );
  return { embeds: [embed], components: [row], allowedMentions: { parse: [] } };
}

// Options: forcedLanguage, dm (tests)
export function createSaveMessageCommands({ forcedLanguage, dm = sendDm } = {}) {
  const languageOf = (interaction) => pickLanguage(interaction.locale, forcedLanguage);

  async function save(interaction) {
    const language = languageOf(interaction);
    const message = interaction.targetMessage;
    const copy = buildSavedCopy(message, language);
    try {
      await dm(interaction.user, copy);
    } catch {
      // Closed DMs: show the copy here, only to them.
      await interaction.reply({ ...copy, content: translate(language, "saveDmClosed"), components: [jumpRow(message.url, translate(language, "starboardJump"))], flags: MessageFlags.Ephemeral });
      return result(Status.SUCCESS, "saveDmClosed");
    }
    await interaction.reply({ content: translate(language, "saveDone"), flags: MessageFlags.Ephemeral });
    return result(Status.SUCCESS, "saveDone");
  }

  // The Delete button on a saved copy in someone's DMs.
  async function deleteSaved(interaction) {
    if (interaction.inGuild?.()) {
      return interaction.reply({ content: translate(languageOf(interaction), "saveDeleteDmOnly"), flags: MessageFlags.Ephemeral });
    }
    await interaction.deferUpdate();
    await interaction.message.delete().catch(() => {});
    return undefined;
  }

  async function firstMessage(interaction) {
    const language = languageOf(interaction);
    const text = (key, values) => translate(language, key, values);
    const refuse = async (key, values) => {
      await interaction.reply({ content: text(key, values), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      return result(Status.REFUSED, key, values);
    };
    if (!interaction.inCachedGuild()) {
      return refuse("guildOnly");
    }
    const channel = interaction.options.getChannel("channel") ?? interaction.channel;
    const mention = `<#${channel?.id ?? interaction.channelId}>`;
    // Only channels the asker can read, so it can't peek into hidden ones.
    const needed = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory];
    if (!channel?.messages || !channel.permissionsFor?.(interaction.member)?.has(needed)) {
      return refuse("firstMessageNoAccess", { channel: mention });
    }
    if (!channel.permissionsFor(interaction.guild.members.me)?.has(needed)) {
      return refuse("firstMessageBotNoAccess", { channel: mention });
    }
    const found = await channel.messages.fetch({ after: "0", limit: 1 }).catch(() => null);
    const first = found?.first?.();
    if (!first) {
      return refuse("firstMessageNone", { channel: mention });
    }
    await interaction.reply({
      content: text("firstMessageFound", { channel: mention, author: `<@${first.author.id}>`, when: `<t:${Math.floor(first.createdTimestamp / 1000)}:D>` }),
      components: [jumpRow(first.url, text("starboardJump"))],
      allowedMentions: { parse: [] },
    });
    return result(Status.SUCCESS, "firstMessageFound");
  }

  return [
    {
      name: SAVE_COMMAND,
      data: buildSaveMenuData(),
      execute: save,
      components: { [SAVE_DELETE_ID]: { label: "Delete saved message", handle: deleteSaved } },
    },
    { name: "firstmessage", data: buildFirstMessageCommandData(), execute: firstMessage },
  ];
}
