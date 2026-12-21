// The claim lock: a panel option (look.claimLock), on unless a server turns
// it off. Once a ticket is claimed,
// only the staff member who claimed it and the sub representatives they added
// (/tickets subrep-add) can write in it. A message from any other ticket
// staff is deleted, with a short note telling them why that removes itself.
//
// Never limited: the member who opened the ticket, people brought in with
// /tickets add who aren't ticket staff, bots, and anyone with Manage Server.
// Discord can't stop one person typing in a thread, so the bot removes the
// message instead; it does the same in ticket channels, so both work alike.
// It needs Manage Messages for that.
//
// Closing follows the same switch: once a ticket is claimed, only its claimer
// can close it (the Close button, /tickets close, /tickets close-request).
// Nobody else, not the member, sub representatives or Manage Server: a
// server manager takes the claim over first (Claim, /tickets transfer). The
// one way round it is the claimer's own close request, which the member who
// opened the ticket may accept. Closes the bot makes itself (auto-close, a
// deleted or archived thread) aren't limited.

import { PermissionFlagsBits } from "discord.js";

export const MAX_SUB_REPS = 10;
// How long the note stays, and how soon the same person gets another one.
export const LOCK_NOTICE_MS = 10_000;
const NOTICE_COOLDOWN_MS = 30_000;
const MAX_REMEMBERED = 2_000;

// Whether the claim lock keeps this message's author out of the ticket.
// `isStaff` says whether the author is staff for this ticket.
export function lockedOut({ message, ticket, isStaff }) {
  const authorId = message.author?.id;
  if (!ticket.claimedBy || !authorId || authorId === ticket.userId || authorId === ticket.claimedBy || ticket.subReps?.includes(authorId)) {
    return false;
  }
  const member = message.member;
  if (!member || member.permissions?.has(PermissionFlagsBits.ManageGuild)) {
    return false;
  }
  return Boolean(isStaff);
}

// Whether the claim lock stops `userId` closing this ticket. `locked` is the
// panel's claim lock switch. `memberAccepting` is the member who opened the
// ticket pressing Close under the claimer's close request.
export function closeLockedOut({ ticket, userId, locked, memberAccepting = false }) {
  if (!locked || !ticket.claimedBy || userId === ticket.claimedBy) {
    return false;
  }
  return !(memberAccepting && userId === ticket.userId);
}

export function createClaimLock({ logger, now = Date.now, sleep }) {
  // "ticket:user" -> when they were last told.
  const told = new Map();

  // Removes the message and tells its author why. `notice` is the text.
  // Returns whether the message was removed. Never throws.
  async function block({ message, ticket, notice }) {
    try {
      await message.delete();
    } catch (error) {
      logger.warn("Couldn't remove a message from a claimed ticket (the bot needs Manage Messages)", { guildId: ticket.guildId, ticket: ticket.number, error });
      return false;
    }
    const key = `${ticket.id}:${message.author.id}`;
    const at = now();
    if (at - (told.get(key) ?? -Infinity) < NOTICE_COOLDOWN_MS) {
      return true;
    }
    told.delete(key);
    told.set(key, at);
    if (told.size > MAX_REMEMBERED) {
      told.delete(told.keys().next().value);
    }
    try {
      const sent = await message.channel.send({ content: notice, allowedMentions: { users: [message.author.id] } });
      await sleep(LOCK_NOTICE_MS);
      await sent?.delete?.();
    } catch (error) {
      logger.debug("Couldn't post or remove a claim lock note", { guildId: ticket.guildId, ticket: ticket.number, error });
    }
    return true;
  }

  return { block };
}
