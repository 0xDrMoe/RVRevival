// Ends polls (/poll) when their time is up. The bot checks every 15 seconds;
// polls that ran out while it was offline are ended as soon as it's back.
// Also forgets polls that ended more than 30 days ago.

import { endPoll, KEEP_ENDED_MS } from "./polls.js";
import { servesGuild } from "../guilds/guildScope.js";

// Options:
//   client, store (PollStore), logger, forcedLanguage
export function createPollScheduler({ client, store, logger, forcedLanguage, intervalMs = 15_000, now = Date.now }) {
  let timer;
  let running = false;

  async function sweep() {
    if (running) {
      return;
    }
    running = true;
    try {
      for (const poll of store.due(now()).filter((row) => servesGuild(row.guildId))) {
        const guild = client.guilds.cache.get(poll.guildId);
        await endPoll({ poll, guild, store, logger, forcedLanguage, now }).catch((error) => {
          logger.error("Ending a poll crashed", { guildId: poll.guildId, poll: poll.id, error });
          // Closed quietly rather than retried every 15 seconds forever.
          store.markEnded(poll.id, now());
        });
      }
      store.deleteEndedBefore(now() - KEEP_ENDED_MS);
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
      const run = () => sweep().catch((error) => logger.error("Checking polls crashed", { error }));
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
