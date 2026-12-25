// The dashboard's Developer section, for the people who run the bot itself,
// never for server staff:
//
//   GET  /api/dev/overview               bot-wide numbers: servers, members, Pro servers, uptime,
//                                        ping, commands, errors, memory, shards, incidents, news,
//                                        the last dev actions
//   GET  /api/dev/guilds                 every server the bot is in: owner, members, when
//                                        it joined, features on, commands run
//   POST /api/dev/guilds/:id/invite      an invite to that server (the server's own vanity
//                                        link, or one the bot makes or reuses), on request only
//   POST /api/dev/guilds/:id/plan        { plan: "free" | "pro", days?, note? } gives a server
//                                        Pro (partner, small or non-profit servers), for
//                                        `days` or with no end, or takes it away (plans/plans.js)
//   GET  /api/dev/actions                what developers did here (?before=)
//
// Who is a developer: the bot application's owner, the Admin and Developer
// members of its Developer Portal team, and anyone in DEVELOPER_IDS (.env).
// Checked on the server for every request; everyone else gets a plain 404, so
// the section doesn't show it exists. Developers can also open any server's
// dashboard, read only (app.js requireGuild). Every invite and every server
// opened that way is saved in dev_actions.

import { ChannelType, PermissionFlagsBits } from "discord.js";
import { ErrorGroupStore } from "../logs/errorGroups.js";
import { BACKUP_REPORT, BotHealthStore, COMMANDS_REPORT } from "../stats/botHealth.js";

// How many error groups the Developer page lists.
const ERROR_GROUPS_SHOWN = 30;
import { HEARTBEAT_MS, OFFLINE_AFTER_MS } from "../stats/botStats.js";
import { Setting } from "../settings/guildSettings.js";
import { isPlan } from "./public/planLimits.js";
import { apiMessage } from "./apiMessages.js";

const DISCORD_ID = /^\d{17,20}$/;
// The team is read from Discord at most this often (and again sooner after a failure).
const TEAM_MS = 10 * 60 * 1000;
const TEAM_RETRY_MS = 60 * 1000;
// Discord team member states and roles.
const ACCEPTED = 2;
const DEVELOPER_ROLES = new Set(["admin", "developer"]);
// dev_actions older than this are deleted.
export const DEV_ACTIONS_KEEP_DAYS = 90;
export const DEV_ACTIONS_PAGE = 50;
// The longest Pro grant with an end date; longer ones have no end.
export const MAX_GRANT_DAYS = 3650;
const DAY_MS = 24 * 60 * 60 * 1000;
// A developer opening the same server again within this time isn't saved again.
const VIEW_NOTE_MS = 30 * 60 * 1000;
// Owner names are looked up once in a while, a few at a time.
const OWNER_NAME_MS = 6 * 60 * 60 * 1000;
const OWNER_LOOKUPS = 4;
// Invites the bot makes last a week, and it tries at most this many channels.
export const INVITE_MAX_AGE = 7 * 24 * 60 * 60;
const INVITE_TRIES = 5;
const MISSING_PERMISSIONS = 50013;
const MISSING_ACCESS = 50001;

