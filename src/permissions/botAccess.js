// The bot's side of the permission warnings (featureNeeds.js has the list):
//   - serverProblems(): what each switched-on feature can't do in a server, for
//     /checkup and the warning after a setup command;
//   - problemLines(): those problems as lines for a Discord message;
//   - reportMissingPermissions(): what a feature calls when it had to skip
//     something for lack of a permission. It notes it in the console and,
//     at most once a day per server, feature, channel and permission, posts a
//     warning in the server's logs channel, so staff find out instead of the
//     feature failing silently.

import { readFileSync } from "node:fs";
import { EmbedBuilder, PermissionFlagsBits, PermissionsBitField } from "discord.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { Setting } from "../settings/guildSettings.js";
import { evaluateNeeds, featureNeeds, givenRoles } from "./featureNeeds.js";

// Page and permission names come from the dashboard's language files, so
// Discord and the dashboard call things the same.
const dashboardStrings = new Map();
function dashboardTerm(language, key) {
  for (const code of [language, "en"]) {
    if (!dashboardStrings.has(code)) {
      try {
        dashboardStrings.set(code, JSON.parse(readFileSync(new URL(`../dashboard/public/locales/${code}.json`, import.meta.url), "utf8")));
      } catch {
        dashboardStrings.set(code, {});
      }
    }
    const text = dashboardStrings.get(code)[key];
    if (typeof text === "string") {
      return text;
    }
  }
  return null;
}

// "ManageRoles" -> "Manage Roles", in `language` when it has a name for it.
export const permissionName = (language, name) => dashboardTerm(language, `permBit_${name}`) ?? name.replace(/([a-z])([A-Z])/g, "$1 $2");

// A feature's name: its dashboard page's.
export const featureName = (language, feature) =>
  dashboardTerm(language, feature === "tempVoice" ? "permFeature_tempVoice" : `page_${feature}`) ?? feature;

// Names for bits or names: ["SendMessages", ...].
export function permissionNames(permissions) {
  if (Array.isArray(permissions) && permissions.every((entry) => typeof entry === "string")) {
    return permissions;
  }
  try {
    return new PermissionsBitField(permissions).toArray();
  } catch {
    return [];
  }
}

// { server(), channel(id) } from the bot's cached member, or null without one.
export function botPermissionReader(guild) {
  const me = guild?.members?.me;
  if (!me?.permissions) {
    return null;
  }
  return {
    server: () => me.permissions.bitfield,
    channel: (id) => {
      const channel = guild.channels?.cache?.get(id);
      if (!channel || typeof channel.permissionsFor !== "function") {
        return null;
      }
      return channel.permissionsFor(me)?.bitfield ?? null;
    },
  };
}

// { checked, features: [{ feature, channelId, missing, optional }],
//   rolesTooHigh: [{ roleId, use, page }] } for a server.
export function serverProblems(guild, guildSettings) {
  const reader = botPermissionReader(guild);
  if (!reader) {
    return { checked: false, features: [], rolesTooHigh: [] };
  }
  const settings = guildSettings.all(guild.id);
  const me = guild.members.me;
  const top = me.roles?.highest?.position ?? 0;
  const isAdmin = (reader.server() & PermissionFlagsBits.Administrator) === PermissionFlagsBits.Administrator;
  const seen = new Set();
  const rolesTooHigh = givenRoles(settings).filter(({ roleId, use }) => {
    const role = guild.roles?.cache?.get(roleId);
    const key = `${roleId}:${use}`;
    // Administrator doesn't get around Discord's role order.
    if (!role || role.managed || seen.has(key) || role.position < top) {
      return false;
    }
    seen.add(key);
    return true;
  });
  return { checked: true, isAdmin, features: evaluateNeeds(featureNeeds(settings), reader), rolesTooHigh };
}

// Keys to compare two serverProblems() answers by: "feature:channel:permission".
export function problemKeys(problems) {
  return new Set([
    ...problems.features.filter((problem) => !problem.optional).flatMap((problem) => problem.missing.map((name) => `${problem.feature}:${problem.channelId ?? ""}:${name}`)),
    ...problems.rolesTooHigh.map((role) => `role:${role.roleId}:${role.use}`),
  ]);
}

// What `after` has that `before` didn't (optional ones left out).
export function addedProblems(before, after) {
  const known = problemKeys(before);
  return {
    checked: after.checked,
    features: after.features
      .filter((problem) => !problem.optional)
      .map((problem) => ({ ...problem, missing: problem.missing.filter((name) => !known.has(`${problem.feature}:${problem.channelId ?? ""}:${name}`)) }))
      .filter((problem) => problem.missing.length > 0),
    rolesTooHigh: after.rolesTooHigh.filter((role) => !known.has(`role:${role.roleId}:${role.use}`)),
  };
}

const channelMention = (guild, channelId) => {
  const channel = guild?.channels?.cache?.get(channelId);
  return channel?.type === 4 ? `**${channel.name}**` : `<#${channelId}>`;
};

