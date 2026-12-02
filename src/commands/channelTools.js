// Channel moderation:
//
//   /lock [channel] [reason] [duration]    stop @everyone from posting there (for a while, with duration)
//   /unlock [channel] [reason]             let them post again
//   /slowmode duration [channel] [for]     members can post once per duration (off, 10s, 5m… up to 6h),
//                                          and with `for`, the old slowmode comes back after that long
//
// Usable by members with Manage Channels or the mod role. The bot needs Manage
// Channels and Manage Roles in the channel. Each change is posted in the
// mod-log channel.

import {
  ChannelType,
  InteractionContextType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { Status } from "../logs/actionLog.js";
import { buildActionLogEmbed, noModLog } from "../moderation/modLog.js";
import { auditReason } from "../moderation/moderationService.js";
import { formatDuration, parseDuration } from "../utils/duration.js";
import { isPermissionError } from "../utils/discordErrors.js";
import { beginModerationCommand } from "./commandHelpers.js";
import { withDescription } from "./moderation.js";
import { LogRoute } from "../logs/logRoutes.js";
import { ChannelTimerKind, MAX_CHANNEL_TIMER_MS, noChannelTimers, untilText } from "../moderation/channelTimers.js";

// What a lock takes away from @everyone. Unlocking resets these to the
// channel's default (inherit from the category or server).
const LOCKED_PERMISSIONS = ["SendMessages", "SendMessagesInThreads", "CreatePublicThreads", "CreatePrivateThreads"];
// Discord's longest slowmode.
export const MAX_SLOWMODE_SECONDS = 6 * 60 * 60;
const OFF_WORDS = new Set(["off", "0", "0s", "none"]);

const PERMISSION = PermissionFlagsBits.ManageChannels;
const PERMISSION_KEY = "permManageChannels";

function lockCommandData(name, descriptionKey, { timed = false } = {}) {
  const command = new SlashCommandBuilder()
    .setName(name)
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PERMISSION);
  withDescription(command, descriptionKey)
    .addChannelOption((option) =>
      withDescription(option.setName("channel"), "lockChannelOptionDescription").addChannelTypes(
        ChannelType.GuildText,
        ChannelType.GuildAnnouncement,
        ChannelType.GuildForum,
      ),
    )
    .addStringOption((option) => withDescription(option.setName("reason"), "modReasonOptionDescription").setMaxLength(512));
  if (timed) {
    command.addStringOption((option) => withDescription(option.setName("duration"), "lockDurationOptionDescription").setMaxLength(20));
  }
  return command.toJSON();
}

export function buildSlowmodeCommandData() {
  const command = new SlashCommandBuilder()
    .setName("slowmode")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PERMISSION);
  return withDescription(command, "slowmodeCommandDescription")
    .addStringOption((option) =>
      withDescription(option.setName("duration"), "slowmodeDurationOptionDescription").setRequired(true).setMaxLength(20),
    )
    .addChannelOption((option) =>
      withDescription(option.setName("channel"), "slowmodeChannelOptionDescription").addChannelTypes(
        ChannelType.GuildText,
        ChannelType.GuildForum,
        ChannelType.GuildVoice,
        ChannelType.PublicThread,
        ChannelType.PrivateThread,
      ),
    )
    .addStringOption((option) => withDescription(option.setName("for"), "slowmodeForOptionDescription").setMaxLength(20))
    .toJSON();
}

// Reads a duration for a timed lock or slowmode: null when none was given,
// NaN when it isn't valid or is longer than 30 days.
export function parseTimerDuration(input) {
  const typed = input?.trim().toLowerCase();
  if (!typed) {
    return null;
  }
  const milliseconds = parseDuration(typed);
  return Number.isFinite(milliseconds) && milliseconds >= 60_000 && milliseconds <= MAX_CHANNEL_TIMER_MS ? milliseconds : NaN;
}

// Whether @everyone is currently denied posting in `channel`.
export function isLocked(channel, guildId) {
  const overwrite = channel.permissionOverwrites?.cache.get(guildId);
  return Boolean(overwrite?.deny.has(PermissionFlagsBits.SendMessages));
}

