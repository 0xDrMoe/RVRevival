// The pictures, videos and link previews in a message that Discord's own
// content scanning marks as explicit, gore or self-harm. Discord puts the mark
// on the message, so the bot never opens a file to judge it.
//
// The mark can arrive a moment after the message does (Discord scans in the
// background and sends the message again as an edit), so automod.js looks at
// edits as well.

import { AttachmentFlags, EmbedFlags } from "discord.js";

// What Discord can mark media as. The names go in the mod log (English, like
// the other logs).
export const FlaggedKind = Object.freeze({
  EXPLICIT: "explicit",
  GORE: "gore",
  SELF_HARM: "self-harm",
});

// Each kind's bit on a file and on a link preview.
const KIND_BITS = [
  { kind: FlaggedKind.EXPLICIT, file: AttachmentFlags.ContainsExplicitContent, preview: EmbedFlags.ContainsExplicitContent },
  { kind: FlaggedKind.GORE, file: AttachmentFlags.ContainsGoreContent, preview: EmbedFlags.ContainsGoreContent },
  { kind: FlaggedKind.SELF_HARM, file: AttachmentFlags.ContainsSelfHarmContent, preview: EmbedFlags.ContainsSelfHarmContent },
];

// Flags as a plain number: discord.js wraps a file's flags, and keeps a link
// preview's as Discord sent them.
const bitsOf = (flags) => Number((typeof flags === "object" ? flags?.bitfield : flags) ?? 0) || 0;

// A message and the messages it forwards: a forward shows another message's
// files and previews as its own.
const shownMessages = (message) => [message, ...(message.messageSnapshots?.values?.() ?? [])];

// The kinds Discord marked this message's media as, in a fixed order. Empty
// for a message with no marked media.
export function flaggedKinds(message) {
  let files = 0;
  let previews = 0;
  for (const shown of shownMessages(message)) {
    for (const attachment of shown.attachments?.values?.() ?? []) {
      files |= bitsOf(attachment.flags);
    }
    for (const embed of shown.embeds ?? []) {
      previews |= bitsOf(embed.data?.flags ?? embed.flags);
    }
  }
  return KIND_BITS.filter((entry) => (files & entry.file) !== 0 || (previews & entry.preview) !== 0).map((entry) => entry.kind);
}

// Whether the channel is age-restricted. A thread or forum post follows the
// channel it's in.
export const isAgeRestricted = (channel) => Boolean(channel?.nsfw ?? channel?.parent?.nsfw);

// The kinds the flagged media rule acts on in this channel. Explicit media is
// what an age-restricted channel is for, so it's left alone there; gore and
// self-harm are caught everywhere.
export function unwelcomeKinds(message) {
  const kinds = flaggedKinds(message);
  return isAgeRestricted(message.channel) ? kinds.filter((kind) => kind !== FlaggedKind.EXPLICIT) : kinds;
}
