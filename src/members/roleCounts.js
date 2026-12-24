// How many members hold each role, straight from Discord: one request, exact,
// and no member list to load first (which takes seconds on a big server and
// can come back incomplete).
//
//   const counts = createRoleCounts();
//   await counts.of(guild)        → Map of role ID → members, or null
//   await counts.count(guild, id) → members holding that role, or null
//
// null means Discord could not say; callers then count the members they have
// loaded, as before. @everyone is not in Discord's answer: it is everyone, so
// count() answers the server's member count for it.
//
// An answer is kept for a minute per server, so /role list followed by
// /roleinfo is one request.

const KEEP_MS = 60_000;
const MAX_SERVERS = 200;

export function createRoleCounts({ now = Date.now, keepMs = KEEP_MS, logger = console } = {}) {
  const kept = new Map();

  async function of(guild) {
    const saved = kept.get(guild.id);
    if (saved && now() - saved.at < keepMs) {
      return saved.counts;
    }
    try {
      const answer = await guild.roles.fetchMemberCounts();
      const counts = new Map([...answer].map(([roleId, members]) => [roleId, Number(members) || 0]));
      // The oldest answer makes room: a Map keeps the order things were added.
      kept.delete(guild.id);
      if (kept.size >= MAX_SERVERS) {
        kept.delete(kept.keys().next().value);
      }
      kept.set(guild.id, { at: now(), counts });
      return counts;
    } catch (error) {
      logger.warn?.(`Could not read role member counts in ${guild.id}:`, error?.message ?? error);
      return null;
    }
  }

  async function count(guild, roleId) {
    if (roleId === guild.id) {
      return guild.memberCount ?? null;
    }
    const counts = await of(guild);
    // A role Discord left out has nobody in it.
    return counts ? (counts.get(roleId) ?? 0) : null;
  }

  return { of, count, forget: (guildId) => kept.delete(guildId) };
}
