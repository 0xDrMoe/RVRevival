// Raid protection.
//
//   /raid lockdown [reason] [minutes]   stop members posting in every public channel (ends on its own after minutes)
//   /raid end [reason]                  put every channel back exactly as it was
//   /raid status                        the lockdown, the new-account gate, join-spike detection and paused invites
//   /raid history                       the last things raid protection saw and did
//   /raid gate min-age [action] [no-avatar]
//                                       kick, ban or flag accounts younger than min-age days (0 = any age), or with no profile picture
//   /raid gate-off
//   /raid alert joins [seconds] [lockdown] [lockdown-minutes] [pause-invites] [kick-joiners]
//                                       a join spike is this many joins in `seconds` (0 joins = off), and what happens then
//   /raid invites hours                 pause invites with Discord's Security Actions (0 = resume)
//
// lockdown, end, status and history need Manage Channels or the mod role;
// gate, gate-off, alert and invites need Manage Server. See raid/raid.js.

import { InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { discordLocalizations, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { noModLog } from "../moderation/modLog.js";
import {
  createLockdowns,
  DEFAULT_WINDOW_SECONDS,
  GATE_ACTIONS,
  GateAction,
  joinGateOn,
  MAX_ALERT_JOINS,
  MAX_GATE_DAYS,
  MAX_LOCKDOWN_MINUTES,
  MAX_PAUSE_HOURS,
  MAX_WINDOW_SECONDS,
  MIN_ALERT_JOINS,
  MIN_LOCKDOWN_MINUTES,
  MIN_WINDOW_SECONDS,
  normalizeJoinGate,
  setInvitePause,
} from "../raid/raid.js";
import { RaidEvent } from "../raid/raidStore.js";
import { Setting } from "../settings/guildSettings.js";
import { beginModerationCommand } from "./commandHelpers.js";
import { withDescription } from "./moderation.js";

const COMMAND_NAME = "raid";
const PERMISSION = PermissionFlagsBits.ManageChannels;
const PERMISSION_KEY = "permManageChannels";
const SETTINGS_SUBCOMMANDS = new Set(["gate", "gate-off", "alert", "invites"]);
// Entries /raid history shows.
const HISTORY_SHOWN = 10;

function withChoiceNames(option, values, prefix) {
  return option.addChoices(
    ...values.map((value) => ({ name: translate("en", `${prefix}${value}`), name_localizations: discordLocalizations(`${prefix}${value}`), value })),
  );
}

const reasonOption = (option) => withDescription(option.setName("reason"), "modReasonOptionDescription").setMaxLength(512);

export function buildRaidCommandData() {
  const command = new SlashCommandBuilder()
    .setName(COMMAND_NAME)
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PERMISSION);
  return withDescription(command, "raidCommandDescription")
    .addSubcommand((sub) =>
      withDescription(sub.setName("lockdown"), "raidLockdownDescription")
        .addStringOption(reasonOption)
        .addIntegerOption((option) =>
          withDescription(option.setName("minutes"), "raidMinutesOptionDescription").setMinValue(MIN_LOCKDOWN_MINUTES).setMaxValue(MAX_LOCKDOWN_MINUTES),
        ),
    )
    .addSubcommand((sub) => withDescription(sub.setName("end"), "raidEndDescription").addStringOption(reasonOption))
    .addSubcommand((sub) => withDescription(sub.setName("status"), "raidStatusDescription"))
    .addSubcommand((sub) => withDescription(sub.setName("history"), "raidHistoryDescription"))
    .addSubcommand((sub) =>
      withDescription(sub.setName("gate"), "raidGateDescription")
        .addIntegerOption((option) =>
          withDescription(option.setName("min-age"), "raidMinAgeOptionDescription").setRequired(true).setMinValue(0).setMaxValue(MAX_GATE_DAYS),
        )
        .addStringOption((option) => withChoiceNames(withDescription(option.setName("action"), "raidActionOptionDescription"), GATE_ACTIONS, "raidAction_"))
        .addBooleanOption((option) => withDescription(option.setName("no-avatar"), "raidNoAvatarOptionDescription")),
    )
    .addSubcommand((sub) => withDescription(sub.setName("gate-off"), "raidGateOffDescription"))
    .addSubcommand((sub) =>
      withDescription(sub.setName("alert"), "raidAlertDescription")
        .addIntegerOption((option) =>
          withDescription(option.setName("joins"), "raidJoinsOptionDescription").setRequired(true).setMinValue(0).setMaxValue(MAX_ALERT_JOINS),
        )
        .addIntegerOption((option) =>
          withDescription(option.setName("seconds"), "raidSecondsOptionDescription").setMinValue(MIN_WINDOW_SECONDS).setMaxValue(MAX_WINDOW_SECONDS),
        )
        .addBooleanOption((option) => withDescription(option.setName("lockdown"), "raidAutoLockdownOptionDescription"))
        .addIntegerOption((option) =>
          withDescription(option.setName("lockdown-minutes"), "raidLockdownMinutesOptionDescription").setMinValue(0).setMaxValue(MAX_LOCKDOWN_MINUTES),
        )
        .addBooleanOption((option) => withDescription(option.setName("pause-invites"), "raidPauseInvitesOptionDescription"))
        .addBooleanOption((option) => withDescription(option.setName("kick-joiners"), "raidKickJoinersOptionDescription")),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("invites"), "raidInvitesDescription").addIntegerOption((option) =>
        withDescription(option.setName("hours"), "raidHoursOptionDescription").setRequired(true).setMinValue(0).setMaxValue(MAX_PAUSE_HOURS),
      ),
    )
    .toJSON();
}

