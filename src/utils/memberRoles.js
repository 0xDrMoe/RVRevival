// Safe ways to give or take several roles.
//
// discord.js turns member.roles.add([...]) and member.roles.remove([...]) into
// one "these are all of the member's roles" request, built from the roles it
// has cached for them. Its cache isn't updated when that request finishes, so
// two such calls close together (autoroles and role persistence on a join, or
// adding a level reward then removing the old one) each send an out-of-date
// list, and the last one silently undoes the other.
//
// These send Discord's one-role-at-a-time requests instead: each only adds or
// removes its own role, whatever else changes at the same moment.

// Gives each role in `roleIds` the member doesn't have yet. Returns the IDs
// given. Stops at the first refusal (it would refuse the rest the same way).
export async function addRoles(member, roleIds, reason) {
  const missing = [...new Set(roleIds)].filter((roleId) => !member.roles.cache.has(roleId));
  for (const roleId of missing) {
    await member.roles.add(roleId, reason);
  }
  return missing;
}

// Takes each role in `roleIds` the member has. Returns the IDs taken.
export async function removeRoles(member, roleIds, reason) {
  const held = [...new Set(roleIds)].filter((roleId) => member.roles.cache.has(roleId));
  for (const roleId of held) {
    await member.roles.remove(roleId, reason);
  }
  return held;
}
