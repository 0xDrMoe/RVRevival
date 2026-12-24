// Reads everything /serveraudit looks at from a server into plain data
// (audit/serverAudit.js checks it). Read-only: every Discord call here is a
// fetch, and nothing in the server or in Rabble's settings is changed.
//
// What Rabble isn't allowed to read (invites and AutoMod rules need Manage
// Server, webhooks Manage Webhooks) comes back as null, and the audit says so.

import { AuditLogEvent, PermissionFlagsBits, SnowflakeUtil, UserFlags } from "discord.js";
import { featuresOn } from "../dashboard/developer.js";
import { serverProblems } from "../permissions/botAccess.js";

const ID = /\d{17,20}/g;

// A fetch that may be refused: its answer, or null.
async function optional(read) {
  try {
    return await read();
  } catch {
    return null;
  }
}

const DAY = 24 * 60 * 60 * 1000;
// Any of these makes a member staff for the roster.
const STAFF_BITS =
  PermissionFlagsBits.Administrator |
  PermissionFlagsBits.ManageGuild |
  PermissionFlagsBits.ManageRoles |
  PermissionFlagsBits.ManageChannels |
  PermissionFlagsBits.ManageWebhooks |
  PermissionFlagsBits.BanMembers |
  PermissionFlagsBits.KickMembers |
  PermissionFlagsBits.ModerateMembers |
  PermissionFlagsBits.ManageMessages |
  PermissionFlagsBits.MentionEveryone |
  PermissionFlagsBits.ManageNicknames |
  PermissionFlagsBits.ManageThreads |
  PermissionFlagsBits.ViewAuditLog;

// When a message ID was made, or null.
function messageTime(id) {
  try {
    return id ? Number(SnowflakeUtil.timestampFrom(id)) : null;
  } catch {
    return null;
  }
}

const roleKind = (role) => (role.tags?.botId ? "bot" : role.tags?.premiumSubscriberRole ? "booster" : role.managed ? "integration" : "");

const values = (collection) => (collection ? [...collection.values()] : []);
// A Date or a time in milliseconds as milliseconds, or null.
const time = (value) => {
  const ms = value instanceof Date ? value.getTime() : typeof value === "number" ? value : null;
  return Number.isFinite(ms) ? ms : null;
};
const bits = (permissions) => BigInt(permissions?.bitfield ?? 0n);

