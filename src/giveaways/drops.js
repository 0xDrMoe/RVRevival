// Giveaway drops: a prize anyone can grab by clicking first, as in GiveawayBot
// and Carl-bot. `/giveaway drop prize [channel] [role]` posts the message.
//
// A drop keeps no rows: the message is the state. The button's custom ID says
// who posted it and which role (if any) may claim it, and the first click
// disables the button and names the winner, so a drop still works after a
// restart. Clicks that race each other are settled in memory (`claiming`)
// before anything is awaited, so only one person can win.

import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags } from "discord.js";
import { translate } from "../i18n/i18n.js";

export const DROP_PREFIX = "gdrop:";
const COLOR_OPEN = 0xeb459e;
const COLOR_CLAIMED = 0x80848e;

export const dropButtonId = (hostId, roleId) => `${DROP_PREFIX}${hostId}:${roleId ?? "0"}`;

// { hostId, roleId } from a button's custom ID, or undefined.
export function parseDropButton(customId) {
  const match = /^gdrop:(\d{17,20}):(\d{17,20}|0)$/.exec(customId ?? "");
  return match ? { hostId: match[1], roleId: match[2] === "0" ? null : match[2] } : undefined;
}

// The drop's message. `winnerId` set means it has been claimed.
export function buildDropMessage({ prize, hostId, roleId = null, winnerId = null, claimedAt = null, language }) {
  const text = (key, values) => translate(language, key, values);
  const lines = winnerId
    ? [text("dropClaimedBy", { winner: `<@${winnerId}>`, when: `<t:${Math.floor(claimedAt / 1000)}:R>` })]
    : [text("dropHowTo")];
  if (!winnerId && roleId) {
    lines.push(text("giveawayEmbedRole", { role: `<@&${roleId}>` }));
  }
  lines.push(text("giveawayEmbedHost", { host: `<@${hostId}>` }));
  const embed = new EmbedBuilder()
    .setColor(winnerId ? COLOR_CLAIMED : COLOR_OPEN)
    .setTitle(`🎁 ${prize}`.slice(0, 256))
    .setDescription(lines.join("\n"))
    .setFooter({ text: text("dropFooter") });
  const button = new ButtonBuilder()
    .setCustomId(dropButtonId(hostId, roleId))
    .setEmoji("🎁")
    .setStyle(winnerId ? ButtonStyle.Secondary : ButtonStyle.Success)
    .setLabel(text(winnerId ? "dropClaimedButton" : "dropClaimButton"))
    .setDisabled(Boolean(winnerId));
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button)], allowedMentions: { parse: [] } };
}

// The prize name from a drop message's embed title.
const prizeOf = (message) => String(message?.embeds?.[0]?.title ?? "").replace(/^🎁\s*/, "") || "?";

const isClaimed = (message) => Boolean(message?.components?.[0]?.components?.[0]?.disabled);

// Options: language(interaction) -> code, logger, now
export function createDropClaimer({ language, logger, now = Date.now }) {
  // message IDs being claimed right now
  const claiming = new Set();

  return async function handleDropButton(interaction) {
    const lang = language(interaction);
    const reply = (key, values = {}) =>
      interaction.reply({ content: translate(lang, key, values), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    const drop = parseDropButton(interaction.customId);
    const message = interaction.message;
    if (!drop || !interaction.inCachedGuild() || !message) {
      return reply("giveawayGone");
    }
    if (isClaimed(message) || claiming.has(message.id)) {
      return reply("dropTooLate");
    }
    if (interaction.user.id === drop.hostId) {
      return reply("dropOwnDrop");
    }
    if (drop.roleId && !interaction.member.roles.cache.has(drop.roleId)) {
      return reply("dropNeedsRole", { role: `<@&${drop.roleId}>` });
    }
    claiming.add(message.id);
    try {
      const prize = prizeOf(message);
      await interaction.update(
        buildDropMessage({ prize, hostId: drop.hostId, roleId: drop.roleId, winnerId: interaction.user.id, claimedAt: now(), language: lang }),
      );
      await interaction
        .followUp({ content: translate(lang, "dropWon", { winner: `<@${interaction.user.id}>`, prize, host: `<@${drop.hostId}>` }), allowedMentions: { users: [interaction.user.id] } })
        .catch((error) => logger?.debug?.("Couldn't announce a drop winner", { guildId: interaction.guildId, error }));
      logger?.info?.("Giveaway drop claimed", { guildId: interaction.guildId, messageId: message.id, winnerId: interaction.user.id });
    } finally {
      // The disabled button now guards it; keep the ID a little while for clicks already on their way.
      setTimeout(() => claiming.delete(message.id), 60_000).unref?.();
    }
    return undefined;
  };
}
