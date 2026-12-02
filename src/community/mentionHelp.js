// Mentioning the bot on its own ("@Rabble") gets a short hello with where to
// start: /guide, /dashboard and buttons to the Guide and the server's page.
// At most once a minute per channel, so it can't be used to spam.

import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, PermissionFlagsBits } from "discord.js";
import { accentColor } from "../branding/branding.js";
import { BRAND_COLOR } from "../guilds/guildJoin.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { dashboardLink } from "../commands/dashboard.js";
import { linkCommands } from "../commands/commandMentions.js";

const COOLDOWN_MS = 60_000;

// Whether a message is just a mention of the bot (with nothing else but spaces and punctuation).
export function isBareMention(content, botId) {
  const rest = String(content ?? "").replace(new RegExp(`<@!?${botId}>`, "g"), "");
  return rest !== String(content ?? "") && /^[\s?!.,👋]*$/u.test(rest);
}

export function buildMentionHelp({ language = "en", dashboardUrl, guildId, color } = {}) {
  const text = (key, values) => translate(language, key, values);
  const embed = new EmbedBuilder()
    .setColor(color ?? BRAND_COLOR)
    .setTitle(text("mentionHelpTitle"))
    .setDescription(linkCommands(text("mentionHelpBody")));
  const buttons = [];
  if (dashboardUrl) {
    buttons.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(text("mentionHelpGuide")).setEmoji("📘").setURL(`${dashboardUrl}/guide`));
    buttons.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(text("dashboardOpen")).setEmoji("🦋").setURL(dashboardLink(dashboardUrl, guildId)));
  }
  return { embeds: [embed], components: buttons.length > 0 ? [new ActionRowBuilder().addComponents(...buttons)] : [] };
}

// Options: guildSettings, dashboardUrl, forcedLanguage, logger
export function createMentionHelp({ guildSettings, dashboardUrl, forcedLanguage, logger, now = Date.now }) {
  // channel ID -> when the last hello was posted there.
  const lastPosted = new Map();

  async function messageCreated(message) {
    const botId = message.client?.user?.id;
    if (!message.guild || !botId || message.author?.bot || message.webhookId || !isBareMention(message.content, botId)) {
      return;
    }
    const channel = message.channel;
    if (lastPosted.has(channel.id) && now() - lastPosted.get(channel.id) < COOLDOWN_MS) {
      return;
    }
    if (!channel.permissionsFor?.(message.guild.members.me)?.has([PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
      return;
    }
    lastPosted.set(channel.id, now());
    if (lastPosted.size > 5000) {
      lastPosted.clear();
    }
    const language = pickLanguage(message.guild.preferredLocale, forcedLanguage);
    await message
      .reply({
        ...buildMentionHelp({ language, dashboardUrl, guildId: message.guild.id, color: accentColor(guildSettings, message.guild.id, BRAND_COLOR) }),
        allowedMentions: { parse: [], repliedUser: false },
      })
      .catch((error) => logger.warn("Couldn't answer a mention", { guildId: message.guild.id, error }));
  }

  return { messageCreated };
}
