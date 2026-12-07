import { ApplicationCommandOptionType, ChannelType, MessageFlags, PermissionFlagsBits } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSettingsCommand } from "../src/commands/settings.js";
import { translate } from "../src/i18n/i18n.js";
import { Status } from "../src/logs/actionLog.js";
import { LOG_OPTIONS } from "../src/logs/logEvents.js";
import { LogEvent } from "../src/logs/serverLog.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";

const GUILD_ID = "900000000000000001";
const CHANNEL_ID = "800000000000000001";
const ROLE_ID = "700000000000000001";

// A fake /settings <subcommand> interaction from someone with Manage Server.
function fakeInteraction(
  subcommand,
  { setting, enabled, roleId = ROLE_ID, canDeleteMessages = true, canPost = true, ...overrides } = {},
) {
  const botMember = {};
  return {
    commandName: "settings",
    locale: "en-US",
    guildId: GUILD_ID,
    guild: { members: { me: botMember } },
    inCachedGuild: () => true,
    memberPermissions: { has: (permission) => permission === PermissionFlagsBits.ManageGuild },
    options: {
      getSubcommandGroup: () => null,
      getSubcommand: () => subcommand,
      getChannel: () => ({
        id: CHANNEL_ID,
        permissionsFor: (member) => ({
          has: (wanted) =>
            member === botMember &&
            [wanted]
              .flat()
              .every(
                (bit) =>
                  (bit !== PermissionFlagsBits.ManageMessages || canDeleteMessages) &&
                  (bit !== PermissionFlagsBits.SendMessages || canPost),
              ),
        }),
      }),
      getRole: () => ({ id: roleId }),
      getString: () => setting,
      getBoolean: () => enabled,
    },
    reply: vi.fn(async () => {}),
    ...overrides,
  };
}

const privateReply = (content) => ({ content, flags: MessageFlags.Ephemeral });

describe("/settings definition", () => {
  const { data } = createSettingsCommand({ guildSettings: new GuildSettings() });

  it("is hidden from members without Manage Server", () => {
    expect(data.name).toBe("settings");
    expect(data.default_member_permissions).toBe(PermissionFlagsBits.ManageGuild.toString());
  });

  it("has a subcommand per setting, plus clear and show", () => {
    expect(data.options.map((option) => option.name)).toEqual([
      "staff-role",
      "country-channel",
      "logs-channel",
      "mod-log-channel",
      "server-log-channel",
      "mod-role",
      "clear",
      "show",
      "automod",
    ]);

    const [roleOption] = data.options[0].options;
    expect(roleOption).toMatchObject({ name: "role", type: ApplicationCommandOptionType.Role, required: true });

    const [channelOption] = data.options[1].options;
    expect(channelOption).toMatchObject({ name: "channel", type: ApplicationCommandOptionType.Channel, required: true });
    expect(channelOption.channel_types).toEqual([ChannelType.GuildText, ChannelType.GuildAnnouncement]);

    const [logsChannelOption] = data.options[2].options;
    expect(logsChannelOption).toMatchObject({ name: "channel", type: ApplicationCommandOptionType.Channel, required: true });
    expect(logsChannelOption.channel_types).toEqual([ChannelType.GuildText, ChannelType.GuildAnnouncement]);

    const [settingOption] = data.options[6].options;
    expect(settingOption.choices.map((choice) => choice.value)).toEqual([
      Setting.STAFF_ROLES,
      Setting.COUNTRY_CHANNEL,
      Setting.LOGS_CHANNEL,
      Setting.MOD_LOG_CHANNEL,
      Setting.SERVER_LOG_CHANNEL,
      Setting.MOD_ROLES,
      Setting.DISABLED_LOG_EVENTS,
      Setting.LOG_IGNORED_CHANNELS,
      Setting.LOG_IGNORED_ROLES,
      Setting.LOG_OPTIONS,
      Setting.AUTOMOD,
      Setting.WARN_THRESHOLDS,
    ]);
    expect(settingOption.choices[0].name_localizations.de).toBe(translate("de", "settingsStaffRoleName"));
  });
});

