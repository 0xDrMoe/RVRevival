import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDashboard } from "../src/dashboard/app.js";
import { CaseStore } from "../src/moderation/caseStore.js";
import { GuildSettings } from "../src/settings/guildSettings.js";
import { BotStatsStore, OFFLINE_AFTER_MS } from "../src/stats/botStats.js";
import { AutoUpdate, IncidentStatus, IncidentStore, INCIDENT_HISTORY_DAYS, needsCause, STABLE_MS } from "../src/stats/incidents.js";
import { closeDatabase, openDatabase, writeFirstIncident } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";

const MINUTE = 60_000;
const T0 = Date.UTC(2027, 0, 10, 12, 0);

describe("the incident store", () => {
  let db;
  let incidents;

  beforeEach(() => {
    db = openDatabase();
    incidents = new IncidentStore(db);
  });
  afterEach(() => closeDatabase(db));

  it("starts empty: a new database has no incidents", () => {
    expect(incidents.active()).toEqual([]);
    expect(incidents.past({ now: T0 })).toEqual([]);
  });

  it("keeps a reported incident's timeline in order and takes its stage from the latest update", () => {
    const made = incidents.create({ title: "Music is silent", note: "Looking at it.", now: T0 });
    expect(made).toMatchObject({ title: "Music is silent", status: IncidentStatus.INVESTIGATING, auto: false, startedAt: T0, resolvedAt: null });
    incidents.addUpdate(made.id, { status: IncidentStatus.IDENTIFIED, note: "A music source changed.", now: T0 + 5 * MINUTE });
    incidents.addUpdate(made.id, { status: IncidentStatus.FIXING, note: "Rolling out a fix.", now: T0 + 9 * MINUTE });
    incidents.addUpdate(made.id, { status: IncidentStatus.MONITORING, note: "Fix is out.", now: T0 + 12 * MINUTE });
    expect(incidents.active()).toHaveLength(1);
    incidents.edit(made.id, { cause: "A music source changed its address." }, T0 + 13 * MINUTE);
    const done = incidents.addUpdate(made.id, { status: IncidentStatus.RESOLVED, note: "All good.", now: T0 + 40 * MINUTE });
    expect(done.status).toBe(IncidentStatus.RESOLVED);
    expect(done.resolvedAt).toBe(T0 + 40 * MINUTE);
    expect(done.updates.map((update) => update.status)).toEqual(["investigating", "identified", "fixing", "monitoring", "resolved"]);
    expect(incidents.active()).toEqual([]);
    expect(incidents.past({ now: T0 + 41 * MINUTE }).map((incident) => incident.id)).toEqual([made.id]);
    // The public page forgets it after the history window.
    expect(incidents.past({ now: T0 + (INCIDENT_HISTORY_DAYS + 1) * 86_400_000 })).toEqual([]);
  });

  it("follows an edited or deleted update: the latest one left decides the stage", () => {
    const made = incidents.create({ title: "Slow commands", note: "On it.", now: T0 });
    const resolved = incidents.addUpdate(made.id, { status: IncidentStatus.RESOLVED, note: "Done.", now: T0 + MINUTE });
    const last = resolved.updates.at(-1);
    // Moved before the first update, the first one is the latest again.
    expect(incidents.editUpdate(made.id, last.id, { at: T0 - MINUTE }, T0 + 2 * MINUTE)).toMatchObject({ status: IncidentStatus.INVESTIGATING, resolvedAt: null });
    expect(incidents.removeUpdate(made.id, last.id)).toBe(true);
    // The last update stays.
    expect(incidents.removeUpdate(made.id, made.updates[0].id)).toBe(false);
    expect(incidents.remove(made.id)).toBe(true);
    expect(incidents.get(made.id)).toBeNull();
  });

  it("opens an incident by itself when the bot goes quiet, once per outage", () => {
    const lastHeartbeat = T0;
    expect(incidents.watch({ online: false, lastHeartbeat: undefined, now: T0 })).toBeNull();
    expect(incidents.watch({ online: false, lastHeartbeat, now: T0 + 4 * MINUTE })).toBe("opened");
    expect(incidents.watch({ online: false, lastHeartbeat, now: T0 + 5 * MINUTE })).toBeNull();
    const [open] = incidents.active();
    expect(open).toMatchObject({ title: null, auto: true, status: IncidentStatus.INVESTIGATING, startedAt: lastHeartbeat });
    expect(open.updates).toEqual([expect.objectContaining({ status: IncidentStatus.INVESTIGATING, auto: AutoUpdate.DETECTED, note: "", at: T0 + 4 * MINUTE })]);
    // Deleted by a developer while the bot is still down: it is not opened again.
    incidents.remove(open.id);
    incidents.create({ title: "x", note: "y", startedAt: lastHeartbeat, now: T0 + 6 * MINUTE });
    expect(incidents.watch({ online: false, lastHeartbeat, now: T0 + 7 * MINUTE })).toBeNull();
  });

  it("moves an outage to monitoring when the bot is back and resolves it once it has stayed up", () => {
    incidents.watch({ online: false, lastHeartbeat: T0, now: T0 + 4 * MINUTE });
    const { id } = incidents.active()[0];
    // A developer explains it while the bot is still down.
    incidents.addUpdate(id, { status: IncidentStatus.IDENTIFIED, note: "A bad update.", now: T0 + 10 * MINUTE });
    const back = T0 + 30 * MINUTE;
    expect(incidents.watch({ online: true, now: back })).toBe("back");
    expect(incidents.watch({ online: true, now: back + MINUTE })).toBeNull();
    expect(incidents.get(id)).toMatchObject({ status: IncidentStatus.MONITORING, backAt: back });
    expect(incidents.watch({ online: true, now: back + STABLE_MS - 1 })).toBeNull();
    expect(incidents.watch({ online: true, now: back + STABLE_MS })).toBe("resolved");
    const done = incidents.get(id);
    expect(done.resolvedAt).toBe(back + STABLE_MS);
    expect(done.updates.map((update) => [update.status, update.auto])).toEqual([
      ["investigating", "detected"],
      ["identified", null],
      ["monitoring", "back"],
      ["resolved", "stable"],
    ]);
    // Resolved by itself, so someone still has to say why.
    expect(needsCause(done)).toBe(true);
    expect(needsCause({ ...done, cause: "A bad update." })).toBe(false);
  });

  it("keeps one incident when the bot comes back and stops again", () => {
    incidents.watch({ online: false, lastHeartbeat: T0, now: T0 + 4 * MINUTE });
    incidents.watch({ online: true, now: T0 + 10 * MINUTE });
    expect(incidents.watch({ online: false, lastHeartbeat: T0 + 12 * MINUTE, now: T0 + 16 * MINUTE })).toBe("down-again");
    expect(incidents.active()).toHaveLength(1);
    expect(incidents.active()[0]).toMatchObject({ status: IncidentStatus.INVESTIGATING, backAt: null });
    expect(incidents.watch({ online: true, now: T0 + 20 * MINUTE })).toBe("back");
    // The half hour counts from the second return.
    expect(incidents.watch({ online: true, now: T0 + 10 * MINUTE + STABLE_MS })).toBeNull();
    expect(incidents.watch({ online: true, now: T0 + 20 * MINUTE + STABLE_MS })).toBe("resolved");
  });

  it("leaves a reported incident alone, and doesn't open a second one beside it", () => {
    const made = incidents.create({ title: "Bot is down for a move", note: "Moving servers.", now: T0 });
    expect(incidents.watch({ online: false, lastHeartbeat: T0, now: T0 + 5 * MINUTE })).toBeNull();
    expect(incidents.watch({ online: true, now: T0 + 3 * STABLE_MS })).toBeNull();
    expect(incidents.get(made.id).status).toBe(IncidentStatus.INVESTIGATING);
  });
});

