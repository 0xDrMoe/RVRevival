// Reply pings: a panel option (look.replyPing) that tells one side of a
// ticket when the other side writes. The bot posts a mention and deletes it
// straight away, so the person gets the notification and the ticket stays
// clean.
//
//   the member writes     the staff member who claimed the ticket is pinged;
//                         unclaimed, the ticket's staff roles (the ones the
//                         bot may ping)
//   anyone else writes    the member who opened the ticket is pinged
//
// Nobody is pinged twice within REPLY_PING_COOLDOWN_MS in the same ticket, so
// a burst of messages is one notification, and nobody is pinged by a message
// that already mentions them (Discord told them itself).

import { PermissionFlagsBits } from "discord.js";

export const REPLY_PING_COOLDOWN_MS = 2 * 60_000;

// How many tickets' last pings are remembered before the oldest are dropped.
const MAX_REMEMBERED = 5_000;

// Who a message in a ticket should notify: { side, users, roles }, or null
// for nobody. `staffRoleIds` are the roles brought into the ticket.
export function replyPingTarget({ message, ticket, staffRoleIds = [] }) {
  const authorId = message.author?.id;
  if (!authorId) {
    return null;
  }
  const mentioned = message.mentions;
  if (authorId !== ticket.userId) {
    return mentioned?.users?.has(ticket.userId) ? null : { side: "member", users: [ticket.userId], roles: [] };
  }
  if (ticket.claimedBy) {
    if (ticket.claimedBy === authorId || mentioned?.users?.has(ticket.claimedBy)) {
      return null;
    }
    return { side: "staff", users: [ticket.claimedBy], roles: [] };
  }
  const guild = message.guild;
  const canPingAll = Boolean(guild?.members?.me?.permissions?.has(PermissionFlagsBits.MentionEveryone));
  const roles = [...new Set(staffRoleIds)].filter((roleId) => {
    const role = guild?.roles?.cache?.get(roleId);
    return role && (role.mentionable || canPingAll) && !mentioned?.roles?.has(roleId);
  });
  return roles.length > 0 ? { side: "staff", users: [], roles } : null;
}

export function createReplyPinger({ logger, now = Date.now, cooldownMs = REPLY_PING_COOLDOWN_MS }) {
  // "<ticket id>:<side>" -> when that side was last pinged.
  const lastPinged = new Map();

  function remember(key, at) {
    // Re-inserting keeps the map in "least recently pinged first" order.
    lastPinged.delete(key);
    lastPinged.set(key, at);
    if (lastPinged.size > MAX_REMEMBERED) {
      lastPinged.delete(lastPinged.keys().next().value);
    }
  }

  // Pings the other side of the ticket for this message, when it's due.
  // Returns whether a ping was sent. Never throws.
  async function ping({ message, ticket, staffRoleIds }) {
    const target = replyPingTarget({ message, ticket, staffRoleIds });
    if (!target) {
      return false;
    }
    const key = `${ticket.id}:${target.side}`;
    const at = now();
    const last = lastPinged.get(key);
    if (last !== undefined && at - last < cooldownMs) {
      return false;
    }
    // Before sending, so messages arriving together make one ping.
    remember(key, at);
    try {
      const sent = await message.channel.send({
        content: [...target.users.map((id) => `<@${id}>`), ...target.roles.map((id) => `<@&${id}>`)].join(" "),
        allowedMentions: { users: target.users, roles: target.roles },
      });
      await sent.delete().catch((error) => logger.debug("Couldn't delete a ticket reply ping", { guildId: ticket.guildId, ticket: ticket.number, error }));
      return true;
    } catch (error) {
      lastPinged.delete(key);
      logger.debug("Couldn't send a ticket reply ping", { guildId: ticket.guildId, ticket: ticket.number, error });
      return false;
    }
  }

  return { ping };
}
