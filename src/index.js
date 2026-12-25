// Starts the bot. Slash commands are registered separately with `npm run register`.

import { readFileSync } from "node:fs";
import { forgetPanelsIn } from "./tickets/panels.js";
import { ReportStore } from "./moderation/reports.js";
import { AltHints } from "./moderation/altHints.js";
import { ActivityType, ChannelType, Client, Events, GatewayCloseCodes, GatewayIntentBits, MessageFlags, Options, Partials, Routes } from "discord.js";
import { pickLanguage, translate } from "./i18n/i18n.js";
import { createAutomod } from "./automod/automod.js";
import { normalizeAutomod } from "./automod/config.js";
import { createCountryChannelGuard } from "./channels/countryChannelGuard.js";
import { createCommands } from "./commands/index.js";
import { PlanStore, useLaunchOfferEnd, usePlanStore } from "./plans/plans.js";
import { createTrialReminders } from "./plans/trialReminders.js";
import { createBotListPoster, dblToken, topggToken } from "./stats/botLists.js";
import { createStatusRotation, statusRotationOn } from "./stats/statusRotation.js";
import { useVoteStore, VoteStore } from "./stats/votes.js";
import { createWeeklyReport, WeeklyReportStore } from "./stats/weeklyReport.js";
import { CardBackgroundStore, useCardBackgrounds } from "./images/cardLook.js";
import { createSupporterRoles } from "./plans/supporterRoles.js";
import { saveEntitlement, syncEntitlements } from "./plans/discordEntitlements.js";
import { createStarboard } from "./community/starboard.js";
import { StarboardStore } from "./community/starboardStore.js";
import { createWelcomer } from "./community/welcome.js";
import { createGuildJoinHandler, RECENT_JOIN_MS } from "./guilds/guildJoin.js";
import { loadCommandMentions } from "./commands/commandMentions.js";
import { normalizeAppeals } from "./appeals/config.js";
import { AppealStore } from "./appeals/appealStore.js";
import { ConfigError, loadBotConfig } from "./config.js";
import { cancelGiveawayForDeletedMessage } from "./giveaways/giveaways.js";
import { createGiveawayScheduler } from "./giveaways/giveawayScheduler.js";
import { GiveawayStore } from "./giveaways/giveawayStore.js";
import { deletePollForDeletedMessage } from "./polls/polls.js";
import { createPollScheduler } from "./polls/pollScheduler.js";
import { PollStore } from "./polls/pollStore.js";
import { createCalendars } from "./events/calendars.js";
import { createEventScheduler } from "./events/eventScheduler.js";
import { EventStore } from "./events/eventStore.js";
import { createInteractionHandler } from "./interactionHandler.js";
import { createInstallNudge } from "./guilds/installNudge.js";
import { AccountPrefStore } from "./members/accountPrefs.js";
import { createNewsSender } from "./news/newsSender.js";
import { NewsStore } from "./news/newsStore.js";
import { createAntiNuke } from "./raid/antiNuke.js";
import { createQuarantine } from "./moderation/quarantine.js";
import { SavedRoleStore } from "./members/savedRoleStore.js";
import { createRolePersistence } from "./members/rolePersistence.js";
import { TempRoleStore } from "./tempRoles/tempRoleStore.js";
import { FeedStore } from "./feeds/feedStore.js";
import { createFeedPoller } from "./feeds/feedPoller.js";
import { createLiveApis, liveSecrets } from "./feeds/liveApis.js";
import { createLivePoller } from "./feeds/livePoller.js";
import { BotStatsStore, HEARTBEAT_MS, OFFLINE_AFTER_MS } from "./stats/botStats.js";
import { IncidentStore } from "./stats/incidents.js";
import { commandUsageName, CommandUsageStore } from "./stats/commandUsage.js";
import { isSetupCommand, ServerGrowthStore } from "./stats/serverGrowth.js";
import { createStatsUpdater } from "./stats/statsUpdater.js";
import { createMemberLoader } from "./guilds/memberCache.js";
import { createAfk } from "./afk/afk.js";
import { AfkStore } from "./afk/afkStore.js";
import { createStickies } from "./sticky/stickies.js";
import { StickyStore } from "./sticky/stickyStore.js";
import { createHighlights } from "./highlights/highlights.js";
import { HighlightStore } from "./highlights/highlightStore.js";
import { createRoleConfirmations, RoleConfirmStore } from "./roles/roleConfirmations.js";
import { createMediaOnly } from "./community/mediaOnly.js";
import { createChannelAutomation } from "./channels/automation.js";
import { AutomationStore } from "./channels/automationStore.js";
import { createTempRoleScheduler } from "./tempRoles/tempRoleScheduler.js";
import { ChannelTimerStore, createChannelTimerScheduler } from "./moderation/channelTimers.js";
import { unlockChannel } from "./commands/channelTools.js";
import { createLockdowns, createRaidGuard } from "./raid/raid.js";
import { RaidStore } from "./raid/raidStore.js";
import { createTempVoice } from "./voice/tempVoice.js";
import { createMusic } from "./music/player.js";
import { checkFfmpeg } from "./music/stream.js";
import { PlaylistStore } from "./music/playlistStore.js";
import { createAutoResponder } from "./community/autoResponders.js";
import { TempVoiceStore } from "./voice/tempVoiceStore.js";
import { createVoiceTime } from "./voice/voiceTime.js";
import { VoiceTimeStore } from "./voice/voiceTimeStore.js";
import { createLeveling } from "./leveling/leveling.js";
import { LevelStore } from "./leveling/levelStore.js";
import { BoardArchiveStore, createBoardArchive } from "./leveling/boardArchive.js";
import { createWeeklyBoard, WeeklyBoardStore } from "./leveling/weeklyBoard.js";
import { createActionLog } from "./logs/actionLog.js";
import { createLogChannelPoster } from "./logs/logChannel.js";
import { REPORT_SETTINGS, setPermissionReportRecorder, setPermissionReportSink } from "./permissions/botAccess.js";
import { BotProblemStore } from "./logs/botProblems.js";
import { RecentIds } from "./logs/recentIds.js";
import { createServerLog } from "./logs/serverLog.js";
import { MessageStore, PURGE_EVERY_MS } from "./logs/messageStore.js";
import { createAuditTrail } from "./logs/auditTrail.js";
import { createInviteTracker } from "./logs/inviteTracker.js";
import { GrowthStore } from "./members/growthStore.js";
import { createInviteStats, inviteTrackingOn } from "./members/inviteStats.js";
import { createPersonalData } from "./members/personalData.js";
import { TimeZoneStore } from "./members/timeZones.js";
import { createChannelRemap } from "./moderation/channelReset.js";
import { createQuotes } from "./quotes/quotes.js";
import { QuoteStore } from "./quotes/quoteStore.js";
import { createColorService } from "./colors/colorService.js";
import { createMilestones } from "./community/milestones.js";
import { createBoostThanks } from "./community/boostThanks.js";
import { createDehoist } from "./moderation/dehoist.js";
import { createLinkPreviews } from "./community/linkPreviews.js";
import { createMentionHelp } from "./community/mentionHelp.js";
import { SentMessageStore } from "./messages/sentMessageStore.js";
import { MemberEvent, MemberEventStore } from "./members/memberEventStore.js";
import { CaseStore } from "./moderation/caseStore.js";
import { createExternalActionRecorder } from "./moderation/externalActions.js";
import { createModLog } from "./moderation/modLog.js";
import { createModerationService } from "./moderation/moderationService.js";
import { createTempBanScheduler } from "./moderation/tempBans.js";
import { ReminderStore } from "./reminders/reminderStore.js";
import { createReminderScheduler } from "./reminders/reminderScheduler.js";
import { createScheduledMessageScheduler } from "./scheduled/scheduler.js";
import { ScheduledMessageStore } from "./scheduled/scheduledMessageStore.js";
import { createBirthdays } from "./birthdays/birthdays.js";
import { BirthdayStore } from "./birthdays/birthdayStore.js";
import { GuildSettings, Setting } from "./settings/guildSettings.js";
import { moveAutomodEscalation } from "./moderation/warnStepsMigration.js";
import { TicketStore } from "./tickets/ticketStore.js";
import { createTicketLog } from "./tickets/ticketLog.js";
import { createAiClient } from "./ai/client.js";
import { KnowledgeStore } from "./ai/knowledgeStore.js";
import { AiCreditStore } from "./ai/credits.js";
import { createTicketAssistant } from "./ai/ticketAssistant.js";
import { AiUsageStore } from "./ai/usageStore.js";
import { closeDatabase, DEFAULT_DATABASE_FILE, openDatabase, optimizeDatabase } from "./storage/database.js";
import { backupSettings, createBackupScheduler, DEFAULT_BACKUP_DIR, DEFAULT_KEEP_DAYS } from "./storage/backups.js";
import { createOffsiteUploader, offsiteSettings } from "./storage/offsite.js";
import { autoRegisterOn, commandPayload, registrationPayload, syncCommands } from "./commands/registration.js";
import { serverOnlyCommandData } from "./permissions/commandRules.js";
import { createDeveloperCommandSync } from "./commands/developerCommands.js";
import { createDeveloperCheck } from "./dashboard/developer.js";
import { AuditHistory } from "./audit/history.js";
import { createDepartedGuildCleanup, DepartedGuilds } from "./guilds/departedGuilds.js";
import { scopeClientEvents, servedGuilds, useGuildScope } from "./guilds/guildScope.js";
import { CUSTOM_BOT_HEARTBEAT_MS, CustomBotStore } from "./customBots/customBotStore.js";
import { parseVaultKey } from "./customBots/vault.js";
import { logger, onProblem, redact, registerSecret } from "./utils/logger.js";
import { createErrorAlerts, createErrorTracker, errorWebhookUrl, ErrorGroupStore } from "./logs/errorGroups.js";
import { BotHealthStore, createProblemCounter, GUILD_SYNC_MS, guildRow, healthReport } from "./stats/botHealth.js";
import { isRenameLimited } from "./utils/rateLimits.js";
import { withoutChannel } from "./logs/logRoutes.js";