export class InviteRefused extends Error {
  name = "InviteRefused";
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

// The IDs of the people who own or develop the application, from
// GET /applications/@me. Team members must have accepted, and be an Admin or
// Developer (Read-only members aren't developers). Teams from before roles
// existed only have the owner and members without a role.
export function applicationDevelopers(application) {
  const ids = new Set();
  const team = application?.team;
  if (team) {
    if (team.owner_user_id) {
      ids.add(team.owner_user_id);
    }
    for (const member of team.members ?? []) {
      const id = member?.user?.id;
      if (id && member.membership_state === ACCEPTED && (member.role === undefined || DEVELOPER_ROLES.has(member.role))) {
        ids.add(id);
      }
    }
  } else if (application?.owner?.id) {
    ids.add(application.owner.id);
  }
  return ids;
}

// isDeveloper(userId): DEVELOPER_IDS first, then the application's owner and
// team. If Discord can't be asked, only DEVELOPER_IDS count (fails closed).
export function createDeveloperCheck({ discord, developerIds = [], logger, now = () => Date.now() }) {
  const listed = new Set(developerIds);
  let team = { ids: new Set(), expiresAt: 0 };
  let loading = null;

  async function teamIds() {
    if (team.expiresAt > now()) {
      return team.ids;
    }
    if (typeof discord.application !== "function") {
      return new Set();
    }
    loading ??= (async () => {
      try {
        const ids = applicationDevelopers(await discord.application());
        team = { ids, expiresAt: now() + TEAM_MS };
      } catch (error) {
        logger?.warn("Couldn't read the bot's Developer Portal team", { error });
        team = { ids: team.ids.size > 0 ? team.ids : new Set(), expiresAt: now() + TEAM_RETRY_MS };
      } finally {
        loading = null;
      }
      return team.ids;
    })();
    return loading;
  }

  return {
    async isDeveloper(userId) {
      if (!DISCORD_ID.test(String(userId ?? ""))) {
        return false;
      }
      return listed.has(userId) || (await teamIds()).has(userId);
    },
    // Every developer's user ID (commands/developerCommands.js looks for them in servers).
    async developerIds() {
      return [...new Set([...listed, ...(await teamIds())])];
    },
  };
}

// What developers did in the Developer section, for the Developer page.
export const DevAction = Object.freeze({
  VIEW_SERVER: "view-server",
  INVITE: "invite",
  INVITE_REFUSED: "invite-refused",
  PLAN: "plan",
  APPLICATION: "application",
  // Reported, updated, edited or deleted an incident (routes/incidents.js).
  INCIDENT: "incident",
  // Queued, tested or cancelled Rabble news (routes/news.js).
  NEWS: "news",
});

export class DevActionStore {
  #statements;

  constructor(db) {
    this.#statements = {
      insert: db.prepare(
        "INSERT INTO dev_actions (user_id, user_name, action, guild_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      ),
      page: db.prepare("SELECT * FROM dev_actions WHERE id < ? ORDER BY id DESC LIMIT ?"),
      prune: db.prepare("DELETE FROM dev_actions WHERE created_at < ?"),
    };
  }

  record({ userId, userName = null, action, guildId = null, details = null, at = Date.now() }) {
    this.#statements.insert.run(userId, userName, action, guildId, details === null ? null : JSON.stringify(details), at);
  }

  // Newest first, before the entry with ID `before`.
  page({ before = Number.MAX_SAFE_INTEGER, limit = DEV_ACTIONS_PAGE } = {}) {
    return this.#statements.page.all(before, limit).map((row) => {
      let details = null;
      try {
        details = row.details ? JSON.parse(row.details) : null;
      } catch {
        // Shown without details.
      }
      return {
        id: row.id,
        userId: row.user_id,
        userName: row.user_name,
        action: row.action,
        guildId: row.guild_id,
        details,
        createdAt: row.created_at,
      };
    });
  }

  prune(now = Date.now()) {
    return this.#statements.prune.run(now - DEV_ACTIONS_KEEP_DAYS * DAY_MS).changes;
  }
}

// The features a server has switched on, by dashboard page ID (the page's
// name is page_<id> in the dashboard's language files). Mirrors the sidebar's
// dots (public/app.js NAV), from the saved settings.
export function featuresOn(settings, { feeds = 0 } = {}) {
  const s = settings ?? {};
  const list = (value) => (Array.isArray(value) ? value : []);
  const checks = [
    ["automod", Boolean(s[Setting.AUTOMOD]?.enabled)],
    ["antinuke", Boolean(s[Setting.ANTI_NUKE]?.enabled)],
    ["raid", Boolean(s[Setting.JOIN_GATE]?.minAgeDays || s[Setting.JOIN_GATE]?.alertJoins)],
    ["logging", Boolean(s[Setting.LOGS_CHANNEL] || s[Setting.SERVER_LOG_CHANNEL] || s[Setting.MOD_LOG_CHANNEL])],
    ["tickets", Boolean(s[Setting.TICKETS]?.channelId) || list(s[Setting.TICKET_PANELS]).length > 0],
    ["ai", Boolean(s[Setting.TICKET_AI]?.enabled)],
    ["appeals", Boolean(s[Setting.APPEALS]?.enabled)],
    ["welcome", Boolean(s[Setting.WELCOME_CHANNEL] || s[Setting.WELCOME_DM] || s[Setting.WELCOME_DM_EMBED] || s[Setting.LEAVE_CHANNEL] || s[Setting.BOOST_THANKS])],
    ["roles", Boolean(s[Setting.ROLE_PERSIST]?.enabled) || list(s[Setting.AUTOROLES]).length > 0 || list(s[Setting.ROLE_PANELS]).length > 0],
    ["colors", list(s[Setting.COLORS]).length > 0],
    ["starboard", Boolean(s[Setting.STARBOARD]?.channelId)],
    ["birthdays", Boolean(s[Setting.BIRTHDAYS])],
    ["levels", Boolean(s[Setting.LEVELING]?.enabled)],
    ["country", Boolean(s[Setting.COUNTRY_CHANNEL])],
    ["tags", list(s[Setting.TAGS]).length > 0],
    ["responders", list(s[Setting.AUTO_RESPONDERS]).length > 0],
    ["counters", list(s[Setting.STATS_COUNTERS]).length > 0],
    ["feeds", feeds > 0],
  ];
  return checks.filter(([, on]) => on).map(([id]) => id);
}

