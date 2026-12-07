// The /settings command: server admins set the basics from Discord. Everything
// else (log events, ignored channels and roles, log options, automatic
// punishments for warnings) is on the dashboard, which /settings show links to.
//
//   /settings staff-role role:@Staff             adds a staff role (/country-staff), or removes it if it already is one; up to 5
//   /settings country-channel channel:#roles     only allow /country in #roles; other messages there are deleted
//   /settings logs-channel channel:#bot-logs     log everything members do with the bot in #bot-logs
//   /settings mod-log-channel channel:#mod-log   post moderation cases in #mod-log (otherwise the logs channel)
//   /settings server-log-channel channel:#server-log   log edits, deletions, joins, leaves and role changes
//   /settings mod-role role:@Mods                adds a mod role (moderation commands), or removes it if it already is one; up to 5
//   /settings automod …                          set up automod (see automodSettings.js)
//   /settings clear setting:<any setting>
//   /settings show                               list the current settings, with a link to the dashboard
//
// Only members with the Manage Server permission can see or use it.

import { ChannelType, InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { MAX_TEAM_ROLES, staffRoleIds, teamRoleList } from "../moderation/checks.js";
import { normalizeAutomod } from "../automod/config.js";
import { discordLocalizations, pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { LOG_EVENTS, LOG_OPTIONS, logOptionsOf } from "../logs/logEvents.js";
import { logEventName, logOptionName } from "../logs/logEventNames.js";
import { describeWarnSteps, normalizeWarnThresholds } from "../moderation/warnThresholds.js";
import { Setting } from "../settings/guildSettings.js";
import { addAutomodGroup, AUTOMOD_GROUP, automodLimitSuggestions, runAutomodSubcommand } from "./automodSettings.js";

const COMMAND_NAME = "settings";
const ROLE_OPTION = "role";
const CHANNEL_OPTION = "channel";
const SETTING_OPTION = "setting";

// Discord shows at most this many autocomplete suggestions.
const MAX_SUGGESTIONS = 25;

const mentions = (roleIds) => roleIds.map((id) => `<@&${id}>`).join(", ");

// The choices for /settings clear, and the message for each.
const CLEARABLE = [
  { value: Setting.STAFF_ROLES, nameKey: "settingsStaffRoleName", clearedKey: "settingsStaffRoleCleared" },
  { value: Setting.COUNTRY_CHANNEL, nameKey: "settingsCountryChannelName", clearedKey: "settingsCountryChannelCleared" },
  { value: Setting.LOGS_CHANNEL, nameKey: "settingsLogsChannelName", clearedKey: "settingsLogsChannelCleared" },
  { value: Setting.MOD_LOG_CHANNEL, nameKey: "settingsModLogChannelName", clearedKey: "settingsModLogChannelCleared" },
  {
    value: Setting.SERVER_LOG_CHANNEL,
    nameKey: "settingsServerLogChannelName",
    clearedKey: "settingsServerLogChannelCleared",
  },
  { value: Setting.MOD_ROLES, nameKey: "settingsModRoleName", clearedKey: "settingsModRoleCleared" },
  { value: Setting.DISABLED_LOG_EVENTS, nameKey: "settingsLogEventsName", clearedKey: "settingsLogEventsCleared" },
  { value: Setting.LOG_IGNORED_CHANNELS, nameKey: "settingsLogIgnoreName", clearedKey: "settingsLogIgnoreCleared" },
  { value: Setting.LOG_IGNORED_ROLES, nameKey: "settingsLogIgnoreRoleName", clearedKey: "settingsLogIgnoreRoleCleared" },
  { value: Setting.LOG_OPTIONS, nameKey: "settingsLogOptionsName", clearedKey: "settingsLogOptionsCleared" },
  { value: Setting.AUTOMOD, nameKey: "settingsAutomodName", clearedKey: "settingsAutomodCleared" },
  { value: Setting.WARN_THRESHOLDS, nameKey: "settingsWarnStepsName", clearedKey: "settingsWarnStepsCleared" },
];

// Discord choices for `entries` ({ value, nameKey }), named in every language.
const choicesOf = (entries) =>
  entries.map(({ value, nameKey }) => ({ name: translate("en", nameKey), name_localizations: discordLocalizations(nameKey), value }));

// Whether the bot has every permission in `wanted` in `channel`.
function botHasPermissionsIn(channel, guild, wanted) {
  const permissions = guild.members.me ? channel.permissionsFor?.(guild.members.me) : null;
  return Boolean(permissions?.has(wanted));
}

const DELETE_MESSAGES = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageMessages];
const POST_LOGS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.AttachFiles,
];

