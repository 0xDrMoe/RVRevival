// The dashboard talks to Discord with Rabble's token. In a server whose own
// custom bot is running (customBotStore.js), it uses that bot's token instead,
// so panels and messages the dashboard posts come from the server's bot, and
// everything keeps working after the server removed Rabble.
//
// Wraps the dashboard's Discord API (discordApi.js): calls about one server
// (guild ID first) or one channel (channel ID first) go to that server's bot
// when it is live; everything else (logging in, Rabble's own profile, DMs,
// the Developer section) stays with Rabble.

// Methods whose first argument is a server ID.
const BY_GUILD = new Set([
  "guild",
  "channels",
  "member",
  "ban",
  "searchMembers",
  "memberList",
  "unban",
  "createRole",
  "editRole",
  "deleteRole",
  "setRolePositions",
  "deleteChannel",
  "createPrivateChannel",
  "botMember",
  "botMemberKept",
  "botInviter",
  "editBotProfile",
  "setIncidentActions",
  "settleGuild",
]);
// Methods whose first argument is a channel (or thread) ID.
const BY_CHANNEL = new Set(["postMessage", "editMessage", "deleteMessage", "message", "createInvite"]);
// How long the list of live custom bots is reused.
const LIVE_CACHE_MS = 15_000;

// `store`: the CustomBotStore; `create(token)` → a Discord API for that bot.
export function routeDiscordByGuild(main, { store, create, logger, now = Date.now }) {
  if (!store?.available) {
    return main;
  }
  const apis = new Map(); // guildId → { updatedAt, api }
  let live = { at: -Infinity, ids: new Set() };

  const liveIds = () => {
    if (now() - live.at > LIVE_CACHE_MS) {
      try {
        live = { at: now(), ids: store.liveGuildIds() };
      } catch (error) {
        logger?.warn?.("Couldn't read which servers run their own bot", { error });
        live = { at: now(), ids: new Set() };
      }
    }
    return live.ids;
  };

  // The custom bot's API for a server, or null to use Rabble's.
  function apiFor(guildId) {
    if (!guildId || !liveIds().has(String(guildId))) {
      return null;
    }
    const bot = store.get(guildId);
    if (!bot) {
      return null;
    }
    const kept = apis.get(bot.guildId);
    if (kept?.updatedAt === bot.updatedAt) {
      return kept.api;
    }
    try {
      const api = create(store.token(bot.guildId));
      apis.set(bot.guildId, { updatedAt: bot.updatedAt, api });
      return api;
    } catch (error) {
      logger?.warn?.("Couldn't use a server's custom bot; using Rabble", { guildId, error });
      return null;
    }
  }

  // The live custom bot that can see a channel, or null.
  async function apiForChannel(channelId) {
    for (const guildId of liveIds()) {
      const api = apiFor(guildId);
      const channels = api ? await api.channels(guildId).catch(() => []) : [];
      if (channels.some((channel) => channel.id === channelId)) {
        return api;
      }
    }
    return null;
  }

  const routed = { ...main };
  for (const name of BY_GUILD) {
    if (typeof main[name] === "function") {
      routed[name] = (guildId, ...rest) => (apiFor(guildId) ?? main)[name](guildId, ...rest);
    }
  }
  for (const name of BY_CHANNEL) {
    if (typeof main[name] === "function") {
      routed[name] = async (channelId, ...rest) => ((await apiForChannel(channelId)) ?? main)[name](channelId, ...rest);
    }
  }
  // A server with its own bot running counts as having the bot.
  routed.botGuildIds = async () => new Set([...(await main.botGuildIds()), ...liveIds()]);
  // The client ID the server's commands and invite links belong to.
  routed.clientIdFor = (guildId) => (liveIds().has(String(guildId)) ? (store.get(guildId)?.appId ?? main.clientId) : main.clientId);
  return routed;
}
