// What Discord permissions each feature a server switched on needs, so staff
// can be warned before something silently doesn't happen. Shared by the
// dashboard (permissions from Discord's API answers, apiPermissions.js) and
// the bot (/checkup and the warning after setup commands, botAccess.js).
//
// featureNeeds(settings) lists one entry per thing the bot will do:
//   { feature, permissions, channelId?, optional? }
//   feature      the dashboard page that sets it up (its page_<id> name is
//                shown), or "tempVoice" for the voice-only feature
//   permissions  PermissionFlagsBits names the bot needs
//   channelId    where it needs them (a channel or category); none = server-wide
//   optional     the feature works without them, only less well (log webhooks)
// evaluateNeeds() turns those into problems, given how to read the bot's
// permissions. Roles the bot hands out are checked separately: givenRoles().

import { PermissionFlagsBits } from "discord.js";
import { AutomodAction, normalizeAutomod } from "../automod/config.js";
import { normalizeAppeals } from "../appeals/config.js";
import { normalizeAutomation } from "../channels/automation.js";
import { normalizeColorOptions } from "../colors/options.js";
import { normalizeCalendars } from "../events/options.js";
import { normalizeMilestones } from "../community/milestones.js";
import { normalizeBoostThanks } from "../community/boostThanks.js";
import { normalizeMediaOnly } from "../community/mediaOnly.js";
import { normalizeStarboard } from "../community/starboard.js";
import { Announce, normalizeLeveling } from "../leveling/config.js";
import { normalizeRolePersist } from "../members/rolePersistence.js";
import { normalizeMusic } from "../music/config.js";
import { normalizeWarnThresholds } from "../moderation/warnThresholds.js";
import { normalizeQuoteOptions } from "../quotes/options.js";
import { normalizeAntiNuke, Punishment } from "../raid/antiNuke.js";
import { GateAction, joinGateOn, normalizeJoinGate } from "../raid/raid.js";
import { Setting } from "../settings/guildSettings.js";
import { normalizeCounters } from "../stats/statsCounters.js";
import { normalizeLook } from "../tickets/panel.js";
import { normalizeExtraPanels } from "../tickets/panels.js";

const isId = (value) => typeof value === "string" && /^\d{17,20}$/.test(value);

// Reading a channel's messages and posting in it.
export const POST = ["ViewChannel", "SendMessages", "EmbedLinks"];
const POST_FILES = [...POST, "AttachFiles"];
const LOG_POST = ["ViewChannel", "SendMessages", "EmbedLinks", "AttachFiles"];
const TICKET_THREADS = ["ViewChannel", "SendMessages", "EmbedLinks", "CreatePrivateThreads", "SendMessagesInThreads", "ManageThreads"];
const TICKET_CHANNELS = ["ViewChannel", "SendMessages", "EmbedLinks", "ReadMessageHistory", "ManageChannels", "ManageRoles"];
const TEMP_VOICE = ["ViewChannel", "ManageChannels", "ManageRoles", "MoveMembers", "Connect"];

const SERVER = Symbol("server");

const PUNISH = { timeout: "ModerateMembers", kick: "KickMembers", ban: "BanMembers" };