// A required text or announcement channel option.
function channelOption(option, descriptionKey) {
  return withDescription(option.setName(CHANNEL_OPTION), descriptionKey)
    .setRequired(true)
    .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
}

// Shorthand for an English description plus its translations.
function withDescription(builder, key) {
  return builder.setDescription(translate("en", key)).setDescriptionLocalizations(discordLocalizations(key));
}

export function buildSettingsCommandData() {
  const command = new SlashCommandBuilder()
    .setName(COMMAND_NAME)
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

  const built = withDescription(command, "settingsCommandDescription")
    .addSubcommand((sub) =>
      withDescription(sub.setName("staff-role"), "settingsStaffRoleDescription").addRoleOption((option) =>
        withDescription(option.setName(ROLE_OPTION), "settingsRoleOptionDescription").setRequired(true),
      ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("country-channel"), "settingsCountryChannelDescription").addChannelOption((option) =>
        channelOption(option, "settingsChannelOptionDescription"),
      ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("logs-channel"), "settingsLogsChannelDescription").addChannelOption((option) =>
        channelOption(option, "settingsLogsChannelOptionDescription"),
      ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("mod-log-channel"), "settingsModLogChannelDescription").addChannelOption((option) =>
        channelOption(option, "settingsModLogChannelOptionDescription"),
      ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("server-log-channel"), "settingsServerLogChannelDescription").addChannelOption(
        (option) => channelOption(option, "settingsServerLogChannelOptionDescription"),
      ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("mod-role"), "settingsModRoleDescription").addRoleOption((option) =>
        withDescription(option.setName(ROLE_OPTION), "settingsModRoleOptionDescription").setRequired(true),
      ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("clear"), "settingsClearDescription").addStringOption((option) =>
        withDescription(option.setName(SETTING_OPTION), "settingsSettingOptionDescription")
          .setRequired(true)
          .addChoices(...choicesOf(CLEARABLE)),
      ),
    )
    .addSubcommand((sub) => withDescription(sub.setName("show"), "settingsShowDescription"));
  return addAutomodGroup(built).toJSON();
}

