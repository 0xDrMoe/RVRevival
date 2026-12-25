// The dashboard's Scheduled messages routes: list, add and delete the messages
// the bot posts at a set time, once or on repeat (scheduled/scheduler.js).
//
// Registered by buildDashboard (../app.js).

import { MAX_DELAY_MS, MAX_INTERVAL_MS, MAX_SCHEDULED_LENGTH, minIntervalFor } from "../../scheduled/scheduler.js";
import { limitOf, limitPlanOf, planOf } from "../../plans/plans.js";
import { apiMessage, planLimitMessage } from "../apiMessages.js";

const SCHEDULE_CHANNELS = [0, 5]; // text, announcement

// Options: discord, scheduledMessages (ScheduledMessageStore), and from buildDashboard
// requireGuild, caseNumber (a positive whole number from :number, or replies 400),
// peopleNames, logAction and canMentionEveryone (guild, userId).
export function registerScheduledRoutes(app, { discord, scheduledMessages, requireGuild, caseNumber, peopleNames, logAction, canMentionEveryone }) {
  const scheduledJson = (message, names = {}) => ({
    id: message.id,
    channelId: message.channelId,
    content: message.content,
    nextAt: message.nextAt,
    intervalMs: message.intervalMs,
    allowMentions: message.allowMentions,
    createdBy: message.createdBy,
    createdByName: names[message.createdBy] ?? null,
    createdAt: message.createdAt,
  });

  app.get("/api/guilds/:id/scheduled", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const messages = scheduledMessages.list(access.guildId);
    const names = await peopleNames(access.guildId, messages.map((message) => message.createdBy));
    return { messages: messages.map((message) => scheduledJson(message, names)), max: limitOf(access.guildId, "scheduledMessages") };
  });

  app.post("/api/guilds/:id/scheduled", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const { guildId, session } = access;
    const body = request.body ?? {};
    const refuse = (name, values) => reply.code(400).send({ error: "invalid-scheduled", ...apiMessage(name, values) });
    const [guild, channels] = await Promise.all([discord.guild(guildId), discord.channels(guildId)]);
    if (!channels.some((channel) => channel.id === body.channelId && SCHEDULE_CHANNELS.includes(channel.type))) {
      return refuse("pickServerTextChannel");
    }
    const content = typeof body.content === "string" ? body.content.replace(/\r\n?/g, "\n").trim() : "";
    if (!content || content.length > MAX_SCHEDULED_LENGTH) {
      return refuse("scheduledLength", { max: MAX_SCHEDULED_LENGTH });
    }
    const now = Date.now();
    if (!Number.isSafeInteger(body.at) || body.at <= now || body.at > now + MAX_DELAY_MS) {
      return refuse("scheduledTime");
    }
    const intervalMs = body.intervalMs ?? null;
    if (intervalMs !== null && (!Number.isSafeInteger(intervalMs) || intervalMs < minIntervalFor(guildId) || intervalMs > MAX_INTERVAL_MS)) {
      return refuse("scheduledRepeat");
    }
    if (scheduledMessages.count(guildId) >= limitOf(guildId, "scheduledMessages")) {
      return reply.code(400).send({ error: "invalid-scheduled", ...planLimitMessage(limitPlanOf(guildId), "scheduledMessages") });
    }
    const saved = scheduledMessages.add({
      guildId,
      channelId: body.channelId,
      content,
      nextAt: body.at,
      intervalMs,
      allowMentions: await canMentionEveryone(guild, session.userId),
      createdBy: session.userId,
      createdAt: now,
    });
    await logAction(guildId, session, `**Scheduled message #${saved.id} added** for <#${saved.channelId}>`, [
      `First post: <t:${Math.floor(saved.nextAt / 1000)}:f>${intervalMs ? ` · repeats every ${Math.round(intervalMs / 3_600_000)}h` : ""}`,
    ]);
    return { message: scheduledJson(saved) };
  });

  app.delete("/api/guilds/:id/scheduled/:number", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    const number = access && caseNumber(request, reply);
    if (!number) {
      return reply;
    }
    if (!scheduledMessages.deleteInGuild(access.guildId, number)) {
      return reply.code(404).send({ error: "not-found" });
    }
    await logAction(access.guildId, access.session, `**Scheduled message #${number} deleted**`);
    return { ok: true };
  });
}
