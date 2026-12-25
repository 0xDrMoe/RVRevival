// The dashboard's Events routes: the events on a server's calendars (list,
// add, change, delete), a preview of a calendar's picture, and asking the bot
// to draw the calendars again. The calendars themselves (channel, time zone,
// look) and the event manager roles are the Event calendars setting, saved
// with the page's Save bar.
//
// The bot owns the calendar messages and Discord's own events, so nothing is
// posted from here: a change asks the bot for a redraw (calendar_posts) or a
// Discord event update (discord_dirty), and the bot's scheduler does it
// within a few seconds (events/eventScheduler.js).
//
// Registered by buildDashboard (../app.js).

import { renderCalendar } from "../../events/calendarImage.js";
import { proProblem } from "../../events/calendars.js";
import { checkEvent, InvalidEvent } from "../../events/eventInput.js";
import { calendarsOf, findCalendar, lookFor, normalizeLook } from "../../events/options.js";
import { monthsBetween, occurrencesBetween, monthRange, parseMonthKey, partsIn } from "../../events/time.js";
import { limitOf, limitPlanOf, Plan, planOf } from "../../plans/plans.js";
import { apiMessage, planLimitMessage } from "../apiMessages.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const pad = (value) => String(value).padStart(2, "0");

// Options: events (EventStore), guildSettings, discord, logger, and from
// buildDashboard requireGuild, caseNumber and logAction.
export function registerEventRoutes(app, { events, guildSettings, discord, logger, requireGuild, caseNumber, logAction, now = Date.now }) {
  const previewLimit = { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } };

  const optionsOf = (guildId) => {
    guildSettings.reloadIfChanged?.();
    return calendarsOf(guildSettings, guildId);
  };

  function eventJson(event, calendar) {
    const local = partsIn(event.startsAt, calendar?.timeZone ?? "UTC");
    return {
      id: event.id,
      calendarId: event.calendarId,
      title: event.title,
      description: event.description,
      location: event.location,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      // As typed: the date and time in the calendar's time zone.
      date: `${String(local.year).padStart(4, "0")}-${pad(local.month)}-${pad(local.day)}`,
      time: `${pad(local.hour)}:${pad(local.minute)}`,
      durationMinutes: Math.round(event.durationMs / 60_000),
      repeat: event.repeat,
      capacity: event.capacity,
      remindMinutes: event.remindMinutes,
      pingRoleIds: event.pingRoleIds,
      discordSync: event.discordSync,
      counts: events.counts(event.id),
      createdBy: event.createdBy,
    };
  }

  // The fields of a request body, as events/eventInput.js reads them
  // (undefined = not sent, so an edit keeps what's saved).
  function typedFields(body) {
    const minutes = (value) => (value === undefined ? undefined : value === null ? null : Number.isFinite(value) ? Math.round(value) : Number.NaN);
    const duration = minutes(body.durationMinutes);
    return {
      title: body.title,
      date: body.date,
      time: body.time,
      durationMs: duration === undefined || duration === null ? undefined : duration * 60_000,
      description: body.description,
      location: body.location,
      remindMinutes: minutes(body.remindMinutes),
      pingRoleIds: body.pingRoleIds,
      repeat: body.repeat,
      capacity: body.capacity,
      discordSync: body.discordSync,
    };
  }

  const refuseEvent = (reply, error) => {
    if (!(error instanceof InvalidEvent)) {
      throw error;
    }
    const messages = {
      title: () => apiMessage("eventBad_title"),
      when: () => apiMessage("eventBad_when"),
      past: () => apiMessage("eventBad_past"),
      duration: () => apiMessage("eventBad_duration"),
      reminder: () => apiMessage("eventBad_reminder"),
      capacity: () => apiMessage("eventBad_capacity"),
      text: () => apiMessage("eventBad_text"),
      repeat: () => apiMessage("eventBad_repeat"),
      roles: () => apiMessage("eventBad_roles"),
    };
    return reply.code(400).send({ error: "invalid-event", ...(messages[error.code] ?? messages.title)() });
  };

  const whenLine = (event) => `Starts <t:${Math.floor(event.startsAt / 1000)}:F>${event.repeat === "none" ? "" : ` · repeats ${event.repeat}`}${event.capacity === null ? "" : ` · up to ${event.capacity} going`}`;

  app.get("/api/guilds/:id/events", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const { guildId } = access;
    const options = optionsOf(guildId);
    const at = now();
    return {
      events: events
        .list(guildId)
        .filter((event) => event.endsAt > at && findCalendar(options, event.calendarId))
        .map((event) => eventJson(event, findCalendar(options, event.calendarId))),
      upcoming: events.countUpcoming(guildId, at),
      max: limitOf(guildId, "calendarEvents"),
      maxCalendars: limitOf(guildId, "calendars"),
      pro: planOf(guildId) === Plan.PRO,
      posts: Object.fromEntries(events.posts(guildId).map((post) => [post.calendarId, { channelId: post.channelId, messageId: post.messageId }])),
    };
  });

  app.post("/api/guilds/:id/events", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const { guildId, session } = access;
    const body = request.body ?? {};
    const calendar = findCalendar(optionsOf(guildId), body.calendarId);
    if (!calendar) {
      return reply.code(400).send({ error: "invalid-event", ...apiMessage("eventNoCalendar") });
    }
    const guild = await discord.guild(guildId);
    let fields;
    try {
      fields = checkEvent(typedFields(body), { timeZone: calendar.timeZone, now: now(), isRole: (id) => id !== guildId && (guild?.roles ?? []).some((role) => role.id === id) });
    } catch (error) {
      return refuseEvent(reply, error);
    }
    if (proProblem(fields, null, guildId)) {
      return reply.code(403).send({ error: "pro-only", ...apiMessage("eventProOnly") });
    }
    if (events.countUpcoming(guildId, now()) >= limitOf(guildId, "calendarEvents")) {
      return reply.code(409).send({ error: "events-full", ...planLimitMessage(limitPlanOf(guildId), "calendarEvents") });
    }
    const event = events.create({ ...fields, guildId, calendarId: calendar.id, createdBy: session.userId, createdAt: now() });
    if (event.discordSync) {
      events.markDiscordDirty(event.id);
    }
    events.requestRefresh(guildId, calendar.id, now());
    await logAction(guildId, session, `**Event #${event.id} added** to the ${calendar.name} calendar`, [event.title, whenLine(event)]);
    return { event: eventJson(event, calendar) };
  });

  app.patch("/api/guilds/:id/events/:number", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    const id = access && caseNumber(request, reply);
    if (!id) {
      return reply;
    }
    const { guildId, session } = access;
    const body = request.body ?? {};
    const options = optionsOf(guildId);
    const before = events.get(id);
    const calendar = before && before.guildId === guildId ? findCalendar(options, before.calendarId) : null;
    if (!calendar) {
      return reply.code(404).send({ error: "not-found" });
    }
    const target = body.calendarId === undefined ? calendar : findCalendar(options, body.calendarId);
    if (!target) {
      return reply.code(400).send({ error: "invalid-event", ...apiMessage("eventNoCalendar") });
    }
    const guild = await discord.guild(guildId);
    let fields;
    try {
      fields = checkEvent(typedFields(body), { timeZone: target.timeZone, now: now(), before, isRole: (roleId) => roleId !== guildId && (guild?.roles ?? []).some((role) => role.id === roleId) });
    } catch (error) {
      return refuseEvent(reply, error);
    }
    if (proProblem(fields, before, guildId)) {
      return reply.code(403).send({ error: "pro-only", ...apiMessage("eventProOnly") });
    }
    const saved = events.update({ ...before, ...fields, calendarId: target.id }, now());
    events.fillSpots(saved);
    if (saved.discordSync || saved.discordEventId) {
      events.markDiscordDirty(saved.id);
    }
    for (const calendarId of new Set([calendar.id, target.id])) {
      events.requestRefresh(guildId, calendarId, now());
    }
    await logAction(guildId, session, `**Event #${saved.id} changed** on the ${target.name} calendar`, [saved.title, whenLine(saved)]);
    return { event: eventJson(saved, target) };
  });

  app.delete("/api/guilds/:id/events/:number", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    const id = access && caseNumber(request, reply);
    if (!id) {
      return reply;
    }
    const { guildId, session } = access;
    const event = events.get(id);
    if (!event || event.guildId !== guildId) {
      return reply.code(404).send({ error: "not-found" });
    }
    events.delete(event.id);
    if (event.discordEventId) {
      events.queueDiscordDelete(guildId, event.discordEventId);
    }
    events.requestRefresh(guildId, event.calendarId, now());
    await logAction(guildId, session, `**Event #${event.id} deleted**`, [event.title]);
    return { ok: true };
  });

  // Asks the bot to draw every calendar again (after the page saved a look,
  // a channel or a new calendar).
  app.post("/api/guilds/:id/calendars/refresh", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const options = optionsOf(access.guildId);
    for (const calendar of options.calendars) {
      events.requestRefresh(access.guildId, calendar.id, now());
    }
    return { ok: true, calendars: options.calendars.length };
  });

  // A calendar's picture for a month, as the bot would draw it. Look options
  // in the address (theme, accent, title, weekStart, clock) are tried on
  // without being saved, so the page can show a look before it's saved. The
  // calendar "new" is one that isn't saved yet.
  app.get("/api/guilds/:id/calendars/:calendarId/preview.png", previewLimit, async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const { guildId } = access;
    const query = request.query ?? {};
    const saved = findCalendar(optionsOf(guildId), request.params.calendarId);
    if (!saved && request.params.calendarId !== "new") {
      return reply.code(404).send({ error: "not-found" });
    }
    const timeZone = saved?.timeZone ?? "UTC";
    const tried = normalizeLook({
      ...(saved?.look ?? {}),
      ...Object.fromEntries(["theme", "accent", "title", "weekStart", "clock"].filter((key) => typeof query[key] === "string").map((key) => [key, query[key] === "" ? null : query[key]])),
    });
    // What isn't saved yet is shown as picked (a Pro look included, so people
    // can see it); what's saved is drawn as the bot draws it on this plan.
    const look = Object.keys(query).some((key) => key !== "month") ? tried : lookFor({ look: tried }, guildId);
    const at = now();
    const current = partsIn(at, timeZone);
    const wanted = parseMonthKey(query.month);
    const month = wanted && Math.abs(monthsBetween(current, wanted)) <= 12 ? wanted : { year: current.year, month: current.month };
    const range = monthRange(month, timeZone);
    const occurrences = saved
      ? events.list(guildId, saved.id).flatMap((event) => occurrencesBetween(event, range.start - 7 * DAY_MS, range.end + 7 * DAY_MS, timeZone).map((startsAt) => ({ eventId: event.id, title: event.title, startsAt })))
      : [];
    try {
      const png = await renderCalendar({ month, occurrences, look, name: typeof query.name === "string" && query.name.trim() ? query.name.trim().slice(0, 40) : (saved?.name ?? "Events"), timeZone, now: at });
      return reply.header("Cache-Control", "private, no-store").type("image/png").send(png);
    } catch (error) {
      logger.warn("Couldn't draw a calendar preview", { guildId, error });
      return reply.code(500).send({ error: "render-failed", ...apiMessage("renderFailed") });
    }
  });
}
