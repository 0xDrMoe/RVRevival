// Event calendars (events/calendars.js): /calendar sets them up, /event runs
// what's on them, and the calendar's buttons and menu let members browse and
// RSVP.
//
// Manage Server or the staff role:
//   /calendar create channel [name] [timezone] [theme]   post a new calendar
//   /calendar edit calendar [name] [channel] [timezone] [reminder-channel]
//   /calendar look calendar [theme] [accent] [title] [week-start] [clock]
//   /calendar manager role          add or remove an event manager role
//   /calendar list                  the calendars and who manages events
//   /calendar refresh calendar      draw it again now
//   /calendar remove calendar       delete it and its events
//
// Event managers (Manage Server, Manage Events, the staff role or an event
// manager role):
//   /event create title date time [duration] [calendar] [description]
//                 [location] [reminder] [ping] [repeat] [capacity] [discord-event]
//   /event edit event [...the same, plus clear]
//   /event delete event
//   /event announce event [channel]   post the event's card with RSVP buttons
//   /event attendees event            everyone who answered
//
// Everyone:
//   /event list [calendar]    what's coming up
//   /event info event         the event's card, with the RSVP buttons
//
// Repeating events, attendee caps (with a waitlist), DM reminders, a matching
// Discord event, Pro themes and a custom accent are Pro extras.

import { ChannelType, InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { isValidTimeZone } from "../birthdays/birthdays.js";
import { canManageEvents, DM_PREFIX, isPro, MONTHS_AHEAD, MONTHS_BACK, NAV_PREFIX, PICK_PREFIX, proProblem, RSVP_PREFIX } from "../events/calendars.js";
import { checkEvent, InvalidEvent, MAX_CAPACITY, MAX_DESCRIPTION, MAX_LOCATION, MAX_TITLE } from "../events/eventInput.js";
import { Rsvp, RSVP_CHOICES } from "../events/eventStore.js";
import {
  CALENDAR_THEMES,
  calendarsOf,
  checkLook,
  Clock,
  DEFAULT_LOOK,
  DEFAULT_TIME_ZONE,
  findCalendar,
  InvalidCalendars,
  MAX_CALENDAR_NAME,
  MAX_CALENDAR_TITLE,
  MAX_MANAGER_ROLES,
  newCalendarId,
  THEME_NAMES,
  WeekStart,
} from "../events/options.js";
import { monthsBetween, parseMonthKey, Repeat, REPEATS } from "../events/time.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { findTimeZone, suggestTimeZones } from "../members/timeZones.js";
import { isModerator } from "../moderation/checks.js";
import { limitOf, limitValues, planOf } from "../plans/plans.js";
import { Setting } from "../settings/guildSettings.js";
import { parseDuration } from "../utils/duration.js";
import { discordTimestamp } from "../utils/timestamps.js";
import { withDescription } from "./moderation.js";

const POSTING = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const POST_PERMISSIONS = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles];
const CARD_PERMISSIONS = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks];
const MEMBER_SUBCOMMANDS = new Set(["list", "info"]);
const CLEARABLE = ["description", "location", "reminder", "ping", "capacity"];
const LISTED = 15;

const choices = (values, labels = {}) => values.map((value) => ({ name: labels[value] ?? value, value }));
const REPEAT_LABELS = { none: "Doesn't repeat", daily: "Every day", weekly: "Every week", biweekly: "Every 2 weeks", monthly: "Every month" };

