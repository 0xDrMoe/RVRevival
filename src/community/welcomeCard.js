// The welcome card (Setting.WELCOME_CARD, dashboard: Welcome & leave): a
// picture under the welcome message with the new member's avatar, their name
// and which member they are. Drawn by images/cards.js.

import { AttachmentBuilder } from "discord.js";
import { accentColor } from "../branding/branding.js";
import { BRAND_COLOR } from "../guilds/guildJoin.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { cardLookFor, CardKind } from "../images/cardLook.js";
import { hexColor, renderWelcomeCard } from "../images/cards.js";
import { Setting } from "../settings/guildSettings.js";

export const WELCOME_CARD_NAME = "welcome.png";
// Cards per server per minute; more joins than that (a raid) get the text only.
export const WELCOME_CARDS_PER_MINUTE = 10;

export const welcomeCardOn = (guildSettings, guildId) => guildSettings.get(guildId, Setting.WELCOME_CARD) === true;

// What the card shows, in the server's language.
export function welcomeCardData(guildSettings, guild, member, forcedLanguage) {
  const language = pickLanguage(guild.preferredLocale, forcedLanguage);
  const count = Number.isInteger(guild.memberCount) && guild.memberCount > 0 ? new Intl.NumberFormat(language).format(guild.memberCount) : null;
  return {
    title: translate(language, "welcomeCardTitle").toLocaleUpperCase(language),
    name: member.displayName ?? member.user?.globalName ?? member.user?.username ?? "",
    subtitle: count ? translate(language, "welcomeCardSubtitle", { count, server: guild.name }) : translate(language, "welcomeCardSubtitleNoCount", { server: guild.name }),
    color: hexColor(accentColor(guildSettings, guild.id, BRAND_COLOR)),
    look: cardLookFor(guildSettings, guild.id, CardKind.WELCOME),
    avatarUrl: member.displayAvatarURL?.({ extension: "png", size: 256, forceStatic: true }) ?? member.user?.displayAvatarURL?.({ extension: "png", size: 256, forceStatic: true }) ?? null,
  };
}

// The card as PNG bytes, or null when it couldn't be drawn (the message goes without it).
export async function welcomeCardBytes(guildSettings, guild, member, { forcedLanguage, logger, render = renderWelcomeCard } = {}) {
  try {
    return await render(welcomeCardData(guildSettings, guild, member, forcedLanguage));
  } catch (error) {
    logger?.warn("Couldn't draw a welcome card", { guildId: guild.id, error });
    return null;
  }
}

export const welcomeCardAttachment = (bytes) => new AttachmentBuilder(bytes, { name: WELCOME_CARD_NAME });
