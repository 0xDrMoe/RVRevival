// Reads everything /serveraudit looks at from a server into plain data
// (audit/serverAudit.js checks it). Read-only: every Discord call here is a
// fetch, and nothing in the server or in Rabble's settings is changed.
//
// What Rabble isn't allowed to read (invites and AutoMod rules need Manage
// Server, webhooks Manage Webhooks) comes back as null, and the audit says so.

import { PermissionFlagsBits, UserFlags } from "discord.js";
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

const values = (collection) => (collection ? [...collection.values()] : []);
const bits = (permissions) => BigInt(permissions?.bitfield ?? 0n);

// Options: guildSettings, memberLoader (guilds/memberCache.js)
export async function collectSnapshot(guild, { guildSettings, memberLoader }) {
  const me = guild.members.me;
  const settings = guildSettings.all(guild.id) ?? {};
  // The whole member list, for who holds each role. Without it, counts are left out.
  const membersKnown = memberLoader ? await memberLoader.loadAll(guild, { timeMs: 30_000 }).catch(() => false) : false;
  const members = values(guild.members.cache);

  const memberCounts = new Map();
  if (membersKnown) {
    for (const member of members) {
      for (const roleId of member.roles.cache.keys()) {
        memberCounts.set(roleId, (memberCounts.get(roleId) ?? 0) + 1);
      }
    }
  }

  const roles = values(guild.roles.cache).map((role) => ({
    id: role.id,
    name: role.name,
    position: role.position,
    permissions: bits(role.permissions),
    managed: Boolean(role.managed),
    mentionable: Boolean(role.mentionable),
    members: !membersKnown ? null : role.id === guild.id ? guild.memberCount : (memberCounts.get(role.id) ?? 0),
  }));

  const channels = values(guild.channels.cache)
    .filter((channel) => !channel.isThread?.())
    .map((channel) => ({
      id: channel.id,
      name: channel.name,
      type: channel.type,
      parentId: channel.parentId ?? null,
      synced: channel.parentId ? (channel.permissionsLocked ?? null) : null,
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
    }));
  const admins = membersKnown
    ? members
        .filter((member) => !member.user?.bot && member.id !== guild.ownerId && member.permissions?.has?.(PermissionFlagsBits.Administrator))
        .map((member) => ({ id: member.id, name: member.user.username }))
    : null;

  const [webhooks, invites, autoModRules, onboarding] = await Promise.all([
    optional(() => guild.fetchWebhooks()),
    optional(() => guild.invites.fetch({ cache: false })),
    optional(() => guild.autoModerationRules.fetch({ cache: false })),
    optional(() => guild.fetchOnboarding()),
  ]);

  return {
    takenAt: Date.now(),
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
      })),
    autoModRules: autoModRules && values(autoModRules).map((rule) => ({ name: rule.name, enabled: Boolean(rule.enabled), triggerType: rule.triggerType })),
    onboarding: onboarding && { enabled: Boolean(onboarding.enabled) },
    rabble: {
      settings,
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
