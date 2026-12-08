// The checks behind /serveraudit (commands/serverAudit.js): a server's roles,
// permissions, channels, safety settings, invites, webhooks and Rabble's own
// setup, looked at for weak spots. Pure: it reads a snapshot
// (audit/snapshot.js) and changes nothing.
//
// auditServer(snapshot) -> { findings, passes, counts, score, grade, facts }
//   findings  [{ id, severity, area, title, detail, items, fix, repair }], worst first;
//             `repair` lists the operations that fix it automatically (audit/repairs.js)
//   passes    what was checked and found fine, as short lines
//   score     100 minus a weight per finding, never below 0

import { PermissionFlagsBits } from "discord.js";
import { featureName, permissionName } from "../permissions/botAccess.js";
import { Setting } from "../settings/guildSettings.js";
import { consistencyChecks } from "./consistencyChecks.js";
import { detailChecks } from "./detailChecks.js";
import { nodeChecks } from "./nodeChecks.js";

export const Severity = Object.freeze({ CRITICAL: "critical", HIGH: "high", MEDIUM: "medium", LOW: "low", INFO: "info" });
export const SEVERITIES = Object.values(Severity);
export const SEVERITY_WEIGHT = Object.freeze({ critical: 20, high: 8, medium: 3, low: 1, info: 0 });

export const Area = Object.freeze({
  ROLES: "Roles and permissions",
  CHANNELS: "Channels",
  SAFETY: "Safety settings",
  MEMBERS: "Staff and members",
  ACCESS: "Invites, webhooks, bots and recent changes",
  RABBLE: "Rabble setup",
});

// Permissions that can take a server over or empty it.
export const CRITICAL_PERMISSIONS = ["Administrator", "ManageGuild", "ManageRoles", "ManageChannels", "ManageWebhooks", "BanMembers", "KickMembers"];
// Permissions only staff should hold.
export const STAFF_PERMISSIONS = [
  "ModerateMembers",
  "ManageMessages",
  "MentionEveryone",
  "ManageNicknames",
  "ManageGuildExpressions",
  "ManageThreads",
  "ViewAuditLog",
  "ManageEvents",
  "MuteMembers",
  "DeafenMembers",
  "MoveMembers",
];
// What a channel's own permission settings shouldn't hand to ordinary members.
const OVERWRITE_PERMISSIONS = ["ManageChannels", "ManageRoles", "ManageWebhooks", "ManageMessages", "ManageThreads", "MentionEveryone"];
const MODERATING = ["KickMembers", "BanMembers", "ModerateMembers"];

const CATEGORY = 4;
const ROLE_LIMIT = 250;
const WEBHOOKS_PER_CHANNEL = 15;
// Channel names that sound like staff-only places, by word.
const STAFF_WORDS = new Set(["mod", "mods", "moderator", "moderators", "modlog", "modlogs", "admin", "admins", "staff", "log", "logs", "audit", "reports"]);

