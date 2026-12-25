// Every slash command the bot has. To add a command, create a file like
// country.js and add it to the list below.

import { CountryRoleService } from "../roles/countryRoles.js";
import { createCaseCommand, createClearWarnsCommand, createModstatsCommand } from "./cases.js";
import { createModlogsCommand } from "./modlogs.js";
import { createChannelToolCommands } from "./channelTools.js";
import { createCountryCommand } from "./country.js";
import { createCountryHelpCommand } from "./countryHelp.js";
import { createCountryStaffCommand } from "./countryStaff.js";
import { createEventCommands } from "./events.js";
import { createGiveawayCommand } from "./giveaway.js";
import { createPollCommand } from "./poll.js";
import { createGuideCommand, createHelpCommand } from "./guide.js";
import { createDashboardCommand } from "./dashboard.js";
import { createVoteCommand } from "./vote.js";
import { createProCommand } from "./pro.js";
import { createLevelCommands } from "./levels.js";
import { createMemberToolCommands } from "./memberTools.js";
import { createModerationCommands } from "./moderation.js";
import { createPurgeCommand } from "./purge.js";
import { createCleanupCommands } from "./cleanupTools.js";
import { createRemindCommand, createRemindMeMenu } from "./remind.js";
import { createRolePanelCommand } from "./rolePanel.js";
import { createColorCommand } from "./color.js";
import { createRoleConfirmations, RoleConfirmStore } from "../roles/roleConfirmations.js";
import { createSettingsCommand } from "./settings.js";
import { createStarboardCommand } from "./starboard.js";
import { createTagCommands } from "./tags.js";
import { createRaidCommand } from "./raid.js";
import { createAntiNukeCommand } from "./antiNuke.js";
import { createQuarantineCommand } from "./quarantine.js";
import { createTempRoleCommand } from "./tempRole.js";
import { createTicketsCommand } from "./tickets.js";
import { createVoiceCommand } from "./voice.js";
import { createAutoResponderCommand } from "./autoResponder.js";
import { createScheduleCommand } from "./schedule.js";
import { createFeedCommand } from "./feed.js";
import { createStatsCommand } from "./stats.js";
import { createAfkCommand } from "./afk.js";
import { createStickyCommand } from "./sticky.js";
import { createHighlightCommand } from "./highlight.js";
import { createMediaOnlyCommand } from "./mediaOnly.js";
import { createBirthdayCommand } from "./birthday.js";
import { createWelcomeCommand } from "./welcome.js";
import { createTestCommand } from "./test.js";
import { createServerInfoCommand } from "./serverInfo.js";
import { createCheckupCommand } from "./checkup.js";
import { createInfoCommands } from "./infoCommands.js";
import { createMessageSearch } from "../moderation/messageSearch.js";
import { createVoiceTimeCommand } from "./voiceTime.js";
import { createBotInfoCommands } from "./botInfo.js";
import { createColorPreviewCommand } from "./colorPreview.js";
import { createFunCommands } from "./fun.js";
import { createEmbedCommand } from "./embed.js";
import { createMassRoleCommand } from "./massRole.js";
import { createMemberLoader } from "../guilds/memberCache.js";
import { createRoleCounts } from "../members/roleCounts.js";
import { createContextMenus } from "./contextMenus.js";
import { createModerateMenus } from "./moderateMenus.js";
import { createEmojiCommands } from "./emoji.js";
import { createInvitesCommand } from "./invites.js";
import { createDehoistCommand } from "./dehoist.js";
import { createTimestampCommand } from "./timestamp.js";
import { createTimeCommand } from "./time.js";
import { noTimeZones } from "../members/timeZones.js";
import { createMyDataCommand } from "./myData.js";
import { createMusicCommands } from "./music.js";
import { createAutomateCommand } from "./automate.js";
import { createQuoteCommands } from "./quote.js";
import { createSaveMessageCommands } from "./saveMessage.js";
import { createAppealButtons } from "../appeals/appealButtons.js";
import { createServerAuditCommand } from "./serverAudit.js";

