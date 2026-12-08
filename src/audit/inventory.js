// The reference half of /serveraudit's report file: everything the audit read,
// as tables, so a finding can be checked against the full picture. Parts the
// snapshot doesn't have (audit/snapshot.js) are left out.

import { Setting } from "../settings/guildSettings.js";
import { channelMatrix, nodeMatrix, roleMatrix } from "./nodeMatrix.js";
import { TIER_LABEL } from "./permissionNodes.js";
import { helpers as h } from "./serverAudit.js";

const CATEGORY = 4;
const KIND = { 0: "text", 2: "voice", 4: "category", 5: "announcement", 13: "stage", 15: "forum", 16: "media" };
const VERIFICATION = ["None", "Low", "Medium", "High", "Highest"];
const FILTER = ["Off", "Members without roles", "All members"];
const ALL = [...h.CRITICAL_PERMISSIONS, ...h.STAFF_PERMISSIONS];

const cell = (text) => String(text ?? "").replace(/\|/g, "/").replace(/\s+/g, " ").trim() || "-";
const table = (head, rows) => [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`), ""];
const day = (time) => (typeof time === "number" ? new Date(time).toISOString().slice(0, 10) : "-");
const duration = (seconds) => (seconds === 0 ? "never" : seconds >= 86400 ? `${Math.round(seconds / 86400)} d` : seconds >= 3600 ? `${Math.round(seconds / 3600)} h` : seconds >= 60 ? `${Math.round(seconds / 60)} min` : `${seconds} s`);
const strong = (bits) => {
  const list = h.held(bits, ALL);
  return list.length > 0 ? h.names(list) : "-";
};

// Lines of Markdown: the reference tables, then the permissions one by one.
export const inventoryMarkdown = (snapshot) => [...referenceMarkdown(snapshot), ...permissionsMarkdown(snapshot)];

// Settings, roles, staff, bots, channels, invites, webhooks, AutoMod and Rabble's setup.
export function referenceMarkdown(snapshot) {
  const { guild, roles, channels } = snapshot;
  const settings = snapshot.rabble?.settings ?? {};
  const everyone = roles.find((role) => role.id === guild.id);
  const roleById = new Map(roles.map((role) => [role.id, role]));
  const channelById = new Map(channels.map((channel) => [channel.id, channel]));
  const channelName = (id) => (channelById.has(id) ? h.channelLabel(channelById.get(id)) : id ? `deleted (${id})` : "not set");
  const roleName = (id) => (roleById.has(id) ? h.roleLabel(roleById.get(id)) : id ? `deleted (${id})` : "not set");
  const lines = ["# Inventory", "", "Everything the audit read, for reference.", ""];

  lines.push(
    "## Server settings",
    "",
    ...table(
      ["Setting", "Value"],
      [
        ["Owner", guild.ownerId],
        ["Created", day(guild.createdAt)],
        ["Members", guild.memberCount],
        ["Verification level", VERIFICATION[guild.verificationLevel] ?? guild.verificationLevel],
        ["Explicit image filter", FILTER[guild.explicitContentFilter] ?? guild.explicitContentFilter],
        ["2FA for moderators", guild.mfaLevel === 1 ? "Required" : "Not required"],
        ["Default notifications", guild.defaultMessageNotifications === 0 ? "All messages" : "Only @mentions"],
        ["Community", (guild.features ?? []).includes("COMMUNITY") ? "Yes" : "No"],
        ["Onboarding", snapshot.onboarding ? (snapshot.onboarding.enabled ? "On" : "Off") : "not read"],
        ["Rules channel", channelName(guild.rulesChannelId)],
        ["Safety notifications channel", channelName(guild.safetyAlertsChannelId)],
        ["Vanity link", guild.vanityCode ?? "none"],
        ["Widget", guild.widgetEnabled === null || guild.widgetEnabled === undefined ? "not read" : guild.widgetEnabled ? "On" : "Off"],
        ["Boosts", `${guild.boosts ?? 0} (tier ${guild.boostTier ?? 0})`],
        ["Language", guild.locale],
        ["Discord features", (guild.features ?? []).join(", ").toLowerCase().replace(/_/g, " ")],
      ],
    ),
  );

  if (everyone) {
    lines.push("## What @everyone can do", "", Object.keys(h.PermissionFlagsBits).filter((name) => h.has(everyone.permissions, name)).map(h.en).join(", ") || "Nothing.", "");
  }

  lines.push(
    `## Roles (${roles.length})`,
    "",
    "Top of the list first, as in Server Settings.",
    "",
    ...table(
      ["#", "Role", "Members", "Kind", "Staff permissions", "Pingable", "Shown separately"],
      [...roles]
        .sort((a, b) => b.position - a.position)
        .map((role) => [role.position, h.roleLabel(role), role.members ?? "?", role.kind || (role.id === guild.id ? "everyone" : ""), strong(role.permissions), role.mentionable ? "yes" : "", role.hoist ? "yes" : ""]),
    ),
  );

  if (Array.isArray(snapshot.staff)) {
    lines.push(
      `## Staff (${snapshot.staff.length})`,
      "",
      ...table(
        ["Name", "ID", "Top role", "Joined", "Permissions"],
        snapshot.staff.map((member) => [`${h.clean(member.name)}${member.owner ? " (owner)" : ""}`, member.id, member.topRole ? `@${h.clean(member.topRole)}` : "-", day(member.joinedAt), strong(member.permissions)]),
      ),
    );
  }

  if ((snapshot.bots ?? []).length > 0) {
    lines.push(
      `## Bots (${snapshot.bots.length})`,
      "",
      ...table(
        ["Bot", "ID", "Verified", "Added", "Staff permissions"],
        snapshot.bots.map((member) => [h.clean(member.name), member.id, member.verified ? "yes" : "no", day(member.joinedAt), strong(member.permissions)]),
      ),
    );
  }

  if (everyone) {
    const visibility = (channel) => {
      if (h.everyoneCan(channel, everyone, "ViewChannel")) {
        return "everyone";
      }
      const allowed = channel.overwrites.filter((overwrite) => overwrite.type === "role" && overwrite.id !== guild.id && h.has(overwrite.allow, "ViewChannel")).map((overwrite) => roleName(overwrite.id));
      const people = channel.overwrites.filter((overwrite) => overwrite.type === "member" && h.has(overwrite.allow, "ViewChannel")).length;
      return `private: ${[...allowed, people > 0 ? h.plural(people, "member") : null].filter(Boolean).join(", ") || "admins only"}`;
    };
    const notes = (channel) =>
      [
        channel.synced === false ? "not synced with category" : null,
        channel.nsfw ? "age-restricted" : null,
        channel.slowmode ? `slowmode ${duration(channel.slowmode)}` : null,
        channel.botCanView === false ? "Rabble can't see it" : null,
        typeof channel.lastMessageAt === "number" ? `last message ${day(channel.lastMessageAt)}` : null,
        !h.everyoneCan(channel, everyone, "SendMessages") && h.everyoneCan(channel, everyone, "ViewChannel") && channel.type !== CATEGORY ? "read-only for @everyone" : null,
      ]
        .filter(Boolean)
        .join("; ");
    const byPosition = (a, b) => (a.position ?? 0) - (b.position ?? 0);
    const top = channels.filter((channel) => !channel.parentId || !channelById.has(channel.parentId)).sort((a, b) => Number(a.type === CATEGORY) - Number(b.type === CATEGORY) || byPosition(a, b));
    const rows = [];
    for (const channel of top) {
      rows.push([channel.type === CATEGORY ? `**${h.clean(channel.name)}**` : h.channelLabel(channel), KIND[channel.type] ?? channel.type, visibility(channel), notes(channel)]);
      for (const child of channels.filter((entry) => entry.parentId === channel.id).sort(byPosition)) {
        rows.push([`↳ ${h.channelLabel(child)}`, KIND[child.type] ?? child.type, visibility(child), notes(child)]);
      }
    }
    lines.push(`## Channels (${channels.length})`, "", ...table(["Channel", "Kind", "Who sees it", "Notes"], rows));
  }

  if (Array.isArray(snapshot.invites)) {
    lines.push(
      `## Invites (${snapshot.invites.length})`,
      "",
      ...(snapshot.invites.length > 0
        ? table(
            ["Code", "Made by", "Channel", "Made", "Expires after", "Uses"],
            snapshot.invites.map((invite) => [invite.code, invite.inviterName ?? invite.inviterId ?? "unknown", invite.channelId ? channelName(invite.channelId) : "-", day(invite.createdAt), duration(invite.maxAge), `${invite.uses}${invite.maxUses ? ` of ${invite.maxUses}` : ""}`]),
          )
        : ["None.", ""]),
    );
  }

  if (Array.isArray(snapshot.webhooks)) {
    lines.push(
      `## Webhooks (${snapshot.webhooks.length})`,
      "",
      ...(snapshot.webhooks.length > 0
        ? table(
            ["Webhook", "Channel", "Made by", "Kind"],
            snapshot.webhooks.map((webhook) => [h.clean(webhook.name), channelName(webhook.channelId), webhook.ownerName ?? webhook.ownerId ?? "unknown", webhook.type === 2 ? "followed channel" : webhook.ownerIsBot ? "bot" : "made by a person"]),
          )
        : ["None.", ""]),
    );
  }

  if (Array.isArray(snapshot.autoModRules)) {
    const TRIGGER = { 1: "custom words", 3: "suspected spam", 4: "commonly flagged words", 5: "mention spam", 6: "member profiles" };
    lines.push(
      `## Discord AutoMod rules (${snapshot.autoModRules.length})`,
      "",
      ...(snapshot.autoModRules.length > 0 ? table(["Rule", "Kind", "On"], snapshot.autoModRules.map((rule) => [h.clean(rule.name), TRIGGER[rule.triggerType] ?? rule.triggerType, rule.enabled ? "yes" : "no"])) : ["None.", ""]),
    );
  }

  const list = (value) => (Array.isArray(value) ? value : []);
  lines.push(
    "## Rabble setup",
    "",
    ...table(
      ["Setting", "Value"],
      [
        ["Features on", (snapshot.rabble?.featuresOn ?? []).join(", ") || "none"],
        ["Rabble's permissions", h.isAdmin(snapshot.bot.permissions) ? "Administrator" : strong(snapshot.bot.permissions)],
        ["Logs channel", channelName(settings[Setting.LOGS_CHANNEL])],
        ["Mod-log channel", channelName(settings[Setting.MOD_LOG_CHANNEL])],
        ["Server-log channel", channelName(settings[Setting.SERVER_LOG_CHANNEL])],
        ["Ticket-log channel", channelName(settings[Setting.TICKET_LOG_CHANNEL])],
        ["Moderator roles", list(settings[Setting.MOD_ROLES]).map(roleName).join(", ") || "none"],
        ["Staff roles", list(settings[Setting.STAFF_ROLES]).map(roleName).join(", ") || "none"],
        ["Dashboard roles", list(settings[Setting.DASHBOARD_ROLES]).map(roleName).join(", ") || "none"],
        ["Autoroles", list(settings[Setting.AUTOROLES]).map(roleName).join(", ") || "none"],
        ["Quarantine role", roleName(settings[Setting.QUARANTINE_ROLE])],
        ["Permission setup", settings[Setting.PERMISSION_PRESET] ?? "not applied"],
        ["Discord permissions count for commands", settings[Setting.NATIVE_PERMISSIONS] === false ? "no" : "yes"],
        ["Commands with their own rules", Object.keys(settings[Setting.COMMAND_RULES] ?? {}).length],
        ["Anti-nuke", settings[Setting.ANTI_NUKE]?.enabled ? "on" : "off"],
        ["Automod", settings[Setting.AUTOMOD]?.enabled ? "on" : "off"],
      ],
    ),
  );
  return lines;
}

