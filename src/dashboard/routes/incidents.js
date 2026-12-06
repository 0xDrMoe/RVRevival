// Incidents on the dashboard (stats/incidents.js): what the public /status
// page and the banner across the site read, what developers write, and the
// watcher that opens an incident by itself when the bot goes quiet.
//
//   GET    /api/public/incidents                  open incidents and the last 90 days (no login)
//   GET    /api/dev/incidents                     every incident, for the Developer page
//   POST   /api/dev/incidents                     { title, status, note, cause?, startedAt? } reports one
//   PATCH  /api/dev/incidents/:id                 { title?, cause?, startedAt? }
//   DELETE /api/dev/incidents/:id
//   POST   /api/dev/incidents/:id/updates         { status, note, cause?, at? } the next stage
//   PATCH  /api/dev/incidents/:id/updates/:update { note?, at? }
//   DELETE /api/dev/incidents/:id/updates/:update
//
// The /api/dev routes are for the bot's developers only; everyone else gets
// the same 404 as the rest of the Developer section. An incident can't be
// marked resolved until its cause is written: downtime is always explained.
//
// Registered by buildDashboard (../app.js).

import { HEARTBEAT_MS } from "../../stats/botStats.js";
import {
  INCIDENT_HISTORY_DAYS,
  INCIDENT_STATUSES,
  IncidentStatus,
  MAX_INCIDENT_TEXT,
  MAX_INCIDENT_TITLE,
  MAX_INCIDENT_UPDATES,
  needsCause,
  publicIncident,
  STABLE_MS,
} from "../../stats/incidents.js";
import { apiMessage } from "../apiMessages.js";
import { DevAction } from "../developer.js";

// The public list is worked out at most this often, however many pages ask.
const PUBLIC_MS = 15_000;
// Times a developer types can't be before this or in the future (a little slack for clocks).
const EARLIEST = Date.UTC(2020, 0, 1);
const CLOCK_SLACK_MS = 5 * 60 * 1000;

const refuse = (reply, error, name, values) => reply.code(400).send({ error, ...apiMessage(name, values) });

// Text from a request: trimmed, or undefined when it isn't given. `false` when it is too long.
function text(value, max) {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== "string") {
    return false;
  }
  const trimmed = value.trim();
  return trimmed.length > max ? false : trimmed;
}

// A time from a request (ms): undefined when it isn't given, `false` when it can't be right.
function time(value, now) {
  if (value === undefined || value === null) {
    return undefined;
  }
  return Number.isSafeInteger(value) && value >= EARLIEST && value <= now + CLOCK_SLACK_MS ? value : false;
}