const INVITE_CHANNEL_TYPES = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildVoice]);

// Channels to try making an invite in, best first: the system channel, the
// rules channel, then text channels from the top. At most INVITE_TRIES, so a
// server that refuses everywhere costs only a few requests.
export function inviteChannels(guild, channels) {
  const byId = new Map(channels.map((channel) => [channel.id, channel]));
  const ordered = [
    byId.get(guild.system_channel_id),
    byId.get(guild.rules_channel_id),
    ...channels
      .filter((channel) => INVITE_CHANNEL_TYPES.has(channel.type))
      .sort((a, b) => (a.type === ChannelType.GuildVoice) - (b.type === ChannelType.GuildVoice) || a.position - b.position),
  ].filter((channel) => channel && INVITE_CHANNEL_TYPES.has(channel.type));
  return [...new Map(ordered.map((channel) => [channel.id, channel])).values()].slice(0, INVITE_TRIES);
}

// Whether the bot's roles give it Create Invite (or Administrator) across the
// server. Channel overwrites can still refuse it in some channels.
export function botCanInvite(guild, me) {
  if (!me) {
    return true;
  }
  const roles = new Map((guild.roles ?? []).map((role) => [role.id, role]));
  const bits = [guild.id, ...(me.roles ?? [])]
    .map((id) => roles.get(id))
    .filter(Boolean)
    .reduce((all, role) => all | BigInt(role.permissions ?? 0), 0n);
  return (bits & (PermissionFlagsBits.CreateInstantInvite | PermissionFlagsBits.Administrator)) !== 0n;
}

// An invite to the server: { url, code, vanity, expiresAt, channelId, channelName }.
// The server's own vanity link when it has one (no permission needed);
// otherwise a week-long invite made by the bot. unique: false makes Discord
// hand back the bot's existing invite with the same settings instead of a new one.
// Throws InviteRefused("no-permission") when the bot can't make one anywhere.
export async function inviteToGuild(discord, guildId, reason) {
  const guild = await discord.guild(guildId);
  if (guild.vanity_url_code) {
    return {
      url: `https://discord.gg/${guild.vanity_url_code}`,
      code: guild.vanity_url_code,
      vanity: true,
      expiresAt: null,
      channelId: null,
      channelName: null,
    };
  }
  const me = typeof discord.botMember === "function" ? await discord.botMember(guildId).catch(() => null) : null;
  if (!botCanInvite(guild, me)) {
    throw new InviteRefused("no-permission");
  }
  const candidates = inviteChannels(guild, await discord.channels(guildId));
  if (candidates.length === 0) {
    throw new InviteRefused("no-channel");
  }
  for (const channel of candidates) {
    try {
      const invite = await discord.createInvite(channel.id, { max_age: INVITE_MAX_AGE, max_uses: 0, temporary: false, unique: false }, reason);
      return {
        url: `https://discord.gg/${invite.code}`,
        code: invite.code,
        vanity: false,
        expiresAt: invite.expires_at ? Date.parse(invite.expires_at) : null,
        channelId: channel.id,
        channelName: channel.name ?? null,
      };
    } catch (error) {
      if (error?.code === MISSING_PERMISSIONS || error?.code === MISSING_ACCESS || error?.status === 403) {
        continue;
      }
      throw error;
    }
  }
  throw new InviteRefused("no-permission");
}

// Runs `work` on each item, `limit` at a time.
async function eachLimited(items, limit, work) {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      await work(item);
    }
  });
  await Promise.all(runners);
}