export function buildCalendarCommandData() {
  const command = new SlashCommandBuilder().setName("calendar").setContexts(InteractionContextType.Guild).setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);
  const calendarOption = (option) => withDescription(option.setName("calendar"), "calendarOptionDescription").setRequired(true).setAutocomplete(true);
  const channelOption = (option, key = "calendarChannelOption") => withDescription(option.setName("channel"), key).addChannelTypes(...POSTING);
  const zoneOption = (option) => withDescription(option.setName("timezone"), "calendarTimezoneOption").setAutocomplete(true).setMaxLength(60);
  const themeOption = (option) => withDescription(option.setName("theme"), "calendarThemeOption").addChoices(...THEME_NAMES.map((name) => ({ name: CALENDAR_THEMES[name].pro ? `${name} (Pro)` : name, value: name })));
  return withDescription(command, "calendarCommandDescription")
    .addSubcommand((sub) =>
      withDescription(sub.setName("create"), "calendarCreateDescription")
        .addChannelOption((option) => channelOption(option).setRequired(true))
        .addStringOption((option) => withDescription(option.setName("name"), "calendarNameOption").setMaxLength(MAX_CALENDAR_NAME))
        .addStringOption(zoneOption)
        .addStringOption(themeOption),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("edit"), "calendarEditDescription")
        .addStringOption(calendarOption)
        .addStringOption((option) => withDescription(option.setName("name"), "calendarNameOption").setMaxLength(MAX_CALENDAR_NAME))
        .addChannelOption((option) => channelOption(option, "calendarMoveChannelOption"))
        .addStringOption(zoneOption)
        .addChannelOption((option) => withDescription(option.setName("reminder-channel"), "calendarReminderChannelOption").addChannelTypes(...POSTING)),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("look"), "calendarLookDescription")
        .addStringOption(calendarOption)
        .addStringOption(themeOption)
        .addStringOption((option) => withDescription(option.setName("accent"), "calendarAccentOption").setMaxLength(7))
        .addStringOption((option) => withDescription(option.setName("title"), "calendarTitleOption").setMaxLength(MAX_CALENDAR_TITLE))
        .addStringOption((option) => withDescription(option.setName("week-start"), "calendarWeekStartOption").addChoices(...choices(Object.values(WeekStart), { sunday: "Sunday", monday: "Monday" })))
        .addStringOption((option) => withDescription(option.setName("clock"), "calendarClockOption").addChoices({ name: "12-hour (6:30pm)", value: Clock.H12 }, { name: "24-hour (18:30)", value: Clock.H24 })),
    )
    .addSubcommand((sub) => withDescription(sub.setName("manager"), "calendarManagerDescription").addRoleOption((option) => withDescription(option.setName("role"), "calendarManagerRoleOption").setRequired(true)))
    .addSubcommand((sub) => withDescription(sub.setName("list"), "calendarListDescription"))
    .addSubcommand((sub) => withDescription(sub.setName("refresh"), "calendarRefreshDescription").addStringOption(calendarOption))
    .addSubcommand((sub) => withDescription(sub.setName("remove"), "calendarRemoveDescription").addStringOption(calendarOption))
    .toJSON();
}

export function buildEventCommandData() {
  const command = new SlashCommandBuilder().setName("event").setContexts(InteractionContextType.Guild);
  const eventOption = (option) => withDescription(option.setName("event"), "eventOptionDescription").setRequired(true).setAutocomplete(true);
  // The options /event create and /event edit share, after their own first ones.
  const details = (sub, required) =>
    sub
      .addStringOption((option) => withDescription(option.setName("title"), "eventTitleOption").setRequired(required).setMaxLength(MAX_TITLE))
      .addStringOption((option) => withDescription(option.setName("date"), "eventDateOption").setRequired(required).setMaxLength(10))
      .addStringOption((option) => withDescription(option.setName("time"), "eventTimeOption").setRequired(required).setMaxLength(8))
      .addStringOption((option) => withDescription(option.setName("duration"), "eventDurationOption").setMaxLength(12))
      .addStringOption((option) => withDescription(option.setName("calendar"), "eventCalendarOption").setAutocomplete(true))
      .addStringOption((option) => withDescription(option.setName("description"), "eventDescriptionOption").setMaxLength(MAX_DESCRIPTION))
      .addStringOption((option) => withDescription(option.setName("location"), "eventLocationOption").setMaxLength(MAX_LOCATION))
      .addStringOption((option) => withDescription(option.setName("reminder"), "eventReminderOption").setMaxLength(12))
      .addRoleOption((option) => withDescription(option.setName("ping"), "eventPingOption"))
      .addStringOption((option) => withDescription(option.setName("repeat"), "eventRepeatOption").addChoices(...choices(REPEATS, REPEAT_LABELS)))
      .addIntegerOption((option) => withDescription(option.setName("capacity"), "eventCapacityOption").setMinValue(1).setMaxValue(MAX_CAPACITY))
      .addBooleanOption((option) => withDescription(option.setName("discord-event"), "eventDiscordOption"));
  return withDescription(command, "eventCommandDescription")
    .addSubcommand((sub) => details(withDescription(sub.setName("create"), "eventCreateDescription"), true))
    .addSubcommand((sub) =>
      details(withDescription(sub.setName("edit"), "eventEditDescription").addIntegerOption(eventOption), false).addStringOption((option) =>
        withDescription(option.setName("clear"), "eventClearOption").addChoices(...choices(CLEARABLE)),
      ),
    )
    .addSubcommand((sub) => withDescription(sub.setName("delete"), "eventDeleteDescription").addIntegerOption(eventOption))
    .addSubcommand((sub) =>
      withDescription(sub.setName("announce"), "eventAnnounceDescription")
        .addIntegerOption(eventOption)
        .addChannelOption((option) => withDescription(option.setName("channel"), "eventAnnounceChannelOption").addChannelTypes(...POSTING)),
    )
    .addSubcommand((sub) => withDescription(sub.setName("attendees"), "eventAttendeesDescription").addIntegerOption(eventOption))
    .addSubcommand((sub) => withDescription(sub.setName("list"), "eventListDescription").addStringOption((option) => withDescription(option.setName("calendar"), "eventCalendarOption").setAutocomplete(true)))
    .addSubcommand((sub) => withDescription(sub.setName("info"), "eventInfoDescription").addIntegerOption(eventOption))
    .toJSON();
}

