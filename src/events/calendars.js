// Event calendars: the calendar message (a month picture, the month's events
// and buttons), event cards with RSVP buttons, reminders, repeating events
// and Discord's own Events.
//
// Each calendar is one message the bot keeps up to date in the calendar's
// channel. It always shows the current month. ◀ and ▶ on it open a private
// copy that the member can page through, so nobody changes what everyone
// else sees. Picking an event in the menu opens its card, with the RSVP
// buttons.
//
// Anything that changes what a calendar shows asks for a redraw
// (store.requestRefresh); the scheduler (eventScheduler.js) draws it a few
// seconds later, so a burst of RSVPs is one edit, and changes made on the
// dashboard (another process) reach Discord the same way.
//
// Pro extras (plans/): repeating events, attendee caps with a waitlist, DM
// reminders, a matching Discord event, Pro themes and a custom accent. A
// server that loses Pro keeps its events; the extras stop being offered.

import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  GuildScheduledEventEntityType,
  GuildScheduledEventPrivacyLevel,
  PermissionFlagsBits,
  RESTJSONErrorCodes,
  StringSelectMenuBuilder,
} from "discord.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { isModerator } from "../moderation/checks.js";
import { Plan, planOf } from "../plans/plans.js";
import { getDiscordErrorCode, isPermissionError } from "../utils/discordErrors.js";
import { sendDm } from "../utils/dms.js";
import { KeyedLock } from "../utils/keyedLock.js";
import { pingMentions } from "../utils/pingRoles.js";
import { discordTimestamp } from "../utils/timestamps.js";
import { renderCalendar } from "./calendarImage.js";
import { Rsvp } from "./eventStore.js";
import { CALENDAR_THEMES, calendarsOf, findCalendar, lookFor } from "./options.js";
import { addMonths, catchUp, dayKey, monthKey, monthRange, monthsBetween, nextOccurrence, occurrencesBetween, partsIn, Repeat } from "./time.js";

export const NAV_PREFIX = "cal:nav:"; // cal:nav:<calendar>:<YYYY-MM | now>
export const PICK_PREFIX = "cal:pick:"; // cal:pick:<calendar>, the value is an event's ID
export const RSVP_PREFIX = "cal:rsvp:"; // cal:rsvp:<event>:<going | maybe | no | clear>
export const DM_PREFIX = "cal:dm:"; // cal:dm:<event>

export const IMAGE_NAME = "calendar.png";
// How far members can page from the current month.
export const MONTHS_BACK = 3;
export const MONTHS_AHEAD = 12;
// Events listed under the picture, and names listed on an event's card.
export const LISTED_EVENTS = 12;
export const LISTED_NAMES = 20;
// A burst of RSVPs is drawn once, this long after the first.
export const REFRESH_DELAY_MS = 5000;
// DM reminders for events without a channel reminder go out this early.
export const DEFAULT_DM_LEAD_MINUTES = 30;
// One-off events are forgotten this long after they end.
export const KEEP_ENDED_MS = 30 * 24 * 60 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;
const MENU_SIZE = 25;

const hexToInt = (hex) => Number.parseInt(hex.slice(1), 16);
const cut = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

// Whether this member may add, edit and delete events: Manage Server, Manage
// Events, the staff role, or one of the server's event manager roles.
export function canManageEvents(interaction, guildSettings) {
  if (interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) || interaction.memberPermissions?.has(PermissionFlagsBits.ManageEvents)) {
    return true;
  }
  if (isModerator(interaction, PermissionFlagsBits.ManageGuild, guildSettings)) {
    return true;
  }
  const roles = interaction.member?.roles?.cache;
  return calendarsOf(guildSettings, interaction.guildId).managerRoleIds.some((id) => roles?.has(id));
}

export const isPro = (guildId) => planOf(guildId) === Plan.PRO;

// What a Pro-only choice on an event needs Pro for, or null. `before` is the
// event as saved (an edit keeps what it already had).
export function proProblem(event, before, guildId) {
  if (isPro(guildId)) {
    return null;
  }
  if (event.repeat !== Repeat.NONE && before?.repeat !== event.repeat) {
    return "eventProRepeat";
  }
  if (event.capacity !== null && before?.capacity !== event.capacity) {
    return "eventProCapacity";
  }
  if (event.discordSync && !before?.discordSync) {
    return "eventProDiscord";
  }
  return null;
}