// Log unexpected errors instead of letting them silently kill the bot.
process.on("unhandledRejection", (error) => {
  logger.error("Unhandled promise rejection", { error });
});
// What to finish before a crash ends the process (main() sets it): saving the
// error counts and telling the developers. Never longer than CRASH_GRACE_MS.
let beforeCrash = null;
// Shown in the rotating status.
const BOT_VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const CRASH_GRACE_MS = 3000;
// How long a normal shutdown may take before the process ends anyway.
const SHUTDOWN_GRACE_MS = 8000;
process.on("uncaughtException", (error) => {
  logger.error("Unexpected crash, shutting down", { error });
  const exit = () => process.exit(1);
  setTimeout(exit, CRASH_GRACE_MS).unref();
  Promise.resolve()
    .then(() => beforeCrash?.(error))
    .catch(() => {})
    .finally(exit);
});

// Guilds keeps servers, roles, channels and the bot's own member info up to
// date. GuildMessages lets the bot see new, edited and deleted messages (the
// /country channel, the server log). GuildModeration reports bans, including
// ones done outside the bot. GuildMessageReactions is for the starboard.
//
// Two are privileged and must be switched on in the Developer Portal (Bot >
// Privileged Gateway Intents): MessageContent shows what edited and deleted
// messages said; GuildMembers reports joins, leaves, nickname, role and timeout
// changes. If one is off, the bot starts without it instead of staying offline.
const BASE_INTENTS = [
  GatewayIntentBits.Guilds,
  GatewayIntentBits.GuildMessages,
  GatewayIntentBits.GuildModeration,
  GatewayIntentBits.GuildMessageReactions,
  GatewayIntentBits.GuildVoiceStates,
  // So the log poster notices when someone deletes or edits its webhooks.
  GatewayIntentBits.GuildWebhooks,
  // So the server log can tell which invite a new member used.
  GatewayIntentBits.GuildInvites,
];
const PRIVILEGED_INTENT_SETS = [
  [GatewayIntentBits.GuildMembers, GatewayIntentBits.MessageContent],
  [GatewayIntentBits.GuildMembers],
  [GatewayIntentBits.MessageContent],
  [],
];
const INTENT_NAMES = {
  [GatewayIntentBits.GuildMembers]: "Server Members Intent",
  [GatewayIntentBits.MessageContent]: "Message Content Intent",
};

// Partials let the bot hear about messages and members it hadn't cached, such
// as a message deleted that was posted before the bot started, or a reaction
// on an old message (the starboard).
const PARTIALS = [Partials.Message, Partials.Channel, Partials.GuildMember, Partials.User, Partials.Reaction];

// discord.js keeps the last 200 messages of every channel forever by default,
// which adds up across many servers. Messages older than MESSAGE_CACHE_HOURS
// are dropped every hour; the server log still logs deleting or editing one,
// just without the old text (as for messages from before a restart).
const MESSAGE_CACHE_HOURS = 12;
const SWEEPERS = {
  ...Options.DefaultSweeperSettings,
  messages: { interval: 60 * 60, lifetime: MESSAGE_CACHE_HOURS * 60 * 60 },
};

// Discord's REST rate limits (utils/rateLimits.js has the tools for the rest).
// - Channel name and topic changes (twice per 10 minutes) fail at once instead
//   of holding every other change to that channel for minutes.
// - The dashboard is a second process with the same bot token and Discord's
//   50 requests a second are shared, so the bot keeps 40 and leaves it 10.
// - discord.js warns every 500 refused requests (Discord blocks the bot at 10,000 in 10 minutes).
const REST_OPTIONS = {
  rejectOnRateLimit: isRenameLimited,
  globalRequestsPerSecond: 40,
  invalidRequestWarningInterval: 500,
};

// The runner (customBots/runner.js) starts this file once per custom bot with
// CUSTOM_BOT_GUILD_ID set: that process uses the server's own bot token and
// looks after that one server. Without it, this is Rabble itself.
const CUSTOM_GUILD_ID = /^\d{17,20}$/.test(process.env.CUSTOM_BOT_GUILD_ID?.trim() ?? "") ? process.env.CUSTOM_BOT_GUILD_ID.trim() : null;

