// /time: everyone's own time zone, so people in other countries know what
// time it is for someone before pinging them.
//
//   /time set timezone      save yours (an IANA name like Europe/Berlin; suggestions as you type)
//   /time show [member]     their local time, or yours
//   /time clear             forget yours
//
// One time zone per person, for every server. /remind set at, /timestamp and
// /userinfo use it too. /mydata lists and deletes it.

import { InteractionContextType, MessageFlags, SlashCommandBuilder } from "discord.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { findTimeZone, localTime, noTimeZones, suggestTimeZones, utcOffsetLabel } from "../members/timeZones.js";
import { withDescription } from "./moderation.js";

const COMMAND_NAME = "time";

export function buildTimeCommandData() {
  return withDescription(new SlashCommandBuilder().setName(COMMAND_NAME).setContexts(InteractionContextType.Guild), "timeCommandDescription")
    .addSubcommand((sub) =>
      withDescription(sub.setName("set"), "timeSetDescription").addStringOption((option) =>
        withDescription(option.setName("timezone"), "timeZoneOptionDescription").setRequired(true).setAutocomplete(true).setMaxLength(64),
      ),
    )
    .addSubcommand((sub) => withDescription(sub.setName("show"), "timeShowDescription").addUserOption((option) => withDescription(option.setName("member"), "timeMemberOptionDescription")))
    .addSubcommand((sub) => withDescription(sub.setName("clear"), "timeClearDescription"))
    .toJSON();
}

// Options: timeZones (TimeZoneStore), forcedLanguage, now
export function createTimeCommand({ timeZones = noTimeZones, forcedLanguage, now = Date.now }) {
  async function execute(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const text = (key, values) => translate(language, key, values);
    const answer = async (status, key, values = {}, { visible = false } = {}) => {
      await interaction.reply({ content: text(key, values), allowedMentions: { parse: [] }, ...(visible ? {} : { flags: MessageFlags.Ephemeral }) });
      return result(status, key, values);
    };
    const userId = interaction.user.id;
    const describe = (zone) => ({ time: localTime(zone, now(), language), zone, offset: utcOffsetLabel(zone, now()) });

    switch (interaction.options.getSubcommand()) {
      case "set": {
        const zone = findTimeZone(interaction.options.getString("timezone", true));
        if (!zone) {
          return answer(Status.REFUSED, "timeBadZone", { zone: interaction.options.getString("timezone", true).slice(0, 64) });
        }
        timeZones.set(userId, zone);
        return answer(Status.SUCCESS, "timeSaved", describe(zone));
      }
      case "clear":
        return answer(Status.SUCCESS, timeZones.clear(userId) ? "timeCleared" : "timeNothingToClear");
      default: {
        const user = interaction.options.getUser("member") ?? interaction.user;
        const zone = timeZones.get(user.id);
        if (!zone) {
          return answer(Status.SUCCESS, user.id === userId ? "timeNotSetYou" : "timeNotSet", { member: `<@${user.id}>` });
        }
        return answer(Status.SUCCESS, user.id === userId ? "timeShowYou" : "timeShow", { member: `<@${user.id}>`, ...describe(zone) }, { visible: true });
      }
    }
  }

  async function autocomplete(interaction) {
    await interaction.respond(suggestTimeZones(interaction.options.getFocused()).map((zone) => ({ name: zone, value: zone })));
  }

  return { name: COMMAND_NAME, data: buildTimeCommandData(), execute, autocomplete };
}