const timestamp = (ms, style) => `<t:${Math.floor(ms / 1000)}:${style}>`;

const PROGRESS_EVERY_MS = 10_000;
const REPLY_EDITABLE_MS = 14 * 60_000;

// Options: guildSettings, modLog, raidStore, lockdowns (shared with the join
// guard and the dashboard's requests; made here when left out), forcedLanguage, now
export function createRaidCommand({ guildSettings, modLog = noModLog, raidStore = null, lockdowns, logger, forcedLanguage, now = Date.now }) {
  const service = lockdowns ?? createLockdowns({ guildSettings, modLog, raidStore, forcedLanguage, logger, now });

  // Big servers take a while: the reply shows the progress every
  // PROGRESS_EVERY_MS for as long as Discord lets it be edited (15 minutes),
  // and the last answer only goes in the reply while it still can.
  function progress(interaction, text, key) {
    const started = now();
    let last = started;
    const editable = () => now() - started < REPLY_EDITABLE_MS;
    return {
      update: async (done, total) => {
        const time = now();
        if (time - last < PROGRESS_EVERY_MS || !editable()) {
          return;
        }
        last = time;
        await interaction.editReply({ content: text(key, { done, total }) }).catch(() => {});
      },
      finish: (answer, status, resultKey, values) => (editable() ? answer(status, resultKey, values) : result(status, resultKey, values)),
    };
  }

  async function lockdown(interaction, answer, text) {
    const guild = interaction.guild;
    if (guildSettings.get(guild.id, Setting.LOCKDOWN)) {
      return answer(Status.REFUSED, "raidLockdownAlready");
    }
    const reason = interaction.options.getString("reason")?.trim() || null;
    const minutes = interaction.options.getInteger("minutes") ?? null;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const report = progress(interaction, text, "raidLockdownProgress");
    const outcome = await service.start(guild, { by: interaction.user, reason, minutes, onProgress: report.update });
    switch (outcome.status) {
      case "already":
        return answer(Status.REFUSED, "raidLockdownAlready");
      case "nothing":
        return answer(Status.REFUSED, "raidNothingToLock");
      case "noPermission":
        return answer(Status.FAILED, "raidLockdownBotMissingPermission");
    }
    const key = outcome.skipped > 0 ? "raidLockdownDoneSkipped" : "raidLockdownDone";
    const values = { count: outcome.count, skipped: outcome.skipped };
    if (outcome.endsAt) {
      return report.finish(answer, Status.SUCCESS, "raidLockdownDoneTimed", { ...values, time: timestamp(outcome.endsAt, "R") });
    }
    return report.finish(answer, Status.SUCCESS, key, values);
  }

  async function end(interaction, answer, text) {
    const guild = interaction.guild;
    if (!guildSettings.get(guild.id, Setting.LOCKDOWN)) {
      return answer(Status.REFUSED, "raidNotLocked");
    }
    const reason = interaction.options.getString("reason")?.trim() || null;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const report = progress(interaction, text, "raidEndProgress");
    const outcome = await service.end(guild, { by: interaction.user, reason, onProgress: report.update });
    if (outcome.status === "notLocked") {
      return answer(Status.REFUSED, "raidNotLocked");
    }
    return report.finish(answer, Status.SUCCESS, outcome.failed > 0 ? "raidEndDoneFailed" : "raidEndDone", { count: outcome.restored, failed: outcome.failed });
  }

  function gateText(gate, text) {
    const parts = [];
    if (gate.minAgeDays) {
      parts.push(text(`raidStatusGate_${gate.action}`, { days: gate.minAgeDays }));
    }
    if (gate.noAvatar) {
      parts.push(text(`raidStatusNoAvatar_${gate.action}`));
    }
    return parts.length > 0 ? parts.join("; ") : text("raidStatusGateOff");
  }

  function spikeText(gate, text) {
    if (!gate.alertJoins) {
      return text("raidStatusAlertOff");
    }
    const responses = [
      gate.autoLockdown
        ? gate.lockdownMinutes
          ? text("raidStatusAutoLockdownTimed", { minutes: gate.lockdownMinutes })
          : text("raidStatusAutoLockdown")
        : null,
      gate.pauseInvites ? text("raidStatusAutoInvites", { hours: gate.pauseHours }) : null,
      gate.kickRaiders ? text("raidStatusAutoKick") : null,
    ].filter(Boolean);
    return text("raidStatusSpike", {
      count: gate.alertJoins,
      seconds: gate.windowSeconds,
      then: responses.length > 0 ? responses.join(", ") : text("raidStatusAlertOnly"),
    });
  }

  function status(interaction, answer, text) {
    const guild = interaction.guild;
    const saved = guildSettings.get(guild.id, Setting.LOCKDOWN);
    const gate = normalizeJoinGate(guildSettings.get(guild.id, Setting.JOIN_GATE));
    const invitesUntil = guild.incidentsData?.invitesDisabledUntil?.getTime?.() ?? null;
    return answer(Status.SUCCESS, "raidStatusFull", {
      lockdown: saved
        ? text(saved.by ? "raidStatusLocked" : "raidStatusLockedAuto", { count: saved.channels.length, time: timestamp(saved.startedAt, "R"), user: `<@${saved.by}>` }) +
          (saved.endsAt ? ` ${text("raidStatusEnds", { time: timestamp(saved.endsAt, "R") })}` : "")
        : text("raidStatusNotLocked"),
      gate: gateText(gate, text),
      alert: spikeText(gate, text),
      invites: invitesUntil && invitesUntil > now() ? text("raidStatusInvitesPaused", { time: timestamp(invitesUntil, "R") }) : text("raidStatusInvitesOpen"),
    });
  }

  // One line per event, newest first.
  function historyLine(event, text) {
    const when = timestamp(event.at, "R");
    const d = event.detail ?? {};
    const who = event.userId ? `<@${event.userId}>` : text("raidHistoryAuto");
    switch (event.kind) {
      case RaidEvent.SPIKE:
        return text("raidHistory_spike", { when, count: d.joins ?? 0, seconds: d.seconds ?? DEFAULT_WINDOW_SECONDS });
      case RaidEvent.FLAGGED:
        return text(`raidHistory_flagged_${d.action ?? "alerted"}`, { when, user: who, why: text(d.reason === "avatar" ? "raidWhyAvatar" : "raidWhyAge", { days: d.ageDays ?? 0 }) });
      case RaidEvent.RAID_KICK:
        return text("raidHistory_raidKick", { when, count: d.count ?? 1 });
      case RaidEvent.LOCKDOWN:
        return text("raidHistory_lockdown", { when, user: who, count: d.count ?? 0 });
      case RaidEvent.END:
        return text("raidHistory_end", { when, user: who, count: d.restored ?? 0 });
      case RaidEvent.INVITES:
        return d.until ? text("raidHistory_invitesPaused", { when, user: who, time: timestamp(d.until, "t") }) : text("raidHistory_invitesResumed", { when, user: who });
      default:
        return null;
    }
  }

  function history(interaction, answer, text) {
    const events = raidStore?.list(interaction.guildId, HISTORY_SHOWN) ?? [];
    if (events.length === 0) {
      return answer(Status.SUCCESS, "raidHistoryEmpty");
    }
    const lines = events.map((event) => historyLine(event, text)).filter(Boolean).map((line) => `• ${line}`);
    return answer(Status.SUCCESS, "raidHistory", { lines: lines.join("\n") });
  }

  async function invites(interaction, answer) {
    const guild = interaction.guild;
    const hours = interaction.options.getInteger("hours", true);
    if (!guild.members.me?.permissions.has(PermissionFlagsBits.ManageGuild)) {
      return answer(Status.REFUSED, "raidInvitesBotMissingPermission");
    }
    let until;
    try {
      until = await setInvitePause(guild, hours, now);
    } catch (error) {
      logger?.warn("Couldn't change the invite pause", { guildId: guild.id, error });
      return answer(Status.FAILED, "raidInvitesFailed");
    }
    raidStore?.record(guild.id, RaidEvent.INVITES, { userId: interaction.user.id, detail: { by: interaction.user.id, until }, at: now() });
    return until ? answer(Status.SUCCESS, "raidInvitesPaused", { time: timestamp(until, "f") }) : answer(Status.SUCCESS, "raidInvitesResumed");
  }

  async function saveGate(interaction, changes) {
    const current = normalizeJoinGate(guildSettings.get(interaction.guildId, Setting.JOIN_GATE));
    const next = { ...current, ...changes };
    if (!joinGateOn(next)) {
      await guildSettings.clear(interaction.guildId, Setting.JOIN_GATE);
    } else {
      await guildSettings.set(interaction.guildId, Setting.JOIN_GATE, next);
    }
    return next;
  }

  async function gate(interaction, answer, text) {
    const days = interaction.options.getInteger("min-age", true);
    const action = interaction.options.getString("action") ?? GateAction.KICK;
    const noAvatar = interaction.options.getBoolean("no-avatar");
    const changes = { minAgeDays: days === 0 ? null : days, action };
    if (noAvatar !== null) {
      changes.noAvatar = noAvatar;
    }
    const saved = await saveGate(interaction, changes);
    if (!saved.minAgeDays && !saved.noAvatar) {
      return answer(Status.SUCCESS, "raidGateOff");
    }
    return answer(Status.SUCCESS, "raidGateSaved", { gate: gateText(saved, text) });
  }

  async function alert(interaction, answer, text) {
    const joins = interaction.options.getInteger("joins", true);
    if (joins !== 0 && joins < MIN_ALERT_JOINS) {
      return answer(Status.REFUSED, "raidAlertTooLow", { min: MIN_ALERT_JOINS });
    }
    const changes = { alertJoins: joins === 0 ? null : joins };
    const options = {
      windowSeconds: interaction.options.getInteger("seconds"),
      autoLockdown: interaction.options.getBoolean("lockdown"),
      pauseInvites: interaction.options.getBoolean("pause-invites"),
      kickRaiders: interaction.options.getBoolean("kick-joiners"),
    };
    for (const [key, value] of Object.entries(options)) {
      if (value !== null) {
        changes[key] = value;
      }
    }
    const minutes = interaction.options.getInteger("lockdown-minutes");
    if (minutes !== null) {
      if (minutes !== 0 && minutes < MIN_LOCKDOWN_MINUTES) {
        return answer(Status.REFUSED, "raidLockdownMinutesTooLow", { min: MIN_LOCKDOWN_MINUTES });
      }
      changes.lockdownMinutes = minutes === 0 ? null : minutes;
    }
    const saved = await saveGate(interaction, changes);
    if (!saved.alertJoins) {
      return answer(Status.SUCCESS, "raidAlertOff");
    }
    return answer(Status.SUCCESS, "raidAlertSaved", { spike: spikeText(saved, text) });
  }

  async function execute(interaction) {
    const { answer, refusal, text } = beginModerationCommand(interaction, {
      permission: PERMISSION,
      permissionKey: PERMISSION_KEY,
      guildSettings,
      forcedLanguage,
    });
    const subcommand = interaction.options.getSubcommand();
    if (!interaction.inCachedGuild()) {
      return refusal();
    }
    if (SETTINGS_SUBCOMMANDS.has(subcommand)) {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return answer(Status.REFUSED, "raidNeedsManageGuild");
      }
    } else if (refusal) {
      return refusal();
    }

    switch (subcommand) {
      case "lockdown":
        return lockdown(interaction, answer, text);
      case "end":
        return end(interaction, answer, text);
      case "status":
        return status(interaction, answer, text);
      case "history":
        return history(interaction, answer, text);
      case "gate":
        return gate(interaction, answer, text);
      case "gate-off": {
        await saveGate(interaction, { minAgeDays: null, noAvatar: false });
        return answer(Status.SUCCESS, "raidGateOff");
      }
      case "alert":
        return alert(interaction, answer, text);
      case "invites":
        return invites(interaction, answer);
    }
    return undefined;
  }

  return { name: COMMAND_NAME, data: buildRaidCommandData(), execute, lockdowns: service };
}