// Options:
//   calendars  events/calendars.js (only needed to run the commands, not to register them)
//   guildSettings, logger, forcedLanguage, now
export function createEventCommands({ calendars, guildSettings, logger, forcedLanguage, now = Date.now }) {
  const store = calendars?.store;

  // What every handler starts with: the reader's language and a way to answer.
  function replier(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const text = (key, values) => translate(language, key, values);
    const answer = async (status, key, values = {}) => {
      const payload = { content: text(key, values).slice(0, 2000), allowedMentions: { parse: [] } };
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(payload);
      } else {
        await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
      }
      return result(status, key, values);
    };
    return { language, text, answer };
  }

  const optionsOf = (guildId) => calendarsOf(guildSettings, guildId);
  const saveOptions = (guildId, options) =>
    options.calendars.length === 0 && options.managerRoleIds.length === 0 ? guildSettings.clear(guildId, Setting.CALENDARS) : guildSettings.set(guildId, Setting.CALENDARS, options);

  // The calendar typed or picked: by ID, else by name.
  function pickCalendar(options, typed) {
    const wanted = String(typed ?? "").trim().toLowerCase();
    return findCalendar(options, wanted) ?? options.calendars.find((calendar) => calendar.name.toLowerCase() === wanted);
  }

  const canPost = (guild, channel, permissions = POST_PERMISSIONS) => Boolean(channel && POSTING.includes(channel.type) && channel.permissionsFor(guild.members.me)?.has(permissions));

  // --- /calendar -------------------------------------------------------------------

  async function executeCalendar(interaction) {
    const { language, text, answer } = replier(interaction);
    if (!interaction.inCachedGuild()) {
      return answer(Status.REFUSED, "guildOnly");
    }
    if (!isModerator(interaction, PermissionFlagsBits.ManageGuild, guildSettings)) {
      return answer(Status.REFUSED, "modNoPermission", { permission: text("permManageGuild") });
    }
    const { guild } = interaction;
    const options = optionsOf(guild.id);
    const plan = planOf(guild.id);
    const sub = interaction.options.getSubcommand();

    const zoneFrom = (typed) => {
      if (typed === null) {
        return undefined;
      }
      const zone = findTimeZone(typed) ?? (isValidTimeZone(typed.trim()) ? typed.trim() : null);
      return zone;
    };
    // A look option that needs Pro, as a refusal key, or null.
    const lookFrom = (saved) => {
      const accent = interaction.options.getString("accent");
      const title = interaction.options.getString("title");
      const cleared = (value) => value !== null && ["none", "off", "default"].includes(value.trim().toLowerCase());
      return checkLook(
        {
          ...saved,
          theme: interaction.options.getString("theme") ?? saved.theme,
          accent: accent === null ? saved.accent : cleared(accent) ? null : accent.trim().startsWith("#") ? accent.trim() : `#${accent.trim()}`,
          title: title === null ? saved.title : cleared(title) ? null : title,
          weekStart: interaction.options.getString("week-start") ?? saved.weekStart,
          clock: interaction.options.getString("clock") ?? saved.clock,
        },
        { plan, saved },
      );
    };
    const lookRefusal = (error) => {
      if (!(error instanceof InvalidCalendars)) {
        throw error;
      }
      return answer(Status.REFUSED, /Pro extra/.test(error.message) ? "calendarProLook" : "calendarBadAccent");
    };

    if (sub === "list") {
      const lines = options.calendars.map((calendar) => {
        const count = store.list(guild.id, calendar.id).length;
        return text("calendarListLine", { name: calendar.name, channel: `<#${calendar.channelId}>`, zone: calendar.timeZone, theme: calendar.look.theme, count });
      });
      const managers = options.managerRoleIds.length > 0 ? options.managerRoleIds.map((id) => `<@&${id}>`).join(", ") : text("calendarNoManagers");
      return answer(Status.SUCCESS, "calendarList", {
        count: options.calendars.length,
        max: limitOf(guild.id, "calendars"),
        list: lines.length > 0 ? lines.join("\n") : text("calendarNone"),
        managers,
      });
    }

    if (sub === "manager") {
      const role = interaction.options.getRole("role", true);
      if (role.id === guild.id || role.managed) {
        return answer(Status.REFUSED, "calendarManagerBadRole");
      }
      const has = options.managerRoleIds.includes(role.id);
      if (!has && options.managerRoleIds.length >= MAX_MANAGER_ROLES) {
        return answer(Status.REFUSED, "calendarManagersFull", { max: MAX_MANAGER_ROLES });
      }
      await saveOptions(guild.id, { ...options, managerRoleIds: has ? options.managerRoleIds.filter((id) => id !== role.id) : [...options.managerRoleIds, role.id] });
      return answer(Status.SUCCESS, has ? "calendarManagerRemoved" : "calendarManagerAdded", { role: `<@&${role.id}>` });
    }

    if (sub === "create") {
      const channel = guild.channels.cache.get(interaction.options.getChannel("channel", true).id);
      if (!canPost(guild, channel)) {
        return answer(Status.REFUSED, "calendarCannotPost", { channel: `<#${channel?.id}>` });
      }
      if (options.calendars.length >= limitOf(guild.id, "calendars")) {
        return answer(Status.REFUSED, "calendarFull", limitValues(language, guild.id, "calendars"));
      }
      const typedZone = zoneFrom(interaction.options.getString("timezone"));
      if (typedZone === null) {
        return answer(Status.REFUSED, "calendarBadTimezone");
      }
      const timeZone = typedZone ?? DEFAULT_TIME_ZONE;
      let look;
      try {
        look = lookFrom(DEFAULT_LOOK);
      } catch (error) {
        return lookRefusal(error);
      }
      const name = interaction.options.getString("name")?.replace(/\s+/g, " ").trim() || text("calendarDefaultName");
      const calendar = { id: newCalendarId(), name: name.slice(0, MAX_CALENDAR_NAME), channelId: channel.id, reminderChannelId: null, timeZone, look };
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await saveOptions(guild.id, { ...options, calendars: [...options.calendars, calendar] });
      const drawn = await calendars.refresh(guild, calendar.id);
      if (drawn.status !== "posted" && drawn.status !== "updated") {
        const current = optionsOf(guild.id);
        await saveOptions(guild.id, { ...current, calendars: current.calendars.filter((entry) => entry.id !== calendar.id) });
        store.deletePost(guild.id, calendar.id);
        return answer(Status.FAILED, "calendarCannotPost", { channel: `<#${channel.id}>` });
      }
      return answer(Status.SUCCESS, "calendarCreated", { name: calendar.name, channel: `<#${channel.id}>`, zone: timeZone });
    }

    const calendar = pickCalendar(options, interaction.options.getString("calendar", true));
    if (!calendar) {
      return answer(Status.REFUSED, "calendarNotFound");
    }
    const values = { name: calendar.name, channel: `<#${calendar.channelId}>` };
    const replace = (changed) => saveOptions(guild.id, { ...options, calendars: options.calendars.map((entry) => (entry.id === calendar.id ? changed : entry)) });

    switch (sub) {
      case "edit": {
        const moved = interaction.options.getChannel("channel");
        const reminders = interaction.options.getChannel("reminder-channel");
        const zone = zoneFrom(interaction.options.getString("timezone"));
        const name = interaction.options.getString("name")?.replace(/\s+/g, " ").trim();
        if (!moved && !reminders && zone === undefined && !name) {
          return answer(Status.REFUSED, "calendarNothingToChange");
        }
        if (zone === null) {
          return answer(Status.REFUSED, "calendarBadTimezone");
        }
        if (moved && !canPost(guild, guild.channels.cache.get(moved.id))) {
          return answer(Status.REFUSED, "calendarCannotPost", { channel: `<#${moved.id}>` });
        }
        if (reminders && !canPost(guild, guild.channels.cache.get(reminders.id), CARD_PERMISSIONS)) {
          return answer(Status.REFUSED, "calendarCannotPost", { channel: `<#${reminders.id}>` });
        }
        const changed = {
          ...calendar,
          name: name ? name.slice(0, MAX_CALENDAR_NAME) : calendar.name,
          channelId: moved?.id ?? calendar.channelId,
          // Picking the calendar's own channel means "no separate channel".
          reminderChannelId: reminders ? (reminders.id === (moved?.id ?? calendar.channelId) ? null : reminders.id) : calendar.reminderChannelId,
          timeZone: zone ?? calendar.timeZone,
        };
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await replace(changed);
        await calendars.refresh(guild, calendar.id);
        return answer(Status.SUCCESS, "calendarEdited", {
          name: changed.name,
          channel: `<#${changed.channelId}>`,
          zone: changed.timeZone,
          reminders: `<#${changed.reminderChannelId ?? changed.channelId}>`,
        });
      }
      case "look": {
        let look;
        try {
          look = lookFrom(calendar.look);
        } catch (error) {
          return lookRefusal(error);
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await replace({ ...calendar, look });
        await calendars.refresh(guild, calendar.id);
        return answer(Status.SUCCESS, "calendarLookSaved", { ...values, theme: look.theme });
      }
      case "refresh": {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const drawn = await calendars.refresh(guild, calendar.id);
        return drawn.status === "posted" || drawn.status === "updated" ? answer(Status.SUCCESS, "calendarRefreshed", values) : answer(Status.FAILED, "calendarCannotPost", values);
      }
      case "remove": {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await saveOptions(guild.id, { ...options, calendars: options.calendars.filter((entry) => entry.id !== calendar.id) });
        const count = await calendars.removeCalendar(guild, calendar.id);
        return answer(Status.SUCCESS, "calendarRemoved", { ...values, count });
      }
    }
    return undefined;
  }

  async function autocompleteCalendar(interaction) {
    const focused = interaction.options.getFocused(true);
    if (focused.name === "timezone") {
      await interaction.respond(suggestTimeZones(focused.value).map((zone) => ({ name: zone, value: zone })));
      return;
    }
    const typed = String(focused.value).toLowerCase();
    await interaction.respond(
      optionsOf(interaction.guildId)
        .calendars.filter((calendar) => calendar.name.toLowerCase().includes(typed))
        .slice(0, 25)
        .map((calendar) => ({ name: calendar.name, value: calendar.id })),
    );
  }

  // --- /event ----------------------------------------------------------------------

  const eventLine = (event) => `\`#${event.id}\` ${discordTimestamp(event.startsAt, "f")} · **${event.title}**`;

  async function executeEvent(interaction) {
    const { language, text, answer } = replier(interaction);
    if (!interaction.inCachedGuild()) {
      return answer(Status.REFUSED, "guildOnly");
    }
    const { guild } = interaction;
    const sub = interaction.options.getSubcommand();
    if (!MEMBER_SUBCOMMANDS.has(sub) && !canManageEvents(interaction, guildSettings)) {
      return answer(Status.REFUSED, "eventNotManager");
    }
    const options = optionsOf(guild.id);
    if (options.calendars.length === 0) {
      return answer(Status.REFUSED, "eventNoCalendar");
    }

    if (sub === "list") {
      const typed = interaction.options.getString("calendar");
      const calendar = typed ? pickCalendar(options, typed) : null;
      if (typed && !calendar) {
        return answer(Status.REFUSED, "calendarNotFound");
      }
      const upcoming = store.list(guild.id, calendar?.id ?? null).filter((event) => event.endsAt > now() && findCalendar(options, event.calendarId));
      if (upcoming.length === 0) {
        return answer(Status.SUCCESS, "eventListEmpty");
      }
      const lines = upcoming.slice(0, LISTED).map((event) => {
        const going = store.counts(event.id).going;
        return `${eventLine(event)}${event.repeat === Repeat.NONE ? "" : ` · ${text(`eventRepeat_${event.repeat}`)}`}${going > 0 ? ` · ${text("calGoingCount", { count: going })}` : ""}`;
      });
      if (upcoming.length > LISTED) {
        lines.push(text("calMoreEvents", { count: upcoming.length - LISTED }));
      }
      return answer(Status.SUCCESS, "eventList", { count: upcoming.length, max: limitOf(guild.id, "calendarEvents"), list: lines.join("\n") });
    }

    // What create and edit read from their options (undefined = not given).
    const typedDetails = () => {
      const duration = interaction.options.getString("duration");
      const reminder = interaction.options.getString("reminder");
      const ping = interaction.options.getRole("ping");
      const off = (value) => ["off", "none", "no", "0"].includes(value.trim().toLowerCase());
      const durationMs = duration === null ? undefined : (parseDuration(duration) ?? Number.NaN);
      const reminderMs = reminder === null || off(reminder) ? undefined : (parseDuration(reminder) ?? Number.NaN);
      return {
        title: interaction.options.getString("title") ?? undefined,
        date: interaction.options.getString("date") ?? undefined,
        time: interaction.options.getString("time") ?? undefined,
        durationMs,
        description: interaction.options.getString("description")?.replace(/\\n/g, "\n") ?? undefined,
        location: interaction.options.getString("location") ?? undefined,
        remindMinutes: reminder === null ? undefined : off(reminder) ? null : Number.isNaN(reminderMs) ? Number.NaN : Math.round(reminderMs / 60_000),
        pingRoleIds: ping ? [ping.id] : undefined,
        repeat: interaction.options.getString("repeat") ?? undefined,
        capacity: interaction.options.getInteger("capacity") ?? undefined,
        discordSync: interaction.options.getBoolean("discord-event") ?? undefined,
      };
    };
    const isRole = (id) => id !== guild.id && guild.roles.cache.has(id);
    const invalid = (error) => {
      if (!(error instanceof InvalidEvent)) {
        throw error;
      }
      return answer(Status.REFUSED, `eventBad_${error.code}`);
    };
    // What to add to a success message when Discord's own event couldn't be kept in step.
    const discordNote = (problem) => (problem ? `\n${text(problem === "permission" ? "eventDiscordNoPermission" : "eventDiscordFailed")}` : "");

    if (sub === "create") {
      const typed = interaction.options.getString("calendar");
      const calendar = typed ? pickCalendar(options, typed) : options.calendars[0];
      if (!calendar) {
        return answer(Status.REFUSED, "calendarNotFound");
      }
      let fields;
      try {
        fields = checkEvent(typedDetails(), { timeZone: calendar.timeZone, now: now(), isRole });
      } catch (error) {
        return invalid(error);
      }
      const pro = proProblem(fields, null, guild.id);
      if (pro) {
        return answer(Status.REFUSED, pro);
      }
      if (store.countUpcoming(guild.id, now()) >= limitOf(guild.id, "calendarEvents")) {
        return answer(Status.REFUSED, "eventFull", limitValues(language, guild.id, "calendarEvents"));
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const event = store.create({ ...fields, guildId: guild.id, calendarId: calendar.id, createdBy: interaction.user.id, createdAt: now() });
      const problem = await calendars.syncDiscordEvent(guild, event);
      await calendars.refresh(guild, calendar.id).catch((error) => logger.warn("Couldn't redraw a calendar after a new event", { guildId: guild.id, error }));
      const values = { id: event.id, event: event.title, when: discordTimestamp(event.startsAt, "F"), calendar: calendar.name, note: discordNote(problem) };
      return answer(Status.SUCCESS, "eventCreated", values);
    }

    const event = store.get(interaction.options.getInteger("event", true));
    const calendar = event && event.guildId === guild.id ? findCalendar(options, event.calendarId) : null;
    if (!calendar) {
      return answer(Status.REFUSED, "eventNotFound");
    }
    const values = { id: event.id, event: event.title, when: discordTimestamp(event.startsAt, "F"), calendar: calendar.name };

    switch (sub) {
      case "info": {
        await interaction.reply({ ...calendars.eventCard(guild, event, { language, viewerId: interaction.user.id }), flags: MessageFlags.Ephemeral });
        return result(Status.SUCCESS, "eventInfoShown", values);
      }
      case "edit": {
        const typed = interaction.options.getString("calendar");
        const target = typed ? pickCalendar(options, typed) : calendar;
        if (!target) {
          return answer(Status.REFUSED, "calendarNotFound");
        }
        const details = typedDetails();
        const clear = interaction.options.getString("clear");
        if (clear) {
          Object.assign(details, { description: { description: null }, location: { location: null }, reminder: { remindMinutes: null }, ping: { pingRoleIds: [] }, capacity: { capacity: null } }[clear]);
        }
        if (Object.values(details).every((value) => value === undefined) && target.id === calendar.id) {
          return answer(Status.REFUSED, "eventNothingToChange");
        }
        let fields;
        try {
          fields = checkEvent(details, { timeZone: target.timeZone, now: now(), before: event, isRole });
        } catch (error) {
          return invalid(error);
        }
        const pro = proProblem(fields, event, guild.id);
        if (pro) {
          return answer(Status.REFUSED, pro);
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const saved = store.update({ ...event, ...fields, calendarId: target.id }, now());
        // A bigger cap (or none) lets people off the waitlist.
        for (const userId of store.fillSpots(saved)) {
          logger.debug("Moved someone off an event's waitlist", { guildId: guild.id, event: saved.id, userId });
        }
        const problem = await calendars.syncDiscordEvent(guild, saved);
        for (const id of new Set([calendar.id, target.id])) {
          await calendars.refresh(guild, id).catch((error) => logger.warn("Couldn't redraw a calendar after an event changed", { guildId: guild.id, error }));
        }
        return answer(Status.SUCCESS, "eventEdited", { id: saved.id, event: saved.title, when: discordTimestamp(saved.startsAt, "F"), calendar: target.name, note: discordNote(problem) });
      }
      case "delete": {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        store.delete(event.id);
        await calendars.removeDiscordEvent(guild, event);
        await calendars.refresh(guild, calendar.id).catch((error) => logger.warn("Couldn't redraw a calendar after an event was deleted", { guildId: guild.id, error }));
        return answer(Status.SUCCESS, "eventDeleted", values);
      }
      case "announce": {
        const picked = interaction.options.getChannel("channel") ?? interaction.channel;
        const channel = picked && guild.channels.cache.get(picked.id);
        if (!channel?.isTextBased?.() || !channel.permissionsFor(guild.members.me)?.has(CARD_PERMISSIONS)) {
          return answer(Status.REFUSED, "calendarCannotPost", { channel: `<#${picked?.id}>` });
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await channel.send(calendars.eventCard(guild, event));
        return answer(Status.SUCCESS, "eventAnnounced", { ...values, channel: `<#${channel.id}>` });
      }
      case "attendees": {
        const rsvps = store.rsvps(event.id);
        const group = (status) => rsvps.filter((entry) => entry.status === status).map((entry) => `<@${entry.userId}>`);
        const section = (status, key) => {
          const people = group(status);
          return people.length > 0 ? [`**${text(key, { count: people.length })}**`, people.join(", ")] : [];
        };
        const lines = [...section(Rsvp.GOING, "eventGoing"), ...section(Rsvp.WAITLIST, "eventWaitlistCount"), ...section(Rsvp.MAYBE, "eventMaybeCount"), ...section(Rsvp.NO, "eventNoCount")];
        return answer(Status.SUCCESS, "eventAttendees", { ...values, list: lines.length > 0 ? lines.join("\n") : text("eventNobodyYet") });
      }
    }
    return undefined;
  }

  async function autocompleteEvent(interaction) {
    const focused = interaction.options.getFocused(true);
    const options = optionsOf(interaction.guildId);
    const typed = String(focused.value).toLowerCase();
    if (focused.name === "calendar") {
      await interaction.respond(options.calendars.filter((calendar) => calendar.name.toLowerCase().includes(typed)).slice(0, 25).map((calendar) => ({ name: calendar.name, value: calendar.id })));
      return;
    }
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const at = now();
    await interaction.respond(
      store
        .list(interaction.guildId)
        .filter((event) => event.endsAt > at && (event.title.toLowerCase().includes(typed) || String(event.id) === typed.replace(/^#/, "")))
        .slice(0, 25)
        .map((event) => {
          const zone = findCalendar(options, event.calendarId)?.timeZone ?? "UTC";
          const date = new Intl.DateTimeFormat(language, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: zone }).format(new Date(event.startsAt));
          return { name: `${event.title} · ${date}`.slice(0, 100), value: event.id };
        }),
    );
  }

  // --- buttons and the menu on calendars and event cards -----------------------------

  const isPrivate = (interaction) => Boolean(interaction.message?.flags?.has?.(MessageFlags.Ephemeral));

  // ◀ / ▶ / Today. On the calendar everyone sees, it opens a private copy;
  // on that copy, it turns the page.
  async function navigate(interaction) {
    const { language, answer } = replier(interaction);
    if (!interaction.inCachedGuild()) {
      return answer(Status.REFUSED, "guildOnly");
    }
    const [calendarId, target] = interaction.customId.slice(NAV_PREFIX.length).split(":");
    const calendar = findCalendar(optionsOf(interaction.guildId), calendarId);
    if (!calendar) {
      return answer(Status.REFUSED, "calendarGone");
    }
    const current = calendars.currentMonth(calendar);
    const wanted = target === "now" ? current : parseMonthKey(target);
    const offset = wanted ? monthsBetween(current, wanted) : Number.NaN;
    const month = wanted && offset >= -MONTHS_BACK && offset <= MONTHS_AHEAD ? wanted : current;
    if (isPrivate(interaction)) {
      await interaction.deferUpdate();
      const view = await calendars.monthView(interaction.guild, calendar, month, { language, browsing: true });
      await interaction.editReply({ ...view, attachments: [] });
    } else {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await interaction.editReply(await calendars.monthView(interaction.guild, calendar, month, { language, browsing: true }));
    }
    // Paging isn't worth a line in the server's log.
    return null;
  }

  // The event menu: opens the event's card privately.
  async function pick(interaction) {
    const { language, answer } = replier(interaction);
    if (!interaction.inCachedGuild()) {
      return answer(Status.REFUSED, "guildOnly");
    }
    const event = store.get(Number(interaction.values?.[0]));
    if (!event || event.guildId !== interaction.guildId) {
      return answer(Status.REFUSED, "eventNotFound");
    }
    await interaction.reply({ ...calendars.eventCard(interaction.guild, event, { language, viewerId: interaction.user.id }), flags: MessageFlags.Ephemeral });
    return null;
  }

  // Shows the event's card again after a button: in place on a private
  // card, as a new private message from a card everyone sees.
  async function showCard(interaction, event, language, note) {
    const card = calendars.eventCard(interaction.guild, event, { language, viewerId: interaction.user.id, note });
    if (isPrivate(interaction)) {
      await interaction.update({ ...card, content: card.content ?? "" });
    } else {
      await interaction.reply({ ...card, flags: MessageFlags.Ephemeral });
    }
  }

  async function rsvp(interaction) {
    const { language, text, answer } = replier(interaction);
    if (!interaction.inCachedGuild()) {
      return answer(Status.REFUSED, "guildOnly");
    }
    const [id, choice] = interaction.customId.slice(RSVP_PREFIX.length).split(":");
    const event = store.get(Number(id));
    if (!event || event.guildId !== interaction.guildId || !(choice === "clear" || RSVP_CHOICES.includes(choice))) {
      return answer(Status.REFUSED, "eventNotFound");
    }
    const outcome = await calendars.answer(interaction.guild, event, interaction.user.id, choice);
    if (outcome.refused) {
      return answer(Status.REFUSED, "eventOver");
    }
    await showCard(interaction, store.get(event.id), language, outcome.status === null ? text("eventAnswerCleared") : null);
    return result(Status.SUCCESS, `eventRsvp_${outcome.status ?? "clear"}`, { event: event.title, id: event.id });
  }

  async function toggleDm(interaction) {
    const { language, text, answer } = replier(interaction);
    if (!interaction.inCachedGuild()) {
      return answer(Status.REFUSED, "guildOnly");
    }
    const event = store.get(Number(interaction.customId.slice(DM_PREFIX.length)));
    if (!event || event.guildId !== interaction.guildId) {
      return answer(Status.REFUSED, "eventNotFound");
    }
    if (!isPro(interaction.guildId)) {
      return answer(Status.REFUSED, "eventProDm");
    }
    const mine = store.rsvp(event.id, interaction.user.id);
    if (!mine) {
      return answer(Status.REFUSED, "eventDmNeedsAnswer");
    }
    store.setDmReminder(event.id, interaction.user.id, !mine.dmReminder);
    await showCard(interaction, event, language, text(mine.dmReminder ? "eventDmTurnedOff" : "eventDmTurnedOn"));
    return null;
  }

  return [
    { name: "calendar", data: buildCalendarCommandData(), execute: executeCalendar, autocomplete: autocompleteCalendar },
    {
      name: "event",
      data: buildEventCommandData(),
      execute: executeEvent,
      autocomplete: autocompleteEvent,
      componentPrefixes: {
        [NAV_PREFIX]: { label: "Calendar: another month", handle: navigate },
        [PICK_PREFIX]: { label: "Calendar: event picked", handle: pick },
        [RSVP_PREFIX]: { label: "Event RSVP", handle: rsvp },
        [DM_PREFIX]: { label: "Event DM reminder", handle: toggleDm },
      },
    },
  ];
}