// Options: incidents (IncidentStore), botStats, developers, devActions, and
// requireSession from buildDashboard. Returns { watch, stop }: `watch` runs the
// automatic check once (it also runs every minute until `stop`).
export function registerIncidentRoutes(app, { incidents, botStats, developers, devActions, requireSession, logger, now = () => Date.now() }) {
  let cached;
  const changed = () => {
    cached = undefined;
  };

  // Opens, moves on or resolves the incident of an outage, from the bot's heartbeats.
  const watch = () => {
    try {
      const at = now();
      const { online } = botStats.totals(at);
      const did = incidents.watch({ online, lastHeartbeat: botStats.lastHeartbeat(), now: at });
      if (did) {
        changed();
        logger?.info("Incident updated by itself", { what: did });
      }
      return did;
    } catch (error) {
      logger?.warn("Couldn't check for an outage", { error });
      return null;
    }
  };
  const timer = setInterval(watch, HEARTBEAT_MS);
  timer.unref();
  app.addHook("onClose", async () => clearInterval(timer));
  watch();

  app.get("/api/public/incidents", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async () => {
    const at = now();
    if (!cached || cached.expiresAt <= at) {
      cached = {
        value: {
          active: incidents.active().map(publicIncident),
          past: incidents.past({ now: at }).map(publicIncident),
          historyDays: INCIDENT_HISTORY_DAYS,
        },
        expiresAt: at + PUBLIC_MS,
      };
    }
    return cached.value;
  });

  // The session of a developer, or undefined after replying 401 or 404.
  async function requireDeveloper(request, reply) {
    const session = requireSession(request, reply);
    if (!session) {
      return undefined;
    }
    if (!(await developers.isDeveloper(session.userId))) {
      reply.code(404).send({ error: "not-found" });
      return undefined;
    }
    return session;
  }

  const note = (session, what, incident) =>
    devActions.record({ userId: session.userId, userName: session.username, action: DevAction.INCIDENT, details: { what, id: incident?.id ?? null, title: incident?.title ?? null, status: incident?.status ?? null } });
  const devJson = (incident) => ({ ...incident, needsCause: needsCause(incident) });
  const incidentId = (request) => (/^\d{1,12}$/.test(request.params.id) ? Number(request.params.id) : 0);
  const updateId = (request) => (/^\d{1,12}$/.test(request.params.update) ? Number(request.params.update) : 0);
  const notFound = (reply) => reply.code(404).send({ error: "not-found", ...apiMessage("incidentGone") });
  const writeLimit = { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };

  app.get("/api/dev/incidents", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (request, reply) => {
    if (!(await requireDeveloper(request, reply))) {
      return reply;
    }
    return {
      incidents: incidents.list().map(devJson),
      statuses: INCIDENT_STATUSES,
      stableMinutes: STABLE_MS / 60_000,
      max: { title: MAX_INCIDENT_TITLE, text: MAX_INCIDENT_TEXT, updates: MAX_INCIDENT_UPDATES },
    };
  });

  app.post("/api/dev/incidents", writeLimit, async (request, reply) => {
    const session = await requireDeveloper(request, reply);
    if (!session) {
      return reply;
    }
    const at = now();
    const body = request.body ?? {};
    const title = text(body.title, MAX_INCIDENT_TITLE);
    const words = text(body.note, MAX_INCIDENT_TEXT);
    const cause = text(body.cause, MAX_INCIDENT_TEXT);
    const startedAt = time(body.startedAt, at);
    const status = body.status ?? IncidentStatus.INVESTIGATING;
    if (!title) {
      return refuse(reply, "bad-title", "incidentTitle", { max: MAX_INCIDENT_TITLE });
    }
    if (!words) {
      return refuse(reply, "bad-note", "incidentNote", { max: MAX_INCIDENT_TEXT });
    }
    if (cause === false || startedAt === false || !INCIDENT_STATUSES.includes(status)) {
      return refuse(reply, "bad-incident", "incidentBad");
    }
    if (status === IncidentStatus.RESOLVED && !cause) {
      return refuse(reply, "cause-needed", "incidentCauseNeeded");
    }
    const incident = incidents.create({ title, cause: cause || null, status, note: words, startedAt, now: at });
    changed();
    note(session, "reported", incident);
    return reply.code(201).send({ incident: devJson(incident) });
  });

  app.patch("/api/dev/incidents/:id", writeLimit, async (request, reply) => {
    const session = await requireDeveloper(request, reply);
    if (!session) {
      return reply;
    }
    const at = now();
    const body = request.body ?? {};
    const existing = incidents.get(incidentId(request));
    if (!existing) {
      return notFound(reply);
    }
    const title = text(body.title, MAX_INCIDENT_TITLE);
    const cause = text(body.cause, MAX_INCIDENT_TEXT);
    const startedAt = time(body.startedAt, at);
    if (title === false || cause === false || startedAt === false) {
      return refuse(reply, "bad-incident", "incidentBad");
    }
    // A reported incident keeps a title; one the system opened may go without (the page names it).
    if (title === "" && !existing.auto) {
      return refuse(reply, "bad-title", "incidentTitle", { max: MAX_INCIDENT_TITLE });
    }
    if (cause === "" && existing.status === IncidentStatus.RESOLVED && existing.cause) {
      return refuse(reply, "cause-needed", "incidentCauseKept");
    }
    const incident = incidents.edit(existing.id, { title: title === "" ? null : title, cause: cause === "" ? null : cause, startedAt }, at);
    changed();
    note(session, "edited", incident);
    return { incident: devJson(incident) };
  });

  app.delete("/api/dev/incidents/:id", writeLimit, async (request, reply) => {
    const session = await requireDeveloper(request, reply);
    if (!session) {
      return reply;
    }
    const existing = incidents.get(incidentId(request));
    if (!existing || !incidents.remove(existing.id)) {
      return notFound(reply);
    }
    changed();
    note(session, "deleted", existing);
    return { ok: true };
  });

  app.post("/api/dev/incidents/:id/updates", writeLimit, async (request, reply) => {
    const session = await requireDeveloper(request, reply);
    if (!session) {
      return reply;
    }
    const at = now();
    const body = request.body ?? {};
    const existing = incidents.get(incidentId(request));
    if (!existing) {
      return notFound(reply);
    }
    const words = text(body.note, MAX_INCIDENT_TEXT);
    const cause = text(body.cause, MAX_INCIDENT_TEXT);
    const when = time(body.at, at);
    if (!INCIDENT_STATUSES.includes(body.status) || cause === false || when === false) {
      return refuse(reply, "bad-update", "incidentBad");
    }
    if (!words) {
      return refuse(reply, "bad-note", "incidentNote", { max: MAX_INCIDENT_TEXT });
    }
    if (existing.updates.length >= MAX_INCIDENT_UPDATES) {
      return reply.code(409).send({ error: "updates-full", ...apiMessage("incidentUpdatesFull", { max: MAX_INCIDENT_UPDATES }) });
    }
    if (body.status === IncidentStatus.RESOLVED && !cause && !existing.cause) {
      return refuse(reply, "cause-needed", "incidentCauseNeeded");
    }
    if (cause) {
      incidents.edit(existing.id, { cause }, at);
    }
    const incident = incidents.addUpdate(existing.id, { status: body.status, note: words, at: when, now: at });
    changed();
    note(session, "updated", incident);
    return reply.code(201).send({ incident: devJson(incident) });
  });

  app.patch("/api/dev/incidents/:id/updates/:update", writeLimit, async (request, reply) => {
    const session = await requireDeveloper(request, reply);
    if (!session) {
      return reply;
    }
    const at = now();
    const body = request.body ?? {};
    const existing = incidents.get(incidentId(request));
    const update = existing?.updates.find((entry) => entry.id === updateId(request));
    if (!update) {
      return notFound(reply);
    }
    const words = text(body.note, MAX_INCIDENT_TEXT);
    const when = time(body.at, at);
    if (words === false || when === false) {
      return refuse(reply, "bad-update", "incidentBad");
    }
    // A written update keeps some words; an automatic one may stay without.
    if (words === "" && !update.auto) {
      return refuse(reply, "bad-note", "incidentNote", { max: MAX_INCIDENT_TEXT });
    }
    const incident = incidents.editUpdate(existing.id, update.id, { note: words, at: when }, at);
    changed();
    note(session, "edited", incident);
    return { incident: devJson(incident) };
  });

  app.delete("/api/dev/incidents/:id/updates/:update", writeLimit, async (request, reply) => {
    const session = await requireDeveloper(request, reply);
    if (!session) {
      return reply;
    }
    const existing = incidents.get(incidentId(request));
    if (!existing?.updates.some((entry) => entry.id === updateId(request))) {
      return notFound(reply);
    }
    if (!incidents.removeUpdate(existing.id, updateId(request))) {
      return reply.code(409).send({ error: "last-update", ...apiMessage("incidentLastUpdate") });
    }
    const incident = incidents.get(existing.id);
    changed();
    note(session, "edited", incident);
    return { incident: devJson(incident) };
  });

  return { watch, stop: () => clearInterval(timer) };
}