// Options: guildSettings, memberLoader (guilds/memberCache.js)
export async function collectSnapshot(guild, { guildSettings, memberLoader }) {
  const me = guild.members.me;
  const settings = guildSettings.all(guild.id) ?? {};
  // The whole member list, for who holds each role. Without it, counts are left out.
  const membersKnown = memberLoader ? await memberLoader.loadAll(guild, { timeMs: 30_000 }).catch(() => false) : false;
  const members = values(guild.members.cache);

  let memberCounts = new Map();
  // How many of a role's holders are staff themselves (the owner, or anyone with a staff permission).
  const staffCounts = new Map();
  if (membersKnown) {
    for (const member of members) {
      const isStaff = member.id === guild.ownerId || (bits(member.permissions) & STAFF_BITS) !== 0n;
      for (const roleId of member.roles.cache.keys()) {
        memberCounts.set(roleId, (memberCounts.get(roleId) ?? 0) + 1);
        if (isStaff) {
          staffCounts.set(roleId, (staffCounts.get(roleId) ?? 0) + 1);
        }
      }
    }
  } else {
    // Discord's own count per role: one request, and no member list needed.
    // It says how many hold a role, not who, so the roster stays unknown.
    const counted = await optional(() => guild.roles.fetchMemberCounts());
    memberCounts = counted ? new Map([...counted].map(([roleId, held]) => [roleId, Number(held) || 0])) : null;
  }
  const roleCountsKnown = memberCounts !== null;

  const roles = values(guild.roles.cache).map((role) => ({
    id: role.id,
    name: role.name,
    position: role.position,
    permissions: bits(role.permissions),
    managed: Boolean(role.managed),
    mentionable: Boolean(role.mentionable),
    hoist: Boolean(role.hoist),
    kind: roleKind(role),
    members: !roleCountsKnown ? null : role.id === guild.id ? (guild.memberCount ?? 0) : (memberCounts.get(role.id) ?? 0),
    // null without the member list: Discord's own counts don't say who holds a role.
    staffMembers: membersKnown ? (staffCounts.get(role.id) ?? 0) : null,
  }));

  const channels = values(guild.channels.cache)
    .filter((channel) => !channel.isThread?.())
    .map((channel) => ({
      id: channel.id,
      name: channel.name,
      type: channel.type,
      parentId: channel.parentId ?? null,
      synced: channel.parentId ? (channel.permissionsLocked ?? null) : null,
      position: channel.rawPosition ?? channel.position ?? 0,
      nsfw: Boolean(channel.nsfw),
      slowmode: channel.rateLimitPerUser ?? 0,
      lastMessageAt: messageTime(channel.lastMessageId),
      botCanView: optionalSync(() => (me && typeof channel.permissionsFor === "function" ? Boolean(channel.permissionsFor(me)?.has(PermissionFlagsBits.ViewChannel)) : null)),
      overwrites: values(channel.permissionOverwrites?.cache).map((overwrite) => ({
        id: overwrite.id,
        type: overwrite.type === 1 ? "member" : "role",
        allow: bits(overwrite.allow),
        deny: bits(overwrite.deny),
      })),
    }));

  // Bots are listed even without the whole member list: they're few, and cached.
  const bots = members
    .filter((member) => member.user?.bot)
    .map((member) => ({
      id: member.id,
      name: member.user.username,
      permissions: bits(member.permissions),
      verified: Boolean(member.user.flags?.has?.(UserFlags.VerifiedBot)),
      joinedAt: member.joinedTimestamp ?? null,
    }));
  // Everyone who can moderate or change the server, strongest first.
  const staff = membersKnown
    ? members
        .filter((member) => !member.user?.bot && (member.id === guild.ownerId || (bits(member.permissions) & STAFF_BITS) !== 0n))
        .map((member) => ({
          id: member.id,
          name: member.user.username,
          owner: member.id === guild.ownerId,
          permissions: bits(member.permissions),
          topRole: member.roles?.highest && member.roles.highest.id !== guild.id ? member.roles.highest.name : null,
          position: member.roles?.highest?.position ?? 0,
          joinedAt: member.joinedTimestamp ?? null,
        }))
        .sort((a, b) => Number(b.owner) - Number(a.owner) || b.position - a.position)
    : null;
  const people = members.filter((member) => !member.user?.bot);
  const takenAt = Date.now();
  const memberStats = membersKnown
    ? {
        humans: people.length,
        bots: members.length - people.length,
        noRoles: people.filter((member) => (member.roles?.cache?.size ?? 0) <= 1).length,
        pending: people.filter((member) => member.pending === true).length,
        newAccounts: people.filter((member) => typeof member.user?.createdTimestamp === "number" && takenAt - member.user.createdTimestamp < 7 * DAY).length,
        timedOut: people.filter((member) => (member.communicationDisabledUntilTimestamp ?? 0) > takenAt).length,
      }
    : null;
  const admins = membersKnown
    ? members
        .filter((member) => !member.user?.bot && member.id !== guild.ownerId && member.permissions?.has?.(PermissionFlagsBits.Administrator))
        .map((member) => ({ id: member.id, name: member.user.username }))
    : null;

  const [webhooks, invites, autoModRules, onboarding, auditLog] = await Promise.all([
    optional(() => guild.fetchWebhooks()),
    optional(() => guild.invites.fetch({ cache: false })),
    optional(() => guild.autoModerationRules.fetch({ cache: false })),
    optional(() => guild.fetchOnboarding()),
    optional(() => guild.fetchAuditLogs({ limit: 100 })),
  ]);

  return {
    takenAt,
    guild: {
      id: guild.id,
      name: guild.name,
      ownerId: guild.ownerId,
      memberCount: guild.memberCount ?? 0,
      verificationLevel: guild.verificationLevel,
      explicitContentFilter: guild.explicitContentFilter,
      mfaLevel: guild.mfaLevel,
      defaultMessageNotifications: guild.defaultMessageNotifications,
      features: [...(guild.features ?? [])],
      vanityCode: guild.vanityURLCode ?? null,
      rulesChannelId: guild.rulesChannelId ?? null,
      publicUpdatesChannelId: guild.publicUpdatesChannelId ?? null,
      safetyAlertsChannelId: guild.safetyAlertsChannelId ?? null,
      widgetEnabled: typeof guild.widgetEnabled === "boolean" ? guild.widgetEnabled : null,
      createdAt: guild.createdTimestamp ?? null,
      boostTier: guild.premiumTier ?? 0,
      boosts: guild.premiumSubscriptionCount ?? 0,
      locale: guild.preferredLocale ?? null,
    },
    // Whether each role's member count is known (from the member list, or from Discord's counts).
    roleCountsKnown,
    // What Discord's own safety systems have flagged or paused, as times (or null).
    incidents: {
      raidDetectedAt: time(guild.incidentsData?.raidDetectedAt),
      dmSpamDetectedAt: time(guild.incidentsData?.dmSpamDetectedAt),
      dmsDisabledUntil: time(guild.incidentsData?.dmsDisabledUntil),
      invitesDisabledUntil: time(guild.incidentsData?.invitesDisabledUntil),
    },
    roles,
    channels,
    bot: {
      id: me?.id ?? guild.client?.user?.id ?? null,
      highestPosition: me?.roles?.highest?.position ?? 0,
      permissions: bits(me?.permissions),
    },
    bots,
    admins,
    staff,
    memberStats,
    memberIds: membersKnown ? new Set(members.map((member) => member.id)) : null,
    webhooks:
      webhooks &&
      values(webhooks).map((webhook) => ({
        id: webhook.id,
        name: webhook.name,
        channelId: webhook.channelId,
        type: webhook.type,
        ownerId: webhook.owner?.id ?? null,
        ownerName: webhook.owner?.username ?? null,
        ownerIsBot: Boolean(webhook.owner?.bot) || Boolean(webhook.applicationId),
      })),
    invites:
      invites &&
      values(invites).map((invite) => ({
        code: invite.code,
        maxAge: invite.maxAge ?? 0,
        maxUses: invite.maxUses ?? 0,
        uses: invite.uses ?? 0,
        inviterId: invite.inviterId ?? invite.inviter?.id ?? null,
        inviterName: invite.inviter?.username ?? null,
        channelId: invite.channelId ?? null,
        createdAt: invite.createdTimestamp ?? null,
        // The roles a person gets by joining through it.
        roles: values(invite.roles)
          .filter(Boolean)
          .map((role) => ({ id: role.id, name: role.name ?? null })),
      })),
    autoModRules: autoModRules && values(autoModRules).map((rule) => ({ name: rule.name, enabled: Boolean(rule.enabled), triggerType: rule.triggerType })),
    onboarding: onboarding && { enabled: Boolean(onboarding.enabled) },
    // The last 100 audit-log entries, newest first; null without View Audit Log.
    auditLog:
      auditLog &&
      values(auditLog.entries).map((entry) => ({
        action: AuditLogEvent[entry.action] ?? String(entry.action),
        executorId: entry.executorId ?? entry.executor?.id ?? null,
        executorName: entry.executor?.username ?? null,
        targetId: entry.targetId ?? null,
        targetName: entry.target?.name ?? entry.target?.username ?? entry.target?.user?.username ?? null,
        createdAt: entry.createdTimestamp ?? takenAt,
        permissionChange: (entry.changes ?? []).some((change) => change.key === "permissions"),
      })),
    rabble: {
      settings,
      // The features this server has switched on (the Developer page's list).
      featuresOn: optionalSync(() => featuresOn(settings)) ?? [],
      problems: optionalSync(() => serverProblems(guild, guildSettings)),
      // Every role ID that appears anywhere in the server's Rabble settings.
      usedRoleIds: new Set(JSON.stringify(settings).match(ID) ?? []),
    },
  };
}

function optionalSync(read) {
  try {
    return read();
  } catch {
    return null;
  }
}
