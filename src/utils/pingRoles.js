// "Role to ping" settings (feeds, form feeds, DISBOARD bump reminders) hold a
// list of roles. Saved before lists, they held one role as `roleId`;
// pingRoleIds reads both, so nothing saved earlier is lost.
//
// The role with the server's ID is @everyone. Discord only pings it as plain
// "@everyone" (a <@&id> mention of it shows but pings no one), so
// pingMentions writes it that way, and only where the feature allows it.

export const MAX_PING_ROLES = 10;

const isId = (value) => typeof value === "string" && /^\d{1,20}$/.test(value);

// The roles a saved setting pings: its `roleIds`, else its one `roleId`.
export function pingRoleIds(value) {
  if (Array.isArray(value?.roleIds)) {
    return [...new Set(value.roleIds.filter(isId))];
  }
  return isId(value?.roleId) ? [value.roleId] : [];
}

// The roles a request asks for: `roleIds` (a list, null for none) or the older
// `roleId` (one role, null for none). undefined when the body has neither (keep
// what's saved), null when it's malformed or too long.
export function requestedPingRoles(body) {
  if (body?.roleIds !== undefined) {
    if (body.roleIds === null) {
      return [];
    }
    if (!Array.isArray(body.roleIds) || !body.roleIds.every(isId)) {
      return null;
    }
    const ids = [...new Set(body.roleIds)];
    return ids.length > MAX_PING_ROLES ? null : ids;
  }
  if (body?.roleId !== undefined) {
    if (body.roleId === null) {
      return [];
    }
    return isId(body.roleId) ? [body.roleId] : null;
  }
  return undefined;
}

// Ids in the server's role order (highest first, like Server Settings >
// Roles; same position: smaller id first). `roles` are Discord role objects
// with `position`; ids of deleted roles go last, in the order given.
export function inServerOrder(ids, roles) {
  const byId = new Map(roles.map((role) => [role.id, role]));
  const known = ids.filter((id) => byId.has(id)).map((id) => byId.get(id));
  known.sort((a, b) => b.position - a.position || (BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0));
  return [...known.map((role) => role.id), ...ids.filter((id) => !byId.has(id))];
}

// The mentions to put in front of a message, and allowed mentions that ping
// exactly those roles and nothing else. With `everyone` false the @everyone
// role is left out.
export function pingMentions(roleIds, guildId, { everyone = true } = {}) {
  const pingsEveryone = everyone && roleIds.includes(guildId);
  const roles = roleIds.filter((id) => id !== guildId);
  const parts = [...(pingsEveryone ? ["@everyone"] : []), ...roles.map((id) => `<@&${id}>`)];
  return { text: parts.join(" "), allowedMentions: { parse: pingsEveryone ? ["everyone"] : [], roles } };
}

// "nobody", or "@everyone, <@&1>, <@&2>", for logs.
export function describePing(roleIds, guildId) {
  if (roleIds.length === 0) {
    return "nobody";
  }
  return roleIds.map((id) => (id === guildId ? "@everyone" : `<@&${id}>`)).join(", ");
}

// Same roles, whatever the order.
export function samePingRoles(a, b) {
  const left = new Set(a);
  return left.size === new Set(b).size && b.every((id) => left.has(id));
}

// A role_ids column: the JSON list, or null for none.
export const roleColumn = (roleIds) => (roleIds.length > 0 ? JSON.stringify(roleIds) : null);

// A role_ids column read back, falling back to the one role in role_id
// (rows saved before lists, or by an older bot after this one).
export function parseRoleIds(json, roleId = null) {
  if (typeof json === "string") {
    try {
      const ids = pingRoleIds({ roleIds: JSON.parse(json) });
      // An older bot only writes role_id: when it no longer matches the
      // list's first role, that edit came later and wins.
      if (roleId === (ids[0] ?? null)) {
        return ids;
      }
    } catch {
      // Not JSON: use role_id.
    }
  }
  return pingRoleIds({ roleId });
}
