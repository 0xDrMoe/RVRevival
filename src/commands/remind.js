// The /remind command: members ask the bot to remind them of something later.
//
//   /remind set in:2h about:Tournament check-in [private:true]   remind me here (or by DM) in 2 hours
//   /remind set in:1d about:Daily quest repeat:daily              and again every day, week or month
//   /remind set at:18:30 about:Raid night                         at a time (in their /time zone, else UTC)
//   /remind list                                                 my reminders in this server
//   /remind cancel reminder:<…>                                  cancel one
//
// Anyone can use it. Reminders are saved in data/bot.db, so they survive
// restarts, and are sent by reminders/reminderScheduler.js.

import { noTimeZones } from "../members/timeZones.js";
import { parseMoment } from "../utils/timestamps.js";
import {
  ApplicationCommandType,
  ContextMenuCommandBuilder,
  InteractionContextType,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { parseSnoozeId, SNOOZE_PREFIX, STOP_PREFIX } from "../reminders/reminderScheduler.js";
import { REMINDER_REPEATS } from "../reminders/reminderStore.js";
import { discordLocalizations, pickLanguage, translate } from "../i18n/i18n.js";
import { ceilingFor } from "../dashboard/public/planLimits.js";
import { limitOf, limitValues } from "../plans/plans.js";
import { result, Status } from "../logs/actionLog.js";
import { DAY_MS, parseDuration } from "../utils/duration.js";
import { inRabbleServer, worksAnywhere } from "./anywhere.js";
import { PERSONAL_SCOPE } from "../guilds/guildScope.js";

export const MIN_REMINDER_MS = 60 * 1000;
export const MAX_REMINDER_MS = 365 * 24 * 60 * 60 * 1000;
// The most any plan allows; each server's own limit is limitOf(guildId, "remindersPerMember") (plans/plans.js).
export const MAX_REMINDERS_PER_MEMBER = ceilingFor("remindersPerMember");
export const MAX_REMINDER_LENGTH = 500;
const POST_PERMISSIONS = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages];

function withDescription(builder, key) {
  return builder.setDescription(translate("en", key)).setDescriptionLocalizations(discordLocalizations(key));
}

export function buildRemindCommandData() {
  const command = worksAnywhere(new SlashCommandBuilder().setName("remind"));
  return withDescription(command, "remindCommandDescription")
    .addSubcommand((sub) =>
      withDescription(sub.setName("set"), "remindSetDescription")
        .addStringOption((option) =>
          withDescription(option.setName("about"), "remindAboutOptionDescription")
            .setRequired(true)
            .setMaxLength(MAX_REMINDER_LENGTH),
        )
        .addStringOption((option) => withDescription(option.setName("in"), "remindInOptionDescription").setMaxLength(20))
        .addStringOption((option) => withDescription(option.setName("at"), "remindAtOptionDescription").setMaxLength(40))
        .addBooleanOption((option) => withDescription(option.setName("private"), "remindPrivateOptionDescription"))
        .addStringOption((option) =>
          withDescription(option.setName("repeat"), "remindRepeatOptionDescription").addChoices(
            ...REMINDER_REPEATS.map((value) => ({ name: translate("en", `remindRepeat_${value}`), name_localizations: discordLocalizations(`remindRepeat_${value}`), value })),
          ),
        ),
    )
    .addSubcommand((sub) => withDescription(sub.setName("list"), "remindListDescription"))
    .addSubcommand((sub) =>
      withDescription(sub.setName("cancel"), "remindCancelDescription").addIntegerOption((option) =>
        withDescription(option.setName("reminder"), "remindReminderOptionDescription").setRequired(true).setAutocomplete(true),
      ),
    )
    .toJSON();
}

const timestamp = (ms, style) => `<t:${Math.floor(ms / 1000)}:${style}>`;
const preview = (text, max = 80) => (text.length > max ? `${text.slice(0, max - 1)}…` : text).replace(/\s+/g, " ");

