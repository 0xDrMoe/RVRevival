// Stores calendar events, who RSVPed, and where each calendar's message is,
// in the bot's SQLite database (migration 63).
//
// An event is one row. A repeating event's row moves on to its next date
// when one ends (advance), and its RSVPs start again for the new date.

import { inTransaction, openDatabase } from "../storage/database.js";
import { pingRoleIds, roleColumn } from "../utils/pingRoles.js";

export const Rsvp = Object.freeze({ GOING: "going", MAYBE: "maybe", NO: "no", WAITLIST: "waitlist" });
export const RSVP_CHOICES = Object.freeze([Rsvp.GOING, Rsvp.MAYBE, Rsvp.NO]);

// The ping_role_ids column (a JSON list, or null) read back.
function roleList(json) {
  try {
    return json ? pingRoleIds({ roleIds: JSON.parse(json) }) : [];
  } catch {
    return [];
  }
}

function toEvent(row) {
  return row
    ? {
        id: row.id,
        guildId: row.guild_id,
        calendarId: row.calendar_id,
        title: row.title,
        description: row.description ?? null,
        location: row.location ?? null,
        startsAt: row.starts_at,
        durationMs: row.duration_ms,
        endsAt: row.starts_at + row.duration_ms,
        repeat: row.repeat,
        repeatDay: row.repeat_day ?? null,
        capacity: row.capacity ?? null,
        remindMinutes: row.remind_minutes ?? null,
        pingRoleIds: roleList(row.ping_role_ids),
        remindedFor: row.reminded_for ?? null,
        discordSync: row.discord_sync === 1,
        discordEventId: row.discord_event_id ?? null,
        createdBy: row.created_by,
        createdAt: row.created_at,
        updatedAt: row.updated_at ?? null,
      }
    : undefined;
}

const toPost = (row) =>
  row ? { guildId: row.guild_id, calendarId: row.calendar_id, channelId: row.channel_id ?? null, messageId: row.message_id ?? null, shownDay: row.shown_day ?? null, refreshAt: row.refresh_at ?? null } : undefined;

export class EventStore {
  #db;
  #statements;

