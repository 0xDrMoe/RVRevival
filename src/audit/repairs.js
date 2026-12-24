// Applying /serveraudit's fixes. A finding (audit/serverAudit.js) may carry
// `repair`: a list of small, plain operations that put it right. Nothing here
// runs on its own: commands/serverAudit.js shows the list, and applies it only
// after the developer presses Apply.
//
// Operations:
//   { op: "roleRemove", roleId, remove }              take permission bits off a role
//   { op: "roleSet", roleId, permissions }            set a role's permissions (undo)
//   { op: "roleMentionable", roleId, value }
//   { op: "overwriteChange", channelId, targetId, type, removeAllow, removeDeny, addDeny }
//                                                     reset bits of one channel permission entry
//                                                     to neutral, or deny some; an entry left
//                                                     empty is deleted
//   { op: "overwriteDelete", channelId, targetId, type }
//   { op: "overwriteSet", channelId, targetId, type, allow, deny }   (undo)
//   { op: "sync", channelId }                         take the category's permissions
//   { op: "overwritesSet", channelId, overwrites }    replace all of a channel's entries
//   { op: "guildSet", key, value }                    verificationLevel, explicitContentFilter,
//                                                     defaultMessageNotifications
//   { op: "widgetSet", enabled }                      the server widget, on or off
//   { op: "featureSet", feature, on }                 a switch Discord keeps as a server feature:
//                                                     RAID_ALERTS_DISABLED
// `safe: true` on an operation means nobody gains or loses anything by it.
//
// applyRepair() reads the live server before each change, so a fix made from a
// slightly old audit never restores stale permissions, and returns the
// operations that undo what it did.

import { PermissionFlagsBits, Routes } from "discord.js";
import { permissionName } from "../permissions/botAccess.js";

const GUILD_KEYS = new Set(["verificationLevel", "explicitContentFilter", "defaultMessageNotifications"]);
const GUILD_LABEL = { verificationLevel: "verification level", explicitContentFilter: "explicit image filter", defaultMessageNotifications: "default notifications" };
const GUILD_VALUE = {
  verificationLevel: ["None", "Low", "Medium", "High", "Highest"],
  explicitContentFilter: ["Off", "Members without roles", "All members"],
  defaultMessageNotifications: ["All messages", "Only @mentions"],
};

// The server features a fix may switch, with what each one is called when it is on.
const FEATURE_LABEL = { RAID_ALERTS_DISABLED: "Discord's raid alerts" };
// Features named for what they switch off: on means the thing is off.
const INVERTED_FEATURES = new Set(["RAID_ALERTS_DISABLED"]);

const big = (value) => BigInt(value ?? 0n);
const bitNames = (bits) =>
  Object.entries(PermissionFlagsBits)
    .filter(([, bit]) => (big(bits) & bit) === bit)
    .map(([name]) => permissionName("en", name))
    .join(", ");

// Whether every operation leaves everyone's access exactly as it is.
export const isSafe = (repair) => repair.length > 0 && repair.every((op) => op.safe === true);

// One line per operation, for the preview. `label` = { role(id), channel(id), target(id, type) }.
export function describeOperation(op, label) {
  const target = () => (op.type === "member" ? `member ${op.targetId}` : label.role(op.targetId));
  switch (op.op) {
    case "roleRemove":
      return `${label.role(op.roleId)}: remove ${bitNames(op.remove)}`;
    case "roleSet":
      return `${label.role(op.roleId)}: restore its permissions`;
    case "roleMentionable":
      return `${label.role(op.roleId)}: ${op.value ? "allow" : "stop"} anyone pinging it`;
    case "overwriteChange": {
      const parts = [
        big(op.removeAllow) ? `reset allowed ${bitNames(op.removeAllow)}` : null,
        big(op.removeDeny) ? `reset denied ${bitNames(op.removeDeny)}` : null,
        big(op.addDeny) ? `deny ${bitNames(op.addDeny)}` : null,
      ].filter(Boolean);
      return `${label.channel(op.channelId)}: ${target()}: ${parts.join("; ")}`;
    }
    case "overwriteDelete":
      return `${label.channel(op.channelId)}: remove the entry for ${target()}`;
    case "overwriteSet":
      return `${label.channel(op.channelId)}: restore the entry for ${target()}`;
    case "sync":
      return `${label.channel(op.channelId)}: take its category's permissions (its own are replaced)`;
    case "overwritesSet":
      return `${label.channel(op.channelId)}: ${op.restore ? "restore its permissions" : `set its permissions to the ${op.overwrites.length} entries most of its channels share`}`;
    case "guildSet":
      return `Server: set ${GUILD_LABEL[op.key] ?? op.key} to ${GUILD_VALUE[op.key]?.[op.value] ?? op.value}`;
    case "widgetSet":
      return `Server: switch the server widget ${op.enabled ? "on" : "off"}`;
    case "featureSet":
      return `Server: switch ${FEATURE_LABEL[op.feature] ?? op.feature} ${op.on !== INVERTED_FEATURES.has(op.feature) ? "on" : "off"}`;
    default:
      return String(op.op);
  }
}

const overwriteRows = (channel) =>
  [...channel.permissionOverwrites.cache.values()].map((entry) => ({ id: entry.id, type: entry.type, allow: big(entry.allow?.bitfield), deny: big(entry.deny?.bitfield) }));
const typeNumber = (type) => (type === "member" || type === 1 ? 1 : 0);

class Skipped extends Error {}