describe("/settings", () => {
  let guildSettings;
  let command;

  beforeEach(() => {
    guildSettings = new GuildSettings();
    command = createSettingsCommand({ guildSettings });
  });

  it("sets the staff role", async () => {
    const interaction = fakeInteraction("staff-role");
    await command.execute(interaction);

    expect(guildSettings.get(GUILD_ID, Setting.STAFF_ROLES)).toEqual([ROLE_ID]);
    expect(interaction.reply).toHaveBeenCalledWith(
      privateReply(`Members with the <@&${ROLE_ID}> role can now use /country-staff.`),
    );
  });

  it("adds more staff roles up to five, and removes one that is already there", async () => {
    const roles = ["700000000000000011", "700000000000000012", "700000000000000013", "700000000000000014", "700000000000000015"];
    for (const roleId of roles) {
      await command.execute(fakeInteraction("staff-role", { roleId }));
    }
    expect(guildSettings.get(GUILD_ID, Setting.STAFF_ROLES)).toEqual(roles);

    const sixth = fakeInteraction("staff-role", { roleId: "700000000000000016" });
    expect(await command.execute(sixth)).toMatchObject({ status: Status.REFUSED, key: "settingsTeamRolesFull" });
    expect(guildSettings.get(GUILD_ID, Setting.STAFF_ROLES)).toEqual(roles);

    const again = fakeInteraction("staff-role", { roleId: roles[1] });
    expect(await command.execute(again)).toMatchObject({ status: Status.SUCCESS, key: "settingsStaffRoleRemoved" });
    expect(again.reply).toHaveBeenCalledWith(privateReply(`<@&${roles[1]}> is no longer a staff role.`));
    expect(guildSettings.get(GUILD_ID, Setting.STAFF_ROLES)).toEqual([roles[0], ...roles.slice(2)]);
  });

  it("clears the setting when the last mod role is removed", async () => {
    await command.execute(fakeInteraction("mod-role"));
    expect(await command.execute(fakeInteraction("mod-role"))).toMatchObject({ status: Status.SUCCESS, key: "settingsModRoleRemoved" });
    expect(guildSettings.get(GUILD_ID, Setting.MOD_ROLES)).toBeUndefined();
  });

  it("refuses @everyone as the staff role", async () => {
    const interaction = fakeInteraction("staff-role", { roleId: GUILD_ID });
    await command.execute(interaction);

    expect(guildSettings.get(GUILD_ID, Setting.STAFF_ROLES)).toBeUndefined();
    expect(interaction.reply).toHaveBeenCalledWith(privateReply(translate("en", "settingsStaffRoleEveryone")));
  });

  it("sets the /country channel", async () => {
    const interaction = fakeInteraction("country-channel");
    await command.execute(interaction);

    expect(guildSettings.get(GUILD_ID, Setting.COUNTRY_CHANNEL)).toBe(CHANNEL_ID);
    expect(interaction.reply).toHaveBeenCalledWith(
      privateReply(`/country can now only be used in <#${CHANNEL_ID}>. Any other message posted there will be deleted.`),
    );
  });

  it("warns when the bot can't delete messages in the new /country channel", async () => {
    const interaction = fakeInteraction("country-channel", { canDeleteMessages: false });
    await command.execute(interaction);

    expect(guildSettings.get(GUILD_ID, Setting.COUNTRY_CHANNEL)).toBe(CHANNEL_ID);
    const channel = { channel: `<#${CHANNEL_ID}>` };
    expect(interaction.reply).toHaveBeenCalledWith(
      privateReply(
        `${translate("en", "settingsCountryChannelSet", channel)}\n${translate("en", "settingsCountryChannelNeedsManageMessages", channel)}`,
      ),
    );
  });

  it("sets the logs channel", async () => {
    const interaction = fakeInteraction("logs-channel");
    const outcome = await command.execute(interaction);

    expect(guildSettings.get(GUILD_ID, Setting.LOGS_CHANNEL)).toBe(CHANNEL_ID);
    expect(interaction.reply).toHaveBeenCalledWith(
      privateReply(`Everything members do with the bot will now be logged in <#${CHANNEL_ID}>.`),
    );
    expect(outcome.status).toBe(Status.SUCCESS);
  });

  it("warns when the bot can't post in the new logs channel", async () => {
    const interaction = fakeInteraction("logs-channel", { canPost: false });
    await command.execute(interaction);

    expect(guildSettings.get(GUILD_ID, Setting.LOGS_CHANNEL)).toBe(CHANNEL_ID);
    const channel = { channel: `<#${CHANNEL_ID}>` };
    expect(interaction.reply).toHaveBeenCalledWith(
      privateReply(
        `${translate("en", "settingsLogsChannelSet", channel)}\n${translate("en", "settingsLogsChannelNeedsPermissions", channel)}`,
      ),
    );
  });

  it.each([
    ["mod-log-channel", Setting.MOD_LOG_CHANNEL, "Moderation cases will now be posted in"],
    ["server-log-channel", Setting.SERVER_LOG_CHANNEL, "Edited and deleted messages, joins, leaves"],
  ])("sets the %s", async (subcommand, setting, start) => {
    const interaction = fakeInteraction(subcommand);
    const outcome = await command.execute(interaction);

    expect(guildSettings.get(GUILD_ID, setting)).toBe(CHANNEL_ID);
    expect(interaction.reply.mock.calls[0][0].content.startsWith(start)).toBe(true);
    expect(outcome.status).toBe(Status.SUCCESS);
  });

  it.each([
    [Setting.STAFF_ROLES, "settingsStaffRoleCleared"],
    [Setting.COUNTRY_CHANNEL, "settingsCountryChannelCleared"],
    [Setting.LOGS_CHANNEL, "settingsLogsChannelCleared"],
    [Setting.MOD_LOG_CHANNEL, "settingsModLogChannelCleared"],
    [Setting.SERVER_LOG_CHANNEL, "settingsServerLogChannelCleared"],
    [Setting.MOD_ROLES, "settingsModRoleCleared"],
    [Setting.DISABLED_LOG_EVENTS, "settingsLogEventsCleared"],
    [Setting.LOG_IGNORED_CHANNELS, "settingsLogIgnoreCleared"],
    [Setting.AUTOMOD, "settingsAutomodCleared"],
    [Setting.WARN_THRESHOLDS, "settingsWarnStepsCleared"],
  ])("clears %s", async (setting, messageKey) => {
    await guildSettings.set(GUILD_ID, Setting.STAFF_ROLES, ROLE_ID);
    await guildSettings.set(GUILD_ID, Setting.COUNTRY_CHANNEL, CHANNEL_ID);
    await guildSettings.set(GUILD_ID, Setting.LOGS_CHANNEL, CHANNEL_ID);
    await guildSettings.set(GUILD_ID, Setting.MOD_LOG_CHANNEL, CHANNEL_ID);
    await guildSettings.set(GUILD_ID, Setting.SERVER_LOG_CHANNEL, CHANNEL_ID);
    const interaction = fakeInteraction("clear", { setting });

    await command.execute(interaction);

    expect(guildSettings.get(GUILD_ID, setting)).toBeUndefined();
    expect(interaction.reply).toHaveBeenCalledWith(privateReply(translate("en", messageKey)));
  });

  it("shows the current settings", async () => {
    const before = fakeInteraction("show");
    await command.execute(before);
    expect(before.reply).toHaveBeenCalledWith(
      expect.objectContaining({
        content:
          "Staff roles: not set\n/country channel: any channel\nLogs channel: not set\n" +
          "Mod-log channel: not set (cases go to the logs channel)\nServer-log channel: not set\n" +
          "Mod roles: not set (the staff roles are used)\nServer-log events: all on\nIgnored by the server log: none\n" +
          "Roles ignored by the server log: none\n" +
          "Server-log options: ❌ Compact entries · ✅ Show IDs · ❌ Log bots too · ✅ Highlight edits · ✅ Say who did it · ✅ Show the invite used · ✅ Remember recent messages\n" +
          "Automatic punishments for warnings: none (add one on the dashboard's Moderation page)\n" +
          "Automod: off (details: `/settings automod show`)\n" +
          "Everything else (log events, ignored channels and roles, log options, punishments for warnings) is on the dashboard: `/dashboard`",
      }),
    );

    await guildSettings.set(GUILD_ID, Setting.STAFF_ROLES, ROLE_ID);
    await guildSettings.set(GUILD_ID, Setting.COUNTRY_CHANNEL, CHANNEL_ID);
    await guildSettings.set(GUILD_ID, Setting.LOGS_CHANNEL, CHANNEL_ID);
    await guildSettings.set(GUILD_ID, Setting.MOD_LOG_CHANNEL, CHANNEL_ID);
    await guildSettings.set(GUILD_ID, Setting.SERVER_LOG_CHANNEL, CHANNEL_ID);
    await guildSettings.set(GUILD_ID, Setting.MOD_ROLES, ROLE_ID);
    await guildSettings.set(GUILD_ID, Setting.DISABLED_LOG_EVENTS, [LogEvent.MEMBER_JOIN, LogEvent.MESSAGE_EDIT]);
    await guildSettings.set(GUILD_ID, Setting.LOG_IGNORED_CHANNELS, [CHANNEL_ID]);
    await guildSettings.set(GUILD_ID, Setting.LOG_IGNORED_ROLES, [ROLE_ID]);
    await guildSettings.set(GUILD_ID, Setting.LOG_OPTIONS, { compact: true, whoDidIt: false });
    await guildSettings.set(GUILD_ID, Setting.AUTOMOD, { enabled: true });
    await guildSettings.set(GUILD_ID, Setting.WARN_THRESHOLDS, [{ count: 3, days: 1, action: "timeout", minutes: 60 }, { count: 6, days: 30, action: "ban" }]);
    const after = fakeInteraction("show");
    await command.execute(after);
    expect(after.reply).toHaveBeenCalledWith({
      content:
        `Staff roles: <@&${ROLE_ID}>\n/country channel: <#${CHANNEL_ID}>\nLogs channel: <#${CHANNEL_ID}>\n` +
        `Mod-log channel: <#${CHANNEL_ID}>\nServer-log channel: <#${CHANNEL_ID}>\nMod roles: <@&${ROLE_ID}>\n` +
        `Server-log events switched off: Edited messages, Members joining\nIgnored by the server log: <#${CHANNEL_ID}>\n` +
        `Roles ignored by the server log: <@&${ROLE_ID}>\n` +
        "Server-log options: ✅ Compact entries · ✅ Show IDs · ❌ Log bots too · ✅ Highlight edits · ❌ Say who did it · ✅ Show the invite used · ✅ Remember recent messages\n" +
        "Automatic punishments for warnings:\n• 3 warnings within 24 hours → time out for 1h\n• 6 warnings within 30 days → ban\n" +
        "Automod: on (details: `/settings automod show`)\n" +
        "Everything else (log events, ignored channels and roles, log options, punishments for warnings) is on the dashboard: `/dashboard`",
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
  });

  it("sets the mod role and refuses @everyone", async () => {
    const interaction = fakeInteraction("mod-role");
    await command.execute(interaction);
    expect(guildSettings.get(GUILD_ID, Setting.MOD_ROLES)).toEqual([ROLE_ID]);
    expect(interaction.reply).toHaveBeenCalledWith(
      privateReply(`Members with the <@&${ROLE_ID}> role can now use the moderation commands.`),
    );

    const everyone = fakeInteraction("mod-role", { roleId: GUILD_ID });
    const outcome = await command.execute(everyone);
    expect(outcome).toMatchObject({ status: Status.REFUSED, key: "settingsModRoleEveryone" });
    expect(guildSettings.get(GUILD_ID, Setting.MOD_ROLES)).toEqual([ROLE_ID]);
  });

  it("links the dashboard for everything it no longer sets", async () => {
    const linked = createSettingsCommand({ guildSettings, dashboardUrl: "https://rabble.example.com" });
    const show = fakeInteraction("show");
    await linked.execute(show);
    expect(show.reply.mock.calls[0][0].content).toContain(`is on the dashboard: https://rabble.example.com/g/${GUILD_ID}`);
    // A subcommand Discord still lists until the commands are synced again.
    expect(await linked.execute(fakeInteraction("warn-step"))).toMatchObject({ status: Status.FAILED });
  });

  it("refuses members without Manage Server", async () => {
    const interaction = fakeInteraction("staff-role", { memberPermissions: { has: () => false } });
    const outcome = await command.execute(interaction);
    expect(outcome).toMatchObject({ status: Status.REFUSED, key: "settingsNoPermission" });

    expect(guildSettings.get(GUILD_ID, Setting.STAFF_ROLES)).toBeUndefined();
    expect(interaction.reply).toHaveBeenCalledWith(privateReply(translate("en", "settingsNoPermission")));
  });

  it("replies in the admin's language", async () => {
    const interaction = fakeInteraction("clear", { setting: Setting.COUNTRY_CHANNEL, locale: "de" });
    await command.execute(interaction);
    expect(interaction.reply).toHaveBeenCalledWith(privateReply(translate("de", "settingsCountryChannelCleared")));
  });
});