// Every need of every switched-on feature. `settings` is the server's saved
// settings ({ [Setting]: value }). Never throws on odd saved values.
export function featureNeeds(settings = {}) {
  const needs = [];
  // Server-wide unless a channel is given; an unset channel (null) adds nothing.
  const add = (feature, permissions, channelId = SERVER, optional = false) => {
    if (channelId !== SERVER && !isId(channelId)) {
      return;
    }
    needs.push({ feature, permissions, channelId: channelId === SERVER ? null : channelId, optional });
  };
  const safely = (read) => {
    try {
      read();
    } catch {
      // A value too broken to read can't switch anything on.
    }
  };

  // Logging: every log channel, the routed ones too.
  safely(() => {
    const routes = settings[Setting.LOG_ROUTES] && typeof settings[Setting.LOG_ROUTES] === "object" ? Object.values(settings[Setting.LOG_ROUTES]) : [];
    const logChannels = new Set(
      [settings[Setting.LOGS_CHANNEL], settings[Setting.MOD_LOG_CHANNEL], settings[Setting.SERVER_LOG_CHANNEL], settings[Setting.TICKET_LOG_CHANNEL], ...routes].filter(isId),
    );
    for (const channelId of logChannels) {
      add("logging", LOG_POST, channelId);
      add("logging", ["ManageWebhooks"], channelId, true);
    }
    if (logChannels.size > 0) {
      // "Who did it" in the server log comes from the audit log.
      add("logging", ["ViewAuditLog"], SERVER, true);
    }
    // The weekly server report is an ordinary post in its channel.
    add("logging", POST, settings[Setting.WEEKLY_REPORT_CHANNEL] ?? null);
  });

  // Welcome page: welcome and leave messages, milestones, invite tracking.
  safely(() => {
    const card = settings[Setting.WELCOME_CARD] === true;
    add("welcome", card ? POST_FILES : POST, settings[Setting.WELCOME_CHANNEL] ?? null);
    add("welcome", POST, settings[Setting.LEAVE_CHANNEL] ?? null);
    const milestones = normalizeMilestones(settings[Setting.MILESTONES]);
    if (milestones) {
      add("welcome", POST, milestones.channelId);
    }
    const boostThanks = normalizeBoostThanks(settings[Setting.BOOST_THANKS]);
    if (boostThanks) {
      add("welcome", POST, boostThanks.channelId);
    }
    if (settings[Setting.INVITE_TRACKING] === true) {
      add("welcome", ["ManageGuild"]);
    }
  });

  // Roles & panels: autoroles, role panels, roles on rejoin.
  safely(() => {
    const autoroles = [...(settings[Setting.AUTOROLES] ?? []), ...(settings[Setting.BOT_AUTOROLES] ?? [])].filter(isId);
    const panels = Array.isArray(settings[Setting.ROLE_PANELS]) ? settings[Setting.ROLE_PANELS] : [];
    const persist = normalizeRolePersist(settings[Setting.ROLE_PERSIST]);
    if (autoroles.length > 0 || panels.length > 0 || persist.enabled) {
      add("roles", ["ManageRoles"]);
    }
    for (const panel of panels) {
      add("roles", POST, panel?.channelId ?? null);
    }
  });

  // Custom commands: a button that gives or takes a role.
  safely(() => {
    const tags = Array.isArray(settings[Setting.TAGS]) ? settings[Setting.TAGS] : [];
    const givesRoles = tags.some(
      (tag) => Array.isArray(tag?.buttons) && tag.buttons.some((button) => button?.kind === "role" && isId(button.value)),
    );
    if (givesRoles) {
      add("tags", ["ManageRoles"]);
    }
  });

  // Staff roles page: dehoisting, quarantine, warning steps.
  safely(() => {
    if (settings[Setting.DEHOIST] === true) {
      add("moderation", ["ManageNicknames"]);
    }
    if (isId(settings[Setting.QUARANTINE_ROLE])) {
      add("moderation", ["ManageRoles", "ManageChannels"]);
    }
    const steps = normalizeWarnThresholds(settings[Setting.WARN_THRESHOLDS]);
    const punish = [...new Set(steps.map((step) => PUNISH[step.action]).filter(Boolean))];
    if (punish.length > 0) {
      add("moderation", punish);
    }
  });

  // Automod: deleting messages, and what its actions do to members.
  safely(() => {
    const automod = normalizeAutomod(settings[Setting.AUTOMOD]);
    const rules = Object.values(automod.rules).filter((rule) => rule.enabled);
    if (automod.enabled && rules.length > 0) {
      const permissions = new Set();
      for (const rule of rules) {
        if (rule.action !== AutomodAction.LOG) {
          permissions.add("ManageMessages");
        }
        if (rule.action === AutomodAction.TIMEOUT) {
          permissions.add("ModerateMembers");
        }
      }
      if (permissions.size > 0) {
        add("automod", [...permissions]);
      }
    }
    for (const channelId of normalizeMediaOnly(settings[Setting.MEDIA_ONLY]).channelIds) {
      add("automod", ["ViewChannel", "ManageMessages"], channelId);
    }
  });

  // Raid protection: the join gate, lockdowns and pausing invites.
  safely(() => {
    const gate = normalizeJoinGate(settings[Setting.JOIN_GATE]);
    if (joinGateOn(gate)) {
      const permissions = new Set();
      if ((gate.minAgeDays || gate.noAvatar) && gate.action !== GateAction.ALERT) {
        permissions.add(gate.action === GateAction.BAN ? "BanMembers" : "KickMembers");
      }
      if (gate.kickRaiders) {
        permissions.add("KickMembers");
      }
      if (gate.autoLockdown) {
        permissions.add("ManageChannels").add("ManageRoles");
      }
      if (gate.pauseInvites) {
        permissions.add("ManageGuild");
      }
      if (permissions.size > 0) {
        add("raid", [...permissions]);
      }
    }
  });

  // Anti-nuke reads the audit log and punishes.
  safely(() => {
    const antiNuke = normalizeAntiNuke(settings[Setting.ANTI_NUKE]);
    if (antiNuke.enabled) {
      const punish = { [Punishment.STRIP]: "ManageRoles", [Punishment.KICK]: "KickMembers", [Punishment.BAN]: "BanMembers" }[antiNuke.punishment];
      add("antinuke", ["ViewAuditLog", punish]);
    }
  });

  // Ban appeals: posting them, and unbanning when one is accepted.
  safely(() => {
    const appeals = normalizeAppeals(settings[Setting.APPEALS]);
    if (appeals.enabled) {
      add("appeals", ["BanMembers"]);
      add("appeals", POST, appeals.channelId);
    }
  });

  // Tickets: each posted panel, in threads or channels.
  safely(() => {
    const main = settings[Setting.TICKETS];
    const panels = [
      ...(isId(main?.channelId) ? [{ channelId: main.channelId, look: normalizeLook(settings[Setting.TICKET_PANEL]) }] : []),
      ...normalizeExtraPanels(settings[Setting.TICKET_PANELS]),
    ];
    for (const panel of panels) {
      // The claim lock removes other staff's messages from claimed tickets,
      // so it needs Manage Messages where the tickets are.
      const withLock = (permissions) => (panel.look?.claimLock ? [...permissions, "ManageMessages"] : permissions);
      if (panel.look?.mode === "channel") {
        add("tickets", POST, panel.channelId);
        if (isId(panel.look.categoryId)) {
          add("tickets", withLock(TICKET_CHANNELS), panel.look.categoryId);
        } else {
          add("tickets", withLock(TICKET_CHANNELS));
        }
      } else {
        add("tickets", withLock(TICKET_THREADS), panel.channelId);
      }
    }
  });

  // Levels: rewards, level-up posts, the weekly leaderboard.
  safely(() => {
    const leveling = normalizeLeveling(settings[Setting.LEVELING]);
    if (leveling.enabled) {
      if (leveling.rewards.length > 0) {
        add("levels", ["ManageRoles"]);
      }
      if (leveling.announce === Announce.CHANNEL) {
        add("levels", POST, leveling.announceChannelId);
      }
    }
    add("levels", POST, settings[Setting.WEEKLY_BOARD_CHANNEL] ?? null);
    if (isId(settings[Setting.WEEKLY_BOARD_ROLE])) {
      add("levels", ["ManageRoles"]);
    }
  });

  safely(() => {
    // The Pro supporter role (plans/supporterRoles.js), on the Overview's plan card.
    if (isId(settings[Setting.PRO_SUPPORTER_ROLE])) {
      add("overview", ["ManageRoles"]);
    }
    const birthdays = settings[Setting.BIRTHDAYS];
    add("birthdays", POST, birthdays?.channelId ?? null);
    if (isId(birthdays?.roleId)) {
      add("birthdays", ["ManageRoles"]);
    }
  });

  safely(() => {
    const starboard = normalizeStarboard(settings[Setting.STARBOARD]);
    if (starboard) {
      add("starboard", ["ReadMessageHistory"]);
      add("starboard", POST_FILES, starboard.channelId);
    }
  });

  safely(() => {
    const quotes = normalizeQuoteOptions(settings[Setting.QUOTES]);
    if (quotes.enabled && quotes.channelId) {
      add("quotes", POST_FILES, quotes.channelId);
    }
  });

  safely(() => {
    const colors = Array.isArray(settings[Setting.COLORS]) ? settings[Setting.COLORS] : [];
    if (colors.length > 0) {
      add("colors", ["ManageRoles"]);
      add("colors", POST_FILES, normalizeColorOptions(settings[Setting.COLOR_OPTIONS]).channelId);
    }
  });

  // Event calendars: the calendar's picture, and reminders where they go.
  safely(() => {
    for (const calendar of normalizeCalendars(settings[Setting.CALENDARS]).calendars) {
      add("events", POST_FILES, calendar.channelId);
      add("events", POST, calendar.reminderChannelId);
    }
  });

  // Country roles: picking gives roles; the country channel is kept tidy.
  safely(() => {
    if (isId(settings[Setting.COUNTRY_CHANNEL])) {
      add("country", ["ManageRoles"]);
      add("country", [...POST, "ManageMessages"], settings[Setting.COUNTRY_CHANNEL]);
    }
  });

  safely(() => {
    if (settings[Setting.MUSIC] && typeof settings[Setting.MUSIC] === "object") {
      add("music", ["Connect", "Speak"]);
      // The song as the voice channel's status: music plays without it.
      if (normalizeMusic(settings[Setting.MUSIC]).channelStatus) {
        add("music", ["SetVoiceChannelStatus"], SERVER, true);
      }
    }
  });

  safely(() => {
    const counters = normalizeCounters(settings[Setting.STATS_COUNTERS]);
    for (const counter of counters) {
      if (counter.channelId) {
        add("counters", ["ViewChannel", "ManageChannels"], counter.channelId);
      } else if (counter.categoryId) {
        add("counters", ["ViewChannel", "ManageChannels"], counter.categoryId);
      } else {
        add("counters", ["ManageChannels"]);
      }
    }
  });

  safely(() => {
    const tempVoice = settings[Setting.TEMP_VOICE];
    if (isId(tempVoice?.hubChannelId)) {
      add("tempVoice", TEMP_VOICE, isId(tempVoice.categoryId) ? tempVoice.categoryId : tempVoice.hubChannelId);
    }
  });

  safely(() => {
    for (const responder of Array.isArray(settings[Setting.AUTO_RESPONDERS]) ? settings[Setting.AUTO_RESPONDERS] : []) {
      add("responders", ["ViewChannel", "SendMessages"], responder?.channelId ?? null);
    }
  });

  // Channel automation: each list needs its own permission in its channels.
  safely(() => {
    const automation = normalizeAutomation(settings[Setting.CHANNEL_AUTOMATION]);
    const ids = (list) => list.map((entry) => (typeof entry === "string" ? entry : entry?.channelId));
    for (const channelId of ids(automation.publish)) add("automation", ["ViewChannel", "SendMessages", "ManageMessages"], channelId);
    for (const channelId of ids(automation.threads)) add("automation", ["ViewChannel", "CreatePublicThreads"], channelId);
    for (const channelId of ids(automation.keepAlive)) add("automation", ["ViewChannel", "ManageThreads"], channelId);
    for (const channelId of ids(automation.autoDelete)) add("automation", ["ViewChannel", "ReadMessageHistory", "ManageMessages"], channelId);
    for (const channelId of ids(automation.slowmode)) add("automation", ["ViewChannel", "ManageChannels"], channelId);
    for (const channelId of ids(automation.reactions)) add("automation", ["ViewChannel", "ReadMessageHistory", "AddReactions"], channelId);
    if (automation.countingChannelId) {
      add("automation", ["ViewChannel", "SendMessages", "ManageMessages", "AddReactions"], automation.countingChannelId);
    }
    if (automation.bump?.channelId) {
      add("automation", ["ViewChannel", "SendMessages"], automation.bump.channelId);
    }
  });

  return needs;
}

