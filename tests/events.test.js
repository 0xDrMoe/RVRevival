import { ChannelType, MessageFlags, PermissionFlagsBits, PermissionsBitField } from "discord.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCalendarCommandData, buildEventCommandData, createEventCommands } from "../src/commands/events.js";
import { buildCalendarSvg, renderCalendar } from "../src/events/calendarImage.js";
import { createCalendars, DM_PREFIX, NAV_PREFIX, PICK_PREFIX, RSVP_PREFIX } from "../src/events/calendars.js";
import { checkEvent, InvalidEvent, parseDate, parseTime } from "../src/events/eventInput.js";
import { createEventScheduler } from "../src/events/eventScheduler.js";
import { EventStore, Rsvp } from "../src/events/eventStore.js";
import { CALENDAR_THEMES, checkCalendars, checkLook, InvalidCalendars, lookFor, normalizeCalendars, PRO_THEMES } from "../src/events/options.js";
import { addMonths, catchUp, clockText, monthGrid, nextOccurrence, occurrencesBetween, partsIn, Repeat } from "../src/events/time.js";
import { loadCardFonts } from "../src/images/cards.js";
import { featureNeeds } from "../src/permissions/featureNeeds.js";
import { Plan, usePlanStore } from "../src/plans/plans.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { fakeLogger } from "./helpers/fakes.js";

const GUILD_ID = "900000000000000001";
const CHANNEL_ID = "800000000000000001";
const OTHER_CHANNEL = "800000000000000002";
const STAFF = "300000000000000001";
const MEMBER = "300000000000000002";
const MANAGER_ROLE = "700000000000000001";
const PING_ROLE = "700000000000000002";
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
// Sunday 6 December 2026, 12:00 UTC.
const NOW = Date.UTC(2026, 11, 6, 12);

afterEach(() => usePlanStore(null));
const givePro = () => usePlanStore({ plan: () => Plan.PRO });

function fakeChannel(id = CHANNEL_ID) {
  let next = 1;
  const channel = {
    id,
    name: "events",
    type: ChannelType.GuildText,
    isTextBased: () => true,
    permissionsFor: () => ({ has: () => true }),
    sent: [],
    edits: [],
    send: vi.fn(async (payload) => {
      const message = { id: `8100000000000000${String(next++).padStart(2, "0")}`, ...payload };
      channel.sent.push(message);
      return message;
    }),
    messages: {
      edit: vi.fn(async (id, payload) => {
        channel.edits.push({ id, ...payload });
        return { id };
      }),
      delete: vi.fn(async () => {}),
    },
  };
  return channel;
}

function setup({ pro = false } = {}) {
  if (pro) {
    givePro();
  }
  let time = NOW;
  const guildSettings = new GuildSettings();
  const store = new EventStore();
  const dms = [];
  const channels = new Map([
    [CHANNEL_ID, fakeChannel(CHANNEL_ID)],
    [OTHER_CHANNEL, fakeChannel(OTHER_CHANNEL)],
  ]);
  const scheduledEvents = {
    created: [],
    create: vi.fn(async (details) => {
      scheduledEvents.created.push(details);
      return { id: `5000000000000000${String(scheduledEvents.created.length).padStart(2, "0")}` };
    }),
    edit: vi.fn(async () => ({})),
    delete: vi.fn(async () => {}),
  };
  const guild = {
    id: GUILD_ID,
    name: "Test server",
    preferredLocale: "en-US",
    channels: { cache: channels, fetch: async (id) => channels.get(id) ?? null },
    roles: { cache: new Map([[MANAGER_ROLE, { id: MANAGER_ROLE }], [PING_ROLE, { id: PING_ROLE }]]) },
    members: { me: { id: "1" } },
    scheduledEvents,
    client: { users: { fetch: async (id) => ({ id }) } },
  };
  const render = vi.fn(async () => Buffer.from("png"));
  const calendars = createCalendars({ store, guildSettings, logger: fakeLogger(), now: () => time, render, dm: async (user, payload) => dms.push({ userId: user.id, ...payload }) });
  const [calendarCommand, eventCommand] = createEventCommands({ calendars, guildSettings, logger: fakeLogger(), now: () => time });
  const client = { guilds: { cache: new Map([[GUILD_ID, guild]]) } };
  const scheduler = createEventScheduler({ client, calendars, guildSettings, logger: fakeLogger(), now: () => time });

  // A slash command, button or menu use by `userId`.
  function interaction({ userId = STAFF, permissions = [PermissionFlagsBits.ManageGuild], roleIds = [], sub, options = {}, customId, values, ephemeralMessage = false } = {}) {
    const self = {
      guildId: GUILD_ID,
      guild,
      locale: "en-US",
      user: { id: userId },
      channel: channels.get(CHANNEL_ID),
      member: { roles: { cache: new Map(roleIds.map((id) => [id, { id }])) } },
      memberPermissions: new PermissionsBitField(permissions),
      inCachedGuild: () => true,
      customId,
      values,
      message: customId ? { flags: { has: (flag) => ephemeralMessage && flag === MessageFlags.Ephemeral } } : undefined,
      deferred: false,
      replied: false,
      replies: [],
      options: {
        getSubcommand: () => sub,
        getString: (name, required) => options[name] ?? (required ? undefined : null),
        getInteger: (name) => options[name] ?? null,
        getBoolean: (name) => options[name] ?? null,
        getChannel: (name) => (options[name] ? { id: options[name] } : null),
        getRole: (name) => (options[name] ? { id: options[name], managed: false } : null),
      },
      reply: vi.fn(async (payload) => {
        self.replied = true;
        self.replies.push(payload);
      }),
      deferReply: vi.fn(async () => {
        self.deferred = true;
      }),
      deferUpdate: vi.fn(async () => {
        self.deferred = true;
      }),
      editReply: vi.fn(async (payload) => {
        self.replies.push(payload);
      }),
      update: vi.fn(async (payload) => {
        self.replied = true;
        self.replies.push(payload);
      }),
    };
    return self;
  }

  const calendarOptions = () => normalizeCalendars(guildSettings.get(GUILD_ID, Setting.CALENDARS));
  async function makeCalendar(options = {}) {
    const result = await calendarCommand.execute(interaction({ sub: "create", options: { channel: CHANNEL_ID, ...options } }));
    return { result, calendar: calendarOptions().calendars.at(-1) };
  }
  const createEvent = (options = {}, who = {}) =>
    eventCommand.execute(interaction({ sub: "create", options: { title: "Raid night", date: "2026-12-12", time: "18:30", ...options }, ...who }));
  const press = (customId, who = {}) => {
    const prefix = [NAV_PREFIX, PICK_PREFIX, RSVP_PREFIX, DM_PREFIX].find((value) => customId.startsWith(value));
    const pressed = interaction({ userId: MEMBER, permissions: [], customId, ...who });
    return eventCommand.componentPrefixes[prefix].handle(pressed).then((outcome) => ({ outcome, pressed }));
  };

  return {
    guild,
    guildSettings,
    store,
    calendars,
    scheduler,
    calendarCommand,
    eventCommand,
    interaction,
    channels,
    dms,
    render,
    calendarOptions,
    makeCalendar,
    createEvent,
    press,
    advance: (ms) => (time += ms),
    now: () => time,
  };
}

