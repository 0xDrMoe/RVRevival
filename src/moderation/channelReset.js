// /nuke: swaps a channel for an empty copy (same name, topic, permissions,
// category, position and slowmode), the only way to clear messages older than
// Discord's 14-day bulk-delete limit.
//
// Everything the bot keeps about the old channel moves to the new one first
// (remapChannel), so log channels, the welcome channel, feeds, scheduled
// messages, stickies, the counting game, bump reminders and waiting reminders
// keep working, and the "channel was deleted" clean-up finds nothing to clear.

import { openDatabase } from "../storage/database.js";

// `value` with every string equal to `from` replaced by `to`, at any depth.
export function replaceId(value, from, to) {
  if (value === from) {
    return to;
  }
  if (Array.isArray(value)) {
    return value.map((item) => replaceId(item, from, to));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key === from ? to : key, replaceId(item, from, to)]));
  }
  return value;
}

// Options: database (the bot's database or a file name), guildSettings
export function createChannelRemap({ database = ":memory:", guildSettings }) {
  const db = typeof database === "string" ? openDatabase(database) : database;
  const updates = [
    "UPDATE reminders SET channel_id = ?1 WHERE guild_id = ?2 AND channel_id = ?3 AND delivered_at IS NULL",
    "UPDATE scheduled_messages SET channel_id = ?1 WHERE guild_id = ?2 AND channel_id = ?3",
    "UPDATE feeds SET channel_id = ?1 WHERE guild_id = ?2 AND channel_id = ?3",
    // The sticky's old message went with the channel; it's posted again on the next message.
    "UPDATE stickies SET channel_id = ?1, message_id = NULL WHERE guild_id = ?2 AND channel_id = ?3",
    "UPDATE counting_state SET channel_id = ?1 WHERE guild_id = ?2 AND channel_id = ?3",
    "UPDATE bump_reminders SET channel_id = ?1 WHERE guild_id = ?2 AND channel_id = ?3",
    "DELETE FROM channel_timers WHERE guild_id = ?2 AND channel_id = ?3 AND ?1 IS NOT NULL",
  ].map((sql) => db.prepare(sql));

  // Points everything at `newId` instead of `oldId`. Returns how many settings moved.
  return async function remapChannel(guildId, oldId, newId) {
    let settings = 0;
    for (const [setting, value] of Object.entries(guildSettings.all(guildId))) {
      const moved = replaceId(value, oldId, newId);
      if (JSON.stringify(moved) !== JSON.stringify(value)) {
        await guildSettings.set(guildId, setting, moved);
        settings += 1;
      }
    }
    for (const statement of updates) {
      statement.run(newId, guildId, oldId);
    }
    return settings;
  };
}

export const noChannelRemap = async () => 0;