// Options:
//   store (EventStore), guildSettings, logger, forcedLanguage, now
//   render   draws the month picture (tests pass a stand-in)
//   dm       sends a DM (utils/dms.js sendDm)
export function createCalendars({ store, guildSettings, logger, forcedLanguage, now = Date.now, render = renderCalendar, dm = sendDm }) {
  const locks = new KeyedLock();
  const languageOf = (guild) => pickLanguage(guild?.preferredLocale, forcedLanguage);

  const currentMonth = (calendar) => {
    const { year, month } = partsIn(now(), calendar.timeZone);
    return { year, month };
  };

  // Every event date of a calendar from `from` to `to`: [{ event, startsAt }].
  function occurrences(guildId, calendar, from, to) {
    return store
      .list(guildId, calendar.id)
      .flatMap((event) => occurrencesBetween(event, from, to, calendar.timeZone).map((startsAt) => ({ event, startsAt })))
      .sort((a, b) => a.startsAt - b.startsAt || a.event.id - b.event.id);
  }

  // The calendar's message for a month: the picture, the month's events and
  // the buttons. `browsing` is a member's private copy (it has a Today button).
  async function monthView(guild, calendar, month, { language = languageOf(guild), browsing = false } = {}) {
    const text = (key, values) => translate(language, key, values);
    const at = now();
    const look = lookFor(calendar, guild.id);
    const range = monthRange(month, calendar.timeZone);
    const all = occurrences(guild.id, calendar, range.start - 7 * DAY_MS, range.end + 7 * DAY_MS);
    const image = await render({
      month,
      occurrences: all.map(({ event, startsAt }) => ({ eventId: event.id, title: event.title, startsAt })),
      look,
      name: calendar.name,
      timeZone: calendar.timeZone,
      now: at,
      language,
    });

    const thisMonth = currentMonth(calendar);
    const offset = monthsBetween(thisMonth, month);
    // In the month people are in, what's over is left off the list.
    const listed = all.filter(({ event, startsAt }) => startsAt >= range.start && startsAt < range.end && (offset !== 0 || startsAt + event.durationMs > at));
    const lines = listed.slice(0, LISTED_EVENTS).map(({ event, startsAt }) => {
      const going = startsAt === event.startsAt ? store.counts(event.id).going : 0;
      return `${discordTimestamp(startsAt, "d")} ${discordTimestamp(startsAt, "t")} · **${cut(event.title, 80)}**${going > 0 ? ` · ${text("calGoingCount", { count: going })}` : ""}`;
    });
    if (listed.length > LISTED_EVENTS) {
      lines.push(text("calMoreEvents", { count: listed.length - LISTED_EVENTS }));
    }
    const monthName = new Intl.DateTimeFormat(language, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(month.year, month.month - 1, 1)));
    const embed = new EmbedBuilder()
      .setColor(hexToInt(look.accent ?? CALENDAR_THEMES[look.theme].accent))
      .setTitle(cut(`${look.title ?? calendar.name} · ${monthName}`, 256))
      .setDescription(lines.length > 0 ? lines.join("\n") : text(offset === 0 ? "calNothingLeft" : "calNothingPlanned"))
      .setImage(`attachment://${IMAGE_NAME}`)
      .setFooter({ text: text(listed.length > 0 ? "calFooterPick" : "calFooter", { zone: calendar.timeZone }) });

    const navButton = (target, label, emoji, disabled = false) => {
      const button = new ButtonBuilder().setCustomId(`${NAV_PREFIX}${calendar.id}:${target}`).setStyle(ButtonStyle.Secondary).setDisabled(disabled);
      return emoji ? button.setEmoji(emoji).setLabel(label) : button.setLabel(label);
    };
    const previous = addMonths(month, -1);
    const next = addMonths(month, 1);
    const shortMonth = (value) => new Intl.DateTimeFormat(language, { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(value.year, value.month - 1, 1)));
    const buttons = [navButton(monthKey(previous), shortMonth(previous), "◀️", offset <= -MONTHS_BACK)];
    if (browsing) {
      buttons.push(navButton("now", text("calToday"), null, offset === 0));
    }
    buttons.push(navButton(monthKey(next), shortMonth(next), "▶️", offset >= MONTHS_AHEAD));
    const components = [new ActionRowBuilder().addComponents(...buttons)];

    // One menu entry per event with a date this month that isn't over.
    const pickable = [];
    for (const { event, startsAt } of all) {
      if (startsAt >= range.start && startsAt < range.end && startsAt + event.durationMs > at && !pickable.some((entry) => entry.event.id === event.id)) {
        pickable.push({ event, startsAt });
      }
    }
    if (pickable.length > 0) {
      const dateFormat = new Intl.DateTimeFormat(language, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hourCycle: look.clock === "24" ? "h23" : "h12", timeZone: calendar.timeZone });
      components.push(
        new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(`${PICK_PREFIX}${calendar.id}`)
            .setPlaceholder(text("calPickPlaceholder"))
            .addOptions(
              pickable.slice(0, MENU_SIZE).map(({ event }) => ({
                label: cut(event.title, 100),
                // The card is for the event's next date, so that's the one shown.
                description: cut(`${dateFormat.format(new Date(event.startsAt))}${event.repeat === Repeat.NONE ? "" : ` · ${text(`eventRepeat_${event.repeat}`)}`}`, 100),
                value: String(event.id),
              })),
            ),
        ),
      );
    }
    return { embeds: [embed], components, files: [new AttachmentBuilder(image, { name: IMAGE_NAME })], allowedMentions: { parse: [] } };
  }

  // An event's card. `viewerId`: whose private copy this is (it shows their
  // answer and their own buttons); none for a card everyone sees.
  function eventCard(guild, event, { language = languageOf(guild), viewerId = null, note = null } = {}) {
    const text = (key, values) => translate(language, key, values);
    const options = calendarsOf(guildSettings, guild.id);
    const calendar = findCalendar(options, event.calendarId);
    const look = calendar ? lookFor(calendar, guild.id) : null;
    const rsvps = store.rsvps(event.id);
    const ids = (status) => rsvps.filter((entry) => entry.status === status).map((entry) => entry.userId);
    const going = ids(Rsvp.GOING);
    const maybe = ids(Rsvp.MAYBE);
    const declined = ids(Rsvp.NO);
    const waiting = ids(Rsvp.WAITLIST);
    const over = event.endsAt <= now();
    const names = (list) => {
      const shown = list.slice(0, LISTED_NAMES).map((id) => `<@${id}>`);
      return [...shown, ...(list.length > shown.length ? [text("calMoreNames", { count: list.length - shown.length })] : [])].join(", ");
    };

    const when = `${discordTimestamp(event.startsAt, "F")} – ${discordTimestamp(event.endsAt, "t")} (${discordTimestamp(event.startsAt, "R")})`;
    const embed = new EmbedBuilder()
      .setColor(look ? hexToInt(look.accent ?? CALENDAR_THEMES[look.theme].accent) : 0xc084fc)
      .setTitle(cut(`📅 ${event.title}`, 256))
      .addFields({ name: text("eventWhen"), value: event.repeat === Repeat.NONE ? when : `${when}\n${text(`eventRepeat_${event.repeat}`)}` });
    if (event.description) {
      embed.setDescription(cut(event.description, 4000));
    }
    if (event.location) {
      embed.addFields({ name: text("eventWhere"), value: cut(event.location, 1024) });
    }
    embed.addFields({
      name: event.capacity === null ? text("eventGoing", { count: going.length }) : text("eventGoingOf", { count: going.length, max: event.capacity }),
      value: going.length > 0 ? cut(names(going), 1024) : text("eventNobodyYet"),
    });
    const others = [
      ...(maybe.length > 0 ? [text("eventMaybeCount", { count: maybe.length })] : []),
      ...(declined.length > 0 ? [text("eventNoCount", { count: declined.length })] : []),
      ...(waiting.length > 0 ? [text("eventWaitlistCount", { count: waiting.length })] : []),
    ];
    if (others.length > 0) {
      embed.addFields({ name: text("eventOthers"), value: others.join(" · ") });
    }
    embed.setFooter({ text: `${calendar?.name ?? text("calendarGone")} · #${event.id}` });

    const mine = viewerId ? rsvps.find((entry) => entry.userId === viewerId) : undefined;
    const choice = (status, key, emoji) =>
      new ButtonBuilder()
        .setCustomId(`${RSVP_PREFIX}${event.id}:${status}`)
        .setEmoji(emoji)
        .setLabel(text(key))
        .setStyle(mine && (mine.status === status || (status === Rsvp.GOING && mine.status === Rsvp.WAITLIST)) ? ButtonStyle.Primary : ButtonStyle.Secondary)
        .setDisabled(over);
    const full = event.capacity !== null && going.length >= event.capacity && mine?.status !== Rsvp.GOING;
    const components = [
      new ActionRowBuilder().addComponents(choice(Rsvp.GOING, full ? "eventJoinWaitlist" : "eventGoingButton", "✅"), choice(Rsvp.MAYBE, "eventMaybeButton", "❔"), choice(Rsvp.NO, "eventNoButton", "❌")),
    ];
    if (mine && !over) {
      const own = [new ButtonBuilder().setCustomId(`${RSVP_PREFIX}${event.id}:clear`).setLabel(text("eventClearButton")).setStyle(ButtonStyle.Secondary)];
      if (isPro(guild.id) && mine.status !== Rsvp.NO) {
        own.unshift(
          new ButtonBuilder()
            .setCustomId(`${DM_PREFIX}${event.id}`)
            .setEmoji("🔔")
            .setLabel(text(mine.dmReminder ? "eventDmOn" : "eventDmOff"))
            .setStyle(mine.dmReminder ? ButtonStyle.Success : ButtonStyle.Secondary),
        );
      }
      components.push(new ActionRowBuilder().addComponents(...own));
    }
    const status = mine ? text(`eventYour_${mine.status}`, mine.status === Rsvp.WAITLIST ? { place: waiting.indexOf(viewerId) + 1 } : {}) : null;
    const content = [note, over ? text("eventOver") : status].filter(Boolean).join("\n");
    return { content: content || undefined, embeds: [embed], components, allowedMentions: { parse: [] } };
  }

  // Draws the calendar in its channel: edits its message, or posts it when
  // there's none (or it was deleted). Returns { status } with "posted",
  // "updated", "gone" (the calendar was removed), "noChannel" or "noAccess".
  function refresh(guild, calendarId) {
    return locks.run(`${guild.id}:${calendarId}`, async () => {
      const startedAt = now();
      const calendar = findCalendar(calendarsOf(guildSettings, guild.id), calendarId);
      const post = store.post(guild.id, calendarId);
      if (!calendar) {
        if (post?.messageId && post.channelId) {
          await guild.channels.cache.get(post.channelId)?.messages?.delete(post.messageId).catch(() => {});
        }
        store.deletePost(guild.id, calendarId);
        return { status: "gone" };
      }
      const shownDay = dayKey(partsIn(startedAt, calendar.timeZone));
      let messageId = post?.messageId ?? null;
      // Noted as tried today, so a calendar the bot can't post isn't tried
      // again every minute: only when something changes, or tomorrow.
      const gaveUp = (status) => {
        store.setPost({ guildId: guild.id, calendarId, channelId: calendar.channelId, messageId: post?.channelId === calendar.channelId ? messageId : null, shownDay });
        return { status };
      };
      const channel = guild.channels.cache.get(calendar.channelId) ?? (await guild.channels.fetch(calendar.channelId).catch(() => null));
      if (!channel?.isTextBased?.()) {
        return gaveUp("noChannel");
      }
      const payload = await monthView(guild, calendar, currentMonth(calendar));
      // Moved to another channel: the old message goes.
      if (messageId && post.channelId !== calendar.channelId) {
        await guild.channels.cache.get(post.channelId)?.messages?.delete(messageId).catch(() => {});
        messageId = null;
      }
      try {
        let status = "updated";
        if (messageId) {
          try {
            await channel.messages.edit(messageId, { ...payload, attachments: [] });
          } catch (error) {
            if (getDiscordErrorCode(error) !== RESTJSONErrorCodes.UnknownMessage) {
              throw error;
            }
            messageId = null;
          }
        }
        if (!messageId) {
          messageId = (await channel.send(payload)).id;
          status = "posted";
        }
        store.setPost({ guildId: guild.id, calendarId, channelId: calendar.channelId, messageId, shownDay }, startedAt);
        return { status, messageId, channelId: calendar.channelId };
      } catch (error) {
        if (isPermissionError(error)) {
          logger.warn("Couldn't draw an event calendar: the bot can't post in its channel", { guildId: guild.id, calendarId, channelId: calendar.channelId });
          return gaveUp("noAccess");
        }
        gaveUp("failed");
        throw error;
      }
    });
  }

  const refreshSoon = (guildId, calendarId, delay = REFRESH_DELAY_MS) => store.requestRefresh(guildId, calendarId, now() + delay);

  // Keeps Discord's own event for `event` in step: made, changed or removed.
  // Returns null, or "permission" when the bot lacks Manage Events.
  async function syncDiscordEvent(guild, event) {
    const wanted = event.discordSync && isPro(guild.id) && event.startsAt > now();
    try {
      if (!wanted) {
        // One that already started is Discord's to end; an unwanted one goes.
        if (event.discordEventId && !event.discordSync) {
          await guild.scheduledEvents.delete(event.discordEventId).catch(() => {});
          store.setDiscordEvent(event.id, null);
        }
        return null;
      }
      const calendar = findCalendar(calendarsOf(guildSettings, guild.id), event.calendarId);
      const details = {
        name: cut(event.title, 100),
        description: event.description ? cut(event.description, 1000) : undefined,
        scheduledStartTime: new Date(event.startsAt),
        scheduledEndTime: new Date(event.endsAt),
        privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly,
        entityType: GuildScheduledEventEntityType.External,
        entityMetadata: { location: cut(event.location ?? `#${guild.channels.cache.get(calendar?.channelId)?.name ?? guild.name}`, 100) },
      };
      if (event.discordEventId) {
        try {
          await guild.scheduledEvents.edit(event.discordEventId, details);
          return null;
        } catch (error) {
          if (getDiscordErrorCode(error) !== RESTJSONErrorCodes.UnknownGuildScheduledEvent) {
            throw error;
          }
        }
      }
      const created = await guild.scheduledEvents.create(details);
      store.setDiscordEvent(event.id, created.id);
      return null;
    } catch (error) {
      if (isPermissionError(error)) {
        return "permission";
      }
      logger.warn("Couldn't keep an event's Discord event in step", { guildId: guild.id, event: event.id, error });
      return "failed";
    }
  }

  async function removeDiscordEvent(guild, event) {
    if (event.discordEventId) {
      await guild.scheduledEvents.delete(event.discordEventId).catch(() => {});
    }
  }

  // Tells someone a spot opened up for them. Never throws.
  async function tellPromoted(guild, event, userId) {
    try {
      const user = await guild.client.users.fetch(userId);
      const language = languageOf(guild);
      await dm(user, { content: translate(language, "eventPromotedDm", { event: event.title, server: guild.name, when: discordTimestamp(event.startsAt, "F") }), allowedMentions: { parse: [] } });
    } catch (error) {
      logger.debug("Couldn't DM someone that a spot opened up", { guildId: guild.id, event: event.id, error });
    }
  }

  // Saves a member's answer ("going", "maybe", "no" or "clear"). Returns
  // { status } (null when cleared), or { refused: "over" }.
  async function answer(guild, event, userId, choice) {
    if (event.endsAt <= now()) {
      return { refused: "over" };
    }
    const outcome = choice === "clear" ? { status: null, ...store.removeRsvp(event, userId) } : store.setRsvp(event, userId, choice, now());
    if (outcome.promoted) {
      await tellPromoted(guild, event, outcome.promoted);
    }
    refreshSoon(guild.id, event.calendarId);
    return { status: outcome.status };
  }

  // The reminder for an event that starts soon: a post in the calendar's
  // reminder channel (when the event has one set), and DMs to people going
  // or maybe who asked for one (Pro).
  async function remind(guild, event) {
    const calendar = findCalendar(calendarsOf(guildSettings, guild.id), event.calendarId);
    const language = languageOf(guild);
    store.markReminded(event.id);
    if (!calendar) {
      return;
    }
    if (event.remindMinutes !== null) {
      const channelId = calendar.reminderChannelId ?? calendar.channelId;
      const channel = guild.channels.cache.get(channelId);
      if (channel?.isTextBased?.()) {
        const ping = pingMentions(event.pingRoleIds, guild.id, { everyone: false });
        const card = eventCard(guild, event, { language });
        const line = translate(language, "eventReminder", { event: event.title, when: discordTimestamp(event.startsAt, "R") });
        await channel
          .send({ ...card, content: [ping.text, line].filter(Boolean).join(" "), allowedMentions: ping.allowedMentions })
          .catch((error) => logger.warn("Couldn't post an event reminder", { guildId: guild.id, event: event.id, channelId, error: error.message }));
      }
    }
    if (!isPro(guild.id)) {
      return;
    }
    const post = store.post(guild.id, calendar.id);
    const link = post?.messageId ? `https://discord.com/channels/${guild.id}/${post.channelId}/${post.messageId}` : null;
    for (const entry of store.rsvps(event.id)) {
      if (!entry.dmReminder || (entry.status !== Rsvp.GOING && entry.status !== Rsvp.MAYBE)) {
        continue;
      }
      try {
        const user = await guild.client.users.fetch(entry.userId);
        const content = [translate(language, "eventReminderDm", { event: event.title, server: guild.name, when: discordTimestamp(event.startsAt, "R") }), link].filter(Boolean).join("\n");
        await dm(user, { content, allowedMentions: { parse: [] } });
      } catch (error) {
        logger.debug("Couldn't DM an event reminder", { guildId: guild.id, event: event.id, error });
      }
    }
  }

  // Moves a repeating event whose date is over on to its next one.
  async function moveOn(guild, event) {
    const calendar = findCalendar(calendarsOf(guildSettings, guild.id), event.calendarId);
    const timeZone = calendar?.timeZone ?? "UTC";
    const following = nextOccurrence(event.startsAt, event.repeat, timeZone, event.repeatDay);
    if (following === undefined) {
      return;
    }
    const startsAt = catchUp({ ...event, startsAt: following }, now(), timeZone) ?? following;
    store.advance(event.id, startsAt);
    if (guild && calendar) {
      await syncDiscordEvent(guild, store.get(event.id));
      refreshSoon(guild.id, calendar.id, 0);
    }
  }

  // Removes a calendar's message and everything on it (the setting is the
  // caller's to change). Returns how many events went.
  async function removeCalendar(guild, calendarId) {
    const post = store.post(guild.id, calendarId);
    const events = store.deleteCalendar(guild.id, calendarId);
    for (const event of events) {
      await removeDiscordEvent(guild, event);
    }
    if (post?.messageId && post.channelId) {
      await guild.channels.cache.get(post.channelId)?.messages?.delete(post.messageId).catch(() => {});
    }
    return events.length;
  }

  return {
    store,
    monthView,
    eventCard,
    refresh,
    refreshSoon,
    syncDiscordEvent,
    removeDiscordEvent,
    answer,
    remind,
    moveOn,
    removeCalendar,
    currentMonth,
    languageOf,
    // Events.MessageDelete: a deleted calendar comes back (use /calendar
    // remove to take one down).
    messageDeleted(message) {
      const post = message?.id ? store.postByMessage(message.id) : undefined;
      if (post) {
        store.setPost({ ...post, messageId: null });
        store.requestRefresh(post.guildId, post.calendarId, now() + REFRESH_DELAY_MS);
      }
    },
  };
}
