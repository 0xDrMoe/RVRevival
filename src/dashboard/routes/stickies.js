// The dashboard's Sticky messages routes. Saving posts the sticky right away;
// the bot keeps it at the bottom of its channel after that (sticky/).
//
// Registered by buildDashboard (../app.js).

import { MAX_STICKIES, MAX_STICKY_LENGTH } from "../../sticky/stickyStore.js";
import { apiMessage } from "../apiMessages.js";

// Options: discord, stickies (StickyStore), and from buildDashboard requireGuild,
// logAction, POSTABLE (the channel types a message can go to) and
// discordRefused (reply, error), which answers for a request Discord refused.
export function registerStickyRoutes(app, { discord, stickies, requireGuild, logAction, POSTABLE, discordRefused }) {
  const stickyJson = (sticky) => ({ channelId: sticky.channelId, content: sticky.content, createdBy: sticky.createdBy, updatedAt: sticky.updatedAt, posted: Boolean(sticky.messageId) });

  app.get("/api/guilds/:id/stickies", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    return { stickies: stickies.list(access.guildId).map(stickyJson), max: MAX_STICKIES, maxLength: MAX_STICKY_LENGTH };
  });

  app.put("/api/guilds/:id/stickies/:channelId", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const { guildId, session } = access;
    const { channelId } = request.params;
    const content = typeof request.body?.content === "string" ? request.body.content.trim() : "";
    if (!content || content.length > MAX_STICKY_LENGTH) {
      return reply.code(400).send({ error: "bad-content", ...apiMessage("stickyLength", { max: MAX_STICKY_LENGTH }) });
    }
    const channels = await discord.channels(guildId);
    if (!channels.some((channel) => channel.id === channelId && POSTABLE.has(channel.type))) {
      return reply.code(400).send({ error: "bad-channel", ...apiMessage("pickTextChannel") });
    }
    const existing = stickies.get(channelId);
    if (existing && existing.guildId !== guildId) {
      return reply.code(400).send({ error: "bad-channel", ...apiMessage("pickTextChannel") });
    }
    if (!existing && stickies.count(guildId) >= MAX_STICKIES) {
      return reply.code(409).send({ error: "stickies-full", ...apiMessage("stickiesFull", { max: MAX_STICKIES }) });
    }
    let posted;
    try {
      posted = await discord.postMessage(channelId, { content });
    } catch (error) {
      return discordRefused(reply, error);
    }
    if (existing?.messageId) {
      await discord.deleteMessage(channelId, existing.messageId).catch(() => {});
    }
    const sticky = stickies.set({ channelId, guildId, content, messageId: posted.id, createdBy: session.userId });
    await logAction(guildId, session, `**Sticky message ${existing ? "changed" : "added"}** in <#${channelId}>`, [content.replace(/\s+/g, " ").slice(0, 200)]);
    return { sticky: stickyJson(sticky) };
  });

  app.delete("/api/guilds/:id/stickies/:channelId", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const sticky = stickies.get(request.params.channelId);
    if (!sticky || sticky.guildId !== access.guildId) {
      return reply.code(404).send({ error: "not-found" });
    }
    stickies.delete(sticky.channelId);
    if (sticky.messageId) {
      await discord.deleteMessage(sticky.channelId, sticky.messageId).catch(() => {});
    }
    await logAction(access.guildId, access.session, `**Sticky message removed** from <#${sticky.channelId}>`, []);
    return { ok: true };
  });
}
