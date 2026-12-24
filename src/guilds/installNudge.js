// "Add Rabble to a server", for people who added Rabble to their own account.
//
// Discord lets someone add an app to their account instead of a server. They
// then see Rabble's commands everywhere, but nearly all of them need Rabble
// in the server they're used in. After one of their commands, the bot adds a
// short private note with an "Add Rabble to a server" button, at most once
// every NUDGE_EVERY_MS per person (members/accountPrefs.js remembers when).
//
// It is only ever shown right after the person used Rabble themselves, and
// only to them: never a DM, never to anyone in a server that has Rabble.
// The note also offers Rabble news by DM (news/newsButtons.js), which stays
// off unless they press it.
//
// In between notes, a command refused for needing a server still gets one
// plain line saying why, without the buttons: "can only be used inside a
// server" reads as nonsense to someone who typed it inside a server.

import { ActionRowBuilder, ApplicationIntegrationType, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits } from "discord.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { Status } from "../logs/actionLog.js";
import { newsButton } from "../news/newsButtons.js";
import { inviteLink } from "./invite.js";

export const NUDGE_EVERY_MS = 7 * 24 * 60 * 60 * 1000;

// True when the command came from someone who added Rabble to their account,
// in a place Rabble itself isn't installed. Discord says who authorised the
// app for each interaction: a server (GuildInstall), the person (UserInstall)
// or both. In a DM with the bot the server entry is "0".
export function isUserInstallOnly(interaction) {
  const owners = interaction?.authorizingIntegrationOwners;
  if (!owners || typeof owners !== "object") {
    return false;
  }
  const guild = owners[ApplicationIntegrationType.GuildInstall];
  return Boolean(owners[ApplicationIntegrationType.UserInstall]) && (guild === undefined || guild === null);
}

// Where the button leads. Someone who can manage the server they're in gets
// it picked already; anyone else chooses from their own servers.
export function addToServerLink(interaction, dashboardUrl) {
  const canManage = Boolean(interaction.guildId) && (BigInt(interaction.memberPermissions?.bitfield ?? 0n) & (PermissionFlagsBits.ManageGuild | PermissionFlagsBits.Administrator)) !== 0n;
  if (dashboardUrl) {
    return `${dashboardUrl.replace(/\/+$/, "")}/invite${canManage ? `?guild=${interaction.guildId}` : ""}`;
  }
  return `${inviteLink(interaction.applicationId)}${canManage ? `&guild_id=${interaction.guildId}` : ""}`;
}

// The note itself.
export function installNudgeMessage({ interaction, language, dashboardUrl, newsOn = false }) {
  const text = (key, values) => translate(language, key, values);
  const lines = [text(interaction.guildId ? "installNudgeHere" : "installNudgeText"), `-# ${text("installNudgeRare")}`];
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(addToServerLink(interaction, dashboardUrl)).setLabel(text("installNudgeAdd")).setEmoji("🦋"),
  );
  // Someone who already gets the news isn't asked again.
  if (!newsOn) {
    row.addComponents(newsButton(true, language));
  }
  return { content: lines.join("\n"), components: [row], allowedMentions: { parse: [] } };
}

// Options: prefs (AccountPrefStore), dashboardUrl, forcedLanguage, logger
export function createInstallNudge({ prefs, dashboardUrl, forcedLanguage, logger }) {
  return {
    // After a command (and its outcome, as the command log gets it). Never
    // throws, and never answers in place of the command: it only follows up.
    async after(interaction, outcome) {
      try {
        if (!isUserInstallOnly(interaction) || !(interaction.replied || interaction.deferred)) {
          return false;
        }
        const language = pickLanguage(interaction.locale, forcedLanguage);
        const userId = interaction.user.id;
        if (prefs.takeNudge(userId, NUDGE_EVERY_MS)) {
          await interaction.followUp({ ...installNudgeMessage({ interaction, language, dashboardUrl, newsOn: prefs.newsOn(userId) }), flags: MessageFlags.Ephemeral });
          return true;
        }
        if (interaction.guildId && outcome?.status === Status.REFUSED && outcome.key === "guildOnly") {
          await interaction.followUp({ content: translate(language, "installNeededHere"), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
        }
      } catch (error) {
        logger?.debug?.("Couldn't suggest adding the bot to a server", { error });
      }
      return false;
    },
  };
}
