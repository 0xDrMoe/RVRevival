// /serveraudit's permission-by-permission checks (audit/serverAudit.js calls
// this): things that only show when each permission is looked at on its own,
// in each role and each channel.

import { effectiveIn, PERMISSION_NODES } from "./permissionNodes.js";

const CATEGORY = 4;
const TEXT_KINDS = new Set([0, 5]);
const THREAD_BITS = ["CreatePublicThreads", "CreatePrivateThreads", "SendMessagesInThreads"];

export function nodeChecks({ snapshot, add, pass, Severity, Area, h }) {
  const { guild, roles, channels } = snapshot;
  const everyone = roles.find((role) => role.id === guild.id);
  if (!everyone) {
    return;
  }
  const total = guild.memberCount ?? 0;
  const human = roles.filter((role) => role.id !== guild.id && !role.managed);
  const byPosition = (a, b) => b.position - a.position;
  const bit = (name) => h.bit(name);
  const everyoneAdmin = h.isAdmin(everyone.permissions);
  const all = [...h.CRITICAL_PERMISSIONS, ...h.STAFF_PERMISSIONS];
  const elevated = (role) => h.held(role.permissions, all).length > 0;

  // --- What most members can't do ----------------------------------------------------

  // A permission "most members have": from @everyone, or from an ordinary role
  // that at least half the server holds.
  const common = human.filter((role) => !elevated(role) && role.members !== null && total > 0 && role.members >= total / 2).reduce((bits, role) => bits | role.permissions, everyone.permissions);
  const basics = [
    ["UseApplicationCommands", "members can't use slash commands, Rabble's included"],
    ["ReadMessageHistory", "channels look empty: members only see messages sent while they have the channel open"],
    ["AddReactions", "members can't react, which also breaks reaction-based features of other bots"],
  ].filter(([name]) => !everyoneAdmin && h.has(common, "ViewChannel") && !h.has(common, name));
  if (basics.length > 0) {
    add(
      Severity.MEDIUM,
      Area.ROLES,
      "missing-basics",
      "Most members lack permissions the server needs to work",
      "Neither @everyone nor any role most members hold gives these.",
      "Server Settings > Roles > @everyone (or your member role): switch them on.",
      basics.map(([name, why]) => `${h.en(name)}: ${why}`),
    );
  } else if (h.has(common, "ViewChannel")) {
    pass("Members can use slash commands, read message history and react.");
  }

  // --- Roles: each permission against what the role is for -------------------------------

  const uneven = [];
  for (const role of human.filter((entry) => !h.isAdmin(entry.permissions)).sort(byPosition)) {
    const has = (name) => h.has(role.permissions, name);
    const notes = [
      has("BanMembers") && !has("KickMembers") ? "can ban but not kick" : null,
      (has("BanMembers") || has("KickMembers")) && !has("ModerateMembers") ? "can remove members but not time them out, so every problem ends in a kick or ban" : null,
      has("ModerateMembers") && !has("ManageMessages") ? "can time out but not delete the messages that earned it" : null,
      has("ManageMessages") && !h.has(role.permissions | everyone.permissions, "ReadMessageHistory") ? "can delete messages but not read message history" : null,
      (has("ManageRoles") || has("ManageChannels") || has("ManageGuild")) && !has("ViewAuditLog") ? "can change roles, channels or the server but not read the audit log of those changes" : null,
      has("MuteMembers") !== has("DeafenMembers") || (has("MoveMembers") && !has("MuteMembers")) ? "has only part of the voice moderation set (Mute, Deafen, Move)" : null,
    ].filter(Boolean);
    if (notes.length > 0) {
      uneven.push(`${h.roleLabel(role)}: ${notes.join("; ")}`);
    }
  }
  if (uneven.length > 0) {
    add(Severity.INFO, Area.ROLES, "uneven-staff-roles", `${h.plural(uneven.length, "staff role")} with an uneven set of permissions`, "Not dangerous, but each gap makes staff reach for a heavier tool or ask someone else.", "Round each role out to match its job, or trim the half it doesn't need.", uneven);
  }

  const leaky = [];
  // role ID -> the statistics permissions to take off it
  const leakyBits = new Map();
  for (const [name, why] of [
    ["ViewGuildInsights", "can read the server's statistics"],
    ["ViewCreatorMonetizationAnalytics", "can read subscription earnings"],
  ]) {
    const holders = [everyone, ...human].filter((role) => !h.isAdmin(role.permissions) && !elevated(role) && h.has(role.permissions, name));
    if (holders.length > 0) {
      leaky.push(`${h.en(name)}: ${holders.map((role) => (role.id === guild.id ? "@everyone" : h.roleLabel(role))).join(", ")} ${why}`);
      for (const role of holders) {
        leakyBits.set(role.id, (leakyBits.get(role.id) ?? 0n) | bit(name));
      }
    }
  }
  if (leaky.length > 0) {
    add(
      Severity.LOW,
      Area.ROLES,
      "analytics-open",
      "Server statistics are readable by ordinary roles",
      "These are meant for the people who run the server.",
      "Switch them off on these roles.",
      leaky,
      [...leakyBits].map(([roleId, remove]) => ({ op: "roleRemove", roleId, remove })),
    );
  }

  // --- Channels: each permission as it ends up -------------------------------------------

  const readOnlyThreads = [];
  const threadRepair = [];
  const noCommands = [];
  const hiddenHistory = [];
  for (const channel of channels.filter((entry) => TEXT_KINDS.has(entry.type))) {
    const can = effectiveIn(channel, everyone);
    if (can === 0n) {
      continue;
    }
    const has = (name) => (can & bit(name)) !== 0n;
    if (!has("SendMessages")) {
      const open = THREAD_BITS.filter(has);
      if (open.length > 0) {
        readOnlyThreads.push(`${h.channelLabel(channel)}: @everyone can't send messages but can ${open.map(h.en).join(", ")}`);
        threadRepair.push({ op: "overwriteChange", channelId: channel.id, targetId: guild.id, type: "role", addDeny: open.reduce((bits, name) => bits | bit(name), 0n) });
      }
    }
    if (has("SendMessages") && !has("UseApplicationCommands") && h.has(everyone.permissions, "UseApplicationCommands")) {
      noCommands.push(h.channelLabel(channel));
    }
    if (!has("ReadMessageHistory") && h.has(everyone.permissions, "ReadMessageHistory")) {
      hiddenHistory.push(h.channelLabel(channel));
    }
  }
  if (readOnlyThreads.length > 0) {
    add(
      Severity.MEDIUM,
      Area.CHANNELS,
      "read-only-threads",
      "Read-only channels where members can still post through threads",
      "Send Messages is off, but thread permissions are separate: members can open a thread on any message, or talk in one, and post there.",
      "Deny the thread permissions for @everyone in these channels too.",
      readOnlyThreads,
      threadRepair,
    );
  } else if (channels.some((channel) => TEXT_KINDS.has(channel.type) && effectiveIn(channel, everyone) !== 0n && (effectiveIn(channel, everyone) & bit("SendMessages")) === 0n)) {
    pass("Read-only channels are closed to threads too.");
  }
  if (noCommands.length > 0) {
    add(Severity.INFO, Area.CHANNELS, "no-commands-channels", `Slash commands are off for members in ${h.plural(noCommands.length, "channel")}`, "Members can talk there but can't use commands. Fine when it's on purpose.", "Allow Use Application Commands for @everyone there if commands should work.", noCommands);
  }
  if (hiddenHistory.length > 0) {
    add(Severity.INFO, Area.CHANNELS, "no-history-channels", `Members can't read earlier messages in ${h.plural(hiddenHistory.length, "channel")}`, "They only see what is posted while the channel is open on their screen.", "Allow Read Message History for @everyone there, unless it's on purpose.", hiddenHistory);
  }

  // Roles that get a server-control or staff permission in one channel only, per permission.
  const perNode = [];
  for (const entry of PERMISSION_NODES.filter((candidate) => candidate.tier === "critical" || candidate.tier === "staff")) {
    if (entry.scope === "server") {
      continue;
    }
    const places = [];
    for (const channel of channels) {
      for (const overwrite of channel.overwrites) {
        if ((overwrite.allow & entry.bit) === 0n || overwrite.type === "member") {
          continue;
        }
        const role = roles.find((candidate) => candidate.id === overwrite.id);
        if (role && !role.managed && !h.has(role.permissions, entry.name) && !h.isAdmin(role.permissions) && channel.synced !== true) {
          places.push(`${role.id === guild.id ? "@everyone" : h.roleLabel(role)} in ${h.channelLabel(channel)}`);
        }
      }
    }
    if (places.length > 0) {
      perNode.push(`${entry.label}: ${places.slice(0, 8).join(", ")}${places.length > 8 ? ` and ${places.length - 8} more` : ""}`);
    }
  }
  if (perNode.length > 0) {
    add(
      Severity.INFO,
      Area.CHANNELS,
      "channel-only-staff-permissions",
      "Staff permissions that exist only inside channels",
      "A role's page in Server Settings doesn't show these: they are granted by a channel or category. Listed per permission so each can be checked.",
      "Nothing to fix if each is meant (a channel moderator, for one). Otherwise clear it in the channel's permissions.",
      perNode,
    );
  }

  // A category whose own permissions hide it but which has no channels, or the reverse, is noise.
  const emptyCategories = channels.filter((channel) => channel.type === CATEGORY && !channels.some((child) => child.parentId === channel.id));
  if (emptyCategories.length > 0) {
    add(Severity.LOW, Area.CHANNELS, "empty-categories", `${h.plural(emptyCategories.length, "category", "categories")} with no channels`, "Leftovers that clutter the channel list for staff.", "Delete them, or move channels in.", emptyCategories.map(h.channelLabel));
  }
}
