// Raid protection: a gate for brand-new accounts (and accounts with no
// profile picture), join-spike detection with optional automatic responses,
// a server-wide lockdown that restores exactly what was there, and a history
// of everything it saw and did (raidStore.js).
//
// Discord's own protection comes first (verification level, Safety Setup's
// raid alerts and CAPTCHA, Security Actions to pause invites); the dashboard's
// Raid protection page shows those next to these. This adds what Discord
// doesn't have: an account-age gate in days, automatic lockdowns that end on
// their own, kicking the accounts of a join raid, and one command that locks
// every public channel.

import { ChannelType, PermissionFlagsBits } from "discord.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { buildActionLogEmbed, noModLog } from "../moderation/modLog.js";
import { moderatorRoleId } from "../moderation/checks.js";
import { auditReason } from "../moderation/moderationService.js";
import { Setting } from "../settings/guildSettings.js";
import { LogRoute } from "../logs/logRoutes.js";
import { KeyedLock } from "../utils/keyedLock.js";
import { RaidEvent, RequestAction } from "./raidStore.js";
import { RecentIds } from "../logs/recentIds.js";
import { reportIfMissing } from "../permissions/botAccess.js";
import { servedGuilds } from "../guilds/guildScope.js";

export const GateAction = Object.freeze({ KICK: "kick", BAN: "ban", ALERT: "alert" });
export const GATE_ACTIONS = Object.values(GateAction);
export const MAX_GATE_DAYS = 365;
export const MIN_ALERT_JOINS = 3;
export const MAX_ALERT_JOINS = 100;
export const MIN_WINDOW_SECONDS = 10;
export const MAX_WINDOW_SECONDS = 300;
export const DEFAULT_WINDOW_SECONDS = 60;
// An automatic lockdown ends on its own after this many minutes (null = by hand).
export const MIN_LOCKDOWN_MINUTES = 5;
export const MAX_LOCKDOWN_MINUTES = 24 * 60;
// Discord pauses invites for at most 24 hours at a time.
export const MAX_PAUSE_HOURS = 24;
export const DEFAULT_PAUSE_HOURS = 2;
// Kept for older callers: the default join window.
export const ALERT_WINDOW_MS = DEFAULT_WINDOW_SECONDS * 1000;
// One join alert per server at most this often, so a raid doesn't flood the log.
export const ALERT_COOLDOWN_MS = 10 * 60 * 1000;
// After a spike, raid mode lasts this long past the last join; with "kick
// raid joiners" on, everyone joining in it is kicked.
export const RAID_MODE_MS = 5 * 60 * 1000;
// The most members one raid kicks, so a mistake can't empty a server.
export const MAX_RAID_KICKS = 100;
// Channels locked at most in one lockdown (each is one Discord request or more).
export const MAX_LOCKDOWN_CHANNELS = 250;

// What a lockdown takes away, the same as /lock.
export const LOCKED_PERMISSIONS = ["SendMessages", "SendMessagesInThreads", "CreatePublicThreads", "CreatePrivateThreads"];
const LOCKABLE_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum];
// Roles with any of these are staff: a lockdown never takes posting away from them.
const STAFF_PERMISSIONS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.ModerateMembers,
];

export const DEFAULT_JOIN_GATE = Object.freeze({
  minAgeDays: null,
  noAvatar: false,
  action: GateAction.KICK,
  alertJoins: null,
  windowSeconds: DEFAULT_WINDOW_SECONDS,
  autoLockdown: false,
  lockdownMinutes: 30,
  pauseInvites: false,
  pauseHours: DEFAULT_PAUSE_HOURS,
  kickRaiders: false,
});

const inRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const BOOLEANS = ["noAvatar", "autoLockdown", "pauseInvites", "kickRaiders"];

