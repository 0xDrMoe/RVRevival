// The second half of /serveraudit's checks (audit/serverAudit.js calls this):
// what @everyone can do day to day, the roles Rabble hands out, settings that
// point at deleted roles and channels, who the staff are, how the membership
// looks, more channel checks and what recently changed in the audit log.
//
// Every check reads optional parts of the snapshot (audit/snapshot.js) and
// stays quiet when its part is missing. `h` carries serverAudit.js's helpers.

import { givenRoles } from "../permissions/featureNeeds.js";
import { Setting } from "../settings/guildSettings.js";
import { Question } from "./management.js";

const DAY = 24 * 60 * 60 * 1000;
const TEXT = 0;
const ANNOUNCEMENT = 5;
const CHANNEL_LIMIT = 500;
const QUIET_DAYS = 90;
const NEW_ACCOUNT_DAYS = 7;
const NEW_STAFF_DAYS = 30;
const MEMBERS_PER_MODERATOR = 1000;
const BURST = 10;

// What @everyone rarely needs, and why each matters.
const EVERYDAY = [
  ["SendTTSMessages", "members can make everyone's client read messages aloud"],
  ["PrioritySpeaker", "any member can talk over the others in voice"],
  ["CreateGuildExpressions", "any member can add emojis, stickers and sounds"],
  ["CreateEvents", "any member can create server events"],
  ["UseExternalApps", "apps members installed for themselves can post in public, outside the server's control"],
  ["ManageEvents", "any member can edit or cancel server events"],
  ["PinMessages", "any member can pin and unpin messages"],
  ["BypassSlowmode", "slowmode does nothing, since every member ignores it"],
];
const USES = { autorole: "given to every new member", rolePanel: "self-serve on a role panel", levelReward: "level reward", color: "self-serve color role", weeklyBoard: "weekly top member", birthday: "birthday role", proSupporter: "Pro supporter role", quarantine: "quarantine role" };
const DESTRUCTIVE = new Set(["ChannelDelete", "RoleDelete", "MemberBanAdd", "MemberKick", "MemberPrune", "WebhookDelete", "EmojiDelete"]);
const SENSITIVE = { BotAdd: "added the bot", WebhookCreate: "created the webhook", IntegrationCreate: "added the integration", GuildUpdate: "changed server settings" };

const spaced = (name) => String(name).replace(/([a-z])([A-Z])/g, "$1 $2");
const daysAgo = (now, time) => Math.floor((now - time) / DAY);
const date = (time) => new Date(time).toISOString().slice(0, 10);