describe("the first incident (6 December 2026)", () => {
  const BEGAN = Date.UTC(2026, 11, 6, 3, 0);
  let db;
  beforeEach(() => {
    db = openDatabase();
  });
  afterEach(() => closeDatabase(db));

  it("isn't written on a database that wasn't running then", () => {
    expect(writeFirstIncident(db, BEGAN + 86_400_000)).toBe(false);
    new BotStatsStore(db).started(BEGAN + 3_600_000);
    expect(writeFirstIncident(db, BEGAN + 86_400_000)).toBe(false);
    expect(new IncidentStore(db).list()).toEqual([]);
  });

  it("is written once where the bot was already counting uptime, ending when the bot came back", () => {
    const stats = new BotStatsStore(db);
    stats.started(BEGAN - 86_400_000);
    const back = BEGAN + 36 * MINUTE;
    stats.started(back);
    expect(writeFirstIncident(db, BEGAN + 86_400_000)).toBe(true);
    expect(writeFirstIncident(db, BEGAN + 86_400_000)).toBe(false);
    const [incident] = new IncidentStore(db).list();
    expect(incident).toMatchObject({ status: IncidentStatus.RESOLVED, startedAt: BEGAN, backAt: back, resolvedAt: back + 30 * MINUTE });
    expect(incident.cause).toMatch(/3\.4\.0/);
    expect(incident.updates.map((update) => update.status)).toEqual(["investigating", "identified", "fixing", "monitoring", "resolved"]);
    expect(incident.updates.every((update, index, all) => index === 0 || update.at >= all[index - 1].at)).toBe(true);
  });

  it("stays in monitoring when the half hour isn't up, for the watcher to finish", () => {
    const stats = new BotStatsStore(db);
    stats.started(BEGAN - 86_400_000);
    writeFirstIncident(db, BEGAN + 40 * MINUTE);
    const incidents = new IncidentStore(db);
    expect(incidents.active()[0]).toMatchObject({ status: IncidentStatus.MONITORING, backAt: BEGAN + 35 * MINUTE });
    expect(incidents.watch({ online: true, now: BEGAN + 66 * MINUTE })).toBe("resolved");
  });
});