const bit = (name) => PermissionFlagsBits[name];
const has = (bits, name) => (bits & bit(name)) === bit(name);
const isAdmin = (bits) => has(bits, "Administrator");
const en = (name) => permissionName("en", name);
const names = (list) => list.map(en).join(", ");
const bitsOf = (list) => list.reduce((bits, name) => bits | bit(name), 0n);
// The permissions from `list` that `bits` holds; Administrator alone when it's there.
const held = (bits, list) => (isAdmin(bits) && list.includes("Administrator") ? ["Administrator"] : list.filter((name) => has(bits, name)));
const clean = (text) => String(text ?? "").replace(/[`*_~|\\\r\n]/g, "").trim() || "unnamed";
const roleLabel = (role) => `@${clean(role.name)}`;
const channelLabel = (channel) => (channel.type === CATEGORY ? `category ${clean(channel.name)}` : `#${clean(channel.name)}`);
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

// Whether @everyone has `name` in `channel`: its own setting for @everyone, else the role's.
export function everyoneCan(channel, everyone, name) {
  const own = channel.overwrites.find((overwrite) => overwrite.id === everyone.id);
  if (own && has(own.deny, name)) {
    return false;
  }
  if (own && has(own.allow, name)) {
    return true;
  }
  return has(everyone.permissions, name) || isAdmin(everyone.permissions);
}

export const everyoneCanView = (channel, everyone) => everyoneCan(channel, everyone, "ViewChannel");

// Shared with detailChecks.js and inventory.js.
export const helpers = { PermissionFlagsBits, bit, has, isAdmin, en, names, held, clean, roleLabel, channelLabel, plural, percent, everyoneCan, CRITICAL_PERMISSIONS, STAFF_PERMISSIONS };

const soundsLikeStaff = (name) =>
  String(name ?? "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .some((word) => STAFF_WORDS.has(word));

// The channels Rabble posts staff-only things in.
function rabbleStaffChannels(settings) {
  const routes = settings[Setting.LOG_ROUTES] && typeof settings[Setting.LOG_ROUTES] === "object" ? Object.values(settings[Setting.LOG_ROUTES]) : [];
  return new Set(
    [
      settings[Setting.LOGS_CHANNEL],
      settings[Setting.MOD_LOG_CHANNEL],
      settings[Setting.SERVER_LOG_CHANNEL],
      settings[Setting.TICKET_LOG_CHANNEL],
      settings[Setting.WEEKLY_REPORT_CHANNEL],
      settings[Setting.APPEALS]?.channelId,
      ...routes,
    ].filter((id) => typeof id === "string"),
  );
}

export function scoreOf(findings) {
  return Math.max(0, 100 - findings.reduce((sum, finding) => sum + (SEVERITY_WEIGHT[finding.severity] ?? 0), 0));
}

export const gradeOf = (score) => (score >= 90 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : score >= 40 ? "D" : "F");

export function auditServer(snapshot) {
  const findings = [];
  const passes = [];
  // `repair`: operations that fix it (audit/repairs.js); none = fixed by hand.
  const add = (severity, area, id, title, detail, fix, items = [], repair = []) => findings.push({ id, severity, area, title, detail, fix, items, repair });
  const pass = (line) => passes.push(line);

  const { guild, roles, channels, bot } = snapshot;
  const settings = snapshot.rabble?.settings ?? {};
  const everyone = roles.find((role) => role.id === guild.id) ?? { id: guild.id, name: "everyone", position: 0, permissions: 0n, managed: false, members: guild.memberCount };
  const others = roles.filter((role) => role.id !== guild.id);
  const human = others.filter((role) => !role.managed);
  const total = guild.memberCount ?? 0;
  const elevated = (role) => held(role.permissions, [...CRITICAL_PERMISSIONS, ...STAFF_PERMISSIONS]).length > 0;
  const byPosition = (a, b) => b.position - a.position;
  const roleById = new Map(roles.map((role) => [role.id, role]));
  const channelById = new Map(channels.map((channel) => [channel.id, channel]));
  const unavailable = (what, permission) =>
    add(Severity.INFO, Area.ACCESS, `unchecked-${what}`, `Couldn't check ${what}`, `Rabble lacks ${en(permission)} in this server, so ${what} were not read.`, `Give Rabble's role ${en(permission)} and run the audit again.`);

  // --- Roles and permissions ---------------------------------------------------------

  const everyoneCritical = held(everyone.permissions, CRITICAL_PERMISSIONS);
  const everyoneStaff = isAdmin(everyone.permissions) ? [] : held(everyone.permissions, STAFF_PERMISSIONS);
  if (everyoneCritical.length > 0) {
    add(
      Severity.CRITICAL,
      Area.ROLES,
      "everyone-critical",
      "@everyone has server-control permissions",
      `Every member, including someone who joined a minute ago, has: ${names(everyoneCritical)}.`,
      "Server Settings > Roles > @everyone: switch these off. Give them only to staff roles.",
      [],
      [{ op: "roleRemove", roleId: guild.id, remove: bitsOf(everyoneCritical) }],
    );
  }
  if (everyoneStaff.length > 0) {
    add(
      Severity.HIGH,
      Area.ROLES,
      "everyone-staff",
      "@everyone has staff permissions",
      `Every member has: ${names(everyoneStaff)}.${everyoneStaff.includes("MentionEveryone") ? " Anyone can ping @everyone and @here." : ""}`,
      "Server Settings > Roles > @everyone: switch these off and keep them on staff roles.",
      [],
      [{ op: "roleRemove", roleId: guild.id, remove: bitsOf(everyoneStaff) }],
    );
  }
  if (everyoneCritical.length === 0 && everyoneStaff.length === 0) {
    pass("@everyone has no staff or server-control permissions.");
  }

  const adminRoles = human.filter((role) => isAdmin(role.permissions)).sort(byPosition);
  const admins = snapshot.admins;
  if (adminRoles.length > 3 || (admins && admins.length > 5)) {
    add(
      Severity.MEDIUM,
      Area.ROLES,
      "admin-spread",
      "Administrator is spread widely",
      `${plural(adminRoles.length, "role")} give Administrator${admins ? `, held by ${plural(admins.length, "person", "people")} besides the owner` : ""}. Each one can do anything, and one stolen account is enough to wreck the server.`,
      "Keep Administrator to the owner and one or two trusted people. Give everyone else a role with only the permissions the job needs.",
      [...adminRoles.map((role) => `${roleLabel(role)}${role.members === null ? "" : ` (${plural(role.members, "member")})`}`), ...(admins ?? []).map((member) => `${clean(member.name)} (${member.id})`)],
    );
  } else {
    pass(`Administrator is limited: ${plural(adminRoles.length, "role")}${admins ? `, ${plural(admins.length, "person", "people")} besides the owner` : ""}.`);
  }

  const wideCritical = [];
  const wideStaff = [];
  for (const role of human) {
    if (role.members === null || total === 0) {
      continue;
    }
    const critical = held(role.permissions, CRITICAL_PERMISSIONS);
    const staff = held(role.permissions, STAFF_PERMISSIONS);
    if (critical.length > 0 && role.members >= Math.max(5, Math.min(25, Math.ceil(total * 0.1)))) {
      wideCritical.push(`${roleLabel(role)}: ${plural(role.members, "member")} (${percent(role.members, total)}%) with ${names(critical)}`);
    } else if (critical.length === 0 && staff.length > 0 && role.members >= Math.max(10, Math.ceil(total * 0.25))) {
      wideStaff.push(`${roleLabel(role)}: ${plural(role.members, "member")} (${percent(role.members, total)}%) with ${names(staff)}`);
    }
  }
  if (wideCritical.length > 0) {
    add(Severity.HIGH, Area.ROLES, "wide-critical", "Server-control permissions on widely held roles", "These roles are held by many members and can kick, ban, or change roles, channels or the server.", "Move these permissions to a small staff role, or take the role away from members who aren't staff.", wideCritical);
  }
  if (wideStaff.length > 0) {
    add(Severity.MEDIUM, Area.ROLES, "wide-staff", "Staff permissions on widely held roles", "A large share of members hold these staff permissions.", "Check these are meant for everyone who has the role. If not, move them to a staff role.", wideStaff);
  }
  if (wideCritical.length === 0 && wideStaff.length === 0 && human.some((role) => role.members !== null)) {
    pass("No widely held role carries staff or server-control permissions.");
  }

  // Manage Roles lets its holder give out any role below their own.
  const escalation = [];
  let escalationToAdmin = false;
  for (const role of human) {
    if (isAdmin(role.permissions) || !has(role.permissions, "ManageRoles")) {
      continue;
    }
    const below = others.filter((other) => other.position < role.position && !other.managed);
    const adminBelow = below.filter((other) => isAdmin(other.permissions));
    const strongerBelow = below.filter((other) => !isAdmin(other.permissions) && held(other.permissions, CRITICAL_PERMISSIONS).some((name) => !has(role.permissions, name)));
    if (adminBelow.length > 0) {
      escalationToAdmin = true;
      escalation.push(`${roleLabel(role)} can give out ${adminBelow.map(roleLabel).join(", ")} (Administrator)`);
    } else if (strongerBelow.length > 0) {
      escalation.push(`${roleLabel(role)} can give out ${strongerBelow.map(roleLabel).join(", ")} (more permissions than it has itself)`);
    }
  }
  if (escalation.length > 0) {
    add(
      escalationToAdmin ? Severity.HIGH : Severity.MEDIUM,
      Area.ROLES,
      "role-escalation",
      "Roles that can promote themselves",
      "A role with Manage Roles can give any role below it, to anyone, including its own holders. These sit above roles stronger than themselves.",
      "Drag the stronger roles above these in Server Settings > Roles, or remove Manage Roles from the weaker role.",
      escalation,
    );
  } else {
    pass("No role with Manage Roles sits above a stronger role.");
  }

  const modsAboveAdmins = [];
  if (adminRoles.length > 0) {
    const lowestAdmin = adminRoles.at(-1);
    for (const role of human.filter((other) => !isAdmin(other.permissions) && held(other.permissions, MODERATING).length > 0 && other.position > lowestAdmin.position).sort(byPosition)) {
      modsAboveAdmins.push(`${roleLabel(role)} sits above ${roleLabel(lowestAdmin)}`);
    }
  }
  if (modsAboveAdmins.length > 0) {
    add(
      Severity.MEDIUM,
      Area.ROLES,
      "mods-above-admins",
      "Moderator roles sit above an Administrator role",
      "Discord's role order beats Administrator: an admin can't kick, ban, time out or change the roles of someone whose top role is higher than theirs.",
      "Put every Administrator role above the moderator roles.",
      modsAboveAdmins,
    );
  }

  const staffRoles = human.filter(elevated);
  if (staffRoles.length > 0) {
    const topStaff = Math.max(...staffRoles.map((role) => role.position));
    const untouchable = human.filter((role) => !elevated(role) && role.position > topStaff && role.members !== 0).sort(byPosition);
    if (untouchable.length > 0) {
      add(
        Severity.MEDIUM,
        Area.ROLES,
        "roles-above-staff",
        "Ordinary roles sit above every staff role",
        "Members whose top role is one of these can't be kicked, banned, timed out or renamed by any staff member, only by the owner.",
        "Drag staff roles above them in Server Settings > Roles.",
        untouchable.map((role) => `${roleLabel(role)}${role.members === null ? "" : ` (${plural(role.members, "member")})`}`),
      );
    } else if (modsAboveAdmins.length === 0) {
      pass("Staff roles sit above ordinary roles, and Administrator roles above moderator roles.");
    }
  }

  const empty = human.filter((role) => role.members === 0 && !snapshot.rabble?.usedRoleIds?.has(role.id)).sort(byPosition);
  if (empty.length > 0) {
    const risky = empty.filter(elevated);
    add(
      Severity.LOW,
      Area.ROLES,
      "empty-roles",
      `${plural(empty.length, "role")} with no members`,
      `Unused roles make the list harder to check.${risky.length > 0 ? ` ${plural(risky.length, "one", "ones")} of them still carry staff permissions and would hand them to whoever gets the role.` : ""}`,
      "Delete the ones nothing uses (check other bots and Onboarding first), or strip their permissions.",
      empty.map((role) => `${roleLabel(role)}${elevated(role) ? ` (has ${names(held(role.permissions, [...CRITICAL_PERMISSIONS, ...STAFF_PERMISSIONS]))})` : ""}`),
      // The fix clears the permissions of the empty roles that have staff ones; it deletes nothing.
      risky.map((role) => ({ op: "roleRemove", roleId: role.id, remove: role.permissions, safe: true })),
    );
  } else if (human.some((role) => role.members !== null)) {
    pass("Every role has at least one member or is used by Rabble.");
  }

  const byName = new Map();
  for (const role of human) {
    const key = clean(role.name).toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), role]);
  }
  const duplicates = [...byName.values()].filter((group) => group.length > 1);
  if (duplicates.length > 0) {
    add(
      Severity.LOW,
      Area.ROLES,
      "duplicate-roles",
      `${plural(duplicates.length, "role name")} used more than once`,
      "Two roles with the same name are easy to mix up when giving a role or setting a channel's permissions.",
      "Rename or merge them.",
      duplicates.map((group) => `${roleLabel(group[0])} x${group.length}${new Set(group.map((role) => String(role.permissions))).size > 1 ? " (different permissions)" : ""}`),
    );
  }

  const pingable = human.filter((role) => role.mentionable && role.members !== null && role.members >= Math.max(25, Math.ceil(total * 0.1))).sort(byPosition);
  if (pingable.length > 0) {
    add(
      Severity.MEDIUM,
      Area.ROLES,
      "pingable-roles",
      "Large roles anyone can ping",
      "\"Allow anyone to @mention this role\" is on, so any member can notify everyone who has it.",
      "Switch it off in the role's settings. Staff with Mention Everyone can still ping it.",
      pingable.map((role) => `${roleLabel(role)} (${plural(role.members, "member")})`),
      pingable.map((role) => ({ op: "roleMentionable", roleId: role.id, value: false })),
    );
  }

  if (roles.length >= ROLE_LIMIT - 25) {
    add(Severity.LOW, Area.ROLES, "role-limit", "Close to Discord's role limit", `The server has ${roles.length} of ${ROLE_LIMIT} roles. Features that create roles will start to fail.`, "Delete roles nobody uses.");
  }

  // --- Bots ------------------------------------------------------------------------

  const botRows = snapshot.bots ?? [];
  const adminBots = [];
  const strongBots = [];
  for (const member of botRows) {
    if (member.id === bot.id) {
      continue;
    }
    const label = `${clean(member.name)}${member.verified ? "" : " (not a verified bot)"}`;
    if (isAdmin(member.permissions)) {
      adminBots.push(label);
    } else {
      const critical = held(member.permissions, CRITICAL_PERMISSIONS);
      if (critical.length >= 3) {
        strongBots.push(`${label}: ${names(critical)}`);
      }
    }
  }
  if (adminBots.length > 0) {
    add(
      Severity.HIGH,
      Area.ACCESS,
      "admin-bots",
      `${plural(adminBots.length, "bot")} with Administrator`,
      "A bot with Administrator can do anything if its token leaks or its owner turns hostile. Almost no bot needs it.",
      "Give each bot only the permissions its features need, then switch Administrator off on its role.",
      adminBots,
    );
  } else if (botRows.length > 0) {
    pass("No other bot has Administrator.");
  }
  if (strongBots.length > 0) {
    add(Severity.LOW, Area.ACCESS, "strong-bots", "Bots with several server-control permissions", "Worth a look: remove what each bot doesn't use.", "Compare each bot's permissions with what its features need.", strongBots);
  }
  if (isAdmin(bot.permissions)) {
    add(Severity.LOW, Area.RABBLE, "rabble-admin", "Rabble has Administrator", "Rabble works without it. Least privilege keeps the damage small if anything ever goes wrong.", "Re-invite Rabble with its normal permissions, or switch Administrator off on its role and run /checkup.");
  }

  // --- Channels --------------------------------------------------------------------

  const staffChannelIds = rabbleStaffChannels(settings);
  const broad = (role) => role.id !== guild.id && !role.managed && !elevated(role) && role.members !== null && total > 0 && role.members >= Math.max(10, Math.ceil(total * 0.5));
  const exposedLogs = [];
  const exposedStaff = [];
  const unsynced = [];
  const everyoneOverwrites = [];
  const roleOverwrites = [];
  const memberOverwrites = [];
  const repairs = { unsynced: [], everyone: [], role: [], member: [], gone: [] };
  let goneOverwrites = 0;
  for (const channel of channels) {
    const isRabbleChannel = staffChannelIds.has(channel.id);
    const open = everyoneCanView(channel, everyone);
    if (channel.type !== CATEGORY && (isRabbleChannel || soundsLikeStaff(channel.name))) {
      const viewers = open
        ? ["@everyone"]
        : channel.overwrites
            .filter((overwrite) => overwrite.type === "role" && has(overwrite.allow, "ViewChannel") && roleById.has(overwrite.id) && broad(roleById.get(overwrite.id)))
            .map((overwrite) => `${roleLabel(roleById.get(overwrite.id))} (${percent(roleById.get(overwrite.id).members, total)}% of members)`);
      if (viewers.length > 0) {
        (isRabbleChannel ? exposedLogs : exposedStaff).push(`${channelLabel(channel)}: visible to ${viewers.join(", ")}`);
      }
    }
    const parent = channel.parentId ? channelById.get(channel.parentId) : null;
    if (parent && channel.synced === false && open && !everyoneCanView(parent, everyone)) {
      unsynced.push(`${channelLabel(channel)} in private ${channelLabel(parent)}`);
      repairs.unsynced.push({ op: "sync", channelId: channel.id });
    }
    for (const overwrite of channel.overwrites) {
      const granted = OVERWRITE_PERMISSIONS.filter((name) => has(overwrite.allow, name));
      if (overwrite.type === "member") {
        if (snapshot.memberIds && !snapshot.memberIds.has(overwrite.id)) {
          goneOverwrites += 1;
          repairs.gone.push({ op: "overwriteDelete", channelId: channel.id, targetId: overwrite.id, type: "member", safe: true });
        } else if (granted.length > 0 && overwrite.id !== bot.id && !botRows.some((member) => member.id === overwrite.id)) {
          memberOverwrites.push(`${channelLabel(channel)}: member ${overwrite.id} gets ${names(granted)}`);
          repairs.member.push({ op: "overwriteChange", channelId: channel.id, targetId: overwrite.id, type: "member", removeAllow: bitsOf(granted) });
        }
        continue;
      }
      if (granted.length === 0) {
        continue;
      }
      const role = roleById.get(overwrite.id);
      if (overwrite.id === guild.id) {
        everyoneOverwrites.push(`${channelLabel(channel)}: @everyone gets ${names(granted)}`);
        repairs.everyone.push({ op: "overwriteChange", channelId: channel.id, targetId: overwrite.id, type: "role", removeAllow: bitsOf(granted) });
      } else if (role && !role.managed && !elevated(role)) {
        roleOverwrites.push(`${channelLabel(channel)}: ${roleLabel(role)} gets ${names(granted)}`);
        repairs.role.push({ op: "overwriteChange", channelId: channel.id, targetId: overwrite.id, type: "role", removeAllow: bitsOf(granted) });
      }
    }
  }
  if (exposedLogs.length > 0) {
    add(Severity.HIGH, Area.CHANNELS, "log-channels-visible", "Rabble's staff channels are visible to members", "Logs, cases, appeals and reports are posted here, and ordinary members can read them.", "Edit the channel: deny View Channel for @everyone and allow it only for staff roles and Rabble.", exposedLogs);
  } else if (staffChannelIds.size > 0) {
    pass("Rabble's log and staff channels are hidden from ordinary members.");
  }
  if (exposedStaff.length > 0) {
    add(Severity.MEDIUM, Area.CHANNELS, "staff-channels-visible", "Channels that look staff-only are visible to members", "Going by their names, these may be meant for staff. If one is public on purpose, ignore it.", "Edit the channel: deny View Channel for @everyone and allow it for staff roles.", exposedStaff);
  }
  if (unsynced.length > 0) {
    add(Severity.MEDIUM, Area.CHANNELS, "unsynced-channels", "Public channels inside private categories", "The category is hidden from @everyone, but these channels don't follow it and are visible to all.", "Open the channel's permissions and press Sync Now, or move it out of the category if it should be public.", unsynced, repairs.unsynced);
  }
  if (exposedLogs.length === 0 && exposedStaff.length === 0 && unsynced.length === 0) {
    pass("No staff-looking channel or private category leaks to @everyone.");
  }
  if (everyoneOverwrites.length > 0) {
    add(Severity.HIGH, Area.CHANNELS, "everyone-overwrites", "Channels that give @everyone staff permissions", "A channel's own permissions hand these to every member there. Manage Permissions in a channel lets a member give themselves anything in it.", "Edit the channel's permissions and set these back to the middle (/) or off (X) for @everyone.", everyoneOverwrites, repairs.everyone);
  }
  if (roleOverwrites.length > 0) {
    add(Severity.MEDIUM, Area.CHANNELS, "role-overwrites", "Channels that give ordinary roles staff permissions", "These roles have no staff permissions server-wide but get them in these channels.", "Check each is on purpose. If not, clear it in the channel's permissions.", roleOverwrites, repairs.role);
  }
  if (memberOverwrites.length > 0) {
    add(Severity.MEDIUM, Area.CHANNELS, "member-overwrites", "Single members given staff permissions in channels", "Per-member permissions are easy to forget: they stay when the person stops being staff.", "Use a role instead and remove the member from the channel's permissions.", memberOverwrites, repairs.member);
  }
  if (everyoneOverwrites.length === 0 && roleOverwrites.length === 0 && memberOverwrites.length === 0) {
    pass("No channel hands staff permissions to @everyone, ordinary roles or single members.");
  }
  if (goneOverwrites > 0) {
    add(Severity.LOW, Area.CHANNELS, "stale-overwrites", `${plural(goneOverwrites, "channel permission")} for people who left`, "They come back into force if the person rejoins.", "Remove them from each channel's permissions.", [], repairs.gone);
  }

  // --- Safety settings -------------------------------------------------------------

  const features = new Set(guild.features ?? []);
  if (guild.verificationLevel === 0) {
    add(Severity.HIGH, Area.SAFETY, "verification-none", "Verification level is None", "Accounts without even a verified email can join and talk straight away, which is what raid and spam bots use.", "Server Settings > Safety Setup > Verification Level: set Medium or higher.", [], [{ op: "guildSet", key: "verificationLevel", value: 2 }]);
  } else if (guild.verificationLevel === 1) {
    add(Severity.MEDIUM, Area.SAFETY, "verification-low", "Verification level is Low", "Only a verified email is needed. Brand-new accounts can post at once.", "Set Medium (account older than 5 minutes) or High (member for 10 minutes).", [], [{ op: "guildSet", key: "verificationLevel", value: 2 }]);
  } else {
    pass("Verification level is Medium or higher.");
  }
  if (guild.explicitContentFilter === 0) {
    add(Severity.HIGH, Area.SAFETY, "content-filter-off", "Explicit image filter is off", "Discord doesn't scan any images posted here.", "Server Settings > Safety Setup > AutoMod > explicit image filter: scan messages from all members.", [], [{ op: "guildSet", key: "explicitContentFilter", value: 2 }]);
  } else if (guild.explicitContentFilter === 1) {
    add(Severity.LOW, Area.SAFETY, "content-filter-partial", "Explicit image filter skips members with roles", "Only members without a role are scanned.", "Set it to scan messages from all members.", [], [{ op: "guildSet", key: "explicitContentFilter", value: 2 }]);
  } else {
    pass("Explicit image filter scans every member.");
  }
  if (guild.mfaLevel === 0) {
    add(Severity.HIGH, Area.SAFETY, "no-2fa", "Moderators don't need 2FA", "A moderator whose password is stolen can ban, kick and delete at once. With this on, staff actions need two-factor sign-in.", "Server Settings > Safety Setup > Permissions: require 2FA for moderator actions (owner only).");
  } else {
    pass("Moderator actions require 2FA.");
  }
  if (guild.defaultMessageNotifications === 0 && total >= 50) {
    add(Severity.LOW, Area.SAFETY, "notify-all", "Default notifications are All Messages", "New members get a notification for every message, and many mute or leave. Community servers must use Only @mentions.", "Server Settings > Overview > Default Notification Settings: Only @mentions.", [], [{ op: "guildSet", key: "defaultMessageNotifications", value: 1 }]);
  }
  if (features.has("COMMUNITY")) {
    const missing = [!guild.rulesChannelId && "a rules channel", !guild.safetyAlertsChannelId && "a safety notifications channel", !guild.publicUpdatesChannelId && "a community updates channel"].filter(Boolean);
    if (missing.length > 0) {
      add(Severity.LOW, Area.SAFETY, "community-channels", "Community setup is incomplete", `Missing: ${missing.join(", ")}. Discord posts raid and safety alerts in the safety notifications channel.`, "Server Settings > Community > Overview and Safety Setup: pick the channels.");
    }
    if (snapshot.onboarding && !snapshot.onboarding.enabled) {
      add(Severity.INFO, Area.SAFETY, "onboarding-off", "Onboarding is off", "Discord's Onboarding lets new members pick roles and channels when they join, natively.", "Server Settings > Onboarding. Rabble's role panels and autoroles stay as a fallback.");
    }
    if (!features.has("MEMBER_VERIFICATION_GATE_ENABLED")) {
      add(Severity.INFO, Area.SAFETY, "rules-screening-off", "Rules screening is off", "New members can talk without accepting the rules first.", "Server Settings > Safety Setup > DM and spam protection > Rules screening.");
    }
  } else {
    add(Severity.INFO, Area.SAFETY, "not-community", "Not a Community server", "Community unlocks Onboarding, rules screening, raid alerts, announcement channels and server insights.", "Server Settings > Enable Community.");
  }
  if (features.has("RAID_ALERTS_DISABLED")) {
    add(Severity.MEDIUM, Area.SAFETY, "raid-alerts-off", "Discord's raid alerts are off", "Discord won't warn staff about a suspicious wave of joins.", "Server Settings > Safety Setup > Raid protection: turn activity alerts on.");
  }
  if (features.has("INVITES_DISABLED")) {
    add(Severity.INFO, Area.SAFETY, "invites-paused", "Invites are paused", "Nobody can join right now.", "Server Settings > Invites > resume, once it's safe.");
  }
  if (guild.widgetEnabled === true) {
    add(Severity.LOW, Area.SAFETY, "widget-on", "Server widget is on", "Anyone on the web can read the server's online members and voice channels without joining.", "Server Settings > Widget: switch it off unless a website uses it.");
  }

  const rules = snapshot.autoModRules;
  if (rules === null || rules === undefined) {
    unavailable("AutoMod rules", "ManageGuild");
  } else {
    const on = rules.filter((rule) => rule.enabled);
    const rabbleAutomod = Boolean(settings[Setting.AUTOMOD]?.enabled);
    if (on.length === 0) {
      add(
        rabbleAutomod ? Severity.LOW : Severity.MEDIUM,
        Area.SAFETY,
        "automod-none",
        "Discord AutoMod has no active rules",
        `AutoMod blocks a message before it is posted, which no bot can do.${rabbleAutomod ? " Rabble's automod is on and covers the rest." : " Rabble's automod is off too, so nothing filters messages."}`,
        "Server Settings > Safety Setup > AutoMod: turn on Block Mention Spam, Block Suspected Spam Content and Commonly Flagged Words.",
      );
    } else {
      const kinds = new Set(on.map((rule) => rule.triggerType));
      const missing = [!kinds.has(3) && "Block Suspected Spam Content", !kinds.has(5) && "Block Mention Spam", !kinds.has(4) && "Commonly Flagged Words"].filter(Boolean);
      if (missing.length > 0) {
        add(Severity.LOW, Area.SAFETY, "automod-gaps", "Some AutoMod rules are off", `Not active: ${missing.join(", ")}.`, "Server Settings > Safety Setup > AutoMod.");
      } else {
        pass("Discord AutoMod covers spam, mention spam and flagged words.");
      }
    }
  }

  // --- Invites and webhooks --------------------------------------------------------

  const invites = snapshot.invites;
  if (invites === null || invites === undefined) {
    unavailable("invites", "ManageGuild");
  } else {
    const inviter = (invite) => (invite.inviterName ? clean(invite.inviterName) : "unknown");
    const forever = invites.filter((invite) => invite.maxAge === 0 && invite.maxUses === 0);
    const orphaned = snapshot.memberIds ? invites.filter((invite) => invite.inviterId && !snapshot.memberIds.has(invite.inviterId)) : [];
    if (orphaned.length > 0) {
      add(Severity.MEDIUM, Area.ACCESS, "orphan-invites", "Invites made by people who left", "Nobody in the server is answerable for where these links were posted.", "Server Settings > Invites: revoke them.", orphaned.map((invite) => `${invite.code} by ${inviter(invite)} (${plural(invite.uses ?? 0, "use")})`));
    }
    if (forever.length > (guild.vanityCode ? 0 : 1)) {
      add(
        forever.length > 10 ? Severity.MEDIUM : Severity.LOW,
        Area.ACCESS,
        "permanent-invites",
        `${plural(forever.length, "invite")} that never expire`,
        `Permanent, unlimited links stay live wherever they were pasted, and raids often arrive through an old one.${guild.vanityCode ? " The server has a vanity link, so none are needed." : " One for your public link is plenty."}`,
        "Server Settings > Invites: keep one, revoke the rest, and have members make links that expire.",
        forever.map((invite) => `${invite.code} by ${inviter(invite)} (${plural(invite.uses ?? 0, "use")})`),
      );
    } else if (orphaned.length === 0) {
      pass(`Invites are tidy: ${plural(invites.length, "invite")}, ${forever.length} permanent.`);
    }
  }

  const webhooks = snapshot.webhooks;
  if (webhooks === null || webhooks === undefined) {
    unavailable("webhooks", "ManageWebhooks");
  } else {
    // Incoming webhooks made by a person: whoever has the URL can post.
    const personal = webhooks.filter((webhook) => webhook.type === 1 && !webhook.ownerIsBot);
    const orphaned = snapshot.memberIds ? personal.filter((webhook) => webhook.ownerId && !snapshot.memberIds.has(webhook.ownerId)) : [];
    const where = (webhook) => (channelById.has(webhook.channelId) ? channelLabel(channelById.get(webhook.channelId)) : "unknown channel");
    const line = (webhook) => `${clean(webhook.name)} in ${where(webhook)}, made by ${webhook.ownerName ? clean(webhook.ownerName) : "unknown"}`;
    if (orphaned.length > 0) {
      add(Severity.MEDIUM, Area.ACCESS, "orphan-webhooks", "Webhooks made by people who left", "A webhook's link keeps working after its maker leaves, and anyone holding it can post as anyone.", "Server Settings > Integrations > Webhooks: delete them.", orphaned.map(line));
    }
    const current = personal.filter((webhook) => !orphaned.includes(webhook));
    if (current.length > 0) {
      add(Severity.INFO, Area.ACCESS, "personal-webhooks", `${plural(current.length, "webhook")} made by members`, "Anyone holding a webhook's link can post in its channel under any name, with no account.", "Delete the ones nothing uses, and keep Manage Webhooks to staff.", current.map(line));
    }
    const perChannel = new Map();
    for (const webhook of webhooks) {
      perChannel.set(webhook.channelId, (perChannel.get(webhook.channelId) ?? 0) + 1);
    }
    const crowded = [...perChannel].filter(([, count]) => count >= WEBHOOKS_PER_CHANNEL - 3);
    if (crowded.length > 0) {
      add(Severity.LOW, Area.ACCESS, "webhook-limit", "Channels close to the webhook limit", `Discord allows ${WEBHOOKS_PER_CHANNEL} per channel. Bots that post through webhooks will start to fail.`, "Delete unused webhooks in these channels.", crowded.map(([id, count]) => `${channelById.has(id) ? channelLabel(channelById.get(id)) : id}: ${count}`));
    }
    if (orphaned.length === 0) {
      pass(`Webhooks: ${webhooks.length} in total, none left behind by people who left.`);
    }
  }

  // --- Rabble's own setup ----------------------------------------------------------

  const problems = snapshot.rabble?.problems;
  if (problems?.checked) {
    const line = (problem) =>
      `${featureName("en", problem.feature)}: missing ${names(problem.missing)}${problem.channelId ? ` in ${channelById.has(problem.channelId) ? channelLabel(channelById.get(problem.channelId)) : problem.channelId}` : ""}`;
    const required = problems.features.filter((problem) => !problem.optional);
    const optional = problems.features.filter((problem) => problem.optional);
    if (required.length > 0) {
      add(Severity.MEDIUM, Area.RABBLE, "rabble-permissions", "Features switched on that Rabble can't run", "These features are set up, but Rabble lacks a permission they need, so they silently do nothing.", "Give Rabble's role the permission (in the channel named, if any), or switch the feature off. /checkup shows the same list.", required.map(line));
    }
    if (optional.length > 0) {
      add(Severity.LOW, Area.RABBLE, "rabble-optional-permissions", "Features working in a reduced way", "They run, only less well, for lack of a permission.", "Give Rabble the permission to get the full feature.", optional.map(line));
    }
    if (problems.rolesTooHigh.length > 0) {
      add(
        Severity.MEDIUM,
        Area.RABBLE,
        "rabble-role-order",
        "Roles Rabble is set to give sit above its own",
        "A bot can only give roles below its highest role, so these are never given.",
        "Drag Rabble's role above them in Server Settings > Roles.",
        problems.rolesTooHigh.map((entry) => `${roleById.has(entry.roleId) ? roleLabel(roleById.get(entry.roleId)) : entry.roleId} (${featureName("en", entry.page)})`),
      );
    }
    if (required.length === 0 && problems.rolesTooHigh.length === 0) {
      pass("Rabble has the permissions every switched-on feature needs.");
    }
  }
  const outOfReach = human.filter((role) => !elevated(role) && role.position > bot.highestPosition && role.members !== 0).sort(byPosition);
  if (outOfReach.length > 0) {
    add(Severity.LOW, Area.RABBLE, "rabble-reach", "Ordinary roles sit above Rabble", "Rabble can't time out, kick, ban, rename or change the roles of members whose top role is above its own, so automod and moderation commands skip them.", "Drag Rabble's role above ordinary member roles.", outOfReach.map(roleLabel));
  }
  const hasLogs = Boolean(settings[Setting.LOGS_CHANNEL] || settings[Setting.SERVER_LOG_CHANNEL] || settings[Setting.MOD_LOG_CHANNEL]);
  if (!hasLogs) {
    add(Severity.MEDIUM, Area.RABBLE, "no-logs", "No log channel is set", "Deleted messages, role changes, bans and staff actions aren't recorded anywhere staff can read.", "Dashboard > Logging, or /settings: pick a private log channel.");
  } else if (!settings[Setting.MOD_LOG_CHANNEL] && !settings[Setting.LOGS_CHANNEL]) {
    add(Severity.LOW, Area.RABBLE, "no-mod-log", "No mod-log channel is set", "Warnings, timeouts, kicks and bans aren't posted as cases.", "Dashboard > Logging: pick a mod-log channel.");
  } else {
    pass("Rabble has a log channel.");
  }
  if (!settings[Setting.ANTI_NUKE]?.enabled) {
    add(Severity.MEDIUM, Area.RABBLE, "anti-nuke-off", "Anti-nuke is off", "Nothing stops a hijacked staff account or rogue bot from mass-deleting channels and roles or mass-banning.", "Dashboard > Anti-nuke (owner only): switch it on and pick limits.");
  } else {
    pass("Anti-nuke is on.");
  }
  const gate = settings[Setting.JOIN_GATE];
  if (!gate?.minAgeDays && !gate?.alertJoins) {
    add(Severity.LOW, Area.RABBLE, "join-gate-off", "Raid protection is not set up", "No new-account gate and no join alerts.", "Dashboard > Raid protection: set a minimum account age and join alerts.");
  }
  if (!(settings[Setting.MOD_ROLES]?.length > 0) && !settings[Setting.PERMISSION_PRESET]) {
    add(Severity.INFO, Area.RABBLE, "no-mod-role", "No moderator role is set in Rabble", "Rabble's moderation commands follow Discord permissions only.", "Dashboard > Permissions: apply a premade setup or pick the moderator role.");
  }

  detailChecks({ snapshot, add, pass, Severity, Area, h: helpers });
  consistencyChecks({ snapshot, add, pass, Severity, Area, h: helpers });
  nodeChecks({ snapshot, add, pass, Severity, Area, h: helpers });

  const order = (finding) => SEVERITIES.indexOf(finding.severity);
  findings.sort((a, b) => order(a) - order(b));
  const counts = Object.fromEntries(SEVERITIES.map((severity) => [severity, findings.filter((finding) => finding.severity === severity).length]));
  const score = scoreOf(findings);
  return {
    findings,
    passes,
    counts,
    score,
    grade: gradeOf(score),
    facts: {
      members: total,
      roles: roles.length,
      channels: channels.length,
      bots: snapshot.bots ? snapshot.bots.length : null,
      adminRoles: adminRoles.length,
      admins: admins ? admins.length : null,
      webhooks: webhooks ? webhooks.length : null,
      invites: invites ? invites.length : null,
      community: features.has("COMMUNITY"),
      membersKnown: Boolean(snapshot.memberIds),
    },
  };
}
