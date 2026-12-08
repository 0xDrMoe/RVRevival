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
// Each side is pinged once per turn: by the first message after the other
// side wrote, and not again until the other side has answered. So a run of
// messages from one side is one notification. Nobody is pinged by a message
// that already mentions them (Discord told them itself).

import { PermissionFlagsBits } from "discord.js";

// How many tickets' turns are remembered before the oldest are dropped. (After
// a restart the first message in a ticket counts as a new turn.)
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

export function createReplyPinger({ logger }) {
  // Ticket id -> the side ("member" or "staff") that wrote last.
  const lastWrote = new Map();

  function remember(ticketId, side) {
    // Re-inserting keeps the map in "least recently active first" order.
    lastWrote.delete(ticketId);
    lastWrote.set(ticketId, side);
    if (lastWrote.size > MAX_REMEMBERED) {
      lastWrote.delete(lastWrote.keys().next().value);
    }
  }

  // Pings the other side of the ticket for this message, when it starts a
  // new turn. Returns whether a ping was sent. Never throws.
  async function ping({ message, ticket, staffRoleIds }) {
    const authorId = message.author?.id;
    if (!authorId) {
      return false;
    }
    const wrote = authorId === ticket.userId ? "member" : "staff";
    const before = lastWrote.get(ticket.id);
    // Before sending, so messages arriving together make one ping.
    remember(ticket.id, wrote);
    if (before === wrote) {
      return false;
    }
    const target = replyPingTarget({ message, ticket, staffRoleIds });
    if (!target) {
      return false;
    }
    try {
      const sent = await message.channel.send({
        content: [...target.users.map((id) => `<@${id}>`), ...target.roles.map((id) => `<@&${id}>`)].join(" "),
        allowedMentions: { users: target.users, roles: target.roles },
      });
      await sent.delete().catch((error) => logger.debug("Couldn't delete a ticket reply ping", { guildId: ticket.guildId, ticket: ticket.number, error }));
      return true;
    } catch (error) {
      // The turn's ping didn't go out, so this side's next message tries again
      // (unless the other side has written meanwhile).
      if (lastWrote.get(ticket.id) === wrote) {
        if (before === undefined) {
          lastWrote.delete(ticket.id);
        } else {
          lastWrote.set(ticket.id, before);
        }
      }
      logger.debug("Couldn't send a ticket reply ping", { guildId: ticket.guildId, ticket: ticket.number, error });
      return false;
    }
  }

  return { ping };
}