async function start() {
  let config = loadBotConfig();
  registerSecret(config.token);
  for (const secret of liveSecrets(config.live)) {
    registerSecret(secret);
  }
  if (config.ai?.apiKey) {
    registerSecret(config.ai.apiKey);
  }

  // Settings and moderation cases live in data/bot.db (SQLite).
  const db = openDatabase(DEFAULT_DATABASE_FILE);
  // Servers with their own bot (Pro). Rabble steps back in a server while its
  // custom bot is running there; a custom bot's process serves only its server.
  const customBots = new CustomBotStore(db, { key: parseVaultKey(process.env.CUSTOM_BOT_KEY) });
  const isCustom = CUSTOM_GUILD_ID !== null;
  let liveCustomGuilds = new Set();
  if (isCustom) {
    const token = customBots.token(CUSTOM_GUILD_ID);
    if (!token) {
      throw new ConfigError(`No custom bot is set up for server ${CUSTOM_GUILD_ID}, or CUSTOM_BOT_KEY is missing.`);
    }
    registerSecret(token);
    // Selling Pro and the support server's roles are Rabble's own jobs.
    config = { ...config, token, proSkuId: undefined, supporterRole: null };
    useGuildScope((guildId) => guildId === CUSTOM_GUILD_ID);
  } else {
    const readLive = () => {
      try {
        liveCustomGuilds = customBots.liveGuildIds();
      } catch (error) {
        logger.warn("Couldn't read which servers run their own bot", { error });
      }
    };
    readLive();
    setInterval(readLive, 30_000).unref();
    useGuildScope((guildId) => !liveCustomGuilds.has(guildId));
  }
  const guildSettings = await GuildSettings.load(db);
  // Each server's plan (free or Pro) and its limits.
  const plans = new PlanStore(db);
  usePlanStore(plans);
  // Votes the dashboard saved (bot lists): a voter's badge on rank cards.
  const votes = new VoteStore(db);
  useVoteStore(votes);
  useLaunchOfferEnd(config.launchEndsAt);
  useCardBackgrounds(new CardBackgroundStore(db));
  // Automod's old warning escalation now lives in the warning steps.
  await moveAutomodEscalation(guildSettings, logger);
  const store = new CaseStore(db);
  // Reminders set with /remind.
  const reminders = new ReminderStore(db);
  // Giveaways started with /giveaway, and who entered them.
  const giveaways = new GiveawayStore(db);
  // Polls posted with /poll, and their votes.
  const polls = new PollStore(db);
  // Event calendars (/calendar, /event) and who RSVPed.
  const calendars = createCalendars({ store: new EventStore(db), guildSettings, logger, forcedLanguage: config.forcedLanguage });
  // Scheduled and repeating messages (/schedule).
  const scheduledMessages = new ScheduledMessageStore(db);
  // Members' birthdays (/birthday).
  const birthdayStore = new BirthdayStore(db);
  // When members joined and left, for the dashboard's member history.
  const memberEvents = new MemberEventStore(db);
  // Support tickets opened from the /tickets panel.
  const tickets = new TicketStore(db);
  // Members' XP for leveling (/rank, /levels).
  const levels = new LevelStore(db);
  const weeklyBoards = new WeeklyBoardStore(db);
  const boardArchives = new BoardArchiveStore(db);
  const weeklyReports = new WeeklyReportStore(db);
  // Commands run and uptime, for the dashboard's public landing page.
  const botStats = new BotStatsStore(db);
  // Outages and their timelines, for the /status page (stats/incidents.js).
  const incidents = new IncidentStore(db);
  // A busy database must never take the bot down over a counter.
  const countSafely = (what, work) => {
    try {
      work();
    } catch (error) {
      logger.warn(`Couldn't record the bot's ${what}`, { error });
    }
  };
  // The servers the bot is in and its health, for the dashboard's Developer section.
  const botHealth = new BotHealthStore(db);
  const problems = createProblemCounter();
  onProblem((level, message) => problems.record(level, message));
  // Every error counted per message across restarts, for the Developer page,
  // and a note to ERROR_WEBHOOK_URL for new ones and crashes (logs/errorGroups.js).
  const errorGroups = new ErrorGroupStore(db);
  let errorAlerts = null;
  try {
    const webhook = errorWebhookUrl();
    if (webhook) {
      registerSecret(webhook);
      errorAlerts = createErrorAlerts({ url: webhook });
    }
  } catch (error) {
    logger.warn(error.message);
  }
  const errorTracker = createErrorTracker({ store: errorGroups, source: isCustom ? "custom" : "bot", alert: (text) => errorAlerts?.send(text) });
  onProblem(errorTracker.record);
  errorTracker.start();
  beforeCrash = async (error) => {
    errorTracker.flush();
    await errorAlerts?.send(`The ${isCustom ? "custom bot" : "bot"} crashed and is restarting: ${redact(String(error?.message ?? error)).slice(0, 300)}`);
  };
  const processStartedAt = Date.now();
  const syncGuildList = (readyClient) =>
    countSafely("server list", () => botHealth.syncGuilds([...readyClient.guilds.cache.values()].map(guildRow)));
  let guildListSync;
  // The Discord ping goes with it, for the landing page (`client` is set by connect() below).
  const reportCustom = () =>
    countSafely("custom bot heartbeat", () =>
      customBots.heartbeat(CUSTOM_GUILD_ID, {
        inGuild: Boolean(client?.isReady?.() && client.guilds.cache.has(CUSTOM_GUILD_ID)),
        name: client?.user?.username ?? null,
        avatar: client?.user?.avatar ?? null,
      }),
    );
  const heartbeat = isCustom
    ? setInterval(reportCustom, CUSTOM_BOT_HEARTBEAT_MS)
    : setInterval(() => {
        countSafely("heartbeat", () => botStats.heartbeat(Date.now(), client?.ws.ping));
        // Moves an outage's incident on: back online, then resolved once it has stayed up.
        countSafely("incidents", () => client?.isReady?.() && incidents.watch({ online: true }));
        countSafely("health report", () => botHealth.writeHealth(healthReport({ client, problems, startedAt: processStartedAt })));
      }, HEARTBEAT_MS);
  heartbeat.unref();
  // Join-to-create voice channels (/voice).
  const tempVoiceChannels = new TempVoiceStore(db);
  const tempVoice = createTempVoice({ guildSettings, store: tempVoiceChannels, logger });
  // Each member's total time in voice channels (/voicetime, /userinfo, the Members page).
  const voiceTimeStore = new VoiceTimeStore(db);
  const voiceTime = createVoiceTime({ guildSettings, store: voiceTimeStore, logger });
  // Answers messages that match a trigger (/autoresponder).
  const autoResponder = createAutoResponder({ guildSettings, logger });
  // Pick up settings changed on the web dashboard (another process).
  const settingsReload = setInterval(() => {
    try {
      guildSettings.reloadIfChanged();
    } catch (error) {
      logger.error("Couldn't re-read the settings", { error });
    }
  }, 5_000);
  settingsReload.unref();
  // Keeps SQLite's query plans good as tables grow.
  const commandUsage = new CommandUsageStore(db);
  // Servers added, set up and removed each week, for the Developer page.
  const serverGrowth = new ServerGrowthStore(db);
  const dbHousekeeping = setInterval(() => {
    if (isCustom) {
      return;
    }
    optimizeDatabase(db);
    countSafely("command usage cleanup", () => commandUsage.prune());
    countSafely("problems cleanup", () => botProblems.prune());
    countSafely("error groups cleanup", () => errorGroups.prune());
  }, 6 * 60 * 60 * 1000);
  dbHousekeeping.unref();
  // A copy of data/bot.db every day, kept 14 days (storage/backups.js).
  let backupOptions = { dir: DEFAULT_BACKUP_DIR, keepDays: DEFAULT_KEEP_DAYS };
  try {
    backupOptions = backupSettings();
  } catch (error) {
    logger.error(`${error.message} Using ${DEFAULT_KEEP_DAYS} days.`);
  }
  // With the BACKUP_S3_* keys, each backup is also copied off this server (storage/offsite.js).
  let offsite = null;
  try {
    const offsiteOptions = offsiteSettings();
    offsite = offsiteOptions ? createOffsiteUploader(offsiteOptions) : null;
  } catch (error) {
    logger.error(`${error.message} Backups stay on this server only.`);
  }
  const backups = createBackupScheduler({ db, health: botHealth, logger, offsite, ...backupOptions });
  if (!isCustom) {
    backups.start();
  }
  // Data of servers that removed the bot is deleted after 30 days (guilds/departedGuilds.js).
  // A server with its own bot may have removed Rabble on purpose: it isn't gone.
  const departedGuilds = createDepartedGuildCleanup({
    store: new DepartedGuilds(db),
    logger,
    onPurged: (guildId) => guildSettings.refreshGuild(guildId),
    keepIds: () => customBots.guildIds(),
  });
  const forcedLanguage = config.forcedLanguage;

  // What the bot did itself, so the events Discord sends back aren't logged twice.
  const botDeletions = new RecentIds();
  const botActions = new RecentIds();

  const poster = createLogChannelPoster({ guildSettings, logger });
  // A feature that skipped something for lack of a permission warns staff in the
  // logs channel (else the mod-log), at most once a day for the same thing.
  setPermissionReportSink((guild, embed) => poster.post(guild, REPORT_SETTINGS, () => ({ embed })), { forcedLanguage });
  // The same skips, kept for the dashboard's Problems page.
  const botProblems = new BotProblemStore(db);
  setPermissionReportRecorder((problem) => botProblems.note(problem));
  // Posts what members do with the bot in each server's logs channel (/settings logs-channel).
  const actionLog = createActionLog({ guildSettings, logger, poster });
  // Posts cases in the mod-log channel, and server events in the server-log channel.
  const modLog = createModLog({ poster, store });
  // Remembers what banned accounts looked like, to flag look-alike joins.
  const altHints = new AltHints(db);
  // Recent audit log entries, so the server log can say who did something.
  const auditTrail = createAuditTrail();
  // Which invite each new member used, for the server log's join entries.
  let serverLog;
  const inviteTracker = createInviteTracker({ logger, wants: (guild) => serverLog.tracksInvites(guild) || inviteTrackingOn(guildSettings, guild.id) });
  // Recent messages on disk, so deletions after a restart still show their text.
  const messageStore = new MessageStore(db, { onError: (error) => logger.warn("Couldn't save recent messages", { error }) });
  serverLog = createServerLog({ poster, botDeletions, guildSettings, altHints, auditTrail, inviteTracker, messageStore });
  let keptMessagesPurge;
  const storeSafely = (what, work) => {
    try {
      work();
    } catch (error) {
      logger.warn(`Recent messages: couldn't finish ${what}`, { error });
    }
  };
  // Saves and posts everything that happens to tickets (/tickets log).
  // The AI ticket assistant: off for a server until it turns it on, and for
  // every server without ANTHROPIC_API_KEY.
  const ticketAssistant = createTicketAssistant({
    ai: createAiClient({ apiKey: config.ai?.apiKey, model: config.ai?.model }),
    knowledge: new KnowledgeStore(db),
    usage: new AiUsageStore(db),
    credits: new AiCreditStore(db, { subscriptions: plans.subscriptions }),
    guildSettings,
    logger,
    botMonthlyLimit: config.ai?.monthlyLimit,
  });
  const ticketLog = createTicketLog({ tickets, poster, guildSettings, logger, dashboardUrl: config.dashboardUrl, transcriptSecret: config.transcriptSecret });
  // Anti-nuke (/antinuke) counts bans and kicks done through the bot as well.
  let antiNuke;
  const moderation = createModerationService({
    store,
    modLog,
    logger,
    forcedLanguage,
    botActions,
    onModeratorAction: (guild, moderatorId, action) => antiNuke?.record(guild, moderatorId, action),
    // Ban DMs link the dashboard's appeal form when the server takes appeals.
    appealLink: (guild) =>
      config.dashboardUrl && normalizeAppeals(guildSettings.get(guild.id, Setting.APPEALS)).enabled
        ? `${config.dashboardUrl}/appeal/${guild.id}`
        : null,
  });
  // Quarantined members' roles (/quarantine), saved so they can be given back.
  const savedRoles = new SavedRoleStore(db);
  const quarantine = createQuarantine({ guildSettings, store: savedRoles, modLog, logger });
  // Roles that end by themselves (/temprole).
  const tempRoles = new TempRoleStore(db);
  // Timed /lock and /slowmode.
  const channelTimers = new ChannelTimerStore(db);
  // YouTube, Twitch and Kick channels, Bluesky and Mastodon accounts,
  // subreddits, GitHub releases and RSS feeds followed with /feed. Twitch and
  // Kick need keys in .env.
  const feeds = new FeedStore(db);
  const live = createLiveApis(config.live);
  // Server stats channels (/stats): voice channels named after live counts.
  // Loads a server's whole member list at most once at a time (Discord limits how often it's asked).
  const memberLoader = createMemberLoader();
  const statsUpdater = createStatsUpdater({ guildSettings, logger, memberLoader });
  // Members who are away (/afk).
  const afk = createAfk({ store: new AfkStore(db), logger, forcedLanguage });
  // Sticky messages (/sticky), kept at the bottom of their channel.
  const stickyStore = new StickyStore(db);
  const stickies = createStickies({ store: stickyStore, logger });
  // Words members get a DM about (/highlight).
  const highlightStore = new HighlightStore(db);
  const highlights = createHighlights({ store: highlightStore, logger, forcedLanguage });
  // "Add X?" before role panels and the country picker change a member's roles.
  const roleConfirmations = createRoleConfirmations({ guildSettings, store: new RoleConfirmStore(db), forcedLanguage });
  // Gives members their roles back when they rejoin (/welcome persist).
  const rolePersistence = createRolePersistence({
    guildSettings,
    store: savedRoles,
    isQuarantined: (guildId, userId) => quarantine.isQuarantined(guildId, userId),
    logger,
  });
  antiNuke = createAntiNuke({ guildSettings, moderation, quarantine, modLog, logger, forcedLanguage });
  const externalActions = createExternalActionRecorder({ moderation, botActions, logger });

  // Automod (/settings automod): spam, banned words, invites, links, mentions, capitals, flagged media.
  const guildJoin = createGuildJoinHandler({ guildSettings, logger, dashboardUrl: config.dashboardUrl, forcedLanguage });
  const automod = createAutomod({ guildSettings, moderation, modLog, logger, forcedLanguage, botDeletions });
  // Media-only channels (/mediaonly): text-only messages are deleted.
  const mediaOnly = createMediaOnly({ guildSettings, logger, forcedLanguage, botDeletions });
  // Channel automation (/automate): auto-publish, auto-threads, keep-alive,
  // auto-delete, auto-slowmode, auto-reactions, counting and bump reminders.
  const automationStore = new AutomationStore(db);
  const automation = createChannelAutomation({ guildSettings, store: automationStore, logger, forcedLanguage, botDeletions });
  // Raid protection (/raid): the new-account gate and join alerts.
  // Raid history, and lockdowns shared by /raid, automatic lockdowns and the dashboard's buttons.
  const raidStore = new RaidStore(db);
  const lockdowns = createLockdowns({ guildSettings, modLog, raidStore, forcedLanguage, logger });
  const raidGuard = createRaidGuard({ guildSettings, moderation, modLog, lockdowns, raidStore, logger });

  // Welcome and leave messages, the welcome DM and autoroles (/welcome).
  const welcomer = createWelcomer({
    guildSettings,
    logger,
    forcedLanguage,
    skipAutoroles: (member) => quarantine.isQuarantined(member.guild.id, member.id),
  });

  // Member growth: invite tracking (/invites) and member-count milestones.
  const growth = new GrowthStore(db);
  const inviteStats = createInviteStats({ guildSettings, store: growth, inviteTracker, logger });
  const milestones = createMilestones({ guildSettings, store: growth, logger, forcedLanguage });
  // A thank-you in a channel when a member starts boosting (/welcome boost).
  const boostThanks = createBoostThanks({ guildSettings, logger, forcedLanguage });
  // Auto-dehoist (/dehoist): names starting with symbols lose them.
  const dehoist = createDehoist({ guildSettings, logger });
  // Previews of links to messages (/automate link-previews), and a hello when someone mentions the bot.
  const linkPreviews = createLinkPreviews({ guildSettings, logger, forcedLanguage });
  const mentionHelp = createMentionHelp({ guildSettings, dashboardUrl: config.dashboardUrl, forcedLanguage, logger });

  // The starboard (/starboard): messages with enough stars are reposted.
  const starboard = createStarboard({ guildSettings, store: new StarboardStore(db), logger, forcedLanguage, botDeletions });
  // The quote book (/quote, the Make it a quote app, the quote reaction).
  const quotes = createQuotes({ guildSettings, store: new QuoteStore(db), logger, forcedLanguage });

  const leveling = createLeveling({ guildSettings, store: levels, logger, forcedLanguage });
  // The music player (/play, /radio, /music). Nothing is saved; a restart ends every session.
  const music = createMusic({ guildSettings, logger, forcedLanguage });
  checkFfmpeg().then((ffmpeg) => {
    if (ffmpeg.ok) {
      logger.info("ffmpeg found for music", { path: ffmpeg.path, version: ffmpeg.version });
    } else {
      logger.warn("ffmpeg isn't available, so music can't play. Install it with: sudo apt install -y ffmpeg", { path: ffmpeg.path, error: ffmpeg.error });
    }
  });
  // Members' saved playlists (/playlist).
  const musicPlaylists = new PlaylistStore(db);
  // Color roles (/color): shared by the command, the color panels and the join color.
  const colors = createColorService({ guildSettings, logger, forcedLanguage });
  // Who may run the developer-only commands (/serveraudit): the same people as
  // the dashboard's Developer section. A custom bot has none: its application
  // belongs to the server, not to Rabble's developers.
  const developers = isCustom
    ? null
    : createDeveloperCheck({ discord: { application: () => client.rest.get(Routes.currentApplication()) }, developerIds: config.developerIds, logger });
  // Per-account choices: Rabble news by DM, and the weekly "Add to a server" note.
  const accountPrefs = new AccountPrefStore(db);
  const commands = createCommands({
    logger,
    // Anti-nuke also counts roles deleted with /role delete.
    onModeratorAction: (guild, moderatorId, action) => antiNuke?.record(guild, moderatorId, action),
    guildSettings,
    forcedLanguage,
    developers,
    // What /serveraudit remembers between runs, to say what changed.
    auditHistory: developers ? new AuditHistory(db) : null,
    moderation,
    modLog,
    botDeletions,
    reminders,
    votes,
    plans,
    scheduledMessages,
    birthdays: birthdayStore,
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
    roleConfirmations,
    giveaways,
    polls,
    calendars,
    tickets,
    ticketLog,
    ticketAssistant,
    automod,
    levels,
    leveling,
    tempVoice: tempVoiceChannels,
    voiceTime,
    voiceTimeStore,
    sentMessages: new SentMessageStore(db),
    reports: new ReportStore(db),
    music,
    musicPlaylists,
    automation,
    growth,
    inviteTracker,
    dehoist,
    personalData: createPersonalData({
      database: db,
      onDeleted: ({ highlightGuildIds }) => highlightGuildIds.forEach((guildId) => highlights.changed(guildId)),
    }),
    accountPrefs,
    timeZones: new TimeZoneStore(db),
    remapChannel: createChannelRemap({ database: db, guildSettings }),
    colors,
    quotes,
    // Ban appeals sent on the dashboard: staff decide them with buttons too.
    appeals: new AppealStore(db),
    raidStore,
    lockdowns,
    dashboardUrl: config.dashboardUrl,
    memberLoader,
  });
  // Someone who added the bot to their own account is shown "Add Rabble to a
  // server" after a command, at most once a week. A custom bot is one server's own.
  const installNudge = isCustom ? null : createInstallNudge({ prefs: accountPrefs, dashboardUrl: config.dashboardUrl, forcedLanguage, logger });
  const handleInteraction = createInteractionHandler({ commands, logger, forcedLanguage, actionLog, guildSettings, installNudge });
  const guardCountryChannel = createCountryChannelGuard({ guildSettings, logger, actionLog, botDeletions });

  // If the /country channel is deleted, allow any channel again instead of
  // leaving the command unusable. If a log channel is deleted, stop posting there.
  const CHANNEL_SETTINGS = [
    [Setting.COUNTRY_CHANNEL, "The /country channel was deleted; /country now works in any channel"],
    [Setting.LOGS_CHANNEL, "The logs channel was deleted; set a new one with /settings logs-channel"],
    [Setting.MOD_LOG_CHANNEL, "The mod-log channel was deleted; cases go to the logs channel until a new one is set"],
    [Setting.SERVER_LOG_CHANNEL, "The server-log channel was deleted; set a new one with /settings server-log-channel"],
    [Setting.TICKET_LOG_CHANNEL, "The ticket log channel was deleted; ticket entries go to the mod-log channel until a new one is set"],
    [Setting.WELCOME_CHANNEL, "The welcome channel was deleted; set a new one with /welcome channel"],
    [Setting.LEAVE_CHANNEL, "The leave channel was deleted; set a new one with /welcome leave-channel"],
    [Setting.WEEKLY_BOARD_CHANNEL, "The weekly leaderboard channel was deleted; pick a new one on the dashboard's Leveling page"],
    [Setting.WEEKLY_REPORT_CHANNEL, "The weekly report channel was deleted; pick a new one on the dashboard's Logging page"],
  ];

  // Runs an event handler, logging instead of crashing if it fails.
  const safely = (what, handler) => (...args) => {
    Promise.resolve()
      .then(() => handler(...args))
      .catch((error) => logger.error(`Couldn't handle ${what}`, { error }));
  };

  // Drops a deleted role or channel from automod's exemptions.
  function forgetAutomodExemption(guildId, list, id) {
    const saved = guildId && guildSettings.get(guildId, Setting.AUTOMOD);
    if (!saved) {
      return;
    }
    const config = normalizeAutomod(saved);
    if (config[list].includes(id)) {
      guildSettings
        .set(guildId, Setting.AUTOMOD, { ...config, [list]: config[list].filter((entry) => entry !== id) })
        .catch((error) => logger.error("Couldn't remove a deleted role or channel from automod", { error }));
    }
  }

  let client;
  // Set once the bot is ready (commands/developerCommands.js).
  let developerSync = null;
  let tempBans;
  let reminderScheduler;
  let giveawayScheduler;
  let pollScheduler;
  let eventScheduler;
  let scheduledMessageScheduler;
  let birthdays;
  let weeklyBoard;
  let boardArchive;
  let weeklyReport;
  let tempRoleScheduler;
  let channelTimerScheduler;
  let feedPoller;
  let supporterRoles;
  // Checks tickets for inactivity (tickets/support.js) every 5 minutes.
  let ticketSweep;
  let colorPanelSweep;
  let raidSweep;
  let livePoller;
  let trialReminders;
  let newsSender;
  let statusRotation;
  const botLists = createBotListPoster({ token: topggToken(), dblToken: dblToken(), logger });
  for (const listToken of [topggToken(), dblToken()]) {
    if (listToken) {
      registerSecret(listToken);
    }
  }

  function connect(intents) {
    client = scopeClientEvents(new Client({ intents, partials: PARTIALS, sweepers: SWEEPERS, rest: REST_OPTIONS }), {
      // Rabble's own commands in a server that runs its own bot: say which bot to use.
      onDropped: (event, [interaction]) => {
        if (event === Events.InteractionCreate && !isCustom && interaction?.isRepliable?.() && !interaction.isAutocomplete?.()) {
          const language = pickLanguage(interaction.locale, config.forcedLanguage);
          interaction.reply({ content: translate(language, "customBotInCharge"), flags: MessageFlags.Ephemeral }).catch(() => {});
        }
      },
    });
    const readsContent = intents.includes(GatewayIntentBits.MessageContent);
    const seesMembers = intents.includes(GatewayIntentBits.GuildMembers);

    client.once(Events.ClientReady, (readyClient) => {
      // Catch up on Pro bought or ended in Discord while the bot was off.
      if (config.proSkuId) {
        syncEntitlements({
          list: (query) => readyClient.rest.get(Routes.entitlements(readyClient.application.id), { query }),
          subscriptions: plans.subscriptions,
          skuId: config.proSkuId,
        })
          .then((count) => logger.info("Pro subscriptions from Discord read", { count }))
          .catch((error) => logger.warn("Couldn't read Pro subscriptions from Discord", { error }));
      }
      logger.info("Bot is online", {
        user: readyClient.user.tag,
        servers: readyClient.guilds.cache.size,
        language: config.forcedLanguage ?? "each user's Discord language",
        messageContentInLogs: readsContent,
        memberEventsInLogs: seesMembers,
      });
      if (isCustom) {
        reportCustom();
        if (!readyClient.guilds.cache.has(CUSTOM_GUILD_ID)) {
          logger.warn("The custom bot isn't in its server yet. Invite it from the dashboard's Custom bot page.", { guildId: CUSTOM_GUILD_ID });
        }
      }
      tempBans?.stop();
      tempBans = createTempBanScheduler({ client: readyClient, moderation, botActions, logger });
      tempBans.start();
      reminderScheduler?.stop();
      reminderScheduler = createReminderScheduler({ client: readyClient, store: reminders, logger, forcedLanguage });
      reminderScheduler.start();
      giveawayScheduler?.stop();
      eventScheduler?.stop();
      giveawayScheduler = createGiveawayScheduler({ client: readyClient, store: giveaways, logger, forcedLanguage });
      tempVoice.sweep(readyClient).catch((error) => logger.error("Couldn't clean up join-to-create channels", { error }));
      giveawayScheduler.start();
      pollScheduler?.stop();
      pollScheduler = createPollScheduler({ client: readyClient, store: polls, logger, forcedLanguage });
      pollScheduler.start();
      eventScheduler = createEventScheduler({ client: readyClient, calendars, guildSettings, logger });
      eventScheduler.start();
      scheduledMessageScheduler?.stop();
      scheduledMessageScheduler = createScheduledMessageScheduler({ client: readyClient, store: scheduledMessages, logger });
      scheduledMessageScheduler.start();
      birthdays?.stop();
      birthdays = createBirthdays({ client: readyClient, guildSettings, store: birthdayStore, logger, forcedLanguage });
      birthdays.start();
      leveling.startVoiceXp(readyClient);
      voiceTime.start(readyClient);
      loadCommandMentions(readyClient, logger);
      weeklyBoard?.stop();
      weeklyBoard = createWeeklyBoard({ client: readyClient, guildSettings, levels, store: weeklyBoards, logger, forcedLanguage });
      weeklyBoard.start();
      // Each month's top members, kept for good on Pro (leveling/boardArchive.js).
      boardArchive?.stop();
      boardArchive = createBoardArchive({ client: readyClient, guildSettings, levels, store: boardArchives, logger });
      boardArchive.start();
      // Last week's numbers for staff, every Monday (stats/weeklyReport.js).
      weeklyReport?.stop();
      weeklyReport = createWeeklyReport({ client: readyClient, guildSettings, store: weeklyReports, memberEvents, cases: store, tickets, commandUsage, logger, dashboardUrl: config.dashboardUrl, forcedLanguage: config.forcedLanguage });
      weeklyReport.start();
      tempRoleScheduler?.stop();
      tempRoleScheduler = createTempRoleScheduler({ client: readyClient, store: tempRoles, modLog, logger });
      tempRoleScheduler.start();
      channelTimerScheduler?.stop();
      channelTimerScheduler = createChannelTimerScheduler({ client: readyClient, store: channelTimers, unlock: unlockChannel, modLog, logger, forcedLanguage });
      channelTimerScheduler.start();
      feedPoller?.stop();
      feedPoller = createFeedPoller({ client: readyClient, store: feeds, logger, forcedLanguage });
      feedPoller.start();
      supporterRoles?.stop();
      if (!isCustom) {
        supporterRoles = createSupporterRoles({ client: readyClient, plans, guildSettings, supportServer: config.supporterRole, logger });
        supporterRoles.start();
      }
      livePoller?.stop();
      if (Object.keys(live).length > 0) {
        livePoller = createLivePoller({ client: readyClient, store: feeds, providers: live, logger, forcedLanguage });
        livePoller.start();
      }
      statsUpdater.start(readyClient);
      automation.start(readyClient);
      clearInterval(ticketSweep);
      ticketSweep = setInterval(() => {
        commands
          .get("tickets")
          .sweepIdle(readyClient)
          .catch((error) => logger.error("Couldn't check tickets for inactivity", { error }));
      }, 5 * 60 * 1000);
      ticketSweep.unref();
      // Color panels catch up with colors changed on the dashboard.
      clearInterval(colorPanelSweep);
      colorPanelSweep = setInterval(() => {
        colors.sweepPanels(servedGuilds(readyClient)).catch((error) => logger.error("Couldn't update color panels", { error }));
      }, 60 * 1000);
      colorPanelSweep.unref();
      // Lockdowns asked for on the dashboard, and lockdowns whose time is up.
      // Kept messages older than 7 days, or of servers that stopped logging them.
      clearInterval(keptMessagesPurge);
      keptMessagesPurge = setInterval(() => storeSafely("deleting old ones", () => serverLog.purgeKeptMessages(readyClient.guilds.cache)), PURGE_EVERY_MS);
      keptMessagesPurge.unref();
      clearInterval(raidSweep);
      let raidSweeping = false;
      raidSweep = setInterval(() => {
        if (raidSweeping) {
          return;
        }
        raidSweeping = true;
        lockdowns
          .sweep(readyClient)
          .catch((error) => logger.error("Couldn't check raid lockdowns", { error }))
          .finally(() => {
            raidSweeping = false;
          });
      }, 3_000);
      raidSweep.unref();
      if (!isCustom) {
        // Starting after a long silence was an outage: it gets an incident even
        // if the dashboard was down too and nothing noticed at the time.
        countSafely("incidents", () => {
          const last = botStats.lastHeartbeat();
          const now = Date.now();
          if (last !== undefined && now - last > OFFLINE_AFTER_MS) {
            incidents.watch({ online: false, lastHeartbeat: last, now });
          }
          incidents.watch({ online: true, now });
        });
        countSafely("start time", () => botStats.started());
        syncGuildList(readyClient);
        countSafely("health report", () => botHealth.writeHealth(healthReport({ client: readyClient, problems, startedAt: processStartedAt })));
        clearInterval(guildListSync);
        // Member counts change all the time; the list is rewritten every few minutes.
        guildListSync = setInterval(() => syncGuildList(readyClient), GUILD_SYNC_MS);
        guildListSync.unref();
        departedGuilds.start(readyClient);
        // The server count on bot lists (TOPGG_TOKEN, DBL_TOKEN); nothing without a token.
        // discordbotlist.com also gets the public slash commands for its listing.
        botLists.start(() => ({ servers: readyClient.guilds.cache.size, shards: readyClient.ws.shards?.size ?? 1, botId: readyClient.user?.id ?? null }), {
          commands: commandPayload([...commands.values()].filter((command) => !command.devOnly)).filter((command) => (command.type ?? 1) === 1),
        });
        // The status under the bot's name: live numbers and butterfly lines, a new one each minute.
        statusRotation?.stop();
        if (statusRotationOn()) {
          statusRotation = createStatusRotation({
            read: () => {
              const totals = botStats.totals();
              return {
                servers: readyClient.guilds.cache.size,
                members: readyClient.guilds.cache.reduce((sum, guild) => sum + (guild.memberCount ?? 0), 0),
                commandsRun: totals.commandsRun,
                cases: totals.cases,
                tickets: totals.tickets,
                uptimePercent: totals.uptime.percent,
                ping: readyClient.ws.ping,
                musicPlayers: music.count,
                upSince: totals.upSince,
                version: BOT_VERSION,
                site: config.dashboardUrl ? new URL(config.dashboardUrl).host : null,
              };
            },
            show: (text) => readyClient.user.setActivity({ name: text, state: text, type: ActivityType.Custom }),
            logger,
          });
          statusRotation.start();
        }
        // Tells a trial's starter when it's about to end and when it has ended.
        trialReminders?.stop();
        trialReminders = createTrialReminders({ client: readyClient, plans, logger, dashboardUrl: config.dashboardUrl, forcedLanguage: config.forcedLanguage });
        trialReminders.start();
        // Rabble news the developers queued on the dashboard, to people who asked for it.
        newsSender?.stop();
        newsSender = createNewsSender({ client: readyClient, store: new NewsStore(db), prefs: accountPrefs, logger, forcedLanguage: config.forcedLanguage });
        newsSender.start();
      }
      inviteTracker.primeAll(servedGuilds(readyClient)).catch((error) => logger.error("Couldn't load invites", { error }));
      // Registers the slash commands again when they changed since the last
      // registration (commands/registration.js). A custom bot keeps its own
      // record, under its server's name.
      syncCommands({ application: readyClient.application, health: isCustom ? customHealth(botHealth, CUSTOM_GUILD_ID) : botHealth, logger, payload: isCustom ? registrationPayload(logger).map(serverOnlyCommandData) : registrationPayload(logger), auto: isCustom || autoRegisterOn() }).catch((error) =>
        logger.error("Couldn't check the slash command registration", { error }),
      );
      // The developer-only commands, in the servers a developer is in.
      developerSync = createDeveloperCommandSync({ application: readyClient.application, commands, developers, guildIds: config.developerGuildIds, logger });
      developerSync.all(servedGuilds(readyClient)).catch((error) => logger.error("Couldn't register the developer commands", { error }));
    });

    client.on(Events.InteractionCreate, (interaction) => {
      if (interaction.isChatInputCommand() && !isCustom) {
        countSafely("command count", () => botStats.countCommand());
      }
      // Only servers that have the bot: a command can also come from someone who
      // added it to their own account, in a server that hasn't (commands/anywhere.js).
      if (interaction.inCachedGuild() && (interaction.isChatInputCommand() || interaction.isContextMenuCommand())) {
        countSafely("command usage", () => commandUsage.count(interaction.guildId, commandUsageName(interaction)));
        if (!isCustom && isSetupCommand(commandUsageName(interaction))) {
          countSafely("server growth", () => serverGrowth.setUp(interaction.guildId));
        }
      }
      handleInteraction(interaction).catch((error) => logger.error("Interaction handler crashed", { error }));
    });

    // Kept for the server log, in case it's deleted or edited after a restart.
    client.on(Events.MessageCreate, (message) => storeSafely("remembering a message", () => serverLog.messageCreated(message)));
    // Delete every message posted in the /country channel, except the bot's own.
    client.on(Events.MessageCreate, (message) => {
      guardCountryChannel(message).catch((error) => logger.error("Couldn't clean the /country channel", { error }));
    });
    // Auto-responders only answer messages automod (and media-only channels) let through.
    client.on(
      Events.MessageCreate,
      safely("automod", async (message) => {
        if (await mediaOnly.messageCreated(message)) {
          return;
        }
        if (!(await automod.handleMessage(message))) {
          await autoResponder.handleMessage(message);
        }
      }),
    );
    client.on(Events.MessageCreate, safely("leveling", (message) => leveling.handleMessage(message)));
    client.on(Events.MessageCreate, safely("AFK", (message) => afk.messageCreated(message)));
    client.on(Events.MessageCreate, safely("sticky messages", (message) => stickies.messageCreated(message)));
    client.on(Events.MessageCreate, safely("channel automation", (message) => automation.messageCreated(message)));
    client.on(Events.MessageCreate, safely("highlights", (message) => highlights.messageCreated(message)));
    client.on(Events.MessageCreate, safely("message link previews", (message) => linkPreviews.messageCreated(message)));
    client.on(Events.MessageCreate, safely("mention help", (message) => mentionHelp.messageCreated(message)));
    client.on(Events.MessageCreate, safely("ticket activity", (message) => commands.get("tickets").messageCreated(message)));

    // The server log (/settings server-log-channel).
    client.on(Events.MessageDelete, safely("a deleted message", (message) => serverLog.messageDeleted(message)));
    client.on(Events.MessageDelete, safely("the starboard on a deletion", (message) => starboard.messageDeleted(message)));
    // Deleting a giveaway's message cancels the giveaway, so it can't end later
    // with a stray "no winners" message.
    client.on(
      Events.MessageDelete,
      safely("a deleted giveaway", (message) => cancelGiveawayForDeletedMessage({ store: giveaways, messageId: message.id, logger })),
    );
    // Deleting a poll's message deletes the poll and its votes.
    client.on(
      Events.MessageDelete,
      safely("a deleted poll", (message) => deletePollForDeletedMessage({ store: polls, messageId: message.id, logger })),
    );
    // A deleted event calendar is posted again (/calendar remove takes one down).
    client.on(Events.MessageDelete, safely("a deleted event calendar", (message) => calendars.messageDeleted(message)));
    client.on(
      Events.MessageBulkDelete,
      safely("the starboard on a bulk delete", async (messages) => {
        for (const message of messages.values()) {
          cancelGiveawayForDeletedMessage({ store: giveaways, messageId: message.id, logger });
          deletePollForDeletedMessage({ store: polls, messageId: message.id, logger });
          calendars.messageDeleted(message);
          await starboard.messageDeleted(message);
        }
      }),
    );
    client.on(Events.MessageReactionAdd, safely("a reaction", (reaction) => starboard.reactionChanged(reaction)));
    client.on(Events.MessageReactionAdd, safely("a quote reaction", (reaction, user) => quotes.reactionAdded(reaction, user)));
    client.on(Events.MessageReactionRemove, safely("a removed reaction", (reaction) => starboard.reactionChanged(reaction)));
    client.on(Events.MessageReactionRemoveAll, safely("cleared reactions", (message) => starboard.reactionsCleared(message)));
    client.on(
      Events.MessageReactionRemoveEmoji,
      safely("a cleared emoji", (reaction) => starboard.reactionsCleared(reaction.message)),
    );
    client.on(
      Events.MessageBulkDelete,
      safely("a bulk delete", (messages, channel) => serverLog.messagesBulkDeleted(messages, channel)),
    );
    client.on(Events.MessageUpdate, safely("an edited message", (before, after) => serverLog.messageEdited(before, after)));
    client.on(Events.MessageUpdate, safely("automod on an edit", (before, after) => automod.handleEdit(before, after)));
    client.on(
      Events.GuildMemberAdd,
      safely("remembering a join", (member) => memberEvents.record(member.guild.id, member.id, MemberEvent.JOIN)),
    );
    client.on(
      Events.GuildMemberRemove,
      safely("remembering a leave", (member) => memberEvents.record(member.guild.id, member.id, MemberEvent.LEAVE)),
    );
    client.on(Events.GuildCreate, safely("being added to a server", (guild) => guildJoin.guildJoined(guild)));
    // The developer-only commands follow the developers (commands/developerCommands.js).
    client.on(Events.GuildCreate, safely("adding developer commands", (guild) => developerSync?.guild(guild)));
    client.on(Events.GuildMemberAdd, safely("adding developer commands", (member) => developerSync?.memberJoined(member)));
    // Pro bought (or ended) in Discord. Without DISCORD_PRO_SKU_ID nothing is sold there.
    if (config.proSkuId && !isCustom) {
      const entitlementChanged = (deleted) => (entitlement) =>
        countSafely("a Pro subscription", () => {
          const saved = saveEntitlement(plans.subscriptions, entitlement, config.proSkuId, { deleted });
          if (saved) {
            logger.info("Pro subscription in Discord changed", { userId: saved.userId, status: saved.status, endsAt: saved.endsAt });
          }
        });
      client.on(Events.EntitlementCreate, entitlementChanged(false));
      client.on(Events.EntitlementUpdate, (_before, entitlement) => entitlementChanged(false)(entitlement));
      client.on(Events.EntitlementDelete, entitlementChanged(true));
    }
    if (!isCustom) {
      client.on(Events.GuildCreate, (guild) => countSafely("server list", () => botHealth.saveGuild(guildRow(guild))));
      client.on(Events.GuildUpdate, (_old, guild) => countSafely("server list", () => botHealth.saveGuild(guildRow(guild))));
      client.on(Events.GuildDelete, (guild) => countSafely("server list", () => botHealth.removeGuild(guild.id)));
      client.on(Events.GuildCreate, (guild) => countSafely("returning server", () => departedGuilds.guildJoined(guild)));
      client.on(Events.GuildDelete, (guild) => countSafely("departed server", () => departedGuilds.guildLeft(guild)));
      // Discord also sends this when a server comes back from an outage: only a
      // server the bot joined moments ago (as for the hello message) is new.
      client.on(Events.GuildCreate, (guild) => Date.now() - (guild.joinedTimestamp ?? 0) <= RECENT_JOIN_MS && countSafely("server growth", () => serverGrowth.joined(guild.id)));
      // An outage (guild.available false) isn't a removal.
      client.on(Events.GuildDelete, (guild) => guild?.available !== false && countSafely("server growth", () => serverGrowth.left(guild.id)));
    } else {
      // Joining or leaving its server shows on the dashboard at once.
      client.on(Events.GuildCreate, reportCustom);
      client.on(Events.GuildDelete, reportCustom);
    }
    // The join log and invite records happen for everyone, raiders included.
    client.on(Events.GuildMemberAdd, safely("a member joining", (member) => serverLog.memberJoined(member)));
    client.on(Events.GuildMemberAdd, safely("saving who invited a member", (member) => inviteStats.memberJoined(member)));
    // The join gate goes first: someone it removes isn't welcomed, counted for
    // a milestone or given roles. A quarantined member who rejoins gets the
    // quarantine role back and nothing else.
    client.on(
      Events.GuildMemberAdd,
      safely("a member joining", async (member) => {
        const removed = await raidGuard.memberJoined(member).catch((error) => {
          logger.error("Couldn't handle the join gate", { guildId: member.guild.id, error });
          return false;
        });
        if (removed) {
          return;
        }
        const quarantined = await quarantine.memberJoined(member).catch((error) => {
          logger.error("Couldn't handle a quarantined member rejoining", { guildId: member.guild.id, error });
          return false;
        });
        const steps = [
          ["dehoisting a member", () => dehoist.memberJoined(member)],
          ...(quarantined
            ? []
            : [
                ["welcoming a member", () => welcomer.memberJoined(member)],
                ["a member milestone", () => milestones.memberJoined(member)],
                ["giving roles back", () => rolePersistence.memberJoined(member)],
                ["a join color", () => colors.memberJoined(member)],
              ]),
        ];
        await Promise.all(steps.map(([what, step]) => Promise.resolve().then(step).catch((error) => logger.error(`Couldn't handle ${what}`, { guildId: member.guild.id, error }))));
      }),
    );
    client.on(Events.GuildMemberUpdate, safely("a join color after screening", (before, after) => colors.memberUpdated(before, after)));
    client.on(Events.GuildMemberRemove, safely("saving roles", (member) => rolePersistence.memberLeft(member)));
    client.on(
      Events.GuildMemberRemove,
      safely("a leave message", (member) => (raidGuard.removedByGate(member.guild.id, member.id) ? undefined : welcomer.memberLeft(member))),
    );
    client.on(Events.GuildMemberRemove, safely("an invited member leaving", (member) => inviteStats.memberLeft(member)));
    client.on(Events.GuildMemberRemove, safely("forgetting a birthday", (member) => birthdayStore.remove(member.guild.id, member.id)));
    client.on(Events.GuildMemberRemove, safely("forgetting an AFK", (member) => afk.memberLeft(member)));
    client.on(Events.GuildMemberRemove, safely("forgetting highlights", (member) => highlights.memberLeft(member)));
    client.on(Events.GuildMemberRemove, safely("forgetting role confirmations", (member) => roleConfirmations.memberLeft(member)));
    client.on(Events.GuildMemberUpdate, safely("autoroles after screening", (before, after) => welcomer.memberUpdated(before, after)));
    client.on(Events.GuildMemberUpdate, safely("a boost thank-you", (before, after) => boostThanks.memberUpdated(before, after)));
    client.on(Events.GuildMemberRemove, safely("forgetting a boost", (member) => boostThanks.memberLeft(member)));
    client.on(Events.GuildMemberUpdate, safely("dehoisting a rename", (before, after) => dehoist.memberUpdated(before, after)));
    client.on(
      Events.GuildMemberRemove,
      safely("a member leaving", async (member) => {
        await serverLog.memberLeft(member);
        await externalActions.onMemberRemove(member);
      }),
    );
    client.on(
      Events.GuildMemberUpdate,
      safely("a member update", async (before, after) => {
        await serverLog.memberUpdated(before, after);
        await externalActions.onMemberUpdate(before, after);
      }),
    );

    // Bans and unbans done outside the bot still get a case.
    client.on(Events.GuildBanAdd, safely("a ban", (ban) => externalActions.onBan(ban)));
    client.on(Events.GuildBanAdd, safely("remembering a banned look", (ban) => ban.user && altHints.banned(ban.guild.id, ban.user)));
    client.on(Events.GuildBanRemove, safely("forgetting a banned look", (ban) => ban.user && altHints.unbanned(ban.guild.id, ban.user.id)));
    client.on(Events.GuildAuditLogEntryCreate, safely("an audit log entry", (entry, guild) => antiNuke.auditLogEntry(entry, guild)));
    client.on(Events.GuildAuditLogEntryCreate, (entry, guild) => auditTrail.record(entry, guild));
    client.on(Events.GuildAuditLogEntryCreate, safely("a server change", (entry, guild) => serverLog.auditLogEntry(entry, guild)));
    client.on(Events.InviteCreate, (invite) => inviteTracker.inviteCreated(invite));
    client.on(Events.InviteDelete, (invite) => inviteTracker.inviteDeleted(invite));
    client.on(Events.GuildCreate, safely("loading invites", (guild) => inviteTracker.prime(guild)));
    client.on(Events.GuildDelete, (guild) => inviteTracker.guildDeleted(guild.id));
    client.on(Events.GuildDelete, (guild) => storeSafely("forgetting a server's messages", () => serverLog.guildDeleted(guild.id)));
    client.on(Events.ThreadDelete, (thread) => storeSafely("forgetting a thread's messages", () => serverLog.channelDeleted(thread.id)));
    client.on(Events.VoiceStateUpdate, safely("the voice log", (before, after) => serverLog.voiceStateUpdated(before, after)));
    client.on(Events.VoiceChannelStatusUpdate, safely("the voice status log", (before, after) => serverLog.voiceStatusUpdated(before, after)));
    client.on(
      Events.UserUpdate,
      safely("a profile change", (before, after) =>
        serverLog.userUpdated(
          before,
          after,
          [...client.guilds.cache.values()].filter((guild) => guild.members.cache.has(after.id)),
        ),
      ),
    );
    client.on(Events.GuildBanRemove, safely("an unban", (ban) => externalActions.onUnban(ban)));

    client.on(Events.ThreadDelete, safely("a deleted thread", (thread) => commands.get("tickets").threadDeleted(thread)));
    client.on(Events.ThreadUpdate, safely("a changed thread", (before, after) => commands.get("tickets").threadUpdated(before, after)));
    // A ticket channel renamed (tickets in channels mode): logged like a renamed thread.
    client.on(
      Events.ChannelUpdate,
      safely("a changed channel", (before, after) => after.type === ChannelType.GuildText && commands.get("tickets").threadUpdated(before, after)),
    );
    client.on(Events.ThreadUpdate, safely("keeping a thread open", (before, after) => automation.threadUpdated(before, after)));
    client.on(
      Events.ThreadMembersUpdate,
      safely("people joining or leaving a thread", (added, removed, thread) => commands.get("tickets").threadMembersUpdated(added, removed, thread)),
    );
    client.on(Events.VoiceStateUpdate, safely("join-to-create voice", (before, after) => tempVoice.voiceStateUpdate(before, after)));
    client.on(Events.VoiceStateUpdate, safely("voice time", (before, after) => voiceTime.voiceStateUpdate(before, after)));
    client.on(Events.VoiceStateUpdate, safely("music listeners", (before, after) => music.voiceStateUpdate(before, after)));
    client.on(Events.GuildDelete, (guild) => music.guildDeleted(guild.id));

    client.on(Events.WebhooksUpdate, (channel) => poster.webhooksChanged(channel.id));
    client.on(Events.ChannelDelete, (channel) => {
      storeSafely("forgetting a channel's messages", () => serverLog.channelDeleted(channel.id));
      // A deleted channel no longer needs ignoring in the server log.
      if (channel.guildId && guildSettings.getList(channel.guildId, Setting.LOG_IGNORED_CHANNELS).includes(channel.id)) {
        guildSettings
          .toggleInList(channel.guildId, Setting.LOG_IGNORED_CHANNELS, channel.id)
          .catch((error) => logger.error("Couldn't forget a deleted ignored channel", { error }));
      }
      forgetAutomodExemption(channel.guildId, "exemptChannelIds", channel.id);
      // Log entries routed to a deleted channel go back to their usual channel.
      const routes = channel.guildId && withoutChannel(guildSettings.get(channel.guildId, Setting.LOG_ROUTES), channel.id);
      if (routes) {
        (Object.keys(routes).length > 0 ? guildSettings.set(channel.guildId, Setting.LOG_ROUTES, routes) : guildSettings.clear(channel.guildId, Setting.LOG_ROUTES))
          .then(() => logger.info("A log channel was deleted; those entries go to the usual log channel again", { guildId: channel.guildId }))
          .catch((error) => logger.error("Couldn't forget a deleted log channel", { error }));
      }
      // A ticket's own channel (tickets in channels mode) closes the ticket.
      if (channel.guildId && channel.type === ChannelType.GuildText) {
        commands
          .get("tickets")
          .channelDeleted(channel)
          .catch((error) => logger.error("Couldn't close a ticket after its channel was deleted", { error }));
      }
      tempVoice.channelDeleted(channel);
      channelTimers.clearChannel(channel.id);
      stickies.channelDeleted(channel);
      mediaOnly.channelDeleted(channel).catch((error) => logger.error("Couldn't forget a deleted media-only channel", { error }));
      statsUpdater.channelDeleted(channel).catch((error) => logger.error("Couldn't forget a deleted stats channel", { error }));
      if (channel.guildId && guildSettings.get(channel.guildId, Setting.TEMP_VOICE)?.hubChannelId === channel.id) {
        guildSettings
          .clear(channel.guildId, Setting.TEMP_VOICE)
          .then(() => logger.info("The join-to-create hub was deleted; set a new one with /voice setup", { guildId: channel.guildId }))
          .catch((error) => logger.error("Couldn't turn off join-to-create after its hub was deleted", { error }));
      }
      if (channel.guildId) {
        forgetPanelsIn(guildSettings, channel.guildId, channel.id)
          .then((count) => count > 0 && logger.info("A ticket panel's channel was deleted; post the panel again from the dashboard or with /tickets panel", { guildId: channel.guildId }))
          .catch((error) => logger.error("Couldn't forget ticket panels after their channel was deleted", { error }));
      }
      if (channel.guildId && guildSettings.get(channel.guildId, Setting.STARBOARD)?.channelId === channel.id) {
        guildSettings
          .clear(channel.guildId, Setting.STARBOARD)
          .then(() => logger.info("The starboard channel was deleted; set a new one with /starboard set", { guildId: channel.guildId }))
          .catch((error) => logger.error("Couldn't turn off the starboard after its channel was deleted", { error }));
      }
      for (const [setting, message] of CHANNEL_SETTINGS) {
        if (channel.guildId && guildSettings.get(channel.guildId, setting) === channel.id) {
          guildSettings
            .clear(channel.guildId, setting)
            .then(() => logger.info(message, { guildId: channel.guildId }))
            .catch((error) => logger.error("Couldn't clear a deleted channel from the settings", { setting, error }));
        }
      }
    });

    // Forget a deleted staff, mod or dashboard role, so settings never point at a role that is gone.
    client.on(Events.GuildRoleDelete, (role) => {
      for (const setting of [Setting.STAFF_ROLES, Setting.MOD_ROLES]) {
        if (guildSettings.getList(role.guild.id, setting).includes(role.id)) {
          guildSettings
            .toggleInList(role.guild.id, setting, role.id)
            .then(() => logger.info("A staff or mod role was deleted and taken out of /settings", { guildId: role.guild.id, setting }))
            .catch((error) => logger.error("Couldn't remove a deleted role from the settings", { setting, error }));
        }
      }
      for (const setting of [Setting.QUARANTINE_ROLE, Setting.WEEKLY_BOARD_ROLE]) {
        if (guildSettings.get(role.guild.id, setting) === role.id) {
          guildSettings
            .clear(role.guild.id, setting)
            .then(() => logger.info("A role chosen in /settings was deleted; choose a new one", { guildId: role.guild.id, setting }))
            .catch((error) => logger.error("Couldn't clear a deleted role from the settings", { setting, error }));
        }
      }
      forgetAutomodExemption(role.guild.id, "exemptRoleIds", role.id);
      tempRoles.deleteRole(role.guild.id, role.id);
      if (guildSettings.getList(role.guild.id, Setting.AUTOROLES).includes(role.id)) {
        guildSettings
          .toggleInList(role.guild.id, Setting.AUTOROLES, role.id)
          .catch((error) => logger.error("Couldn't remove a deleted autorole", { error }));
      }
      if (guildSettings.getList(role.guild.id, Setting.DASHBOARD_ROLES).includes(role.id)) {
        guildSettings
          .toggleInList(role.guild.id, Setting.DASHBOARD_ROLES, role.id)
          .catch((error) => logger.error("Couldn't remove a deleted dashboard role", { error }));
      }
    });

    client.on(Events.Error, (error) => logger.error("Discord client error", { error }));
    client.on(Events.Warn, (message) => logger.warn("Discord client warning", { message }));

    // discord.js waits and retries automatically when Discord rate-limits us
    // (except channel renames; see REST_OPTIONS).
    client.rest.on("rateLimited", (info) => {
      logger.warn("Rate limited by Discord", {
        route: info.route,
        method: info.method,
        retryAfterMs: info.retryAfter,
        global: info.global,
      });
    });
    // Discord blocks a bot for an hour after 10,000 refused or rate-limited
    // requests in 10 minutes. This warns long before that.
    client.rest.on("invalidRequestWarning", (info) => {
      logger.warn("Many refused requests to Discord in the last 10 minutes; check the bot's permissions", {
        count: info.count,
        resetsInMs: info.remainingTime,
      });
    });

    return client;
  }

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, async () => {
      logger.info("Shutting down");
      tempBans?.stop();
      reminderScheduler?.stop();
      giveawayScheduler?.stop();
      pollScheduler?.stop();
      eventScheduler?.stop();
      scheduledMessageScheduler?.stop();
      birthdays?.stop();
      weeklyBoard?.stop();
      boardArchive?.stop();
      weeklyReport?.stop();
      tempRoleScheduler?.stop();
      channelTimerScheduler?.stop();
      feedPoller?.stop();
      supporterRoles?.stop();
      livePoller?.stop();
      clearInterval(ticketSweep);
      statsUpdater.stop();
      leveling.stopVoiceXp();
      voiceTime.stop();
      automod.stop();
      automation.stop();
      const musicStopped = music.stopAll();
      clearInterval(heartbeat);
      clearInterval(guildListSync);
      clearInterval(dbHousekeeping);
      clearInterval(keptMessagesPurge);
      storeSafely("saving recent messages", () => messageStore.flush());
      backups.stop();
      departedGuilds.stop();
      botLists.stop();
      statusRotation?.stop();
      trialReminders?.stop();
      newsSender?.stop();
      if (isCustom) {
        countSafely("custom bot stop", () => customBots.stopped(CUSTOM_GUILD_ID));
      }
      // A shutdown that hangs (Discord not answering) still ends.
      setTimeout(() => process.exit(0), SHUTDOWN_GRACE_MS).unref();
      // Lets the voice channels' song statuses be cleared before the connection goes.
      await musicStopped;
      await client?.destroy().catch(() => {});
      errorTracker.stop();
      closeDatabase(db);
      process.exit(0);
    });
  }

  // Try with both privileged intents first, then without whichever is switched off.
  for (const [index, privileged] of PRIVILEGED_INTENT_SETS.entries()) {
    try {
      await connect([...BASE_INTENTS, ...privileged]).login(config.token);
      const missing = PRIVILEGED_INTENT_SETS[0].filter((intent) => !privileged.includes(intent));
      if (missing.length > 0) {
        logger.warn(
          `Running without: ${missing.map((intent) => INTENT_NAMES[intent]).join(", ")}. ` +
            "Without Message Content, logs can't show what edited or deleted messages said; without Server Members, " +
            "joins, leaves, role, nickname and timeout changes aren't logged. Turn them on in the Developer Portal " +
            "(Bot > Privileged Gateway Intents) and restart the bot.",
        );
      }
      return;
    } catch (error) {
      await client.destroy().catch(() => {});
      if (!isDisallowedIntentsError(error) || index === PRIVILEGED_INTENT_SETS.length - 1) {
        if (isCustom) {
          // Shown on the dashboard's Custom bot page.
          const refused = error?.code === "TokenInvalid" || /token/i.test(error?.message ?? "");
          countSafely("custom bot error", () =>
            customBots.stopped(CUSTOM_GUILD_ID, refused ? "Discord refused the bot's token. Reset it in the Developer Portal and save the new one." : String(error?.message ?? error)),
          );
        }
        throw error;
      }
    }
  }
}

// The command registration record for a custom bot: the same report names,
// kept apart per server.
function customHealth(health, guildId) {
  const name = (key) => `custom:${guildId}:${key}`;
  return {
    readHealth: (key) => health.readHealth(name(key)),
    writeHealth: (report, now, key) => health.writeHealth(report, now, name(key)),
  };
}

// Discord closes the connection with code 4014 when a privileged intent isn't enabled.
function isDisallowedIntentsError(error) {
  return error?.code === GatewayCloseCodes.DisallowedIntents || /disallowed intents/i.test(error?.message ?? "");
}

start().catch((error) => {
  if (error instanceof ConfigError) {
    logger.error(error.message);
  } else {
    logger.error("The bot couldn't start", { error });
  }
  process.exit(1);
});