export function detailChecks({ snapshot, add, pass, ask = null, note = () => {}, interview = null, Severity, Area, h }) {
  const { guild, roles, channels } = snapshot;
  const settings = snapshot.rabble?.settings ?? {};
  const now = snapshot.takenAt ?? Date.now();
  const total = guild.memberCount ?? 0;
  const everyone = roles.find((role) => role.id === guild.id);
  const roleById = new Map(roles.map((role) => [role.id, role]));
  const channelById = new Map(channels.map((channel) => [channel.id, channel]));
  const all = [...h.CRITICAL_PERMISSIONS, ...h.STAFF_PERMISSIONS];
  const elevated = (role) => h.held(role.permissions, all).length > 0;

  // --- What @everyone can do day to day ----------------------------------------------

  if (everyone && !h.isAdmin(everyone.permissions)) {
    const everyday = EVERYDAY.filter(([name]) => h.bit(name) !== undefined && h.has(everyone.permissions, name) && !h.STAFF_PERMISSIONS.includes(name));
    if (everyday.length > 0) {
      add(Severity.LOW, Area.ROLES, "everyone-extras", "@everyone has permissions members rarely need", "None of these is dangerous alone, but each is a way to annoy the whole server.", "Server Settings > Roles > @everyone: switch them off, and give them to a trusted role if someone needs them.", everyday.map(([name, why]) => `${h.en(name)}: ${why}`), [{ op: "roleRemove", roleId: guild.id, remove: everyday.reduce((bits, [name]) => bits | h.bit(name), 0n) }]);
    } else {
      pass("@everyone has none of the nuisance permissions (TTS, priority speaker, creating emojis or events, external apps).");
    }
    if (h.has(everyone.permissions, "CreateInstantInvite")) {
      add(Severity.INFO, Area.ROLES, "everyone-invites", "Any member can create invites", "Normal for a public community. On a private server, every member can let anyone in.", "If the server is meant to be closed, switch Create Invite off for @everyone and give it to a role.");
    }
    if ((guild.verificationLevel ?? 0) <= 1 && h.has(everyone.permissions, "EmbedLinks") && h.has(everyone.permissions, "AttachFiles") && total >= 50) {
      add(Severity.LOW, Area.ROLES, "everyone-links", "Brand-new accounts can post links and files at once", "With a low verification level, a fresh account can join and post scam links or files in the same minute.", "Raise the verification level, or move Embed Links and Attach Files from @everyone to a role members get after joining.");
    }
  }

  // --- Roles Rabble hands out --------------------------------------------------------

  const given = givenRoles(settings);
  const seen = new Set();
  const strongGiven = [];
  for (const entry of given) {
    const role = roleById.get(entry.roleId);
    const key = `${entry.roleId}:${entry.use}`;
    if (!role || seen.has(key) || !elevated(role)) {
      continue;
    }
    seen.add(key);
    strongGiven.push(`${h.roleLabel(role)} (${USES[entry.use] ?? entry.use}): ${h.names(h.held(role.permissions, all))}`);
  }
  if (strongGiven.length > 0) {
    add(Severity.HIGH, Area.RABBLE, "given-roles-strong", "Rabble hands out roles that carry staff permissions", "These roles are given automatically or picked by members themselves, and they come with staff or server-control permissions.", "Remove the permissions from the role, or take the role out of the feature that gives it.", strongGiven);
  } else if (given.length > 0) {
    pass("None of the roles Rabble gives out carries staff permissions.");
  }

  // --- Settings that point at something deleted ------------------------------------------

  const gone = [];
  const roleSetting = (label, id) => typeof id === "string" && id && !roleById.has(id) && gone.push(`${label}: role ${id} no longer exists`);
  const channelSetting = (label, id) => typeof id === "string" && id && !channelById.has(id) && gone.push(`${label}: channel ${id} no longer exists`);
  for (const id of Array.isArray(settings[Setting.MOD_ROLES]) ? settings[Setting.MOD_ROLES] : []) {
    roleSetting("Moderator role", id);
  }
  for (const id of Array.isArray(settings[Setting.STAFF_ROLES]) ? settings[Setting.STAFF_ROLES] : []) {
    roleSetting("Staff role", id);
  }
  roleSetting("Quarantine role", settings[Setting.QUARANTINE_ROLE]);
  for (const id of Array.isArray(settings[Setting.DASHBOARD_ROLES]) ? settings[Setting.DASHBOARD_ROLES] : []) {
    roleSetting("Dashboard role", id);
  }
  for (const id of Array.isArray(settings[Setting.AUTOROLES]) ? settings[Setting.AUTOROLES] : []) {
    roleSetting("Autorole", id);
  }
  channelSetting("Logs channel", settings[Setting.LOGS_CHANNEL]);
  channelSetting("Mod-log channel", settings[Setting.MOD_LOG_CHANNEL]);
  channelSetting("Server-log channel", settings[Setting.SERVER_LOG_CHANNEL]);
  channelSetting("Ticket-log channel", settings[Setting.TICKET_LOG_CHANNEL]);
  channelSetting("Welcome channel", settings[Setting.WELCOME_CHANNEL]);
  channelSetting("Leave channel", settings[Setting.LEAVE_CHANNEL]);
  if (gone.length > 0) {
    add(Severity.MEDIUM, Area.RABBLE, "settings-gone", "Rabble settings point at deleted roles or channels", "The feature behind each of these does nothing until it is set again.", "Open the page on the dashboard and pick a role or channel that exists.", gone);
  }

  const wideDashboard = (Array.isArray(settings[Setting.DASHBOARD_ROLES]) ? settings[Setting.DASHBOARD_ROLES] : [])
    .map((id) => roleById.get(id))
    .filter((role) => role && !elevated(role) && role.members !== null && role.members >= Math.max(10, Math.ceil(total * 0.1)));
  if (wideDashboard.length > 0) {
    add(Severity.MEDIUM, Area.RABBLE, "dashboard-roles-wide", "Dashboard access given to a widely held role", "Holders can read the dashboard: cases, logs, members and settings.", "Dashboard > Permissions: keep dashboard roles to staff roles.", wideDashboard.map((role) => `${h.roleLabel(role)} (${h.plural(role.members, "member")})`));
  }

  // --- More channel checks -------------------------------------------------------------

  if (everyone) {
    const can = (channel, name) => h.everyoneCan(channel, everyone, name);
    const openAnnouncements = channels.filter((channel) => (channel.type === ANNOUNCEMENT || channel.id === guild.rulesChannelId) && can(channel, "ViewChannel") && can(channel, "SendMessages"));
    if (openAnnouncements.length > 0) {
      add(Severity.MEDIUM, Area.CHANNELS, "announcements-open", "Anyone can post in announcement or rules channels", "These channels are meant to be read-only for members. Followers of an announcement channel can receive what is posted there.", "Edit the channel: deny Send Messages for @everyone and allow it for the staff who post.", openAnnouncements.map(h.channelLabel), openAnnouncements.map((channel) => ({ op: "overwriteChange", channelId: channel.id, targetId: guild.id, type: "role", addDeny: h.bit("SendMessages") })));
    } else if (channels.some((channel) => channel.type === ANNOUNCEMENT || channel.id === guild.rulesChannelId)) {
      pass("Announcement and rules channels are read-only for @everyone.");
    }
    const openNsfw = channels.filter((channel) => channel.nsfw && can(channel, "ViewChannel"));
    if (openNsfw.length > 0) {
      add(Severity.INFO, Area.CHANNELS, "nsfw-open", `${h.plural(openNsfw.length, "age-restricted channel")} open to every member`, "Discord asks each member to confirm their age, nothing more.", "If that's not intended, hide them behind an opt-in role.", openNsfw.map(h.channelLabel));
    }
  }
  const blind = channels.filter((channel) => channel.botCanView === false);
  if (blind.length > 0) {
    add(Severity.INFO, Area.RABBLE, "rabble-blind", `Rabble can't see ${h.plural(blind.length, "channel")}`, "Nothing there is logged, filtered by automod or counted for levels. Fine for channels meant to be off the record.", "Allow View Channel for Rabble's role in the ones it should cover.", blind.map(h.channelLabel));
  }
  const quiet = channels
    .filter((channel) => channel.type === TEXT && typeof channel.lastMessageAt === "number" && now - channel.lastMessageAt > QUIET_DAYS * DAY)
    .sort((a, b) => a.lastMessageAt - b.lastMessageAt);
  if (quiet.length > 0) {
    add(Severity.LOW, Area.CHANNELS, "quiet-channels", `${h.plural(quiet.length, "text channel")} with no message in ${QUIET_DAYS} days`, "Dead channels make a server look abandoned and are where spam goes unnoticed.", "Archive them in a hidden category, or delete them.", quiet.map((channel) => `${h.channelLabel(channel)}: last message ${daysAgo(now, channel.lastMessageAt)} days ago`));
  }
  if (channels.length >= CHANNEL_LIMIT - 50) {
    add(Severity.LOW, Area.CHANNELS, "channel-limit", "Close to Discord's channel limit", `The server has ${channels.length} of ${CHANNEL_LIMIT} channels. Tickets and temporary voice channels will start to fail.`, "Delete channels nobody uses.");
  }

  // --- Staff and members ---------------------------------------------------------------

  const staff = snapshot.staff;
  if (Array.isArray(staff)) {
    const describe = (member) => `${h.clean(member.name)} (${member.id})${member.owner ? ", owner" : ""}${member.topRole ? `, top role @${h.clean(member.topRole)}` : ""}: ${h.names(h.held(member.permissions, all))}`;
    if (staff.length > 0) {
      add(Severity.INFO, Area.MEMBERS, "staff-roster", `${h.plural(staff.length, "person", "people")} hold staff permissions`, "Everyone who can moderate or change the server, with what they hold. Check each name should still be here.", "Take staff roles away from anyone who left the team.", staff.map(describe));
    }
    const moderators = staff.filter((member) => !member.owner && h.held(member.permissions, ["Administrator", "KickMembers", "BanMembers", "ModerateMembers"]).length > 0);
    if (total >= 50 && moderators.length === 0) {
      add(Severity.MEDIUM, Area.MEMBERS, "no-moderators", "Nobody but the owner can moderate", "When the owner is asleep or away, nobody can time out, kick or ban.", "Give a trusted member a moderator role with Timeout Members and Kick Members.");
    } else if (moderators.length > 0 && total / moderators.length > MEMBERS_PER_MODERATOR) {
      add(Severity.LOW, Area.MEMBERS, "few-moderators", "Few moderators for the server's size", `${h.plural(moderators.length, "moderator")} for ${total} members, more than ${MEMBERS_PER_MODERATOR} each.`, "Add moderators, and lean on AutoMod and Rabble's automod for the rest.");
    } else if (moderators.length > 0) {
      pass(`Moderator cover is reasonable: ${h.plural(moderators.length, "moderator")} for ${total} members.`);
    }
    const fresh = staff.filter((member) => !member.owner && h.held(member.permissions, h.CRITICAL_PERMISSIONS).length > 0 && typeof member.joinedAt === "number" && now - member.joinedAt < NEW_STAFF_DAYS * DAY);
    if (fresh.length > 0) {
      // Whether they are known is something only the people who run the server can say.
      const known = ask?.(Question.NEW_STAFF, {
        kind: "choice",
        title: "Do you know your newest staff personally?",
        about: `${h.plural(fresh.length, "person", "people")} with server-control permissions joined in the last ${NEW_STAFF_DAYS} days.`,
        detail: `A new member who is handed server-control permissions is either someone the team brought in, or the classic way a server is taken over. The audit can see when they joined and what they hold, not who they are.`,
        options: [
          { value: "yes", label: "Yes, all of them", description: "The people who run the server brought them in." },
          { value: "some", label: "Some of them", description: "At least one I couldn't vouch for." },
          { value: "no", label: "No", description: "I don't know who gave them these permissions, or why." },
        ],
        // An answer is about the people who were new then: another newcomer reopens it.
        subjects: fresh.map((member) => interview?.personKey(member.id) ?? member.id),
      });
      const answer = known && !known.open ? known.value : null;
      const lines = fresh.map((member) => `${h.clean(member.name)} (${member.id}): joined ${daysAgo(now, member.joinedAt)} days ago, ${h.names(h.held(member.permissions, h.CRITICAL_PERMISSIONS))}`);
      if (answer === "yes") {
        add(Severity.INFO, Area.MEMBERS, "new-staff", "New staff with server-control permissions, known to you", `They joined less than ${NEW_STAFF_DAYS} days ago, and you said the people who run the server brought them in.`, "Nothing to fix. Starting new staff on a limited role is still the safer habit.", lines);
        note("New staff: you know them all, so it counts as information.");
      } else if (answer === "no") {
        add(Severity.HIGH, Area.MEMBERS, "new-staff", "Server-control permissions held by new people nobody vouches for", `They joined less than ${NEW_STAFF_DAYS} days ago, and you said you don't know who gave them these permissions. This is the classic way a server is taken over.`, "Take the roles off them now, then find out in the audit log who gave them.", lines);
        note("New staff: nobody vouches for them, so it counts as a high finding.");
      } else {
        add(Severity.MEDIUM, Area.MEMBERS, "new-staff", "Server-control permissions held by people who joined recently", `They joined less than ${NEW_STAFF_DAYS} days ago. Fine if you know them; a classic takeover path if you don't.${answer === "some" ? " You said you couldn't vouch for all of them." : ""}`, "Confirm each one. Start new staff on a limited role.", lines);
      }
    }
  }
  const stats = snapshot.memberStats;
  if (stats) {
    const lines = [
      `${stats.humans} people and ${stats.bots} bots`,
      `${stats.noRoles} people with no role (${h.percent(stats.noRoles, stats.humans)}%)`,
      `${stats.pending} who haven't passed rules screening`,
      `${stats.newAccounts} accounts younger than ${NEW_ACCOUNT_DAYS} days (${h.percent(stats.newAccounts, stats.humans)}%)`,
      `${stats.timedOut} timed out right now`,
    ];
    const manyNew = stats.humans >= 50 && stats.newAccounts / stats.humans > 0.1;
    add(
      manyNew ? Severity.MEDIUM : Severity.INFO,
      Area.MEMBERS,
      manyNew ? "many-new-accounts" : "member-makeup",
      manyNew ? "A large share of members are brand-new accounts" : "Membership at a glance",
      manyNew ? "More than one in ten members has an account under a week old, which usually means a raid, bought members or bot accounts." : "Who is in the server.",
      manyNew ? "Dashboard > Raid protection: set a minimum account age, and look through Members sorted by account age." : "Nothing to fix. Sort the dashboard's Members page by account age or roles to dig in.",
      lines,
    );
  }
  const botRows = snapshot.bots ?? [];
  if (botRows.length > 0 && botRows.some((member) => member.joinedAt !== undefined)) {
    add(
      Severity.INFO,
      Area.ACCESS,
      "bot-roster",
      `${h.plural(botRows.length, "bot")} in the server`,
      "Every bot, with the staff permissions it holds. Remove the ones nobody uses: each is a way in.",
      "Server Settings > Integrations: kick unused bots and trim the rest.",
      botRows.map((member) => {
        const perms = h.held(member.permissions, all);
        const recent = typeof member.joinedAt === "number" && now - member.joinedAt < 14 * DAY ? `, added ${daysAgo(now, member.joinedAt)} days ago` : "";
        return `${h.clean(member.name)}${member.verified ? "" : " (not verified)"}${recent}: ${perms.length > 0 ? h.names(perms) : "no staff permissions"}`;
      }),
    );
  }

  // --- What changed lately (audit log) -----------------------------------------------------

  const log = snapshot.auditLog;
  if (log === null) {
    add(Severity.INFO, Area.ACCESS, "unchecked-audit log", "Couldn't check the audit log", "Rabble lacks View Audit Log in this server, so recent changes were not read.", "Give Rabble's role View Audit Log and run the audit again.");
  } else if (Array.isArray(log) && log.length > 0) {
    const who = (entry) => h.clean(entry.executorName ?? entry.executorId ?? "unknown");
    const byAction = new Map();
    for (const entry of log) {
      const people = byAction.get(entry.action) ?? new Map();
      people.set(who(entry), (people.get(who(entry)) ?? 0) + 1);
      byAction.set(entry.action, people);
    }
    const count = (people) => [...people.values()].reduce((sum, n) => sum + n, 0);
    const span = daysAgo(now, Math.min(...log.map((entry) => entry.createdAt)));
    add(
      Severity.INFO,
      Area.ACCESS,
      "recent-activity",
      `Last ${log.length} audit-log entries (${span === 0 ? "today" : `${span} days`})`,
      "What staff and bots have been doing, most frequent first.",
      "Nothing to fix. Look for names or actions you don't expect.",
      [...byAction]
        .sort((a, b) => count(b[1]) - count(a[1]))
        .map(([action, people]) => `${spaced(action)}: ${count(people)} (${[...people].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, n]) => `${name} ${n}`).join(", ")})`),
    );
    const week = log.filter((entry) => now - entry.createdAt < 7 * DAY);
    const sensitive = week
      .filter((entry) => SENSITIVE[entry.action] || (entry.action === "RoleUpdate" && entry.permissionChange) || entry.action === "ChannelOverwriteUpdate" || entry.action === "ChannelOverwriteCreate")
      .map((entry) => {
        const target = h.clean(entry.targetName ?? entry.targetId ?? "unknown");
        const what = SENSITIVE[entry.action] ? `${SENSITIVE[entry.action]}${entry.action === "GuildUpdate" ? "" : ` ${target}`}` : entry.action === "RoleUpdate" ? `changed the permissions of role ${target}` : `changed channel permissions in ${target}`;
        return `${date(entry.createdAt)} ${who(entry)} ${what}`;
      });
    if (sensitive.length > 0) {
      add(Severity.INFO, Area.ACCESS, "recent-sensitive", `${h.plural(sensitive.length, "permission or access change")} in the last 7 days`, "New bots and webhooks, role permission changes, channel permission changes and server setting changes.", "Check each was meant. Undo what wasn't.", sensitive);
    }
    const dayOld = log.filter((entry) => now - entry.createdAt < DAY && DESTRUCTIVE.has(entry.action));
    const perPerson = new Map();
    for (const entry of dayOld) {
      perPerson.set(who(entry), (perPerson.get(who(entry)) ?? 0) + 1);
    }
    const bursts = [...perPerson].filter(([, n]) => n >= BURST);
    if (bursts.length > 0) {
      add(Severity.MEDIUM, Area.ACCESS, "destructive-burst", "A burst of bans, kicks or deletions in the last 24 hours", "Could be a raid clean-up, or an account doing damage.", "Confirm with the person. If it wasn't them, remove their roles and review the audit log.", bursts.map(([name, n]) => `${name}: ${n} bans, kicks or deletions`));
    }
  }
}
