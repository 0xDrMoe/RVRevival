// Stores support tickets (/tickets) in the bot's SQLite database. Each ticket
// is a private thread or a private channel (its ID is kept in thread_id either way); the row remembers who opened it, why, how it ended, and
// the conversation (saved as a transcript when it's closed). Each ticket's
// history (opened, closed, people added…) is kept in ticket_events.

import { inTransaction, openDatabase } from "../storage/database.js";

function parseTriage(text) {
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// Every column but the transcript text itself, which can be hundreds of
// kilobytes: lists and look-ups only need to know whether there is one.
const TICKET_COLUMNS = `
  id, guild_id, number, user_id, thread_id, subject, created_at, closed_at, closed_by, close_reason,
  message_count, category_id, category_label, claimed_by, claimed_at, first_response_at, last_activity_at,
  idle_warned_at, rating, panel_id, place_gone, ai_triage, ai_summary, ai_replies, ai_stopped, sub_reps,
  transcript IS NOT NULL AS has_transcript`;

// The block list (/tickets block, and the dashboard's Tickets page): how long
// a reason may be, and how many members a server can keep blocked.
export const MAX_BLOCK_REASON_LENGTH = 200;
export const MAX_TICKET_BLOCKS = 500;

const toBlock = (row) =>
  row ? { guildId: row.guild_id, userId: row.user_id, moderatorId: row.moderator_id, reason: row.reason ?? null, createdAt: row.created_at } : undefined;

const STATUS_WHERE = { open: " AND closed_at IS NULL", closed: " AND closed_at IS NOT NULL", all: "" };

function toTicket(row) {
  return row
    ? {
        id: row.id,
        guildId: row.guild_id,
        number: row.number,
        userId: row.user_id,
        threadId: row.thread_id ?? null,
        subject: row.subject,
        categoryId: row.category_id ?? null,
        categoryLabel: row.category_label ?? null,
        // null for the main panel (tickets/panels.js).
        panelId: row.panel_id ?? null,
        createdAt: row.created_at,
        closedAt: row.closed_at ?? null,
        closedBy: row.closed_by ?? null,
        closeReason: row.close_reason ?? null,
        hasTranscript: row.has_transcript === undefined ? row.transcript !== null && row.transcript !== undefined : Boolean(row.has_transcript),
        messageCount: row.message_count ?? null,
        claimedBy: row.claimed_by ?? null,
        claimedAt: row.claimed_at ?? null,
        // The staff the claimer lets write in the ticket (tickets/claimLock.js).
        subReps: row.sub_reps ? String(row.sub_reps).split(" ") : [],
        // The AI assistant's notes (ai/ticketAssistant.js): the triage done when
        // it opened, and the summary written when it closed. null without.
        aiTriage: parseTriage(row.ai_triage),
        aiSummary: row.ai_summary ?? null,
        // Answers the AI posted to the member itself, and why it stopped
        // answering (null while it may still answer).
        aiReplies: row.ai_replies ?? 0,
        aiStopped: row.ai_stopped ?? null,
        firstResponseAt: row.first_response_at ?? null,
        lastActivityAt: row.last_activity_at ?? null,
        idleWarnedAt: row.idle_warned_at ?? null,
        rating: row.rating ?? null,
        // Its thread or channel was deleted (tickets closed before this say false).
        placeGone: Boolean(row.place_gone),
      }
    : undefined;
}

// More would only come from someone renaming a thread over and over.
export const MAX_EVENTS_PER_TICKET = 200;

const splitIds = (text) => (text ? text.split(" ").filter(Boolean) : []);

function toEvent(row) {
  return {
    id: row.id,
    event: row.event,
    actorId: row.actor_id ?? null,
    userIds: splitIds(row.user_ids),
    detail: row.detail ?? null,
    createdAt: row.created_at,
  };
}

export class TicketStore {
  #db;
  #statements;
  // search() and count() statements, by which filters they use.
  #filtered = new Map();

  // `database` is an open database, or a file name (":memory:" for tests).
  constructor(database = ":memory:") {
    this.#db = typeof database === "string" ? openDatabase(database) : database;
    this.#statements = {
      nextNumber: this.#db.prepare("SELECT COALESCE(MAX(number), 0) + 1 AS next FROM tickets WHERE guild_id = ?"),
      insert: this.#db.prepare(`
        INSERT INTO tickets (guild_id, number, user_id, subject, created_at, category_id, category_label, panel_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`),
      get: this.#db.prepare(`SELECT ${TICKET_COLUMNS} FROM tickets WHERE id = ?`),
      openForUser: this.#db.prepare(`SELECT ${TICKET_COLUMNS} FROM tickets WHERE guild_id = ? AND user_id = ? AND closed_at IS NULL`),
      byThread: this.#db.prepare(`SELECT ${TICKET_COLUMNS} FROM tickets WHERE thread_id = ?`),
      listOpen: this.#db.prepare(`SELECT ${TICKET_COLUMNS} FROM tickets WHERE guild_id = ? AND closed_at IS NULL ORDER BY number`),
      countOpen: this.#db.prepare("SELECT COUNT(*) AS total FROM tickets WHERE guild_id = ? AND closed_at IS NULL"),
      setThread: this.#db.prepare("UPDATE tickets SET thread_id = ? WHERE id = ?"),
      setGone: this.#db.prepare("UPDATE tickets SET place_gone = ? WHERE id = ? RETURNING *"),
      leftOver: this.#db.prepare(`
        SELECT ${TICKET_COLUMNS} FROM tickets
        WHERE guild_id = ? AND closed_at IS NOT NULL AND place_gone = 0 AND thread_id IS NOT NULL AND transcript IS NOT NULL
        ORDER BY number LIMIT ?`),
      countLeftOver: this.#db.prepare(`
        SELECT COUNT(*) AS total FROM tickets
        WHERE guild_id = ? AND closed_at IS NOT NULL AND place_gone = 0 AND thread_id IS NOT NULL AND transcript IS NOT NULL`),
      close: this.#db.prepare(`
        UPDATE tickets SET closed_at = ?, closed_by = ?, close_reason = ? WHERE id = ? AND closed_at IS NULL RETURNING *`),
      delete: this.#db.prepare("DELETE FROM tickets WHERE id = ?"),
      deleteEvents: this.#db.prepare("DELETE FROM ticket_events WHERE ticket_id = ?"),
      reopen: this.#db.prepare(`
        UPDATE tickets SET closed_at = NULL, closed_by = NULL, close_reason = NULL WHERE id = ? AND closed_at IS NOT NULL RETURNING *`),
      countEvents: this.#db.prepare("SELECT COUNT(*) AS total FROM ticket_events WHERE ticket_id = ?"),
      addEvent: this.#db.prepare(`
        INSERT INTO ticket_events (guild_id, ticket_id, event, actor_id, user_ids, detail, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`),
      events: this.#db.prepare("SELECT * FROM ticket_events WHERE ticket_id = ? ORDER BY id"),
      // Members who can't open tickets (/tickets block).
      block: this.#db.prepare(`
        INSERT INTO ticket_blocks (guild_id, user_id, moderator_id, reason, created_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (guild_id, user_id) DO NOTHING RETURNING *`),
      unblock: this.#db.prepare("DELETE FROM ticket_blocks WHERE guild_id = ? AND user_id = ? RETURNING *"),
      blockOf: this.#db.prepare("SELECT * FROM ticket_blocks WHERE guild_id = ? AND user_id = ?"),
      blocks: this.#db.prepare("SELECT * FROM ticket_blocks WHERE guild_id = ? ORDER BY created_at DESC, user_id LIMIT ?"),
      countBlocks: this.#db.prepare("SELECT COUNT(*) AS total FROM ticket_blocks WHERE guild_id = ?"),
      listForUser: this.#db.prepare(`SELECT ${TICKET_COLUMNS} FROM tickets WHERE guild_id = ? AND user_id = ? ORDER BY number DESC LIMIT ?`),
      byNumber: this.#db.prepare(`SELECT ${TICKET_COLUMNS} FROM tickets WHERE guild_id = ? AND number = ?`),
      setTranscript: this.#db.prepare("UPDATE tickets SET transcript = ?, message_count = ? WHERE id = ?"),
      transcript: this.#db.prepare("SELECT transcript FROM tickets WHERE guild_id = ? AND number = ?"),
      setTranscriptData: this.#db.prepare(`
        INSERT INTO ticket_transcripts (ticket_id, guild_id, data) VALUES (?, ?, ?)
        ON CONFLICT (ticket_id) DO UPDATE SET data = excluded.data`),
      transcriptData: this.#db.prepare(`
        SELECT data FROM ticket_transcripts
        WHERE ticket_id = (SELECT id FROM tickets WHERE guild_id = ? AND number = ?)`),
      deleteTranscriptData: this.#db.prepare("DELETE FROM ticket_transcripts WHERE ticket_id = ?"),
      guildOf: this.#db.prepare("SELECT guild_id FROM tickets WHERE id = ?"),
      setTriage: this.#db.prepare("UPDATE tickets SET ai_triage = ? WHERE id = ? RETURNING *"),
      setAiSummary: this.#db.prepare("UPDATE tickets SET ai_summary = ? WHERE id = ? RETURNING *"),
      countAiReply: this.#db.prepare("UPDATE tickets SET ai_replies = ai_replies + 1 WHERE id = ? RETURNING *"),
      stopAi: this.#db.prepare("UPDATE tickets SET ai_stopped = ? WHERE id = ? AND ai_stopped IS NULL RETURNING *"),
      claim: this.#db.prepare("UPDATE tickets SET claimed_by = ?, claimed_at = ? WHERE id = ? AND closed_at IS NULL RETURNING *"),
      setSubReps: this.#db.prepare("UPDATE tickets SET sub_reps = ? WHERE id = ? AND closed_at IS NULL RETURNING *"),
      // A message in the ticket: it's active again (any idle warning is
      // forgotten), and the first message by someone other than the member is
      // the first response.
      activity: this.#db.prepare(`
        UPDATE tickets SET
          last_activity_at = :at,
          idle_warned_at = NULL,
          first_response_at = CASE WHEN first_response_at IS NULL AND :authorId <> user_id THEN :at ELSE first_response_at END
        WHERE id = :id AND closed_at IS NULL`),
      allOpen: this.#db.prepare(`SELECT ${TICKET_COLUMNS} FROM tickets WHERE closed_at IS NULL AND thread_id IS NOT NULL`),
      warned: this.#db.prepare("UPDATE tickets SET idle_warned_at = ? WHERE id = ? AND closed_at IS NULL"),
      rate: this.#db.prepare(`
        UPDATE tickets SET rating = ? WHERE id = ? AND user_id = ? AND closed_at IS NOT NULL AND rating IS NULL RETURNING *`),
      // The two halves of stats(): each is answered from its own index
      // (tickets_opened_at, tickets_closed_at), without reading the tickets.
      statsOpened: this.#db.prepare(`
        SELECT COUNT(*) AS opened, AVG(first_response_at - created_at) AS first_response
        FROM tickets WHERE guild_id = :guildId AND created_at >= :since`),
      statsClosed: this.#db.prepare(`
        SELECT COUNT(*) AS closed, AVG(rating) AS rating, COUNT(rating) AS ratings
        FROM tickets WHERE guild_id = :guildId AND closed_at IS NOT NULL AND closed_at >= :since`),
      // Each staff member's claims: a ticket counts once per person, at the
      // first time they claimed it (taken over, let go and claimed again is
      // still one). The ticket's own claimed_by is included in case its
      // history was full. first_at is the ticket's first claim by anyone: the
      // person who made it is credited with the time from opening to claiming.
      staffClaims: this.#db.prepare(`
        WITH claims AS (
          SELECT ticket_id, staff_id, MIN(at) AS at FROM (
            SELECT ticket_id, actor_id AS staff_id, created_at AS at FROM ticket_events
            WHERE guild_id = :guildId AND event = 'claimed' AND actor_id IS NOT NULL
            UNION ALL
            SELECT id, claimed_by, claimed_at FROM tickets
            WHERE guild_id = :guildId AND claimed_by IS NOT NULL AND claimed_at IS NOT NULL
          ) GROUP BY ticket_id, staff_id
        ),
        firsts AS (
          SELECT ticket_id, MIN(at) AS first_at FROM claims GROUP BY ticket_id
        )
        SELECT
          claims.staff_id,
          COUNT(*) AS claimed,
          AVG(CASE WHEN claims.at = firsts.first_at THEN MAX(claims.at - tickets.created_at, 0) END) AS wait
        FROM claims
        JOIN firsts ON firsts.ticket_id = claims.ticket_id
        JOIN tickets ON tickets.id = claims.ticket_id
        WHERE claims.at >= :since
        GROUP BY claims.staff_id`),
      // Tickets closed by someone other than the member who opened them.
      staffClosed: this.#db.prepare(`
        SELECT closed_by AS staff_id, COUNT(*) AS closed FROM tickets
        WHERE guild_id = :guildId AND closed_at >= :since AND closed_by IS NOT NULL AND closed_by <> user_id
        GROUP BY closed_by`),
      // Members' ratings of the tickets each person had claimed when they closed.
      staffRatings: this.#db.prepare(`
        SELECT claimed_by AS staff_id, AVG(rating) AS rating, COUNT(*) AS ratings FROM tickets
        WHERE guild_id = :guildId AND closed_at >= :since AND claimed_by IS NOT NULL AND rating IS NOT NULL
        GROUP BY claimed_by`),
    };
  }

  // Opens a ticket for the member, or returns undefined if they already have
  // one open. Checked and saved together, so two clicks can't open two.
  // `category` is the panel button's { id, label }, if it had several.
  // `panelId` is null for the main panel.
  open({ guildId, userId, subject, category = null, panelId = null, createdAt = Date.now() }) {
    return inTransaction(this.#db, () => {
      if (this.#statements.openForUser.get(guildId, userId)) {
        return undefined;
      }
      const { next } = this.#statements.nextNumber.get(guildId);
      return toTicket(this.#statements.insert.get(guildId, next, userId, subject, createdAt, category?.id ?? null, category?.label ?? null, panelId));
    });
  }

  get(id) {
    return toTicket(this.#statements.get.get(id));
  }

  openForUser(guildId, userId) {
    return toTicket(this.#statements.openForUser.get(guildId, userId));
  }

  byThread(threadId) {
    return toTicket(this.#statements.byThread.get(threadId));
  }

  listOpen(guildId) {
    return this.#statements.listOpen.all(guildId).map(toTicket);
  }

  countOpen(guildId) {
    return Number(this.#statements.countOpen.get(guildId).total);
  }

  // A member's newest tickets, open or closed.
  listForUser(guildId, userId, limit = 20) {
    return this.#statements.listForUser.all(guildId, userId, limit).map(toTicket);
  }

  byNumber(guildId, number) {
    return toTicket(this.#statements.byNumber.get(guildId, number));
  }

  // The WHERE of search() and count(): only the filters asked for, so SQLite
  // can pick the index that fits (open tickets, one member's, or by number).
  #filter(kind, status, userId, before, build) {
    const key = `${kind}:${status}:${userId === null ? 0 : 1}:${before === null ? 0 : 1}`;
    if (!this.#filtered.has(key)) {
      const where = `guild_id = :guildId${STATUS_WHERE[status] ?? ""}${userId === null ? "" : " AND user_id = :userId"}${before === null ? "" : " AND number < :before"}`;
      this.#filtered.set(key, this.#db.prepare(build(where)));
    }
    return this.#filtered.get(key);
  }

  // Tickets newest first, a page at a time (`before` = the last number on the previous page).
  search(guildId, { status = "all", userId = null, before = null, limit = 50 } = {}) {
    const statement = this.#filter("search", status, userId, before, (where) => `SELECT ${TICKET_COLUMNS} FROM tickets WHERE ${where} ORDER BY number DESC LIMIT :limit`);
    return statement.all({ guildId, limit, ...(userId === null ? {} : { userId }), ...(before === null ? {} : { before }) }).map(toTicket);
  }

  // How many tickets search() would find in all.
  count(guildId, { status = "all", userId = null } = {}) {
    const statement = this.#filter("count", status, userId, null, (where) => `SELECT COUNT(*) AS total FROM tickets WHERE ${where}`);
    return Number(statement.get({ guildId, ...(userId === null ? {} : { userId }) }).total);
  }

  // `data` (transcripts/snapshot.js) is what the dashboard draws the page from.
  setTranscript(id, transcript, messageCount, data = undefined) {
    inTransaction(this.#db, () => {
      this.#statements.setTranscript.run(transcript, messageCount, id);
      if (data !== undefined) {
        const guildId = this.#statements.guildOf.get(id)?.guild_id;
        if (guildId) {
          this.#statements.setTranscriptData.run(id, guildId, JSON.stringify(data));
        }
      }
    });
  }

  // The saved transcript data (JSON text), or undefined for tickets closed
  // before transcripts were saved as data.
  transcriptData(guildId, number) {
    return this.#statements.transcriptData.get(guildId, number)?.data ?? undefined;
  }

  // The saved transcript text, or undefined.
  transcript(guildId, number) {
    return this.#statements.transcript.get(guildId, number)?.transcript ?? undefined;
  }

  setThread(id, threadId) {
    this.#statements.setThread.run(threadId, id);
  }

  // Notes that the ticket's thread or channel is gone (true) or, when deleting
  // it failed after all, still there (false). Returns the ticket.
  markGone(id, gone = true) {
    return toTicket(this.#statements.setGone.get(gone ? 1 : 0, id));
  }

  // Closed tickets, with a saved transcript, whose thread or channel may still
  // be in Discord: what the dashboard's clean-up deletes. Oldest first.
  leftOver(guildId, limit = 25) {
    return this.#statements.leftOver.all(guildId, limit).map(toTicket);
  }

  countLeftOver(guildId) {
    return this.#statements.countLeftOver.get(guildId).total;
  }

  // Closes an open ticket. Returns the closed ticket, or undefined if it was
  // already closed (so it's only announced once).
  close(id, { closedBy = null, reason = null, closedAt = Date.now() } = {}) {
    return toTicket(this.#statements.close.get(closedAt, closedBy, reason, id));
  }

  // Opens a closed ticket again. Returns it, or undefined if it was open
  // already or its member has opened another one since (one at a time).
  reopen(id) {
    return inTransaction(this.#db, () => {
      const ticket = toTicket(this.#statements.get.get(id));
      if (!ticket || ticket.closedAt === null || this.#statements.openForUser.get(ticket.guildId, ticket.userId)) {
        return undefined;
      }
      return toTicket(this.#statements.reopen.get(id));
    });
  }

  // For a ticket whose thread couldn't be made.
  delete(id) {
    inTransaction(this.#db, () => {
      this.#statements.deleteEvents.run(id);
      this.#statements.deleteTranscriptData.run(id);
      this.#statements.delete.run(id);
    });
  }

  // Adds to a ticket's history. Returns the event, or undefined once the
  // ticket has MAX_EVENTS_PER_TICKET.
  addEvent(ticket, { event, actorId = null, userIds = [], detail = null, createdAt = Date.now() }) {
    return inTransaction(this.#db, () => {
      if (Number(this.#statements.countEvents.get(ticket.id).total) >= MAX_EVENTS_PER_TICKET) {
        return undefined;
      }
      const row = this.#statements.addEvent.get(
        ticket.guildId,
        ticket.id,
        event,
        actorId,
        userIds.length > 0 ? userIds.join(" ") : null,
        detail,
        createdAt,
      );
      return toEvent(row);
    });
  }

  // Claims an open ticket for a staff member (null unclaims it). Returns the
  // ticket, or undefined if it's closed. Sub representatives belong to a
  // claim: letting go clears them, and a new claimer stops being one.
  claim(id, userId, at = Date.now()) {
    const ticket = toTicket(this.#statements.claim.get(userId, userId ? at : null, id));
    if (!ticket || !(userId ? ticket.subReps.includes(userId) : ticket.subReps.length > 0)) {
      return ticket;
    }
    return this.setSubReps(id, userId ? ticket.subReps.filter((subRep) => subRep !== userId) : []) ?? ticket;
  }

  // Replaces an open ticket's sub representatives. Returns the ticket, or
  // undefined if it's closed.
  setSubReps(id, userIds) {
    const list = [...new Set(userIds)];
    return toTicket(this.#statements.setSubReps.get(list.length > 0 ? list.join(" ") : null, id));
  }

  // The AI triage of a new ticket ({ priority, summary, categoryId, articles,
  // needsStaff }). Returns the ticket.
  setTriage(id, triage) {
    return toTicket(this.#statements.setTriage.get(JSON.stringify(triage), id));
  }

  // The AI summary of a closed ticket. Returns the ticket.
  setAiSummary(id, summary) {
    return toTicket(this.#statements.setAiSummary.get(summary, id));
  }

  // The AI posted an answer to the member. Returns the ticket.
  countAiReply(id) {
    return toTicket(this.#statements.countAiReply.get(id));
  }

  // The AI stops answering the member, for `reason`. Returns the ticket, or
  // undefined when it had already stopped.
  stopAi(id, reason) {
    return toTicket(this.#statements.stopAi.get(reason, id));
  }

  // Someone wrote in the ticket.
  noteActivity(id, authorId, at = Date.now()) {
    this.#statements.activity.run({ id, authorId, at });
  }

  // Every open ticket with a thread, for the auto-close check.
  allOpen() {
    return this.#statements.allOpen.all().map(toTicket);
  }

  markIdleWarned(id, at = Date.now()) {
    this.#statements.warned.run(at, id);
  }

  // The member's rating of their closed ticket, once. Returns the ticket, or
  // undefined if it's someone else's, still open or already rated.
  rate(id, userId, rating) {
    return toTicket(this.#statements.rate.get(rating, id, userId));
  }

  // Since `since`: tickets opened and closed, the average time to the first
  // reply from someone else (ms) and the average rating, or null without any.
  stats(guildId, since) {
    const opened = this.#statements.statsOpened.get({ guildId, since });
    const closed = this.#statements.statsClosed.get({ guildId, since });
    return {
      opened: Number(opened.opened ?? 0),
      closed: Number(closed.closed ?? 0),
      averageFirstResponseMs: opened.first_response === null ? null : Math.round(opened.first_response),
      averageRating: closed.rating === null ? null : Math.round(closed.rating * 10) / 10,
      ratings: Number(closed.ratings ?? 0),
    };
  }

  // Since `since` (0 for all time), per staff member: tickets claimed,
  // tickets closed (not counting members closing their own), the average time
  // from a ticket opening to its first claim (ms, for the tickets they claimed
  // first; null without any) and the average rating of tickets they had
  // claimed. Busiest first; `limit` people at most, with `total` saying how
  // many there were.
  staffStats(guildId, since = 0, limit = 25) {
    const people = new Map();
    const person = (staffId) => {
      if (!people.has(staffId)) {
        people.set(staffId, { userId: staffId, claimed: 0, closed: 0, averageClaimMs: null, averageRating: null, ratings: 0 });
      }
      return people.get(staffId);
    };
    const params = { guildId, since };
    for (const row of this.#statements.staffClaims.all(params)) {
      const entry = person(row.staff_id);
      entry.claimed = Number(row.claimed);
      entry.averageClaimMs = row.wait === null ? null : Math.round(row.wait);
    }
    for (const row of this.#statements.staffClosed.all(params)) {
      person(row.staff_id).closed = Number(row.closed);
    }
    for (const row of this.#statements.staffRatings.all(params)) {
      // Ratings alone don't put someone on the board: they did nothing in this time.
      if (people.has(row.staff_id)) {
        const entry = people.get(row.staff_id);
        entry.averageRating = Math.round(row.rating * 10) / 10;
        entry.ratings = Number(row.ratings);
      }
    }
    const sorted = [...people.values()].sort((a, b) => b.claimed - a.claimed || b.closed - a.closed || (a.userId < b.userId ? -1 : 1));
    return { staff: sorted.slice(0, limit), total: sorted.length };
  }

  // A ticket's history, oldest first.
  events(ticketId) {
    return this.#statements.events.all(ticketId).map(toEvent);
  }

  // Stops a member from opening tickets. Returns the block, or undefined if
  // they were blocked already (the first block, with its reason, stands).
  block(guildId, userId, { moderatorId, reason = null, createdAt = Date.now() }) {
    return toBlock(this.#statements.block.get(guildId, userId, moderatorId, reason, createdAt));
  }

  // Lets them open tickets again. Returns the block that was lifted, or undefined.
  unblock(guildId, userId) {
    return toBlock(this.#statements.unblock.get(guildId, userId));
  }

  // The member's block ({ userId, moderatorId, reason, createdAt }), or undefined.
  blockOf(guildId, userId) {
    return toBlock(this.#statements.blockOf.get(guildId, userId));
  }

  // The server's blocked members, newest first.
  blocks(guildId, limit = 50) {
    return this.#statements.blocks.all(guildId, limit).map(toBlock);
  }

  countBlocks(guildId) {
    return Number(this.#statements.countBlocks.get(guildId).total);
  }
}
