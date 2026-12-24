import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { ComponentType, PermissionFlagsBits as P, PermissionsBitField } from "discord.js";
import { AuditHistory, auditRecord, compareAudits, KEEP_AUDITS } from "../src/audit/history.js";
import { ago } from "../src/audit/joinChecks.js";
import { answerText, cleanAnswers, createInterview, personKey, Question, questionForms, toAnswer } from "../src/audit/management.js";
import { formValues, questionForm } from "../src/audit/questionForm.js";
import { applyRepair, describeOperation, isSafe } from "../src/audit/repairs.js";
import { auditHtml, esc } from "../src/audit/htmlReport.js";
import { channelMatrix, nodeMatrix, roleMatrix } from "../src/audit/nodeMatrix.js";
import { ALL_BITS, effectiveIn, inertBits, labelsIn, PERMISSION_NODES } from "../src/audit/permissionNodes.js";
import { auditColor, auditMarkdown, auditPages, auditSections, findingBody, packFolds, packLines, PAGE_PARTS, reportFileName } from "../src/audit/report.js";
import { collectSnapshot } from "../src/audit/snapshot.js";
import { auditServer, everyoneCanView, gradeOf, scoreOf, Severity } from "../src/audit/serverAudit.js";
import { createDeveloperCommandSync, dataFor, developerCommands, developerPresence } from "../src/commands/developerCommands.js";
import { createCommands } from "../src/commands/index.js";
import { commandPayload } from "../src/commands/registration.js";
import { COMMAND_NAME, createServerAuditCommand, fixButton, overviewRow, PREFIX } from "../src/commands/serverAudit.js";
import { developerGuildIds, loadBotConfig } from "../src/config.js";
import { commandCatalog, commandVerdict } from "../src/permissions/commandRules.js";
import { createDeveloperCheck } from "../src/dashboard/developer.js";
import { card, cardSize, MAX_CARD_PARTS, MAX_CARD_TEXT, plainLayout, resetCardFallback } from "../src/messages/cards.js";
import { resetFormFallback } from "../src/messages/forms.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { openDatabase } from "../src/storage/database.js";
import { buttonsOf, colorOf, fold, foldsOf, rowsBelow, textOf } from "./helpers/cards.js";

const GUILD = "100000000000000001";
const OWNER = "200000000000000001";
const DEV = "200000000000000002";
const BOT = "300000000000000001";
const id = (n) => String(400000000000000000n + BigInt(n));
const logger = { debug() {}, info() {}, warn() {}, error() {} };

const role = (n, name, position, permissions = 0n, extra = {}) => ({ id: id(n), name, position, permissions, managed: false, mentionable: false, members: 3, ...extra });
const channel = (n, name, extra = {}) => ({ id: id(n), name, type: 0, parentId: null, synced: null, overwrites: [], ...extra });

// A tidy server: nothing the audit should flag above Info.
function tidy(overrides = {}) {
  const everyone = { id: GUILD, name: "@everyone", position: 0, permissions: P.ViewChannel | P.SendMessages | P.ReadMessageHistory | P.AddReactions | P.UseApplicationCommands, managed: false, mentionable: false, members: 200 };
  const logs = channel(50, "bot-logs", { overwrites: [{ id: GUILD, type: "role", allow: 0n, deny: P.ViewChannel }] });
  return {
    takenAt: Date.UTC(2026, 11, 7),
    guild: {
      id: GUILD,
      name: "Tidy Server",
      ownerId: OWNER,
      memberCount: 200,
      verificationLevel: 2,
      explicitContentFilter: 2,
      mfaLevel: 1,
      defaultMessageNotifications: 1,
      features: ["COMMUNITY", "MEMBER_VERIFICATION_GATE_ENABLED"],
      vanityCode: null,
      rulesChannelId: id(51),
      publicUpdatesChannelId: id(52),
      safetyAlertsChannelId: id(52),
      widgetEnabled: false,
    },
    roles: [everyone, role(1, "Admin", 10, P.Administrator, { members: 1 }), role(2, "Moderator", 9, P.KickMembers | P.BanMembers | P.ModerateMembers | P.ManageMessages), role(3, "Rabble", 8, P.ManageRoles | P.ViewAuditLog, { managed: true, members: 1 }), role(4, "Member", 1, 0n, { members: 150 })],
    channels: [channel(51, "rules", { overwrites: [{ id: GUILD, type: "role", allow: 0n, deny: P.SendMessages }] }), channel(52, "general"), logs],
    bot: { id: BOT, highestPosition: 8, permissions: P.ManageRoles | P.ViewAuditLog },
    bots: [{ id: BOT, name: "Rabble", permissions: P.ManageRoles, verified: true }],
    admins: [{ id: id(900), name: "trusted" }],
    memberIds: new Set([OWNER, BOT, id(900)]),
    webhooks: [],
    invites: [{ code: "main", maxAge: 0, maxUses: 0, uses: 40, inviterId: OWNER, inviterName: "owner" }],
    autoModRules: [3, 4, 5].map((triggerType) => ({ name: `rule ${triggerType}`, enabled: true, triggerType })),
    onboarding: { enabled: true },
    rabble: {
      settings: {
        [Setting.LOGS_CHANNEL]: id(50),
        [Setting.ANTI_NUKE]: { enabled: true },
        [Setting.JOIN_GATE]: { minAgeDays: 3 },
        [Setting.MOD_ROLES]: id(2),
      },
      problems: { checked: true, features: [], rolesTooHigh: [] },
      usedRoleIds: new Set([id(2)]),
    },
    ...overrides,
  };
}

const ids = (audit) => audit.findings.map((finding) => finding.id);
const find = (audit, findingId) => audit.findings.find((finding) => finding.id === findingId);

