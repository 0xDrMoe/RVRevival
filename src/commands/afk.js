// /afk [message] [welcome-back]: say you're away. Mentions of you get an
// answer with your message, and your next message marks you back.
// welcome-back:False turns off the "Welcome back" message for you, and the
// bot remembers it. See afk/afk.js.

import { InteractionContextType, MessageFlags, SlashCommandBuilder } from "discord.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { MAX_AFK_MESSAGE_LENGTH } from "../afk/afk.js";
import { withDescription } from "./moderation.js";

const COMMAND_NAME = "afk";
const WELCOME_BACK_OPTION = "welcome-back";

export function buildAfkCommandData() {
  return withDescription(new SlashCommandBuilder().setName(COMMAND_NAME).setContexts(InteractionContextType.Guild), "afkCommandDescription")
    .addStringOption((option) => withDescription(option.setName("message"), "afkMessageOptionDescription").setMaxLength(MAX_AFK_MESSAGE_LENGTH))
    .addBooleanOption((option) => withDescription(option.setName(WELCOME_BACK_OPTION), "afkWelcomeBackOptionDescription"))
    .toJSON();
}

// Options: afk (afk/afk.js), forcedLanguage
export function createAfkCommand({ afk, forcedLanguage }) {
  async function execute(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const answer = async (status, key, values = {}) => {
      await interaction.reply({ content: translate(language, key, values), allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
      return result(status, key, values);
    };
    if (!interaction.inCachedGuild()) {
      return answer(Status.REFUSED, "guildOnly");
    }
    // Mentions and line breaks would make the notices noisy.
    const message =
      interaction.options
        .getString("message")
        ?.replace(/\s+/g, " ")
        .replace(/@(everyone|here)/g, "@​$1")
        .trim()
        .slice(0, MAX_AFK_MESSAGE_LENGTH) || null;
    // Left out, their last choice stands.
    const welcomeBack = interaction.options.getBoolean(WELCOME_BACK_OPTION);
    if (welcomeBack !== null) {
      afk.setWelcomeBack(interaction.user.id, welcomeBack);
    }
    await afk.setAway(interaction.member, message);

    const key = message ? "afkSet" : "afkSetNoMessage";
    const values = { message: message ?? "" };
    // Says so whenever it's off, so nobody wonders later why the bot was silent.
    const note = !afk.welcomesBack(interaction.user.id) ? "afkWelcomeBackOff" : welcomeBack ? "afkWelcomeBackOn" : null;
    const lines = [translate(language, key, values), ...(note ? [translate(language, note)] : [])];
    await interaction.reply({ content: lines.join("\n"), allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
    return result(Status.SUCCESS, key, values);
  }

  return { name: COMMAND_NAME, data: buildAfkCommandData(), execute };
}