// Takes a lock off (a timed lock ending): resets what /lock took from
// @everyone and posts the unlock notice. False when the channel wasn't locked.
export async function unlockChannel(channel, { reason, language = "en" } = {}) {
  const guildId = channel.guild?.id ?? channel.guildId;
  if (!channel.permissionOverwrites || !isLocked(channel, guildId)) {
    return false;
  }
  await channel.permissionOverwrites.edit(guildId, Object.fromEntries(LOCKED_PERMISSIONS.map((name) => [name, null])), { reason });
  await channel.send?.({ content: translate(language, "unlockNotice"), allowedMentions: { parse: [] } }).catch(() => {});
  return true;
}

// Options:
//   guildSettings    for the mod role (GuildSettings)
//   modLog           posts each change in the mod-log channel (see moderation/modLog.js)
//   forcedLanguage   reply in this language for everyone (BOT_LANGUAGE)
//   channelTimers    remembers timed locks and slowmodes (moderation/channelTimers.js)
export function createChannelToolCommands({ guildSettings, modLog = noModLog, forcedLanguage, channelTimers = noChannelTimers, now = Date.now }) {
  const begin = (interaction) =>
    beginModerationCommand(interaction, { permission: PERMISSION, permissionKey: PERMISSION_KEY, guildSettings, forcedLanguage });

  // Lock or unlock, depending on `locking`.
  const setLock = (locking) => async (interaction) => {
    const { answer, refusal, language } = begin(interaction);
    if (refusal) {
      return refusal();
    }
    const guild = interaction.guild;
    const channel = interaction.options.getChannel("channel") ?? interaction.channel;
    const values = { channel: `<#${channel?.id}>` };
    if (!channel?.permissionOverwrites) {
      return answer(Status.REFUSED, "lockWrongChannel", values);
    }
    const durationMs = locking ? parseTimerDuration(interaction.options.getString("duration")) : null;
    if (Number.isNaN(durationMs)) {
      return answer(Status.REFUSED, "channelTimerInvalid");
    }
    if (isLocked(channel, guild.id) === locking) {
      // Locking a locked channel again with a duration just sets when it ends.
      if (locking && durationMs) {
        const dueAt = now() + durationMs;
        channelTimers.set({ guildId: guild.id, channelId: channel.id, kind: ChannelTimerKind.UNLOCK, dueAt, moderatorId: interaction.user.id });
        return answer(Status.SUCCESS, "lockTimerMoved", { ...values, until: untilText(language, dueAt) });
      }
      return answer(Status.REFUSED, locking ? "lockAlready" : "unlockNotLocked", values);
    }

    const reason = interaction.options.getString("reason")?.trim() || undefined;
    // A notice for members, in the server's language. Posted before locking
    // (and after unlocking), since a lock can stop the bot posting too.
    const serverLanguage = pickLanguage(guild.preferredLocale, forcedLanguage);
    const notice = translate(serverLanguage, locking ? "lockNotice" : "unlockNotice");
    const postNotice = () => channel.send?.({ content: notice, allowedMentions: { parse: [] } }).catch(() => {});

    try {
      if (locking) {
        await postNotice();
      }
      await channel.permissionOverwrites.edit(
        guild.id,
        Object.fromEntries(LOCKED_PERMISSIONS.map((name) => [name, locking ? false : null])),
        { reason: auditReason(interaction.user, reason) },
      );
      if (!locking) {
        await postNotice();
      }
    } catch (error) {
      if (!isPermissionError(error)) {
        throw error;
      }
      return answer(Status.FAILED, "lockBotMissingPermission", values);
    }

    let dueAt;
    if (locking && durationMs) {
      dueAt = now() + durationMs;
      channelTimers.set({ guildId: guild.id, channelId: channel.id, kind: ChannelTimerKind.UNLOCK, dueAt, moderatorId: interaction.user.id });
    } else {
      // A manual lock or unlock replaces any timer that was running.
      channelTimers.clear(channel.id, ChannelTimerKind.UNLOCK);
    }

    await modLog.post(guild, () => ({
      embed: buildActionLogEmbed({
        moderator: interaction.user,
        summary: `**Channel ${locking ? "locked" : "unlocked"}** · <#${channel.id}>`,
        lines: [reason ? `Reason: ${reason}` : null, dueAt ? `Unlocks <t:${Math.floor(dueAt / 1000)}:R>` : null].filter(Boolean),
        color: locking ? 0xe67e22 : 0x57f287,
      }),
    }), { route: LogRoute.CHANNEL_LOCK });
    if (dueAt) {
      return answer(Status.SUCCESS, "lockDoneUntil", { ...values, until: untilText(language, dueAt) });
    }
    return answer(Status.SUCCESS, locking ? "lockDone" : "unlockDone", values);
  };

  async function slowmode(interaction) {
    const { answer, refusal, language } = begin(interaction);
    if (refusal) {
      return refusal();
    }
    const channel = interaction.options.getChannel("channel") ?? interaction.channel;
    const values = { channel: `<#${channel?.id}>` };
    if (typeof channel?.setRateLimitPerUser !== "function") {
      return answer(Status.REFUSED, "slowmodeWrongChannel", values);
    }

    const input = interaction.options.getString("duration", true).trim().toLowerCase();
    const milliseconds = OFF_WORDS.has(input) ? 0 : parseDuration(input);
    const seconds = Number.isFinite(milliseconds) ? Math.round(milliseconds / 1000) : -1;
    if (seconds < 0 || seconds > MAX_SLOWMODE_SECONDS) {
      return answer(Status.REFUSED, "modInvalidDuration", { max: "6h" });
    }
    const forMs = parseTimerDuration(interaction.options.getString("for"));
    if (Number.isNaN(forMs)) {
      return answer(Status.REFUSED, "channelTimerInvalid");
    }
    // What comes back when a timed slowmode ends: the slowmode from before the
    // first timed change, so stacking timed changes still ends where it began.
    const running = channelTimers.get(channel.id, ChannelTimerKind.SLOWMODE);
    const restore = running ? running.restore : (channel.rateLimitPerUser ?? 0);

    try {
      await channel.setRateLimitPerUser(seconds, auditReason(interaction.user, "Slowmode"));
    } catch (error) {
      if (!isPermissionError(error)) {
        throw error;
      }
      return answer(Status.FAILED, "slowmodeBotMissingPermission", values);
    }

    let dueAt;
    if (forMs) {
      dueAt = now() + forMs;
      channelTimers.set({ guildId: interaction.guildId, channelId: channel.id, kind: ChannelTimerKind.SLOWMODE, dueAt, restore, moderatorId: interaction.user.id });
    } else {
      channelTimers.clear(channel.id, ChannelTimerKind.SLOWMODE);
    }

    const shown = formatDuration(seconds * 1000);
    await modLog.post(interaction.guild, () => ({
      embed: buildActionLogEmbed({
        moderator: interaction.user,
        summary: seconds
          ? `**Slowmode set to ${shown}** · <#${channel.id}>`
          : `**Slowmode turned off** · <#${channel.id}>`,
        lines: dueAt ? [`Goes back to ${restore ? formatDuration(restore * 1000) : "off"} <t:${Math.floor(dueAt / 1000)}:R>`] : [],
      }),
    }), { route: LogRoute.SLOWMODE });
    if (dueAt) {
      return answer(Status.SUCCESS, "slowmodeSetUntil", { ...values, duration: seconds ? shown : translate(language, "slowmodeOffWord"), until: untilText(language, dueAt) });
    }
    return seconds
      ? answer(Status.SUCCESS, "slowmodeSet", { ...values, duration: shown })
      : answer(Status.SUCCESS, "slowmodeOff", values);
  }

  return [
    { name: "lock", data: lockCommandData("lock", "lockCommandDescription", { timed: true }), execute: setLock(true) },
    { name: "unlock", data: lockCommandData("unlock", "unlockCommandDescription"), execute: setLock(false) },
    { name: "slowmode", data: buildSlowmodeCommandData(), execute: slowmode },
  ];
}
