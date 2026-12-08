import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { PermissionFlagsBits as P, PermissionsBitField } from "discord.js";
import { applyRepair, describeOperation, isSafe } from "../src/audit/repairs.js";
import { auditHtml, esc } from "../src/audit/htmlReport.js";
import { channelMatrix, nodeMatrix, roleMatrix } from "../src/audit/nodeMatrix.js";
import { ALL_BITS, effectiveIn, inertBits, labelsIn, PERMISSION_NODES } from "../src/audit/permissionNodes.js";
import { auditEmbeds, auditMarkdown, auditPages, auditSections, findingBlock, FIXES_PER_PAGE, pageGroups, paginate, reportFileName } from "../src/audit/report.js";
import { collectSnapshot } from "../src/audit/snapshot.js";
import { auditServer, everyoneCanView, gradeOf, scoreOf, Severity } from "../src/audit/serverAudit.js";
import { createDeveloperCommandSync, dataFor, developerCommands, developerPresence } from "../src/commands/developerCommands.js";
import { createCommands } from "../src/commands/index.js";
import { commandPayload } from "../src/commands/registration.js";
import { COMMAND_NAME, createServerAuditCommand, PREFIX } from "../src/commands/serverAudit.js";
import { developerGuildIds, loadBotConfig } from "../src/config.js";
import { commandCatalog, commandVerdict } from "../src/permissions/commandRules.js";
import { createDeveloperCheck } from "../src/dashboard/developer.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";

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
  });
});

