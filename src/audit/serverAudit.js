// The checks behind /serveraudit (commands/serverAudit.js): a server's roles,
// permissions, channels, safety settings, invites, webhooks and Rabble's own
// setup, looked at for weak spots. Pure: it reads a snapshot
// (audit/snapshot.js) and changes nothing.
//
// auditServer(snapshot, { answers }) -> { findings, passes, counts, score, grade, facts, questions, judged }
//   findings  [{ id, severity, area, title, detail, items, fix, repair }], worst first;
//             `repair` lists the operations that fix it automatically (audit/repairs.js)
//   passes    what was checked and found fine, as short lines
//   score     100 minus a weight per finding, never below 0
//   questions what the audit asks the people who run the server (audit/management.js),
//             with the standing answers; `answers` are the saved ones
//   judged    what those answers changed, as short lines

import { PermissionFlagsBits } from "discord.js";
import { featureName, permissionName } from "../permissions/botAccess.js";
import { Setting } from "../settings/guildSettings.js";
import { consistencyChecks } from "./consistencyChecks.js";
import { detailChecks } from "./detailChecks.js";
import { joinChecks } from "./joinChecks.js";
import { createInterview, Profile, PROFILE_LABEL, Question } from "./management.js";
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

// How each kind of server is judged where it differs from a public community
// (the profile question in audit/management.js): a severity instead of the
// usual one, or null for a finding that doesn't apply.
const KNOWN_TO_EACH_OTHER = {
  "verification-none": Severity.LOW,
  "verification-low": Severity.INFO,
  "raid-alerts-off": Severity.LOW,
  "automod-none": Severity.INFO,
  "automod-gaps": Severity.INFO,
  "join-gate-off": Severity.INFO,
  "everyone-links": Severity.INFO,
  "few-moderators": Severity.INFO,
  "no-moderators": Severity.LOW,
  "not-community": null,
  "onboarding-off": null,
  "rules-screening-off": null,
  // Stricter: a server that isn't public has no use for these.
  "everyone-invites": Severity.LOW,
  "permanent-invites": Severity.MEDIUM,
};
const PROFILE_RULES = {
  [Profile.PUBLIC]: {},
  [Profile.INVITED]: { "verification-none": Severity.MEDIUM, "permanent-invites": Severity.MEDIUM },
  [Profile.PRIVATE]: KNOWN_TO_EACH_OTHER,
  [Profile.TEAM]: { ...KNOWN_TO_EACH_OTHER, "wide-critical": Severity.LOW, "wide-staff": Severity.INFO },
};

