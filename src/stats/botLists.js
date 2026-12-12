// Tells bot lists how many servers the bot is in, so its listing shows a
// current number (lists rank and badge bots by it).
//
//   top.gg              TOPGG_TOKEN, a project token from the listing's
//                       Integrations & API settings:
//                       PATCH /api/v1/projects/@me/metrics { server_count, shard_count }
//   discordbotlist.com  DBL_TOKEN, the listing's API token (Generate Token):
//                       POST /api/v1/bots/<bot ID>/stats { guilds }
//                       POST /api/v1/bots/<bot ID>/commands [the slash commands]
//
// discordbotlist.com also shows the bot's slash commands on its listing. They
// are sent once each time the bot starts (so the listing follows the code),
// in the form Discord takes them, and tried again with the next count if
// that failed. Its documentation gives the token both bare and with "Bot " in
// front: the bare one is tried first, and whichever it accepts is kept.
//
// A list without its token is sent nothing. Only the count leaves the bot: no
// server names, IDs or members.
//
// The count is sent when the bot starts and then every POST_EVERY_MS, and
// only when it changed or the last one is older than REPEAT_AFTER_MS (so a
// listing never goes stale). A failure is logged and tried again next time;
// one list being down doesn't hold up the other.

const TOPGG_METRICS = "https://top.gg/api/v1/projects/@me/metrics";
const DBL_API = "https://discordbotlist.com/api/v1";
export const POST_EVERY_MS = 30 * 60 * 1000;
export const REPEAT_AFTER_MS = 6 * 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;
const SNOWFLAKE = /^\d{17,20}$/;

// TOPGG_TOKEN from .env, or null. A v1 token; "Bearer " in front is fine.
export function topggToken(env = process.env) {
  const token = env.TOPGG_TOKEN?.trim().replace(/^Bearer\s+/i, "");
  return token || null;
}

// DBL_TOKEN from .env, or null. Sent as it is, with nothing in front.
export function dblToken(env = process.env) {
  const token = env.DBL_TOKEN?.trim();
  return token || null;
}

// Each list's request for the counts, or null when it can't be made yet.
const LISTS = [
  {
    name: "top.gg",
    request: ({ servers, shards }) => ({ url: TOPGG_METRICS, method: "PATCH", body: { server_count: servers, shard_count: Math.max(1, shards) } }),
    auth: [(token) => `Bearer ${token}`],
  },
  {
    name: "discordbotlist.com",
    // Its address carries the bot's own ID, known once the bot is logged in.
    request: ({ servers, botId }) => (SNOWFLAKE.test(String(botId ?? "")) ? { url: `${DBL_API}/bots/${botId}/stats`, method: "POST", body: { guilds: servers } } : null),
    // Ways it may want its token, first one first.
    auth: [(token) => token, (token) => `Bot ${token}`],
    commands: ({ commands, botId }) => (SNOWFLAKE.test(String(botId ?? "")) ? { url: `${DBL_API}/bots/${botId}/commands`, method: "POST", body: commands } : null),
  },
];

// Sends one request, with the list's token the way it last worked. A 401 or
// 403 moves on to the next way, if the list has one. Returns the response.
async function call(list, request, fetch) {
  const ways = list.auth;
  let response;
  for (let tries = 0; tries < ways.length; tries += 1) {
    const headers = { Authorization: ways[list.way](list.token), "Content-Type": "application/json" };
    response = await fetch(request.url, { method: request.method, headers, body: JSON.stringify(request.body), signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.ok || ![401, 403].includes(response.status) || ways.length === 1) {
      break;
    }
    list.way = (list.way + 1) % ways.length;
  }
  return response;
}

// Options: token (top.gg), dblToken (discordbotlist.com), fetch, now (tests)
export function createBotListPoster({ token = null, dblToken: dbl = null, logger, fetch = globalThis.fetch, now = Date.now }) {
  const lists = LISTS.map((list, index) => ({ ...list, token: [token, dbl][index], last: null, way: 0, commandsSent: false })).filter((list) => list.token);

  async function send(list, { servers, shards, botId }) {
    if (list.last && list.last.servers === servers && now() - list.last.at < REPEAT_AFTER_MS) {
      return false;
    }
    const request = list.request({ servers, shards, botId });
    if (!request) {
      return false;
    }
    try {
      const response = await call(list, request, fetch);
      if (!response.ok) {
        logger.warn("A bot list refused the server count", { list: list.name, status: response.status });
        return false;
      }
      list.last = { servers, at: now() };
      return true;
    } catch (error) {
      logger.warn("Couldn't send the server count to a bot list", { list: list.name, error });
      return false;
    }
  }

  // Sends the counts to each list they're worth sending to. `botId`: the
  // bot's Discord ID. Returns whether a request went out and worked.
  async function post({ servers, shards = 1, botId = null }) {
    if (!Number.isInteger(servers) || servers < 0) {
      return false;
    }
    const sent = await Promise.all(lists.map((list) => send(list, { servers, shards, botId })));
    return sent.includes(true);
  }

  // Sends the slash commands to each list that shows them and hasn't had
  // them yet. `commands`: as registered with Discord. Returns whether a
  // request went out and worked.
  async function postCommands({ commands, botId = null }) {
    if (!Array.isArray(commands) || !commands.length) {
      return false;
    }
    const sent = await Promise.all(
      lists.map(async (list) => {
        const request = list.commandsSent ? null : list.commands?.({ commands, botId });
        if (!request) {
          return false;
        }
        try {
          const response = await call(list, request, fetch);
          if (!response.ok) {
            logger.warn("A bot list refused the command list", { list: list.name, status: response.status });
            return false;
          }
          list.commandsSent = true;
          logger.info("Sent the command list to a bot list", { list: list.name, commands: commands.length });
          return true;
        } catch (error) {
          logger.warn("Couldn't send the command list to a bot list", { list: list.name, error });
          return false;
        }
      }),
    );
    return sent.includes(true);
  }

  let timer = null;
  return {
    enabled: lists.length > 0,
    post,
    postCommands,
    // `counts()` → { servers, shards, botId } as they are now. `commands`:
    // the slash commands for lists that show them.
    start(counts, { commands = [] } = {}) {
      clearInterval(timer);
      if (!lists.length) {
        return;
      }
      const run = async () => {
        const now = counts();
        await post(now).catch(() => {});
        await postCommands({ commands, botId: now.botId }).catch(() => {});
      };
      timer = setInterval(run, POST_EVERY_MS);
      timer.unref();
      run();
    },
    stop: () => clearInterval(timer),
  };
}
