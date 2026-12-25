// Commands that work anywhere: in servers that have Rabble, in DMs, and in
// servers that don't have it, for people who added Rabble to their own
// account (a "user install").
//
// Most commands need Rabble in the server (its roles, channels and settings),
// so they are offered only where a server installed it. The few built with
// worksAnywhere() need nothing from a server, or have a simpler form without
// one, and give someone who only added Rabble to their account something
// real to use:
//
//   /coinflip /roll /choose /8ball   games
//   /timestamp /time                 times and time zones
//   /colorpreview                    a color as a picture (no roles involved)
//   /remind                          reminders, by DM outside a Rabble server
//   /userinfo /whois /avatar         about an account
//   /guide /help /botinfo /ping      about Rabble
//   /mydata                          what Rabble keeps about you
//   Make it a quote (message app)    a quote card, not saved outside a Rabble server
//
// Every other command is registered for server installs only
// (registeredCommandData in permissions/commandRules.js), so Discord doesn't
// show someone a command that can't work where they are.

import { ApplicationIntegrationType, InteractionContextType } from "discord.js";

export const ANYWHERE_CONTEXTS = Object.freeze([InteractionContextType.Guild, InteractionContextType.BotDM, InteractionContextType.PrivateChannel]);
export const ANYWHERE_INSTALLS = Object.freeze([ApplicationIntegrationType.GuildInstall, ApplicationIntegrationType.UserInstall]);

// Marks a slash command or app builder as usable everywhere.
export function worksAnywhere(builder) {
  return builder.setContexts(...ANYWHERE_CONTEXTS).setIntegrationTypes(...ANYWHERE_INSTALLS);
}

// True where Rabble is installed in the server the interaction came from
// (the bot is a member, so its roles, channels and settings are there).
export const inRabbleServer = (interaction) => Boolean(interaction.inCachedGuild?.());

// Registered command JSON → whether it is offered to user installs.
export const isAnywhereCommand = (data) => Array.isArray(data?.integration_types) && data.integration_types.includes(ApplicationIntegrationType.UserInstall);
