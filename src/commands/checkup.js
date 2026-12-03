// /checkup: what Rabble can't do in this server because it lacks a Discord
// permission, feature by feature (server-wide, per channel, and roles it's set
// to give that sit above its own). The same check as the dashboard's warnings
// (permissions/featureNeeds.js). Staff only (Manage Server), and private.

import { EmbedBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { problemLines, serverProblems } from "../permissions/botAccess.js";
import { dashboardButtonRow, dashboardLink } from "./dashboard.js";
import { withDescription } from "./moderation.js";

const COMMAND_NAME = "checkup";
// Discord's limit for an embed description, with room for the "and N more" line.
const MAX_DESCRIPTION = 3900;

export function buildCheckupCommandData() {
  return withDescription(
    new SlashCommandBuilder()
      .setName(COMMAND_NAME)
      .setContexts(InteractionContextType.Guild)
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    "checkupCommandDescription",
  ).toJSON();
}

// Lines joined up to Discord's limit; the rest are counted, never cut.
export function fitLines(language, lines, limit = MAX_DESCRIPTION) {
  const shown = [];
  let length = 0;
  for (const line of lines) {
    if (length + line.length + 1 > limit) {
      break;
    }
    shown.push(line);
    length += line.length + 1;
  }
  const rest = lines.length - shown.length;
  return rest > 0 ? [...shown, translate(language, "checkupMore", { count: rest })].join("\n") : shown.join("\n");
}

// The embed for a server's problems (serverProblems()).
export function buildCheckupEmbed(language, guild, problems) {
  const required = { features: problems.features.filter((problem) => !problem.optional), rolesTooHigh: problems.rolesTooHigh };
  const optional = { features: problems.features.filter((problem) => problem.optional), rolesTooHigh: [] };
  const requiredLines = problemLines(language, guild, required).map((line) => `• ${line}`);
  const optionalLines = problemLines(language, guild, optional).map((line) => `• ${line}`);
  const embed = new EmbedBuilder().setTitle(translate(language, "checkupTitle"));
  if (requiredLines.length === 0 && optionalLines.length === 0) {
    return embed.setColor(0x57f287).setDescription(translate(language, "checkupAllGood"));
  }
  const parts = [];
  if (requiredLines.length > 0) {
    parts.push(translate(language, "checkupRequiredIntro", { count: requiredLines.length }), ...requiredLines);
  }
  if (optionalLines.length > 0) {
    parts.push(requiredLines.length > 0 ? "" : null, translate(language, "checkupOptionalIntro"), ...optionalLines);
  }
  return embed
    .setColor(requiredLines.length > 0 ? 0xf59e0b : 0x5865f2)
    .setDescription(fitLines(language, parts.filter((part) => part !== null)))
    .setFooter({ text: translate(language, "checkupFooter") });
}

// Options: guildSettings, forcedLanguage, dashboardUrl (may be unset)
export function createCheckupCommand({ guildSettings, forcedLanguage, dashboardUrl }) {
  async function execute(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    if (!interaction.inCachedGuild()) {
      await interaction.reply({ content: translate(language, "guildOnly"), flags: MessageFlags.Ephemeral });
      return result(Status.REFUSED, "guildOnly");
    }
    const problems = serverProblems(interaction.guild, guildSettings);
    if (!problems.checked) {
      await interaction.reply({ content: translate(language, "checkupUnknown"), flags: MessageFlags.Ephemeral });
      return result(Status.FAILED, "checkupUnknown");
    }
    const link = dashboardLink(dashboardUrl, interaction.guildId);
    await interaction.reply({
      embeds: [buildCheckupEmbed(language, interaction.guild, problems)],
      components: link ? [dashboardButtonRow(link, translate(language, "checkupOpenDashboard"))] : [],
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
    return result(Status.SUCCESS);
  }

  return { name: COMMAND_NAME, data: buildCheckupCommandData(), execute };
}