// The saved gate settings with defaults for anything missing or invalid.
export function normalizeJoinGate(saved) {
  const value = saved && typeof saved === "object" ? saved : {};
  return {
    minAgeDays: inRange(value.minAgeDays, 1, MAX_GATE_DAYS) ? value.minAgeDays : null,
    noAvatar: value.noAvatar === true,
    action: GATE_ACTIONS.includes(value.action) ? value.action : DEFAULT_JOIN_GATE.action,
    alertJoins: inRange(value.alertJoins, MIN_ALERT_JOINS, MAX_ALERT_JOINS) ? value.alertJoins : null,
    windowSeconds: inRange(value.windowSeconds, MIN_WINDOW_SECONDS, MAX_WINDOW_SECONDS) ? value.windowSeconds : DEFAULT_WINDOW_SECONDS,
    autoLockdown: value.autoLockdown === true,
    lockdownMinutes:
      value.lockdownMinutes === null
        ? null
        : inRange(value.lockdownMinutes, MIN_LOCKDOWN_MINUTES, MAX_LOCKDOWN_MINUTES)
          ? value.lockdownMinutes
          : DEFAULT_JOIN_GATE.lockdownMinutes,
    pauseInvites: value.pauseInvites === true,
    pauseHours: inRange(value.pauseHours, 1, MAX_PAUSE_HOURS) ? value.pauseHours : DEFAULT_PAUSE_HOURS,
    kickRaiders: value.kickRaiders === true,
  };
}

// Whether any part of raid protection is on.
export const joinGateOn = (gate) => Boolean(gate.minAgeDays || gate.noAvatar || gate.alertJoins);

export class InvalidJoinGate extends Error {
  name = "InvalidJoinGate";
}

// Checks gate settings from the dashboard; returns what to save (null = off).
// Fields added later (noAvatar onwards) may be missing, for older backups.
export function checkJoinGate(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new InvalidJoinGate("Send the raid settings as an object.");
  }
  if (value.minAgeDays !== null && !inRange(value.minAgeDays, 1, MAX_GATE_DAYS)) {
    throw new InvalidJoinGate(`The minimum account age is 1 to ${MAX_GATE_DAYS} days, or off.`);
  }
  if (!GATE_ACTIONS.includes(value.action)) {
    throw new InvalidJoinGate("Pick kick, ban or alert for new accounts.");
  }
  if (value.alertJoins !== null && !inRange(value.alertJoins, MIN_ALERT_JOINS, MAX_ALERT_JOINS)) {
    throw new InvalidJoinGate(`Join alerts need ${MIN_ALERT_JOINS} to ${MAX_ALERT_JOINS} joins, or off.`);
  }
  if (value.windowSeconds !== undefined && !inRange(value.windowSeconds, MIN_WINDOW_SECONDS, MAX_WINDOW_SECONDS)) {
    throw new InvalidJoinGate(`The join window is ${MIN_WINDOW_SECONDS} to ${MAX_WINDOW_SECONDS} seconds.`);
  }
  if (value.lockdownMinutes !== undefined && value.lockdownMinutes !== null && !inRange(value.lockdownMinutes, MIN_LOCKDOWN_MINUTES, MAX_LOCKDOWN_MINUTES)) {
    throw new InvalidJoinGate(`An automatic lockdown lasts ${MIN_LOCKDOWN_MINUTES} to ${MAX_LOCKDOWN_MINUTES} minutes, or until ended by hand.`);
  }
  if (value.pauseHours !== undefined && !inRange(value.pauseHours, 1, MAX_PAUSE_HOURS)) {
    throw new InvalidJoinGate(`Invites can be paused for 1 to ${MAX_PAUSE_HOURS} hours.`);
  }
  for (const key of BOOLEANS) {
    if (value[key] !== undefined && typeof value[key] !== "boolean") {
      throw new InvalidJoinGate(`${key} is true or false.`);
    }
  }
  const gate = normalizeJoinGate(value);
  return joinGateOn(gate) ? gate : null;
}

// --- Lockdown ---------------------------------------------------------------

// Roles that count as members: not bot roles, not staff, not the mod or staff role.
function memberRoles(guild, guildSettings) {
  const staffIds = new Set([moderatorRoleId(guildSettings, guild.id), guildSettings.get(guild.id, Setting.STAFF_ROLE)].filter(Boolean));
  return [...guild.roles.cache.values()].filter(
    (role) =>
      role.id === guild.id ||
      (!role.managed && !staffIds.has(role.id) && !STAFF_PERMISSIONS.some((bit) => role.permissions.has(bit))),
  );
}