// [{ roleId, use, page }] for every role a feature hands out, so a role at or
// above the bot's highest one can be flagged (Discord refuses to give it).
export function givenRoles(settings = {}) {
  const list = [];
  const add = (roleId, use, page) => isId(roleId) && list.push({ roleId, use, page });
  for (const roleId of settings[Setting.AUTOROLES] ?? []) {
    add(roleId, "autorole", "roles");
  }
  for (const roleId of settings[Setting.BOT_AUTOROLES] ?? []) {
    add(roleId, "autorole", "roles");
  }
  for (const panel of Array.isArray(settings[Setting.ROLE_PANELS]) ? settings[Setting.ROLE_PANELS] : []) {
    for (const entry of panel?.roles ?? []) {
      add(entry?.roleId, "rolePanel", "roles");
    }
  }
  for (const reward of settings[Setting.LEVELING]?.rewards ?? []) {
    add(reward?.roleId, "levelReward", "levels");
  }
  add(settings[Setting.WEEKLY_BOARD_ROLE], "weeklyBoard", "levels");
  add(settings[Setting.QUARANTINE_ROLE], "quarantine", "moderation");
  add(settings[Setting.BIRTHDAYS]?.roleId, "birthday", "birthdays");
  add(settings[Setting.PRO_SUPPORTER_ROLE], "proSupporter", "overview");
  for (const color of Array.isArray(settings[Setting.COLORS]) ? settings[Setting.COLORS] : []) {
    add(color?.roleId, "color", "colors");
  }
  return list;
}

