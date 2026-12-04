// Checks a bot token someone pastes on the Custom bot page, with Discord:
// whose bot it is, and whether the privileged intents Rabble's features use
// are turned on in the Developer Portal.

const API = "https://discord.com/api/v10";

// Application flags (discord.com/developers/docs/resources/application#application-object-application-flags).
const Flag = Object.freeze({
  GATEWAY_GUILD_MEMBERS: 1 << 14,
  GATEWAY_GUILD_MEMBERS_LIMITED: 1 << 15,
  GATEWAY_MESSAGE_CONTENT: 1 << 18,
  GATEWAY_MESSAGE_CONTENT_LIMITED: 1 << 19,
});

export class InvalidBotToken extends Error {
  name = "InvalidBotToken";
}

// Looks like a bot token: three dot-separated parts, no spaces, no "Bot ".
export function looksLikeBotToken(token) {
  return typeof token === "string" && token.length >= 50 && token.length <= 200 && !/\s/.test(token) && !token.startsWith("Bot ") && token.split(".").length === 3;
}

// { appId, botUserId, name, avatar, missingIntents: ["members" | "content"] }
// or throws InvalidBotToken.
export async function checkBotToken(token, { fetchImpl = globalThis.fetch } = {}) {
  if (!looksLikeBotToken(token)) {
    throw new InvalidBotToken("That doesn't look like a bot token. Copy it from the Developer Portal: your app, Bot, Reset Token.");
  }
  const get = async (path) => {
    let response;
    try {
      response = await fetchImpl(`${API}${path}`, { headers: { Authorization: `Bot ${token}` }, signal: AbortSignal.timeout(10_000) });
    } catch {
      throw new InvalidBotToken("Couldn't reach Discord to check the token. Try again in a moment.");
    }
    if (response.status === 401) {
      throw new InvalidBotToken("Discord refused that token. Reset it in the Developer Portal and paste the new one.");
    }
    if (!response.ok) {
      throw new InvalidBotToken(`Discord answered ${response.status} when checking the token. Try again in a moment.`);
    }
    return response.json();
  };
  const user = await get("/users/@me");
  if (!user?.bot) {
    throw new InvalidBotToken("That token isn't a bot's token.");
  }
  const application = await get("/applications/@me");
  const flags = Number(application?.flags ?? 0);
  const has = (...bits) => bits.some((bit) => (flags & bit) !== 0);
  const missingIntents = [
    ...(has(Flag.GATEWAY_GUILD_MEMBERS, Flag.GATEWAY_GUILD_MEMBERS_LIMITED) ? [] : ["members"]),
    ...(has(Flag.GATEWAY_MESSAGE_CONTENT, Flag.GATEWAY_MESSAGE_CONTENT_LIMITED) ? [] : ["content"]),
  ];
  return { appId: String(application.id), botUserId: String(user.id), name: String(user.username ?? "Bot"), avatar: user.avatar ?? null, missingIntents };
}