  // `database` is an open database, or a file name (":memory:" for tests).
  constructor(database = ":memory:") {
    const db = typeof database === "string" ? openDatabase(database) : database;
    this.#db = db;
    this.#statements = {
      insert: db.prepare(`
        INSERT INTO calendar_events (guild_id, calendar_id, title, description, location, starts_at, duration_ms, repeat, repeat_day, capacity, remind_minutes, ping_role_ids, discord_sync, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`),
      update: db.prepare(`
        UPDATE calendar_events SET calendar_id = ?, title = ?, description = ?, location = ?, starts_at = ?, duration_ms = ?, repeat = ?, repeat_day = ?, capacity = ?,
          remind_minutes = ?, ping_role_ids = ?, discord_sync = ?, reminded_for = ?, updated_at = ? WHERE id = ? RETURNING *`),
      get: db.prepare("SELECT * FROM calendar_events WHERE id = ?"),
      delete: db.prepare("DELETE FROM calendar_events WHERE id = ?"),
      deleteRsvps: db.prepare("DELETE FROM calendar_rsvps WHERE event_id = ?"),
      byGuild: db.prepare("SELECT * FROM calendar_events WHERE guild_id = ? ORDER BY starts_at, id"),
      byCalendar: db.prepare("SELECT * FROM calendar_events WHERE guild_id = ? AND calendar_id = ? ORDER BY starts_at, id"),
      countUpcoming: db.prepare("SELECT COUNT(*) AS total FROM calendar_events WHERE guild_id = ? AND (repeat != 'none' OR starts_at + duration_ms > ?)"),
      remindable: db.prepare(`
        SELECT * FROM calendar_events
        WHERE starts_at > ? AND starts_at - ? <= ? AND (reminded_for IS NULL OR reminded_for != starts_at) ORDER BY starts_at LIMIT 100`),
      setReminded: db.prepare("UPDATE calendar_events SET reminded_for = starts_at WHERE id = ?"),
      repeatingEnded: db.prepare("SELECT * FROM calendar_events WHERE repeat != 'none' AND starts_at + duration_ms <= ? ORDER BY starts_at LIMIT 100"),
      moveOn: db.prepare("UPDATE calendar_events SET starts_at = ?, discord_event_id = NULL WHERE id = ?"),
      setDiscordEvent: db.prepare("UPDATE calendar_events SET discord_event_id = ? WHERE id = ?"),
      markDirty: db.prepare("UPDATE calendar_events SET discord_dirty = 1 WHERE id = ?"),
      clearDirty: db.prepare("UPDATE calendar_events SET discord_dirty = 0 WHERE id = ?"),
      dirty: db.prepare("SELECT * FROM calendar_events WHERE discord_dirty = 1 ORDER BY id LIMIT 50"),
      queueDelete: db.prepare("INSERT OR IGNORE INTO calendar_discord_deletes (guild_id, discord_event_id) VALUES (?, ?)"),
      queuedDeletes: db.prepare("SELECT guild_id, discord_event_id FROM calendar_discord_deletes LIMIT 50"),
      doneDelete: db.prepare("DELETE FROM calendar_discord_deletes WHERE guild_id = ? AND discord_event_id = ?"),
      oldEnded: db.prepare("SELECT id FROM calendar_events WHERE repeat = 'none' AND starts_at + duration_ms < ?"),

      rsvp: db.prepare("SELECT * FROM calendar_rsvps WHERE event_id = ? AND user_id = ?"),
      rsvps: db.prepare("SELECT user_id, status, dm_reminder, updated_at FROM calendar_rsvps WHERE event_id = ? ORDER BY updated_at, user_id"),
      setRsvp: db.prepare(`
        INSERT INTO calendar_rsvps (event_id, guild_id, user_id, status, dm_reminder, updated_at) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (event_id, user_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`),
      setDm: db.prepare("UPDATE calendar_rsvps SET dm_reminder = ? WHERE event_id = ? AND user_id = ?"),
      removeRsvp: db.prepare("DELETE FROM calendar_rsvps WHERE event_id = ? AND user_id = ?"),
      countStatus: db.prepare("SELECT status, COUNT(*) AS total FROM calendar_rsvps WHERE event_id = ? GROUP BY status"),
      firstWaiting: db.prepare("SELECT user_id FROM calendar_rsvps WHERE event_id = ? AND status = 'waitlist' ORDER BY updated_at, user_id LIMIT 1"),
      promote: db.prepare("UPDATE calendar_rsvps SET status = 'going' WHERE event_id = ? AND user_id = ?"),

      post: db.prepare("SELECT * FROM calendar_posts WHERE guild_id = ? AND calendar_id = ?"),
      posts: db.prepare("SELECT * FROM calendar_posts WHERE guild_id = ?"),
      allPosts: db.prepare("SELECT * FROM calendar_posts"),
      byMessage: db.prepare("SELECT * FROM calendar_posts WHERE message_id = ?"),
      setPost: db.prepare(`
        INSERT INTO calendar_posts (guild_id, calendar_id, channel_id, message_id, shown_day, refresh_at) VALUES (?, ?, ?, ?, ?, NULL)
        ON CONFLICT (guild_id, calendar_id) DO UPDATE SET channel_id = excluded.channel_id, message_id = excluded.message_id, shown_day = excluded.shown_day,
          refresh_at = CASE WHEN calendar_posts.refresh_at > ? THEN calendar_posts.refresh_at ELSE NULL END`),
      requestRefresh: db.prepare(`
        INSERT INTO calendar_posts (guild_id, calendar_id, refresh_at) VALUES (?, ?, ?)
        ON CONFLICT (guild_id, calendar_id) DO UPDATE SET refresh_at = MIN(COALESCE(calendar_posts.refresh_at, excluded.refresh_at), excluded.refresh_at)`),
      dueRefresh: db.prepare("SELECT * FROM calendar_posts WHERE refresh_at IS NOT NULL AND refresh_at <= ? ORDER BY refresh_at LIMIT 50"),
      clearRefresh: db.prepare("UPDATE calendar_posts SET refresh_at = NULL WHERE guild_id = ? AND calendar_id = ? AND refresh_at <= ?"),
      deletePost: db.prepare("DELETE FROM calendar_posts WHERE guild_id = ? AND calendar_id = ?"),
    };
  }

  // --- events ---

  create({ guildId, calendarId, title, description = null, location = null, startsAt, durationMs, repeat = "none", repeatDay = null, capacity = null, remindMinutes = null, pingRoleIds = [], discordSync = false, createdBy, createdAt }) {
    return toEvent(
      this.#statements.insert.get(guildId, calendarId, title, description, location, startsAt, durationMs, repeat, repeatDay, capacity, remindMinutes, roleColumn(pingRoleIds), discordSync ? 1 : 0, createdBy, createdAt),
    );
  }

  // Saves every editable field of `event` (an event from get() with changes).
  // A new start time means its reminder goes out again.
  update(event, updatedAt) {
    const before = this.get(event.id);
    const remindedFor = before && before.startsAt === event.startsAt && before.remindMinutes === event.remindMinutes ? before.remindedFor : null;
    return toEvent(
      this.#statements.update.get(
        event.calendarId, event.title, event.description ?? null, event.location ?? null, event.startsAt, event.durationMs, event.repeat, event.repeatDay ?? null, event.capacity ?? null,
        event.remindMinutes ?? null, roleColumn(event.pingRoleIds ?? []), event.discordSync ? 1 : 0, remindedFor, updatedAt, event.id,
      ),
    );
  }

  get(id) {
    return toEvent(this.#statements.get.get(id));
  }

  delete(id) {
    return inTransaction(this.#db, () => {
      this.#statements.deleteRsvps.run(id);
      return Number(this.#statements.delete.run(id).changes) > 0;
    });
  }

  list(guildId, calendarId = null) {
    const rows = calendarId ? this.#statements.byCalendar.all(guildId, calendarId) : this.#statements.byGuild.all(guildId);
    return rows.map(toEvent);
  }

  // Events that haven't ended, plus every repeating one: what a plan limits.
  countUpcoming(guildId, now) {
    return Number(this.#statements.countUpcoming.get(guildId, now).total);
  }

  // Events whose reminder is due at `now` and not sent for this date yet.
  // `fallbackMinutes` is the lead time of events without a channel reminder
  // (their DM reminders still go out).
  remindable(now, fallbackMinutes) {
    return this.#statements.remindable
      .all(now, 0, now + 7 * 24 * 60 * 60 * 1000)
      .map(toEvent)
      .filter((event) => event.startsAt - (event.remindMinutes ?? fallbackMinutes) * 60_000 <= now);
  }

  markReminded(id) {
    this.#statements.setReminded.run(id);
  }

  repeatingEnded(now) {
    return this.#statements.repeatingEnded.all(now).map(toEvent);
  }

  // Moves a repeating event to its next date: RSVPs start again, and its
  // Discord event (which ended) is forgotten.
  advance(id, startsAt) {
    inTransaction(this.#db, () => {
      this.#statements.deleteRsvps.run(id);
      this.#statements.moveOn.run(startsAt, id);
    });
  }

  setDiscordEvent(id, discordEventId) {
    this.#statements.setDiscordEvent.run(discordEventId, id);
  }

  // The dashboard (another process) asking the bot to bring an event's
  // Discord event in step, or to delete one whose event was deleted there.
  markDiscordDirty(id) {
    this.#statements.markDirty.run(id);
  }

  clearDiscordDirty(id) {
    this.#statements.clearDirty.run(id);
  }

  discordDirty() {
    return this.#statements.dirty.all().map(toEvent);
  }

  queueDiscordDelete(guildId, discordEventId) {
    this.#statements.queueDelete.run(guildId, discordEventId);
  }

  queuedDiscordDeletes() {
    return this.#statements.queuedDeletes.all().map((row) => ({ guildId: row.guild_id, discordEventId: row.discord_event_id }));
  }

  doneDiscordDelete(guildId, discordEventId) {
    this.#statements.doneDelete.run(guildId, discordEventId);
  }

  // Forgets one-off events that ended before `before`. Returns how many.
  deleteEndedBefore(before) {
    const ids = this.#statements.oldEnded.all(before).map((row) => row.id);
    for (const id of ids) {
      this.delete(id);
    }
    return ids.length;
  }

  // Deletes a calendar's events and its post. Returns the events deleted.
  deleteCalendar(guildId, calendarId) {
    const events = this.list(guildId, calendarId);
    for (const event of events) {
      this.delete(event.id);
    }
    this.#statements.deletePost.run(guildId, calendarId);
    return events;
  }

  // --- RSVPs ---

  rsvp(eventId, userId) {
    const row = this.#statements.rsvp.get(eventId, userId);
    return row ? { status: row.status, dmReminder: row.dm_reminder === 1, updatedAt: row.updated_at } : undefined;
  }

  // [{ userId, status, dmReminder, updatedAt }], earliest answer first.
  rsvps(eventId) {
    return this.#statements.rsvps.all(eventId).map((row) => ({ userId: row.user_id, status: row.status, dmReminder: row.dm_reminder === 1, updatedAt: row.updated_at }));
  }

  // { going, maybe, no, waitlist }
  counts(eventId) {
    const counts = { going: 0, maybe: 0, no: 0, waitlist: 0 };
    for (const row of this.#statements.countStatus.all(eventId)) {
      if (row.status in counts) {
        counts[row.status] = Number(row.total);
      }
    }
    return counts;
  }

  // Saves someone's answer. "going" on a full event (`capacity`) becomes
  // "waitlist"; leaving "going" moves the first person waiting up. Returns
  // { status, promoted: userId | null }.
  setRsvp(event, userId, choice, now) {
    return inTransaction(this.#db, () => {
      const before = this.rsvp(event.id, userId);
      let status = choice;
      if (choice === Rsvp.GOING) {
        const holdsSpot = before?.status === Rsvp.GOING;
        const full = event.capacity !== null && this.counts(event.id).going >= event.capacity;
        status = holdsSpot ? Rsvp.GOING : full ? Rsvp.WAITLIST : Rsvp.GOING;
        if (before?.status === Rsvp.WAITLIST && status === Rsvp.WAITLIST) {
          // Asking again keeps their place in the queue.
          return { status, promoted: null };
        }
      }
      if (before?.status !== status) {
        this.#statements.setRsvp.run(event.id, event.guildId, userId, status, 0, now);
      }
      return { status, promoted: before?.status === Rsvp.GOING && status !== Rsvp.GOING ? this.#promote(event) : null };
    });
  }

  // Takes someone's answer away. Returns { removed, promoted }.
  removeRsvp(event, userId) {
    return inTransaction(this.#db, () => {
      const before = this.rsvp(event.id, userId);
      if (!before) {
        return { removed: false, promoted: null };
      }
      this.#statements.removeRsvp.run(event.id, userId);
      return { removed: true, promoted: before.status === Rsvp.GOING ? this.#promote(event) : null };
    });
  }

  // After the cap was raised (or removed): everyone waiting who now fits.
  fillSpots(event) {
    return inTransaction(this.#db, () => {
      const promoted = [];
      for (let userId = this.#promote(event); userId; userId = this.#promote(event)) {
        promoted.push(userId);
      }
      return promoted;
    });
  }

  #promote(event) {
    if (event.capacity !== null && this.counts(event.id).going >= event.capacity) {
      return null;
    }
    const next = this.#statements.firstWaiting.get(event.id);
    if (!next) {
      return null;
    }
    this.#statements.promote.run(event.id, next.user_id);
    return next.user_id;
  }

  // Whether they get a DM before the event. Only for people with an answer.
  setDmReminder(eventId, userId, on) {
    return Number(this.#statements.setDm.run(on ? 1 : 0, eventId, userId).changes) > 0;
  }

  // --- where each calendar's message is ---

  post(guildId, calendarId) {
    return toPost(this.#statements.post.get(guildId, calendarId));
  }

  posts(guildId = null) {
    return (guildId ? this.#statements.posts.all(guildId) : this.#statements.allPosts.all()).map(toPost);
  }

  postByMessage(messageId) {
    return toPost(this.#statements.byMessage.get(messageId));
  }

  // Saves where the calendar was drawn. A redraw asked for after `drawnAt`
  // (while this one was being sent) stays asked for.
  setPost({ guildId, calendarId, channelId, messageId, shownDay }, drawnAt = Number.MAX_SAFE_INTEGER) {
    this.#statements.setPost.run(guildId, calendarId, channelId, messageId, shownDay, drawnAt);
  }

  // Asks for the calendar to be redrawn at `at` (or sooner, if already asked).
  requestRefresh(guildId, calendarId, at) {
    this.#statements.requestRefresh.run(guildId, calendarId, at);
  }

  dueRefreshes(now) {
    return this.#statements.dueRefresh.all(now).map(toPost);
  }

  clearRefresh(guildId, calendarId, upTo) {
    this.#statements.clearRefresh.run(guildId, calendarId, upTo);
  }

  deletePost(guildId, calendarId) {
    this.#statements.deletePost.run(guildId, calendarId);
  }
}