const ALL_NAMES = Object.keys(PermissionFlagsBits);

// The names in `permissions` that `bits` lacks (Administrator lacks nothing).
export function missingNames(bits, permissions) {
  if ((bits & PermissionFlagsBits.Administrator) === PermissionFlagsBits.Administrator) {
    return [];
  }
  return permissions.filter((name) => ALL_NAMES.includes(name) && (bits & PermissionFlagsBits[name]) !== PermissionFlagsBits[name]);
}

// Problems for `needs`, merged per feature, channel and optional-ness:
//   [{ feature, channelId, missing, optional }]
// `access` reads the bot's permissions as bigints:
//   server()           server-wide
//   channel(id)        in a channel or category; null when it no longer
//                      exists (the checkup flags deleted channels on its own)
export function evaluateNeeds(needs, access) {
  const merged = new Map();
  const server = access.server();
  for (const need of needs) {
    const bits = need.channelId ? access.channel(need.channelId) : server;
    if (bits === null || bits === undefined) {
      continue;
    }
    const missing = missingNames(bits, need.permissions);
    if (missing.length === 0) {
      continue;
    }
    const key = `${need.feature}:${need.channelId ?? ""}:${need.optional ? 1 : 0}`;
    const entry = merged.get(key) ?? { feature: need.feature, channelId: need.channelId, missing: [], optional: need.optional };
    entry.missing = [...new Set([...entry.missing, ...missing])];
    merged.set(key, entry);
  }
  // Must-haves first, then server-wide before per channel.
  return [...merged.values()].sort((a, b) => Number(a.optional) - Number(b.optional) || Number(Boolean(a.channelId)) - Number(Boolean(b.channelId)));
}

// The problems that `after` has and `before` didn't: what a change just broke.
export function newProblems(before, after) {
  const seen = new Set(before.flatMap((problem) => problem.missing.map((name) => `${problem.feature}:${problem.channelId ?? ""}:${name}`)));
  return after
    .map((problem) => ({ ...problem, missing: problem.missing.filter((name) => !seen.has(`${problem.feature}:${problem.channelId ?? ""}:${name}`)) }))
    .filter((problem) => problem.missing.length > 0);
}