// When a reminder set `at` some time goes off: a date and time, or a time of
// day (the next one: "9:00" after 9 o'clock means tomorrow), read in
// `timeZone`. "in 2h" works too. Undefined when it can't be read.
export function reminderMoment(text, { timeZone = "UTC", now = Date.now() } = {}) {
  const moment = parseMoment(text, { timeZone, now });
  if (moment === undefined) {
    return undefined;
  }
  const timeOfDay = /^\d{1,2}(:\d{2})?\s*(am|pm)?$/i.test(text.trim());
  return timeOfDay && moment <= now ? parseMoment(text, { timeZone, now: now + DAY_MS }) : moment;
}

// The "server" of reminders set outside a server that has Rabble.
export const PERSONAL_REMINDERS = PERSONAL_SCOPE;

// Options:
//   reminders   the ReminderStore (only needed to run the command, not to register it)
//   timeZones   each person's time zone (members/timeZones.js), for `at`
//   forcedLanguage, now
export function createRemindCommand({ reminders, timeZones = noTimeZones, forcedLanguage, now = Date.now }) {
  async function execute(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const text = (key, values) => translate(language, key, values);
    const answer = async (status, key, values = {}) => {
      await interaction.reply({ content: text(key, values), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      return result(status, key, values);
    };
    // In a server that has Rabble, reminders belong to that server and can be
    // posted in the channel. Anywhere else (DMs, or a server without Rabble,
    // for people who added it to their account) they are the person's own:
    // one list wherever they are, always sent by DM.
    const here = inRabbleServer(interaction);
    const guildId = here ? interaction.guildId : PERSONAL_REMINDERS;
    const userId = interaction.user.id;

    switch (interaction.options.getSubcommand()) {
      case "set": {
        const inText = interaction.options.getString("in")?.trim();
        const atText = interaction.options.getString("at")?.trim();
        if (!inText === !atText) {
          return answer(Status.REFUSED, inText ? "remindInOrAt" : "remindNeedsWhen");
        }
        const startedAt = now();
        // `at` is read in their own time zone (/time set), else UTC.
        const timeZone = timeZones.get(userId);
        let delay;
        if (inText) {
          delay = parseDuration(inText);
          if (!delay) {
            return answer(Status.REFUSED, "remindBadDuration");
          }
        } else {
          const dueAt = reminderMoment(atText, { timeZone: timeZone ?? "UTC", now: startedAt });
          if (dueAt === undefined) {
            return answer(Status.REFUSED, "remindBadAt");
          }
          delay = dueAt - startedAt;
        }
        if (delay < MIN_REMINDER_MS || delay > MAX_REMINDER_MS) {
          return answer(Status.REFUSED, "remindOutOfRange");
        }
        const about = interaction.options.getString("about", true).replace(/\\n/g, "\n").trim();
        if (!about) {
          return answer(Status.REFUSED, "remindEmpty");
        }
        if (reminders.countForUser(guildId, userId) >= limitOf(guildId, "remindersPerMember")) {
          return answer(Status.REFUSED, "remindFull", limitValues(pickLanguage(interaction.locale, forcedLanguage), guildId, "remindersPerMember"));
        }
        // If the bot can't post in this channel, the reminder comes by DM instead.
        const me = here ? interaction.guild.members.me : null;
        const canPost = Boolean(me && interaction.channel?.permissionsFor?.(me)?.has(POST_PERMISSIONS));
        const wantsPrivate = !here || (interaction.options.getBoolean("private") ?? false);
        const repeat = interaction.options.getString("repeat") ?? null;
        const createdAt = startedAt;
        const reminder = reminders.add({
          guildId,
          channelId: interaction.channelId ?? PERSONAL_REMINDERS,
          userId,
          text: about,
          private: wantsPrivate || !canPost,
          createdAt,
          dueAt: createdAt + delay,
          repeat,
        });
        const values = { id: reminder.id, when: timestamp(reminder.dueAt, "R"), date: timestamp(reminder.dueAt, "f") };
        const key = wantsPrivate ? "remindSetPrivate" : canPost ? "remindSetHere" : "remindSetDmFallback";
        const extra = [];
        if (reminder.repeat) {
          extra.push(text("remindRepeats", { every: text(`remindRepeat_${reminder.repeat}`) }));
        }
        if (atText && !timeZone && !/^\d{9,14}$/.test(atText)) {
          extra.push(`-# ${text("remindAtUtc")}`);
        }
        if (extra.length > 0) {
          await interaction.reply({ content: [text(key, values), ...extra].join("\n"), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
          return result(Status.SUCCESS, key, values);
        }
        return answer(Status.SUCCESS, key, values);
      }
      case "list": {
        const mine = reminders.listForUser(guildId, userId);
        if (mine.length === 0) {
          return answer(Status.SUCCESS, "remindListEmpty");
        }
        const lines = mine.map((reminder) =>
          text("remindListLine", {
            id: reminder.id,
            when: timestamp(reminder.dueAt, "R"),
            where: reminder.private ? text("remindWhereDm") : `<#${reminder.channelId}>`,
            text: preview(reminder.text),
          }) + (reminder.repeat ? ` · 🔁 ${text(`remindRepeat_${reminder.repeat}`)}` : ""),
        );
        await interaction.reply({
          content: [text("remindListTitle", { count: mine.length, max: limitOf(guildId, "remindersPerMember") }), ...lines].join("\n").slice(0, 2000),
          flags: MessageFlags.Ephemeral,
          allowedMentions: { parse: [] },
        });
        return result(Status.SUCCESS);
      }
      case "cancel": {
        const id = interaction.options.getInteger("reminder", true);
        return reminders.deleteForUser(id, guildId, userId)
          ? answer(Status.SUCCESS, "remindCancelled", { id })
          : answer(Status.REFUSED, "remindNotFound");
      }
    }
    return answer(Status.FAILED, "unexpected");
  }

  // Suggests the member's own reminders.
  async function autocomplete(interaction) {
    const typed = String(interaction.options.getFocused() ?? "").toLowerCase();
    const choices = reminders
      .listForUser(inRabbleServer(interaction) ? interaction.guildId : PERSONAL_REMINDERS, interaction.user.id)
      .filter((reminder) => !typed || String(reminder.id) === typed || reminder.text.toLowerCase().includes(typed))
      .slice(0, 25)
      .map((reminder) => ({ name: `#${reminder.id} ${preview(reminder.text, 90)}`.slice(0, 100), value: reminder.id }));
    await interaction.respond(choices);
  }

  // A Snooze button under a sent reminder: sets it again, for its owner only.
  async function snooze(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const reply = async (key, values = {}, status = Status.SUCCESS) => {
      await interaction.reply({ content: translate(language, key, values), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      return result(status, key, values);
    };
    const parsed = parseSnoozeId(interaction.customId);
    if (!parsed) {
      return reply("remindSnoozeGone", {}, Status.REFUSED);
    }
    const dueAt = now() + parsed.minutes * 60_000;
    const reminder = reminders.snooze(parsed.id, interaction.user.id, dueAt, now());
    if (!reminder) {
      return reply("remindSnoozeGone", {}, Status.REFUSED);
    }
    return reply("remindSnoozed", { when: timestamp(dueAt, "R"), date: timestamp(dueAt, "f") });
  }

  // The Stop button under a repeating reminder: deletes it, for its owner only.
  async function stop(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const id = Number(/^rstop:(\d+)$/.exec(interaction.customId ?? "")?.[1]);
    const stopped = Number.isSafeInteger(id) && reminders.stopRepeating(id, interaction.user.id);
    const key = stopped ? "remindStopped" : "remindStopGone";
    await interaction.reply({ content: translate(language, key, { id }), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    return result(stopped ? Status.SUCCESS : Status.REFUSED, key, { id });
  }

  return {
    name: "remind",
    data: buildRemindCommandData(),
    execute,
    autocomplete,
    componentPrefixes: {
      [SNOOZE_PREFIX]: { label: "Reminder snooze button", handle: snooze },
      [STOP_PREFIX]: { label: "Reminder stop button", handle: stop },
    },
  };
}

export const REMIND_ME_COMMAND = "Remind me";
const REMIND_ME_FORM_PREFIX = "remindme:";
const REMIND_ME_WHEN = "when";

// Right-click a message > Apps > Remind me: asks when, then DMs a reminder
// with a link back to the message.
export function createRemindMeMenu({ reminders, forcedLanguage, now = Date.now }) {
  const data = new ContextMenuCommandBuilder()
    .setName(REMIND_ME_COMMAND)
    .setNameLocalizations(discordLocalizations("contextRemindMe"))
    .setType(ApplicationCommandType.Message)
    .setContexts(InteractionContextType.Guild)
    .toJSON();

  const answer = async (interaction, key, values = {}, status = Status.SUCCESS) => {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    await interaction.reply({ content: translate(language, key, values), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    return result(status, key, values);
  };

  async function execute(interaction) {
    if (!interaction.inCachedGuild()) {
      return answer(interaction, "guildOnly", {}, Status.REFUSED);
    }
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const message = interaction.targetMessage;
    const input = new TextInputBuilder()
      .setCustomId(REMIND_ME_WHEN)
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMaxLength(20)
      .setPlaceholder(translate(language, "remindMeWhenPlaceholder"));
    const form = new ModalBuilder()
      .setCustomId(`${REMIND_ME_FORM_PREFIX}${message.channelId}:${message.id}`)
      .setTitle(translate(language, "remindMeTitle").slice(0, 45))
      .addLabelComponents(new LabelBuilder().setLabel(translate(language, "remindMeWhenLabel")).setTextInputComponent(input));
    await interaction.showModal(form);
    return undefined;
  }

  async function submitted(interaction) {
    if (!interaction.inCachedGuild()) {
      return answer(interaction, "guildOnly", {}, Status.REFUSED);
    }
    const match = /^remindme:(\d{17,20}):(\d{17,20})$/.exec(interaction.customId);
    const delay = parseDuration(interaction.fields.getTextInputValue(REMIND_ME_WHEN) ?? "");
    if (!match) {
      return answer(interaction, "unexpected", {}, Status.FAILED);
    }
    if (!delay) {
      return answer(interaction, "remindBadDuration", {}, Status.REFUSED);
    }
    if (delay < MIN_REMINDER_MS || delay > MAX_REMINDER_MS) {
      return answer(interaction, "remindOutOfRange", {}, Status.REFUSED);
    }
    if (reminders.countForUser(interaction.guildId, interaction.user.id) >= limitOf(interaction.guildId, "remindersPerMember")) {
      return answer(interaction, "remindFull", limitValues(pickLanguage(interaction.locale, forcedLanguage), interaction.guildId, "remindersPerMember"), Status.REFUSED);
    }
    const [, channelId, messageId] = match;
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const link = `https://discord.com/channels/${interaction.guildId}/${channelId}/${messageId}`;
    const createdAt = now();
    const reminder = reminders.add({
      guildId: interaction.guildId,
      channelId,
      userId: interaction.user.id,
      text: translate(language, "remindMeText", { link }).slice(0, MAX_REMINDER_LENGTH),
      private: true,
      createdAt,
      dueAt: createdAt + delay,
    });
    return answer(interaction, "remindSetPrivate", { id: reminder.id, when: timestamp(reminder.dueAt, "R"), date: timestamp(reminder.dueAt, "f") });
  }

  return {
    name: REMIND_ME_COMMAND,
    data,
    execute,
    componentPrefixes: { [REMIND_ME_FORM_PREFIX]: { label: "Remind me form", handle: submitted } },
  };
}