describe("auditServer", () => {
  it("gives a tidy server full marks and lists what passed", () => {
    const audit = auditServer(tidy());
    expect(audit.findings).toEqual([]);
    expect(audit.score).toBe(100);
    expect(audit.grade).toBe("A");
    expect(audit.passes.length).toBeGreaterThan(10);
    expect(audit.facts).toMatchObject({ members: 200, roles: 5, adminRoles: 1, admins: 1, membersKnown: true });
  });

  it("flags @everyone holding server-control and staff permissions", () => {
    const snapshot = tidy();
    snapshot.roles[0].permissions |= P.ManageRoles | P.MentionEveryone;
    const audit = auditServer(snapshot);
    expect(find(audit, "everyone-critical")).toMatchObject({ severity: Severity.CRITICAL });
    expect(find(audit, "everyone-critical").detail).toContain("Manage Roles");
    expect(find(audit, "everyone-staff")).toMatchObject({ severity: Severity.HIGH });
    expect(audit.findings[0].severity).toBe(Severity.CRITICAL);
    expect(audit.score).toBe(100 - 20 - 8);
  });

  it("flags Administrator spread, admin bots and widely held staff roles", () => {
    const snapshot = tidy();
    snapshot.roles.push(role(5, "Co-owner", 14, P.Administrator), role(6, "Dev", 13, P.Administrator), role(7, "Manager", 12, P.Administrator), role(8, "Helpers", 2, P.KickMembers, { members: 60 }), role(9, "Chatters", 2, P.ManageMessages, { members: 120 }));
    snapshot.bots.push({ id: id(700), name: "OtherBot", permissions: P.Administrator, verified: false });
    const audit = auditServer(snapshot);
    expect(find(audit, "admin-spread").items).toContain("@Co-owner (3 members)");
    expect(find(audit, "admin-bots").items).toEqual(["OtherBot (not a verified bot)"]);
    expect(find(audit, "wide-critical").items[0]).toContain("@Helpers: 60 members (30%) with Kick Members");
    expect(find(audit, "wide-staff").items[0]).toContain("@Chatters");
  });

  it("finds role-order problems: self-promotion, mods above admins, roles nobody can moderate", () => {
    const snapshot = tidy();
    snapshot.roles.push(role(5, "Senior Mod", 11, P.ManageRoles | P.KickMembers), role(6, "VIP", 20, 0n));
    const audit = auditServer(snapshot);
    expect(find(audit, "role-escalation")).toMatchObject({ severity: Severity.HIGH });
    expect(find(audit, "role-escalation").items).toEqual(["@Senior Mod can give out @Admin (Administrator)"]);
    expect(find(audit, "mods-above-admins").items).toEqual(["@Senior Mod sits above @Admin"]);
    expect(find(audit, "roles-above-staff").items).toEqual(["@VIP (3 members)"]);
    expect(find(audit, "rabble-reach").items).toEqual(["@VIP"]);
  });

  it("finds empty, duplicate and pingable roles, but not empty roles Rabble uses", () => {
    const snapshot = tidy();
    snapshot.roles.push(role(5, "Old Event", 3, P.ManageMessages, { members: 0 }), role(6, "Level 5", 3, 0n, { members: 0 }), role(7, "member", 3, P.SendMessages), role(8, "Pings", 3, 0n, { members: 90, mentionable: true }));
    snapshot.rabble.usedRoleIds.add(id(6));
    const audit = auditServer(snapshot);
    expect(find(audit, "empty-roles").items).toEqual(["@Old Event (has Manage Messages)"]);
    expect(find(audit, "duplicate-roles").items).toEqual(["@Member x2 (different permissions)"]);
    expect(find(audit, "pingable-roles").items).toEqual(["@Pings (90 members)"]);
  });

  it("skips member-count checks when the member list wasn't loaded", () => {
    const snapshot = tidy({ admins: null, memberIds: null });
    snapshot.roles = snapshot.roles.map((entry) => ({ ...entry, members: null }));
    snapshot.roles.push(role(5, "Ghost", 2, P.KickMembers | P.ModerateMembers | P.ManageMessages, { members: null }));
    snapshot.invites.push({ code: "old", maxAge: 3600, maxUses: 0, uses: 1, inviterId: id(999), inviterName: "gone" });
    const audit = auditServer(snapshot);
    expect(ids(audit)).toEqual([]);
    expect(audit.facts).toMatchObject({ admins: null, membersKnown: false });
  });

  it("finds leaking and over-permissive channels", () => {
    const snapshot = tidy();
    const staffCategory = channel(60, "Staff", { type: 4, overwrites: [{ id: GUILD, type: "role", allow: 0n, deny: P.ViewChannel }] });
    snapshot.channels.push(
      staffCategory,
      channel(61, "handover", { parentId: id(60), synced: false }),
      channel(62, "mod-chat"),
      channel(63, "memes", { overwrites: [{ id: GUILD, type: "role", allow: P.ManageWebhooks, deny: 0n }, { id: id(4), type: "role", allow: P.MentionEveryone, deny: 0n }, { id: id(901), type: "member", allow: P.ManageMessages, deny: 0n }, { id: id(902), type: "member", allow: 0n, deny: P.SendMessages }] }),
      channel(64, "blog"),
    );
    snapshot.memberIds.add(id(901));
    snapshot.channels.find((entry) => entry.name === "bot-logs").overwrites.push({ id: id(4), type: "role", allow: P.ViewChannel, deny: 0n });
    const audit = auditServer(snapshot);
    expect(find(audit, "log-channels-visible")).toMatchObject({ severity: Severity.HIGH, items: ["#bot-logs: visible to @Member (75% of members)"] });
    expect(find(audit, "staff-channels-visible").items).toEqual(["#mod-chat: visible to @everyone"]);
    expect(find(audit, "unsynced-channels").items).toEqual(["#handover in private category Staff"]);
    expect(find(audit, "everyone-overwrites").items).toEqual(["#memes: @everyone gets Manage Webhooks"]);
    expect(find(audit, "role-overwrites").items).toEqual(["#memes: @Member gets Mention @everyone, @here and All Roles"]);
    expect(find(audit, "member-overwrites").items[0]).toContain(id(901));
    expect(find(audit, "stale-overwrites").title).toBe("1 channel permission for people who left");
  });

  it("reads @everyone's view of a channel from its own settings first", () => {
    const everyone = { id: GUILD, permissions: P.ViewChannel };
    expect(everyoneCanView({ overwrites: [] }, everyone)).toBe(true);
    expect(everyoneCanView({ overwrites: [{ id: GUILD, allow: 0n, deny: P.ViewChannel }] }, everyone)).toBe(false);
    expect(everyoneCanView({ overwrites: [{ id: GUILD, allow: P.ViewChannel, deny: 0n }] }, { id: GUILD, permissions: 0n })).toBe(true);
  });

  it("checks the safety settings", () => {
    const snapshot = tidy({ autoModRules: [], onboarding: { enabled: false } });
    Object.assign(snapshot.guild, { verificationLevel: 0, explicitContentFilter: 0, mfaLevel: 0, defaultMessageNotifications: 0, widgetEnabled: true, safetyAlertsChannelId: null, features: ["COMMUNITY", "RAID_ALERTS_DISABLED"] });
    const audit = auditServer(snapshot);
    expect(ids(audit)).toEqual(expect.arrayContaining(["verification-none", "content-filter-off", "no-2fa", "notify-all", "widget-on", "community-channels", "raid-alerts-off", "onboarding-off", "rules-screening-off", "automod-none"]));
    // Rabble's own automod is off too, so nothing filters messages.
    expect(find(audit, "automod-none").severity).toBe(Severity.MEDIUM);
    snapshot.rabble.settings[Setting.AUTOMOD] = { enabled: true };
    expect(find(auditServer(snapshot), "automod-none").severity).toBe(Severity.LOW);
    expect(ids(auditServer(tidy({ guild: { ...tidy().guild, features: [] } })))).toContain("not-community");
  });

  it("checks invites and webhooks, and says what it couldn't read", () => {
    const snapshot = tidy({
      invites: [
        { code: "a", maxAge: 0, maxUses: 0, uses: 4, inviterId: OWNER, inviterName: "owner" },
        { code: "b", maxAge: 0, maxUses: 0, uses: 9, inviterId: id(999), inviterName: "gone" },
      ],
      webhooks: [
        { id: "1", name: "News", channelId: id(52), type: 1, ownerId: id(999), ownerName: "gone", ownerIsBot: false },
        { id: "2", name: "Deploys", channelId: id(52), type: 1, ownerId: OWNER, ownerName: "owner", ownerIsBot: false },
        { id: "3", name: "Rabble logs", channelId: id(50), type: 1, ownerId: BOT, ownerName: "Rabble", ownerIsBot: true },
      ],
    });
    const audit = auditServer(snapshot);
    expect(find(audit, "orphan-invites").items).toEqual(["b by gone (9 uses)"]);
    expect(find(audit, "permanent-invites").items).toHaveLength(2);
    expect(find(audit, "orphan-webhooks").items).toEqual(["News in #general, made by gone"]);
    expect(find(audit, "personal-webhooks").items).toEqual(["Deploys in #general, made by owner"]);

    const blind = auditServer(tidy({ invites: null, webhooks: null, autoModRules: null }));
    expect(ids(blind)).toEqual(["unchecked-AutoMod rules", "unchecked-invites", "unchecked-webhooks"]);
    expect(blind.score).toBe(100);
    expect(blind.facts).toMatchObject({ webhooks: null, invites: null });
  });

  it("reports Rabble's own setup gaps", () => {
    const snapshot = tidy();
    snapshot.rabble.settings = {};
    snapshot.rabble.problems = {
      checked: true,
      features: [
        { feature: "logging", channelId: id(50), missing: ["SendMessages"], optional: false },
        { feature: "logging", channelId: id(50), missing: ["ManageWebhooks"], optional: true },
      ],
      rolesTooHigh: [{ roleId: id(1), use: "autorole", page: "roles" }],
    };
    snapshot.bot.permissions = P.Administrator;
    const audit = auditServer(snapshot);
    expect(find(audit, "rabble-permissions").items[0]).toMatch(/missing Send Messages in #bot-logs$/);
    expect(find(audit, "rabble-optional-permissions").items).toHaveLength(1);
    expect(find(audit, "rabble-role-order").items[0]).toContain("@Admin");
    expect(ids(audit)).toEqual(expect.arrayContaining(["rabble-admin", "no-logs", "anti-nuke-off", "join-gate-off", "no-mod-role"]));
  });

  it("checks what @everyone can do day to day", () => {
    const snapshot = tidy();
    snapshot.roles[0].permissions |= P.SendTTSMessages | P.UseExternalApps | P.CreateInstantInvite | P.EmbedLinks | P.AttachFiles;
    snapshot.guild.verificationLevel = 1;
    const audit = auditServer(snapshot);
    expect(find(audit, "everyone-extras").items.map((item) => item.split(":")[0])).toEqual(["Send Text-to-Speech Messages", "Use External Apps"]);
    expect(find(audit, "everyone-invites").severity).toBe(Severity.INFO);
    expect(find(audit, "everyone-links").severity).toBe(Severity.LOW);
  });

  it("flags staff roles Rabble hands out, settings pointing at deleted things and wide dashboard roles", () => {
    const snapshot = tidy();
    snapshot.roles.push(role(5, "Helper", 3, P.ManageMessages));
    Object.assign(snapshot.rabble.settings, {
      [Setting.AUTOROLES]: [id(5), id(4), id(999)],
      [Setting.ROLE_PANELS]: [{ roles: [{ roleId: id(2) }] }],
      [Setting.MOD_LOG_CHANNEL]: id(998),
      [Setting.DASHBOARD_ROLES]: [id(4), id(2)],
    });
    const audit = auditServer(snapshot);
    expect(find(audit, "given-roles-strong")).toMatchObject({ severity: Severity.HIGH });
    expect(find(audit, "given-roles-strong").items).toEqual(["@Helper (given to every new member): Manage Messages", "@Moderator (self-serve on a role panel): Ban Members, Kick Members, Timeout Members, Manage Messages"]);
    expect(find(audit, "settings-gone").items).toEqual([`Autorole: role ${id(999)} no longer exists`, `Mod-log channel: channel ${id(998)} no longer exists`]);
    expect(find(audit, "dashboard-roles-wide").items).toEqual(["@Member (150 members)"]);
  });

  it("checks announcement, age-restricted, hidden and quiet channels", () => {
    const snapshot = tidy();
    const day = 24 * 60 * 60 * 1000;
    snapshot.channels.push(
      channel(70, "news", { type: 5 }),
      channel(71, "after-dark", { nsfw: true }),
      channel(72, "secret", { botCanView: false }),
      channel(73, "old-event", { lastMessageAt: snapshot.takenAt - 200 * day }),
      channel(74, "lively", { lastMessageAt: snapshot.takenAt - day }),
    );
    const audit = auditServer(snapshot);
    expect(find(audit, "announcements-open").items).toEqual(["#news"]);
    expect(find(audit, "nsfw-open").items).toEqual(["#after-dark"]);
    expect(find(audit, "rabble-blind").items).toEqual(["#secret"]);
    expect(find(audit, "quiet-channels").items).toEqual(["#old-event: last message 200 days ago"]);
  });

  it("lists staff, members and bots, and flags thin cover and new staff", () => {
    const day = 24 * 60 * 60 * 1000;
    const snapshot = tidy();
    snapshot.staff = [
      { id: OWNER, name: "owner", owner: true, permissions: P.Administrator, topRole: "Admin", joinedAt: 0 },
      { id: id(901), name: "newmod", owner: false, permissions: P.BanMembers, topRole: "Moderator", joinedAt: snapshot.takenAt - 3 * day },
    ];
    snapshot.memberStats = { humans: 190, bots: 10, noRoles: 20, pending: 4, newAccounts: 40, timedOut: 1 };
    snapshot.bots[0].joinedAt = snapshot.takenAt - 2 * day;
    const audit = auditServer(snapshot);
    expect(find(audit, "staff-roster").items).toEqual([`owner (${OWNER}), owner, top role @Admin: Administrator`, `newmod (${id(901)}), top role @Moderator: Ban Members`]);
    expect(find(audit, "new-staff").items[0]).toContain("joined 3 days ago");
    expect(find(audit, "many-new-accounts")).toMatchObject({ severity: Severity.MEDIUM });
    expect(find(audit, "many-new-accounts").items).toContain("40 accounts younger than 7 days (21%)");
    expect(find(audit, "bot-roster").items).toEqual(["Rabble, added 2 days ago: Manage Roles"]);

    snapshot.staff = [snapshot.staff[0]];
    snapshot.memberStats.newAccounts = 2;
    const alone = auditServer(snapshot);
    expect(find(alone, "no-moderators").severity).toBe(Severity.MEDIUM);
    expect(find(alone, "member-makeup").severity).toBe(Severity.INFO);

    snapshot.guild.memberCount = 5000;
    snapshot.staff.push({ id: id(902), name: "mod", owner: false, permissions: P.KickMembers, topRole: "Moderator", joinedAt: 0 });
    expect(find(auditServer(snapshot), "few-moderators").severity).toBe(Severity.LOW);
  });

  it("summarises the audit log and flags recent access changes and bursts", () => {
    const hour = 60 * 60 * 1000;
    const snapshot = tidy();
    const at = snapshot.takenAt;
    const entry = (action, executorName, hoursAgo, extra = {}) => ({ action, executorId: id(1), executorName, targetId: id(2), targetName: "target", createdAt: at - hoursAgo * hour, permissionChange: false, ...extra });
    snapshot.auditLog = [
      ...Array.from({ length: 12 }, () => entry("MemberBanAdd", "rogue", 2)),
      entry("MemberBanAdd", "calm", 3),
      entry("BotAdd", "owner", 30, { targetName: "NewBot" }),
      entry("RoleUpdate", "owner", 40, { targetName: "Moderator", permissionChange: true }),
      entry("RoleUpdate", "owner", 41, { targetName: "Member" }),
      entry("WebhookCreate", "owner", 24 * 9),
    ];
    const audit = auditServer(snapshot);
    expect(find(audit, "recent-activity").title).toBe("Last 17 audit-log entries (9 days)");
    expect(find(audit, "recent-activity").items[0]).toBe("Member Ban Add: 13 (rogue 12, calm 1)");
    expect(find(audit, "recent-sensitive").items).toEqual(["2026-12-05 owner added the bot NewBot", "2026-12-05 owner changed the permissions of role Moderator"]);
    expect(find(audit, "destructive-burst")).toMatchObject({ severity: Severity.MEDIUM, items: ["rogue: 12 bans, kicks or deletions"] });
    expect(ids(auditServer(tidy({ auditLog: null })))).toEqual(["unchecked-audit log"]);
    expect(ids(auditServer(tidy({ auditLog: [] })))).toEqual([]);
  });

  it("scores and grades", () => {
    expect(scoreOf([{ severity: "critical" }, { severity: "high" }, { severity: "medium" }, { severity: "low" }, { severity: "info" }])).toBe(68);
    expect(scoreOf(Array.from({ length: 9 }, () => ({ severity: "critical" })))).toBe(0);
    expect([95, 80, 60, 45, 10].map(gradeOf)).toEqual(["A", "B", "C", "D", "F"]);
  });

  it("strips Markdown from names", () => {
    const snapshot = tidy();
    snapshot.roles.push(role(5, "**`evil`**", 20, 0n));
    expect(find(auditServer(snapshot), "roles-above-staff").items[0]).toBe("@evil (3 members)");
  });
});

describe("ways in, and what Discord has flagged", () => {
  it("flags invite links that hand out staff roles, and notes the ones that give ordinary roles", () => {
    const snapshot = tidy();
    snapshot.roles.push(role(5, "Helper", 3, P.ManageMessages), role(6, "Partner", 2, 0n));
    snapshot.invites = [
      { code: "main", maxAge: 0, maxUses: 0, uses: 40, inviterId: OWNER, inviterName: "owner", roles: [] },
      { code: "staff", maxAge: 0, maxUses: 5, uses: 2, inviterId: OWNER, inviterName: "owner", roles: [{ id: id(5), name: "Helper" }] },
      { code: "partner", maxAge: 0, maxUses: 5, uses: 9, inviterId: OWNER, inviterName: "owner", roles: [{ id: id(6), name: "Partner" }, { id: id(404), name: "Gone" }] },
    ];
    let audit = auditServer(snapshot);
    expect(find(audit, "invite-roles-strong")).toMatchObject({ severity: "high", area: "Invites, webhooks, bots and recent changes", items: ["staff by owner gives @Helper: Manage Messages (2 uses)"] });
    expect(find(audit, "invite-roles")).toMatchObject({ severity: "info", title: "1 invite link gives a role on joining", items: ["partner by owner gives @Partner (9 uses)", "partner by owner gives @Gone (9 uses)"] });
    // A role that can kick, ban or change the server makes it critical.
    snapshot.invites[1].roles = [{ id: id(2), name: "Moderator" }];
    audit = auditServer(snapshot);
    expect(find(audit, "invite-roles-strong").severity).toBe("critical");
    expect(find(audit, "invite-roles-strong").items[0]).toContain("gives @Moderator: Ban Members, Kick Members");
    // Nothing to say when no link gives a role, or when invites couldn't be read.
    expect(auditServer(tidy()).passes).toContain("No invite link gives out a role.");
    expect(ids(auditServer(tidy({ invites: null })))).not.toContain("invite-roles");
  });

  it("says who can prune members when that doesn't need Administrator", () => {
    const snapshot = tidy();
    snapshot.roles.push(role(5, "Manager", 9, P.ManageGuild | P.KickMembers, { members: 4 }));
    expect(find(auditServer(snapshot), "prune-open")).toMatchObject({ severity: "low", area: "Staff and members", items: ["@Manager (4 members)"] });
    // With the staff list, it names the people: the two permissions can come from different roles.
    snapshot.staff = [
      { id: OWNER, name: "owner", owner: true, permissions: P.Administrator, topRole: "Admin" },
      { id: id(901), name: "pat", owner: false, permissions: P.ManageGuild | P.KickMembers, topRole: "Manager" },
      { id: id(902), name: "kim", owner: false, permissions: P.KickMembers, topRole: "Moderator" },
      { id: id(903), name: "ad", owner: false, permissions: P.Administrator, topRole: "Admin" },
    ];
    expect(find(auditServer(snapshot), "prune-open").items).toEqual([`pat (${id(901)}), top role @Manager`]);
    expect(find(auditServer(snapshot), "prune-open").detail).toContain("1 person below Administrator");
    // The owner made it Administrator-only.
    snapshot.guild.features.push("PRUNE_REQUIRES_ADMIN");
    const audit = auditServer(snapshot);
    expect(ids(audit)).not.toContain("prune-open");
    expect(audit.passes).toContain("Pruning members needs Administrator.");
    expect(auditServer(tidy()).passes).toContain("Only Administrators can prune members.");
  });

  it("reports the raid, DM spam and paused DMs Discord itself has flagged", () => {
    const HOUR = 60 * 60 * 1000;
    const now = tidy().takenAt;
    const flagged = (incidents) => auditServer(tidy({ incidents }));
    expect(find(flagged({ raidDetectedAt: now - 5 * HOUR }), "raid-detected")).toMatchObject({ severity: "medium", area: "Safety settings", title: "Discord detected a raid in the last two days" });
    expect(find(flagged({ raidDetectedAt: now - 5 * HOUR }), "raid-detected").detail).toContain("5 hours ago (2026-12-06 19:00 UTC)");
    expect(find(flagged({ raidDetectedAt: now - 4 * 24 * HOUR }), "raid-detected")).toMatchObject({ severity: "info", title: "Discord detected a raid this week" });
    expect(ids(flagged({ raidDetectedAt: now - 9 * 24 * HOUR }))).not.toContain("raid-detected");
    expect(find(flagged({ dmSpamDetectedAt: now - HOUR }), "dm-spam-detected").severity).toBe("low");
    expect(find(flagged({ dmSpamDetectedAt: now - 3 * 24 * HOUR }), "dm-spam-detected").severity).toBe("info");
    expect(find(flagged({ dmsDisabledUntil: now + HOUR }), "dms-paused")).toMatchObject({ severity: "info" });
    expect(ids(flagged({ dmsDisabledUntil: now - HOUR }))).not.toContain("dms-paused");
    expect(flagged({}).passes).toContain("Discord has flagged no raid or DM spam here in the last 7 days.");
    expect(auditServer(tidy()).passes).toContain("Discord has flagged no raid or DM spam here in the last 7 days.");
  });

  it("attaches fixes to the widget, the raid alerts and statistics open to ordinary roles", () => {
    const snapshot = tidy();
    snapshot.guild.widgetEnabled = true;
    snapshot.guild.features.push("RAID_ALERTS_DISABLED");
    snapshot.roles.push(role(5, "Regular", 2, P.ViewGuildInsights | P.ViewCreatorMonetizationAnalytics), role(6, "Fan", 1, P.ViewGuildInsights));
    const audit = auditServer(snapshot);
    expect(find(audit, "widget-on").repair).toEqual([{ op: "widgetSet", enabled: false }]);
    expect(find(audit, "raid-alerts-off").repair).toEqual([{ op: "featureSet", feature: "RAID_ALERTS_DISABLED", on: false }]);
    expect(find(audit, "analytics-open").repair).toEqual([
      { op: "roleRemove", roleId: id(5), remove: P.ViewGuildInsights | P.ViewCreatorMonetizationAnalytics },
      { op: "roleRemove", roleId: id(6), remove: P.ViewGuildInsights },
    ]);
    // Each of them changes what someone can see or do.
    expect([find(audit, "widget-on"), find(audit, "raid-alerts-off"), find(audit, "analytics-open")].some((finding) => isSafe(finding.repair))).toBe(false);
  });
});

// Like the server that prompted this: one role ("+") holds Administrator for
// seven people, and roles without permissions above it show who is who.
function condensed() {
  const snapshot = tidy();
  snapshot.roles[1] = role(1, "+", 10, P.Administrator, { members: 7, staffMembers: 7 });
  snapshot.roles.push(role(10, "Owner", 20, 0n, { members: 4, staffMembers: 4 }), role(11, "Monarch(Admin)", 19, 0n, { members: 1, staffMembers: 1 }), role(12, "Xilent's color", 18, 0n, { members: 1, staffMembers: 0 }));
  snapshot.admins = Array.from({ length: 7 }, (_, n) => ({ id: id(900 + n), name: `admin${n}` }));
  return snapshot;
}
const people = (snapshot) => snapshot.admins.map((member) => personKey(GUILD, member.id));

describe("what the audit asks the people who run the server", () => {
  const pick = (chosen, offered) => ({ chosen, offered, at: 1 });
  const choice = (value, offered = []) => ({ value, offered, at: 1 });
  const question = (audit, questionId) => audit.questions.find((entry) => entry.id === questionId);

  it("keeps a question with its answer, and opens it again for what the answer didn't cover", () => {
    const options = [{ value: "a", label: "A", description: "first" }, { value: "b", label: "B", suggested: true }];
    // Never answered: nothing chosen, the audit's own guess ticked.
    let interview = createInterview({});
    let answer = interview.ask(Question.TITLES, { kind: "pick", title: "Which?", about: "About", detail: "Why", options });
    expect(answer).toMatchObject({ answered: false, open: true, value: null });
    expect([...answer.chosen]).toEqual([]);
    expect(answer.covers("a")).toBe(false);
    expect(interview.questions[0]).toMatchObject({ id: "titles", kind: "pick", title: "Which?", about: "About", detail: "Why", open: true, answered: false, subjects: ["a", "b"] });
    expect(interview.questions[0].options.map((option) => option.selected)).toEqual([false, true]);
    expect(answerText(interview.questions[0])).toBe("Not answered yet");
    // Answered for both.
    interview = createInterview({ titles: pick(["a"], ["a", "b"]) });
    answer = interview.ask(Question.TITLES, { kind: "pick", title: "Which?", options });
    expect(answer).toMatchObject({ answered: true, open: false });
    expect([...answer.chosen]).toEqual(["a"]);
    expect(interview.questions[0].options.map((option) => option.selected)).toEqual([true, false]);
    expect(answerText(interview.questions[0])).toBe("A");
    // Something new to choose from: open again, the old answer standing for the rest.
    answer = interview.ask(Question.PINGABLE, { kind: "pick", title: "Which?", options: [...options, { value: "c", label: "C", suggested: true }] });
    expect(answer).toMatchObject({ answered: false, open: true });
    interview = createInterview({ titles: pick([], ["a", "b"]) });
    answer = interview.ask(Question.TITLES, { kind: "pick", title: "Which?", options: [...options, { value: "c", label: "C", suggested: true }] });
    expect(answer).toMatchObject({ answered: true, open: true });
    expect([answer.covers("a"), answer.covers("c")]).toEqual([true, false]);
    expect(interview.questions[0].options.map((option) => option.selected)).toEqual([false, false, true]);
    expect(answerText({ ...interview.questions[0], options: interview.questions[0].options.slice(0, 2) })).toBe("None of them");

    // One answer of a few, about some subjects.
    interview = createInterview({ profile: choice("b", ["x"]), adminPeople: choice("gone", []) });
    answer = interview.ask(Question.PROFILE, { kind: "choice", title: "Kind?", options, subjects: ["x"] });
    expect(answer).toMatchObject({ answered: true, open: false, value: "b" });
    expect(interview.ask(Question.PROFILE, { kind: "choice", title: "Kind?", options, subjects: ["x", "y"] })).toMatchObject({ answered: true, open: true, value: "b" });
    // An answer the question no longer offers doesn't count.
    expect(interview.ask(Question.ADMIN_PEOPLE, { kind: "choice", title: "Why?", options })).toMatchObject({ answered: false, open: true, value: null });
    // Discord's limits for a form are kept.
    interview.ask(Question.NEW_STAFF, { kind: "choice", title: "t".repeat(80), about: "a".repeat(150), options: Array.from({ length: 14 }, (_, n) => ({ value: String(n), label: "l".repeat(140), description: "d".repeat(140) })) });
    const long = interview.questions.at(-1);
    expect([long.title.length, long.about.length, long.options.length, long.options[0].label.length, long.options[0].description.length]).toEqual([45, 100, 10, 100, 100]);
    interview.note("changed");
    expect(interview.notes).toEqual(["changed"]);
  });

  it("reads what a form sent back, and never saves a member by ID", () => {
    const interview = createInterview({});
    interview.ask(Question.PROFILE, { kind: "choice", title: "Kind?", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }], subjects: ["s"] });
    interview.ask(Question.TITLES, { kind: "pick", title: "Which?", options: [{ value: "1", label: "@One" }, { value: "2", label: "@Two" }] });
    const [kind, which] = interview.questions;
    expect(toAnswer(kind, ["b"], 9)).toEqual({ value: "b", offered: ["s"], at: 9 });
    // Not one of its choices, or none: no answer.
    expect(toAnswer(kind, ["zzz"])).toBeNull();
    expect(toAnswer(kind, [])).toBeNull();
    expect(toAnswer(which, ["2", "9", "2"], 9)).toEqual({ chosen: ["2"], offered: ["1", "2"], at: 9 });
    // Ticking nothing is an answer too.
    expect(toAnswer(which, [], 9)).toEqual({ chosen: [], offered: ["1", "2"], at: 9 });
    expect(personKey(GUILD, OWNER)).toMatch(/^p[0-9a-f]{12}$/);
    expect(personKey(GUILD, OWNER)).toBe(personKey(GUILD, OWNER));
    expect(personKey(GUILD, OWNER)).not.toBe(personKey(id(1), OWNER));
    expect(personKey(GUILD, OWNER)).not.toContain(OWNER);
    expect(cleanAnswers({ profile: choice("a"), titles: { chosen: ["1", 2, "1"], offered: "x" }, unknown: choice("a"), pingable: "junk", adminBots: null })).toEqual({ profile: choice("a"), titles: { chosen: ["1"], offered: [], at: 0 } });
    expect(cleanAnswers(null)).toEqual({});
    expect(questionForms(Array.from({ length: 7 }, (_, n) => n))).toEqual([[0, 1, 2, 3, 4], [5, 6]]);
  });

  it("always asks what kind of server it is, and weighs the safety findings by the answer", () => {
    const loose = () => {
      const snapshot = tidy({ autoModRules: [] });
      Object.assign(snapshot.guild, { verificationLevel: 0, features: ["RAID_ALERTS_DISABLED"] });
      snapshot.roles[0].permissions |= P.CreateInstantInvite;
      return snapshot;
    };
    const open = auditServer(loose());
    expect(question(open, "profile")).toMatchObject({ kind: "choice", title: "What kind of server is this?", open: true, answered: false });
    expect(question(open, "profile").options.map((option) => option.value)).toEqual(["public", "invited", "private", "team"]);
    expect(open.judged).toEqual([]);
    const severity = (audit) => Object.fromEntries(audit.findings.map((finding) => [finding.id, finding.severity]));
    expect(severity(open)).toMatchObject({ "verification-none": "high", "raid-alerts-off": "medium", "automod-none": "medium", "not-community": "info", "everyone-invites": "info" });
    // A public community is the yardstick: nothing changes.
    const publicly = auditServer(loose(), { answers: { profile: choice("public") } });
    expect(severity(publicly)).toEqual(severity(open));
    expect(publicly.judged).toEqual([]);
    expect(question(publicly, "profile")).toMatchObject({ open: false, answered: true });
    // Where everyone knows each other, guards against strangers matter less, and open invites more.
    const privately = auditServer(loose(), { answers: { profile: choice("private") } });
    expect(severity(privately)).toMatchObject({ "verification-none": "low", "raid-alerts-off": "low", "automod-none": "info", "everyone-invites": "low" });
    expect(ids(privately)).not.toContain("not-community");
    expect(find(privately, "verification-none").detail).toContain("Weighed for a private server, by your answer: it matters less here.");
    expect(find(privately, "everyone-invites").detail).toContain("it matters more here");
    expect(privately.judged).toEqual(["Kind of server: judged as a private server, so 3 findings matter less, 1 finding matters more, 1 finding doesn't apply."]);
    expect(privately.score).toBeGreaterThan(open.score);
    expect(severity(auditServer(loose(), { answers: { profile: choice("invited") } }))["verification-none"]).toBe("medium");
  });

  it("asks which roles above the staff are staff titles, and stops counting those as ordinary roles", () => {
    const open = auditServer(condensed());
    // Unanswered, it reads like the screenshot: three "ordinary" roles above every staff role.
    expect(find(open, "roles-above-staff").items).toEqual(["@Owner (4 members)", "@Monarch(Admin) (1 member)", "@Xilent's color (1 member)"]);
    expect(find(open, "rabble-reach").items).toEqual(["@Owner", "@Monarch(Admin)", "@Xilent's color"]);
    const asked = question(open, "titles");
    expect(asked).toMatchObject({ kind: "pick", title: "Which of these roles are staff titles?", open: true });
    // Where every holder is staff, the audit guesses a title; a colour role it leaves unticked.
    expect(asked.options.map((option) => [option.label, option.description, option.selected])).toEqual([
      ["@Owner", "4 members · all staff", true],
      ["@Monarch(Admin)", "1 member · all staff", true],
      ["@Xilent's color", "1 member · 0 of them staff", false],
    ]);
    // The guess isn't an answer: nothing changes until it is confirmed.
    expect(open.judged).toEqual([]);

    const offered = [id(10), id(11), id(12)];
    const answered = auditServer(condensed(), { answers: { titles: pick([id(10), id(11)], offered) } });
    expect(find(answered, "roles-above-staff").items).toEqual(["@Xilent's color (1 member)"]);
    expect(find(answered, "rabble-reach").items).toEqual(["@Xilent's color"]);
    expect(answered.passes).toContain("2 roles above the staff roles are staff titles: @Owner, @Monarch(Admin).");
    expect(answered.judged).toContain("Staff titles: @Owner, @Monarch(Admin) show rank, so they are no longer counted as ordinary roles above the staff.");
    expect(ids(answered)).not.toContain("titles-without-power");
    expect(question(answered, "titles")).toMatchObject({ open: false, answered: true });
    expect(answerText(question(answered, "titles"))).toBe("@Owner, @Monarch(Admin)");

    // A title held by someone without staff permissions is a finding of its own.
    const all = auditServer(condensed(), { answers: { titles: pick(offered, offered) } });
    expect(ids(all)).not.toContain("roles-above-staff");
    expect(ids(all)).not.toContain("rabble-reach");
    expect(find(all, "titles-without-power")).toMatchObject({ severity: "low", items: ["@Xilent's color: 1 of 1 holder without staff permissions"] });

    // A new role up there opens the question again; the answer stands for the rest.
    const grown = condensed();
    grown.roles.push(role(13, "Legend", 17, 0n, { members: 2, staffMembers: 0 }));
    const later = auditServer(grown, { answers: { titles: pick([id(10), id(11)], offered) } });
    expect(question(later, "titles").open).toBe(true);
    expect(find(later, "roles-above-staff").items).toEqual(["@Xilent's color (1 member)", "@Legend (2 members)"]);
    // Without the member list nothing is guessed.
    const blind = condensed();
    blind.roles.forEach((entry) => delete entry.staffMembers);
    expect(question(auditServer(blind), "titles").options.map((option) => [option.description, option.selected])).toEqual([["4 members", false], ["1 member", false], ["1 member", false]]);
    // No such roles: no question.
    expect(question(auditServer(tidy()), "titles")).toBeUndefined();
  });

  it("asks why many people hold Administrator, and judges the spread by the reason", () => {
    const open = auditServer(condensed());
    expect(find(open, "admin-spread")).toMatchObject({ severity: "medium", title: "Administrator is spread widely" });
    expect(find(open, "admin-spread").detail).toContain("1 role gives Administrator, held by 7 people besides the owner.");
    expect(question(open, "adminPeople")).toMatchObject({ kind: "choice", about: "7 people besides the owner, through 1 role.", open: true });
    const judged = (value, change = () => {}) => {
      const snapshot = condensed();
      change(snapshot);
      return auditServer(snapshot, { answers: { adminPeople: choice(value, people(condensed())) } });
    };
    // They all need it: information, as long as staff must use 2FA.
    expect(find(judged("needed"), "admin-spread")).toMatchObject({ severity: "info", title: "Administrator is held by several people, by design" });
    expect(judged("needed").judged).toContain("Administrator: held by several people by design, so it counts as information.");
    const noTwoFactor = judged("needed", (snapshot) => {
      snapshot.guild.mfaLevel = 0;
    });
    expect(find(noTwoFactor, "admin-spread")).toMatchObject({ severity: "low" });
    expect(find(noTwoFactor, "admin-spread").fix).toContain("Require 2FA for moderator actions");
    expect(find(judged("simpler"), "admin-spread")).toMatchObject({ severity: "medium" });
    expect(find(judged("simpler"), "admin-spread").fix).toContain("Make a role with the permissions they actually use");
    expect(find(judged("stale"), "admin-spread")).toMatchObject({ severity: "high", title: "People hold Administrator who no longer need it" });
    expect(find(judged("unsure"), "admin-spread").detail).toContain("You said nobody has gone through the list.");
    // Someone new holds it: the old reason no longer covers everyone.
    const grown = judged("needed", (snapshot) => {
      snapshot.admins.push({ id: id(950), name: "newcomer" });
    });
    expect(find(grown, "admin-spread")).toMatchObject({ severity: "medium", title: "Administrator is spread widely" });
    expect(find(grown, "admin-spread").detail).toContain("Someone new holds it since you answered why.");
    expect(question(grown, "adminPeople")).toMatchObject({ open: true, answered: true });
    // Someone fewer: it still stands.
    const shrunk = judged("needed", (snapshot) => {
      snapshot.admins.pop();
    });
    expect(find(shrunk, "admin-spread").severity).toBe("info");
    // The saved answer names nobody.
    expect(JSON.stringify(people(condensed()))).not.toContain(id(900));
    // A few admins: nothing to ask.
    expect(question(auditServer(tidy()), "adminPeople")).toBeUndefined();
  });

  it("asks which roles are meant to give Administrator, and offers to switch it off on the rest", () => {
    const several = () => {
      const snapshot = tidy();
      snapshot.roles.push(role(5, "Co-owner", 12, P.Administrator, { members: 1 }), role(6, "Old admin", 11, P.Administrator | P.KickMembers, { members: 2 }));
      return snapshot;
    };
    const open = auditServer(several());
    expect(question(open, "adminRoles")).toMatchObject({ kind: "pick", about: "3 roles give it now. Untick any that shouldn't.", open: true });
    // Until told otherwise, each is taken to be meant.
    expect(question(open, "adminRoles").options.map((option) => [option.label, option.description, option.selected])).toEqual([["@Co-owner", "1 member · position 12", true], ["@Old admin", "2 members · position 11", true], ["@Admin", "1 member · position 10", true]]);
    expect(ids(open)).not.toContain("admin-roles-unwanted");
    const offered = [id(5), id(6), id(1)];
    const answered = auditServer(several(), { answers: { adminRoles: pick([id(5), id(1)], offered) } });
    expect(find(answered, "admin-roles-unwanted")).toMatchObject({ severity: "high", items: ["@Old admin (2 members)"] });
    // Only Administrator comes off: the role keeps its other permissions.
    expect(find(answered, "admin-roles-unwanted").repair).toEqual([{ op: "roleRemove", roleId: id(6), remove: P.Administrator }]);
    expect(isSafe(find(answered, "admin-roles-unwanted").repair)).toBe(false);
    expect(answered.judged).toContain("Administrator roles: @Old admin isn't meant to give it, so it is flagged with a fix.");
    const allMeant = auditServer(several(), { answers: { adminRoles: pick(offered, offered) } });
    expect(ids(allMeant)).not.toContain("admin-roles-unwanted");
    expect(allMeant.judged).toContain("Administrator roles: all 3 are meant to give it.");
    // One Administrator role: nothing to choose between.
    expect(question(auditServer(tidy()), "adminRoles")).toBeUndefined();
  });

  it("asks which widely held roles, bots, channels and pingable roles are that way on purpose", () => {
    const snapshot = () => {
      const made = tidy();
      made.roles.push(role(5, "Member", 3, P.KickMembers, { members: 120 }), role(6, "Helper", 2, P.ManageMessages, { members: 90 }), role(7, "LFG", 1, 0n, { members: 80, mentionable: true }), role(8, "News", 1, 0n, { members: 70, mentionable: true }));
      made.bots.push({ id: id(700), name: "Music", permissions: P.Administrator, verified: true }, { id: id(701), name: "Shady", permissions: P.Administrator, verified: false });
      made.channels.push(channel(60, "mod-help"), channel(61, "staff-chat"));
      return made;
    };
    const open = auditServer(snapshot());
    expect(find(open, "wide-critical")).toMatchObject({ items: ["@Member: 120 members (60%) with Kick Members"], repair: [] });
    expect(find(open, "wide-staff").items).toEqual(["@Helper: 90 members (45%) with Manage Messages"]);
    expect(find(open, "admin-bots").items).toEqual(["Music", "Shady (not a verified bot)"]);
    expect(find(open, "staff-channels-visible").items).toEqual(["#mod-help: visible to @everyone", "#staff-chat: visible to @everyone"]);
    expect(find(open, "pingable-roles").items).toEqual(["@LFG (80 members)", "@News (70 members)"]);
    expect(open.questions.filter((entry) => entry.kind === "pick").map((entry) => [entry.id, entry.options.map((option) => option.label)])).toEqual([
      ["wideRoles", ["@Member", "@Helper"]],
      ["pingable", ["@LFG", "@News"]],
      ["adminBots", ["Music", "Shady (not a verified bot)"]],
      ["publicChannels", ["#mod-help", "#staff-chat"]],
    ]);
    expect(question(open, "wideRoles").options[0].description).toBe("120 members (60%) · Kick Members");

    const answered = auditServer(snapshot(), {
      answers: {
        wideRoles: pick([id(6)], [id(5), id(6)]),
        pingable: pick([id(7)], [id(7), id(8)]),
        adminBots: pick([id(700)], [id(700), id(701)]),
        publicChannels: pick([id(60)], [id(60), id(61)]),
      },
    });
    // Meant: no longer flagged. Not meant: still flagged, now with a fix for exactly those permissions.
    expect(ids(answered)).not.toContain("wide-staff");
    expect(find(answered, "wide-critical").detail).toContain("You said these aren't meant to hold them.");
    expect(find(answered, "wide-critical").repair).toEqual([{ op: "roleRemove", roleId: id(5), remove: P.KickMembers }]);
    expect(find(answered, "pingable-roles")).toMatchObject({ items: ["@News (70 members)"], repair: [{ op: "roleMentionable", roleId: id(8), value: false }] });
    expect(find(answered, "admin-bots")).toMatchObject({ severity: "high", title: "1 bot with Administrator", items: ["Shady (not a verified bot)"] });
    expect(find(answered, "admin-bots").detail).toContain("You said these don't.");
    expect(find(answered, "admin-bots-accepted")).toMatchObject({ severity: "low", items: ["Music"] });
    expect(find(answered, "staff-channels-visible").items).toEqual(["#staff-chat: visible to @everyone"]);
    expect(find(answered, "staff-channels-visible").detail).toContain("you said they aren't public on purpose");
    expect(answered.judged).toEqual([
      "Big roles: @Helper is meant to hold staff permissions, so it isn't flagged.",
      "Pingable roles: @LFG is meant to be pinged by anyone, so it isn't flagged.",
      "Bots: Music needs Administrator by your answer, so it counts as a low finding.",
      "Channels: #mod-help is public on purpose, so it isn't flagged.",
    ]);
    expect(answered.passes).toEqual(expect.arrayContaining(["1 widely held role keeps its staff permissions by design: @Helper.", "1 large role can be pinged by anyone, by design: @LFG."]));
    expect(answered.score).toBeGreaterThan(open.score);
    expect(answered.questions.every((entry) => entry.id === "profile" || !entry.open)).toBe(true);
  });

  it("asks whether new staff are known, and judges them by the answer", () => {
    const hired = () => {
      const snapshot = tidy();
      snapshot.staff = [
        { id: OWNER, name: "owner", owner: true, permissions: P.Administrator, topRole: "Admin", joinedAt: Date.UTC(2024, 0, 1) },
        { id: id(901), name: "newmod", owner: false, permissions: P.KickMembers | P.BanMembers, topRole: "Moderator", joinedAt: snapshot.takenAt - 3 * 24 * 60 * 60 * 1000 },
      ];
      return snapshot;
    };
    const known = [personKey(GUILD, id(901))];
    expect(find(auditServer(hired()), "new-staff").severity).toBe("medium");
    expect(question(auditServer(hired()), "newStaff")).toMatchObject({ kind: "choice", about: "1 person with server-control permissions joined in the last 30 days.", subjects: known });
    expect(find(auditServer(hired(), { answers: { newStaff: choice("yes", known) } }), "new-staff")).toMatchObject({ severity: "info", title: "New staff with server-control permissions, known to you" });
    expect(find(auditServer(hired(), { answers: { newStaff: choice("no", known) } }), "new-staff")).toMatchObject({ severity: "high" });
    expect(find(auditServer(hired(), { answers: { newStaff: choice("some", known) } }), "new-staff").detail).toContain("You said you couldn't vouch for all of them.");
    // "Yes" was about someone else: it doesn't vouch for this newcomer.
    const stale = auditServer(hired(), { answers: { newStaff: choice("yes", [personKey(GUILD, id(555))]) } });
    expect(find(stale, "new-staff").severity).toBe("medium");
    expect(question(stale, "newStaff").open).toBe(true);
  });

  it("builds the form: a radio group for one answer, checkboxes for several, a menu for many or when Discord turns those down", () => {
    const interview = createInterview({ profile: choice("b") });
    interview.ask(Question.PROFILE, { kind: "choice", title: "Kind?", about: "By who gets in.", options: [{ value: "a", label: "A", description: "first" }, { value: "b", label: "B" }] });
    interview.ask(Question.TITLES, { kind: "pick", title: "Which?", options: [{ value: "1", label: "@One", suggested: true }, { value: "2", label: "@Two" }] });
    interview.ask(Question.PINGABLE, { kind: "pick", title: "Many?", options: Array.from({ length: 14 }, (_, n) => ({ value: String(n), label: `@R${n}` })) });
    const form = questionForm({ customId: "saudit:abc:answer:profile,titles,pingable", title: "About this server", questions: interview.questions }).toJSON();
    expect(form).toMatchObject({ custom_id: "saudit:abc:answer:profile,titles,pingable", title: "About this server" });
    expect(form.components.map((part) => [part.type, part.label, part.description, part.component.type, part.component.custom_id])).toEqual([
      [ComponentType.Label, "Kind?", "By who gets in.", ComponentType.RadioGroup, "profile"],
      [ComponentType.Label, "Which?", undefined, ComponentType.CheckboxGroup, "titles"],
      [ComponentType.Label, "Many?", undefined, ComponentType.StringSelect, "pingable"],
    ]);
    // The standing answer, or the audit's guess, is ticked already.
    expect(form.components[0].component).toMatchObject({ required: true, options: [{ label: "A", value: "a", description: "first", default: false }, { label: "B", value: "b", default: true }] });
    expect(form.components[1].component).toMatchObject({ required: false, min_values: 0, max_values: 2, options: [{ value: "1", default: true }, { value: "2", default: false }] });
    expect(form.components[2].component).toMatchObject({ required: false, min_values: 0, max_values: 14 });
    const plain = questionForm({ customId: "x", title: "About this server", questions: interview.questions, plain: true }).toJSON();
    expect(plain.components.map((part) => part.component.type)).toEqual([ComponentType.StringSelect, ComponentType.StringSelect, ComponentType.StringSelect]);
    expect(plain.components[0].component).toMatchObject({ required: true, min_values: 1, max_values: 1 });
    expect(plain.components[0].component.options[1]).toMatchObject({ value: "b", default: true });

    // What comes back, whichever kind of field it was.
    const sent = { fields: { fields: new Map([["profile", { value: "a" }], ["titles", { values: ["1", "2"] }], ["pingable", { values: [] }]]) } };
    expect(interview.questions.map((entry) => formValues(sent, entry))).toEqual([["a"], ["1", "2"], []]);
    expect(formValues({ fields: { fields: new Map() } }, interview.questions[0])).toBeNull();
    expect(formValues({}, interview.questions[0])).toBeNull();
  });

  it("shows the questions on the card and in both files, with what the answers changed", () => {
    const snapshot = condensed();
    const home = { id: GUILD, name: "Home" };
    const view = (audit, page) => card({ color: auditColor(audit), parts: page.parts({ fixButton: (number) => fixButton("abcdef123456", number) }) });
    const open = auditServer(snapshot);
    const pages = auditPages(open, home, snapshot);
    expect(textOf(view(open, pages[0]))).toContain("❓ **3 questions** about how this server is run are waiting for you.");
    const asked = view(open, pages.find((page) => page.section === "questions"));
    expect(textOf(asked)).toContain("## 🗣️ How the server is run: Home");
    expect(textOf(asked)).toContain("**3 to answer.**");
    expect(foldsOf(asked).map((item) => [item.label, item.description, item.expanded])).toEqual([
      ["1. What kind of server is this?", "❓ Not answered yet", true],
      ["2. Why do this many people hold Administrator?", "❓ Not answered yet", true],
      ["3. Which of these roles are staff titles?", "❓ Not answered yet", true],
    ]);
    expect(fold(asked, "3. Which of these roles are staff titles?").text).toContain("☑ @Owner · 4 members · all staff\n☑ @Monarch(Admin) · 1 member · all staff\n☐ @Xilent's color · 1 member · 0 of them staff");
    expect(fold(asked, "3. Which of these roles are staff titles?").text).toContain("The ticks below are the audit's own guess");
    expect(fold(asked, "1. What kind of server is this?").text).toContain("○ Private server · Friends, or a group who all know each other.");

    const answers = { profile: choice("private"), adminPeople: choice("needed", people(snapshot)), titles: pick([id(10), id(11)], [id(10), id(11), id(12)]) };
    const answered = auditServer(snapshot, { answers });
    const after = auditPages(answered, home, snapshot);
    const overview = view(answered, after[0]);
    expect(textOf(overview)).toContain("🗣️ Judged by your answers to 3 questions about how this server is run.");
    expect(fold(overview, "🗣️ What your answers changed")).toMatchObject({ description: "2 changes", expanded: true });
    expect(fold(overview, "🗣️ What your answers changed").text).toContain("• Staff titles: @Owner, @Monarch(Admin) show rank");
    const settled = view(answered, after.find((page) => page.section === "questions"));
    expect(foldsOf(settled).map((item) => [item.description, item.expanded])).toEqual([["✅ Answered", false], ["✅ Answered", false], ["✅ Answered", false]]);
    expect(fold(settled, "1. What kind of server is this?").text).toContain("**Your answer:** Private server");
    expect(fold(settled, "1. What kind of server is this?").text).toContain("◉ Private server");
    const markdown = auditMarkdown(answered, home, { snapshot });
    expect(markdown).toContain("## How the server is run");
    expect(markdown).toContain("### Which of these roles are staff titles?");
    expect(markdown).toContain("**Answer:** @Owner, @Monarch(Admin)");
    expect(markdown).toContain("### What the answers changed");
    const html = auditHtml(answered, home, { snapshot });
    expect(html).toContain('<h2 id="questions">How the server is run</h2>');
    expect(html).toContain("<strong>Answer:</strong> They run the server together");
    expect(html).toContain("<h3>Which of these roles are staff titles?</h3>");
  });

  it("names the buttons under the overview by what is left to answer", () => {
    const labels = (options) => overviewRow("abc", options).toJSON().components.map((button) => [button.label, button.custom_id, button.style]);
    const questions = (waiting, answered) => [...Array.from({ length: waiting }, () => ({ open: true })), ...Array.from({ length: answered }, () => ({ open: false }))];
    expect(labels()).toEqual([["Report files", "saudit:abc:files", 2]]);
    expect(labels({ forms: questionForms(questions(2, 1)), safeFixes: 3 })).toEqual([["Report files", "saudit:abc:files", 2], ["Answer questions (2 to answer)", "saudit:abc:ask:0", 1], ["Fix all safe (3)", "saudit:abc:fixsafe", 3]]);
    expect(labels({ forms: questionForms(questions(0, 3)), safeFixes: 1 })).toEqual([["Report files", "saudit:abc:files", 2], ["Change answers", "saudit:abc:ask:0", 2]]);
    // More than one form holds: a button each.
    expect(labels({ forms: questionForms(questions(5, 3)) }).slice(1)).toEqual([["Questions 1 to 5 (5 to answer)", "saudit:abc:ask:0", 1], ["Questions 6 to 8", "saudit:abc:ask:1", 2]]);
  });
});