// One line per problem, for a Discord message.
export function problemLines(language, guild, problems) {
  const lines = [];
  for (const problem of problems.features) {
    const values = {
      feature: featureName(language, problem.feature),
      permissions: problem.missing.map((name) => permissionName(language, name)).join(", "),
      channel: problem.channelId ? channelMention(guild, problem.channelId) : "",
    };
    const key = problem.optional
      ? problem.channelId
        ? "checkupLineOptionalChannel"
        : "checkupLineOptionalServer"
      : problem.channelId
        ? "checkupLineChannel"
        : "checkupLineServer";
    lines.push(translate(language, key, values));
  }
  for (const role of problems.rolesTooHigh) {
    lines.push(translate(language, "checkupLineRole", { feature: featureName(language, role.page), role: `<@&${role.roleId}>` }));
  }
  return lines;
}

// --- Runtime reports -------------------------------------------------------------------

const REPORT_EVERY_MS = 24 * 60 * 60 * 1000;
let sink = null;
let sinkLanguage = null;
// "<guild>:<feature>:<channel>:<permissions>" -> last time reported
const reported = new Map();

// Where reports go besides the console (index.js: the logs channel).
// `post(guild, embed)`; null switches posting off (tests). `forcedLanguage`
// is BOT_LANGUAGE, else each server's own language is used.
// Where every skip is also kept, for the dashboard's Problems page
// (logs/botProblems.js): `note({ guildId, feature, channelId, permissions })`.
let recorder = null;
export function setPermissionReportRecorder(note) {
  recorder = typeof note === "function" ? note : null;
}

export function setPermissionReportSink(post, { forcedLanguage = null } = {}) {
  sink = typeof post === "function" ? post : null;
  sinkLanguage = forcedLanguage;
  reported.clear();
}

// A feature skipped something because the bot lacks `permissions` (names or
// bits) server-wide, or in `channel`. Never throws; returns whether staff
// were told this time (false while the same report is less than a day old).
export function reportMissingPermissions(guild, { feature, permissions, channel = null, logger = null, now = Date.now() }) {
  try {
    const names = permissionNames(permissions);
    if (!guild || !feature || names.length === 0) {
      return false;
    }
    try {
      recorder?.({ guildId: guild.id, feature, channelId: channel?.id ?? null, permissions: names });
    } catch (error) {
      logger?.debug?.("Couldn't save a missing-permission problem", { guildId: guild.id, error });
    }
    const key = `${guild.id}:${feature}:${channel?.id ?? ""}:${[...names].sort().join(",")}`;
    const last = reported.get(key);
    if (last !== undefined && now - last < REPORT_EVERY_MS) {
      return false;
    }
    reported.set(key, now);
    if (reported.size > 5000) {
      reported.delete(reported.keys().next().value);
    }
    logger?.debug?.("A feature was skipped because the bot lacks permissions", { guildId: guild.id, feature, channelId: channel?.id ?? null, permissions: names });
    if (sink) {
      const language = pickLanguage(guild.preferredLocale, sinkLanguage);
      const line = problemLines(language, guild, { features: [{ feature, channelId: channel?.id ?? null, missing: names, optional: false }], rolesTooHigh: [] })[0];
      const embed = new EmbedBuilder()
        .setColor(0xf59e0b)
        .setTitle(translate(language, "permissionReportTitle"))
        .setDescription(`${line}\n\n${translate(language, "permissionReportHelp")}`)
        .setTimestamp(now);
      Promise.resolve(sink(guild, embed)).catch((error) => logger?.debug?.("Couldn't post a missing-permission warning", { guildId: guild.id, error }));
    }
    return true;
  } catch (error) {
    logger?.debug?.("Couldn't report a missing permission", { error });
    return false;
  }
}

// The names of `permissions` the bot lacks in `channel` (or server-wide
// without one), or [] when it has them or can't tell.
export function missingFor(guild, permissions, channel = null) {
  const me = guild?.members?.me;
  if (!me) {
    return [];
  }
  try {
    const bits = channel ? channel.permissionsFor?.(me) : me.permissions;
    if (typeof bits?.has !== "function") {
      return [];
    }
    if (bits.has(PermissionFlagsBits.Administrator)) {
      return [];
    }
    const wanted = permissions.map((permission) => (typeof permission === "string" ? PermissionFlagsBits[permission] : permission)).filter((bit) => typeof bit === "bigint");
    return permissionNames(wanted.filter((bit) => !bits.has(bit)).reduce((all, bit) => all | bit, 0n));
  } catch {
    return [];
  }
}

// The settings a report goes to when there's no route for it.
export const REPORT_SETTINGS = [Setting.LOGS_CHANNEL, Setting.MOD_LOG_CHANNEL];

// reportMissingPermissions() for whichever of `permissions` the bot lacks in
// `channel` (server-wide without one). When it can't tell which, `permissions`
// are reported as given. Returns whether staff were told.
// When it has them all, nothing is reported: the failure had another cause
// (a role above the bot's, Discord being down) and the caller's own log says so.
export function reportIfMissing(guild, { feature, permissions, channel = null, logger = null }) {
  const missing = missingFor(guild, permissions, channel);
  return missing.length > 0 ? reportMissingPermissions(guild, { feature, permissions: missing, channel, logger }) : false;
}
