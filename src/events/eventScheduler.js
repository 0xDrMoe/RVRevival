// Keeps event calendars current. Every few seconds it draws the calendars
// that asked for it (an event changed, someone RSVPed, the dashboard saved),
// sends the reminders that are due and moves repeating events on to their
// next date. Once a minute it redraws calendars whose day changed (so today's
// ring moves at midnight in the calendar's time zone, and the month turns
// over), and it forgets one-off events that ended over 30 days ago.

import { servesGuild } from "../guilds/guildScope.js";
import { DEFAULT_DM_LEAD_MINUTES, KEEP_ENDED_MS } from "./calendars.js";
import { calendarsOf } from "./options.js";
import { dayKey, partsIn } from "./time.js";

// Options:
//   client, calendars (events/calendars.js), guildSettings, logger
export function createEventScheduler({ client, calendars, guildSettings, logger, intervalMs = 5000, dayCheckMs = 60_000, now = Date.now }) {
  const { store } = calendars;
  let timer;
  let running = false;
  let lastDayCheck = 0;

  async function drawDue() {
    for (const post of store.dueRefreshes(now()).filter((row) => servesGuild(row.guildId))) {
      const guild = client.guilds.cache.get(post.guildId);
      if (!guild) {
        store.clearRefresh(post.guildId, post.calendarId, now());
        continue;
      }
      await calendars.refresh(guild, post.calendarId).catch((error) => {
        store.clearRefresh(post.guildId, post.calendarId, now());
        logger.error("Drawing an event calendar crashed", { guildId: post.guildId, calendarId: post.calendarId, error });
      });
    }
  }

  async function sendReminders() {
    for (const event of store.remindable(now(), DEFAULT_DM_LEAD_MINUTES).filter((row) => servesGuild(row.guildId))) {
      const guild = client.guilds.cache.get(event.guildId);
      if (!guild) {
        store.markReminded(event.id);
        continue;
      }
      await calendars.remind(guild, event).catch((error) => {
        store.markReminded(event.id);
        logger.error("Sending an event reminder crashed", { guildId: event.guildId, event: event.id, error });
      });
    }
  }

  async function moveRepeatsOn() {
    for (const event of store.repeatingEnded(now()).filter((row) => servesGuild(row.guildId))) {
      await calendars.moveOn(client.guilds.cache.get(event.guildId), event).catch((error) => logger.error("Moving a repeating event on crashed", { guildId: event.guildId, event: event.id, error }));
    }
  }

  // What the dashboard asked for: Discord events to change or delete.
  async function syncDiscordEvents() {
    for (const event of store.discordDirty().filter((row) => servesGuild(row.guildId))) {
      store.clearDiscordDirty(event.id);
      const guild = client.guilds.cache.get(event.guildId);
      if (guild) {
        await calendars.syncDiscordEvent(guild, event);
      }
    }
    for (const { guildId, discordEventId } of store.queuedDiscordDeletes().filter((row) => servesGuild(row.guildId))) {
      store.doneDiscordDelete(guildId, discordEventId);
      await client.guilds.cache.get(guildId)?.scheduledEvents.delete(discordEventId).catch(() => {});
    }
  }

  // Calendars removed on the dashboard lose their message and events.
  async function removeDeleted() {
    for (const post of store.posts().filter((row) => servesGuild(row.guildId))) {
      const guild = client.guilds.cache.get(post.guildId);
      if (guild && !calendarsOf(guildSettings, guild.id).calendars.some((calendar) => calendar.id === post.calendarId)) {
        await calendars.removeCalendar(guild, post.calendarId).catch((error) => logger.warn("Couldn't clear a removed calendar", { guildId: guild.id, calendarId: post.calendarId, error }));
      }
    }
  }

  // Calendars showing yesterday (or drawn before a setting changed their
  // channel) are asked to redraw.
  function checkDays() {
    for (const guild of client.guilds.cache.values()) {
      if (!servesGuild(guild.id)) {
        continue;
      }
      for (const calendar of calendarsOf(guildSettings, guild.id).calendars) {
        const post = store.post(guild.id, calendar.id);
        const today = dayKey(partsIn(now(), calendar.timeZone));
        // One the dashboard just added has no message yet.
        if (!post || (post.refreshAt === null && (post.shownDay !== today || post.channelId !== calendar.channelId))) {
          store.requestRefresh(guild.id, calendar.id, now());
        }
      }
    }
    store.deleteEndedBefore(now() - KEEP_ENDED_MS);
  }

  async function sweep() {
    if (running) {
      return;
    }
    running = true;
    try {
      // The dashboard may have just added or removed a calendar.
      guildSettings.reloadIfChanged?.();
      if (now() - lastDayCheck >= dayCheckMs) {
        lastDayCheck = now();
        checkDays();
        await removeDeleted();
      }
      await syncDiscordEvents();
      await moveRepeatsOn();
      await sendReminders();
      await drawDue();
    } finally {
      running = false;
    }
  }

  return {
    sweep,
    start() {
      if (timer) {
        return;
      }
      const run = () => sweep().catch((error) => logger.error("Checking event calendars crashed", { error }));
      run();
      timer = setInterval(run, intervalMs);
      timer.unref?.();
    },
    stop() {
      clearInterval(timer);
      timer = undefined;
    },
  };
}
