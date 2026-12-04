// Timed channel changes: `/lock duration:30m` unlocks the channel by itself,
// and `/slowmode duration:10s for:1h` puts the old slowmode back. Saved in
// data/bot.db (table channel_timers), so they survive restarts; the bot checks
// every 30 seconds and runs anything that ended while it was offline as soon
// as it's back. One timer per channel and kind: a new one replaces the old.

import { buildActionLogEmbed, noModLog } from "./modLog.js";
import { LogRoute } from "../logs/logRoutes.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { formatDuration } from "../utils/duration.js";
import { servesGuild } from "../guilds/guildScope.js";

export const ChannelTimerKind = Object.freeze({ UNLOCK: "unlock", SLOWMODE: "slowmode" });

// The longest a timed lock or slowmode can last.
export const MAX_CHANNEL_TIMER_MS = 30 * 24 * 60 * 60 * 1000;

const toTimer = (row) =>
  row
    ? {
        channelId: row.channel_id,
        kind: row.kind,
        guildId: row.guild_id,
        restore: row.restore ?? null,
        dueAt: row.due_at,
        moderatorId: row.moderator_id ?? null,
      }
    : undefined;

export class ChannelTimerStore {
  #statements;

  // `database` is an open database (see storage/database.js).
  constructor(database) {
    this.#statements = {
      set: database.prepare(`
        INSERT INTO channel_timers (channel_id, kind, guild_id, restore, due_at, moderator_id) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (channel_id, kind) DO UPDATE SET
          guild_id = excluded.guild_id, restore = excluded.restore, due_at = excluded.due_at, moderator_id = excluded.moderator_id`),
      get: database.prepare("SELECT * FROM channel_timers WHERE channel_id = ? AND kind = ?"),
      clear: database.prepare("DELETE FROM channel_timers WHERE channel_id = ? AND kind = ?"),
      clearChannel: database.prepare("DELETE FROM channel_timers WHERE channel_id = ?"),
      due: database.prepare("SELECT * FROM channel_timers WHERE due_at <= ? ORDER BY due_at LIMIT ?"),
    };
  }

  set({ guildId, channelId, kind, dueAt, restore = null, moderatorId = null }) {
    this.#statements.set.run(channelId, kind, guildId, restore, dueAt, moderatorId);
  }

  get(channelId, kind) {
    return toTimer(this.#statements.get.get(channelId, kind));
  }

  // Returns whether there was one.
  clear(channelId, kind) {
    return this.#statements.clear.run(channelId, kind).changes > 0;
  }

  // A deleted channel: nothing left to undo.
  clearChannel(channelId) {
    return Number(this.#statements.clearChannel.run(channelId).changes);
  }

  due(now = Date.now(), limit = 50) {
    return this.#statements.due.all(now, limit).map(toTimer);
  }
}

// Does nothing, for tests and setups without a database.
export const noChannelTimers = Object.freeze({
  set() {},
  get() {
    return undefined;
  },
  clear() {
    return false;
  },
  clearChannel() {
    return 0;
  },
  due() {
    return [];
  },
});

// Options:
//   client          the logged-in client
//   store           ChannelTimerStore
//   unlock          async (channel, { reason, language }) => true when unlocked (commands/channelTools.js)
//   modLog          posts what was undone in the mod-log channel
//   logger
//   forcedLanguage  the notice members see is in this language (BOT_LANGUAGE)
export function createChannelTimerScheduler({ client, store, unlock, modLog = noModLog, logger, forcedLanguage, intervalMs = 30_000, now = Date.now }) {
  let timer;
  let running = false;
  const botAsModerator = () => client.user ?? { id: "0", tag: "Rabble" };

  async function run(entry) {
    const guild = client.guilds.cache.get(entry.guildId);
    const channel = guild?.channels.cache.get(entry.channelId);
    if (!guild || !channel) {
      return;
    }
    if (entry.kind === ChannelTimerKind.UNLOCK) {
      const language = pickLanguage(guild.preferredLocale, forcedLanguage);
      const done = await unlock(channel, { reason: "Timed lock ended", language });
      if (!done) {
        return;
      }
      await modLog.post(guild, () => ({
        embed: buildActionLogEmbed({
          moderator: botAsModerator(),
          summary: `⏱️ **Channel unlocked automatically** · <#${channel.id}>`,
          lines: entry.moderatorId ? [`Locked by <@${entry.moderatorId}>`] : [],
          color: 0x57f287,
        }),
      }), { route: LogRoute.CHANNEL_LOCK });
      return;
    }
    if (entry.kind === ChannelTimerKind.SLOWMODE && typeof channel.setRateLimitPerUser === "function") {
      const seconds = Math.max(0, Number(entry.restore) || 0);
      await channel.setRateLimitPerUser(seconds, "Timed slowmode ended");
      await modLog.post(guild, () => ({
        embed: buildActionLogEmbed({
          moderator: botAsModerator(),
          summary: seconds
            ? `⏱️ **Slowmode set back to ${formatDuration(seconds * 1000)}** · <#${channel.id}>`
            : `⏱️ **Slowmode turned off automatically** · <#${channel.id}>`,
          lines: entry.moderatorId ? [`Set by <@${entry.moderatorId}>`] : [],
          color: 0x95a5a6,
        }),
      }), { route: LogRoute.SLOWMODE });
    }
  }

  // Runs every timer that has ended. Never runs twice at once.
  async function sweep() {
    if (running) {
      return;
    }
    running = true;
    try {
      for (const entry of store.due(now()).filter((row) => servesGuild(row.guildId))) {
        // Cleared first, so a crash can't loop on it.
        store.clear(entry.channelId, entry.kind);
        await run(entry).catch((error) =>
          logger.warn("Couldn't undo a timed channel change", { guildId: entry.guildId, channelId: entry.channelId, kind: entry.kind, error }),
        );
      }
    } finally {
      running = false;
    }
  }

  return {
    sweep,
    start() {
      if (timer) {
        return;
      }
      const tick = () => sweep().catch((error) => logger.error("Checking timed channel changes crashed", { error }));
      tick();
      timer = setInterval(tick, intervalMs);
      timer.unref?.();
    },
    stop() {
      clearInterval(timer);
      timer = undefined;
    },
  };
}

// "until <t:…:t> (<t:…:R>)" in the member's language, for replies.
export function untilText(language, dueAt) {
  const seconds = Math.floor(dueAt / 1000);
  return translate(language, "channelTimerUntil", { time: `<t:${seconds}:t>`, relative: `<t:${seconds}:R>` });
}
