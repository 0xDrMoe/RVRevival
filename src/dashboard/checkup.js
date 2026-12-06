// The Overview's "Server checkup": things that stop features working that
// staff can't easily see from Discord.
//   - invite permissions the bot's roles don't have (someone unticked them, or
//     edited the bot's role later);
//   - roles the bot is set to give (autoroles, role panels, rewards...) that
//     sit at or above the bot's highest role, so Discord refuses;
//   - channels a setting points at that no longer exist;
//   - per feature that's switched on, permissions the bot lacks server-wide or
//     in the channels it uses (permissions/featureNeeds.js), which every
//     dashboard page also shows next to its settings.
// Built from Discord's API answers, so the dashboard needs no bot process.

import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import { INVITE_PERMISSIONS } from "../guilds/invite.js";
import { apiPermissionReader } from "../permissions/apiPermissions.js";
import { evaluateNeeds, featureNeeds, givenRoles } from "../permissions/featureNeeds.js";
import { Setting } from "../settings/guildSettings.js";
import { SETTING_RULES } from "./settingsRules.js";

// Which dashboard page fixes a channel setting.
const CHANNEL_PAGES = {
  [Setting.LOGS_CHANNEL]: "logging",
  [Setting.MOD_LOG_CHANNEL]: "logging",
  [Setting.SERVER_LOG_CHANNEL]: "logging",
  [Setting.TICKET_LOG_CHANNEL]: "logging",
  [Setting.WELCOME_CHANNEL]: "welcome",
  [Setting.LEAVE_CHANNEL]: "welcome",
  [Setting.COUNTRY_CHANNEL]: "country",
  [Setting.WEEKLY_BOARD_CHANNEL]: "levels",
  [Setting.WEEKLY_REPORT_CHANNEL]: "logging",
};

const isId = (value) => typeof value === "string" && /^\d{17,20}$/.test(value);

// `guild` and `channels` as Discord's API gives them, `me` the bot's member
// (or null if Discord didn't say), `settings` the server's saved settings.
// `botId` is the bot's user ID, for an overwrite made for the bot itself.
export function serverCheckup({ guildId, guild, channels, me, settings, botId }) {
  const roles = new Map((guild.roles ?? []).map((role) => [role.id, role]));
  const myRoles = [guildId, ...(me?.roles ?? [])].map((id) => roles.get(id)).filter(Boolean);
  const permissions = myRoles.reduce((bits, role) => bits | BigInt(role.permissions ?? 0), 0n);
  const isAdmin = (permissions & PermissionFlagsBits.Administrator) === PermissionFlagsBits.Administrator;
  const missingBits = isAdmin ? 0n : BigInt(INVITE_PERMISSIONS) & ~permissions;
  const missingPermissions = me ? new PermissionsBitField(missingBits).toArray() : [];

  const top = Math.max(0, ...myRoles.filter((role) => role.id !== guildId).map((role) => role.position ?? 0));
  const seen = new Set();
  const rolesTooHigh = me
    ? givenRoles(settings).filter(({ roleId, use }) => {
        const role = roles.get(roleId);
        const key = `${roleId}:${use}`;
        if (!role || seen.has(key) || role.position < top) {
          return false;
        }
        seen.add(key);
        return true;
      }).map(({ roleId, use, page }) => ({ roleId, name: roles.get(roleId).name, use, page }))
    : [];

  const channelIds = new Set(channels.map((channel) => channel.id));
  const missingChannels = Object.entries(SETTING_RULES)
    .filter(([setting, rule]) => rule.kind === "channel" && isId(settings[setting]) && !channelIds.has(settings[setting]))
    .map(([setting, rule]) => ({ setting, label: rule.label, page: CHANNEL_PAGES[setting] ?? "logging" }));

  return {
    // Unknown when Discord didn't give the bot's member.
    checked: Boolean(me),
    missingPermissions,
    rolesTooHigh,
    missingChannels,
    features: featureProblems({ guildId, guild, channels, me, settings, botId }),
  };
}

// What each switched-on feature can't do for lack of a permission:
// [{ feature, channelId, missing, optional }] (see featureNeeds.js).
export function featureProblems({ guildId, guild, channels, me, settings, botId }) {
  const reader = apiPermissionReader({ guildId, guild, channels, me, botId });
  return reader ? evaluateNeeds(featureNeeds(settings), reader) : [];
}