describe("collectSnapshot", () => {
  const perms = (bits) => new PermissionsBitField(bits);
  function fakeGuild({ refuse = false, loaded = true } = {}) {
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
      roles: { cache: new Map([[GUILD, { id: GUILD, name: "@everyone", position: 0, permissions: perms(P.ViewChannel) }], [id(1), { id: id(1), name: "Admin", position: 5, permissions: perms(P.Administrator), mentionable: true }], [id(3), { id: id(3), name: "Rabble", position: 8, permissions: perms(P.ManageRoles), managed: true }]]) },
      channels: {
        cache: new Map([
          [id(52), { id: id(52), name: "general", type: 0, parentId: id(60), permissionsLocked: false, permissionOverwrites: { cache: new Map([[id(900), { id: id(900), type: 1, allow: perms(P.ManageMessages), deny: perms(0n) }]]) } }],
          [id(70), { id: id(70), name: "a thread", isThread: () => true }],
        ]),
      },
      fetchWebhooks: fetcher("webhooks", new Map([["1", { id: "1", name: "Hook", channelId: id(52), type: 1, owner: { id: OWNER, username: "owner", bot: false }, applicationId: null }]])),
      invites: { fetch: fetcher("invites", new Map([["x", { code: "x", maxAge: 0, maxUses: 0, uses: 2, inviter: { id: OWNER, username: "owner" } }]])) },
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
    expect(snapshot.invites[0]).toMatchObject({ code: "x", inviterId: OWNER });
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
    expect(auditServer(snapshot).facts.membersKnown).toBe(false);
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

  it("builds a summary page and finding pages within Discord's limits", () => {
    const audit = auditServer(messy());
    const embeds = auditEmbeds(audit, { id: GUILD, name: "Messy" });
    expect(embeds.length).toBeGreaterThan(1);
    expect(embeds[0].title).toBe("Server audit: Messy");
    expect(embeds[0].description).toContain(`Score ${audit.score}/100`);
    expect(embeds[0].description).toContain("🟥 1. @everyone has server-control permissions");
    expect(embeds[0].fields.map((field) => field.name)).toContain("How to read this");
    for (const [index, embed] of embeds.entries()) {
      expect(embed.description.length).toBeLessThanOrEqual(4096);
      expect(embed.footer.text).toContain(`Page ${index + 1} of ${embeds.length}`);
    }
    expect(embeds[1].title).toBe("🎭 Roles and permissions: Messy");
    expect(embeds[1].description).toContain("**Fix:**");
    expect(embeds[1].description).toContain("*Critical · costs 20 points*");
    expect(embeds[1].footer.text).toContain("Roles and permissions");
  });

  it("shows a few items per finding in the embed and all of them in the file", () => {
    const audit = auditServer(messy());
    const empty = find(audit, "empty-roles");
    expect(findingBlock(empty)).toContain("and 24 more in the report files");
    expect(findingBlock(empty)).toContain("**Where (30)**");
    const markdown = auditMarkdown(audit, { id: GUILD, name: "Messy" }, { takenAt: Date.UTC(2026, 11, 7, 1, 5) });
    expect(markdown).toContain("# Server audit: Messy");
    expect(markdown).toContain("2026-12-07 01:05 UTC");
    expect(markdown).toContain("- @Unused 29");
    expect(markdown).toContain("### [Critical] @everyone has server-control permissions");
    expect(markdown).toContain("## Checked and fine");
  });

  it("adds the full inventory to the file", () => {
    const snapshot = messy();
    snapshot.staff = [{ id: OWNER, name: "owner", owner: true, permissions: P.Administrator, topRole: "Admin", joinedAt: Date.UTC(2025, 0, 2) }];
    snapshot.channels.push(channel(60, "Staff", { type: 4, position: 9, overwrites: [{ id: GUILD, type: "role", allow: 0n, deny: P.ViewChannel }, { id: id(2), type: "role", allow: P.ViewChannel, deny: 0n }] }), channel(61, "mod|chat", { parentId: id(60), slowmode: 30, overwrites: [{ id: GUILD, type: "role", allow: 0n, deny: P.ViewChannel }, { id: id(2), type: "role", allow: P.ViewChannel, deny: 0n }] }));
    snapshot.webhooks = [{ id: "1", name: "Deploys", channelId: id(52), type: 1, ownerId: OWNER, ownerName: "owner", ownerIsBot: false }];
    const markdown = auditMarkdown(auditServer(snapshot), { id: GUILD, name: "Messy" }, { snapshot });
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
    expect(auditMarkdown(auditServer(snapshot), { id: GUILD, name: "Messy" })).not.toContain("# Inventory");
  });

  it("breaks the summary down by area", () => {
    const embeds = auditEmbeds(auditServer(messy()), { id: GUILD, name: "Messy" });
    const areas = embeds[0].fields.find((field) => field.name === "By area").value;
    expect(areas).toContain("**Roles and permissions:** 1 critical");
    expect(areas).toContain("**Staff and members:** nothing found");
  });

  it("splits the pages into sections: overview, each area with findings, the permissions and what passed", () => {
    const snapshot = messy();
    const audit = auditServer(snapshot);
    const pages = auditPages(audit, { id: GUILD, name: "Messy" }, snapshot);
    const sections = auditSections(pages);
    expect(sections.map((section) => section.label)).toEqual(["Overview", "Roles and permissions", "Safety settings", "Permissions, one by one", "Checked and fine"]);
    expect(sections[0]).toMatchObject({ key: "overview", first: 0, pages: 1 });
    expect(sections.reduce((count, section) => count + section.pages, 0)).toBe(pages.length);
    // Each finding sits in its own area's section, under its number.
    for (const [index, finding] of audit.findings.entries()) {
      const home = pages.filter((page) => page.sectionLabel === finding.area).map((page) => page.embed.description).join("\n");
      expect(home).toContain(`**${index + 1}. ${finding.title}**`);
    }
    // Every permission is listed once, with who holds it.
    const permissions = pages.filter((page) => page.section === "permissions").map((page) => page.embed.description).join("\n");
    for (const node of PERMISSION_NODES) {
      expect(permissions.split(`**${node.label}:**`)).toHaveLength(2);
    }
    expect(permissions).toContain("**Server control** · can take the server over or empty it");
    expect(permissions).toContain("**Administrator roles hold all of them:** @Admin");
    for (const page of pages) {
      expect(page.embed.description.length).toBeLessThanOrEqual(4096);
    }
    expect(pages.at(-1).embed.description).toContain("✅ ");
    // Without the snapshot there is no permissions section.
    expect(auditSections(auditPages(audit, { id: GUILD, name: "Messy" })).map((section) => section.key)).not.toContain("permissions");
  });

  it("puts at most 15 fixable findings on a page, leaving a row for the section menu", () => {
    expect(FIXES_PER_PAGE).toBe(15);
    const blocks = Array.from({ length: 45 }, () => "x");
    expect(pageGroups(blocks, 3600, { counted: (index) => index % 2 === 0, perPage: 15 }).map((group) => group.length)).toEqual([30, 15]);
    const pages = auditPages(auditServer(messy()), { id: GUILD, name: "Messy" });
    expect(pages[0].fixable).toEqual([]);
    expect(pages.flatMap((page) => page.fixable)[0]).toBe(1);
  });

  it("keeps blocks whole when paging, and names the file after the server", () => {
    expect(paginate(["a".repeat(60), "b".repeat(60), "c".repeat(10)], 100)).toEqual(["a".repeat(60), `${"b".repeat(60)}\n\n${"c".repeat(10)}`]);
    expect(reportFileName({ id: GUILD, name: "Moe's Server!" }, Date.UTC(2026, 11, 7))).toBe("audit-moe-s-server-2026-12-07.md");
    expect(reportFileName({ id: GUILD, name: "日本" }, Date.UTC(2026, 11, 7))).toBe(`audit-${GUILD}-2026-12-07.md`);
    expect(reportFileName({ id: GUILD, name: "Home" }, Date.UTC(2026, 11, 7), "html")).toBe("audit-home-2026-12-07.html");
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
    update: vi.fn(async () => {}),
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

  it("answers a developer privately with the summary, page buttons and the report file", async () => {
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
    expect(sent.embeds).toHaveLength(1);
    expect(sent.embeds[0].title).toBe("Server audit: Home");
    expect(sent.files.map((file) => file.name)).toEqual([expect.stringMatching(/^audit-home-\d{4}-\d\d-\d\d\.html$/), expect.stringMatching(/^audit-home-\d{4}-\d\d-\d\d\.md$/)]);
    expect(sent.files[0].attachment.toString("utf8")).toContain("<title>Server audit: Home</title>");
    expect(sent.files[1].attachment.toString("utf8")).toContain("# Server audit: Home");
    const buttons = sent.components[0].toJSON().components;
    expect(buttons.map((button) => [button.label, Boolean(button.disabled)])).toEqual([["Previous", true], [`1 / ${buttons[1].label.split(" / ")[1]}`, true], ["Next", false], ["Post in channel", false]]);

    // Next page, by the same developer.
    const next = { ...fakeInteraction({ guild: here }), customId: buttons[2].custom_id };
    expect(next.customId.startsWith(PREFIX)).toBe(true);
    await command.componentPrefixes[PREFIX].handle(next);
    expect(next.update.mock.calls[0][0].embeds[0].title).toContain("Roles and permissions");
    expect(next.update.mock.calls[0][0].embeds[0].title).toContain(": Home");
    expect(next.update.mock.calls[0][0].files).toBeUndefined();

    // The section menu jumps to a section's first page; an unknown section goes nowhere.
    const menu = sent.components[1].toJSON().components[0];
    expect(menu.custom_id).toBe(`${buttons[0].custom_id.split(":").slice(0, 2).join(":")}:section`);
    expect(menu.options.map((option) => option.label)).toEqual(["Overview", "Roles and permissions", "Channels", "Rabble setup", "Permissions, one by one", "Checked and fine"]);
    expect(menu.options.find((option) => option.default).value).toBe("overview");
    expect(menu.options[1].description).toMatch(/^\d+ pages? · \d+ findings?$/);
    const jump = { ...fakeInteraction({ guild: here }), customId: menu.custom_id, values: ["permissions"] };
    await command.componentPrefixes[PREFIX].handle(jump);
    const jumped = jump.update.mock.calls[0][0];
    expect(jumped.embeds[0].title).toContain("Permissions, one by one");
    expect(jumped.embeds[0].description).toContain("⚠️ **Administrator:** every member");
    expect(jumped.components[1].toJSON().components[0].options.find((option) => option.default).value).toBe("permissions");
    const lost = { ...fakeInteraction({ guild: here }), customId: menu.custom_id, values: ["nowhere"] };
    await command.componentPrefixes[PREFIX].handle(lost);
    expect(lost.update).not.toHaveBeenCalled();

    // Someone else pressing it gets nothing.
    const stranger = { ...fakeInteraction({ userId: OWNER, guild: here }), customId: buttons[2].custom_id };
    await command.componentPrefixes[PREFIX].handle(stranger);
    expect(stranger.update).not.toHaveBeenCalled();
    expect(stranger.reply.mock.calls[0][0].content).toContain("Only the developer who ran this audit");
    expect(stranger.reply.mock.calls[0][0].flags).toBe(64);

    // Post in channel: a new, public message with the same summary and file, and no share button.
    const share = { ...fakeInteraction({ guild: here }), customId: buttons[3].custom_id };
    const shared = await command.componentPrefixes[PREFIX].handle(share);
    expect(shared.status).toBe("success");
    const posted = share.reply.mock.calls[0][0];
    expect(posted.flags).toBeUndefined();
    expect(posted.embeds[0].title).toBe("Server audit: Home");
    expect(posted.files[1].attachment.toString("utf8")).toContain("# Server audit: Home");
    expect(posted.allowedMentions).toEqual({ parse: [] });
    const publicButtons = posted.components[0].toJSON().components;
    expect(publicButtons.map((button) => button.label)).not.toContain("Post in channel");
    // Its pages turn for the developer only.
    const publicNext = { ...fakeInteraction({ guild: here }), customId: publicButtons[2].custom_id };
    await command.componentPrefixes[PREFIX].handle(publicNext);
    expect(publicNext.update.mock.calls[0][0].components[0].toJSON().components).toHaveLength(3);
    expect(publicNext.update.mock.calls[0][0].components[1].toJSON().components[0].type).toBe(3);
    const onlooker = { ...fakeInteraction({ userId: OWNER, guild: here }), customId: publicButtons[2].custom_id };
    await command.componentPrefixes[PREFIX].handle(onlooker);
    expect(onlooker.update).not.toHaveBeenCalled();
  });

  it("posts in the channel straight away with public: true, and still refuses non-developers", async () => {
    const command = make();
    const interaction = fakeInteraction({ guild: here, isPublic: true });
    await command.execute(interaction);
    expect(interaction.deferReply.mock.calls[0][0]).toEqual({});
    const labels = interaction.editReply.mock.calls[0][0].components[0].toJSON().components.map((button) => button.label);
    expect(labels).not.toContain("Post in channel");
    const other = fakeInteraction({ userId: OWNER, guild: here, isPublic: true });
    expect((await command.execute(other)).status).toBe("refused");
    expect(other.reply.mock.calls[0][0].flags).toBe(64);
    expect(other.deferReply).not.toHaveBeenCalled();
  });

  it("fixes a finding only after a preview and Apply, and can undo it", async () => {
    const snapshot = tidy();
    snapshot.roles.push(role(5, "Regular", 2, P.SendMessages));
    const repair = vi.fn(async () => ({ done: 1, unchanged: 0, failed: [], undo: [{ op: "roleSet", roleId: id(5), permissions: P.SendMessages }] }));
    const command = make({ collect: async () => snapshot, repair });
    const admin = { ...here, ownerId: OWNER, members: { me: { id: BOT }, cache: new Map([[DEV, { permissions: new PermissionsBitField(P.Administrator) }]]) } };
    const press = async (customId, extra = {}) => {
      const interaction = { ...fakeInteraction({ guild: admin, guilds: [admin], ...extra }), customId };
      interaction.user.username = "moe";
      return { interaction, outcome: await command.componentPrefixes[PREFIX].handle(interaction) };
    };
    const first = fakeInteraction({ guild: admin, guilds: [admin] });
    await command.execute(first);
    const sent = first.editReply.mock.calls[0][0];
    expect(sent.embeds[0].footer.text).toContain("Nothing changes until you press one and confirm");
    // The Fix button is on the findings page.
    const next = await press(sent.components[0].toJSON().components[2].custom_id);
    const page = next.interaction.update.mock.calls[0][0];
    expect(page.embeds[0].description).toContain("**1. 1 role repeat permissions @everyone already gives** 🔧");
    expect(page.embeds[0].description).toContain("*Low · costs 1 points*");
    const fix = page.components[2].toJSON().components[0];
    expect(fix.label).toBe("Fix 1");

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
    expect(done.content).toContain("1 changed, 0 already fine, 0 failed.");
    const undo = done.components[0].toJSON().components[0];
    expect(undo.label).toBe("Undo");

    // Applying twice does nothing, and the page shows it as fixed.
    const again = await press(apply.custom_id);
    expect(again.interaction.update.mock.calls[0][0].content).toContain("already applied");
    expect(repair).toHaveBeenCalledTimes(1);
    const refreshed = await press(sent.components[0].toJSON().components[2].custom_id);
    expect(refreshed.interaction.update.mock.calls[0][0].components[2].toJSON().components[0]).toMatchObject({ label: "Fixed 1", disabled: true });

    // Undo runs the saved operations.
    const undone = await press(undo.custom_id);
    expect(repair.mock.calls[1][1]).toEqual([{ op: "roleSet", roleId: id(5), permissions: P.SendMessages }]);
    expect(repair.mock.calls[1][2].reason).toContain("Server audit undo by moe");
    expect(undone.interaction.editReply.mock.calls[0][0].components).toEqual([]);
    const nothing = await press(undo.custom_id);
    expect(nothing.interaction.update.mock.calls[0][0].content).toContain("nothing left to undo");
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
      const sessionId = first.editReply.mock.calls[0][0].components[0].toJSON().components[0].custom_id.split(":")[1];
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
    const sessionId = first.editReply.mock.calls[0][0].components[0].toJSON().components[0].custom_id.split(":")[1];
    for (const target of ["apply:1", "apply:99", "fix:0", "apply:x"]) {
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
    const next = interaction.editReply.mock.calls[0][0].components[0].toJSON().components[2].custom_id;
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