// Options:
//   guildSettings    where the settings are stored (GuildSettings)
//   forcedLanguage   reply in this language for everyone (BOT_LANGUAGE)
//   dashboardUrl     the dashboard's address, linked from /settings show
export function createSettingsCommand({ guildSettings, forcedLanguage, dashboardUrl }) {
  async function execute(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const text = (key, values) => translate(language, key, values);
    const guildId = interaction.guildId;
    // Answers privately and reports how the command ended.
    const reply = async (status, key, values) => {
      await interaction.reply({ content: text(key, values), flags: MessageFlags.Ephemeral });
      return result(status, key, values);
    };
    // Saves a channel setting, warning the admin (in the same reply) when the
    // bot is missing permissions there. It's saved anyway, so it starts working
    // as soon as the permissions are fixed.
    const setChannel = async (setting, setKey, wanted, warningKey) => {
      const channel = interaction.options.getChannel(CHANNEL_OPTION, true);
      await guildSettings.set(guildId, setting, channel.id);
      const values = { channel: `<#${channel.id}>` };
      const lines = [text(setKey, values)];
      if (!botHasPermissionsIn(channel, interaction.guild, wanted)) {
        lines.push(text(warningKey, values));
      }
      await interaction.reply({ content: lines.join("\n"), flags: MessageFlags.Ephemeral });
      if (lines.length === 1) {
        return result(Status.SUCCESS, setKey, values);
      }
      // The log is always English, so build the same two lines in English.
      return { status: Status.SUCCESS, note: [setKey, warningKey].map((key) => translate("en", key, values)).join("\n") };
    };

    // Adds the chosen role to a staff or mod roles setting, or removes it if
    // it's already there. A full list refuses a new role.
    const toggleTeamRole = async (setting, keys) => {
      const role = interaction.options.getRole(ROLE_OPTION, true);
      if (role.id === guildId) {
        return reply(Status.REFUSED, keys.everyone);
      }
      const current = teamRoleList(guildSettings.get(guildId, setting));
      const values = { role: `<@&${role.id}>`, max: MAX_TEAM_ROLES };
      if (current.includes(role.id)) {
        const rest = current.filter((id) => id !== role.id);
        await (rest.length > 0 ? guildSettings.set(guildId, setting, rest) : guildSettings.clear(guildId, setting));
        return reply(Status.SUCCESS, keys.removed, values);
      }
      if (current.length >= MAX_TEAM_ROLES) {
        return reply(Status.REFUSED, "settingsTeamRolesFull", values);
      }
      await guildSettings.set(guildId, setting, [...current, role.id]);
      return reply(Status.SUCCESS, keys.added, values);
    };

    if (!interaction.inCachedGuild()) {
      return reply(Status.REFUSED, "guildOnly");
    }
    // Discord already hides the command from everyone else, but check anyway.
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
      return reply(Status.REFUSED, "settingsNoPermission");
    }

    if (interaction.options.getSubcommandGroup?.(false) === AUTOMOD_GROUP) {
      return runAutomodSubcommand(interaction, {
        guildSettings,
        text,
        // Some answers add a line or two (keys in `extraKeys`) with the same values.
        reply: async (status, key, values, extraKeys = []) => {
          const keys = [key, ...extraKeys];
          await interaction.reply({
            content: keys.map((entry) => text(entry, values)).join("\n"),
            flags: MessageFlags.Ephemeral,
            allowedMentions: { parse: [] },
          });
          if (extraKeys.length === 0) {
            return result(status, key, values);
          }
          return { status, note: keys.map((entry) => translate("en", entry, values)).join("\n") };
        },
        show: async (lines) => {
          await interaction.reply({ content: lines.join("\n").slice(0, 2000), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
          return result(Status.SUCCESS);
        },
      });
    }

    switch (interaction.options.getSubcommand()) {
      case "staff-role": {
        // @everyone has the server's ID. Making it a staff role would let anyone change countries.
        return toggleTeamRole(Setting.STAFF_ROLES, { everyone: "settingsStaffRoleEveryone", added: "settingsStaffRoleSet", removed: "settingsStaffRoleRemoved" });
      }
      case "country-channel":
        return setChannel(
          Setting.COUNTRY_CHANNEL,
          "settingsCountryChannelSet",
          DELETE_MESSAGES,
          "settingsCountryChannelNeedsManageMessages",
        );
      case "logs-channel":
        return setChannel(Setting.LOGS_CHANNEL, "settingsLogsChannelSet", POST_LOGS, "settingsLogsChannelNeedsPermissions");
      case "mod-log-channel":
        return setChannel(Setting.MOD_LOG_CHANNEL, "settingsModLogChannelSet", POST_LOGS, "settingsLogsChannelNeedsPermissions");
      case "server-log-channel":
        return setChannel(
          Setting.SERVER_LOG_CHANNEL,
          "settingsServerLogChannelSet",
          POST_LOGS,
          "settingsLogsChannelNeedsPermissions",
        );
      case "mod-role": {
        // Making @everyone a mod role would let anyone ban, kick and time out.
        return toggleTeamRole(Setting.MOD_ROLES, { everyone: "settingsModRoleEveryone", added: "settingsModRoleSet", removed: "settingsModRoleRemoved" });
      }
      case "clear": {
        const choice = CLEARABLE.find(({ value }) => value === interaction.options.getString(SETTING_OPTION, true));
        if (!choice) {
          return reply(Status.FAILED, "unexpected");
        }
        await guildSettings.clear(guildId, choice.value);
        return reply(Status.SUCCESS, choice.clearedKey);
      }
      case "show": {
        const staffRoles = staffRoleIds(guildSettings, guildId);
        const channelId = guildSettings.get(guildId, Setting.COUNTRY_CHANNEL);
        const logsChannelId = guildSettings.get(guildId, Setting.LOGS_CHANNEL);
        const modLogChannelId = guildSettings.get(guildId, Setting.MOD_LOG_CHANNEL);
        const serverLogChannelId = guildSettings.get(guildId, Setting.SERVER_LOG_CHANNEL);
        const modRoles = teamRoleList(guildSettings.get(guildId, Setting.MOD_ROLES));
        const offEvents = LOG_EVENTS.filter((event) => guildSettings.getList(guildId, Setting.DISABLED_LOG_EVENTS).includes(event));
        const ignored = guildSettings.getList(guildId, Setting.LOG_IGNORED_CHANNELS);
        const ignoredRoles = guildSettings.getList(guildId, Setting.LOG_IGNORED_ROLES);
        const options = logOptionsOf(guildSettings, guildId);
        const warnSteps = normalizeWarnThresholds(guildSettings.get(guildId, Setting.WARN_THRESHOLDS));
        const lines = [
          staffRoles.length > 0 ? text("settingsShowStaffRole", { role: mentions(staffRoles) }) : text("settingsShowNoStaffRole"),
          channelId ? text("settingsShowCountryChannel", { channel: `<#${channelId}>` }) : text("settingsShowNoCountryChannel"),
          logsChannelId ? text("settingsShowLogsChannel", { channel: `<#${logsChannelId}>` }) : text("settingsShowNoLogsChannel"),
          modLogChannelId
            ? text("settingsShowModLogChannel", { channel: `<#${modLogChannelId}>` })
            : text("settingsShowNoModLogChannel"),
          serverLogChannelId
            ? text("settingsShowServerLogChannel", { channel: `<#${serverLogChannelId}>` })
            : text("settingsShowNoServerLogChannel"),
          modRoles.length > 0 ? text("settingsShowModRole", { role: mentions(modRoles) }) : text("settingsShowNoModRole"),
          offEvents.length > 0
            ? text("settingsShowLogEvents", { events: offEvents.map((event) => logEventName(event, language)).join(", ") })
            : text("settingsShowAllLogEvents"),
          ignored.length > 0
            ? text("settingsShowLogIgnore", { channels: ignored.map((id) => `<#${id}>`).join(", ") })
            : text("settingsShowNoLogIgnore"),
          ignoredRoles.length > 0
            ? text("settingsShowLogIgnoreRoles", { roles: ignoredRoles.map((id) => `<@&${id}>`).join(", ") })
            : text("settingsShowNoLogIgnoreRoles"),
          text("settingsShowLogOptions", {
            options: LOG_OPTIONS.map((option) => `${options[option] ? "✅" : "❌"} ${logOptionName(option, language)}`).join(" · "),
          }),
          warnSteps.length > 0 ? text("settingsShowWarnSteps", { steps: describeWarnSteps(warnSteps, text) }) : text("settingsShowNoWarnSteps"),
          text("settingsShowAutomod", {
            status: text(normalizeAutomod(guildSettings.get(guildId, Setting.AUTOMOD)).enabled ? "automodStatusOn" : "automodStatusOff"),
          }),
          text("settingsShowDashboard", { url: dashboardUrl ? `${dashboardUrl}/g/${guildId}` : "`/dashboard`" }),
        ];
        // Mentions in an ephemeral reply never ping, but say so explicitly anyway.
        await interaction.reply({ content: lines.join("\n"), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
        return result(Status.SUCCESS);
      }
    }
    return reply(Status.FAILED, "unexpected");
  }

  // Suggestions for /settings automod limit, in the member's language.
  async function autocomplete(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    await interaction.respond(automodLimitSuggestions(interaction.options.getFocused(), language).slice(0, MAX_SUGGESTIONS));
  }

  return { name: COMMAND_NAME, data: buildSettingsCommandData(), execute, autocomplete };
}