// An overwrite's current value for each locked permission: true (allowed),
// false (denied) or null (inherited), so it can be put back exactly.
function overwriteState(overwrite) {
  return Object.fromEntries(
    LOCKED_PERMISSIONS.map((name) => {
      const bit = PermissionFlagsBits[name];
      return [name, overwrite?.allow.has(bit) ? true : overwrite?.deny.has(bit) ? false : null];
    }),
  );
}

// Which channels a lockdown would lock, and who to deny in each: @everyone,
// plus member roles with their own overwrite there (an allow on a role wins
// over a deny on @everyone). Channels members can't post in are left alone,
// and so are channels the bot can't edit.
export function planLockdown(guild, guildSettings) {
  const me = guild.members.me;
  const roles = memberRoles(guild, guildSettings);
  const plan = [];
  let skipped = 0;
  for (const channel of guild.channels.cache.values()) {
    if (!LOCKABLE_TYPES.includes(channel.type)) {
      continue;
    }
    const posting = roles.filter((role) =>
      channel.permissionsFor(role)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]),
    );
    if (posting.length === 0) {
      continue;
    }
    if (!me || !channel.permissionsFor(me)?.has([PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles])) {
      skipped += 1;
      continue;
    }
    const targets = [guild.id, ...posting.filter((role) => role.id !== guild.id && channel.permissionOverwrites.cache.has(role.id)).map((role) => role.id)];
    plan.push({
      id: channel.id,
      targets: targets.map((id) => ({ id, previous: overwriteState(channel.permissionOverwrites.cache.get(id)) })),
    });
  }
  return { channels: plan.slice(0, MAX_LOCKDOWN_CHANNELS), skipped: skipped + Math.max(0, plan.length - MAX_LOCKDOWN_CHANNELS) };
}

const denied = Object.fromEntries(LOCKED_PERMISSIONS.map((name) => [name, false]));

// Locks the planned channels. Returns the ones that worked, to save.
// onProgress(done, total) is called after each channel.
export async function applyLockdown(guild, plan, auditReason, onProgress = async () => {}) {
  const locked = [];
  let done = 0;
  for (const entry of plan) {
    const channel = guild.channels.cache.get(entry.id);
    try {
      for (const target of entry.targets) {
        await channel.permissionOverwrites.edit(target.id, denied, { reason: auditReason });
      }
      locked.push(entry);
    } catch {
      // Put back what this channel already got, then move on.
      await restoreChannel(channel, entry, auditReason).catch(() => {});
    }
    done += 1;
    await onProgress(done, plan.length);
  }
  return locked;
}

async function restoreChannel(channel, entry, auditReason) {
  for (const target of entry.targets) {
    await channel.permissionOverwrites.edit(target.id, target.previous, { reason: auditReason });
  }
}

// Puts every locked channel back as it was. Returns how many were restored
// and how many couldn't be (deleted channels are skipped quietly).
export async function liftLockdown(guild, lockdown, auditReason, onProgress = async () => {}) {
  let restored = 0;
  let failed = 0;
  const entries = lockdown.channels ?? [];
  for (const [index, entry] of entries.entries()) {
    const channel = guild.channels.cache.get(entry.id);
    if (channel) {
      try {
        await restoreChannel(channel, entry, auditReason);
        restored += 1;
      } catch {
        failed += 1;
      }
    }
    await onProgress(index + 1, entries.length);
  }
  return { restored, failed };
}

// --- Lockdowns as a service ----------------------------------------------------------

// Who did something, for audit reasons and log entries: a user, or the bot
// itself for automatic actions.
const botAuthor = (guild) => guild.client?.user ?? { id: "0", tag: "Raid protection" };

