// The dashboard's Custom bot routes (Pro): a server's owner sets up the
// server's own bot with its token, sees whether it is running, pauses it or
// removes it. See customBots/customBotStore.js for how the bots run.
//
// Registered by buildDashboard (../app.js).

import { InvalidBotToken, checkBotToken } from "../../customBots/discordCheck.js";
import { INVITE_PERMISSIONS } from "../../guilds/invite.js";
import { customBotAllowed } from "../../plans/plans.js";
import { apiMessage } from "../apiMessages.js";

// The invite link for a server's own bot, for that server only.
export const customInviteLink = (appId, guildId) =>
  `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(appId)}&scope=bot+applications.commands&permissions=${INVITE_PERMISSIONS}&guild_id=${encodeURIComponent(guildId)}&disable_guild_select=true`;

const avatarUrl = (bot) => (bot.avatar ? `https://cdn.discordapp.com/avatars/${bot.botUserId}/${bot.avatar}.png?size=128` : null);

// Options: discord, customBots (CustomBotStore), config (clientId), requireGuild,
// logAction, logger; checkToken replaces the Discord check in tests.
export function registerCustomBotRoutes(app, { discord, customBots, config, requireGuild, logAction, logger, checkToken = checkBotToken }) {
  const state = (guildId, isOwner) => {
    const bot = customBots.get(guildId);
    return {
      available: customBots.available,
      // Whether the server may run its own bot (custom branding).
      pro: customBotAllowed(guildId, bot),
      isOwner,
      bot: bot && {
        appId: bot.appId,
        botUserId: bot.botUserId,
        name: bot.name,
        avatarUrl: avatarUrl(bot),
        enabled: bot.enabled,
        live: customBots.isLive(bot),
        inGuild: bot.inGuild,
        heartbeatAt: bot.heartbeatAt,
        lastError: bot.lastError,
        createdAt: bot.createdAt,
        inviteUrl: customInviteLink(bot.appId, guildId),
      },
    };
  };

  // The server's owner only: a bot token runs everything in the server.
  async function ownerAccess(request, reply) {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return undefined;
    }
    const guild = await discord.guild(access.guildId);
    if (guild?.owner_id !== access.session.userId) {
      reply.code(403).send({ error: "owner-only", ...apiMessage("ownerOnly") });
      return undefined;
    }
    return access;
  }

  app.get("/api/guilds/:id/custom-bot", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const guild = await discord.guild(access.guildId);
    return state(access.guildId, guild?.owner_id === access.session.userId);
  });

  // { token }: sets up (or replaces) the server's bot.
  app.put("/api/guilds/:id/custom-bot", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request, reply) => {
    const access = await ownerAccess(request, reply);
    if (!access) {
      return reply;
    }
    const { guildId, session } = access;
    if (!customBots.available) {
      return reply.code(503).send({ error: "custom-bots-off", ...apiMessage("customBotsOff") });
    }
    if (!customBotAllowed(guildId, customBots.get(guildId))) {
      return reply.code(403).send({ error: "pro-only", ...apiMessage("brandingOnly") });
    }
    const token = typeof request.body?.token === "string" ? request.body.token.trim() : "";
    let checked;
    try {
      checked = await checkToken(token);
    } catch (error) {
      if (error instanceof InvalidBotToken) {
        return reply.code(400).send({ error: "invalid-token", message: error.message });
      }
      throw error;
    }
    if (checked.appId === config.clientId) {
      return reply.code(400).send({ error: "invalid-token", ...apiMessage("customBotIsRabble") });
    }
    const elsewhere = customBots.guildOfApp(checked.appId);
    if (elsewhere && elsewhere !== guildId) {
      return reply.code(409).send({ error: "bot-in-use", ...apiMessage("customBotInUse") });
    }
    const before = customBots.get(guildId);
    customBots.save(guildId, { ownerId: session.userId, appId: checked.appId, botUserId: checked.botUserId, name: checked.name, avatar: checked.avatar, token });
    logger.info("Custom bot saved", { guildId, appId: checked.appId, userId: session.userId });
    await logAction(guildId, session, before ? "**Custom bot token replaced**" : "**Custom bot set up**", [`Bot: ${checked.name} (${checked.botUserId})`]);
    return { ...state(guildId, true), missingIntents: checked.missingIntents };
  });

  // { enabled }: pauses the bot (Rabble looks after the server again) or starts it.
  app.patch("/api/guilds/:id/custom-bot", async (request, reply) => {
    const access = await ownerAccess(request, reply);
    if (!access) {
      return reply;
    }
    const { guildId, session } = access;
    const enabled = request.body?.enabled;
    if (typeof enabled !== "boolean") {
      return reply.code(400).send({ error: "invalid", ...apiMessage("customBotEnabled") });
    }
    const bot = customBots.get(guildId);
    if (!bot) {
      return reply.code(404).send({ error: "not-found", ...apiMessage("customBotNone") });
    }
    if (enabled && !customBotAllowed(guildId, bot)) {
      return reply.code(403).send({ error: "pro-only", ...apiMessage("brandingOnly") });
    }
    if (bot.enabled !== enabled) {
      customBots.setEnabled(guildId, enabled);
      await logAction(guildId, session, enabled ? "**Custom bot started**" : "**Custom bot paused**", [`Bot: ${bot.name}`]);
    }
    return state(guildId, true);
  });

  // Forgets the bot and its token. The bot itself stays in the server until
  // someone removes it there.
  app.delete("/api/guilds/:id/custom-bot", async (request, reply) => {
    const access = await ownerAccess(request, reply);
    if (!access) {
      return reply;
    }
    const { guildId, session } = access;
    const bot = customBots.get(guildId);
    if (bot && customBots.remove(guildId)) {
      await logAction(guildId, session, "**Custom bot removed**", [`Bot: ${bot.name}`]);
    }
    return state(guildId, true);
  });
}