// One operation. Returns the operation that undoes it, or null when there was nothing to do.
async function applyOne(guild, op, reason) {
  const role = () => {
    const found = guild.roles.cache.get(op.roleId);
    if (!found) {
      throw new Skipped("the role no longer exists");
    }
    return found;
  };
  const channel = () => {
    const found = guild.channels.cache.get(op.channelId);
    if (!found?.permissionOverwrites) {
      throw new Skipped("the channel no longer exists");
    }
    return found;
  };
  const putOverwrite = (target, type, allow, deny) =>
    guild.client.rest.put(Routes.channelPermission(op.channelId, target), { body: { type: typeNumber(type), allow: String(allow), deny: String(deny) }, reason });
  const deleteOverwrite = (target) => guild.client.rest.delete(Routes.channelPermission(op.channelId, target), { reason });

  switch (op.op) {
    case "roleRemove":
    case "roleSet": {
      const target = role();
      const before = big(target.permissions.bitfield);
      const after = op.op === "roleSet" ? big(op.permissions) : before & ~big(op.remove);
      if (after === before) {
        return null;
      }
      await target.setPermissions(after, reason);
      return { op: "roleSet", roleId: op.roleId, permissions: before };
    }
    case "roleMentionable": {
      const target = role();
      const before = Boolean(target.mentionable);
      if (before === op.value) {
        return null;
      }
      await target.setMentionable(op.value, reason);
      return { op: "roleMentionable", roleId: op.roleId, value: before };
    }
    case "overwriteChange": {
      const entry = channel().permissionOverwrites.cache.get(op.targetId);
      const before = { allow: big(entry?.allow?.bitfield), deny: big(entry?.deny?.bitfield) };
      const allow = before.allow & ~big(op.removeAllow) & ~big(op.addDeny);
      const deny = (before.deny & ~big(op.removeDeny)) | big(op.addDeny);
      if (allow === before.allow && deny === before.deny) {
        return null;
      }
      if (allow === 0n && deny === 0n) {
        await deleteOverwrite(op.targetId);
      } else {
        await putOverwrite(op.targetId, entry?.type ?? op.type, allow, deny);
      }
      return entry ? { op: "overwriteSet", channelId: op.channelId, targetId: op.targetId, type: entry.type, ...before } : { op: "overwriteDelete", channelId: op.channelId, targetId: op.targetId, type: op.type };
    }
    case "overwriteDelete": {
      const entry = channel().permissionOverwrites.cache.get(op.targetId);
      if (!entry) {
        return null;
      }
      await deleteOverwrite(op.targetId);
      return { op: "overwriteSet", channelId: op.channelId, targetId: op.targetId, type: entry.type, allow: big(entry.allow?.bitfield), deny: big(entry.deny?.bitfield) };
    }
    case "overwriteSet": {
      const entry = channel().permissionOverwrites.cache.get(op.targetId);
      await putOverwrite(op.targetId, op.type, big(op.allow), big(op.deny));
      return entry
        ? { op: "overwriteSet", channelId: op.channelId, targetId: op.targetId, type: entry.type, allow: big(entry.allow?.bitfield), deny: big(entry.deny?.bitfield) }
        : { op: "overwriteDelete", channelId: op.channelId, targetId: op.targetId, type: op.type };
    }
    case "sync": {
      const target = channel();
      if (!target.parentId || target.permissionsLocked === true) {
        return null;
      }
      const before = overwriteRows(target);
      await target.lockPermissions();
      return { op: "overwritesSet", channelId: op.channelId, overwrites: before, restore: true };
    }
    case "overwritesSet": {
      const target = channel();
      const before = overwriteRows(target);
      await target.permissionOverwrites.set(
        op.overwrites.map((entry) => ({ id: entry.id, type: typeNumber(entry.type), allow: big(entry.allow), deny: big(entry.deny) })),
        reason,
      );
      return { op: "overwritesSet", channelId: op.channelId, overwrites: before, restore: true };
    }
    case "guildSet": {
      if (!GUILD_KEYS.has(op.key)) {
        throw new Skipped("not a setting the audit may change");
      }
      const before = guild[op.key];
      if (before === op.value) {
        return null;
      }
      await guild.edit({ [op.key]: op.value, reason });
      return { op: "guildSet", key: op.key, value: before };
    }
    case "widgetSet": {
      const before = guild.widgetEnabled === true;
      if (before === Boolean(op.enabled)) {
        return null;
      }
      // The widget's channel stays as it is.
      await guild.setWidgetSettings({ enabled: Boolean(op.enabled), channel: guild.widgetChannelId ?? null }, reason);
      return { op: "widgetSet", enabled: before };
    }
    case "featureSet": {
      if (!Object.hasOwn(FEATURE_LABEL, op.feature)) {
        throw new Skipped("not a setting the audit may change");
      }
      const features = [...(guild.features ?? [])];
      const before = features.includes(op.feature);
      if (before === Boolean(op.on)) {
        return null;
      }
      await guild.edit({ features: op.on ? [...features, op.feature] : features.filter((feature) => feature !== op.feature), reason });
      return { op: "featureSet", feature: op.feature, on: before };
    }
    default:
      throw new Skipped("unknown operation");
  }
}

// Applies `repair` in order, carrying on after a failure. Returns
// { done, unchanged, failed: [{ op, error }], undo } where `undo` puts back
// what was changed, last change first. Never throws.
export async function applyRepair(guild, repair, { reason } = {}) {
  const outcome = { done: 0, unchanged: 0, failed: [], undo: [] };
  for (const op of repair) {
    try {
      const inverse = await applyOne(guild, op, reason);
      if (inverse) {
        outcome.done += 1;
        outcome.undo.unshift(inverse);
      } else {
        outcome.unchanged += 1;
      }
    } catch (error) {
      outcome.failed.push({ op, error: error instanceof Skipped ? error.message : (error?.message ?? String(error)) });
    }
  }
  return outcome;
}