describe("incidents on the dashboard", () => {
  const URL_ORIGIN = "https://dash.example.com";
  const DEV_ID = "300000000000000001";
  const config = {
    token: ["a".repeat(24), "b".repeat(6), "c".repeat(27)].join("."),
    clientId: "100000000000000001",
    clientSecret: "client-secret",
    url: URL_ORIGIN,
    port: 3080,
    sessionSecret: "x".repeat(40),
  };
  let db;
  let app;

  async function start(developerIds, database = openDatabase()) {
    db = database;
    const discord = {
      clientId: config.clientId,
      authorizeUrl: (state) => `https://discord.com/oauth2/authorize?state=${state}`,
      exchangeCode: vi.fn(async () => ({ accessToken: "token", expiresInSeconds: 604800 })),
      revokeToken: vi.fn(async () => {}),
      fetchUser: vi.fn(async () => ({ id: DEV_ID, username: "moe", global_name: "Moe", avatar: null })),
      fetchUserGuilds: vi.fn(async () => []),
      botGuildIds: vi.fn(async () => new Set()),
      botGuildList: vi.fn(async () => []),
      botReach: vi.fn(async () => ({ servers: 0, members: 0 })),
      application: vi.fn(async () => ({ owner: { id: "300000000000000050" } })),
    };
    app = await buildDashboard({ config: { ...config, developerIds }, db, discord, guildSettings: new GuildSettings(db), store: new CaseStore(db), logger: fakeLogger() });
  }

  afterEach(async () => {
    await app.close();
    closeDatabase(db);
  });

  async function login() {
    const begin = await app.inject({ method: "GET", url: "/auth/login" });
    const stateCookie = begin.cookies.find((cookie) => cookie.name === "rabble_oauth_state");
    const state = new URL(begin.headers.location).searchParams.get("state");
    const callback = await app.inject({ method: "GET", url: `/auth/callback?code=abc&state=${state}`, cookies: { rabble_oauth_state: stateCookie.value } });
    return { rabble_session: callback.cookies.find((cookie) => cookie.name === "rabble_session").value };
  }
  const send = (cookies, method, url, payload) => app.inject({ method, url, cookies, payload, headers: { origin: URL_ORIGIN } });
  const publicList = async () => (await app.inject({ method: "GET", url: "/api/public/incidents" })).json();

  it("shows the public list to anyone and hides the controls from everyone but developers", async () => {
    await start([]);
    expect(await publicList()).toEqual({ active: [], past: [], historyDays: INCIDENT_HISTORY_DAYS });
    const routes = [
      ["GET", "/api/dev/incidents"],
      ["POST", "/api/dev/incidents"],
      ["PATCH", "/api/dev/incidents/1"],
      ["DELETE", "/api/dev/incidents/1"],
      ["POST", "/api/dev/incidents/1/updates"],
      ["PATCH", "/api/dev/incidents/1/updates/1"],
      ["DELETE", "/api/dev/incidents/1/updates/1"],
    ];
    for (const [method, url] of routes) {
      expect((await send({}, method, url, {})).statusCode, url).toBe(401);
    }
    const cookies = await login();
    for (const [method, url] of routes) {
      expect((await send(cookies, method, url, {})).statusCode, url).toBe(404);
    }
    expect(new IncidentStore(db).list()).toEqual([]);
    expect((await app.inject({ method: "GET", url: "/dev/incidents" })).statusCode).toBe(200);
  });

  it("lets a developer report, update, explain and resolve an incident, and shows it publicly", async () => {
    await start([DEV_ID]);
    const cookies = await login();
    expect((await send(cookies, "POST", "/api/dev/incidents", { title: "", note: "x" })).json().error).toBe("bad-title");
    expect((await send(cookies, "POST", "/api/dev/incidents", { title: "x", note: " " })).json().error).toBe("bad-note");
    expect((await send(cookies, "POST", "/api/dev/incidents", { title: "x", note: "y", status: "gone" })).json().error).toBe("bad-incident");
    expect((await send(cookies, "POST", "/api/dev/incidents", { title: "x", note: "y", startedAt: Date.now() + 3_600_000 })).json().error).toBe("bad-incident");
    expect((await send(cookies, "POST", "/api/dev/incidents", { title: "x", note: "y", status: "resolved" })).json().error).toBe("cause-needed");

    const made = await send(cookies, "POST", "/api/dev/incidents", { title: " Music is silent ", note: "Looking at it.", startedAt: Date.now() - 600_000 });
    expect(made.statusCode).toBe(201);
    const { id } = made.json().incident;
    expect(made.json().incident).toMatchObject({ title: "Music is silent", status: "investigating", needsCause: false });

    const path = `/api/dev/incidents/${id}`;
    expect((await send(cookies, "POST", `${path}/updates`, { status: "identified", note: "A music source changed." })).statusCode).toBe(201);
    // Downtime is always explained: no cause, no "resolved".
    const early = await send(cookies, "POST", `${path}/updates`, { status: "resolved", note: "Done." });
    expect(early.statusCode).toBe(400);
    expect(early.json().error).toBe("cause-needed");
    expect((await send(cookies, "POST", `${path}/updates`, { status: "fixing", note: "" })).json().error).toBe("bad-note");

    let open = await publicList();
    expect(open.active).toHaveLength(1);
    expect(open.active[0]).toMatchObject({ id, title: "Music is silent", status: "identified", cause: null });
    expect(open.active[0]).not.toHaveProperty("backAt");
    expect((await (await send(cookies, "GET", "/api/dev/overview")).json()).incidents).toEqual([expect.objectContaining({ id, status: "identified", needsCause: false })]);

    const resolved = await send(cookies, "POST", `${path}/updates`, { status: "resolved", note: "Playing again.", cause: "A music source changed its address." });
    expect(resolved.statusCode).toBe(201);
    expect(resolved.json().incident).toMatchObject({ status: "resolved", cause: "A music source changed its address." });
    // A resolved incident keeps its cause.
    expect((await send(cookies, "PATCH", path, { cause: "" })).json().error).toBe("cause-needed");
    expect((await send(cookies, "PATCH", path, { title: "Music was silent" })).json().incident.title).toBe("Music was silent");

    open = await publicList();
    expect(open.active).toEqual([]);
    expect(open.past.map((incident) => [incident.title, incident.updates.length])).toEqual([["Music was silent", 3]]);

    const first = resolved.json().incident.updates[0];
    expect((await send(cookies, "PATCH", `${path}/updates/${first.id}`, { note: "" })).json().error).toBe("bad-note");
    expect((await send(cookies, "PATCH", `${path}/updates/${first.id}`, { note: "We're looking at it." })).json().incident.updates[0].note).toBe("We're looking at it.");
    expect((await send(cookies, "DELETE", `${path}/updates/${first.id}`)).statusCode).toBe(200);
    expect((await send(cookies, "PATCH", `${path}/updates/999`, { note: "x" })).statusCode).toBe(404);
    expect((await send(cookies, "DELETE", path)).json()).toEqual({ ok: true });
    expect((await send(cookies, "DELETE", path)).statusCode).toBe(404);
    expect((await publicList()).past).toEqual([]);
    // What the developer did is in the developer log.
    const actions = (await send(cookies, "GET", "/api/dev/actions")).json().actions.filter((action) => action.action === "incident");
    expect(actions.map((action) => action.details.what)).toContain("reported");
    expect(actions.map((action) => action.details.what)).toContain("deleted");
  });

  it("opens an incident by itself when the bot has missed its heartbeats", async () => {
    // The bot ran, then went quiet before the dashboard started.
    const quiet = openDatabase();
    const stats = new BotStatsStore(quiet);
    const lastBeat = Date.now() - OFFLINE_AFTER_MS - MINUTE;
    stats.started(lastBeat - 3_600_000);
    stats.heartbeat(lastBeat);
    await start([DEV_ID], quiet);
    const list = await publicList();
    expect(list.active).toHaveLength(1);
    expect(list.active[0]).toMatchObject({ title: null, auto: true, status: "investigating", startedAt: lastBeat });
    expect(list.active[0].updates).toEqual([expect.objectContaining({ auto: "detected", note: "" })]);
  });
});