export function auditServer(snapshot, { answers = {} } = {}) {
  const findings = [];
  const passes = [];
  // `repair`: operations that fix it (audit/repairs.js); none = fixed by hand.
  const add = (severity, area, id, title, detail, fix, items = [], repair = []) => findings.push({ id, severity, area, title, detail, fix, items, repair });
  const pass = (line) => passes.push(line);
  // The questions for the people who run the server, and what their answers changed.
  const interview = createInterview(answers, { guildId: snapshot.guild.id });
  const { ask, note } = interview;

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

  // --- What kind of server this is ----------------------------------------------------

  const profile = ask(Question.PROFILE, {
    kind: "choice",
    title: "What kind of server is this?",
    about: "Safety settings are judged by who is meant to get in.",
    detail:
      "A public community needs every guard against strangers: verification, AutoMod, raid alerts. A server where everyone knows each other needs few of them, but has no use for invite links that never expire. The audit weighs those findings by your answer.",
    options: [
      { value: Profile.PUBLIC, label: "Public community", description: "Anyone can find a link and join." },
      { value: Profile.INVITED, label: "Community by invitation", description: "Members bring in people they know. There is no public link." },
      { value: Profile.PRIVATE, label: "Private server", description: "Friends, or a group who all know each other." },
      { value: Profile.TEAM, label: "Team or staff server", description: "Everyone here works together, and most hold staff permissions." },
    ],
  }).value;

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
  const sized = (role) => `${roleLabel(role)}${role.members === null || role.members === undefined ? "" : ` (${plural(role.members, "member")})`}`;

  // Several roles giving Administrator: ranks that are each meant to, or leftovers?
  if (adminRoles.length >= 2) {
    const meant = ask(Question.ADMIN_ROLES, {
      kind: "pick",
      title: "Which roles should give Administrator?",
      about: `${adminRoles.length} roles give it now. Untick any that shouldn't.`,
      detail:
        "Administrator ignores every other permission and every channel's settings, so two roles that both have it differ only by their place in the list. Tick the roles that are meant to give it (ranks such as owner, co-owner and admin). The audit flags the rest, with a fix that switches Administrator off on them.",
      options: adminRoles.map((role) => ({ value: role.id, label: roleLabel(role), description: `${role.members === null || role.members === undefined ? "Members not counted" : plural(role.members, "member")} · position ${role.position}`, suggested: true })),
    });
    const unwanted = adminRoles.filter((role) => meant.covers(role.id) && !meant.chosen.has(role.id));
    if (unwanted.length > 0) {
      add(
        Severity.HIGH,
        Area.ROLES,
        "admin-roles-unwanted",
        "Administrator on roles that aren't meant to have it",
        "You said these roles shouldn't give Administrator. Until it is switched off, everyone holding one can do anything in the server.",
        "Switch Administrator off on these roles. Their other permissions stay as they are.",
        unwanted.map(sized),
        unwanted.map((role) => ({ op: "roleRemove", roleId: role.id, remove: bit("Administrator") })),
      );
      note(`Administrator roles: ${unwanted.map(roleLabel).join(", ")} ${unwanted.length === 1 ? "isn't" : "aren't"} meant to give it, so ${unwanted.length === 1 ? "it is" : "they are"} flagged with a fix.`);
    } else if (meant.answered && !meant.open) {
      note(`Administrator roles: all ${adminRoles.length} are meant to give it.`);
    }
  }

  if (adminRoles.length > 3 || (admins && admins.length > 5)) {
    const held_ = `${plural(adminRoles.length, "role")} ${adminRoles.length === 1 ? "gives" : "give"} Administrator${admins ? `, held by ${plural(admins.length, "person", "people")} besides the owner` : ""}.`;
    const why = ask(Question.ADMIN_PEOPLE, {
      kind: "choice",
      title: "Why do this many people hold Administrator?",
      about: admins ? `${plural(admins.length, "person", "people")} besides the owner, through ${plural(adminRoles.length, "role")}.` : `${plural(adminRoles.length, "role")} give it.`,
      detail: `${held_} Each of them can do anything, and one stolen account is enough to wreck the server. Whether that is a problem depends on why they hold it, which only you know.`,
      options: [
        { value: "needed", label: "They run the server together", description: "Each of them needs full control to do their part." },
        { value: "simpler", label: "It was the simple way", description: "They need some staff permissions, and Administrator covered them all." },
        { value: "stale", label: "Some no longer need it", description: "People kept it after their job changed or they stepped back." },
        { value: "unsure", label: "I'm not sure", description: "Nobody has gone through the list." },
      ],
      // An answer is about the people who held it then: someone new reopens the question.
      subjects: admins ? admins.map((member) => interview.personKey(member.id)) : adminRoles.map((role) => role.id),
    });
    const reason = why.open ? null : why.value;
    const twoFactor = guild.mfaLevel !== 0;
    const judged = {
      needed: {
        severity: twoFactor ? Severity.INFO : Severity.LOW,
        title: "Administrator is held by several people, by design",
        detail: `${held_} You said each of them needs it to run the server.${twoFactor ? "" : " Without required 2FA, any one of their passwords is enough to wreck it."}`,
        fix: `${twoFactor ? "" : "Require 2FA for moderator actions (Server Settings > Safety Setup). "}Go through this list whenever someone leaves the team.`,
      },
      simpler: {
        severity: Severity.MEDIUM,
        title: "Administrator is spread widely",
        detail: `${held_} You said it was the simple way to give them staff permissions. Administrator also overrides every channel's settings, so nothing is private from them, and one stolen account is enough to wreck the server.`,
        fix: "Make a role with the permissions they actually use (Manage Server, Manage Roles, Manage Channels, Kick, Ban, Timeout) and give that instead. Keep Administrator for the owner and one or two others.",
      },
      stale: {
        severity: Severity.HIGH,
        title: "People hold Administrator who no longer need it",
        detail: `${held_} You said some of them no longer need it. Each one can still do anything.`,
        fix: "Take the Administrator role off them today. They keep their other roles.",
      },
      unsure: {
        severity: Severity.MEDIUM,
        title: "Administrator is spread widely",
        detail: `${held_} Each one can do anything, and one stolen account is enough to wreck the server. You said nobody has gone through the list.`,
        fix: "Ask each of them what they last needed it for. Keep it for those with an answer, and give the rest a role with only the permissions the job needs.",
      },
    }[reason] ?? {
      severity: Severity.MEDIUM,
      title: "Administrator is spread widely",
      detail: `${held_} Each one can do anything, and one stolen account is enough to wreck the server.${why.answered ? " Someone new holds it since you answered why." : ""}`,
      fix: "Keep Administrator to the owner and one or two trusted people. Give everyone else a role with only the permissions the job needs.",
    };
    add(judged.severity, Area.ROLES, "admin-spread", judged.title, judged.detail, judged.fix, [...adminRoles.map(sized), ...(admins ?? []).map((member) => `${clean(member.name)} (${member.id})`)]);
    if (reason === "needed" || reason === "stale") {
      note(reason === "needed" ? `Administrator: held by several people by design, so it counts as ${twoFactor ? "information" : "a low finding until 2FA is required"}.` : "Administrator: some holders no longer need it, so it counts as a high finding.");
    }
  } else {
    pass(`Administrator is limited: ${plural(adminRoles.length, "role")}${admins ? `, ${plural(admins.length, "person", "people")} besides the owner` : ""}.`);
  }

  // Staff permissions on roles many members hold: meant, or a slip?
  const wide = [];
  for (const role of human) {
    if (role.members === null || total === 0) {
      continue;
    }
    const critical = held(role.permissions, CRITICAL_PERMISSIONS);
    const staff = held(role.permissions, STAFF_PERMISSIONS);
    if (critical.length > 0 && role.members >= Math.max(5, Math.min(25, Math.ceil(total * 0.1)))) {
      wide.push({ role, control: true, permissions: critical, share: `${plural(role.members, "member")} (${percent(role.members, total)}%)` });
    } else if (critical.length === 0 && staff.length > 0 && role.members >= Math.max(10, Math.ceil(total * 0.25))) {
      wide.push({ role, control: false, permissions: staff, share: `${plural(role.members, "member")} (${percent(role.members, total)}%)` });
    }
  }
  if (wide.length > 0) {
    const meant = ask(Question.WIDE_ROLES, {
      kind: "pick",
      title: "Which big roles should keep staff powers?",
      about: "Each is held by a large share of members and carries staff permissions.",
      detail:
        "A role most members hold normally carries no staff permissions. Sometimes it is meant to: a server run by its members, or one where everyone is on the team. Tick the roles that are meant to keep theirs. The audit flags the rest, with a fix that takes those permissions off them.",
      options: wide.map((entry) => ({ value: entry.role.id, label: roleLabel(entry.role), description: `${entry.share} · ${names(entry.permissions)}` })),
    });
    const kept = wide.filter((entry) => meant.chosen.has(entry.role.id));
    const flagged = wide.filter((entry) => !meant.chosen.has(entry.role.id));
    // The fix only for roles you said aren't meant to hold them: it changes what people can do.
    const strip = (entries) => entries.filter((entry) => meant.covers(entry.role.id)).map((entry) => ({ op: "roleRemove", roleId: entry.role.id, remove: bitsOf(entry.permissions) }));
    const line = (entry) => `${roleLabel(entry.role)}: ${entry.share} with ${names(entry.permissions)}`;
    const said = (entries) => (entries.some((entry) => meant.covers(entry.role.id)) ? " You said these aren't meant to hold them." : "");
    const control = flagged.filter((entry) => entry.control);
    const staffOnly = flagged.filter((entry) => !entry.control);
    if (control.length > 0) {
      add(Severity.HIGH, Area.ROLES, "wide-critical", "Server-control permissions on widely held roles", `These roles are held by many members and can kick, ban, or change roles, channels or the server.${said(control)}`, "Move these permissions to a small staff role, or take the role away from members who aren't staff.", control.map(line), strip(control));
    }
    if (staffOnly.length > 0) {
      add(Severity.MEDIUM, Area.ROLES, "wide-staff", "Staff permissions on widely held roles", `A large share of members hold these staff permissions.${said(staffOnly)}`, "Check these are meant for everyone who has the role. If not, move them to a staff role.", staffOnly.map(line), strip(staffOnly));
    }
    if (kept.length > 0) {
      pass(`${plural(kept.length, "widely held role")} ${kept.length === 1 ? "keeps its" : "keep their"} staff permissions by design: ${kept.map((entry) => roleLabel(entry.role)).join(", ")}.`);
      note(`Big roles: ${kept.map((entry) => roleLabel(entry.role)).join(", ")} ${kept.length === 1 ? "is" : "are"} meant to hold staff permissions, so ${kept.length === 1 ? "it isn't" : "they aren't"} flagged.`);
    }
  } else if (human.some((role) => role.members !== null)) {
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

  // Roles without staff permissions that sit above the staff roles, or above
  // Rabble. Ordinary roles there are a problem: nobody can moderate their
  // holders. Staff titles there are the point: where one role carries the
  // permissions, titles above it show who is who.
  const staffRoles = human.filter(elevated);
  const topStaff = staffRoles.length > 0 ? Math.max(...staffRoles.map((role) => role.position)) : null;
  const plainAbove = (position) => human.filter((role) => !elevated(role) && role.position > position && role.members !== 0);
  const aboveStaff = topStaff === null ? [] : plainAbove(topStaff);
  const aboveRabble = plainAbove(bot.highestPosition);
  const titleCandidates = [...new Set([...aboveStaff, ...aboveRabble])].sort(byPosition);
  let isTitle = () => false;
  if (titleCandidates.length > 0) {
    const staffShare = (role) => (typeof role.staffMembers === "number" && role.members > 0 ? ` · ${role.staffMembers === role.members ? "all" : `${role.staffMembers} of them`} staff` : "");
    const picked = ask(Question.TITLES, {
      kind: "pick",
      title: "Which of these roles are staff titles?",
      about: "They carry no staff permissions, but sit above staff roles or Rabble.",
      detail:
        "A staff title shows rank (Owner, Head Admin) while the permissions come from another role, often one role that holds them for everybody. Titles belong above the staff roles: that is how the member list shows who is who. Tick the roles that are titles. The audit stops counting them as ordinary roles nobody can moderate, and checks instead that everyone holding one really is staff. Leave colour and personal roles unticked.",
      options: titleCandidates.map((role) => ({
        value: role.id,
        label: roleLabel(role),
        description: `${role.members === null || role.members === undefined ? "Members not counted" : plural(role.members, "member")}${staffShare(role)}`,
        // Every holder is staff already: most likely a title.
        suggested: typeof role.staffMembers === "number" && role.members > 0 && role.staffMembers === role.members,
      })),
    });
    isTitle = (role) => picked.chosen.has(role.id);
    const titles = titleCandidates.filter(isTitle);
    if (titles.length > 0) {
      pass(`${plural(titles.length, "role")} above the staff roles ${titles.length === 1 ? "is a staff title" : "are staff titles"}: ${titles.map(roleLabel).join(", ")}.`);
      note(`Staff titles: ${titles.map(roleLabel).join(", ")} ${titles.length === 1 ? "shows" : "show"} rank, so ${titles.length === 1 ? "it is" : "they are"} no longer counted as ${titles.length === 1 ? "an ordinary role" : "ordinary roles"} above the staff.`);
      const hollow = titles.filter((role) => typeof role.staffMembers === "number" && role.staffMembers < role.members);
      if (hollow.length > 0) {
        add(
          Severity.LOW,
          Area.MEMBERS,
          "titles-without-power",
          "Staff titles held by people without staff permissions",
          "A title shows rank, and the permissions come from another role. These holders have the title but none of the permissions: members see staff who can't act, and no moderator can act on them, because the title sits above the staff roles.",
          "Take the title off them, or give them the role that carries the permissions.",
          hollow.map((role) => `${roleLabel(role)}: ${role.members - role.staffMembers} of ${plural(role.members, "holder")} without staff permissions`),
        );
      }
    }
  }
  const untouchable = aboveStaff.filter((role) => !isTitle(role)).sort(byPosition);
  if (untouchable.length > 0) {
    add(
      Severity.MEDIUM,
      Area.ROLES,
      "roles-above-staff",
      "Ordinary roles sit above every staff role",
      "Members whose top role is one of these can't be kicked, banned, timed out or renamed by any staff member, only by the owner.",
      "Drag staff roles above them in Server Settings > Roles.",
      untouchable.map(sized),
    );
  } else if (staffRoles.length > 0 && modsAboveAdmins.length === 0) {
    pass("Staff roles sit above ordinary roles, and Administrator roles above moderator roles.");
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

  const pingableAll = human.filter((role) => role.mentionable && role.members !== null && role.members >= Math.max(25, Math.ceil(total * 0.1))).sort(byPosition);
  if (pingableAll.length > 0) {
    const meant = ask(Question.PINGABLE, {
      kind: "pick",
      title: "Which roles should anyone be able to ping?",
      about: "Large roles with \"Allow anyone to @mention this role\" switched on.",
      detail: "Any member can notify everyone who holds one of these roles. That is the point of a role people join to be called (looking for a game, event alerts) and a nuisance on any other. Tick the ones that are meant to be pinged by anybody.",
      options: pingableAll.map((role) => ({ value: role.id, label: roleLabel(role), description: plural(role.members, "member") })),
    });
    const pingable = pingableAll.filter((role) => !meant.chosen.has(role.id));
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
    if (pingable.length < pingableAll.length) {
      const kept = pingableAll.filter((role) => meant.chosen.has(role.id));
      pass(`${plural(kept.length, "large role")} can be pinged by anyone, by design: ${kept.map(roleLabel).join(", ")}.`);
      note(`Pingable roles: ${kept.map(roleLabel).join(", ")} ${kept.length === 1 ? "is" : "are"} meant to be pinged by anyone, so ${kept.length === 1 ? "it isn't" : "they aren't"} flagged.`);
    }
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
      adminBots.push({ id: member.id, label });
    } else {
      const critical = held(member.permissions, CRITICAL_PERMISSIONS);
      if (critical.length >= 3) {
        strongBots.push(`${label}: ${names(critical)}`);
      }
    }
  }
  if (adminBots.length > 0) {
    const needed = ask(Question.ADMIN_BOTS, {
      kind: "pick",
      title: "Which bots really need Administrator?",
      about: "Almost no bot does. Tick only the ones that stop working without it.",
      detail: "A bot with Administrator can do anything if its token leaks or its owner turns hostile. Most were given it because the invite link asked for it. Tick the bots you have checked and that can't work with a shorter list of permissions.",
      options: adminBots.map((entry) => ({ value: entry.id, label: entry.label })),
    });
    const accepted = adminBots.filter((entry) => needed.chosen.has(entry.id));
    const rest = adminBots.filter((entry) => !needed.chosen.has(entry.id));
    if (rest.length > 0) {
      add(
        Severity.HIGH,
        Area.ACCESS,
        "admin-bots",
        `${plural(rest.length, "bot")} with Administrator`,
        `A bot with Administrator can do anything if its token leaks or its owner turns hostile. Almost no bot needs it.${rest.some((entry) => needed.covers(entry.id)) ? " You said these don't." : ""}`,
        "Give each bot only the permissions its features need, then switch Administrator off on its role.",
        rest.map((entry) => entry.label),
      );
    }
    if (accepted.length > 0) {
      add(
        Severity.LOW,
        Area.ACCESS,
        "admin-bots-accepted",
        `${plural(accepted.length, "bot")} with Administrator by choice`,
        "You said these bots need it. The risk stays: whoever holds the bot's token holds the server.",
        "Check again after each bot's updates whether it still needs it, and keep its role below the roles of the people who run the server.",
        accepted.map((entry) => entry.label),
      );
      note(`Bots: ${accepted.map((entry) => entry.label).join(", ")} ${accepted.length === 1 ? "needs" : "need"} Administrator by your answer, so ${accepted.length === 1 ? "it counts" : "they count"} as a low finding.`);
    }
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
  // Channels that sound staff-only by name and are visible: { id, label, line }
  const staffLooking = [];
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
        const line = `${channelLabel(channel)}: visible to ${viewers.join(", ")}`;
        if (isRabbleChannel) {
          exposedLogs.push(line);
        } else {
          staffLooking.push({ id: channel.id, label: channelLabel(channel), line });
        }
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
  let exposedStaff = [];
  if (staffLooking.length > 0) {
    const meant = ask(Question.PUBLIC_CHANNELS, {
      kind: "pick",
      title: "Which channels here are public on purpose?",
      about: "Their names sound staff-only, but members can see them.",
      detail: "The audit can only go by a channel's name: mod, admin, staff, logs, reports. Some of those are public on purpose, such as a channel for contacting the moderators. Tick the ones members are meant to see.",
      options: staffLooking.map((entry) => ({ value: entry.id, label: entry.label })),
    });
    exposedStaff = staffLooking.filter((entry) => !meant.chosen.has(entry.id));
    if (exposedStaff.length > 0) {
      add(
        Severity.MEDIUM,
        Area.CHANNELS,
        "staff-channels-visible",
        "Channels that look staff-only are visible to members",
        exposedStaff.some((entry) => meant.covers(entry.id)) ? "Going by their names these are meant for staff, and you said they aren't public on purpose." : "Going by their names, these may be meant for staff. If one is public on purpose, say so in the audit's questions.",
        "Edit the channel: deny View Channel for @everyone and allow it for staff roles.",
        exposedStaff.map((entry) => entry.line),
      );
    }
    if (exposedStaff.length < staffLooking.length) {
      const kept = staffLooking.filter((entry) => meant.chosen.has(entry.id));
      note(`Channels: ${kept.map((entry) => entry.label).join(", ")} ${kept.length === 1 ? "is" : "are"} public on purpose, so ${kept.length === 1 ? "it isn't" : "they aren't"} flagged.`);
    }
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
    add(Severity.MEDIUM, Area.SAFETY, "raid-alerts-off", "Discord's raid alerts are off", "Discord won't warn staff about a suspicious wave of joins.", "Server Settings > Safety Setup > Raid protection: turn activity alerts on.", [], [{ op: "featureSet", feature: "RAID_ALERTS_DISABLED", on: false }]);
  }
  if (features.has("INVITES_DISABLED")) {
    add(Severity.INFO, Area.SAFETY, "invites-paused", "Invites are paused", "Nobody can join right now.", "Server Settings > Invites > resume, once it's safe.");
  }
  if (guild.widgetEnabled === true) {
    add(Severity.LOW, Area.SAFETY, "widget-on", "Server widget is on", "Anyone on the web can read the server's online members and voice channels without joining.", "Server Settings > Widget: switch it off unless a website uses it.", [], [{ op: "widgetSet", enabled: false }]);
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
  // Staff titles are left out: their holders are staff, whom Rabble isn't meant to moderate.
  const outOfReach = aboveRabble.filter((role) => !isTitle(role)).sort(byPosition);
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

  detailChecks({ snapshot, add, pass, ask, note, interview, Severity, Area, h: helpers });
  joinChecks({ snapshot, add, pass, Severity, Area, h: helpers });
  consistencyChecks({ snapshot, add, pass, Severity, Area, h: helpers });
  nodeChecks({ snapshot, add, pass, Severity, Area, h: helpers });

  // The kind of server it is changes how much some findings matter.
  const weights = PROFILE_RULES[profile] ?? {};
  const weighed = { less: 0, more: 0, out: 0 };
  for (const finding of [...findings]) {
    if (!Object.hasOwn(weights, finding.id)) {
      continue;
    }
    const severity = weights[finding.id];
    if (severity === null) {
      findings.splice(findings.indexOf(finding), 1);
      weighed.out += 1;
    } else if (severity !== finding.severity) {
      const stricter = SEVERITIES.indexOf(severity) < SEVERITIES.indexOf(finding.severity);
      weighed[stricter ? "more" : "less"] += 1;
      finding.detail = `${finding.detail} Weighed for ${PROFILE_LABEL[profile]}, by your answer: ${stricter ? "it matters more here" : "it matters less here"}.`;
      finding.severity = severity;
    }
  }
  if (weighed.less + weighed.more + weighed.out > 0) {
    const parts = [
      weighed.less > 0 ? `${plural(weighed.less, "finding")} ${weighed.less === 1 ? "matters" : "matter"} less` : null,
      weighed.more > 0 ? `${plural(weighed.more, "finding")} ${weighed.more === 1 ? "matters" : "matter"} more` : null,
      weighed.out > 0 ? `${plural(weighed.out, "finding")} ${weighed.out === 1 ? "doesn't" : "don't"} apply` : null,
    ].filter(Boolean);
    note(`Kind of server: judged as ${PROFILE_LABEL[profile]}, so ${parts.join(", ")}.`);
  }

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
    questions: interview.questions,
    judged: interview.notes,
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
      // Role sizes are known from the member list, or from Discord's own counts without it.
      roleCountsKnown: snapshot.roleCountsKnown ?? roles.some((role) => role.id !== guild.id && role.members !== null && role.members !== undefined),
    },
  };
}
