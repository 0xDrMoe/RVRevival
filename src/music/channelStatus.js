// A voice channel's status is the line under its name in the channel list.
// While the bot plays music in a channel it shows the song there, unless the
// server switched that off (music/config.js channelStatus).
//
// The bot only ever replaces or clears a status it set itself: one a member
// wrote stays. Setting a status needs Set Voice Channel Status in the channel
// (and Manage Channels too once the bot has left it), and a Stage has none.
// Without the permission the bot simply doesn't set one.

import { ChannelType, PermissionFlagsBits } from "discord.js";

// Discord's limit for a status.
export const MAX_STATUS = 500;

// "🎵 Title · Artist", or "📻 Station" for radio and live streams.
export function statusLine(track) {
  const line = `${track.live ? "📻" : "🎵"} ${track.title}${track.artist ? ` · ${track.artist}` : ""}`;
  return line.slice(0, MAX_STATUS);
}

// Whether the bot may set `channel`'s status. From outside the channel (it
// was moved or disconnected) Discord wants Manage Channels as well.
export function canSetStatus(channel) {
  const me = channel?.guild?.members?.me;
  if (channel?.type !== ChannelType.GuildVoice || typeof channel.setStatus !== "function" || !me) {
    return false;
  }
  const inChannel = me.voice?.channelId === channel.id;
  const needed = inChannel ? [PermissionFlagsBits.SetVoiceChannelStatus] : [PermissionFlagsBits.SetVoiceChannelStatus, PermissionFlagsBits.ManageChannels];
  return Boolean(channel.permissionsFor?.(me)?.has(needed));
}
