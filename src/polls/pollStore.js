// Stores polls (/poll) and their votes in the bot's SQLite database.

import { inTransaction, openDatabase } from "../storage/database.js";

// A poll's saved options: [{ id, label }]. IDs never change or get reused, so
// renaming or removing an option leaves the other options' votes alone.
function parseOptions(text) {
  try {
    const list = JSON.parse(text);
    return Array.isArray(list)
      ? list.filter((option) => Number.isInteger(option?.id) && typeof option?.label === "string").map((option) => ({ id: option.id, label: option.label }))
      : [];
  } catch {
    return [];
  }
}

function toPoll(row) {
  return row
    ? {
        id: row.id,
        guildId: row.guild_id,
        channelId: row.channel_id,
        messageId: row.message_id ?? null,
        authorId: row.author_id,
        question: row.question,
        options: parseOptions(row.options),
        maxChoices: row.max_choices,
        anonymous: row.anonymous === 1,
        hideResults: row.hide_results === 1,
        requiredRoleId: row.required_role_id ?? null,
        createdAt: row.created_at,
        endsAt: row.ends_at ?? null,
        endedAt: row.ended_at ?? null,
      }
    : undefined;
}

export class PollStore {
  #db;
  #statements;

  // `database` is an open database, or a file name (":memory:" for tests).
  constructor(database = ":memory:") {
    const db = typeof database === "string" ? openDatabase(database) : database;
    this.#db = db;
    this.#statements = {
      insert: db.prepare(`
        INSERT INTO polls (guild_id, channel_id, author_id, question, options, max_choices, anonymous, hide_results, required_role_id, created_at, ends_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`),
      setMessage: db.prepare("UPDATE polls SET message_id = ? WHERE id = ?"),
      update: db.prepare(
        "UPDATE polls SET question = ?, options = ?, max_choices = ?, hide_results = ?, required_role_id = ?, ends_at = ? WHERE id = ? RETURNING *",
      ),
      get: db.prepare("SELECT * FROM polls WHERE id = ?"),
      byMessage: db.prepare("SELECT * FROM polls WHERE message_id = ?"),
      running: db.prepare("SELECT * FROM polls WHERE guild_id = ? AND ended_at IS NULL ORDER BY id"),
      countRunning: db.prepare("SELECT COUNT(*) AS total FROM polls WHERE guild_id = ? AND ended_at IS NULL"),
      ended: db.prepare("SELECT * FROM polls WHERE guild_id = ? AND ended_at IS NOT NULL ORDER BY ended_at DESC LIMIT 25"),
      due: db.prepare("SELECT * FROM polls WHERE ended_at IS NULL AND ends_at IS NOT NULL AND ends_at <= ? ORDER BY ends_at LIMIT ?"),
      markEnded: db.prepare("UPDATE polls SET ended_at = ? WHERE id = ? AND ended_at IS NULL"),
      reopen: db.prepare("UPDATE polls SET ended_at = NULL, ends_at = ? WHERE id = ? AND ended_at IS NOT NULL RETURNING *"),
      delete: db.prepare("DELETE FROM polls WHERE id = ?"),
      deleteVotes: db.prepare("DELETE FROM poll_votes WHERE poll_id = ?"),
      deleteOptionVotes: db.prepare("DELETE FROM poll_votes WHERE poll_id = ? AND option_id = ?"),
      oldEnded: db.prepare("SELECT id FROM polls WHERE ended_at IS NOT NULL AND ended_at < ?"),
      addVote: db.prepare("INSERT OR IGNORE INTO poll_votes (poll_id, guild_id, user_id, option_id, voted_at) VALUES (?, ?, ?, ?, ?)"),
      removeVote: db.prepare("DELETE FROM poll_votes WHERE poll_id = ? AND user_id = ? AND option_id = ?"),
      removeUserVotes: db.prepare("DELETE FROM poll_votes WHERE poll_id = ? AND user_id = ?"),
      userVotes: db.prepare("SELECT option_id FROM poll_votes WHERE poll_id = ? AND user_id = ? ORDER BY option_id"),
      tally: db.prepare("SELECT option_id, COUNT(*) AS total FROM poll_votes WHERE poll_id = ? GROUP BY option_id"),
      countVoters: db.prepare("SELECT COUNT(DISTINCT user_id) AS total FROM poll_votes WHERE poll_id = ?"),
      votes: db.prepare("SELECT user_id, option_id FROM poll_votes WHERE poll_id = ? ORDER BY voted_at, user_id"),
    };
  }

  // `options` is a list of labels; they get the IDs 1, 2, 3…
  create({ guildId, channelId, authorId, question, options, maxChoices = 1, anonymous = false, hideResults = false, requiredRoleId = null, createdAt, endsAt = null }) {
    const saved = options.map((label, index) => ({ id: index + 1, label }));
    return toPoll(
      this.#statements.insert.get(
        guildId,
        channelId,
        authorId,
        question,
        JSON.stringify(saved),
        maxChoices,
        anonymous ? 1 : 0,
        hideResults ? 1 : 0,
        requiredRoleId,
        createdAt,
        endsAt,
      ),
    );
  }

  setMessage(id, messageId) {
    this.#statements.setMessage.run(messageId, id);
  }

  // Saves an edited poll (the whole poll object, as returned by get) and
  // forgets the votes for the options in `removedOptionIds`. Whether a poll is
  // anonymous can never change after it's posted.
  update(poll, { removedOptionIds = [] } = {}) {
    return inTransaction(this.#db, () => {
      for (const optionId of removedOptionIds) {
        this.#statements.deleteOptionVotes.run(poll.id, optionId);
      }
      return toPoll(
        this.#statements.update.get(
          poll.question,
          JSON.stringify(poll.options),
          poll.maxChoices,
          poll.hideResults ? 1 : 0,
          poll.requiredRoleId ?? null,
          poll.endsAt ?? null,
          poll.id,
        ),
      );
    });
  }

  get(id) {
    return toPoll(this.#statements.get.get(id));
  }

  // The poll posted as this message, if any.
  byMessage(messageId) {
    return toPoll(this.#statements.byMessage.get(messageId));
  }

  // A server's open polls, oldest first.
  running(guildId) {
    return this.#statements.running.all(guildId).map(toPoll);
  }

  countRunning(guildId) {
    return this.#statements.countRunning.get(guildId).total;
  }

  // A server's latest ended polls, newest first.
  ended(guildId) {
    return this.#statements.ended.all(guildId).map(toPoll);
  }

  // Open polls whose time is up.
  due(now, limit = 50) {
    return this.#statements.due.all(now, limit).map(toPoll);
  }

  // Marks a poll ended. Returns false if it had already ended, so two callers
  // can't both announce it.
  markEnded(id, endedAt) {
    return this.#statements.markEnded.run(endedAt, id).changes > 0;
  }

  // Opens an ended poll again, until `endsAt` (null: until someone ends it).
  // Returns the poll, or undefined if it wasn't ended.
  reopen(id, endsAt = null) {
    return toPoll(this.#statements.reopen.get(endsAt, id));
  }

  delete(id) {
    inTransaction(this.#db, () => {
      this.#statements.deleteVotes.run(id);
      this.#statements.delete.run(id);
    });
  }

  // Forgets polls that ended before `before`. Returns how many.
  deleteEndedBefore(before) {
    const ids = this.#statements.oldEnded.all(before).map((row) => row.id);
    for (const id of ids) {
      this.delete(id);
    }
    return ids.length;
  }

  // The option IDs this member voted for.
  userVotes(id, userId) {
    return this.#statements.userVotes.all(id, userId).map((row) => row.option_id);
  }

  // A member clicking an option. Returns { action, optionIds } where action is
  //   "added"    the vote was counted
  //   "removed"  they had voted for it, and the vote was taken back
  //   "switched" one choice only: their vote moved to this option
  //   "full"     several choices: they already used all of them (nothing changed)
  // and optionIds is what they vote for now.
  castVote(poll, userId, optionId, now = Date.now()) {
    return inTransaction(this.#db, () => {
      const current = this.userVotes(poll.id, userId);
      let action;
      if (current.includes(optionId)) {
        this.#statements.removeVote.run(poll.id, userId, optionId);
        action = "removed";
      } else if (poll.maxChoices <= 1) {
        this.#statements.removeUserVotes.run(poll.id, userId);
        this.#statements.addVote.run(poll.id, poll.guildId, userId, optionId, now);
        action = current.length > 0 ? "switched" : "added";
      } else if (current.length >= poll.maxChoices) {
        action = "full";
      } else {
        this.#statements.addVote.run(poll.id, poll.guildId, userId, optionId, now);
        action = "added";
      }
      return { action, optionIds: this.userVotes(poll.id, userId) };
    });
  }

  // Votes per option ID (a Map; options without votes are missing).
  tally(id) {
    return new Map(this.#statements.tally.all(id).map((row) => [row.option_id, Number(row.total)]));
  }

  // How many different members voted.
  countVoters(id) {
    return Number(this.#statements.countVoters.get(id).total);
  }

  // Who voted for what: a Map of option ID -> user IDs, in voting order.
  voters(id) {
    const byOption = new Map();
    for (const row of this.#statements.votes.all(id)) {
      byOption.set(row.option_id, [...(byOption.get(row.option_id) ?? []), row.user_id]);
    }
    return byOption;
  }
}