// Starts and ends lockdowns for /raid, the dashboard's buttons (through
// requests the bot picks up) and automatic lockdowns after a join spike.
// One at a time per server: a second waits, then sees the first's result.
// Options: guildSettings, modLog, raidStore (optional), forcedLanguage, logger, now
export function createLockdowns({ guildSettings, modLog = noModLog, raidStore = null, forcedLanguage, logger, now = Date.now }) {
  const locks = new KeyedLock();

  // A short notice for members in the server's system channel, if the bot can post there.
  async function notice(guild, key) {
    const channel = guild.systemChannel;
    const me = guild.members.me;
    if (!channel || !me || !channel.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) {
      return;
    }
    const language = pickLanguage(guild.preferredLocale, forcedLanguage);
    await channel.send({ content: translate(language, key), allowedMentions: { parse: [] } }).catch(() => {});
  }

  const logEntry = (guild, moderator, summary, lines, color) =>
    modLog.post(guild, () => ({ embed: buildActionLogEmbed({ moderator, summary, lines, color }) }), { route: LogRoute.RAID_LOCKDOWN });

  const record = (guild, kind, detail) => {
    try {
      raidStore?.record(guild.id, kind, { userId: detail.by ?? null, detail, at: now() });
    } catch (error) {
      logger?.error("Couldn't save a raid event", { guildId: guild.id, error });
    }
  };

  // Locks every public channel. `by` is the user (null when automatic),
  // `minutes` ends it on its own after that long (null = by hand).
  // Returns { status: "already" | "nothing" | "noPermission" | "done", count, skipped, endsAt }.
  function start(guild, { by = null, reason = null, minutes = null, onProgress } = {}) {
    return locks.run(guild.id, async () => {
      if (guildSettings.get(guild.id, Setting.LOCKDOWN)) {
        return { status: "already" };
      }
      const plan = planLockdown(guild, guildSettings);
      if (plan.channels.length === 0) {
        return { status: plan.skipped > 0 ? "noPermission" : "nothing" };
      }
      const moderator = by ?? botAuthor(guild);
      const audit = auditReason(moderator, `Raid lockdown${reason ? `: ${reason}` : ""}`);
      const locked = await applyLockdown(guild, plan.channels, audit, onProgress);
      if (locked.length === 0) {
        return { status: "noPermission" };
      }
      const startedAt = now();
      const endsAt = minutes ? startedAt + minutes * 60_000 : null;
      await guildSettings.set(guild.id, Setting.LOCKDOWN, { startedAt, by: by?.id ?? null, auto: by === null, reason, endsAt, channels: locked });
      await notice(guild, "raidNoticeLocked");
      const skipped = plan.skipped + plan.channels.length - locked.length;
      record(guild, RaidEvent.LOCKDOWN, { by: by?.id ?? null, auto: by === null, count: locked.length, skipped, reason, endsAt });
      await logEntry(
        guild,
        moderator,
        `🔒 **Raid lockdown${by ? "" : " (automatic)"}** · ${locked.length} channel${locked.length === 1 ? "" : "s"} locked`,
        [
          reason ? `Reason: ${reason}` : null,
          endsAt ? `Ends on its own <t:${Math.floor(endsAt / 1000)}:R>.` : "Ends with `/raid end` or the dashboard's Raid protection page.",
          skipped > 0 ? `${skipped} channel(s) skipped: the bot can't edit them.` : null,
        ].filter(Boolean),
        0xed4245,
      );
      return { status: "done", count: locked.length, skipped, endsAt };
    });
  }

  // Puts every locked channel back. Returns { status: "notLocked" | "done", restored, failed }.
  function end(guild, { by = null, reason = null, onProgress } = {}) {
    return locks.run(guild.id, async () => {
      const saved = guildSettings.get(guild.id, Setting.LOCKDOWN);
      if (!saved) {
        return { status: "notLocked" };
      }
      const moderator = by ?? botAuthor(guild);
      const { restored, failed } = await liftLockdown(
        guild,
        saved,
        auditReason(moderator, `Raid lockdown ended${reason ? `: ${reason}` : ""}`),
        onProgress,
      );
      await guildSettings.clear(guild.id, Setting.LOCKDOWN);
      await notice(guild, "raidNoticeUnlocked");
      record(guild, RaidEvent.END, { by: by?.id ?? null, auto: by === null, restored, failed, reason });
      await logEntry(
        guild,
        moderator,
        `🔓 **Raid lockdown ended${by ? "" : " (automatically)"}** · ${restored} channel${restored === 1 ? "" : "s"} restored`,
        [reason ? `Reason: ${reason}` : null, failed > 0 ? `${failed} channel(s) couldn't be restored; check them by hand.` : null].filter(Boolean),
        0x57f287,
      );
      return { status: "done", restored, failed };
    });
  }

  // Runs what the dashboard asked for, and ends lockdowns whose time is up.
  // Called every few seconds by the bot with its client.
  async function sweep(client) {
    for (const request of raidStore?.claimPending(now()) ?? []) {
      const guild = client.guilds.cache.get(request.guildId);
      if (!guild) {
        raidStore.finish(request.id, { status: "noGuild" }, now());
        continue;
      }
      const by =
        (await guild.members.fetch(request.userId).then((member) => member.user).catch(() => null)) ?? { id: request.userId, tag: `dashboard user ${request.userId}` };
      const reason = request.reason ? `${request.reason} (dashboard)` : "From the dashboard";
      let result;
      try {
        result =
          request.action === RequestAction.LOCKDOWN ? await start(guild, { by, reason, minutes: request.minutes }) : await end(guild, { by, reason });
      } catch (error) {
        logger?.error("Couldn't run a raid request from the dashboard", { guildId: guild.id, action: request.action, error });
        result = { status: "failed" };
      }
      raidStore.finish(request.id, result, now());
    }
    for (const guild of servedGuilds(client)) {
      const saved = guildSettings.get(guild.id, Setting.LOCKDOWN);
      if (saved?.endsAt && saved.endsAt <= now()) {
        await end(guild, { reason: "Its time was up" }).catch((error) => logger?.error("Couldn't end a lockdown on time", { guildId: guild.id, error }));
      }
    }
  }

  return { start, end, sweep };
}