describe("event dates", () => {
  it("builds the month grid from Sunday or Monday", () => {
    const sunday = monthGrid({ year: 2026, month: 12 });
    expect(sunday).toHaveLength(5);
    expect(sunday[0][0]).toMatchObject({ month: 11, day: 29, inMonth: false });
    expect(sunday[0][2]).toMatchObject({ month: 12, day: 1, inMonth: true });
    const monday = monthGrid({ year: 2026, month: 12 }, true);
    expect(monday[0][0]).toMatchObject({ month: 11, day: 30 });
    expect(monday[0][1]).toMatchObject({ month: 12, day: 1 });
    // February 2026 starts on a Sunday: exactly four weeks.
    expect(monthGrid({ year: 2026, month: 2 })).toHaveLength(4);
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(addMonths({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
  });

  it("keeps a repeating event at the same local time across daylight saving", () => {
    // 18:00 in Berlin on 20 March 2027 (winter time), weekly: the 27th is still
    // winter time, 3 April is summer time (an hour earlier in UTC).
    const start = Date.UTC(2027, 2, 20, 17);
    const second = nextOccurrence(start, Repeat.WEEKLY, "Europe/Berlin");
    const third = nextOccurrence(second, Repeat.WEEKLY, "Europe/Berlin");
    expect(partsIn(third, "Europe/Berlin")).toMatchObject({ month: 4, day: 3, hour: 18, minute: 0 });
    expect(third - second).toBe(7 * DAY - HOUR);
    expect(nextOccurrence(start, Repeat.NONE)).toBeUndefined();
    expect(nextOccurrence(start, Repeat.BIWEEKLY) - start).toBe(14 * DAY);
    expect(nextOccurrence(start, Repeat.DAILY) - start).toBe(DAY);
  });

  it("keeps a monthly event's day through short months", () => {
    const january = Date.UTC(2027, 0, 31, 20);
    const february = nextOccurrence(january, Repeat.MONTHLY, "UTC", 31);
    expect(partsIn(february, "UTC")).toMatchObject({ month: 2, day: 28 });
    expect(partsIn(nextOccurrence(february, Repeat.MONTHLY, "UTC", 31), "UTC")).toMatchObject({ month: 3, day: 31 });
  });

  it("lists a repeating event's dates in a range, and catches up after downtime", () => {
    const event = { startsAt: Date.UTC(2026, 11, 1, 19), durationMs: HOUR, repeat: Repeat.WEEKLY, repeatDay: null };
    const dates = occurrencesBetween(event, Date.UTC(2026, 11, 1), Date.UTC(2027, 0, 1));
    expect(dates.map((ms) => new Date(ms).getUTCDate())).toEqual([1, 8, 15, 22, 29]);
    expect(occurrencesBetween({ ...event, repeat: Repeat.NONE }, 0, Date.UTC(2027, 0, 1))).toHaveLength(1);
    expect(new Date(catchUp(event, Date.UTC(2026, 11, 20))).getUTCDate()).toBe(22);
    expect(clockText(Date.UTC(2026, 11, 1, 18, 30), "UTC", true)).toBe("6:30pm");
    expect(clockText(Date.UTC(2026, 11, 1, 18), "UTC", true)).toBe("6pm");
    expect(clockText(Date.UTC(2026, 11, 1, 0, 5), "UTC", false)).toBe("00:05");
  });
});

describe("event input", () => {
  it("reads dates and times as typed", () => {
    expect(parseDate("2026-12-24")).toEqual({ year: 2026, month: 12, day: 24 });
    expect(parseDate("24/12/2026")).toBeUndefined();
    expect(parseTime("18:30")).toEqual({ hour: 18, minute: 30 });
    expect(parseTime("6:30pm")).toEqual({ hour: 18, minute: 30 });
    expect(parseTime("12am")).toEqual({ hour: 0, minute: 0 });
    expect(parseTime("6")).toBeUndefined();
    expect(parseTime("25:00")).toBeUndefined();
  });

  it("reads the start in the calendar's time zone and fills in defaults", () => {
    const fields = checkEvent({ title: "  Movie   night ", date: "2026-12-24", time: "6pm" }, { timeZone: "America/Toronto", now: NOW });
    expect(fields).toMatchObject({ title: "Movie night", startsAt: Date.UTC(2026, 11, 24, 23), durationMs: HOUR, repeat: "none", capacity: null, remindMinutes: null, pingRoleIds: [], discordSync: false });
  });

  it("refuses what it can't use, with a code for the message", () => {
    const code = (input, options = {}) => {
      try {
        checkEvent({ title: "x", date: "2026-12-24", time: "18:00", ...input }, { now: NOW, ...options });
      } catch (error) {
        expect(error).toBeInstanceOf(InvalidEvent);
        return error.code;
      }
      return null;
    };
    expect(code({})).toBeNull();
    expect(code({ title: " " })).toBe("title");
    expect(code({ date: "tomorrow" })).toBe("when");
    expect(code({ date: "2026-02-30" })).toBe("when");
    expect(code({ date: "2026-12-01" })).toBe("past");
    expect(code({ durationMs: 60_000 })).toBe("duration");
    expect(code({ durationMs: Number.NaN })).toBe("duration");
    expect(code({ remindMinutes: 2 })).toBe("reminder");
    expect(code({ capacity: 0 })).toBe("capacity");
    expect(code({ description: "x".repeat(1001) })).toBe("text");
    expect(code({ repeat: "yearly" })).toBe("repeat");
    expect(code({ pingRoleIds: [PING_ROLE] }, { isRole: () => false })).toBe("roles");
  });

  it("keeps what an edit leaves out, and lets an old start time stay", () => {
    const before = { title: "Raid", description: "Bring snacks", location: null, startsAt: NOW - HOUR, durationMs: 2 * HOUR, repeat: "monthly", repeatDay: 31, capacity: 5, remindMinutes: 30, pingRoleIds: [PING_ROLE], discordSync: true };
    const fields = checkEvent({ title: "Raid II", capacity: null }, { now: NOW, before });
    expect(fields).toMatchObject({ title: "Raid II", description: "Bring snacks", startsAt: before.startsAt, durationMs: 2 * HOUR, repeat: "monthly", repeatDay: 31, capacity: null, remindMinutes: 30, pingRoleIds: [PING_ROLE], discordSync: true });
    // Only the time changes: the date stays.
    expect(checkEvent({ time: "20:00" }, { now: NOW - DAY, before }).startsAt).toBe(Date.UTC(2026, 11, 6, 20));
  });
});

describe("calendar options", () => {
  const isRole = (id) => id === MANAGER_ROLE;
  const isChannel = (id) => id === CHANNEL_ID || id === OTHER_CHANNEL;
  const calendar = (extra = {}) => ({ id: "abcdef01", name: "Events", channelId: CHANNEL_ID, timeZone: "UTC", look: {}, ...extra });

  it("fills in defaults and drops what it can't read", () => {
    expect(normalizeCalendars(null)).toEqual({ managerRoleIds: [], calendars: [] });
    const options = normalizeCalendars({ managerRoleIds: [MANAGER_ROLE, "x"], calendars: [calendar({ timeZone: "Mars/Olympus", look: { theme: "nope", accent: "#ABCDEF" } }), { id: "bad" }, calendar()] });
    expect(options.managerRoleIds).toEqual([MANAGER_ROLE]);
    expect(options.calendars).toHaveLength(1);
    expect(options.calendars[0]).toMatchObject({ timeZone: "UTC", reminderChannelId: null, look: { theme: "rabble", accent: "#abcdef", weekStart: "sunday", clock: "12" } });
  });

  it("checks what the dashboard sends, with the plan's limit", () => {
    const check = (value, options = {}) => checkCalendars(value, { isRole, isChannel, limit: 1, ...options });
    expect(check({ managerRoleIds: [], calendars: [] })).toBeNull();
    expect(check({ managerRoleIds: [MANAGER_ROLE], calendars: [calendar()] }).calendars[0].look.theme).toBe("rabble");
    expect(() => check({ calendars: [calendar(), calendar({ id: "abcdef02" })] })).toThrow(/up to 1 calendar/);
    expect(() => check({ calendars: [calendar({ channelId: "1" })] })).toThrow(InvalidCalendars);
    expect(() => check({ calendars: [calendar({ timeZone: "Mars/Olympus" })] })).toThrow(/time zone/);
    expect(() => check({ managerRoleIds: [PING_ROLE], calendars: [] })).toThrow(/event manager roles/);
    // A server over its limit (Pro ended) keeps what it has.
    const two = { calendars: [calendar(), calendar({ id: "abcdef02" })] };
    expect(check(two, { saved: two }).calendars).toHaveLength(2);
  });

  it("keeps Pro themes and accents for Pro, without taking away what was saved", () => {
    expect(PRO_THEMES).toContain("aurora");
    expect(() => checkLook({ theme: "aurora" })).toThrow(/Pro extra/);
    expect(() => checkLook({ accent: "#ff0000" })).toThrow(/Pro extra/);
    expect(checkLook({ theme: "aurora", accent: "#ff0000" }, { plan: Plan.PRO })).toMatchObject({ theme: "aurora", accent: "#ff0000" });
    expect(checkLook({ theme: "aurora", clock: "24" }, { saved: { theme: "aurora" } })).toMatchObject({ theme: "aurora", clock: "24" });
    expect(() => checkLook({ accent: "red" }, { plan: Plan.PRO })).toThrow(/hex colour/);
    // Drawn in the default theme while the server is on the free plan.
    const saved = { look: { theme: "aurora", accent: "#ff0000", title: null, weekStart: "monday", clock: "24" } };
    expect(lookFor(saved, GUILD_ID, Plan.FREE)).toMatchObject({ theme: "rabble", accent: null, weekStart: "monday" });
    expect(lookFor(saved, GUILD_ID, Plan.PRO)).toBe(saved.look);
  });

  it("tells the permission check which channels calendars post in", () => {
    const needs = featureNeeds({ [Setting.CALENDARS]: { calendars: [calendar({ reminderChannelId: OTHER_CHANNEL })] } }).filter((need) => need.feature === "events");
    expect(needs).toEqual([
      { feature: "events", permissions: ["ViewChannel", "SendMessages", "EmbedLinks", "AttachFiles"], channelId: CHANNEL_ID, optional: false },
      { feature: "events", permissions: ["ViewChannel", "SendMessages", "EmbedLinks"], channelId: OTHER_CHANNEL, optional: false },
    ]);
  });
});

describe("the calendar picture", () => {
  it("draws the month with today ringed and events as chips", async () => {
    const fonts = await loadCardFonts();
    const occurrences = [
      { eventId: 1, title: "Raid night", startsAt: Date.UTC(2026, 11, 12, 18, 30) },
      { eventId: 2, title: "Movie <night> & chill", startsAt: Date.UTC(2026, 11, 12, 20) },
      { eventId: 3, title: "Third", startsAt: Date.UTC(2026, 11, 12, 21) },
      { eventId: 4, title: "Fourth", startsAt: Date.UTC(2026, 11, 12, 22) },
    ];
    const { svg, width, height } = buildCalendarSvg({ month: { year: 2026, month: 12 }, occurrences, look: { theme: "rabble", clock: "12", weekStart: "sunday" }, name: "Community", now: NOW, fonts });
    expect(width).toBe(1200);
    expect(height).toBeGreaterThan(700);
    expect(svg).toContain("December 2026");
    expect(svg).toContain("Community");
    expect(svg).toContain("6:30pm");
    expect(svg).toContain("Raid night");
    // Four events on one day: two chips and "+2".
    expect(svg).not.toContain("Third");
    expect(svg).toContain(">+2<");
    expect(svg).not.toContain("<night>");
    // Today (the 6th) has the accent circle.
    expect(svg).toMatch(/<circle[^>]+fill="#c084fc"\/><text[^>]+>6<\/text>/);

    const monday = buildCalendarSvg({ month: { year: 2026, month: 12 }, look: { theme: "light", clock: "24", weekStart: "monday", accent: "#ff0000", title: "Guild plans" }, now: NOW, fonts, language: "de", occurrences });
    expect(monday.svg).toContain("Dezember 2026");
    expect(monday.svg).toContain("Guild plans");
    expect(monday.svg).toContain("18:30");
    expect(monday.svg).toContain("#ff0000");
    expect(monday.svg.indexOf(">MO<")).toBeLessThan(monday.svg.indexOf(">SO<"));
  });

  it("gives every theme a colourful background with its own objects, the same for a month every time", async () => {
    const fonts = await loadCardFonts();
    const draw = (theme, month = 12) => buildCalendarSvg({ month: { year: 2026, month }, look: { theme, clock: "12", weekStart: "sunday" }, now: NOW, fonts }).svg;
    const backgrounds = new Set();
    for (const [name, theme] of Object.entries(CALENDAR_THEMES)) {
      expect(theme.bg, name).toHaveLength(3);
      expect(theme.glows.length, name).toBeGreaterThanOrEqual(2);
      expect(theme.cellOpacity, name).toBeGreaterThanOrEqual(0.75);
      const svg = draw(name);
      expect(svg, name).toContain("radialGradient");
      // The objects sit behind the days: drawn before the first day's box.
      const objects = svg.slice(svg.indexOf('clip-path="url(#frame)"'), svg.indexOf('<g font-family='));
      expect([...objects.matchAll(/<g transform="translate\(/g)].length, name).toBeGreaterThan(15);
      expect(draw(name), name).toBe(svg);
      expect(draw(name, 11), name).not.toBe(svg);
      backgrounds.add(theme.decor);
    }
    expect(backgrounds.size).toBe(Object.keys(CALENDAR_THEMES).length);
  });

  it("renders a PNG", async () => {
    const png = await renderCalendar({ month: { year: 2026, month: 12 }, look: { theme: "midnight" }, now: NOW });
    expect(png.subarray(1, 4).toString()).toBe("PNG");
  });
});

describe("the event store", () => {
  const event = (store, extra = {}) => store.create({ guildId: GUILD_ID, calendarId: "abcdef01", title: "Raid", startsAt: NOW + DAY, durationMs: HOUR, createdBy: STAFF, createdAt: NOW, ...extra });

  it("fills a capped event, then the waitlist, and moves people up", () => {
    const store = new EventStore();
    const raid = event(store, { capacity: 2 });
    expect(store.setRsvp(raid, "1", Rsvp.GOING, NOW)).toEqual({ status: "going", promoted: null });
    expect(store.setRsvp(raid, "2", Rsvp.GOING, NOW + 1).status).toBe("going");
    expect(store.setRsvp(raid, "3", Rsvp.GOING, NOW + 2).status).toBe("waitlist");
    expect(store.setRsvp(raid, "4", Rsvp.GOING, NOW + 3).status).toBe("waitlist");
    expect(store.setRsvp(raid, "5", Rsvp.MAYBE, NOW + 4).status).toBe("maybe");
    // Asking again keeps their place; going again keeps their spot.
    expect(store.setRsvp(raid, "3", Rsvp.GOING, NOW + 9)).toEqual({ status: "waitlist", promoted: null });
    expect(store.setRsvp(raid, "1", Rsvp.GOING, NOW + 9).status).toBe("going");
    expect(store.counts(raid.id)).toEqual({ going: 2, maybe: 1, no: 0, waitlist: 2 });
    // 1 can't go any more: 3 was first in the queue.
    expect(store.setRsvp(raid, "1", Rsvp.NO, NOW + 10)).toEqual({ status: "no", promoted: "3" });
    expect(store.removeRsvp(raid, "2")).toEqual({ removed: true, promoted: "4" });
    expect(store.removeRsvp(raid, "2")).toEqual({ removed: false, promoted: null });
    expect(store.counts(raid.id)).toEqual({ going: 2, maybe: 1, no: 1, waitlist: 0 });
  });

  it("lets everyone waiting in when the cap is lifted", () => {
    const store = new EventStore();
    const raid = event(store, { capacity: 1 });
    for (const id of ["1", "2", "3"]) {
      store.setRsvp(raid, id, Rsvp.GOING, NOW + Number(id));
    }
    expect(store.fillSpots({ ...raid, capacity: 2 })).toEqual(["2"]);
    expect(store.fillSpots({ ...raid, capacity: null })).toEqual(["3"]);
  });

  it("counts upcoming events, forgets old ones and moves repeats on", () => {
    const store = new EventStore();
    const past = event(store, { startsAt: NOW - 40 * DAY });
    const weekly = event(store, { startsAt: NOW - DAY, repeat: "weekly" });
    event(store);
    expect(store.countUpcoming(GUILD_ID, NOW)).toBe(2);
    store.setRsvp(weekly, "1", Rsvp.GOING, NOW);
    expect(store.repeatingEnded(NOW).map((row) => row.id)).toEqual([weekly.id]);
    store.advance(weekly.id, NOW + 6 * DAY);
    expect(store.rsvps(weekly.id)).toEqual([]);
    expect(store.repeatingEnded(NOW)).toEqual([]);
    expect(store.deleteEndedBefore(NOW - 30 * DAY)).toBe(1);
    expect(store.get(past.id)).toBeUndefined();
  });

  it("sends each date's reminder once, and again when the start moves", () => {
    const store = new EventStore();
    const raid = event(store, { startsAt: NOW + 2 * HOUR, remindMinutes: 60 });
    const quiet = event(store, { startsAt: NOW + 20 * 60_000 });
    expect(store.remindable(NOW, 30).map((row) => row.id)).toEqual([quiet.id]);
    expect(store.remindable(NOW + HOUR, 30).map((row) => row.id)).toEqual([raid.id]);
    store.markReminded(raid.id);
    store.markReminded(quiet.id);
    expect(store.remindable(NOW + HOUR, 30)).toEqual([]);
    store.update({ ...store.get(raid.id), startsAt: NOW + 3 * HOUR }, NOW);
    expect(store.remindable(NOW + 2 * HOUR, 30).map((row) => row.id)).toEqual([raid.id]);
  });

  it("keeps a redraw that was asked for while one was being sent", () => {
    const store = new EventStore();
    store.requestRefresh(GUILD_ID, "abcdef01", NOW + 5000);
    store.requestRefresh(GUILD_ID, "abcdef01", NOW + 9000);
    expect(store.dueRefreshes(NOW + 4000)).toEqual([]);
    expect(store.dueRefreshes(NOW + 5000)).toHaveLength(1);
    store.setPost({ guildId: GUILD_ID, calendarId: "abcdef01", channelId: CHANNEL_ID, messageId: "1", shownDay: "2026-12-06" }, NOW + 6000);
    expect(store.post(GUILD_ID, "abcdef01")).toMatchObject({ messageId: "1", refreshAt: null });
    store.requestRefresh(GUILD_ID, "abcdef01", NOW + 8000);
    store.setPost({ guildId: GUILD_ID, calendarId: "abcdef01", channelId: CHANNEL_ID, messageId: "1", shownDay: "2026-12-06" }, NOW + 7000);
    expect(store.post(GUILD_ID, "abcdef01").refreshAt).toBe(NOW + 8000);
    expect(store.postByMessage("1").calendarId).toBe("abcdef01");
  });
});

describe("/calendar", () => {
  it("registers its subcommands", () => {
    expect(buildCalendarCommandData().options.map((option) => option.name)).toEqual(["create", "edit", "look", "manager", "list", "refresh", "remove"]);
    expect(buildEventCommandData().options.map((option) => option.name)).toEqual(["create", "edit", "delete", "announce", "attendees", "list", "info"]);
    // Everyone can see /event; /calendar is for Manage Server.
    expect(buildEventCommandData().default_member_permissions).toBeUndefined();
    expect(buildCalendarCommandData().default_member_permissions).toBe(String(PermissionFlagsBits.ManageGuild));
  });

  it("posts a calendar with month buttons, and keeps the free plan to one", async () => {
    const t = setup();
    const { result, calendar } = await t.makeCalendar({ name: "Community", timezone: "europe/berlin" });
    expect(result).toMatchObject({ key: "calendarCreated" });
    expect(calendar).toMatchObject({ name: "Community", channelId: CHANNEL_ID, timeZone: "Europe/Berlin", look: { theme: "rabble" } });
    const posted = t.channels.get(CHANNEL_ID).sent[0];
    expect(posted.files).toHaveLength(1);
    expect(posted.embeds[0].data.title).toBe("Community · December 2026");
    expect(posted.embeds[0].data.image.url).toBe("attachment://calendar.png");
    const buttons = posted.components[0].components.map((button) => button.data);
    expect(buttons.map((button) => button.custom_id)).toEqual([`${NAV_PREFIX}${calendar.id}:2026-11`, `${NAV_PREFIX}${calendar.id}:2027-01`]);
    expect(t.store.post(GUILD_ID, calendar.id)).toMatchObject({ channelId: CHANNEL_ID, messageId: posted.id, shownDay: "2026-12-06" });
    expect((await t.makeCalendar()).result).toMatchObject({ key: "calendarFull", values: { max: 1 } });
  });

  it("refuses bad time zones, Pro looks on the free plan and members without access", async () => {
    const t = setup();
    expect((await t.makeCalendar({ timezone: "Mars/Olympus" })).result).toMatchObject({ key: "calendarBadTimezone" });
    expect((await t.makeCalendar({ theme: "neon" })).result).toMatchObject({ key: "calendarProLook" });
    expect(t.calendarOptions().calendars).toEqual([]);
    const member = t.interaction({ userId: MEMBER, permissions: [], sub: "list" });
    expect(await t.calendarCommand.execute(member)).toMatchObject({ key: "modNoPermission" });
  });

  it("changes the look and redraws in place", async () => {
    const t = setup({ pro: true });
    const { calendar } = await t.makeCalendar();
    const look = t.interaction({ sub: "look", options: { calendar: calendar.id, theme: "neon", accent: "ff8800", title: "Guild plans", "week-start": "monday", clock: "24" } });
    expect(await t.calendarCommand.execute(look)).toMatchObject({ key: "calendarLookSaved", values: { theme: "neon" } });
    expect(t.calendarOptions().calendars[0].look).toEqual({ theme: "neon", accent: "#ff8800", title: "Guild plans", weekStart: "monday", clock: "24" });
    const channel = t.channels.get(CHANNEL_ID);
    expect(channel.sent).toHaveLength(1);
    expect(channel.edits).toHaveLength(1);
    expect(channel.edits[0]).toMatchObject({ id: channel.sent[0].id, attachments: [] });
    expect(channel.edits[0].embeds[0].data).toMatchObject({ title: "Guild plans · December 2026", color: 0xff8800 });
    expect(t.render.mock.calls.at(-1)[0].look).toMatchObject({ theme: "neon", accent: "#ff8800" });
    // "none" clears the accent and the title.
    await t.calendarCommand.execute(t.interaction({ sub: "look", options: { calendar: calendar.id, accent: "none", title: "none" } }));
    expect(t.calendarOptions().calendars[0].look).toMatchObject({ accent: null, title: null, theme: "neon" });
  });

  it("moves a calendar, sets its reminder channel and removes it with its events", async () => {
    const t = setup();
    const { calendar } = await t.makeCalendar();
    await t.createEvent();
    const edit = t.interaction({ sub: "edit", options: { calendar: calendar.name, channel: OTHER_CHANNEL, "reminder-channel": CHANNEL_ID, timezone: "America/Toronto" } });
    expect(await t.calendarCommand.execute(edit)).toMatchObject({ key: "calendarEdited" });
    expect(t.calendarOptions().calendars[0]).toMatchObject({ channelId: OTHER_CHANNEL, reminderChannelId: CHANNEL_ID, timeZone: "America/Toronto" });
    expect(t.channels.get(CHANNEL_ID).messages.delete).toHaveBeenCalled();
    expect(t.channels.get(OTHER_CHANNEL).sent).toHaveLength(1);
    expect(await t.calendarCommand.execute(t.interaction({ sub: "edit", options: { calendar: calendar.id } }))).toMatchObject({ key: "calendarNothingToChange" });

    expect(await t.calendarCommand.execute(t.interaction({ sub: "remove", options: { calendar: calendar.id } }))).toMatchObject({ key: "calendarRemoved", values: { count: 1 } });
    expect(t.calendarOptions().calendars).toEqual([]);
    expect(t.store.list(GUILD_ID)).toEqual([]);
    expect(t.store.post(GUILD_ID, calendar.id)).toBeUndefined();
    expect(t.channels.get(OTHER_CHANNEL).messages.delete).toHaveBeenCalled();
    expect(t.guildSettings.get(GUILD_ID, Setting.CALENDARS)).toBeUndefined();
  });

  it("adds and removes event manager roles, and lists everything", async () => {
    const t = setup();
    await t.makeCalendar();
    const toggle = () => t.calendarCommand.execute(t.interaction({ sub: "manager", options: { role: MANAGER_ROLE } }));
    expect(await toggle()).toMatchObject({ key: "calendarManagerAdded" });
    expect(t.calendarOptions().managerRoleIds).toEqual([MANAGER_ROLE]);
    const list = t.interaction({ sub: "list" });
    expect(await t.calendarCommand.execute(list)).toMatchObject({ key: "calendarList", values: { count: 1, max: 1 } });
    expect(list.replies[0].content).toContain(`<@&${MANAGER_ROLE}>`);
    expect(await toggle()).toMatchObject({ key: "calendarManagerRemoved" });
    expect(await t.calendarCommand.execute(t.interaction({ sub: "manager", options: { role: GUILD_ID } }))).toMatchObject({ key: "calendarManagerBadRole" });
  });

  it("posts a deleted calendar again", async () => {
    const t = setup();
    const { calendar } = await t.makeCalendar();
    const channel = t.channels.get(CHANNEL_ID);
    t.calendars.messageDeleted({ id: channel.sent[0].id });
    expect(t.store.post(GUILD_ID, calendar.id).messageId).toBeNull();
    t.advance(6000);
    await t.scheduler.sweep();
    expect(channel.sent).toHaveLength(2);
    expect(t.store.post(GUILD_ID, calendar.id)).toMatchObject({ messageId: channel.sent[1].id, refreshAt: null });
    // Someone else's deleted message is nobody's business.
    t.calendars.messageDeleted({ id: "1" });
    expect(t.store.dueRefreshes(t.now() + DAY)).toEqual([]);
  });
});

describe("/event", () => {
  it("adds an event in the calendar's time zone and shows it on the calendar", async () => {
    const t = setup();
    const { calendar } = await t.makeCalendar({ timezone: "America/Toronto" });
    expect(await t.createEvent({ duration: "2h", description: "Bring\\nsnacks", location: "#raids", reminder: "1h", ping: PING_ROLE })).toMatchObject({ key: "eventCreated", values: { event: "Raid night" } });
    const [event] = t.store.list(GUILD_ID);
    expect(event).toMatchObject({ calendarId: calendar.id, startsAt: Date.UTC(2026, 11, 12, 23, 30), durationMs: 2 * HOUR, description: "Bring\nsnacks", location: "#raids", remindMinutes: 60, pingRoleIds: [PING_ROLE], createdBy: STAFF });
    const redraw = t.channels.get(CHANNEL_ID).edits.at(-1);
    expect(redraw.embeds[0].data.description).toContain("**Raid night**");
    expect(redraw.embeds[0].data.footer.text).toContain("America/Toronto");
    const menu = redraw.components[1].components[0];
    expect(menu.data.custom_id).toBe(`${PICK_PREFIX}${calendar.id}`);
    expect(menu.options.map((option) => option.data.value)).toEqual([String(event.id)]);
    expect(t.render.mock.calls.at(-1)[0].occurrences).toEqual([{ eventId: event.id, title: "Raid night", startsAt: event.startsAt }]);
  });

  it("lets event managers in and keeps everyone else to list and info", async () => {
    const t = setup();
    await t.makeCalendar();
    const member = { userId: MEMBER, permissions: [] };
    expect(await t.createEvent({}, member)).toMatchObject({ key: "eventNotManager" });
    await t.calendarCommand.execute(t.interaction({ sub: "manager", options: { role: MANAGER_ROLE } }));
    expect(await t.createEvent({}, { ...member, roleIds: [MANAGER_ROLE] })).toMatchObject({ key: "eventCreated" });
    expect(await t.createEvent({ title: "Second" }, { ...member, permissions: [PermissionFlagsBits.ManageEvents] })).toMatchObject({ key: "eventCreated" });
    const [event] = t.store.list(GUILD_ID);
    expect(await t.eventCommand.execute(t.interaction({ ...member, sub: "list" }))).toMatchObject({ key: "eventList", values: { count: 2, max: 15 } });
    const info = t.interaction({ ...member, sub: "info", options: { event: event.id } });
    expect(await t.eventCommand.execute(info)).toMatchObject({ key: "eventInfoShown" });
    expect(info.replies[0].flags).toBe(MessageFlags.Ephemeral);
    expect(await t.eventCommand.execute(t.interaction({ ...member, sub: "delete", options: { event: event.id } }))).toMatchObject({ key: "eventNotManager" });
    expect(await t.eventCommand.execute(t.interaction({ ...member, sub: "attendees", options: { event: event.id } }))).toMatchObject({ key: "eventNotManager" });
  });

  it("explains what it couldn't read, and needs a calendar first", async () => {
    const t = setup();
    expect(await t.createEvent()).toMatchObject({ key: "eventNoCalendar" });
    await t.makeCalendar();
    expect(await t.createEvent({ date: "next friday" })).toMatchObject({ key: "eventBad_when" });
    expect(await t.createEvent({ date: "2026-12-01" })).toMatchObject({ key: "eventBad_past" });
    expect(await t.createEvent({ duration: "soon" })).toMatchObject({ key: "eventBad_duration" });
    expect(await t.createEvent({ reminder: "1m" })).toMatchObject({ key: "eventBad_reminder" });
    expect(await t.createEvent({ ping: GUILD_ID })).toMatchObject({ key: "eventBad_roles" });
    expect(await t.createEvent({ calendar: "nope" })).toMatchObject({ key: "calendarNotFound" });
    expect(t.store.list(GUILD_ID)).toEqual([]);
  });

  it("keeps repeats, caps and Discord events for Pro, and the free plan to 15 events", async () => {
    const t = setup();
    await t.makeCalendar();
    expect(await t.createEvent({ repeat: "weekly" })).toMatchObject({ key: "eventProRepeat" });
    expect(await t.createEvent({ capacity: 10 })).toMatchObject({ key: "eventProCapacity" });
    expect(await t.createEvent({ "discord-event": true })).toMatchObject({ key: "eventProDiscord" });
    for (let day = 10; day < 25; day += 1) {
      expect(await t.createEvent({ date: `2026-12-${day}` })).toMatchObject({ key: "eventCreated" });
    }
    expect(await t.createEvent({ date: "2026-12-26" })).toMatchObject({ key: "eventFull", values: { max: 15 } });
    givePro();
    expect(await t.createEvent({ date: "2026-12-26", repeat: "weekly", capacity: 10 })).toMatchObject({ key: "eventCreated" });
    // Back on the free plan, the event keeps what it has and can still be edited.
    usePlanStore(null);
    const weekly = t.store.list(GUILD_ID).at(-1);
    expect(await t.eventCommand.execute(t.interaction({ sub: "edit", options: { event: weekly.id, title: "Renamed" } }))).toMatchObject({ key: "eventEdited" });
    expect(t.store.get(weekly.id)).toMatchObject({ title: "Renamed", repeat: "weekly", capacity: 10 });
    expect(await t.eventCommand.execute(t.interaction({ sub: "edit", options: { event: weekly.id, capacity: 20 } }))).toMatchObject({ key: "eventProCapacity" });
  });

  it("edits, clears, announces, lists attendees and deletes", async () => {
    const t = setup();
    await t.makeCalendar();
    await t.createEvent({ description: "Old", reminder: "1h" });
    const [event] = t.store.list(GUILD_ID);
    const edit = (options) => t.eventCommand.execute(t.interaction({ sub: "edit", options: { event: event.id, ...options } }));
    expect(await edit({})).toMatchObject({ key: "eventNothingToChange" });
    expect(await edit({ time: "8pm", clear: "description" })).toMatchObject({ key: "eventEdited" });
    expect(t.store.get(event.id)).toMatchObject({ startsAt: Date.UTC(2026, 11, 12, 20), description: null, remindMinutes: 60, updatedAt: NOW });
    expect(await edit({ reminder: "off" })).toMatchObject({ key: "eventEdited" });
    expect(t.store.get(event.id).remindMinutes).toBeNull();

    await t.press(`${RSVP_PREFIX}${event.id}:going`);
    const attendees = t.interaction({ sub: "attendees", options: { event: event.id } });
    expect(await t.eventCommand.execute(attendees)).toMatchObject({ key: "eventAttendees" });
    expect(attendees.replies[0].content).toContain(`<@${MEMBER}>`);

    expect(await t.eventCommand.execute(t.interaction({ sub: "announce", options: { event: event.id, channel: OTHER_CHANNEL } }))).toMatchObject({ key: "eventAnnounced" });
    const card = t.channels.get(OTHER_CHANNEL).sent[0];
    expect(card.embeds[0].data.title).toBe("📅 Raid night");
    expect(card.components[0].components.map((button) => button.data.custom_id)).toEqual(["going", "maybe", "no"].map((choice) => `${RSVP_PREFIX}${event.id}:${choice}`));
    // A card everyone sees has no personal buttons or status.
    expect(card.components).toHaveLength(1);
    expect(card.content).toBeUndefined();

    expect(await t.eventCommand.execute(t.interaction({ sub: "delete", options: { event: event.id } }))).toMatchObject({ key: "eventDeleted" });
    expect(t.store.get(event.id)).toBeUndefined();
    expect(t.store.rsvps(event.id)).toEqual([]);
    expect(await t.eventCommand.execute(t.interaction({ sub: "info", options: { event: event.id } }))).toMatchObject({ key: "eventNotFound" });
  });

  it("makes, changes and removes the matching Discord event on Pro", async () => {
    const t = setup({ pro: true });
    await t.makeCalendar();
    expect(await t.createEvent({ "discord-event": true, location: "Voice 1" })).toMatchObject({ key: "eventCreated", values: { note: "" } });
    const [event] = t.store.list(GUILD_ID);
    expect(t.guild.scheduledEvents.created[0]).toMatchObject({ name: "Raid night", entityMetadata: { location: "Voice 1" } });
    expect(t.guild.scheduledEvents.created[0].scheduledStartTime.getTime()).toBe(event.startsAt);
    expect(event.discordEventId).toBe("500000000000000001");
    await t.eventCommand.execute(t.interaction({ sub: "edit", options: { event: event.id, title: "Raid II" } }));
    expect(t.guild.scheduledEvents.edit).toHaveBeenCalledWith(event.discordEventId, expect.objectContaining({ name: "Raid II" }));
    await t.eventCommand.execute(t.interaction({ sub: "edit", options: { event: event.id, "discord-event": false } }));
    expect(t.guild.scheduledEvents.delete).toHaveBeenCalledWith(event.discordEventId);
    expect(t.store.get(event.id).discordEventId).toBeNull();

    // Without the permission the event is still saved, with a note.
    t.guild.scheduledEvents.create.mockRejectedValueOnce(Object.assign(new Error("Missing Permissions"), { code: 50013 }));
    const created = t.interaction({ sub: "create", options: { title: "Second", date: "2026-12-20", time: "18:00", "discord-event": true } });
    expect(await t.eventCommand.execute(created)).toMatchObject({ key: "eventCreated" });
    expect(created.replies.at(-1).content).toContain("Manage Events");
  });
});

describe("browsing and RSVPs", () => {
  it("opens a private copy to page through months, within limits", async () => {
    const t = setup();
    const { calendar } = await t.makeCalendar();
    const { outcome, pressed } = await t.press(`${NAV_PREFIX}${calendar.id}:2027-01`);
    expect(outcome).toBeNull();
    expect(pressed.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    const view = pressed.replies[0];
    expect(view.embeds[0].data.title).toBe("Events · January 2027");
    // The private copy has a Today button.
    expect(view.components[0].components.map((button) => button.data.custom_id)).toEqual([`${NAV_PREFIX}${calendar.id}:2026-12`, `${NAV_PREFIX}${calendar.id}:now`, `${NAV_PREFIX}${calendar.id}:2027-02`]);
    // Nothing changed for everyone else.
    expect(t.channels.get(CHANNEL_ID).edits).toEqual([]);

    const paged = await t.press(`${NAV_PREFIX}${calendar.id}:now`, { ephemeralMessage: true });
    expect(paged.pressed.deferUpdate).toHaveBeenCalled();
    expect(paged.pressed.replies[0]).toMatchObject({ attachments: [] });
    expect(paged.pressed.replies[0].embeds[0].data.title).toBe("Events · December 2026");
    expect(paged.pressed.replies[0].components[0].components[1].data.disabled).toBe(true);

    // Too far away falls back to this month; the edge buttons are off.
    const far = await t.press(`${NAV_PREFIX}${calendar.id}:2031-01`);
    expect(far.pressed.replies[0].embeds[0].data.title).toBe("Events · December 2026");
    const edge = await t.press(`${NAV_PREFIX}${calendar.id}:2027-12`);
    expect(edge.pressed.replies[0].components[0].components.at(-1).data.disabled).toBe(true);
    expect((await t.press(`${NAV_PREFIX}00000000:now`)).outcome).toMatchObject({ key: "calendarGone" });
  });

  it("shows an event from the menu and saves the member's answer", async () => {
    const t = setup();
    const { calendar } = await t.makeCalendar();
    await t.createEvent();
    const [event] = t.store.list(GUILD_ID);
    const picked = await t.press(`${PICK_PREFIX}${calendar.id}`, { values: [String(event.id)] });
    expect(picked.pressed.replies[0].flags).toBe(MessageFlags.Ephemeral);
    expect(picked.pressed.replies[0].embeds[0].data.fields.map((field) => field.name)).toEqual(["When", "Going (0)"]);

    // From a card everyone sees: a private card with their answer.
    const going = await t.press(`${RSVP_PREFIX}${event.id}:going`);
    expect(going.outcome).toMatchObject({ key: "eventRsvp_going" });
    expect(going.pressed.reply).toHaveBeenCalled();
    expect(going.pressed.replies[0].content).toBe("You're going.");
    expect(going.pressed.replies[0].embeds[0].data.fields.at(-1)).toMatchObject({ name: "Going (1)", value: `<@${MEMBER}>` });
    // Their own row: remove my answer (the DM reminder is a Pro extra).
    expect(going.pressed.replies[0].components[1].components.map((button) => button.data.custom_id)).toEqual([`${RSVP_PREFIX}${event.id}:clear`]);

    // From their private card: it updates in place.
    const maybe = await t.press(`${RSVP_PREFIX}${event.id}:maybe`, { ephemeralMessage: true });
    expect(maybe.pressed.update).toHaveBeenCalled();
    expect(t.store.counts(event.id)).toMatchObject({ going: 0, maybe: 1 });
    const cleared = await t.press(`${RSVP_PREFIX}${event.id}:clear`, { ephemeralMessage: true });
    expect(cleared.outcome).toMatchObject({ key: "eventRsvp_clear" });
    expect(cleared.pressed.replies[0].content).toBe("Your answer was removed.");
    expect(t.store.rsvps(event.id)).toEqual([]);

    // The calendar's counts catch up a few seconds later, in one edit.
    const before = t.channels.get(CHANNEL_ID).edits.length;
    await t.press(`${RSVP_PREFIX}${event.id}:going`);
    await t.scheduler.sweep();
    expect(t.channels.get(CHANNEL_ID).edits).toHaveLength(before);
    t.advance(6000);
    await t.scheduler.sweep();
    expect(t.channels.get(CHANNEL_ID).edits).toHaveLength(before + 1);
    expect(t.channels.get(CHANNEL_ID).edits.at(-1).embeds[0].data.description).toContain("1 going");
  });

  it("runs a waitlist on a full event and DMs whoever gets the spot", async () => {
    const t = setup({ pro: true });
    await t.makeCalendar();
    await t.createEvent({ capacity: 1 });
    const [event] = t.store.list(GUILD_ID);
    await t.press(`${RSVP_PREFIX}${event.id}:going`, { userId: STAFF });
    const waiting = await t.press(`${RSVP_PREFIX}${event.id}:going`);
    expect(waiting.outcome).toMatchObject({ key: "eventRsvp_waitlist" });
    expect(waiting.pressed.replies[0].content).toContain("number 1 on the waitlist");
    expect(waiting.pressed.replies[0].embeds[0].data.fields.map((field) => field.name)).toEqual(["When", "Going (1/1)", "Other answers"]);
    await t.press(`${RSVP_PREFIX}${event.id}:no`, { userId: STAFF });
    expect(t.store.rsvp(event.id, MEMBER).status).toBe("going");
    expect(t.dms).toHaveLength(1);
    expect(t.dms[0]).toMatchObject({ userId: MEMBER });
    expect(t.dms[0].content).toContain("A spot opened up");
  });

  it("refuses answers once the event is over", async () => {
    const t = setup();
    await t.makeCalendar();
    await t.createEvent({ date: "2026-12-07", time: "10:00" });
    const [event] = t.store.list(GUILD_ID);
    t.advance(2 * DAY);
    expect((await t.press(`${RSVP_PREFIX}${event.id}:going`)).outcome).toMatchObject({ key: "eventOver" });
    expect((await t.press(`${RSVP_PREFIX}999:going`)).outcome).toMatchObject({ key: "eventNotFound" });
    expect((await t.press(`${RSVP_PREFIX}${event.id}:dance`)).outcome).toMatchObject({ key: "eventNotFound" });
  });
});

describe("reminders and repeats", () => {
  it("posts the reminder once, pings the role and DMs people who asked (Pro)", async () => {
    const t = setup({ pro: true });
    const { calendar } = await t.makeCalendar();
    await t.calendarCommand.execute(t.interaction({ sub: "edit", options: { calendar: calendar.id, "reminder-channel": OTHER_CHANNEL } }));
    await t.createEvent({ date: "2026-12-06", time: "18:00", reminder: "1h", ping: PING_ROLE });
    const [event] = t.store.list(GUILD_ID);
    await t.press(`${RSVP_PREFIX}${event.id}:going`);
    const toggled = await t.press(`${DM_PREFIX}${event.id}`, { ephemeralMessage: true });
    expect(toggled.pressed.replies[0].content).toContain("I'll DM you before it starts");
    expect(t.store.rsvp(event.id, MEMBER).dmReminder).toBe(true);
    await t.press(`${RSVP_PREFIX}${event.id}:maybe`, { userId: STAFF });

    await t.scheduler.sweep();
    expect(t.channels.get(OTHER_CHANNEL).sent).toEqual([]);
    t.advance(5 * HOUR + 60_000);
    await t.scheduler.sweep();
    await t.scheduler.sweep();
    const reminders = t.channels.get(OTHER_CHANNEL).sent;
    expect(reminders).toHaveLength(1);
    expect(reminders[0].content).toContain(`<@&${PING_ROLE}> **Raid night** starts`);
    expect(reminders[0].allowedMentions).toEqual({ parse: [], roles: [PING_ROLE] });
    expect(reminders[0].components[0].components).toHaveLength(3);
    // Only the member who asked gets a DM.
    expect(t.dms.map((entry) => entry.userId)).toEqual([MEMBER]);
    expect(t.dms[0].content).toContain("**Raid night** in **Test server** starts");
    expect(t.dms[0].content).toContain(`https://discord.com/channels/${GUILD_ID}/${CHANNEL_ID}/`);
  });

  it("keeps DM reminders for Pro", async () => {
    const t = setup();
    await t.makeCalendar();
    await t.createEvent();
    const [event] = t.store.list(GUILD_ID);
    await t.press(`${RSVP_PREFIX}${event.id}:going`);
    expect((await t.press(`${DM_PREFIX}${event.id}`)).outcome).toMatchObject({ key: "eventProDm" });
    givePro();
    expect((await t.press(`${DM_PREFIX}${event.id}`, { userId: STAFF })).outcome).toMatchObject({ key: "eventDmNeedsAnswer" });
  });

  it("moves a repeating event on when its date is over, with fresh RSVPs", async () => {
    const t = setup({ pro: true });
    await t.makeCalendar();
    await t.createEvent({ date: "2026-12-07", time: "18:00", repeat: "weekly", "discord-event": true });
    const [event] = t.store.list(GUILD_ID);
    await t.press(`${RSVP_PREFIX}${event.id}:going`);
    // All five Mondays of December are drawn.
    expect(t.render.mock.calls.at(-1)[0].occurrences.map((entry) => new Date(entry.startsAt).getUTCDate())).toEqual([7, 14, 21, 28, 4]);
    t.advance(2 * DAY);
    await t.scheduler.sweep();
    const moved = t.store.get(event.id);
    expect(moved.startsAt).toBe(Date.UTC(2026, 11, 14, 18));
    expect(t.store.rsvps(event.id)).toEqual([]);
    expect(t.guild.scheduledEvents.created).toHaveLength(2);
    expect(t.channels.get(CHANNEL_ID).edits.at(-1).embeds[0].data.description).not.toContain("going");
  });

  it("redraws at midnight in the calendar's time zone and clears calendars removed on the dashboard", async () => {
    const t = setup();
    const { calendar } = await t.makeCalendar({ timezone: "Asia/Tokyo" });
    await t.createEvent({ date: "2026-12-20" });
    const channel = t.channels.get(CHANNEL_ID);
    const edits = channel.edits.length;
    // 12:00 UTC is 21:00 in Tokyo: three hours to midnight.
    t.advance(2 * HOUR);
    await t.scheduler.sweep();
    expect(channel.edits).toHaveLength(edits);
    t.advance(HOUR + 60_000);
    await t.scheduler.sweep();
    expect(channel.edits).toHaveLength(edits + 1);
    expect(t.store.post(GUILD_ID, calendar.id).shownDay).toBe("2026-12-07");

    await t.guildSettings.clear(GUILD_ID, Setting.CALENDARS);
    t.advance(61_000);
    await t.scheduler.sweep();
    expect(t.store.post(GUILD_ID, calendar.id)).toBeUndefined();
    expect(t.store.list(GUILD_ID)).toEqual([]);
    expect(channel.messages.delete).toHaveBeenCalledWith(channel.sent[0].id);
  });

  it("does what the dashboard asked: a redraw and Discord event changes", async () => {
    const t = setup({ pro: true });
    const { calendar } = await t.makeCalendar();
    const event = t.store.create({ guildId: GUILD_ID, calendarId: calendar.id, title: "From the web", startsAt: NOW + DAY, durationMs: HOUR, discordSync: true, createdBy: STAFF, createdAt: NOW });
    t.store.markDiscordDirty(event.id);
    t.store.requestRefresh(GUILD_ID, calendar.id, NOW);
    t.store.queueDiscordDelete(GUILD_ID, "500000000000000099");
    await t.scheduler.sweep();
    expect(t.guild.scheduledEvents.created[0]).toMatchObject({ name: "From the web" });
    expect(t.store.get(event.id).discordEventId).toBe("500000000000000001");
    expect(t.guild.scheduledEvents.delete).toHaveBeenCalledWith("500000000000000099");
    expect(t.channels.get(CHANNEL_ID).edits.at(-1).embeds[0].data.description).toContain("From the web");
    expect(t.store.discordDirty()).toEqual([]);
    expect(t.store.queuedDiscordDeletes()).toEqual([]);
  });
});
