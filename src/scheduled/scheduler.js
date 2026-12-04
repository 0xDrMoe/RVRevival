// Posts scheduled messages (/schedule) when they're due, checking every 15
// seconds. A repeating message is moved to its next time before it's posted,
// so a crash can't post it twice; runs missed while the bot was offline are
// skipped, not posted all at once. A one-off message is deleted first and
// isn't retried.
//
// A message whose channel is gone is deleted. One that can't be posted for
// another reason (missing permissions) keeps its schedule.

import { getDiscordErrorCode } from "../utils/discordErrors.js";
import { canPost } from "../utils/rateLimits.js";
import { ceilingFor, Plan } from "../dashboard/public/planLimits.js";
import { planOf } from "../plans/plans.js";
import { servesGuild } from "../guilds/guildScope.js";

export const MIN_INTERVAL_MS = 60 * 60 * 1000;
// Pro servers may repeat as often as every 15 minutes.
export const PRO_MIN_INTERVAL_MS = 15 * 60 * 1000;
export const MAX_INTERVAL_MS = 365 * 24 * 60 * 60 * 1000;

// The shortest repeat a server may pick: an hour, or 15 minutes on Pro.
export const minIntervalFor = (guildId) => (planOf(guildId) === Plan.PRO ? PRO_MIN_INTERVAL_MS : MIN_INTERVAL_MS);
export const MAX_DELAY_MS = 365 * 24 * 60 * 60 * 1000;
// The most any plan allows; each server's own limit is limitOf(guildId, "scheduledMessages") (plans/plans.js).
export const MAX_SCHEDULED = ceilingFor("scheduledMessages");
export const MAX_SCHEDULED_LENGTH = 2000;
const UNKNOWN_CHANNEL = 10003;

// The first run of a repeating message after `now`.
export function nextRun(nextAt, intervalMs, now) {
  if (nextAt > now) {
    return nextAt;
  }
  return nextAt + (Math.floor((now - nextAt) / intervalMs) + 1) * intervalMs;
}

// What may ping: everything when whoever scheduled it could mention everyone, otherwise nothing.
export const mentionsFor = (scheduled) => (scheduled.allowMentions ? { parse: ["users", "roles", "everyone"] } : { parse: [] });

// Options: client, store (ScheduledMessageStore), logger, intervalMs, now
export function createScheduledMessageScheduler({ client, store, logger, intervalMs = 15_000, now = Date.now }) {
  let timer;
  let running = false;

  async function post(scheduled) {
    const guild = client.guilds.cache.get(scheduled.guildId);
    if (!guild) {
      return;
    }
    const channel = guild.channels.cache.get(scheduled.channelId);
    if (!channel?.isTextBased?.()) {
      store.delete(scheduled.id);
      logger.info("Deleted a scheduled message whose channel is gone", { guildId: guild.id, id: scheduled.id });
      return;
    }
    // Asking anyway would only be refused, which Discord counts against the bot.
    if (!canPost(channel)) {
      logger.warn("Couldn't post a scheduled message; check the bot's permissions in that channel", { guildId: guild.id, channelId: channel.id, id: scheduled.id });
      return;
    }
    try {
      await channel.send({ content: scheduled.content.slice(0, 2000), allowedMentions: mentionsFor(scheduled) });
    } catch (error) {
      if (getDiscordErrorCode(error) === UNKNOWN_CHANNEL) {
        store.delete(scheduled.id);
        return;
      }
      logger.warn("Couldn't post a scheduled message; check the bot's permissions in that channel", {
        guildId: guild.id,
        channelId: channel.id,
        id: scheduled.id,
        error,
      });
    }
  }

  // Posts every message that is due. Never runs twice at once.
  async function sweep() {
    if (running) {
      return;
    }
    running = true;
    try {
      const at = now();
      for (const scheduled of store.due(at).filter((row) => servesGuild(row.guildId))) {
        if (scheduled.intervalMs) {
          store.reschedule(scheduled.id, nextRun(scheduled.nextAt, scheduled.intervalMs, at));
        } else {
          store.delete(scheduled.id);
        }
        await post(scheduled).catch((error) => logger.error("Posting a scheduled message crashed", { guildId: scheduled.guildId, error }));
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
      const run = () => sweep().catch((error) => logger.error("Checking scheduled messages crashed", { error }));
      run();
      timer = setInterval(run, intervalMs);
      timer.unref?.();
    },
    stop() {
      clearInterval(timer);
      timer = undefined;
    },
  };
}
