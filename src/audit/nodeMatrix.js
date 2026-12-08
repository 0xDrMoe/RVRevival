// The permission-by-permission picture of a server, as plain data, for
// /serveraudit's "Permissions" section and its report files (report.js,
// htmlReport.js, inventory.js): who holds each permission, what each role
// holds, and what each channel's entries do, one permission at a time.

import { effectiveIn, inertBits, nodesIn, PERMISSION_NODES } from "./permissionNodes.js";
import { helpers as h } from "./serverAudit.js";

const CATEGORY = 4;
const byRoleOrder = (a, b) => b.position - a.position;

// What each permission's holders look like.
//   { everyone, adminRoles, nodes: [{ node, everyone, roles, allows, denies, warn, summary }] }
// `roles` are the roles below Administrator that hold it server-wide (not @everyone);
// `allows` / `denies` are channel entries [{ channel, target, inert }], leaving
// out channels synced with their category (the category's entry is listed once).
export function nodeMatrix(snapshot) {
  const { guild, roles, channels } = snapshot;
  const everyone = roles.find((role) => role.id === guild.id) ?? { id: guild.id, permissions: 0n };
  const label = targetLabels(snapshot);
  const ordered = roles.filter((role) => role.id !== guild.id).sort(byRoleOrder);
  const adminRoles = ordered.filter((role) => h.isAdmin(role.permissions));
  const everyoneAdmin = h.isAdmin(everyone.permissions);
  const own = channels.filter((channel) => channel.synced !== true);

  const nodes = PERMISSION_NODES.map((node) => {
    const open = everyoneAdmin || (everyone.permissions & node.bit) !== 0n;
    const holders = node.name === "Administrator" ? adminRoles : ordered.filter((role) => !h.isAdmin(role.permissions) && (role.permissions & node.bit) !== 0n);
    const allows = [];
    const denies = [];
    for (const channel of own) {
      const inert = (inertBits(channel) & node.bit) !== 0n;
      for (const overwrite of channel.overwrites) {
        if ((overwrite.allow & node.bit) !== 0n) {
          allows.push({ channel, target: label(overwrite), inert });
        }
        if ((overwrite.deny & node.bit) !== 0n) {
          denies.push({ channel, target: label(overwrite), inert });
        }
      }
    }
    const warn = open && node.tier !== "everyday";
    const summary = open ? "every member" : holders.length > 0 ? holders.map(h.roleLabel).join(", ") : node.name === "Administrator" ? "the owner only" : "Administrator roles and the owner only";
    return { node, everyone: open, roles: holders, allows, denies, warn, summary };
  });
  return { everyone, adminRoles, nodes };
}

// overwrite -> "@everyone", "@Role", "deleted role <id>" or "member <id>"
export function targetLabels(snapshot) {
  const roleById = new Map(snapshot.roles.map((role) => [role.id, role]));
  const names = new Map([...(snapshot.staff ?? []), ...(snapshot.bots ?? []), ...(snapshot.admins ?? [])].map((member) => [member.id, member.name]));
  return (overwrite) => {
    if (overwrite.type === "member") {
      return names.has(overwrite.id) ? `member ${h.clean(names.get(overwrite.id))} (${overwrite.id})` : `member ${overwrite.id}`;
    }
    if (overwrite.id === snapshot.guild.id) {
      return "@everyone";
    }
    return roleById.has(overwrite.id) ? h.roleLabel(roleById.get(overwrite.id)) : `deleted role ${overwrite.id}`;
  };
}

// Every role, top first, with each permission it holds.
//   [{ role, admin, nodes, extra }]  `extra` = what it adds on top of @everyone
export function roleMatrix(snapshot) {
  const everyone = snapshot.roles.find((role) => role.id === snapshot.guild.id);
  const base = everyone?.permissions ?? 0n;
  return [...snapshot.roles].sort(byRoleOrder).map((role) => {
    const admin = h.isAdmin(role.permissions);
    return { role, admin, nodes: nodesIn(role.permissions), extra: role.id === snapshot.guild.id ? [] : nodesIn(role.permissions & ~base) };
  });
}

// Every channel in the order Discord shows them, with each entry in its
// permissions and what @everyone ends up with there.
//   [{ channel, parent, depth, synced, entries: [{ target, allow, deny, inert }], visible, gained, lost }]
// `gained` / `lost` compare @everyone in the channel with @everyone server-wide.
export function channelMatrix(snapshot) {
  const { guild, roles, channels } = snapshot;
  const everyone = roles.find((role) => role.id === guild.id) ?? { id: guild.id, permissions: 0n };
  const label = targetLabels(snapshot);
  const byId = new Map(channels.map((channel) => [channel.id, channel]));
  const byPosition = (a, b) => (a.position ?? 0) - (b.position ?? 0);
  const top = channels.filter((channel) => !channel.parentId || !byId.has(channel.parentId)).sort((a, b) => Number(a.type === CATEGORY) - Number(b.type === CATEGORY) || byPosition(a, b));
  const row = (channel, parent) => {
    const dead = inertBits(channel);
    const reach = effectiveIn(channel, everyone);
    const base = h.isAdmin(everyone.permissions) ? reach : everyone.permissions & ~dead;
    return {
      channel,
      parent,
      depth: parent ? 1 : 0,
      synced: channel.synced,
      entries: channel.overwrites.map((overwrite) => ({ target: label(overwrite), allow: nodesIn(overwrite.allow), deny: nodesIn(overwrite.deny), inert: nodesIn((overwrite.allow | overwrite.deny) & dead) })),
      visible: reach !== 0n,
      gained: reach === 0n ? [] : nodesIn(reach & ~base & ~dead),
      lost: reach === 0n ? [] : nodesIn(base & ~reach),
    };
  };
  return top.flatMap((channel) => [row(channel, null), ...channels.filter((child) => child.parentId === channel.id).sort(byPosition).map((child) => row(child, channel))]);
}
