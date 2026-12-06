// Votes for the bot on a bot list, and the thank-you for them.
//
// top.gg tells the dashboard about each vote (POST /hooks/topgg, see
// dashboard/routes/votes.js). What is kept per person: their Discord user ID,
// when they last voted and how many times. Nothing else about them.
//
// The thank-you is cosmetic only: a "Voter" badge on the person's rank card
// (/rank) in every server for VOTER_BADGE_MS after their last vote. A
// supporter's own badge wins over it. Voting never unlocks a feature, a
// limit or anything a server's safety depends on.
//
// The bot and the dashboard are separate processes sharing the database, so
// the bot reads the vote the dashboard saved.

const DAY_MS = 24 * 60 * 60 * 1000;
// How long the badge shows after a vote. A list lets a person vote every 12
// hours; a week keeps the badge for anyone who votes now and then.
export const VOTER_BADGE_MS = 7 * DAY_MS;
// The badge's name for the rank card (levels.js: rankBadge_voter).
export const VOTER_BADGE = "voter";
const SNOWFLAKE = /^\d{17,20}$/;

export class VoteStore {
  #statements;
  #now;

  // Options: now (tests)
  constructor(db, { now = Date.now } = {}) {
    this.#now = now;
    this.#statements = {
      get: db.prepare("SELECT * FROM bot_votes WHERE user_id = ?"),
      save: db.prepare(
        `INSERT INTO bot_votes (user_id, votes, last_vote_at, last_vote_id) VALUES (:userId, 1, :at, :voteId)
         ON CONFLICT (user_id) DO UPDATE SET votes = votes + 1, last_vote_at = MAX(last_vote_at, excluded.last_vote_at), last_vote_id = excluded.last_vote_id`,
      ),
    };
  }

  // Notes one vote. `voteId` is the list's own ID for it: a vote delivered
  // twice (the list retries) counts once. Returns whether it was new.
  record({ userId, voteId = null, at = this.#now() }) {
    const user = String(userId ?? "");
    if (!SNOWFLAKE.test(user)) {
      return false;
    }
    const id = voteId === null || voteId === undefined ? null : String(voteId).slice(0, 64);
    if (id !== null && this.#statements.get.get(user)?.last_vote_id === id) {
      return false;
    }
    this.#statements.save.run({ userId: user, at: Number.isFinite(at) ? Math.min(at, this.#now()) : this.#now(), voteId: id });
    return true;
  }

  // { votes, lastVoteAt } for a person, or null if they never voted.
  get(userId) {
    const row = this.#statements.get.get(String(userId ?? ""));
    return row ? { votes: Number(row.votes), lastVoteAt: Number(row.last_vote_at) } : null;
  }

  // Whether the person voted recently enough to show the badge.
  isVoter(userId) {
    const vote = this.get(userId);
    return vote !== null && this.#now() - vote.lastVoteAt < VOTER_BADGE_MS;
  }
}

let source = null;

// Where voterBadgeOf() reads votes from: a VoteStore, or null for none.
export function useVoteStore(store) {
  source = store ?? null;
}

// VOTER_BADGE when the person voted lately, else null. Never throws: a rank
// card is drawn without the badge instead.
export function voterBadgeOf(userId) {
  try {
    return userId && source?.isVoter(userId) ? VOTER_BADGE : null;
  } catch {
    return null;
  }
}

// What a verified top.gg webhook says, as { kind: "vote", userId, voteId, at,
// weight } or { kind: "test" }, or null for anything else (another event, a
// vote for another bot, a malformed body). `clientId`: this bot's ID.
export function readTopggEvent(event, { clientId = null } = {}) {
  if (event?.type === "webhook.test") {
    return { kind: "test" };
  }
  if (event?.type !== "vote.create") {
    return null;
  }
  const data = event.data ?? {};
  const userId = String(data.user?.platform_id ?? "");
  const project = data.project?.platform_id;
  if (!SNOWFLAKE.test(userId) || (clientId && project && String(project) !== String(clientId))) {
    return null;
  }
  const at = Date.parse(data.created_at ?? "");
  return { kind: "vote", userId, voteId: data.id ? String(data.id) : null, at: Number.isFinite(at) ? at : null, weight: Number.isInteger(data.weight) && data.weight > 0 ? data.weight : 1 };
}