const SCOPE = { server: "server-wide only", voice: "voice channels", all: "everywhere" };
const labels = (nodes) => nodes.map((node) => node.label).join(", ");
const places = (entries) => entries.map((entry) => `${entry.target} in ${h.channelLabel(entry.channel)}${entry.inert ? " (does nothing there)" : ""}`).join("; ");

// The deep half: every permission, every role and every channel entry, one
// permission at a time (nodeMatrix.js).
export function permissionsMarkdown(snapshot) {
  const matrix = nodeMatrix(snapshot);
  const lines = [
    "## Permissions, one by one",
    "",
    "Every permission Discord has. \"Held by\" is server-wide; Administrator roles hold everything and are not repeated. Channels synced with their category are covered by the category's entry.",
    "",
    ...table(
      ["Permission", "Kind", "Risk", "Counts", "What it lets someone do", "Held by", "Allowed in channels", "Denied in channels"],
      matrix.nodes.map((entry) => [entry.node.label, entry.node.group, TIER_LABEL[entry.node.tier], SCOPE[entry.node.scope], entry.node.what, `${entry.warn ? "WARNING: " : ""}${entry.summary}`, places(entry.allows), places(entry.denies)]),
    ),
    "## Roles, permission by permission",
    "",
  ];
  for (const entry of roleMatrix(snapshot)) {
    const { role } = entry;
    const isEveryone = role.id === snapshot.guild.id;
    lines.push(
      `### ${isEveryone ? "@everyone" : h.roleLabel(role)}`,
      "",
      `Position ${role.position} · ${role.members === null || role.members === undefined ? "members not counted" : h.plural(role.members, "member")}${role.managed ? " · managed by a bot or integration" : ""}`,
      "",
      entry.admin ? "- **Administrator: every permission, in every channel.**" : null,
      !entry.admin && !isEveryone ? `- Adds on top of @everyone: ${labels(entry.extra) || "nothing"}` : null,
      !entry.admin ? `- ${isEveryone ? "Gives every member" : "Everything switched on"}: ${labels(entry.nodes) || "nothing"}` : null,
      "",
    );
  }
  lines.push("## Channels, permission by permission", "", "Each channel's own entries, and what @everyone ends up with there compared with the server-wide setting.", "");
  for (const row of channelMatrix(snapshot)) {
    const { channel } = row;
    lines.push(
      `### ${h.channelLabel(channel)}`,
      "",
      [KIND[channel.type] ?? `type ${channel.type}`, row.parent ? `in ${h.channelLabel(row.parent)}` : null, row.synced === true ? "synced with its category" : row.synced === false ? "NOT synced with its category" : null].filter(Boolean).join(" · "),
      "",
    );
    if (row.entries.length > 0) {
      lines.push(...table(["Who", "Allows", "Denies", "Does nothing here"], row.entries.map((entry) => [entry.target, labels(entry.allow), labels(entry.deny), labels(entry.inert)])));
    } else {
      lines.push("No entries of its own: server-wide permissions apply.", "");
    }
    lines.push(
      row.visible ? `- @everyone can see it.${row.gained.length > 0 ? ` Gains here: ${labels(row.gained)}.` : ""}${row.lost.length > 0 ? ` Loses here: ${labels(row.lost)}.` : ""}${row.gained.length + row.lost.length === 0 ? " Same permissions as server-wide." : ""}` : "- @everyone can't see it.",
      "",
    );
  }
  return lines.filter((line) => line !== null);
}
