// A member's own data, for /mydata: what the bot keeps about them that they
// chose to give it (reminders, highlight words, AFK, birthdays, event answers, poll votes, playlists, time zone, Rabble news by DM,
// role pick preferences, quotes of them, time in voice) or that's about them personally (who invited them,
// being the last to count), in every server, and deleting all of it.
//
// Server records (moderation cases, tickets, XP, logs) belong to the server's
// staff and aren't listed here; the Privacy Policy explains how to ask for those.

import { inTransaction, openDatabase } from "../storage/database.js";

// The order /mydata lists them in. Each key has a "myData_<key>" translation.
export const PERSONAL_DATA = [
  {
    key: "reminders",
    count: "SELECT COUNT(*) AS total FROM reminders WHERE user_id = ? AND delivered_at IS NULL",
    remove: ["DELETE FROM reminders WHERE user_id = ?"],
  },
  {
    key: "highlights",
    count: "SELECT COUNT(*) AS total FROM highlights WHERE user_id = ?",
    remove: ["DELETE FROM highlights WHERE user_id = ?"],
    guilds: "SELECT DISTINCT guild_id FROM highlights WHERE user_id = ?",
  },
  { key: "afk", count: "SELECT COUNT(*) AS total FROM afk WHERE user_id = ?", remove: ["DELETE FROM afk WHERE user_id = ?"] },
  // Their choice not to be welcomed back from AFK (afk/afkStore.js).
  { key: "afkQuiet", count: "SELECT COUNT(*) AS total FROM afk_quiet_returns WHERE user_id = ?", remove: ["DELETE FROM afk_quiet_returns WHERE user_id = ?"] },
  { key: "birthdays", count: "SELECT COUNT(*) AS total FROM birthdays WHERE user_id = ?", remove: ["DELETE FROM birthdays WHERE user_id = ?"] },
  // Their answers to calendar events (events/eventStore.js), in every server.
  // A spot they held on a full event goes to the next person waiting when
  // someone next answers that event.
  { key: "eventRsvps", count: "SELECT COUNT(*) AS total FROM calendar_rsvps WHERE user_id = ?", remove: ["DELETE FROM calendar_rsvps WHERE user_id = ?"] },
  // Their votes in polls (polls/pollStore.js), in every server. A poll's
  // message shows the new numbers the next time someone votes in it.
  { key: "pollVotes", count: "SELECT COUNT(*) AS total FROM poll_votes WHERE user_id = ?", remove: ["DELETE FROM poll_votes WHERE user_id = ?"] },
  { key: "playlists", count: "SELECT COUNT(*) AS total FROM music_playlists WHERE user_id = ?", remove: ["DELETE FROM music_playlists WHERE user_id = ?"] },
  // Quotes of them (quotes/quoteStore.js), in every server. Cards already
  // posted in Discord stay; the member can remove those with Remove my quote.
  { key: "quotes", count: "SELECT COUNT(*) AS total FROM quotes WHERE author_id = ?", remove: ["DELETE FROM quotes WHERE author_id = ?"] },
  { key: "timeZone", count: "SELECT COUNT(*) AS total FROM user_time_zones WHERE user_id = ?", remove: ["DELETE FROM user_time_zones WHERE user_id = ?"] },
  // Their choice to get Rabble news by DM (members/accountPrefs.js). Deleting
  // also forgets when they last saw the "Add Rabble to a server" note.
  { key: "news", count: "SELECT COUNT(*) AS total FROM account_prefs WHERE user_id = ? AND news_dm = 1", remove: ["DELETE FROM account_prefs WHERE user_id = ?"] },
  // The site's secrets (easter eggs) they found (dashboard/secretStore.js).
  { key: "secrets", count: "SELECT COUNT(*) AS total FROM dashboard_secrets WHERE user_id = ?", remove: ["DELETE FROM dashboard_secrets WHERE user_id = ?"] },
  { key: "rolePicks", count: "SELECT COUNT(*) AS total FROM role_confirm_prefs WHERE user_id = ?", remove: ["DELETE FROM role_confirm_prefs WHERE user_id = ?"] },
  {
    key: "invites",
    count: "SELECT COUNT(*) AS total FROM invite_joins WHERE user_id = ?1 OR inviter_id = ?1",
    // The people they invited stay counted, with no known inviter.
    remove: ["DELETE FROM invite_joins WHERE user_id = ?", "UPDATE invite_joins SET inviter_id = NULL WHERE inviter_id = ?"],
  },
  // Their time in voice channels (voice/voiceTimeStore.js), in every server.
  { key: "voiceTime", count: "SELECT COUNT(*) AS total FROM voice_time WHERE user_id = ?", remove: ["DELETE FROM voice_time WHERE user_id = ?"] },
  {
    key: "counting",
    count: "SELECT COUNT(*) AS total FROM counting_state WHERE last_user_id = ?",
    remove: ["UPDATE counting_state SET last_user_id = NULL WHERE last_user_id = ?"],
  },
];

// Options:
//   database   the bot's database (or a file name)
//   onDeleted  ({ userId, highlightGuildIds }) after a delete, so caches can catch up
export function createPersonalData({ database = ":memory:", onDeleted = () => {} } = {}) {
  const db = typeof database === "string" ? openDatabase(database) : database;
  const statements = PERSONAL_DATA.map((entry) => ({
    key: entry.key,
    count: db.prepare(entry.count),
    remove: entry.remove.map((sql) => db.prepare(sql)),
    guilds: entry.guilds ? db.prepare(entry.guilds) : null,
  }));
  const highlightGuilds = statements.find((entry) => entry.key === "highlights").guilds;

  return {
    // [{ key, count }] for every kind, in PERSONAL_DATA order.
    summary(userId) {
      return statements.map((entry) => ({ key: entry.key, count: Number(entry.count.get(userId).total) }));
    },

    // Deletes everything in one transaction. Returns how many records went.
    deleteAll(userId) {
      const highlightGuildIds = highlightGuilds.all(userId).map((row) => row.guild_id);
      const removed = inTransaction(db, () =>
        statements.reduce((total, entry) => total + entry.remove.reduce((sum, statement) => sum + Number(statement.run(userId).changes), 0), 0),
      );
      onDeleted({ userId, highlightGuildIds });
      return removed;
    },
  };
}
