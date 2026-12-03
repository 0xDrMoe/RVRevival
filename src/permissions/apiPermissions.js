// The bot's permissions worked out from Discord's API answers (the guild with
// its roles, the channel list with permission_overwrites, the bot's member),
// the way Discord does it, for the dashboard, which has no bot process:
//   1. @everyone's permissions, plus every role the bot has;
//   2. Administrator means everything;
//   3. in a channel: @everyone's overwrite, then all of the bot's role
//      overwrites together, then an overwrite for the bot itself;
//   4. no View Channel there means nothing at all in that channel.
// Threads take their parent channel's permissions.

import { PermissionFlagsBits } from "discord.js";

const ALL = Object.values(PermissionFlagsBits).reduce((bits, bit) => bits | bit, 0n);
const ADMIN = PermissionFlagsBits.Administrator;
const VIEW = PermissionFlagsBits.ViewChannel;
const big = (value) => {
  try {
    return BigInt(value ?? 0);
  } catch {
    return 0n;
  }
};

// { server(), channel(id) } as featureNeeds' evaluateNeeds() reads them, or
// null when the bot's member isn't known (Discord didn't say).
export function apiPermissionReader({ guildId, guild, channels, me, botId = me?.user?.id }) {
  if (!me) {
    return null;
  }
  const roles = new Map((guild.roles ?? []).map((role) => [role.id, role]));
  const myRoleIds = new Set((me.roles ?? []).filter((id) => roles.has(id)));
  const base = [guildId, ...myRoleIds].reduce((bits, id) => bits | big(roles.get(id)?.permissions), 0n);
  const isAdmin = (base & ADMIN) === ADMIN;
  const byId = new Map((channels ?? []).map((channel) => [channel.id, channel]));

  function channel(id) {
    let target = byId.get(id);
    // Threads use their parent's overwrites.
    if (target && [10, 11, 12].includes(target.type) && target.parent_id) {
      target = byId.get(target.parent_id);
    }
    if (!target) {
      return null;
    }
    if (isAdmin) {
      return ALL;
    }
    let bits = base;
    const overwrites = Array.isArray(target.permission_overwrites) ? target.permission_overwrites : [];
    const everyone = overwrites.find((entry) => entry.id === guildId);
    if (everyone) {
      bits = (bits & ~big(everyone.deny)) | big(everyone.allow);
    }
    let allow = 0n;
    let deny = 0n;
    for (const entry of overwrites) {
      // type 0 = role, 1 = member.
      if (Number(entry.type) === 0 && entry.id !== guildId && myRoleIds.has(entry.id)) {
        allow |= big(entry.allow);
        deny |= big(entry.deny);
      }
    }
    bits = (bits & ~deny) | allow;
    const mine = botId ? overwrites.find((entry) => Number(entry.type) === 1 && entry.id === botId) : undefined;
    if (mine) {
      bits = (bits & ~big(mine.deny)) | big(mine.allow);
    }
    return (bits & VIEW) === VIEW ? bits : 0n;
  }

  return {
    isAdmin,
    server: () => (isAdmin ? ALL : base),
    channel,
    // The bot's highest role position (0 with only @everyone).
    topPosition: Math.max(0, ...[...myRoleIds].map((id) => roles.get(id)?.position ?? 0)),
  };
}
