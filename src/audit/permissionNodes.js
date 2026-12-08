// Every Discord permission, for /serveraudit's permission-by-permission view:
// what it lets someone do, how risky it is, and where it has any effect.
//
//   tier   critical   can take the server over or empty it
//          staff      only staff should hold it
//          sensitive  fine for trusted members, a nuisance or a leak for everyone
//          everyday   what ordinary members normally have
//   scope  server     only counts server-wide; in a channel's permissions it does nothing
//          voice      only counts in voice and stage channels
//          all        counts in every kind of channel
//
// tests/serverAudit.test.js fails when discord.js adds a permission that
// isn't listed here.

import { PermissionFlagsBits } from "discord.js";
import { permissionName } from "../permissions/botAccess.js";

const node = (name, group, tier, scope, what) => ({ name, group, tier, scope, what });

export const PERMISSION_NODES = [
  node("Administrator", "General", "critical", "server", "Every permission, in every channel, whatever the channel says. Only the role order still applies."),
  node("ManageGuild", "General", "critical", "server", "Rename the server, change its settings and region, add bots, edit AutoMod, see every invite."),
  node("ManageRoles", "General", "critical", "all", "Create, edit and delete roles below their own, and give them to anyone. In a channel it is Manage Permissions: they can grant themselves anything there."),
  node("ManageChannels", "General", "critical", "all", "Create, rename, move and delete channels and categories."),
  node("ManageWebhooks", "General", "critical", "all", "Create, edit and delete webhooks, which post under any name without an account."),
  node("ViewAuditLog", "General", "staff", "server", "Read the record of every staff action and setting change."),
  node("ViewGuildInsights", "General", "sensitive", "server", "Read the server's growth and activity statistics."),
  node("ViewCreatorMonetizationAnalytics", "General", "sensitive", "server", "Read role subscription earnings."),
  node("ManageGuildExpressions", "General", "staff", "server", "Edit and delete any emoji, sticker and soundboard sound."),
  node("CreateGuildExpressions", "General", "sensitive", "server", "Add emojis, stickers and soundboard sounds, and edit their own."),
  node("ViewChannel", "General", "everyday", "all", "See the channel and read it. Without it the channel is hidden."),

  node("KickMembers", "Membership", "critical", "server", "Remove members from the server. They can rejoin with an invite."),
  node("BanMembers", "Membership", "critical", "server", "Ban members and delete their recent messages."),
  node("ModerateMembers", "Membership", "staff", "server", "Time members out, so they can't talk, react or join voice."),
  node("ManageNicknames", "Membership", "staff", "server", "Change other members' nicknames."),
  node("ChangeNickname", "Membership", "everyday", "server", "Change their own nickname."),
  node("CreateInstantInvite", "Membership", "sensitive", "all", "Create invite links to the server."),

  node("SendMessages", "Text", "everyday", "all", "Post messages (and create posts in forums)."),
  node("SendMessagesInThreads", "Text", "everyday", "all", "Post in threads and forum posts. Separate from Send Messages: a read-only channel can still have chatty threads."),
  node("CreatePublicThreads", "Text", "everyday", "all", "Start threads everyone in the channel can see."),
  node("CreatePrivateThreads", "Text", "sensitive", "all", "Start invite-only threads that only staff with Manage Threads can see into."),
  node("EmbedLinks", "Text", "everyday", "all", "Links they post show a preview."),
  node("AttachFiles", "Text", "everyday", "all", "Upload images and files."),
  node("AddReactions", "Text", "everyday", "all", "Add new reactions to messages."),
  node("UseExternalEmojis", "Text", "everyday", "all", "Use emojis from other servers."),
  node("UseExternalStickers", "Text", "everyday", "all", "Use stickers from other servers."),
  node("ReadMessageHistory", "Text", "everyday", "all", "Read messages sent before they opened the channel. Without it a channel looks empty."),
  node("SendTTSMessages", "Text", "sensitive", "all", "Send messages that everyone's client reads aloud."),
  node("SendVoiceMessages", "Text", "everyday", "all", "Send voice messages."),
  node("SendPolls", "Text", "everyday", "all", "Create polls."),
  node("UseApplicationCommands", "Text", "everyday", "all", "Use slash commands and apps, Rabble's included."),
  node("UseExternalApps", "Text", "sensitive", "all", "Apps a member installed for themselves can post publicly. Without it their answers are private."),
  node("MentionEveryone", "Text", "staff", "all", "Ping @everyone, @here and every role, pingable or not."),
  node("ManageMessages", "Text", "staff", "all", "Delete anyone's messages and remove embeds."),
  node("PinMessages", "Text", "sensitive", "all", "Pin and unpin messages."),
  node("BypassSlowmode", "Text", "sensitive", "all", "Ignore a channel's slowmode."),
  node("ManageThreads", "Text", "staff", "all", "Rename, close, delete and see into every thread, private ones too."),

  node("Connect", "Voice", "everyday", "voice", "Join voice and stage channels."),
  node("Speak", "Voice", "everyday", "voice", "Talk in voice channels."),
  node("Stream", "Voice", "everyday", "voice", "Share their camera or screen."),
  node("UseVAD", "Voice", "everyday", "voice", "Talk without holding push-to-talk."),
  node("UseSoundboard", "Voice", "everyday", "voice", "Play soundboard sounds."),
  node("UseExternalSounds", "Voice", "everyday", "voice", "Play soundboard sounds from other servers."),
  node("UseEmbeddedActivities", "Voice", "everyday", "all", "Start activities (games and apps) in a channel."),
  node("SetVoiceChannelStatus", "Voice", "everyday", "voice", "Set the status line shown under a voice channel."),
  node("RequestToSpeak", "Voice", "everyday", "voice", "Ask to speak in a stage channel."),
  node("PrioritySpeaker", "Voice", "sensitive", "voice", "Be heard over everyone else in voice."),
  node("MuteMembers", "Voice", "staff", "voice", "Mute other members in voice."),
  node("DeafenMembers", "Voice", "staff", "voice", "Deafen other members in voice."),
  node("MoveMembers", "Voice", "staff", "voice", "Move members between voice channels and disconnect them."),

  node("CreateEvents", "Events", "sensitive", "all", "Create server events, and edit their own."),
  node("ManageEvents", "Events", "staff", "all", "Edit and cancel anyone's events."),
].map((entry) => Object.freeze({ ...entry, bit: PermissionFlagsBits[entry.name], label: permissionName("en", entry.name) }));

