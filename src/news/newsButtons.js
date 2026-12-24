// The buttons that turn Rabble news by DM on and off for the person who
// presses them (members/accountPrefs.js). They sit under /mydata, on the "Add
// Rabble to a server" note (guilds/installNudge.js) and under every news DM
// (newsSender.js), so turning it off is always one press away.
//
// They aren't a command of their own: they ride along with /mydata
// (commands/index.js).

import { ButtonBuilder, ButtonStyle, MessageFlags } from "discord.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";

// news:<on|off>
export const NEWS_PREFIX = "news:";

// The button that turns news on (`on` true) or off.
export function newsButton(on, language) {
  return new ButtonBuilder()
    .setCustomId(`${NEWS_PREFIX}${on ? "on" : "off"}`)
    .setStyle(ButtonStyle.Secondary)
    .setLabel(translate(language, on ? "newsTurnOn" : "newsTurnOff"))
    .setEmoji(on ? "🔔" : "🔕");
}

// Options: prefs (AccountPrefStore), forcedLanguage
export function createNewsButtons({ prefs, forcedLanguage }) {
  async function pressed(interaction) {
    const on = interaction.customId === `${NEWS_PREFIX}on`;
    prefs.setNews(interaction.user.id, on);
    const key = on ? "newsNowOn" : "newsNowOff";
    await interaction.reply({ content: translate(pickLanguage(interaction.locale, forcedLanguage), key), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    return result(Status.SUCCESS, key);
  }
  return { componentPrefixes: { [NEWS_PREFIX]: { label: "Rabble news buttons", handle: pressed } } };
}