// Registers the /api/dev routes. `requireSession` is app.js's (401 without a
// login). `developers` from createDeveloperCheck.
export function registerDeveloperRoutes(app, { db, discord, guildSettings, developers, requireSession, botStats, commandUsage, serverGrowth, feeds, devActions, incidents, plans, applications, news = null, accountPrefs = null, logger }) {
  const health = new BotHealthStore(db);
  const errorGroups = new ErrorGroupStore(db);
  const ownerNames = new Map();

  // The session of a developer, or undefined after replying 401 or 404.
  async function requireDeveloper(request, reply) {
    const session = requireSession(request, reply);
    if (!session) {
      return undefined;
    }
    if (!(await developers.isDeveloper(session.userId))) {
      reply.code(404).send({ error: "not-found" });
      return undefined;
    }
    return session;
  }

  // Names for server owners, from Discord, remembered for a while.
  async function namesFor(ownerIds) {
    const now = Date.now();
    const missing = [...new Set(ownerIds)].filter((id) => id && !(ownerNames.get(id)?.expiresAt > now));
    await eachLimited(missing, OWNER_LOOKUPS, async (id) => {
      const user = await discord.user(id).catch(() => null);
      ownerNames.set(id, { name: user ? (user.global_name ?? user.username) : null, username: user?.username ?? null, expiresAt: now + OWNER_NAME_MS });
    });
    return (id) => ownerNames.get(id) ?? null;
  }

  // Every server: Discord's own list (always up to date about which servers),
  // with what the bot last saved about each (owner, join date, shard).
  async function guildList() {
    const saved = new Map(health.guilds().map((row) => [row.id, row]));
    let live = null;
    try {
      live = await discord.botGuildList();
    } catch (error) {
      logger.warn("Couldn't list the bot's servers from Discord for the Developer page", { error });
    }
    const base = live ?? [...saved.values()].map(({ id, name, icon, memberCount }) => ({ id, name, icon, memberCount, onlineCount: null, features: [] }));
    const commands = commandUsage.perGuild({ days: 30 });
    const pro = plans.proGuildIds();
    return base.map((guild) => {
      const row = saved.get(guild.id);
      return {
        id: guild.id,
        name: guild.name ?? row?.name ?? guild.id,
        icon: guild.icon ?? row?.icon ?? null,
        memberCount: guild.memberCount ?? row?.memberCount ?? null,
        onlineCount: guild.onlineCount ?? null,
        partner: (guild.features ?? []).some((feature) => feature === "PARTNERED" || feature === "VERIFIED"),
        community: (guild.features ?? []).includes("COMMUNITY"),
        ownerId: row?.ownerId ?? null,
        joinedAt: row?.joinedAt ?? null,
        shardId: row?.shardId ?? null,
        features: featuresOn(guildSettings.all(guild.id), { feeds: feeds.count(guild.id) }),
        commands30d: commands.get(guild.id) ?? 0,
        plan: pro.has(guild.id) ? "pro" : "free",
      };
    });
  }

  const devLimit = { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } };

  const healthEntry = (name) => {
    const row = health.readHealth(name);
    return row ? { ...row.report, updatedAt: row.updatedAt } : null;
  };

  app.get("/api/dev/overview", devLimit, async (request, reply) => {
    const session = await requireDeveloper(request, reply);
    if (!session) {
      return reply;
    }
    const guilds = await guildList();
    const now = Date.now();
    const healthRow = health.readHealth();
    const report = healthRow?.report ?? null;
    const reportFresh = healthRow ? now - healthRow.updatedAt <= OFFLINE_AFTER_MS : false;
    const joined = (days) => guilds.filter((guild) => guild.joinedAt && now - guild.joinedAt <= days * DAY_MS).length;
    const features = new Map();
    for (const guild of guilds) {
      for (const feature of guild.features) {
        features.set(feature, (features.get(feature) ?? 0) + 1);
      }
    }
    const dashboardMemory = process.memoryUsage();
    return {
      generatedAt: now,
      stats: botStats.totals(),
      servers: guilds.length,
      members: guilds.reduce((sum, guild) => sum + (guild.memberCount ?? 0), 0),
      joined7d: joined(7),
      joined30d: joined(30),
      // Servers on Pro, however they got it (bought, trial or given).
      proServers: guilds.filter((guild) => guild.plan === "pro").length,
      // Free Pro requests nobody has answered yet.
      pendingRequests: applications ? applications.pending().length : 0,
      // Rabble news: who asked for DMs, what is on the site, the latest posts (news/newsStore.js).
      news: news
        ? {
            subscribers: accountPrefs ? accountPrefs.newsCount() : 0,
            onSite: news.published().length,
            sending: Boolean(news.next()),
            latest: news
              .list(8)
              .filter((post) => post.onlyUser === null)
              .slice(0, 3)
              .map(({ id, title, status, site, dm, sent, audience, createdAt }) => ({ id, title, status, site, dm, sent, audience, createdAt })),
          }
        : null,
      biggest: [...guilds].sort((a, b) => (b.memberCount ?? 0) - (a.memberCount ?? 0)).slice(0, 5).map(({ id, name, icon, memberCount }) => ({ id, name, icon, memberCount })),
      featureUse: [...features.entries()].sort((a, b) => b[1] - a[1]).map(([id, count]) => ({ id, count })),
      commands: commandUsage.overall({ days: 30, limit: 10 }),
      // Servers added, set up within a week and removed, per week (stats/serverGrowth.js).
      growth: serverGrowth ? serverGrowth.report({ weeks: 12, now }) : null,
      // The bot process (written with its heartbeat every HEARTBEAT_MS).
      bot: report ? { ...report, reportedAt: healthRow.updatedAt, fresh: reportFresh } : null,
      // Nightly database backups (storage/backups.js) and whether Discord has
      // the current slash commands (commands/registration.js); both written by the bot.
      // Errors counted per message across restarts, bot and dashboard (logs/errorGroups.js).
      errorGroups: errorGroups.list(ERROR_GROUPS_SHOWN),
      backup: healthEntry(BACKUP_REPORT),
      commandSync: healthEntry(COMMANDS_REPORT),
      heartbeatMs: HEARTBEAT_MS,
      dashboard: {
        pid: process.pid,
        node: process.version,
        uptimeMs: Math.round(process.uptime() * 1000),
        memory: { rss: dashboardMemory.rss, heapUsed: dashboardMemory.heapUsed, heapTotal: dashboardMemory.heapTotal },
      },
      // Open incidents, and resolved ones nobody has explained yet (routes/incidents.js).
      incidents: incidents ? incidents.list().filter((incident) => incident.status !== "resolved" || !incident.cause).map(({ id, title, status, auto, startedAt, cause }) => ({ id, title, status, auto, startedAt, needsCause: status === "resolved" && !cause })) : [],
      actions: devActions.page({ limit: 8 }).map((action) => ({ ...action, guildName: guilds.find((guild) => guild.id === action.guildId)?.name ?? null })),
    };
  });

  app.get("/api/dev/guilds", devLimit, async (request, reply) => {
    const session = await requireDeveloper(request, reply);
    if (!session) {
      return reply;
    }
    const guilds = await guildList();
    const name = await namesFor(guilds.map((guild) => guild.ownerId));
    return {
      guilds: guilds.map((guild) => ({ ...guild, owner: guild.ownerId ? { id: guild.ownerId, ...(name(guild.ownerId) ?? {}) } : null })),
      // When the bot last wrote its list (null before it has).
      savedAt: health.guilds().reduce((latest, row) => Math.max(latest, row.updatedAt), 0) || null,
    };
  });

  app.post("/api/dev/guilds/:id/invite", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    const session = await requireDeveloper(request, reply);
    if (!session) {
      return reply;
    }
    const guildId = request.params.id;
    if (!DISCORD_ID.test(guildId) || !(await discord.botGuildIds()).has(guildId)) {
      return reply.code(404).send({ error: "bot-not-in-server" });
    }
    const reason = `Invite asked for by ${session.username} (${session.userId}), a Rabble developer, on the dashboard`;
    try {
      const invite = await inviteToGuild(discord, guildId, reason);
      devActions.record({
        userId: session.userId,
        userName: session.username,
        action: DevAction.INVITE,
        guildId,
        details: { code: invite.code, vanity: invite.vanity, channelId: invite.channelId },
      });
      logger.info("Developer invite", { userId: session.userId, guildId, vanity: invite.vanity });
      return invite;
    } catch (error) {
      if (error instanceof InviteRefused) {
        devActions.record({ userId: session.userId, userName: session.username, action: DevAction.INVITE_REFUSED, guildId, details: { reason: error.reason } });
        return reply.code(403).send({ error: "no-invite-permission", reason: error.reason });
      }
      throw error;
    }
  });

  app.post("/api/dev/guilds/:id/plan", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request, reply) => {
    const session = await requireDeveloper(request, reply);
    if (!session) {
      return reply;
    }
    const guildId = request.params.id;
    const { plan, days = null, note = null } = request.body ?? {};
    if (!DISCORD_ID.test(guildId)) {
      return reply.code(404).send({ error: "not-found" });
    }
    if (!isPlan(plan)) {
      return reply.code(400).send({ error: "bad-plan", ...apiMessage("badPlan") });
    }
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > MAX_GRANT_DAYS)) {
      return reply.code(400).send({ error: "bad-days", ...apiMessage("badGrantDays", { max: MAX_GRANT_DAYS }) });
    }
    if (note !== null && typeof note !== "string") {
      return reply.code(400).send({ error: "bad-note", ...apiMessage("badPlanNote") });
    }
    const before = plans.get(guildId);
    const saved = plans.grant(guildId, plan, { by: session.userId, expiresAt: days === null ? null : Date.now() + days * DAY_MS, note });
    devActions.record({
      userId: session.userId,
      userName: session.username,
      action: DevAction.PLAN,
      guildId,
      details: { from: before.plan, to: saved.plan, expiresAt: saved.expiresAt, note: saved.note },
    });
    logger.info("Developer changed a server's plan", { userId: session.userId, guildId, from: before.plan, to: saved.plan, expiresAt: saved.expiresAt });
    return saved;
  });

  // The free Pro program's requests (plans/proApplications.js).
  app.get("/api/dev/pro-applications", devLimit, async (request, reply) => {
    const session = await requireDeveloper(request, reply);
    if (!session) {
      return reply;
    }
    const guildNames = new Map(health.guilds().map((row) => [row.id, row.name]));
    const named = (entry) => ({ ...entry, guildName: guildNames.get(entry.guildId) ?? null, plan: plans.get(entry.guildId).plan });
    return { pending: applications.pending().map(named), decided: applications.decided().map(named) };
  });

  app.post("/api/dev/pro-applications/:id", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request, reply) => {
    const session = await requireDeveloper(request, reply);
    if (!session) {
      return reply;
    }
    const decision = request.body?.decision;
    if (!["approved", "declined"].includes(decision) || !/^\d{1,12}$/.test(request.params.id)) {
      return reply.code(400).send({ error: "bad-decision" });
    }
    const decided = applications.decide(Number(request.params.id), decision, { by: session.userId });
    if (!decided) {
      return reply.code(404).send({ error: "not-found" });
    }
    if (decision === "approved") {
      plans.grant(decided.guildId, "pro", { by: session.userId, note: `Free Pro program: ${decided.kind}` });
    }
    devActions.record({ userId: session.userId, userName: session.username, action: DevAction.APPLICATION, guildId: decided.guildId, details: { decision, kind: decided.kind } });
    logger.info("Developer decided a free Pro request", { userId: session.userId, guildId: decided.guildId, decision });
    return decided;
  });

  app.get("/api/dev/actions", devLimit, async (request, reply) => {
    const session = await requireDeveloper(request, reply);
    if (!session) {
      return reply;
    }
    const before = Number(request.query?.before);
    const actions = devActions.page({ before: Number.isSafeInteger(before) && before > 0 ? before : undefined });
    const guildNames = new Map(health.guilds().map((row) => [row.id, row.name]));
    return {
      actions: actions.map((action) => ({ ...action, guildName: action.guildId ? (guildNames.get(action.guildId) ?? null) : null })),
      more: actions.length === DEV_ACTIONS_PAGE,
    };
  });
}

// Remembers developers opening a server's dashboard (app.js requireGuild),
// once per developer and server every VIEW_NOTE_MS.
export function createViewNotes(devActions, { now = () => Date.now() } = {}) {
  const seen = new Map();
  return (session, guildId) => {
    const key = `${session.userId}:${guildId}`;
    const at = now();
    if (seen.get(key) > at - VIEW_NOTE_MS) {
      return;
    }
    if (seen.size > 1000) {
      seen.forEach((when, old) => when <= at - VIEW_NOTE_MS && seen.delete(old));
    }
    seen.set(key, at);
    devActions.record({ userId: session.userId, userName: session.username, action: DevAction.VIEW_SERVER, guildId, at });
  };
}