export const NODE_GROUPS = ["General", "Membership", "Text", "Voice", "Events"];
export const TIERS = ["critical", "staff", "sensitive", "everyday"];
export const TIER_LABEL = { critical: "Server control", staff: "Staff", sensitive: "Sensitive", everyday: "Everyday" };
export const ALL_BITS = PERMISSION_NODES.reduce((bits, entry) => bits | entry.bit, 0n);
// Bits that do nothing in a channel's permissions, by kind of channel.
export const SERVER_ONLY_BITS = PERMISSION_NODES.filter((entry) => entry.scope === "server").reduce((bits, entry) => bits | entry.bit, 0n);
export const VOICE_ONLY_BITS = PERMISSION_NODES.filter((entry) => entry.scope === "voice").reduce((bits, entry) => bits | entry.bit, 0n);
// Text, announcement, forum and media channels have no voice.
const NO_VOICE = new Set([0, 5, 15, 16]);
const CATEGORY = 4;

// The bits that have no effect in `channel`'s own permissions. A category
// passes its entries to every kind of channel, so only server-wide ones count there.
export const inertBits = (channel) => (channel.type === CATEGORY ? SERVER_ONLY_BITS : NO_VOICE.has(channel.type) ? SERVER_ONLY_BITS | VOICE_ONLY_BITS : SERVER_ONLY_BITS);

export const nodesIn = (bits) => PERMISSION_NODES.filter((entry) => (BigInt(bits) & entry.bit) === entry.bit);
export const labelsIn = (bits) => nodesIn(bits).map((entry) => entry.label).join(", ");

// What someone whose only roles are @everyone and `role` (or @everyone alone)
// can do in `channel`: Discord's own order, the role's permissions, then the
// channel's entries for @everyone, then for the role.
export function effectiveIn(channel, everyone, role = null) {
  let bits = everyone.permissions | (role?.permissions ?? 0n);
  if ((bits & PermissionFlagsBits.Administrator) !== 0n) {
    return ALL_BITS;
  }
  const entry = (id) => channel.overwrites.find((overwrite) => overwrite.id === id && overwrite.type !== "member");
  const own = entry(everyone.id);
  if (own) {
    bits = (bits & ~own.deny) | own.allow;
  }
  const roles = role ? entry(role.id) : null;
  if (roles) {
    bits = (bits & ~roles.deny) | roles.allow;
  }
  // Nothing works in a channel you can't see.
  return (bits & PermissionFlagsBits.ViewChannel) === 0n ? 0n : bits & ALL_BITS;
}