// --- Pausing invites (Discord's own Security Actions) ---------------------------------

// Pauses (hours > 0) or resumes (0) invites with Discord's own incident
// actions, keeping a DM pause as it is. Needs Manage Server.
// Returns the time invites are paused until (ms), or null.
export async function setInvitePause(guild, hours, now = Date.now) {
  const until = hours > 0 ? now() + Math.min(hours, MAX_PAUSE_HOURS) * 60 * 60 * 1000 : null;
  const dms = guild.incidentsData?.dmsDisabledUntil ?? null;
  await guild.setIncidentActions({
    invitesDisabledUntil: until,
    dmsDisabledUntil: dms && dms.getTime() > now() ? dms : null,
  });
  return until;
}

// --- New members --------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;

// Whether a user has no profile picture of their own.
const hasNoAvatar = (user) => !user.avatar;

// Options: guildSettings, moderation (kicks and bans with a case), modLog,
// lockdowns (createLockdowns, for automatic lockdowns), raidStore, logger, now
export function createRaidGuard({ guildSettings, moderation, modLog = noModLog, lockdowns = null, raidStore = null, logger, now = Date.now }) {
  // Recent joins per server, for spike detection: [{ at, member }].
  const joins = new Map();
  const lastAlert = new Map();
  // Servers in raid mode: { until, kicked } (kicked counts toward MAX_RAID_KICKS).
  const raids = new Map();
  // "<server>:<member>" for members the gate just removed, so their join isn't
  // welcomed and their leave isn't announced. Marked before the kick or ban,
  // since Discord can report the leave before the request finishes.
  const removedMembers = new RecentIds({ ttlMs: 5 * 60_000, now });
  const removedKey = (guildId, userId) => `${guildId}:${userId}`;
  const removedByGate = (guildId, userId) => removedMembers.has(removedKey(guildId, userId));
  async function removeWith(member, work) {
    const key = removedKey(member.guild.id, member.id);
    removedMembers.add(key);
    try {
      await work();
    } catch (error) {
      removedMembers.delete(key);
      throw error;
    }
  }

  async function alert(guild, summary, lines = []) {
    await modLog.post(guild, () => ({
      embed: buildActionLogEmbed({ moderator: botAuthor(guild), summary, lines, color: 0xed4245 }),
    }), { route: LogRoute.RAID_ALERT });
  }

  const record = (guildId, kind, options) => {
    try {
      raidStore?.record(guildId, kind, { ...options, at: now() });
    } catch (error) {
      logger.error("Couldn't save a raid event", { guildId, error });
    }
  };

  async function kickRaider(member, raid) {
    if (raid.kicked >= MAX_RAID_KICKS || member.user.bot || member.kickable === false) {
      return false;
    }
    raid.kicked += 1;
    try {
      await removeWith(member, () =>
        moderation.kick({ guild: member.guild, member, moderator: member.client.user, reason: "Raid protection: joined during a join raid" }),
      );
      return true;
    } catch (error) {
      logger.warn("Couldn't kick a raid joiner", { guildId: member.guild.id, error });
      reportIfMissing(member.guild, { feature: "raid", permissions: [PermissionFlagsBits.KickMembers], logger });
      return false;
    }
  }

  // What happens when a spike is detected. Returns the lines for the alert.
  async function respond(guild, gate, recent) {
    const lines = [];
    const actions = [];
    if (gate.kickRaiders) {
      const raid = raids.get(guild.id);
      let kicked = 0;
      for (const entry of recent) {
        if (await kickRaider(entry.member, raid)) {
          kicked += 1;
        }
      }
      actions.push("kick");
      lines.push(`👢 Kicked ${kicked} account${kicked === 1 ? "" : "s"} that joined in the spike; anyone joining in the next ${RAID_MODE_MS / 60_000} minutes is kicked too.`);
      if (kicked > 0) {
        record(guild.id, RaidEvent.RAID_KICK, { detail: { count: kicked } });
      }
    }
    if (gate.autoLockdown && lockdowns) {
      const result = await lockdowns
        .start(guild, { reason: `Join spike: ${recent.length} joins in ${gate.windowSeconds} seconds`, minutes: gate.lockdownMinutes })
        .catch((error) => {
          logger.error("Couldn't start an automatic lockdown", { guildId: guild.id, error });
          return { status: "failed" };
        });
      actions.push("lockdown");
      lines.push(
        result.status === "done"
          ? `🔒 Locked ${result.count} channel${result.count === 1 ? "" : "s"}${result.endsAt ? `, ends <t:${Math.floor(result.endsAt / 1000)}:R>` : ""}.`
          : result.status === "already"
            ? "🔒 A lockdown was already running."
            : "🔒 Couldn't lock down: the bot can't edit the channels.",
      );
    }
    if (gate.pauseInvites) {
      actions.push("invites");
      try {
        const until = await setInvitePause(guild, gate.pauseHours, now);
        record(guild.id, RaidEvent.INVITES, { detail: { auto: true, until } });
        lines.push(`⏸️ Paused invites until <t:${Math.floor(until / 1000)}:t>.`);
      } catch (error) {
        logger.warn("Couldn't pause invites", { guildId: guild.id, error });
        reportIfMissing(guild, { feature: "raid", permissions: [PermissionFlagsBits.ManageGuild], logger });
        lines.push("⏸️ Couldn't pause invites: the bot needs the Manage Server permission. Use Security Actions in Discord's server menu instead.");
      }
    }
    if (actions.length === 0) {
      lines.push("Use `/raid lockdown` (or the dashboard's Raid protection page) to stop everyone posting, and `/raid end` when it's over.");
    }
    return { lines, actions };
  }

  async function checkJoinRate(member, gate) {
    if (!gate.alertJoins) {
      return false;
    }
    const guild = member.guild;
    const time = now();
    const raid = raids.get(guild.id);
    if (raid && raid.until > time) {
      // Raid mode: count them in, keep it going, and kick them when asked to.
      raid.until = time + RAID_MODE_MS;
      if (gate.kickRaiders && (await kickRaider(member, raid))) {
        record(guild.id, RaidEvent.RAID_KICK, { userId: member.id, detail: { count: 1 } });
        return true;
      }
      return false;
    }
    const cutoff = time - gate.windowSeconds * 1000;
    const recent = (joins.get(guild.id) ?? []).filter((entry) => entry.at > cutoff);
    recent.push({ at: time, member });
    joins.set(guild.id, recent);
    if (recent.length < gate.alertJoins || time - (lastAlert.get(guild.id) ?? 0) < ALERT_COOLDOWN_MS) {
      return false;
    }
    lastAlert.set(guild.id, time);
    joins.delete(guild.id);
    raids.set(guild.id, { until: time + RAID_MODE_MS, kicked: 0 });
    logger.warn("Possible raid: many members joined at once", { guildId: guild.id, joins: recent.length });
    const { lines, actions } = await respond(guild, gate, recent);
    record(guild.id, RaidEvent.SPIKE, { detail: { joins: recent.length, seconds: gate.windowSeconds, actions } });
    await alert(guild, `🚨 **Possible raid:** ${recent.length} members joined in ${gate.windowSeconds} seconds.`, lines);
    return gate.kickRaiders;
  }

  async function checkNewAccount(member, gate) {
    if ((!gate.minAgeDays && !gate.noAvatar) || member.user.bot) {
      return;
    }
    const ageDays = Math.floor((now() - member.user.createdTimestamp) / DAY_MS);
    const tooNew = gate.minAgeDays && ageDays < gate.minAgeDays;
    const noAvatar = gate.noAvatar && hasNoAvatar(member.user);
    if (!tooNew && !noAvatar) {
      return;
    }
    const why = tooNew ? `account is ${ageDays} day${ageDays === 1 ? "" : "s"} old (minimum ${gate.minAgeDays})` : "account has no profile picture";
    const reason = `Join gate: ${why}`;
    const detail = { reason: tooNew ? "age" : "avatar", ageDays };
    const punishable = gate.action !== GateAction.ALERT && member.kickable !== false && (gate.action !== GateAction.BAN || member.bannable !== false);
    if (punishable) {
      try {
        await removeWith(member, () =>
          gate.action === GateAction.BAN
            ? moderation.ban({ guild: member.guild, user: member.user, member, moderator: member.client.user, reason })
            : moderation.kick({ guild: member.guild, member, moderator: member.client.user, reason }),
        );
        record(member.guild.id, RaidEvent.FLAGGED, { userId: member.id, detail: { ...detail, action: gate.action === GateAction.BAN ? "banned" : "kicked" } });
        return;
      } catch (error) {
        logger.warn("The join gate couldn't remove a member", { guildId: member.guild.id, error });
        reportIfMissing(member.guild, { feature: "raid", permissions: [gate.action === GateAction.BAN ? PermissionFlagsBits.BanMembers : PermissionFlagsBits.KickMembers], logger });
      }
    }
    record(member.guild.id, RaidEvent.FLAGGED, { userId: member.id, detail: { ...detail, action: gate.action === GateAction.ALERT ? "alerted" : "failed" } });
    await alert(member.guild, `⚠️ **New account joined:** <@${member.id}> (${member.user.tag ?? member.user.username})`, [
      tooNew
        ? `Account created <t:${Math.floor(member.user.createdTimestamp / 1000)}:R>, under the ${gate.minAgeDays}-day minimum.`
        : "The account has no profile picture.",
      gate.action === GateAction.ALERT ? "Alert only: they were not removed." : "They couldn't be removed: their role is above the bot's, or the bot lacks the permission.",
    ]);
  }

  return {
    // Checks a new member. Returns true when the gate removed them (or is
    // removing them), so nothing else should greet them.
    async memberJoined(member) {
      const gate = normalizeJoinGate(guildSettings.get(member.guild.id, Setting.JOIN_GATE));
      await checkJoinRate(member, gate);
      if (!removedByGate(member.guild.id, member.id)) {
        await checkNewAccount(member, gate);
      }
      return removedByGate(member.guild.id, member.id);
    },

    // Whether the gate removed this member in the last few minutes.
    removedByGate,
  };
}