describe("consistency checks", () => {
  it("finds permissions repeated on roles and offers a fix that changes nobody's access", () => {
    const snapshot = tidy();
    snapshot.roles.push(role(5, "Regular", 2, P.SendMessages | P.AttachFiles), role(6, "Helper", 6, P.ViewChannel | P.ManageMessages), role(7, "Trial Mod", 5, P.ManageMessages));
    const audit = auditServer(snapshot);
    const repeated = find(audit, "repeated-role-permissions");
    expect(repeated.items).toEqual(["@Helper: 1 repeated (View Channels)", "@Regular: 1 repeated (Send Messages)"]);
    expect(repeated.repair).toEqual([
      { op: "roleRemove", roleId: id(6), remove: P.ViewChannel, safe: true },
      { op: "roleRemove", roleId: id(5), remove: P.SendMessages, safe: true },
    ]);
    expect(isSafe(repeated.repair)).toBe(true);
    expect(find(audit, "identical-staff-roles").items).toEqual(["@Helper, @Trial Mod: Manage Messages"]);
  });

  it("finds cosmetic roles with permissions, by Rabble's settings and by name", () => {
    const snapshot = tidy();
    snapshot.roles.push(role(5, "Crimson", 2, P.AttachFiles), role(6, "Level 10", 2, P.SendMessages | P.EmbedLinks), role(7, "Event Pings", 2, P.MentionEveryone), role(8, "she/her", 2, 0n), role(9, "Sunset", 2, P.ChangeNickname), role(10, "Artist", 2, P.AttachFiles));
    snapshot.rabble.settings[Setting.COLORS] = [{ roleId: id(9) }];
    const cosmetic = find(auditServer(snapshot), "cosmetic-role-permissions");
    expect(cosmetic.severity).toBe(Severity.MEDIUM);
    expect(cosmetic.items).toEqual(["@Crimson (by its name): Attach Files", "@Level 10 (by its name): Embed Links", "@Event Pings (by its name): Mention @everyone, @here and All Roles", "@Sunset (color role): Change Nickname"]);
    expect(cosmetic.repair[0]).toEqual({ op: "roleRemove", roleId: id(5), remove: P.AttachFiles });
    expect(isSafe(cosmetic.repair)).toBe(false);
  });

  it("finds channel permission entries that do nothing, and leaves the ones that matter", () => {
    const snapshot = tidy();
    snapshot.roles.push(role(5, "Muted", 2, 0n), role(6, "Verified", 2, P.AttachFiles));
    snapshot.channels.push(
      channel(60, "chat", {
        overwrites: [
          { id: GUILD, type: "role", allow: P.SendMessages | P.EmbedLinks, deny: P.AttachFiles },
          { id: id(5), type: "role", allow: 0n, deny: P.AttachFiles | P.SendMessages },
          { id: id(6), type: "role", allow: P.AttachFiles | P.ViewChannel, deny: 0n },
          { id: id(4), type: "role", allow: 0n, deny: 0n },
          { id: id(1), type: "role", allow: P.ViewChannel, deny: 0n },
          { id: id(999), type: "role", allow: P.ViewChannel, deny: 0n },
          { id: id(901), type: "member", allow: P.ViewChannel, deny: 0n },
        ],
      }),
    );
    snapshot.memberIds.add(id(901));
    const finding = find(auditServer(snapshot), "unneeded-overwrites");
    expect(finding.items).toEqual([
      "#chat: @everyone: allows Send Messages, which @everyone has anyway",
      "#chat: @Muted: denies Attach Files, already denied for @everyone here",
      "#chat: @Verified: allows View Channels, which it has anyway",
      "#chat: @Member: an empty entry (everything neutral)",
      "#chat: @Admin: an Administrator role ignores channel permissions",
      `#chat: deleted role ${id(999)}: the role was deleted`,
    ]);
    // @Verified's Attach Files beats the @everyone deny, and @Muted's Send Messages deny matters: both stay.
    expect(finding.repair).toEqual([
      { channelId: id(60), targetId: GUILD, type: "role", safe: true, op: "overwriteChange", removeAllow: P.SendMessages },
      { channelId: id(60), targetId: id(5), type: "role", safe: true, op: "overwriteChange", removeDeny: P.AttachFiles, removeAllow: 0n },
      { channelId: id(60), targetId: id(6), type: "role", safe: true, op: "overwriteChange", removeDeny: 0n, removeAllow: P.ViewChannel },
      { channelId: id(60), targetId: id(4), type: "role", safe: true, op: "overwriteDelete" },
      { channelId: id(60), targetId: id(1), type: "role", safe: true, op: "overwriteDelete" },
      { channelId: id(60), targetId: id(999), type: "role", safe: true, op: "overwriteDelete" },
    ]);
  });

  it("keeps a role's allow when another role denies it in the channel", () => {
    const snapshot = tidy();
    snapshot.roles.push(role(5, "Muted", 2, 0n), role(6, "Trusted", 2, 0n));
    snapshot.channels.push(channel(60, "chat", { overwrites: [{ id: id(5), type: "role", allow: 0n, deny: P.SendMessages }, { id: id(6), type: "role", allow: P.SendMessages, deny: 0n }] }));
    expect(find(auditServer(snapshot), "unneeded-overwrites")).toBeUndefined();
  });

  it("finds categories that don't match most of their channels, and channels that stray", () => {
    const staffOnly = [{ id: GUILD, type: "role", allow: 0n, deny: P.ViewChannel }, { id: id(2), type: "role", allow: P.ViewChannel, deny: 0n }];
    const snapshot = tidy();
    snapshot.channels.push(
      channel(60, "Staff", { type: 4 }),
      channel(61, "staff-a", { parentId: id(60), overwrites: staffOnly }),
      channel(62, "staff-b", { parentId: id(60), overwrites: [...staffOnly].reverse() }),
      channel(63, "staff-c", { parentId: id(60), overwrites: [] }),
      channel(70, "Community", { type: 4 }),
      channel(71, "chat-a", { parentId: id(70) }),
      channel(72, "chat-b", { parentId: id(70) }),
      channel(73, "chat-c", { parentId: id(70), overwrites: [{ id: GUILD, type: "role", allow: 0n, deny: P.SendMessages }] }),
      channel(74, "chat-a", { parentId: id(70) }),
    );
    const audit = auditServer(snapshot);
    const mismatch = find(audit, "category-mismatch");
    expect(mismatch.items).toEqual(["category Staff: 2 of 3 channels share permissions the category doesn't have"]);
    expect(mismatch.repair).toEqual([{ op: "overwritesSet", channelId: id(60), overwrites: staffOnly, safe: true }]);
    const strays = find(audit, "category-strays");
    expect(strays.severity).toBe(Severity.INFO);
    expect(strays.items).toEqual(["#chat-c differs from category Community (3 of 4 follow it)"]);
    expect(strays.repair).toEqual([{ op: "sync", channelId: id(73) }]);
    expect(isSafe(strays.repair)).toBe(false);
    expect(find(audit, "duplicate-channels").items).toEqual(["#chat-a x2"]);
  });

  it("attaches fixes to the older findings too", () => {
    const snapshot = tidy();
    snapshot.roles[0].permissions |= P.ManageRoles | P.MentionEveryone;
    snapshot.roles.push(role(5, "Pings", 3, 0n, { members: 90, mentionable: true }), role(6, "Old Staff", 3, P.KickMembers, { members: 0 }));
    Object.assign(snapshot.guild, { verificationLevel: 0, explicitContentFilter: 1, mfaLevel: 0 });
    snapshot.channels.push(channel(60, "news", { type: 5 }), channel(61, "memes", { overwrites: [{ id: GUILD, type: "role", allow: P.ManageWebhooks, deny: 0n }] }));
    const audit = auditServer(snapshot);
    expect(find(audit, "everyone-critical").repair).toEqual([{ op: "roleRemove", roleId: GUILD, remove: P.ManageRoles }]);
    expect(find(audit, "everyone-staff").repair).toEqual([{ op: "roleRemove", roleId: GUILD, remove: P.MentionEveryone }]);
    expect(find(audit, "pingable-roles").repair).toEqual([{ op: "roleMentionable", roleId: id(5), value: false }]);
    expect(find(audit, "empty-roles").repair).toEqual([{ op: "roleRemove", roleId: id(6), remove: P.KickMembers, safe: true }]);
    expect(find(audit, "verification-none").repair).toEqual([{ op: "guildSet", key: "verificationLevel", value: 2 }]);
    expect(find(audit, "content-filter-partial").repair).toEqual([{ op: "guildSet", key: "explicitContentFilter", value: 2 }]);
    expect(find(audit, "announcements-open").repair).toEqual([{ op: "overwriteChange", channelId: id(60), targetId: GUILD, type: "role", addDeny: P.SendMessages }]);
    expect(find(audit, "everyone-overwrites").repair).toEqual([{ op: "overwriteChange", channelId: id(61), targetId: GUILD, type: "role", removeAllow: P.ManageWebhooks }]);
    // Things only a person can judge have no button.
    expect(find(audit, "no-2fa").repair).toEqual([]);
  });
});

