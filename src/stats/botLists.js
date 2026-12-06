// Tells bot lists how many servers the bot is in, so its listing shows a
// current number (lists rank and badge bots by it).
//
// Today that is top.gg (TOPGG_TOKEN, a project token from the listing's
// Integrations & API settings): PATCH /api/v1/projects/@me/metrics with
// { server_count, shard_count }. Without the token nothing is sent. Only the
// count leaves the bot: no server names, IDs or members.
//
// The count is sent when the bot starts and then every POST_EVERY_MS, and
// only when it changed or the last one is older than REPEAT_AFTER_MS (so a
// listing never goes stale). A failure is logged and tried again next time.

const TOPGG_METRICS = "https://top.gg/api/v1/projects/@me/metrics";
export const POST_EVERY_MS = 30 * 60 * 1000;
export const REPEAT_AFTER_MS = 6 * 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;

// TOPGG_TOKEN from .env, or null. A v1 token; "Bearer " in front is fine.
export function topggToken(env = process.env) {
  const token = env.TOPGG_TOKEN?.trim().replace(/^Bearer\s+/i, "");
  return token || null;
}

// Options: fetch, now (tests)
export function createBotListPoster({ token, logger, fetch = globalThis.fetch, now = Date.now }) {
  let last = null;

  // Sends the counts if they're worth sending. Returns whether a request went out and worked.
  async function post({ servers, shards = 1 }) {
    if (!token || !Number.isInteger(servers) || servers < 0) {
      return false;
    }
    if (last && last.servers === servers && now() - last.at < REPEAT_AFTER_MS) {
      return false;
    }
    try {
      const response = await fetch(TOPGG_METRICS, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ server_count: servers, shard_count: Math.max(1, shards) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) {
        logger.warn("A bot list refused the server count", { list: "top.gg", status: response.status });
        return false;
      }
      last = { servers, at: now() };
      return true;
    } catch (error) {
      logger.warn("Couldn't send the server count to a bot list", { list: "top.gg", error });
      return false;
    }
  }

  let timer = null;
  return {
    enabled: Boolean(token),
    post,
    // `counts()` → { servers, shards } as they are now.
    start(counts) {
      clearInterval(timer);
      if (!token) {
        return;
      }
      const run = () => post(counts()).catch(() => {});
      timer = setInterval(run, POST_EVERY_MS);
      timer.unref();
      run();
    },
    stop: () => clearInterval(timer),
  };
}
