// Which servers this bot process looks after.
//
// Rabble runs as one process for every server, and servers with a custom bot
// (Pro, customBots/) each get their own process with that bot's token, all
// sharing data/bot.db. A server is looked after by exactly one of them: the
// custom bot's process while that bot is running and in the server, otherwise
// Rabble. Every process calls useGuildScope() at start; events from other
// servers are dropped (scopeClientEvents) and the schedulers skip their rows.
// Until then (tests, `npm run register`) every server is served.

// The "server" of things a person keeps outside any server that has the bot
// (reminders set in a DM, commands/remind.js). Never a real server ID. Rabble
// itself looks after it, and it is never cleaned up as a server the bot left.
export const PERSONAL_SCOPE = "0";

let serves = () => true;

// `test(guildId)` → whether this process looks after that server.
export function useGuildScope(test) {
  serves = typeof test === "function" ? test : () => true;
}

export function servesGuild(guildId) {
  if (!guildId) {
    return true;
  }
  try {
    return serves(String(guildId)) !== false;
  } catch {
    // When in doubt, keep working: missing a server is worse than a rare double.
    return true;
  }
}

// The server an event is about, from its arguments, or null (DMs, the
// client's own events).
export function guildIdOf(args) {
  for (const arg of args) {
    if (!arg || typeof arg !== "object") {
      continue;
    }
    const id =
      arg.guildId ??
      arg.guild?.id ??
      arg.message?.guildId ??
      arg.channel?.guildId ??
      // A Guild itself (guildCreate, guildUpdate, guildDelete, ...).
      (arg.constructor?.name === "Guild" ? arg.id : null);
    if (id) {
      return String(id);
    }
    // messageDeleteBulk: a Collection of messages, then the channel.
    if (typeof arg.first === "function") {
      const first = arg.first();
      if (first?.guildId) {
        return String(first.guildId);
      }
    }
  }
  return null;
}

// Events about the client itself, never about one server.
const CLIENT_EVENTS = new Set(["ready", "clientReady", "error", "warn", "debug", "invalidated", "cacheSweep", "shardReady", "shardResume", "shardDisconnect", "shardReconnecting", "shardError"]);

// Drops events from servers this process doesn't look after, before any
// listener sees them. `onDropped(event, args)` hears about each one (Rabble
// answers its own commands used in a server that runs its own bot). Returns
// the client.
export function scopeClientEvents(client, { onDropped = () => {} } = {}) {
  const emit = client.emit.bind(client);
  client.emit = (event, ...args) => {
    if (!CLIENT_EVENTS.has(event)) {
      const guildId = guildIdOf(args);
      if (guildId && !servesGuild(guildId)) {
        try {
          onDropped(event, args);
        } catch {
          // Never let a note about a dropped event break the client.
        }
        return false;
      }
    }
    return emit(event, ...args);
  };
  return client;
}

// The client's servers this process looks after.
export const servedGuilds = (client) => [...(client?.guilds?.cache?.values?.() ?? [])].filter((guild) => servesGuild(guild.id));