describe("permission by permission", () => {
  const everyoneOf = (snapshot) => snapshot.roles[0];

  it("lists every Discord permission once, with a plain name, a risk and where it counts", () => {
    const bits = new Set(Object.values(P));
    expect(new Set(PERMISSION_NODES.map((node) => node.bit))).toEqual(bits);
    expect(PERMISSION_NODES).toHaveLength(bits.size);
    expect(ALL_BITS).toBe([...bits].reduce((all, bit) => all | bit, 0n));
    for (const node of PERMISSION_NODES) {
      expect(["critical", "staff", "sensitive", "everyday"]).toContain(node.tier);
      expect(["server", "voice", "all"]).toContain(node.scope);
      expect(node.what.length).toBeGreaterThan(10);
      expect(node.label).not.toBe(node.name === "Administrator" || node.name === "Connect" || node.name === "Speak" ? "" : node.name);
    }
    expect(labelsIn(P.KickMembers | P.BanMembers)).toBe("Kick Members, Ban Members");
  });

  it("knows which permissions do nothing in a channel's entries", () => {
    const dead = (type, bit) => (inertBits({ type }) & bit) !== 0n;
    expect(dead(0, P.KickMembers)).toBe(true);
    expect(dead(0, P.Speak)).toBe(true);
    expect(dead(2, P.Speak)).toBe(false);
    expect(dead(4, P.Speak)).toBe(false);
    expect(dead(4, P.Administrator)).toBe(true);
    expect(dead(0, P.SendMessages)).toBe(false);
  });

  it("works out what a role ends up with in a channel, in Discord's order", () => {
    const snapshot = tidy();
    const everyone = everyoneOf(snapshot);
    const helper = role(5, "Helper", 2, P.ManageMessages);
    const room = channel(60, "room", { overwrites: [{ id: GUILD, type: "role", allow: P.AttachFiles, deny: P.SendMessages }, { id: helper.id, type: "role", allow: P.SendMessages, deny: P.AddReactions }, { id: id(901), type: "member", allow: P.ManageChannels, deny: 0n }] });
    const forEveryone = effectiveIn(room, everyone);
    expect(forEveryone & P.SendMessages).toBe(0n);
    expect(forEveryone & P.AttachFiles).toBe(P.AttachFiles);
    expect(forEveryone & P.ManageChannels).toBe(0n);
    const forHelper = effectiveIn(room, everyone, helper);
    expect(forHelper & P.SendMessages).toBe(P.SendMessages);
    expect(forHelper & P.AddReactions).toBe(0n);
    expect(forHelper & P.ManageMessages).toBe(P.ManageMessages);
    // Hidden means nothing works; Administrator ignores the channel.
    const hidden = channel(61, "hidden", { overwrites: [{ id: GUILD, type: "role", allow: P.SendMessages, deny: P.ViewChannel }] });
    expect(effectiveIn(hidden, everyone)).toBe(0n);
    expect(effectiveIn(hidden, everyone, role(1, "Admin", 10, P.Administrator))).toBe(ALL_BITS);
  });

  it("flags members missing the basics, and half-equipped staff roles", () => {
    const snapshot = tidy();
    everyoneOf(snapshot).permissions = P.ViewChannel | P.SendMessages;
    snapshot.roles.push(role(5, "Bouncer", 3, P.BanMembers), role(6, "Voice Mod", 3, P.MuteMembers));
    const audit = auditServer(snapshot);
    expect(find(audit, "missing-basics")).toMatchObject({ severity: Severity.MEDIUM });
    expect(find(audit, "missing-basics").items.map((item) => item.split(":")[0])).toEqual(["Use Application Commands", "Read Message History", "Add Reactions"]);
    const uneven = find(audit, "uneven-staff-roles").items;
    expect(uneven).toContain("@Bouncer: can ban but not kick; can remove members but not time them out, so every problem ends in a kick or ban");
    expect(uneven).toContain("@Voice Mod: has only part of the voice moderation set (Mute, Deafen, Move)");
    expect(uneven.join("\n")).toContain("@Moderator: can delete messages but not read message history");
    // A role most members hold counts as "most members have it".
    snapshot.roles.find((entry) => entry.name === "Member").permissions = P.UseApplicationCommands | P.ReadMessageHistory | P.AddReactions;
    expect(ids(auditServer(snapshot))).not.toContain("missing-basics");
  });

  it("finds read-only channels left open through threads, and fixes them", () => {
    const snapshot = tidy();
    everyoneOf(snapshot).permissions |= P.CreatePublicThreads | P.SendMessagesInThreads;
    const audit = auditServer(snapshot);
    const finding = find(audit, "read-only-threads");
    expect(finding.items).toEqual(["#rules: @everyone can't send messages but can Create Public Threads, Send Messages in Threads"]);
    expect(finding.repair).toEqual([{ op: "overwriteChange", channelId: id(51), targetId: GUILD, type: "role", addDeny: P.CreatePublicThreads | P.SendMessagesInThreads }]);
    expect(isSafe(finding.repair)).toBe(false);
    // Closed to threads as well: fine, and said so.
    snapshot.channels[0].overwrites[0].deny |= P.CreatePublicThreads | P.SendMessagesInThreads;
    const closed = auditServer(snapshot);
    expect(ids(closed)).not.toContain("read-only-threads");
    expect(closed.passes).toContain("Read-only channels are closed to threads too.");
  });

  it("notes channels without commands or history, statistics open to ordinary roles, channel-only staff permissions and empty categories", () => {
    const snapshot = tidy();
    snapshot.roles.push(role(5, "Fans", 2, P.ViewGuildInsights), role(6, "Host", 2, 0n));
    snapshot.channels.push(
      channel(60, "quiet", { overwrites: [{ id: GUILD, type: "role", allow: 0n, deny: P.UseApplicationCommands | P.ReadMessageHistory }] }),
      channel(61, "events", { overwrites: [{ id: id(6), type: "role", allow: P.ManageMessages | P.MentionEveryone, deny: 0n }] }),
      channel(62, "Old stuff", { type: 4 }),
    );
    const audit = auditServer(snapshot);
    expect(find(audit, "no-commands-channels").items).toEqual(["#quiet"]);
    expect(find(audit, "no-history-channels").items).toEqual(["#quiet"]);
    expect(find(audit, "analytics-open").items).toEqual(["View Server Insights: @Fans can read the server's statistics"]);
    expect(find(audit, "channel-only-staff-permissions").items).toEqual(["Mention @everyone, @here and All Roles: @Host in #events", "Manage Messages: @Host in #events"]);
    expect(find(audit, "empty-categories").items).toEqual(["category Old stuff"]);
  });

  it("leaves channels synced with their category to the category, and fixes followers with it", () => {
    const snapshot = tidy();
    const entry = () => [{ id: GUILD, type: "role", allow: P.SendMessages, deny: 0n }];
    snapshot.channels.push(channel(60, "Chat", { type: 4, overwrites: entry() }), channel(61, "one", { parentId: id(60), synced: true, overwrites: entry() }), channel(62, "two", { parentId: id(60), synced: true, overwrites: entry() }));
    const finding = find(auditServer(snapshot), "unneeded-overwrites");
    expect(finding.items).toEqual(["category Chat (and 2 synced channels): @everyone: allows Send Messages, which @everyone has anyway"]);
    // The category and both synced channels change together, so they stay synced.
    expect(finding.repair.map((op) => op.channelId).sort()).toEqual([id(60), id(61), id(62)]);
  });

  it("counts an Administrator role's other permissions as repeated", () => {
    const snapshot = tidy();
    snapshot.roles[1].permissions |= P.BanMembers | P.ManageGuild;
    const finding = find(auditServer(snapshot), "repeated-role-permissions");
    expect(finding.items.join("\n")).toContain("@Admin");
    expect(finding.repair).toContainEqual({ op: "roleRemove", roleId: id(1), remove: P.BanMembers | P.ManageGuild, safe: true });
  });

  it("flags permissions that do nothing in the kind of channel they are set on", () => {
    const snapshot = tidy();
    snapshot.roles.push(role(5, "DJ", 2, 0n));
    snapshot.channels.push(channel(60, "music-chat", { overwrites: [{ id: id(5), type: "role", allow: P.Speak | P.EmbedLinks, deny: 0n }] }));
    const finding = find(auditServer(snapshot), "unneeded-overwrites");
    expect(finding.items.join("\n")).toContain("#music-chat: @DJ");
    expect(finding.items.join("\n")).toContain("Speak");
  });

  it("builds the who-holds-what, per-role and per-channel pictures", () => {
    const snapshot = tidy();
    everyoneOf(snapshot).permissions |= P.MentionEveryone;
    snapshot.channels.push(channel(60, "Staff", { type: 4, position: 5, overwrites: [{ id: GUILD, type: "role", allow: 0n, deny: P.ViewChannel }, { id: id(2), type: "role", allow: P.ViewChannel | P.KickMembers, deny: 0n }] }), channel(61, "mod-chat", { parentId: id(60), synced: true, overwrites: [{ id: GUILD, type: "role", allow: 0n, deny: P.ViewChannel }] }));
    const matrix = nodeMatrix(snapshot);
    const of = (name) => matrix.nodes.find((entry) => entry.node.name === name);
    expect(matrix.adminRoles.map((entry) => entry.name)).toEqual(["Admin"]);
    expect(of("Administrator")).toMatchObject({ everyone: false, summary: "@Admin" });
    expect(of("KickMembers").roles.map((entry) => entry.name)).toEqual(["Moderator"]);
    expect(of("ManageGuild").summary).toBe("Administrator roles and the owner only");
    expect(of("MentionEveryone")).toMatchObject({ everyone: true, warn: true, summary: "every member" });
    expect(of("SendMessages")).toMatchObject({ everyone: true, warn: false });
    // The synced channel is left to its category; a server-wide permission in a channel is marked as doing nothing.
    expect(of("ViewChannel").denies.map((entry) => `${entry.target} in ${entry.channel.name}`)).toEqual(["@everyone in bot-logs", "@everyone in Staff"]);
    expect(of("KickMembers").allows).toEqual([expect.objectContaining({ target: "@Moderator", inert: true })]);

    const roles = roleMatrix(snapshot);
    expect(roles.map((entry) => entry.role.name)).toEqual(["Admin", "Moderator", "Rabble", "Member", "@everyone"]);
    expect(roles[0].admin).toBe(true);
    expect(roles[1].extra.map((node) => node.name).sort()).toEqual(["BanMembers", "KickMembers", "ManageMessages", "ModerateMembers"]);

    const rows = channelMatrix(snapshot);
    expect(rows.map((row) => `${row.depth}:${row.channel.name}`)).toEqual(["0:rules", "0:general", "0:bot-logs", "0:Staff", "1:mod-chat"]);
    expect(rows[0]).toMatchObject({ visible: true, gained: [] });
    expect(rows[0].lost.map((node) => node.name)).toEqual(["SendMessages"]);
    expect(rows[2].visible).toBe(false);
    expect(rows[3].entries[1]).toMatchObject({ target: "@Moderator" });
    expect(rows[3].entries[1].inert.map((node) => node.name)).toEqual(["KickMembers"]);
    expect(rows[4]).toMatchObject({ synced: true, parent: expect.objectContaining({ name: "Staff" }) });
  });

  it("writes every permission, role and channel into the Markdown file", () => {
    const snapshot = tidy();
    const markdown = auditMarkdown(auditServer(snapshot), { id: GUILD, name: "Tidy" }, { snapshot });
    for (const heading of ["## Permissions, one by one", "## Roles, permission by permission", "## Channels, permission by permission", "### @everyone", "### @Moderator", "### #rules"]) {
      expect(markdown).toContain(heading);
    }
    for (const node of PERMISSION_NODES) {
      expect(markdown).toContain(`| ${node.label} | ${node.group} |`);
    }
    expect(markdown).toContain("- Adds on top of @everyone: Kick Members, Ban Members, Timeout Members, Manage Messages");
    expect(markdown).toContain("| @everyone | - | Send Messages | - |");
    expect(markdown).toContain("- @everyone can see it. Loses here: Send Messages.");
    expect(markdown).toContain("- @everyone can't see it.");
  });

  it("builds a self-contained HTML report that escapes every name", () => {
    const snapshot = tidy();
    snapshot.guild.mfaLevel = 0;
    snapshot.roles.push(role(5, "<img src=x onerror=alert(1)>", 2, P.SendMessages));
    snapshot.channels.push(channel(60, "</script><script>alert(1)</script>", { overwrites: [{ id: id(5), type: "role", allow: P.AttachFiles, deny: P.AddReactions }] }));
    const audit = auditServer(snapshot);
    const html = auditHtml(audit, { id: GUILD, name: 'Tidy & "Co" <b>' }, { takenAt: Date.UTC(2026, 11, 7, 1, 5), snapshot });
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(html).toContain("<title>Server audit: Tidy &amp; &quot;Co&quot; &lt;b&gt;</title>");
    expect(html).toContain("2026-12-07 01:05 UTC");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<script>alert(1)");
    expect(html.match(/<script>/g)).toHaveLength(1);
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    // Nothing is loaded from anywhere else.
    expect(html).not.toMatch(/(src|href)="(https?:)?\/\//);
    for (const anchor of ["findings", "permissions", "roles", "channels", "reference", "passed"]) {
      expect(html).toContain(`id="${anchor}"`);
      expect(html).toContain(`href="#${anchor}"`);
    }
    for (const node of PERMISSION_NODES) {
      expect(html).toContain(`<strong>${esc(node.label)}</strong>`);
    }
    for (const [index, finding] of audit.findings.entries()) {
      expect(html).toContain(`id="finding-${index + 1}"`);
      expect(html).toContain(esc(finding.title));
    }
    expect(html).toContain('<td class="yes">✓</td>');
    expect(html).toContain('<td class="no">✕</td>');
    expect(html).toContain("ref-rabble-setup");
    expect(html).toContain("<td>Logs channel</td><td>#bot-logs</td>");
    // Without a snapshot: summary, findings and passes only.
    const short = auditHtml(audit, { id: GUILD, name: "Tidy" });
    expect(short).not.toContain('id="roles"');
    expect(short).toContain('id="passed"');
    expect(esc(`<&>"'`)).toBe("&lt;&amp;&gt;&quot;&#39;");
  });
});

describe("applyRepair", () => {
  const field = (bits) => ({ bitfield: bits });
  function liveGuild() {
    const calls = [];
    const overwrite = (targetId, type, allow, deny) => ({ id: targetId, type, allow: field(allow), deny: field(deny) });
    const guild = {
      verificationLevel: 0,
      widgetEnabled: true,
      widgetChannelId: id(60),
      features: ["COMMUNITY", "RAID_ALERTS_DISABLED"],
      setWidgetSettings: vi.fn(async (settings, reason) => calls.push(["widget", settings, reason])),
      edit: vi.fn(async (options) => {
        calls.push(["guild.edit", options]);
      }),
      roles: {
        cache: new Map([
          [id(5), { permissions: field(P.SendMessages | P.AttachFiles), mentionable: true, setPermissions: vi.fn(async (bits, reason) => calls.push(["setPermissions", bits, reason])), setMentionable: vi.fn(async (value) => calls.push(["setMentionable", value])) }],
          [id(6), { permissions: field(0n), setPermissions: vi.fn(async () => Promise.reject(new Error("Missing Permissions"))) }],
        ]),
      },
      channels: {
        cache: new Map([
          [id(60), { parentId: id(70), permissionsLocked: false, lockPermissions: vi.fn(async () => calls.push(["lock"])), permissionOverwrites: { cache: new Map([[GUILD, overwrite(GUILD, 0, P.SendMessages | P.AddReactions, P.AttachFiles)], [id(5), overwrite(id(5), 0, 0n, P.AttachFiles)]]), set: vi.fn(async (list, reason) => calls.push(["set", list, reason])) } }],
        ]),
      },
      client: { rest: { put: vi.fn(async (route, options) => calls.push(["put", route, options.body])), delete: vi.fn(async (route) => calls.push(["delete", route])) } },
    };
    return { guild, calls };
  }

  it("applies each kind of operation from the live state and returns how to undo it", async () => {
    const { guild, calls } = liveGuild();
    const outcome = await applyRepair(
      guild,
      [
        { op: "roleRemove", roleId: id(5), remove: P.SendMessages | P.KickMembers },
        { op: "roleMentionable", roleId: id(5), value: false },
        { op: "overwriteChange", channelId: id(60), targetId: GUILD, type: "role", removeAllow: P.SendMessages, addDeny: P.MentionEveryone },
        { op: "overwriteChange", channelId: id(60), targetId: id(5), type: "role", removeDeny: P.AttachFiles },
        { op: "sync", channelId: id(60) },
        { op: "guildSet", key: "verificationLevel", value: 2 },
      ],
      { reason: "Server audit fix by moe" },
    );
    expect(outcome).toMatchObject({ done: 6, unchanged: 0, failed: [] });
    expect(calls).toEqual([
      ["setPermissions", P.AttachFiles, "Server audit fix by moe"],
      ["setMentionable", false],
      ["put", `/channels/${id(60)}/permissions/${GUILD}`, { type: 0, allow: String(P.AddReactions), deny: String(P.AttachFiles | P.MentionEveryone) }],
      // Nothing left of the entry: it is removed.
      ["delete", `/channels/${id(60)}/permissions/${id(5)}`],
      ["lock"],
      ["guild.edit", { verificationLevel: 2, reason: "Server audit fix by moe" }],
    ]);
    // Last change first.
    expect(outcome.undo.map((op) => op.op)).toEqual(["guildSet", "overwritesSet", "overwriteSet", "overwriteSet", "roleMentionable", "roleSet"]);
    expect(outcome.undo[0]).toEqual({ op: "guildSet", key: "verificationLevel", value: 0 });
    expect(outcome.undo[5]).toEqual({ op: "roleSet", roleId: id(5), permissions: P.SendMessages | P.AttachFiles });
    expect(outcome.undo[3]).toEqual({ op: "overwriteSet", channelId: id(60), targetId: GUILD, type: 0, allow: P.SendMessages | P.AddReactions, deny: P.AttachFiles });
  });

  it("skips what is already fine, carries on after failures and refuses unknown settings", async () => {
    const { guild, calls } = liveGuild();
    const outcome = await applyRepair(guild, [
      { op: "roleRemove", roleId: id(5), remove: P.KickMembers },
      { op: "roleSet", roleId: id(6), permissions: P.SendMessages },
      { op: "roleRemove", roleId: id(404), remove: P.KickMembers },
      { op: "overwriteDelete", channelId: id(60), targetId: id(404), type: "role" },
      { op: "guildSet", key: "name", value: "pwned" },
      { op: "overwriteDelete", channelId: id(60), targetId: id(5), type: "role" },
    ]);
    expect(outcome.done).toBe(1);
    expect(outcome.unchanged).toBe(2);
    expect(outcome.failed.map((failure) => failure.error)).toEqual(["Missing Permissions", "the role no longer exists", "not a setting the audit may change"]);
    expect(guild.edit).not.toHaveBeenCalled();
    expect(calls).toEqual([["delete", `/channels/${id(60)}/permissions/${id(5)}`]]);
  });

  it("switches the widget off and Discord's raid alerts on, and back", async () => {
    const { guild, calls } = liveGuild();
    const outcome = await applyRepair(guild, [{ op: "widgetSet", enabled: false }, { op: "featureSet", feature: "RAID_ALERTS_DISABLED", on: false }, { op: "featureSet", feature: "COMMUNITY", on: false }], { reason: "why" });
    expect(outcome).toMatchObject({ done: 2, unchanged: 0 });
    // Only the switches the audit knows are touched.
    expect(outcome.failed.map((failure) => failure.error)).toEqual(["not a setting the audit may change"]);
    expect(calls).toEqual([
      // The widget's channel stays as it was.
      ["widget", { enabled: false, channel: id(60) }, "why"],
      ["guild.edit", { features: ["COMMUNITY"], reason: "why" }],
    ]);
    expect(outcome.undo).toEqual([{ op: "featureSet", feature: "RAID_ALERTS_DISABLED", on: true }, { op: "widgetSet", enabled: true }]);
    // Already as asked: nothing to do.
    guild.widgetEnabled = false;
    guild.features = ["COMMUNITY"];
    expect(await applyRepair(guild, [{ op: "widgetSet", enabled: false }, { op: "featureSet", feature: "RAID_ALERTS_DISABLED", on: false }])).toMatchObject({ done: 0, unchanged: 2 });
    // Undo puts the feature back among the others.
    await applyRepair(guild, [{ op: "featureSet", feature: "RAID_ALERTS_DISABLED", on: true }]);
    expect(calls.at(-1)).toEqual(["guild.edit", { features: ["COMMUNITY", "RAID_ALERTS_DISABLED"], reason: undefined }]);
  });

  it("undo puts an entry back exactly", async () => {
    const { guild, calls } = liveGuild();
    const first = await applyRepair(guild, [{ op: "overwriteDelete", channelId: id(60), targetId: id(5), type: "role" }]);
    guild.channels.cache.get(id(60)).permissionOverwrites.cache.delete(id(5));
    await applyRepair(guild, first.undo);
    expect(calls.at(-1)).toEqual(["put", `/channels/${id(60)}/permissions/${id(5)}`, { type: 0, allow: "0", deny: String(P.AttachFiles) }]);
  });

  it("describes operations in plain words", () => {
    const label = { role: (roleId) => (roleId === GUILD ? "@everyone" : "@Muted"), channel: () => "#chat" };
    expect(describeOperation({ op: "roleRemove", roleId: GUILD, remove: P.MentionEveryone }, label)).toBe("@everyone: remove Mention @everyone, @here and All Roles");
    expect(describeOperation({ op: "overwriteChange", channelId: "1", targetId: "2", type: "role", removeDeny: P.AttachFiles, removeAllow: 0n }, label)).toBe("#chat: @Muted: reset denied Attach Files");
    expect(describeOperation({ op: "overwriteDelete", channelId: "1", targetId: "9", type: "member" }, label)).toBe("#chat: remove the entry for member 9");
    expect(describeOperation({ op: "guildSet", key: "verificationLevel", value: 2 }, label)).toBe("Server: set verification level to Medium");
    expect(describeOperation({ op: "widgetSet", enabled: false }, label)).toBe("Server: switch the server widget off");
    // The feature is named for what it switches off, so off means the alerts are on.
    expect(describeOperation({ op: "featureSet", feature: "RAID_ALERTS_DISABLED", on: false }, label)).toBe("Server: switch Discord's raid alerts on");
    expect(describeOperation({ op: "featureSet", feature: "RAID_ALERTS_DISABLED", on: true }, label)).toBe("Server: switch Discord's raid alerts off");
  });
});

describe("collectSnapshot", () => {
  const perms = (bits) => new PermissionsBitField(bits);
  function fakeGuild({ refuse = false, loaded = true, counts = null } = {}) {
    const calls = [];
    const fetcher = (name, answer) => async () => {
      calls.push(name);
      if (refuse) {
        throw new Error("Missing Permissions");
      }
      return answer;
    };
    const member = (memberId, name, bot, roleIds, bits) => ({ id: memberId, user: { username: name, bot, flags: { has: () => bot } }, permissions: perms(bits), roles: { cache: new Map(roleIds.map((roleId) => [roleId, {}])), highest: { position: 8 } } });
    const me = member(BOT, "Rabble", true, [id(3)], P.ManageRoles);
    const guild = {
      id: GUILD,
      name: "Home",
      ownerId: OWNER,
      memberCount: 3,
      verificationLevel: 2,
      explicitContentFilter: 2,
      mfaLevel: 1,
      defaultMessageNotifications: 1,
      features: ["COMMUNITY"],
      vanityURLCode: null,
      rulesChannelId: id(51),
      widgetEnabled: null,
      members: { me, cache: new Map([[BOT, me], [OWNER, member(OWNER, "owner", false, [id(1)], P.Administrator)], [id(900), member(id(900), "admin", false, [id(1)], P.Administrator)]]) },
      incidentsData: { raidDetectedAt: new Date(7000), dmSpamDetectedAt: null, dmsDisabledUntil: null, invitesDisabledUntil: null },
      roles: { fetchMemberCounts: async () => counts ?? Promise.reject(new Error("Missing Access")), cache: new Map([[GUILD, { id: GUILD, name: "@everyone", position: 0, permissions: perms(P.ViewChannel) }], [id(1), { id: id(1), name: "Admin", position: 5, permissions: perms(P.Administrator), mentionable: true }], [id(3), { id: id(3), name: "Rabble", position: 8, permissions: perms(P.ManageRoles), managed: true }]]) },
      channels: {
        cache: new Map([
          [id(52), { id: id(52), name: "general", type: 0, parentId: id(60), permissionsLocked: false, permissionOverwrites: { cache: new Map([[id(900), { id: id(900), type: 1, allow: perms(P.ManageMessages), deny: perms(0n) }]]) } }],
          [id(70), { id: id(70), name: "a thread", isThread: () => true }],
        ]),
      },
      fetchWebhooks: fetcher("webhooks", new Map([["1", { id: "1", name: "Hook", channelId: id(52), type: 1, owner: { id: OWNER, username: "owner", bot: false }, applicationId: null }]])),
      invites: { fetch: fetcher("invites", new Map([["x", { code: "x", maxAge: 0, maxUses: 0, uses: 2, inviter: { id: OWNER, username: "owner" }, roles: new Map([[id(1), { id: id(1), name: "Admin" }]]) }], ["y", { code: "y", roles: null }]])) },
      autoModerationRules: { fetch: fetcher("automod", new Map([["r", { name: "Spam", enabled: true, triggerType: 3 }]])) },
      fetchOnboarding: fetcher("onboarding", { enabled: true }),
      fetchAuditLogs: fetcher("audit log", { entries: new Map([["1", { action: 22, executorId: OWNER, executor: { username: "owner" }, targetId: id(77), target: { username: "spammer" }, createdTimestamp: 5, changes: [] }]]) }),
    };
    return { guild, calls, memberLoader: { loadAll: async () => loaded } };
  }

  it("reads the server into plain data with read-only fetches", async () => {
    const { guild, calls, memberLoader } = fakeGuild();
    const snapshot = await collectSnapshot(guild, { guildSettings: new GuildSettings(), memberLoader });
    expect(calls.sort()).toEqual(["audit log", "automod", "invites", "onboarding", "webhooks"]);
    expect(snapshot.roles.map((entry) => [entry.name, entry.members])).toEqual([["@everyone", 3], ["Admin", 2], ["Rabble", 1]]);
    expect(snapshot.channels).toHaveLength(1);
    expect(snapshot.channels[0]).toMatchObject({ id: id(52), name: "general", type: 0, parentId: id(60), synced: false, nsfw: false, slowmode: 0, lastMessageAt: null, overwrites: [{ id: id(900), type: "member", allow: P.ManageMessages, deny: 0n }] });
    expect(snapshot.admins).toEqual([{ id: id(900), name: "admin" }]);
    expect(snapshot.bots).toEqual([{ id: BOT, name: "Rabble", permissions: P.ManageRoles, verified: true, joinedAt: null }]);
    expect(snapshot.staff.map((member) => [member.name, member.owner])).toEqual([["owner", true], ["admin", false]]);
    expect(snapshot.memberStats).toEqual({ humans: 2, bots: 1, noRoles: 2, pending: 0, newAccounts: 0, timedOut: 0 });
    expect(snapshot.auditLog).toEqual([{ action: "MemberBanAdd", executorId: OWNER, executorName: "owner", targetId: id(77), targetName: "spammer", createdAt: 5, permissionChange: false }]);
    expect(snapshot.rabble.featuresOn).toEqual([]);
    expect(snapshot.bot).toEqual({ id: BOT, highestPosition: 8, permissions: P.ManageRoles });
    expect(snapshot.webhooks[0]).toMatchObject({ ownerName: "owner", ownerIsBot: false });
    expect(snapshot.invites[0]).toMatchObject({ code: "x", inviterId: OWNER, roles: [{ id: id(1), name: "Admin" }] });
    expect(snapshot.invites[1].roles).toEqual([]);
    expect(snapshot.roleCountsKnown).toBe(true);
    expect(snapshot.incidents).toEqual({ raidDetectedAt: 7000, dmSpamDetectedAt: null, dmsDisabledUntil: null, invitesDisabledUntil: null });
    expect(snapshot.autoModRules).toEqual([{ name: "Spam", enabled: true, triggerType: 3 }]);
    expect(snapshot.onboarding).toEqual({ enabled: true });
    // The audit runs on it as is.
    expect(auditServer(snapshot).score).toBeLessThanOrEqual(100);
  });

  it("leaves out what Discord refuses and what needs the member list", async () => {
    const { guild, memberLoader } = fakeGuild({ refuse: true, loaded: false });
    const snapshot = await collectSnapshot(guild, { guildSettings: new GuildSettings(), memberLoader });
    expect(snapshot).toMatchObject({ webhooks: null, invites: null, autoModRules: null, onboarding: null, auditLog: null, admins: null, staff: null, memberStats: null, memberIds: null });
    expect(snapshot.roles.every((entry) => entry.members === null)).toBe(true);
    expect(snapshot.roleCountsKnown).toBe(false);
    expect(auditServer(snapshot).facts).toMatchObject({ membersKnown: false, roleCountsKnown: false });
  });

  it("counts each role's members from Discord when the member list won't load", async () => {
    const { guild, memberLoader } = fakeGuild({ loaded: false, counts: new Map([[id(1), 2]]) });
    const snapshot = await collectSnapshot(guild, { guildSettings: new GuildSettings(), memberLoader });
    // Who holds a role stays unknown; how many is known. A role Discord leaves out has nobody.
    expect(snapshot.roles.map((entry) => [entry.name, entry.members])).toEqual([["@everyone", 3], ["Admin", 2], ["Rabble", 0]]);
    expect(snapshot).toMatchObject({ roleCountsKnown: true, staff: null, memberIds: null });
    expect(auditServer(snapshot).facts).toMatchObject({ membersKnown: false, roleCountsKnown: true });
  });
});

describe("audit report", () => {
  const messy = () => {
    const snapshot = tidy({ autoModRules: [] });
    snapshot.roles[0].permissions |= P.Administrator;
    Object.assign(snapshot.guild, { verificationLevel: 0, mfaLevel: 0 });
    for (let n = 0; n < 30; n += 1) {
      snapshot.roles.push(role(100 + n, `Unused ${n}`, 2, 0n, { members: 0 }));
    }
    return snapshot;
  };
  const home = { id: GUILD, name: "Messy" };
  // A page as the message Discord gets, with a Fix button for every finding that has one.
  const shown = (audit, page) => card({ color: auditColor(audit), parts: page.parts({ fixButton: (number) => fixButton("abcdef123456", number) }) });
  // What the command puts under the widest page: page buttons, the section menu and the overview's row.
  const ROWS_BELOW = 6 + 2 + 5;

  it("builds an overview and finding pages within Discord's limits", () => {
    const audit = auditServer(messy());
    const pages = auditPages(audit, home);
    expect(pages.length).toBeGreaterThan(1);
    const overview = shown(audit, pages[0]);
    expect(textOf(overview)).toContain("## Server audit: Messy");
    expect(textOf(overview)).toContain(`Score ${audit.score}/100`);
    expect(textOf(overview)).toContain("🟥 1. @everyone has server-control permissions 🔧");
    expect(fold(overview, "📖 How to read this").text).toContain("Check again");
    for (const [index, page] of pages.entries()) {
      const message = shown(audit, page);
      for (const layout of [message, plainLayout(message)]) {
        const size = cardSize(layout);
        expect(size.text).toBeLessThanOrEqual(MAX_CARD_TEXT);
        expect(size.parts).toBeLessThanOrEqual(PAGE_PARTS + 1);
        expect(size.parts + ROWS_BELOW).toBeLessThanOrEqual(MAX_CARD_PARTS);
      }
      expect(textOf(message)).toContain(`-# Page ${index + 1} of ${pages.length} · ${page.sectionLabel}`);
    }
    const rolesPage = shown(audit, pages.find((page) => page.sectionLabel === "Roles and permissions"));
    expect(textOf(rolesPage)).toContain("## 🎭 Roles and permissions: Messy");
    // Each finding is a fold: its number and title, how bad it is, and the worst unfolded.
    const first = fold(rolesPage, "1. @everyone has server-control permissions");
    expect(first).toMatchObject({ description: "🟥 Critical · costs 20 points · 🔧 Fix button inside", expanded: true });
    expect(first.text).toContain("**Fix:**");
    expect(foldsOf(rolesPage).find((item) => item.description.startsWith("🟦 Low")).expanded).toBe(false);
    // Its Fix button sits beside it.
    expect(buttonsOf(rolesPage).map((button) => button.label)).toContain("Fix 1");
    expect(colorOf(rolesPage)).toBe(0xed4245);
  });

  it("shows a few places per finding on the card and all of them in the file", () => {
    const audit = auditServer(messy());
    const empty = find(audit, "empty-roles");
    expect(findingBody(empty)).toContain("• and 24 more in the report files");
    expect(findingBody(empty)).toContain("**Where (30)**");
    // Long lines: fewer places are named, so the finding still fits its fold.
    const long = { ...empty, items: Array.from({ length: 6 }, (_, n) => `${n} ${"x".repeat(300)}`) };
    expect(findingBody(long, 1000).length).toBeLessThanOrEqual(1000);
    expect(findingBody(long, 1000)).toContain("in the report files");
    expect(findingBody(long, 1000)).toContain("**Fix:**");
    const markdown = auditMarkdown(audit, home, { takenAt: Date.UTC(2026, 11, 7, 1, 5) });
    expect(markdown).toContain("# Server audit: Messy");
    expect(markdown).toContain("2026-12-07 01:05 UTC");
    expect(markdown).toContain("- @Unused 29");
    expect(markdown).toContain("### [Critical] @everyone has server-control permissions");
    expect(markdown).toContain("## Checked and fine");
  });

  it("adds the full inventory to the file", () => {
    const snapshot = messy();
    snapshot.staff = [{ id: OWNER, name: "owner", owner: true, permissions: P.Administrator, topRole: "Admin", joinedAt: Date.UTC(2025, 0, 2) }];
    snapshot.channels.push(channel(60, "Staff", { type: 4, position: 9, overwrites: [{ id: GUILD, type: "role", allow: 0n, deny: P.ViewChannel }, { id: id(2), type: "role", allow: P.ViewChannel, deny: 0n }] }), channel(61, "mod|chat", { parentId: id(60), slowmode: 30, position: 1, overwrites: [{ id: GUILD, type: "role", allow: 0n, deny: P.ViewChannel }, { id: id(2), type: "role", allow: P.ViewChannel, deny: 0n }] }));
    snapshot.webhooks = [{ id: "1", name: "Deploys", channelId: id(52), type: 1, ownerId: OWNER, ownerName: "owner", ownerIsBot: false }];
    const markdown = auditMarkdown(auditServer(snapshot), home, { snapshot });
    for (const heading of ["# Inventory", "## Server settings", "## What @everyone can do", "## Roles (35)", "## Staff (1)", "## Bots (1)", "## Channels (5)", "## Invites (1)", "## Webhooks (1)", "## Discord AutoMod rules (0)", "## Rabble setup"]) {
      expect(markdown).toContain(heading);
    }
    expect(markdown).toContain("| Verification level | None |");
    expect(markdown).toContain("| 10 | @Admin | 1 | - | Administrator | - | - |");
    expect(markdown).toContain("| owner (owner) | 200000000000000001 | @Admin | 2025-01-02 | Administrator |");
    expect(markdown).toContain("| **Staff** | category | private: @Moderator | - |");
    expect(markdown).toContain("| ↳ #modchat | text | private: @Moderator | slowmode 30 s |");
    expect(markdown).toContain("| #rules | text | everyone | read-only for @everyone |");
    expect(markdown).toContain("| main | owner | - | - | never | 40 |");
    expect(markdown).toContain("| Deploys | #general | owner | made by a person |");
    expect(markdown).toContain("| Logs channel | #bot-logs |");
    expect(markdown).toContain("`everyone-critical` · 20 points");
    // Without a snapshot the file is the findings alone.
    expect(auditMarkdown(auditServer(snapshot), home)).not.toContain("# Inventory");
  });

  it("breaks the overview down by area, with the points each one lost", () => {
    const audit = auditServer(messy());
    const areas = fold(shown(audit, auditPages(audit, home)[0]), "📊 By area").text;
    expect(areas).toMatch(/\*\*Roles and permissions:\*\* \d+ points lost · 1 critical/);
    expect(areas).toContain("**Staff and members:** nothing found");
  });

  it("splits the pages into sections: overview, the questions, each area with findings, the permissions and what passed", () => {
    const snapshot = messy();
    const audit = auditServer(snapshot);
    const pages = auditPages(audit, home, snapshot);
    const sections = auditSections(pages);
    expect(sections.map((section) => section.label)).toEqual(["Overview", "How the server is run", "Roles and permissions", "Safety settings", "Permissions, one by one", "Checked and fine"]);
    expect(sections[0]).toMatchObject({ key: "overview", first: 0, pages: 1 });
    expect(sections.reduce((count, section) => count + section.pages, 0)).toBe(pages.length);
    // Each finding sits in its own area's section, as a fold under its number.
    for (const [index, finding] of audit.findings.entries()) {
      const labels = pages.filter((page) => page.sectionLabel === finding.area).flatMap((page) => foldsOf(shown(audit, page)).map((item) => item.label));
      expect(labels).toContain(`${index + 1}. ${finding.title}`);
    }
    // Every permission is listed once, with who holds it, in a fold per kind of risk.
    const permissionPages = pages.filter((page) => page.section === "permissions").map((page) => shown(audit, page));
    const permissions = permissionPages.map(textOf).join("\n");
    for (const node of PERMISSION_NODES) {
      expect(permissions.split(`**${node.label}:**`)).toHaveLength(2);
    }
    expect(permissionPages.flatMap(foldsOf).find((item) => item.label === "Server control")).toMatchObject({ description: "can take the server over or empty it", expanded: true });
    expect(permissions).toContain("**Administrator roles hold all of them:** @Admin");
    expect(textOf(shown(audit, pages.at(-1)))).toContain("✅ ");
    // Without the snapshot there is no permissions section.
    expect(auditSections(auditPages(audit, home)).map((section) => section.key)).not.toContain("permissions");
  });

  it("packs folds into pages by Discord's limit on text and on parts", () => {
    // 3 parts each (text, and a button beside it): seven fit under a heading, the small print and one folding section.
    expect(packFolds(Array.from({ length: 45 }, () => ({ text: 10, parts: 3 })), { text: 0, parts: 2 }).map((group) => group.length)).toEqual([7, 7, 7, 7, 7, 7, 3]);
    // By text alone.
    expect(packFolds(Array.from({ length: 7 }, () => ({ text: 1000, parts: 1 })), { text: 100, parts: 2 }).map((group) => group.length)).toEqual([3, 3, 1]);
    // Every tenth fold starts another folding section, which is a part too.
    expect(packFolds(Array.from({ length: 25 }, () => ({ text: 1, parts: 1 })), { text: 0, parts: 2 }).map((group) => group.length)).toEqual([21, 4]);
    // One too big for a page still gets a page of its own.
    expect(packFolds([{ text: 9000, parts: 1 }, { text: 5, parts: 1 }])).toEqual([[0], [1]]);
    const pages = auditPages(auditServer(messy()), home);
    expect(pages[0].fixable).toEqual([]);
    expect(pages.flatMap((page) => page.fixable)[0]).toBe(1);
  });

  it("keeps lines whole when paging, and names the file after the server", () => {
    expect(packLines(["a".repeat(60), "b".repeat(60), "c".repeat(10)], 100)).toEqual(["a".repeat(60), `${"b".repeat(60)}\n${"c".repeat(10)}`]);
    expect(reportFileName({ id: GUILD, name: "Moe's Server!" }, Date.UTC(2026, 11, 7))).toBe("audit-moe-s-server-2026-12-07.md");
    expect(reportFileName({ id: GUILD, name: "日本" }, Date.UTC(2026, 11, 7))).toBe(`audit-${GUILD}-2026-12-07.md`);
    expect(reportFileName({ id: GUILD, name: "Home" }, Date.UTC(2026, 11, 7), "html")).toBe("audit-home-2026-12-07.html");
  });

  it("says what changed since the last audit, on the card and in both files", () => {
    const before = messy();
    before.guild.widgetEnabled = true;
    const previous = auditRecord(auditServer(before), { takenAt: Date.UTC(2026, 11, 4) });
    const snapshot = messy();
    snapshot.guild.verificationLevel = 2;
    snapshot.roles.push(role(200, "Unused extra", 2, 0n, { members: 0 }));
    snapshot.guild.explicitContentFilter = 0;
    const audit = auditServer(snapshot);
    const comparison = compareAudits(previous, audit);
    const overview = shown(audit, auditPages(audit, home, snapshot, { comparison, trend: [40, previous.score], now: Date.UTC(2026, 11, 7) })[0]);
    expect(textOf(overview)).toContain("**Since the last audit** (3 days ago)");
    expect(textOf(overview)).toContain("2 fixed · 1 new · 1 worse");
    expect(textOf(overview)).toContain(`Score over time: 40 · ${previous.score} · **${audit.score}**`);
    expect(fold(overview, "🆕 New since the last audit")).toMatchObject({ description: "1 finding", expanded: true });
    expect(fold(overview, "🆕 New since the last audit").text).toMatch(/🟧 \d+\. Explicit image filter is off/);
    expect(fold(overview, "✅ Fixed since the last audit").text).toBe("🟧 Verification level is None\n🟦 Server widget is on");
    expect(fold(overview, "↕️ Changed since the last audit").text).toMatch(/▲ 🟦 \d+\. 31 roles with no members: 31 places, was 30/);
    // The first audit on record says so instead.
    expect(textOf(shown(audit, auditPages(audit, home, snapshot)[0]))).toContain("first audit of this server on record");
    const markdown = auditMarkdown(audit, home, { takenAt: Date.UTC(2026, 11, 7), comparison });
    expect(markdown).toContain("## Since the last audit (3 days ago)");
    expect(markdown).toContain("### Fixed (2)\n\n- 🟧 Verification level is None");
    const html = auditHtml(audit, home, { takenAt: Date.UTC(2026, 11, 7), comparison });
    expect(html).toContain('<h2 id="changes">Since the last audit');
    expect(html).toContain("<li>🟧 Verification level is None</li>");
    expect(auditHtml(audit, home)).not.toContain('id="changes"');
  });

  it("shortens the lists of what changed until the overview fits", () => {
    const snapshot = messy();
    const audit = auditServer(snapshot);
    const gone = Array.from({ length: 80 }, (_, n) => ({ id: `gone-${n}`, severity: "medium", title: `A finding that was fixed, with a fairly long title to fill the line, number ${n}`, items: 1 }));
    const comparison = compareAudits({ takenAt: 0, score: 10, grade: "F", complete: true, findings: gone }, audit);
    const overview = shown(audit, auditPages(audit, home, snapshot, { comparison })[0]);
    expect(cardSize(overview).text).toBeLessThanOrEqual(MAX_CARD_TEXT);
    expect(fold(overview, "✅ Fixed since the last audit")).toMatchObject({ description: "80 findings" });
    expect(fold(overview, "✅ Fixed since the last audit").text).toMatch(/and \d+ more in the report files$/);
  });
});

describe("audit history", () => {
  const record = (score, findings, extra = {}) => ({ takenAt: 1000, score, grade: gradeOf(score), complete: true, findings, ...extra });

  it("remembers an audit in short: the score and the findings by id, nothing else", () => {
    const snapshot = tidy();
    snapshot.guild.widgetEnabled = true;
    const audit = auditServer(snapshot);
    expect(auditRecord(audit, { takenAt: 5 })).toEqual({
      takenAt: 5,
      score: audit.score,
      grade: audit.grade,
      complete: true,
      findings: audit.findings.map((finding) => ({ id: finding.id, severity: finding.severity, title: finding.title, items: finding.items.length })),
    });
    expect(JSON.stringify(auditRecord(audit))).not.toContain(OWNER);
  });

  it("compares an audit with the one before: new, fixed, worse and better", () => {
    const audit = { score: 80, facts: { membersKnown: true }, findings: [{ id: "a", severity: "high", title: "A", items: [] }, { id: "b", severity: "low", title: "B", items: ["x", "y"] }, { id: "c", severity: "medium", title: "C", items: ["x"] }, { id: "d", severity: "low", title: "D", items: [] }] };
    const previous = record(70, [{ id: "b", severity: "medium", title: "B", items: 2 }, { id: "c", severity: "medium", title: "C", items: 3 }, { id: "d", severity: "info", title: "D", items: 0 }, { id: "e", severity: "low", title: "E", items: 1 }, { id: "f", severity: "critical", title: "F", items: 0 }]);
    const comparison = compareAudits(previous, audit);
    expect(comparison).toMatchObject({ takenAt: 1000, score: 70, grade: "C", scoreChange: 10, sameCover: true });
    expect(comparison.fresh.map((finding) => finding.id)).toEqual(["a"]);
    // Worst first.
    expect(comparison.gone.map((finding) => finding.id)).toEqual(["f", "e"]);
    expect(comparison.better.map((entry) => [entry.finding.id, entry.was])).toEqual([["b", { severity: "medium", items: 2 }], ["c", { severity: "medium", items: 3 }]]);
    expect(comparison.worse.map((entry) => entry.finding.id)).toEqual(["d"]);
    expect(compareAudits(undefined, audit)).toBeNull();
    // Two audits that couldn't read the same things say so.
    expect(compareAudits({ ...previous, complete: false }, audit).sameCover).toBe(false);
    expect(compareAudits(record(70, [{ id: "unchecked-invites", severity: "info", title: "Couldn't check invites", items: 0 }]), audit).sameCover).toBe(false);
  });

  it("keeps the newest audits per server, and the answers to its questions", () => {
    const db = openDatabase(":memory:");
    const history = new AuditHistory(db);
    expect(history.latest(GUILD)).toBeUndefined();
    expect(history.recent(GUILD)).toEqual([]);
    for (let n = 0; n < KEEP_AUDITS + 5; n += 1) {
      history.save(GUILD, record(n, [{ id: "a", severity: "low", title: "A", items: n }], { takenAt: 1000 + n }));
    }
    history.save(id(1), record(99, []));
    expect(history.recent(GUILD)).toHaveLength(KEEP_AUDITS);
    expect(history.latest(GUILD)).toEqual(record(KEEP_AUDITS + 4, [{ id: "a", severity: "low", title: "A", items: KEEP_AUDITS + 4 }], { takenAt: 1000 + KEEP_AUDITS + 4 }));
    expect(history.recent(GUILD, 3).map((entry) => entry.score)).toEqual([34, 33, 32]);
    expect(history.latest(id(1)).score).toBe(99);
    // The same audit judged again takes the place of the newest record.
    history.save(GUILD, record(50, [], { takenAt: 2000 }), { replace: true });
    expect(history.recent(GUILD, 2).map((entry) => entry.score)).toEqual([50, 33]);
    // A row nobody can read counts as an audit that found nothing.
    db.prepare("INSERT INTO server_audits (guild_id, taken_at, score, grade, complete, findings) VALUES (?, 9000, 12, 'F', 0, 'not json')").run(GUILD);
    expect(history.latest(GUILD)).toEqual({ takenAt: 9000, score: 12, grade: "F", complete: false, findings: [] });

    expect(history.answers(GUILD)).toEqual({});
    history.saveAnswers(GUILD, { profile: { value: "private", offered: [], at: 5 }, titles: { chosen: [id(1)], offered: [id(1), id(2)], at: 6 }, nonsense: { value: "x" } }, 7);
    expect(history.answers(GUILD)).toEqual({ profile: { value: "private", offered: [], at: 5 }, titles: { chosen: [id(1)], offered: [id(1), id(2)], at: 6 } });
    history.saveAnswers(GUILD, { profile: { value: "public", offered: [], at: 8 } });
    expect(history.answers(GUILD)).toEqual({ profile: { value: "public", offered: [], at: 8 } });
    expect(history.answers(id(1))).toEqual({});
    db.prepare("UPDATE server_audit_answers SET answers = 'broken'").run();
    expect(history.answers(GUILD)).toEqual({});
  });

  it("says how long ago in whole hours, then days", () => {
    const HOUR = 60 * 60 * 1000;
    expect(ago(HOUR, HOUR - 5)).toBe("less than an hour ago");
    expect(ago(2 * HOUR, HOUR)).toBe("1 hour ago");
    expect(ago(48 * HOUR, HOUR)).toBe("47 hours ago");
    expect(ago(73 * HOUR, HOUR)).toBe("3 days ago");
    expect(ago(0, HOUR)).toBe("less than an hour ago");
  });
});

function fakeInteraction({ userId = DEV, server = null, guild, guilds = [], isPublic = null } = {}) {
  const interaction = {
    user: { id: userId },
    guild,
    guildId: guild?.id,
    client: { guilds: { cache: new Map(guilds.map((entry) => [entry.id, entry])) } },
    options: { getString: () => server, getBoolean: () => isPublic, getFocused: () => server ?? "" },
    reply: vi.fn(async () => {}),
    deferReply: vi.fn(async () => {}),
    deferUpdate: vi.fn(async () => {}),
    editReply: vi.fn(async () => {}),
    followUp: vi.fn(async () => {}),
    update: vi.fn(async () => {}),
    showModal: vi.fn(async () => {}),
    respond: vi.fn(async () => {}),
  };
  return interaction;
}

const fakeGuild = (guildId, name, memberCount = 10) => ({ id: guildId, name, memberCount, members: { me: { id: BOT } } });

describe("/serveraudit", () => {
  const developers = { isDeveloper: async (userId) => userId === DEV };
  const here = fakeGuild(GUILD, "Home");
  const there = fakeGuild(id(5000), "Elsewhere", 900);
  const make = (options = {}) => createServerAuditCommand({ developers, guildSettings: new GuildSettings(), logger, collect: vi.fn(async (guild) => tidy({ guild: { ...tidy().guild, id: guild.id, name: guild.name } })), ...options });

  it("refuses everyone but developers, before doing anything", async () => {
    const collect = vi.fn();
    const command = make({ collect });
    const interaction = fakeInteraction({ userId: OWNER, guild: here });
    const outcome = await command.execute(interaction);
    expect(outcome.status).toBe("refused");
    expect(interaction.reply.mock.calls[0][0].content).toContain("only for Rabble's developers");
    expect(collect).not.toHaveBeenCalled();
    expect(interaction.deferReply).not.toHaveBeenCalled();
  });

  it("refuses when the developer check fails or is missing", async () => {
    for (const broken of [{ isDeveloper: async () => Promise.reject(new Error("down")) }, undefined]) {
      const interaction = fakeInteraction({ guild: here });
      expect((await make({ developers: broken }).execute(interaction)).status).toBe("refused");
    }
  });

  // The buttons of the nth row under a card, and the audit's id in their custom ids.
  const row = (message, n) => rowsBelow(message)[n].components;
  const sessionOf = (message) => row(message, 0)[0].custom_id.split(":")[1];
  const CARD = 32768;

  it("answers a developer privately with the overview card, page buttons and the report files", async () => {
    const snapshot = tidy();
    snapshot.roles[0].permissions |= P.Administrator;
    for (let n = 0; n < 40; n += 1) {
      snapshot.channels.push(channel(200 + n, `mod-room-${n}`, { overwrites: [{ id: GUILD, type: "role", allow: P.ManageChannels | P.ManageRoles | P.ManageWebhooks, deny: 0n }] }));
      snapshot.roles.push(role(300 + n, `Role with a fairly long name number ${n}`, 30 + n, 0n));
    }
    const command = make({ collect: async () => snapshot });
    const interaction = fakeInteraction({ guild: here });
    const outcome = await command.execute(interaction);
    expect(outcome.status).toBe("success");
    expect(interaction.deferReply.mock.calls[0][0].flags).toBe(64);
    const sent = interaction.editReply.mock.calls[0][0];
    // A card: no embeds, no text of its own, and no files (they follow in their own message).
    expect(sent.flags).toBe(CARD);
    expect(sent).not.toHaveProperty("embeds");
    expect(sent).not.toHaveProperty("files");
    expect(sent.allowedMentions).toEqual({ parse: [] });
    expect(textOf(sent)).toContain("## Server audit: Home");
    expect(cardSize(sent).parts).toBeLessThanOrEqual(MAX_CARD_PARTS);
    expect(cardSize(sent).text).toBeLessThanOrEqual(MAX_CARD_TEXT);
    const files = interaction.followUp.mock.calls[0][0];
    expect(files.flags).toBe(64);
    expect(files.content).toContain("The whole audit as files");
    expect(files.files.map((file) => file.name)).toEqual([expect.stringMatching(/^audit-home-\d{4}-\d\d-\d\d\.html$/), expect.stringMatching(/^audit-home-\d{4}-\d\d-\d\d\.md$/)]);
    expect(files.files[0].attachment.toString("utf8")).toContain("<title>Server audit: Home</title>");
    expect(files.files[1].attachment.toString("utf8")).toContain("# Server audit: Home");
    const buttons = row(sent, 0);
    expect(buttons.map((button) => [button.label, Boolean(button.disabled)])).toEqual([["Previous", true], [`1 / ${buttons[1].label.split(" / ")[1]}`, true], ["Next", false], ["Post in channel", false], ["Check again", false]]);

    // Next page, by the same developer.
    const next = { ...fakeInteraction({ guild: here }), customId: buttons[2].custom_id };
    expect(next.customId.startsWith(PREFIX)).toBe(true);
    await command.componentPrefixes[PREFIX].handle(next);
    const second = next.update.mock.calls[0][0];
    expect(second.flags).toBe(CARD);
    expect(textOf(second)).toContain("## 🗣️ How the server is run");
    expect(textOf(second)).toContain(": Home");
    expect(second.files).toBeUndefined();
    // Only the overview has the row with the report files and the questions.
    expect(rowsBelow(sent)).toHaveLength(3);
    expect(rowsBelow(second)).toHaveLength(2);

    // The section menu jumps to a section's first page; an unknown section goes nowhere.
    const menu = row(sent, 1)[0];
    expect(menu.custom_id).toBe(`${PREFIX}${sessionOf(sent)}:section`);
    expect(menu.options.map((option) => option.label)).toEqual(["Overview", "How the server is run", "Roles and permissions", "Channels", "Rabble setup", "Permissions, one by one", "Checked and fine"]);
    expect(menu.options.find((option) => option.default).value).toBe("overview");
    expect(menu.options[2].description).toMatch(/^\d+ pages? · \d+ findings?$/);
    const jump = { ...fakeInteraction({ guild: here }), customId: menu.custom_id, values: ["permissions"] };
    await command.componentPrefixes[PREFIX].handle(jump);
    const jumped = jump.update.mock.calls[0][0];
    expect(textOf(jumped)).toContain("## 🔑 Permissions, one by one");
    expect(textOf(jumped)).toContain("⚠️ **Administrator:** every member");
    expect(row(jumped, 1)[0].options.find((option) => option.default).value).toBe("permissions");
    const lost = { ...fakeInteraction({ guild: here }), customId: menu.custom_id, values: ["nowhere"] };
    await command.componentPrefixes[PREFIX].handle(lost);
    expect(lost.update).not.toHaveBeenCalled();

    // Someone else pressing it gets nothing.
    const stranger = { ...fakeInteraction({ userId: OWNER, guild: here }), customId: buttons[2].custom_id };
    await command.componentPrefixes[PREFIX].handle(stranger);
    expect(stranger.update).not.toHaveBeenCalled();
    expect(stranger.reply.mock.calls[0][0].content).toContain("Only the developer who ran this audit");
    expect(stranger.reply.mock.calls[0][0].flags).toBe(64);

    // Post in channel: a new, public card with the same overview, its files after it, and no share button.
    const share = { ...fakeInteraction({ guild: here }), customId: buttons[3].custom_id };
    const shared = await command.componentPrefixes[PREFIX].handle(share);
    expect(shared.status).toBe("success");
    const posted = share.reply.mock.calls[0][0];
    expect(posted.flags).toBe(CARD);
    expect(textOf(posted)).toContain("## Server audit: Home");
    expect(posted.allowedMentions).toEqual({ parse: [] });
    expect(share.followUp.mock.calls[0][0].flags).toBeUndefined();
    expect(share.followUp.mock.calls[0][0].files[1].attachment.toString("utf8")).toContain("# Server audit: Home");
    const publicButtons = row(posted, 0);
    expect(publicButtons.map((button) => button.label)).toEqual(["Previous", buttons[1].label, "Next", "Check again"]);
    // Its pages turn for the developer only.
    const publicNext = { ...fakeInteraction({ guild: here }), customId: publicButtons[2].custom_id };
    await command.componentPrefixes[PREFIX].handle(publicNext);
    expect(row(publicNext.update.mock.calls[0][0], 0)).toHaveLength(4);
    expect(row(publicNext.update.mock.calls[0][0], 1)[0].type).toBe(3);
    const onlooker = { ...fakeInteraction({ userId: OWNER, guild: here }), customId: publicButtons[2].custom_id };
    await command.componentPrefixes[PREFIX].handle(onlooker);
    expect(onlooker.update).not.toHaveBeenCalled();

    // "Report files" sends both again, as the audit stands now: privately from a private audit, in the channel from a public one.
    const filesButton = row(sent, 2).find((button) => button.label === "Report files");
    const again = { ...fakeInteraction({ guild: here }), customId: filesButton.custom_id };
    expect((await command.componentPrefixes[PREFIX].handle(again)).status).toBe("success");
    expect(again.reply.mock.calls[0][0]).toMatchObject({ flags: 64, allowedMentions: { parse: [] } });
    expect(again.reply.mock.calls[0][0].files.map((file) => file.name)).toEqual(files.files.map((file) => file.name));
    const publicFiles = { ...fakeInteraction({ guild: here }), customId: row(posted, 2).find((button) => button.label === "Report files").custom_id };
    await command.componentPrefixes[PREFIX].handle(publicFiles);
    expect(publicFiles.reply.mock.calls[0][0].flags).toBeUndefined();
  });

  it("sends the card in the plain layout when Discord turns its folds down, and still shows the audit when the files fail", async () => {
    resetCardFallback();
    const warn = vi.fn();
    const command = make({ logger: { ...logger, warn } });
    const interaction = fakeInteraction({ guild: here });
    interaction.editReply = vi.fn(async (message) => {
      if (message.components.some((part) => (part.components ?? []).some((child) => child.type === ComponentType.Collapsible))) {
        throw Object.assign(new Error("Invalid Form Body"), { code: 50035 });
      }
    });
    interaction.followUp = vi.fn(async () => Promise.reject(new Error("Request entity too large")));
    expect((await command.execute(interaction)).status).toBe("success");
    expect(interaction.editReply).toHaveBeenCalledTimes(2);
    const plain = interaction.editReply.mock.calls[1][0];
    expect(foldsOf(plain)).toEqual([]);
    // What was in the folds is still on the card, under headings.
    expect(textOf(plain)).toContain("### 📖 How to read this");
    expect(warn.mock.calls.map((call) => call[0])).toEqual(expect.arrayContaining(["Couldn't attach the server audit's report files"]));
    resetCardFallback();
  });

  it("posts in the channel straight away with public: true, and still refuses non-developers", async () => {
    const command = make();
    const interaction = fakeInteraction({ guild: here, isPublic: true });
    await command.execute(interaction);
    expect(interaction.deferReply.mock.calls[0][0]).toEqual({});
    const labels = row(interaction.editReply.mock.calls[0][0], 0).map((button) => button.label);
    expect(labels).not.toContain("Post in channel");
    expect(interaction.followUp.mock.calls[0][0].flags).toBeUndefined();
    const other = fakeInteraction({ userId: OWNER, guild: here, isPublic: true });
    expect((await command.execute(other)).status).toBe("refused");
    expect(other.reply.mock.calls[0][0].flags).toBe(64);
    expect(other.deferReply).not.toHaveBeenCalled();
  });

  const adminOf = (guild) => ({ ...guild, ownerId: OWNER, members: { me: { id: BOT }, cache: new Map([[DEV, { permissions: new PermissionsBitField(P.Administrator) }]]) } });
  const presser = (command, guild) => async (customId, extra = {}) => {
    const interaction = { ...fakeInteraction({ guild, guilds: [guild], ...extra }), customId };
    interaction.user.username = "moe";
    return { interaction, outcome: await command.componentPrefixes[PREFIX].handle(interaction) };
  };
  // The page of the audit that holds the Fix button for finding `number`.
  const pageWithFix = async (press, sent, number) => {
    let page = sent;
    for (let turn = 0; turn < 20 && !buttonsOf(page).some((button) => button.label?.endsWith(` ${number}`) && button.custom_id?.includes(":fix:")); turn += 1) {
      page = (await press(row(page, 0)[2].custom_id)).interaction.update.mock.calls[0][0];
    }
    return page;
  };

  it("fixes a finding only after a preview and Apply, and can undo it", async () => {
    const snapshot = tidy();
    snapshot.roles.push(role(5, "Regular", 2, P.SendMessages));
    const repair = vi.fn(async () => ({ done: 1, unchanged: 0, failed: [], undo: [{ op: "roleSet", roleId: id(5), permissions: P.SendMessages }] }));
    const command = make({ collect: async () => snapshot, repair });
    const admin = adminOf(here);
    const press = presser(command, admin);
    const first = fakeInteraction({ guild: admin, guilds: [admin] });
    await command.execute(first);
    const sent = first.editReply.mock.calls[0][0];
    expect(textOf(sent)).toContain("Nothing changes until you press one and confirm");
    // The Fix button is inside the finding's fold, on its area's page.
    const page = await pageWithFix(press, sent, 1);
    expect(fold(page, "1. 1 role repeat permissions @everyone already gives")).toMatchObject({ description: "🟦 Low · costs 1 point · 🔧 Fix button inside", expanded: false });
    const fix = buttonsOf(page).find((button) => button.label === "Fix 1");
    expect(fix).toMatchObject({ custom_id: `${PREFIX}${sessionOf(sent)}:fix:1`, style: 3 });

    // Fix: a private preview, nothing changed yet.
    const preview = await press(fix.custom_id);
    const shown = preview.interaction.reply.mock.calls[0][0];
    expect(shown.flags).toBe(64);
    expect(shown.content).toContain("Nobody gains or loses access");
    expect(shown.content).toContain("• @Regular: remove Send Messages");
    expect(repair).not.toHaveBeenCalled();
    const [apply, cancel] = shown.components[0].toJSON().components;
    expect([apply.label, cancel.label]).toEqual(["Apply fix", "Cancel"]);

    // Cancel changes nothing.
    const cancelled = await press(cancel.custom_id);
    expect(cancelled.interaction.update.mock.calls[0][0].content).toContain("Nothing was changed");
    expect(repair).not.toHaveBeenCalled();

    // Someone else can't apply it.
    const stranger = await press(apply.custom_id, { userId: OWNER });
    expect(stranger.interaction.reply.mock.calls[0][0].content).toContain("Only the developer who ran this audit");
    expect(repair).not.toHaveBeenCalled();

    // Apply.
    const applied = await press(apply.custom_id);
    expect(applied.outcome.status).toBe("success");
    expect(repair).toHaveBeenCalledTimes(1);
    expect(repair.mock.calls[0][0]).toBe(admin);
    expect(repair.mock.calls[0][1]).toEqual([{ op: "roleRemove", roleId: id(5), remove: P.SendMessages, safe: true }]);
    expect(repair.mock.calls[0][2].reason).toBe(`Server audit fix by moe (${DEV}): 1 role repeat permissions @everyone already gives`);
    const done = applied.interaction.editReply.mock.calls[0][0];
    expect(done.content).toContain("**Fix 1: 1 role repeat permissions @everyone already gives**");
    expect(done.content).toContain("1 changed, 0 already fine, 0 failed.");
    expect(done.content).toContain("Press **Check again**");
    const undo = done.components[0].toJSON().components[0];
    expect(undo.label).toBe("Undo");

    // Applying twice does nothing, and the page shows it as fixed.
    const again = await press(apply.custom_id);
    expect(again.interaction.update.mock.calls[0][0].content).toContain("already applied");
    expect(repair).toHaveBeenCalledTimes(1);
    const refreshed = await pageWithFix(press, sent, 1);
    expect(buttonsOf(refreshed).find((button) => button.custom_id === fix.custom_id)).toMatchObject({ label: "Fixed 1", disabled: true });

    // Undo runs the saved operations, and the finding can be fixed again.
    const undone = await press(undo.custom_id);
    expect(repair.mock.calls[1][1]).toEqual([{ op: "roleSet", roleId: id(5), permissions: P.SendMessages }]);
    expect(repair.mock.calls[1][2].reason).toBe(`Server audit undo by moe (${DEV}): Fix 1: 1 role repeat permissions @everyone already gives`);
    expect(undone.interaction.editReply.mock.calls[0][0]).toMatchObject({ components: [] });
    expect(undone.interaction.editReply.mock.calls[0][0].content).toContain("**Undid: Fix 1");
    expect(buttonsOf(await pageWithFix(press, sent, 1)).find((button) => button.custom_id === fix.custom_id)).toMatchObject({ label: "Fix 1" });
    const nothing = await press(undo.custom_id);
    expect(nothing.interaction.update.mock.calls[0][0].content).toContain("nothing left to undo");
  });

  it("fixes every safe finding at once, and undoes them together", async () => {
    const snapshot = tidy();
    snapshot.roles.push(role(5, "Regular", 2, P.SendMessages));
    // A channel entry for someone who left: removing it changes nobody's access either.
    snapshot.channels[1].overwrites.push({ id: id(777), type: "member", allow: P.SendMessages, deny: 0n });
    // And one fix that does change access, which "Fix all safe" must leave alone.
    snapshot.guild.widgetEnabled = true;
    let call = 0;
    const repair = vi.fn(async (guild, operations) => {
      call += 1;
      return { done: operations.length, unchanged: 0, failed: [], undo: [{ op: "undo", of: call }] };
    });
    const command = make({ collect: async () => snapshot, repair });
    const admin = adminOf(here);
    const press = presser(command, admin);
    const first = fakeInteraction({ guild: admin, guilds: [admin] });
    await command.execute(first);
    const sent = first.editReply.mock.calls[0][0];
    const all = row(sent, 2).find((button) => button.label.startsWith("Fix all safe"));
    expect(all).toMatchObject({ label: "Fix all safe (2)", style: 3 });
    expect(fold(sent, "📖 How to read this").text).toContain("**Fix all safe** applies the 2 fixes that change nobody's access");

    const preview = await press(all.custom_id);
    const shown = preview.interaction.reply.mock.calls[0][0];
    expect(shown.flags).toBe(64);
    expect(shown.content).toContain("**Fix all safe: 2 findings, 2 changes**");
    expect(shown.content).toContain("Nobody gains or loses access");
    expect(shown.content).toMatch(/• \d+\. 1 channel permission for people who left \(1 change\)/);
    expect(shown.content).not.toContain("Server widget");
    expect(repair).not.toHaveBeenCalled();
    const [apply] = shown.components[0].toJSON().components;
    expect(apply).toMatchObject({ label: "Apply 2 fixes", style: 3 });

    const applied = await press(apply.custom_id);
    expect(applied.outcome.status).toBe("success");
    expect(repair).toHaveBeenCalledTimes(2);
    expect(repair.mock.calls.flatMap((entry) => entry[1]).every((operation) => operation.safe === true)).toBe(true);
    const done = applied.interaction.editReply.mock.calls[0][0];
    expect(done.content).toContain("**Fixed 2 findings**");
    expect(done.content).toContain("2 changed, 0 already fine, 0 failed.");
    const undo = done.components[0].toJSON().components[0];
    expect(undo.label).toBe("Undo all");
    // Nothing safe is left, so the button is gone, and pressing Apply again does nothing.
    const overview = (await press(`${PREFIX}${sessionOf(sent)}:0`)).interaction.update.mock.calls[0][0];
    expect(row(overview, 2).map((button) => button.label)).not.toContain("Fix all safe (2)");
    expect((await press(apply.custom_id)).interaction.update.mock.calls[0][0].content).toContain("already applied");
    expect((await press(all.custom_id)).interaction.reply.mock.calls[0][0].content).toContain("no safe fix left");

    // One Undo puts both back: the last finding's changes first.
    await press(undo.custom_id);
    expect(repair).toHaveBeenCalledTimes(3);
    expect(repair.mock.calls[2][1]).toEqual([{ op: "undo", of: 2 }, { op: "undo", of: 1 }]);
    expect(repair.mock.calls[2][2].reason).toBe(`Server audit undo by moe (${DEV}): Fixed 2 findings`);
    const back = (await press(`${PREFIX}${sessionOf(sent)}:0`)).interaction.update.mock.calls[0][0];
    expect(row(back, 2).map((button) => button.label)).toContain("Fix all safe (2)");
  });

  it("checks again in place, and says what changed since the audit before", async () => {
    const history = new AuditHistory();
    const snapshot = tidy();
    snapshot.guild.widgetEnabled = true;
    snapshot.guild.verificationLevel = 0;
    const collect = vi.fn(async () => structuredClone(snapshot));
    const command = make({ collect, history });
    const press = presser(command, here);
    const first = fakeInteraction({ guild: here, guilds: [here] });
    await command.execute(first);
    const sent = first.editReply.mock.calls[0][0];
    expect(textOf(sent)).toContain("first audit of this server on record");
    expect(history.recent(GUILD)).toHaveLength(1);

    // The widget was switched off in the meantime.
    snapshot.guild.widgetEnabled = false;
    const check = row(sent, 0).find((button) => button.label === "Check again");
    const { interaction, outcome } = await press(check.custom_id);
    expect(outcome.status).toBe("success");
    expect(interaction.deferUpdate).toHaveBeenCalledTimes(1);
    expect(collect).toHaveBeenCalledTimes(2);
    const fresh = interaction.editReply.mock.calls[0][0];
    expect(textOf(fresh)).toContain("**Since the last audit** (less than an hour ago)");
    expect(textOf(fresh)).toMatch(/Score \d+ → \d+, up 1 · 1 fixed/);
    expect(fold(fresh, "✅ Fixed since the last audit").text).toBe("🟦 Server widget is on");
    expect(history.recent(GUILD)).toHaveLength(2);
    // The files aren't sent again by themselves: "Report files" gives the new ones, with the comparison in them.
    expect(interaction.followUp).not.toHaveBeenCalled();
    const files = await press(row(fresh, 2).find((button) => button.label === "Report files").custom_id);
    expect(files.interaction.reply.mock.calls[0][0].files[1].attachment.toString("utf8")).toContain("## Since the last audit");

    // A server Rabble has left can't be checked again.
    const gone = { ...fakeInteraction({ guild: here, guilds: [] }), customId: check.custom_id };
    expect((await command.componentPrefixes[PREFIX].handle(gone)).status).toBe("refused");
    expect(gone.reply.mock.calls[0][0].content).toContain("no longer in that server");
    expect(collect).toHaveBeenCalledTimes(2);
  });

  it("asks its questions in a form, keeps the answers for the server and judges by them from then on", async () => {
    resetFormFallback();
    const history = new AuditHistory();
    const command = make({ collect: vi.fn(async () => condensed()), history });
    const press = presser(command, here);
    const first = fakeInteraction({ guild: here, guilds: [here] });
    await command.execute(first);
    const sent = first.editReply.mock.calls[0][0];
    expect(textOf(sent)).toContain("❓ **3 questions** about how this server is run are waiting for you.");
    const before = history.latest(GUILD);
    const ask = row(sent, 2).find((button) => button.label === "Answer questions (3 to answer)");

    // The button opens a form with the questions; nothing is saved by opening it.
    const opened = await press(ask.custom_id);
    expect(opened.outcome).toBeNull();
    const form = opened.interaction.showModal.mock.calls[0][0].toJSON();
    expect(form).toMatchObject({ title: "About this server", custom_id: `${PREFIX}${sessionOf(sent)}:answer:profile,adminPeople,titles` });
    expect(form.custom_id.length).toBeLessThanOrEqual(100);
    expect(form.components.map((part) => [part.label, part.component.type])).toEqual([
      ["What kind of server is this?", ComponentType.RadioGroup],
      ["Why do this many people hold Administrator?", ComponentType.RadioGroup],
      ["Which of these roles are staff titles?", ComponentType.CheckboxGroup],
    ]);
    expect(history.answers(GUILD)).toEqual({});
    // Only the developer who ran the audit gets it.
    const stranger = await press(ask.custom_id, { userId: OWNER });
    expect(stranger.interaction.showModal).not.toHaveBeenCalled();

    // Sending it: the same reading of the server, judged again by the answers.
    const submit = (fields) => ({ ...fakeInteraction({ guild: here, guilds: [here] }), customId: form.custom_id, fields: { fields: new Map(fields) } });
    const sending = submit([["profile", { value: "private" }], ["adminPeople", { value: "needed" }], ["titles", { values: [id(10), id(11)] }]]);
    expect((await command.componentPrefixes[PREFIX].handle(sending)).status).toBe("success");
    const judged = sending.update.mock.calls[0][0];
    expect(judged.flags).toBe(CARD);
    expect(textOf(judged)).toContain("🗣️ Judged by your answers to 3 questions about how this server is run.");
    expect(fold(judged, "🗣️ What your answers changed").text).toContain("• Staff titles: @Owner, @Monarch(Admin) show rank");
    expect(row(judged, 2).map((button) => button.label)).toEqual(["Report files", "Change answers"]);
    // Kept for the server, without anyone's ID, and the audit on record is this one rather than a second one.
    const saved = history.answers(GUILD);
    expect(saved).toMatchObject({ profile: { value: "private" }, adminPeople: { value: "needed" }, titles: { chosen: [id(10), id(11)], offered: [id(10), id(11), id(12)] } });
    expect(JSON.stringify(saved)).not.toContain(id(900));
    expect(history.recent(GUILD)).toHaveLength(1);
    expect(history.latest(GUILD).score).toBeGreaterThan(before.score);
    // Its pages are the new audit's: the titles are gone from the "roles above staff" finding.
    const pages = [judged];
    for (let turn = 0; turn < 12 && !row(pages.at(-1), 0)[2].disabled; turn += 1) {
      pages.push((await press(row(pages.at(-1), 0)[2].custom_id)).interaction.update.mock.calls[0][0]);
    }
    const everything = pages.map((page) => textOf(page)).join("\n");
    expect(everything).toContain("@Xilent's color (1 member)");
    expect(everything).not.toContain("@Owner (4 members)");

    // A form that comes back without a usable answer changes nothing.
    const empty = submit([["profile", { value: "nonsense" }]]);
    expect((await command.componentPrefixes[PREFIX].handle(empty))?.status).not.toBe("success");
    expect(empty.update).not.toHaveBeenCalled();
    expect(history.answers(GUILD)).toEqual(saved);

    // The next audit of this server doesn't ask again.
    const second = fakeInteraction({ guild: here, guilds: [here] });
    await command.execute(second);
    const later = second.editReply.mock.calls[0][0];
    expect(textOf(later)).toContain("🗣️ Judged by your answers to 3 questions");
    expect(row(later, 2).map((button) => button.label)).toEqual(["Report files", "Change answers"]);
    // "Change answers" opens the form with the standing answers ticked.
    const change = await press(row(later, 2)[1].custom_id);
    const again = change.interaction.showModal.mock.calls[0][0].toJSON();
    expect(again.components[0].component.options.find((option) => option.default).value).toBe("private");
    expect(again.components[2].component.options.map((option) => option.default)).toEqual([true, true, false]);
  });

  it("opens the questions as plain menus when Discord turns the newest fields down", async () => {
    resetFormFallback();
    const warn = vi.fn();
    const command = make({ collect: vi.fn(async () => condensed()), logger: { ...logger, warn } });
    const first = fakeInteraction({ guild: here, guilds: [here] });
    await command.execute(first);
    const ask = row(first.editReply.mock.calls[0][0], 2)[1];
    const opening = { ...fakeInteraction({ guild: here, guilds: [here] }), customId: ask.custom_id };
    opening.showModal = vi.fn(async (modal) => {
      if (modal.toJSON().components.some((part) => part.component.type !== ComponentType.StringSelect)) {
        throw Object.assign(new Error("Invalid Form Body"), { code: 50035 });
      }
    });
    await command.componentPrefixes[PREFIX].handle(opening);
    expect(opening.showModal).toHaveBeenCalledTimes(2);
    const plain = opening.showModal.mock.calls[1][0].toJSON();
    expect(plain.components.map((part) => part.component.type)).toEqual([ComponentType.StringSelect, ComponentType.StringSelect, ComponentType.StringSelect]);
    expect(plain.components[2].component.options.map((option) => option.label)).toEqual(["@Owner", "@Monarch(Admin)", "@Xilent's color"]);
    expect(warn).toHaveBeenCalledTimes(1);
    resetFormFallback();
  });

  it("carries on without a history that can't be read or written", async () => {
    const warn = vi.fn();
    const broken = { recent: () => { throw new Error("disk"); }, answers: () => { throw new Error("disk"); }, save: () => { throw new Error("disk"); }, saveAnswers: () => { throw new Error("disk"); } };
    const command = make({ history: broken, logger: { ...logger, warn } });
    const interaction = fakeInteraction({ guild: here });
    expect((await command.execute(interaction)).status).toBe("success");
    expect(textOf(interaction.editReply.mock.calls[0][0])).toContain("## Server audit: Home");
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it("refuses to fix a server where the developer isn't an administrator", async () => {
    const snapshot = tidy();
    snapshot.roles.push(role(5, "Regular", 2, P.SendMessages));
    const repair = vi.fn();
    const command = make({ collect: async () => snapshot, repair });
    for (const members of [new Map([[DEV, { permissions: new PermissionsBitField(P.ManageGuild) }]]), new Map()]) {
      const remote = { ...there, ownerId: OWNER, members: { me: { id: BOT }, cache: members, fetch: async () => Promise.reject(new Error("Unknown Member")) } };
      const first = fakeInteraction({ guild: here, guilds: [here, remote], server: remote.id });
      await command.execute(first);
      const sessionId = sessionOf(first.editReply.mock.calls[0][0]);
      const apply = { ...fakeInteraction({ guild: here, guilds: [here, remote] }), customId: `${PREFIX}${sessionId}:apply:1` };
      const outcome = await command.componentPrefixes[PREFIX].handle(apply);
      expect(outcome.status).toBe("refused");
      expect(apply.update.mock.calls[0][0].content).toContain("where you are an Administrator or the owner");
    }
    expect(repair).not.toHaveBeenCalled();
  });

  it("ignores Fix buttons for findings without a fix or out of range", async () => {
    const snapshot = tidy();
    snapshot.guild.mfaLevel = 0;
    const repair = vi.fn();
    const command = make({ collect: async () => snapshot, repair });
    const first = fakeInteraction({ guild: here });
    await command.execute(first);
    const sessionId = sessionOf(first.editReply.mock.calls[0][0]);
    for (const target of ["apply:1", "apply:99", "fix:0", "apply:x", "ask:9", "ask:x", "answer:nonsense"]) {
      const interaction = { ...fakeInteraction({ guild: here }), customId: `${PREFIX}${sessionId}:${target}` };
      await command.componentPrefixes[PREFIX].handle(interaction);
      expect(interaction.reply.mock.calls[0][0].content).toContain("expired");
    }
    expect(repair).not.toHaveBeenCalled();
  });

  it("expires page buttons after half an hour", async () => {
    let time = 0;
    const snapshot = tidy();
    snapshot.roles[0].permissions |= P.Administrator;
    const command = make({ collect: async () => snapshot, now: () => time });
    const interaction = fakeInteraction({ guild: here });
    await command.execute(interaction);
    const next = row(interaction.editReply.mock.calls[0][0], 0)[2].custom_id;
    time = 31 * 60 * 1000;
    const late = { ...fakeInteraction({ guild: here }), customId: next };
    await command.componentPrefixes[PREFIX].handle(late);
    expect(late.update).not.toHaveBeenCalled();
  });

  it("audits another server by ID, and refuses IDs Rabble isn't in", async () => {
    const collect = vi.fn(async () => tidy());
    const command = make({ collect });
    await command.execute(fakeInteraction({ guild: here, guilds: [here, there], server: there.id }));
    expect(collect.mock.calls[0][0]).toBe(there);

    for (const server of ["not-an-id", id(7777)]) {
      const interaction = fakeInteraction({ guild: here, guilds: [here, there], server });
      expect((await command.execute(interaction)).status).toBe("refused");
      expect(interaction.deferReply).not.toHaveBeenCalled();
    }
    expect(collect).toHaveBeenCalledTimes(1);
  });

  it("suggests servers to developers only", async () => {
    const command = make();
    const dev = fakeInteraction({ guild: here, guilds: [here, there], server: "else" });
    await command.autocomplete(dev);
    expect(dev.respond.mock.calls[0][0]).toEqual([{ name: "Elsewhere (900 members)", value: there.id }]);
    const other = fakeInteraction({ userId: OWNER, guild: here, guilds: [here, there], server: "" });
    await command.autocomplete(other);
    expect(other.respond.mock.calls[0][0]).toEqual([]);
  });

  it("is hidden from non-admins and ignores a server's command rules", () => {
    const command = make();
    expect(command.data.default_member_permissions).toBe("0");
    expect(command.data.contexts).toEqual([0]);
    const guildSettings = new GuildSettings();
    guildSettings.set(GUILD, Setting.COMMAND_RULES, { [COMMAND_NAME]: { disabled: true } });
    const interaction = { guildId: GUILD, member: { roles: { cache: new Map() } }, memberPermissions: new PermissionsBitField(0n) };
    expect(commandVerdict(interaction, command, guildSettings)).toEqual({});
  });
});

describe("developer-only commands", () => {
  const developers = { isDeveloper: async (userId) => userId === DEV };

  it("are left out of the command list, the registration and the catalog unless developers are given", () => {
    const base = { logger, guildSettings: new GuildSettings() };
    const without = createCommands(base);
    expect(without.has(COMMAND_NAME)).toBe(false);
    const withDevelopers = createCommands({ ...base, developers });
    expect(withDevelopers.get(COMMAND_NAME).devOnly).toBe(true);
    expect(developerCommands(withDevelopers).map((command) => command.name)).toEqual([COMMAND_NAME]);
    expect(withDevelopers.size).toBe(without.size + 1);
    // What goes to Discord globally and what the dashboard lists come from the list without it.
    expect(commandPayload(without.values()).some((command) => command.name === COMMAND_NAME)).toBe(false);
    expect(commandCatalog(without).some((command) => command.name === COMMAND_NAME)).toBe(false);
  });

  const devs = { ...developers, developerIds: async () => [DEV] };
  const admin = { permissions: new PermissionsBitField(P.Administrator) };
  const plain = { permissions: new PermissionsBitField(P.SendMessages) };
  // A server with `members` cached; anyone else is looked up and not found.
  const server = (n, ownerId, members = {}) => ({
    id: id(n),
    ownerId,
    members: {
      cache: new Map(Object.entries(members)),
      fetch: vi.fn(async () => {
        throw new Error("Unknown Member");
      }),
    },
  });

  it("finds developers in a server: owner, admin member, ordinary member, or nobody", async () => {
    expect(await developerPresence(server(1, DEV), [DEV])).toEqual({ adminsOnly: true });
    expect(await developerPresence(server(2, OWNER, { [DEV]: admin }), [DEV])).toEqual({ adminsOnly: true });
    expect(await developerPresence(server(3, OWNER, { [DEV]: plain }), [DEV])).toEqual({ adminsOnly: false });
    const empty = server(4, OWNER);
    expect(await developerPresence(empty, [DEV])).toBeNull();
    expect(empty.members.fetch).toHaveBeenCalledWith({ user: DEV });
    // Not cached, but Discord knows them.
    const fetched = server(5, OWNER);
    fetched.members.fetch = vi.fn(async () => plain);
    expect(await developerPresence(fetched, [DEV])).toEqual({ adminsOnly: false });
  });

  it("go to every server a developer is in, hidden from non-admins where the developer is an admin", async () => {
    const guilds = [server(1, DEV), server(2, OWNER, { [DEV]: plain }), server(3, OWNER), server(4, OWNER), server(5, OWNER, { [DEV]: admin })];
    const create = vi.fn(async (data, guildId) => {
      if (guildId === id(5)) {
        throw new Error("Missing Access");
      }
    });
    const commands = createCommands({ logger, guildSettings: new GuildSettings(), developers: devs });
    const sync = createDeveloperCommandSync({ application: { commands: { create } }, commands, developers: devs, guildIds: [id(4)], logger });
    expect(await sync.all(guilds)).toEqual([id(1), id(2), id(4)]);
    expect(create.mock.calls.map(([data, guildId]) => [data.name, data.default_member_permissions, guildId])).toEqual([
      [COMMAND_NAME, "0", id(1)],
      [COMMAND_NAME, undefined, id(2)],
      [COMMAND_NAME, "0", id(4)],
      [COMMAND_NAME, "0", id(5)],
    ]);
    expect(dataFor(commands.get(COMMAND_NAME), false)).not.toHaveProperty("default_member_permissions");
    // The command's own data is untouched.
    expect(commands.get(COMMAND_NAME).data.default_member_permissions).toBe("0");
  });

  it("follow a developer who joins a server, and nobody else", async () => {
    const create = vi.fn(async () => {});
    const commands = createCommands({ logger, guildSettings: new GuildSettings(), developers: devs });
    const sync = createDeveloperCommandSync({ application: { commands: { create } }, commands, developers: devs, logger });
    expect(await sync.memberJoined({ id: OWNER, user: {}, guild: server(1, OWNER) })).toBe(false);
    expect(await sync.memberJoined({ id: DEV, user: { bot: true }, guild: server(1, OWNER) })).toBe(false);
    expect(create).not.toHaveBeenCalled();
    expect(await sync.memberJoined({ id: DEV, user: {}, guild: server(2, OWNER, { [DEV]: plain }) })).toBe(true);
    expect(create.mock.calls[0][1]).toBe(id(2));
    // Rabble added to a server no developer is in: nothing.
    expect(await sync.guild(server(3, OWNER))).toBe(false);
  });

  it("register nothing without a developer check (custom bots)", async () => {
    const create = vi.fn();
    const commands = createCommands({ logger, guildSettings: new GuildSettings() });
    const sync = createDeveloperCommandSync({ application: { commands: { create } }, commands, developers: null, logger });
    expect(await sync.all([server(1, DEV)])).toEqual([]);
    expect(await sync.guild(server(1, DEV))).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });

  it("lists every developer: DEVELOPER_IDS, the owner and the team", async () => {
    const check = createDeveloperCheck({ discord: { application: async () => ({ owner: { id: OWNER } }) }, developerIds: [DEV], logger });
    expect((await check.developerIds()).sort()).toEqual([OWNER, DEV].sort());
    const down = createDeveloperCheck({ discord: { application: async () => Promise.reject(new Error("down")) }, developerIds: [DEV], logger });
    expect(await down.developerIds()).toEqual([DEV]);
  });

  // The ready handler can't run in tests (no login), so its wiring is checked in the source:
  // a name used there but never defined once took the command down in production.
  it("are wired into the bot's start-up", () => {
    const source = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
    expect(source).toMatch(/const developers = isCustom\s+\? null\s+: createDeveloperCheck\(/);
    expect(source).toMatch(/createCommands\(\{[^}]*\bdevelopers,/);
    expect(source).toMatch(/createDeveloperCommandSync\(\{[^}]*\bdevelopers,/);
    expect(source.indexOf("const developers =")).toBeLessThan(source.indexOf("createDeveloperCommandSync({"));
  });

  it("reads DEVELOPER_GUILD_IDS", () => {
    expect(developerGuildIds({})).toEqual([]);
    expect(developerGuildIds({ DEVELOPER_GUILD_IDS: `${id(1)}, ${id(2)} ${id(1)}` })).toEqual([id(1), id(2)]);
    expect(() => developerGuildIds({ DEVELOPER_GUILD_IDS: "my-server" })).toThrow(/DEVELOPER_GUILD_IDS/);
    const token = ["MTIzNDU2Nzg5MDEyMzQ1Njc4", "GabcDE", "abcdefghijklmnopqrstuvwxyz0123456789ab"].join(".");
    expect(loadBotConfig({ DISCORD_TOKEN: token, DEVELOPER_IDS: DEV })).toMatchObject({ developerIds: [DEV], developerGuildIds: [] });
  });
});