// Each command is { name, data, execute(interaction), autocomplete?(interaction),
// components?, componentPrefixes? }. `components` maps a button, form or menu
// custom ID to { label, handle(interaction) } (see countryPicker.js);
// `componentPrefixes` does the same for IDs that start with a prefix (rolePanel.js).
//
// `moderation` (moderation/moderationService.js), `modLog` and `botDeletions`
// are only needed to run the moderation commands, `reminders`
// (reminders/reminderStore.js) to run /remind, `giveaways`
// (giveaways/giveawayStore.js) to run /giveaway, `polls`
// (polls/pollStore.js) to run /poll, `tickets`
// (tickets/ticketStore.js) with `ticketLog` (tickets/ticketLog.js) to run /tickets, and `levels` (leveling/levelStore.js)
// with `leveling` (leveling/leveling.js) to run /rank, /leaderboard and /levels,
// `tempVoice` (voice/tempVoiceStore.js) to run /voice, `scheduledMessages`
// (scheduled/scheduledMessageStore.js) to run /schedule, `birthdays`
// (birthdays/birthdayStore.js) to run /birthday, `quarantine`
// (moderation/quarantine.js) to run /quarantine, `tempRoles`
// (tempRoles/tempRoleStore.js) to run /temprole, `feeds` (feeds/feedStore.js)
// to run /feed, `statsUpdater` (stats/statsUpdater.js) to run /stats, `afk` (afk/afk.js)
// to run /afk, `stickyStore` (sticky/stickyStore.js) with `stickies`
// (sticky/stickies.js) to run /sticky, `highlightStore`
// (highlights/highlightStore.js) with `highlights` (highlights/highlights.js)
// to run /highlight, not to register them. `dashboardUrl` adds dashboard links
// to /guide and /dashboard. `plans` (plans/plans.js PlanStore) runs /pro's
// status and its Try Pro free button. `roleConfirmations` (roles/roleConfirmations.js)
// makes role panels and the country picker ask before changing roles.
// `sentMessages` (messages/sentMessageStore.js) lists /embed posts on the
// dashboard's Embed builder page. `reports` (moderation/reports.js) keeps
// messages reported with the Report message app. `music` (music/player.js)
// plays music for /play, /radio and /music (made on first use when left out).
// `automation` (channels/automation.js) gives /automate show the counting score.
// `voiceTime` (voice/voiceTime.js) with `voiceTimeStore` (voice/voiceTimeStore.js)
// runs /voicetime and the time in voice on /userinfo.
// `growth` (members/growthStore.js) with `inviteTracker` (logs/inviteTracker.js)
// runs /invites, `dehoist` (moderation/dehoist.js) /dehoist run, and
// `personalData` (members/personalData.js) /mydata. `colors`
// (colors/colorService.js) is shared with the join color (made by /color when left out).
// `quotes` (quotes/quotes.js) runs /quote and the Make it a quote app.
// `appeals` (appeals/appealStore.js) runs the Accept and Deny buttons under
// ban appeals; they ride along with /unban.
// `raidStore` (raid/raidStore.js) keeps /raid's history, and `lockdowns`
// (raid/raid.js createLockdowns) is shared with the join guard and the dashboard.
// `developers` ({ isDeveloper(userId) }, dashboard/developer.js) adds the
// developer-only commands (/serveraudit). They're left out without it, so the
// global registration, the Guide and the dashboard's command list never have them.
// `auditHistory` (audit/history.js) lets /serveraudit say what changed since its last run.
export function createCommands({
  logger,
  guildSettings,
  forcedLanguage,
  moderation,
  modLog,
  botDeletions,
  reminders,
  votes,
  plans,
  giveaways,
  polls,
  calendars,
  tickets,
  ticketLog,
  ticketAssistant,
  // Checks the files a ticket form passes on against the flagged media rule.
  automod,
  levels,
  leveling,
  tempVoice,
  voiceTime,
  voiceTimeStore,
  scheduledMessages,
  birthdays,
  quarantine,
  tempRoles,
  channelTimers,
  feeds,
  live,
  statsUpdater,
  afk,
  stickyStore,
  stickies,
  highlightStore,
  highlights,
  sentMessages,
  reports,
  music,
  musicPlaylists,
  automation,
  growth,
  inviteTracker,
  dehoist,
  personalData,
  // members/accountPrefs.js: /mydata's Rabble news button.
  accountPrefs = null,
  timeZones = noTimeZones,
  remapChannel,
  colors,
  quotes,
  appeals,
  raidStore,
  lockdowns,
  developers,
  auditHistory = null,
  roleConfirmations = createRoleConfirmations({ guildSettings, store: new RoleConfirmStore(), forcedLanguage }),
  dashboardUrl,
  memberLoader = createMemberLoader(),
  onModeratorAction,
}) {
  // Shared, so /country and /country-staff can't change the same member at the same time.
  const roleService = new CountryRoleService(logger);
  const moderationOptions = { logger, guildSettings, forcedLanguage, moderation };
  // memberLoader is shared, so /roleinfo, /massrole and the stats counters load a
  // server's member list only once.
  // /massrole also runs /role in, so both share the one job per server.
  const massRole = createMassRoleCommand({ guildSettings, modLog, forcedLanguage, memberLoader });
  // /role info shows /roleinfo's card.
  const messageSearch = createMessageSearch();
  // One count of members per role for /roleinfo, /role list and /role delete.
  const roleCounts = createRoleCounts({ logger });
  const infoCommands = createInfoCommands({ guildSettings, forcedLanguage, memberLoader, timeZones, voiceTime, messageSearch, roleCounts });
  const roleInfo = infoCommands.find((command) => command.name === "roleinfo")?.execute;
  const commands = [
    createCountryCommand({ logger, guildSettings, forcedLanguage, roleService, confirmations: roleConfirmations }),
    createCountryStaffCommand({ logger, guildSettings, forcedLanguage, roleService }),
    createCountryHelpCommand({ guildSettings, forcedLanguage }),
    createSettingsCommand({ guildSettings, forcedLanguage, dashboardUrl }),
    createGuideCommand({ forcedLanguage, dashboardUrl }),
    createHelpCommand({ forcedLanguage, dashboardUrl }),
    createDashboardCommand({ forcedLanguage, dashboardUrl }),
    createVoteCommand({ votes, reminders, forcedLanguage }),
    createProCommand({ plans, guildSettings, forcedLanguage, dashboardUrl, logger }),
    ...createModerationCommands(moderationOptions),
    createPurgeCommand({ guildSettings, forcedLanguage, modLog, botDeletions, messageSearch }),
    ...createCleanupCommands({ guildSettings, moderation, modLog, remapChannel, forcedLanguage }),
    createCaseCommand(moderationOptions),
    createModlogsCommand({ ...moderationOptions, dashboardUrl }),
    createModstatsCommand(moderationOptions),
    createClearWarnsCommand({ moderation, modLog, forcedLanguage }),
    ...createChannelToolCommands({ guildSettings, modLog, forcedLanguage, channelTimers }),
    ...createMemberToolCommands({ guildSettings, modLog, forcedLanguage, massRole, roleInfo, memberLoader, roleCounts, onModeratorAction, logger }),
    massRole,
    createWelcomeCommand({ guildSettings, forcedLanguage }),
    createTestCommand({ guildSettings, forcedLanguage }),
    createRolePanelCommand({ guildSettings, logger, forcedLanguage, confirmations: roleConfirmations }),
    createColorCommand({ guildSettings, logger, forcedLanguage, service: colors }),
    ...createTagCommands({ guildSettings, forcedLanguage }),
    createEmbedCommand({ guildSettings, forcedLanguage, sentMessages }),
    createRemindCommand({ reminders, forcedLanguage, timeZones }),
    createGiveawayCommand({ giveaways, guildSettings, logger, forcedLanguage }),
    createPollCommand({ polls, guildSettings, logger, forcedLanguage }),
    createStarboardCommand({ guildSettings, forcedLanguage }),
    createTicketsCommand({ tickets, guildSettings, logger, forcedLanguage, ticketLog, ticketAssistant, automod }),
    createRaidCommand({ guildSettings, modLog, raidStore, lockdowns, logger, forcedLanguage }),
    createAntiNukeCommand({ guildSettings, forcedLanguage }),
    createQuarantineCommand({ guildSettings, quarantine, forcedLanguage }),
    createTempRoleCommand({ guildSettings, store: tempRoles, modLog, forcedLanguage }),
    createVoiceCommand({ guildSettings, store: tempVoice, forcedLanguage }),
    createAutoResponderCommand({ guildSettings, forcedLanguage }),
    createScheduleCommand({ store: scheduledMessages, forcedLanguage }),
    createFeedCommand({ store: feeds, live, forcedLanguage, logger }),
    createStatsCommand({ guildSettings, updater: statsUpdater, forcedLanguage, logger }),
    createAfkCommand({ afk, forcedLanguage }),
    createServerInfoCommand({ guildSettings, forcedLanguage }),
    createCheckupCommand({ guildSettings, forcedLanguage, dashboardUrl }),
    ...infoCommands,
    ...createBotInfoCommands({ guildSettings, forcedLanguage, dashboardUrl, commandCount: () => commands.filter((command) => !command.devOnly && (!command.data.type || command.data.type === 1)).length }),
    ...createFunCommands({ forcedLanguage }),
    createColorPreviewCommand({ forcedLanguage, logger }),
    createStickyCommand({ store: stickyStore, stickies, forcedLanguage }),
    createHighlightCommand({ store: highlightStore, highlights, forcedLanguage }),
    createMediaOnlyCommand({ guildSettings, forcedLanguage }),
    createAutomateCommand({ guildSettings, forcedLanguage, automation }),
    createInvitesCommand({ guildSettings, growth, inviteTracker, forcedLanguage }),
    createVoiceTimeCommand({ guildSettings, store: voiceTimeStore, voiceTime, forcedLanguage }),
    createDehoistCommand({ guildSettings, logger, dehoist, forcedLanguage }),
    createTimestampCommand({ forcedLanguage, timeZones }),
    createTimeCommand({ timeZones, forcedLanguage }),
    createMyDataCommand({ personalData, forcedLanguage, privacyUrl: dashboardUrl ? `${dashboardUrl}/privacy` : undefined, accountPrefs }),
    createBirthdayCommand({ guildSettings, store: birthdays, forcedLanguage }),
    ...createLevelCommands({ levels, leveling, guildSettings, forcedLanguage, logger }),
    ...createMusicCommands({ guildSettings, forcedLanguage, logger, music, playlists: musicPlaylists }),
    // Right-click apps: Report message, User info, Moderation history.
    ...createContextMenus({ guildSettings, reports, moderation, forcedLanguage, logger, timeZones, voiceTime, dashboardUrl, messageSearch }),
    // Right-click moderation: Moderate member, Moderate message.
    ...createModerateMenus({ guildSettings, moderation, forcedLanguage, logger }),
    createRemindMeMenu({ reminders, forcedLanguage }),
    // /quote and the Make it a quote app.
    ...createQuoteCommands({ quotes }),
    ...createEmojiCommands({ forcedLanguage, logger }),
    // The Save message app and /firstmessage.
    ...createSaveMessageCommands({ forcedLanguage }),
    // /calendar and /event (events/calendars.js).
    ...createEventCommands({ calendars, guildSettings, logger, forcedLanguage }),
  ];
  if (developers) {
    commands.push(createServerAuditCommand({ developers, guildSettings, memberLoader, logger, history: auditHistory }));
  }
  // Ban appeal buttons (appeals/appealButtons.js) aren't a command of their own:
  // they're handled with /unban, whose work they do.
  if (appeals) {
    const unban = commands.find((command) => command.name === "unban");
    const buttons = createAppealButtons({ appeals, guildSettings, moderation, forcedLanguage, dashboardUrl, logger });
    unban.componentPrefixes = { ...unban.componentPrefixes, ...buttons.componentPrefixes };
  }
  return new Map(commands.map((command) => [command.name, command]));
}
