// Who may moderate whom. Each check returns a translation key explaining the
// refusal, or undefined when the action is allowed.

import { PermissionFlagsBits } from "discord.js";
import { Setting } from "../settings/guildSettings.js";

// A server may name up to this many staff roles, and this many mod roles.
export const MAX_TEAM_ROLES = 5;

// A saved staff or mod roles setting as a list of role IDs. Versions before
// 3.17.0 saved a single role ID, which reads as a list of one.
export function teamRoleList(value) {
  const list = Array.isArray(value) ? value : value === null || value === undefined ? [] : [value];
  return [...new Set(list.filter((id) => typeof id === "string" && id !== ""))].slice(0, MAX_TEAM_ROLES);
}

// The staff roles from /settings: members with any of them may use /country-staff.
export function staffRoleIds(guildSettings, guildId) {
  return teamRoleList(guildSettings?.get(guildId, Setting.STAFF_ROLES));
}

// The roles that may use every moderation command: the mod roles from
// /settings, or the staff roles if no mod role is set. Once a permission setup
// was chosen on the dashboard, the staff roles are only for country changes.
export function moderatorRoleIds(guildSettings, guildId) {
  const modRoles = teamRoleList(guildSettings?.get(guildId, Setting.MOD_ROLES));
  if (modRoles.length > 0 || guildSettings?.get(guildId, Setting.PERMISSION_PRESET)) {
    return modRoles;
  }
  return staffRoleIds(guildSettings, guildId);
}

// Whether a member (or a role cache) holds any of the roles in `roleIds`.
export function holdsAnyRole(member, roleIds) {
  const cache = member?.roles?.cache ?? member;
  return roleIds.some((id) => Boolean(cache?.has?.(id)));
}

// Members with the Discord permission, or with any moderator role, may use a
// moderation command.
export function isModerator(interaction, permission, guildSettings) {
  if (interaction.memberPermissions?.has(permission)) {
    return true;
  }
  return holdsAnyRole(interaction.member, moderatorRoleIds(guildSettings, interaction.guildId));
}

const topPosition = (member) => member?.roles?.highest?.position ?? 0;

// Checks a moderator acting on a member of the server:
// - nobody can act on themselves, the bot or the server owner;
// - the moderator's top role must be above the member's (the owner can act on anyone);
// - the bot's top role must be above the member's, or Discord refuses;
// - Discord never lets anyone time out an administrator.
//
// `moderator`, `target` and `bot` are GuildMembers. Leave out `bot` when the
// bot's own role doesn't matter (a warning); `botId` still stops acting on it.
export function hierarchyProblem({ moderator, target, bot, botId = bot?.id, ownerId, forTimeout = false }) {
  if (target.id === moderator.id) {
    return "modSelf";
  }
  if (target.id === botId) {
    return "modBot";
  }
  if (target.id === ownerId) {
    return "modOwner";
  }
  if (moderator.id !== ownerId && topPosition(moderator) <= topPosition(target)) {
    return "modTargetHigher";
  }
  if (bot && topPosition(bot) <= topPosition(target)) {
    return "modBotLower";
  }
  if (forTimeout && target.permissions?.has(PermissionFlagsBits.Administrator)) {
    return "modTimeoutAdmin";
  }
  return undefined;
}

// Checks a moderator acting on someone who isn't in the server (ban or unban by ID).
export function outsiderProblem({ moderator, userId, botId }) {
  if (userId === moderator.id) {
    return "modSelf";
  }
  if (userId === botId) {
    return "modBot";
  }
  return undefined;
}
