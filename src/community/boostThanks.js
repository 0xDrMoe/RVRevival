// Boost thank-you (/welcome boost or the dashboard's Welcome page): when a
// member starts boosting the server, the bot thanks them in a channel.
//
// Saved as Setting.BOOST_THANKS { channelId, message }, message null for the
// default in the server's language.
//
// Discord tells bots a member started boosting (their "boosting since" date
// appears), not about each boost, so someone who is already boosting and adds
// another boost isn't thanked a second time.
//
// Messages use the "boost" variables (dashboard/public/variables.js): {user},
// {username}, {server}, {boosts} and {tier}.

import { escapeMarkdown, PermissionFlagsBits } from "discord.js";
import { fillVariables, usedVariables } from "../dashboard/public/variables.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { reportIfMissing } from "../permissions/botAccess.js";
import { Setting } from "../settings/guildSettings.js";
import { canPost } from "../utils/rateLimits.js";
import { MAX_MESSAGE_LENGTH } from "./welcome.js";

// When the bot didn't know the member before the change (it restarted, or
// never saw them), Discord's old copy can't say whether they were boosting.
// The boost then counts only if it started this recently.
export const RECENT_BOOST_MS = 60_000;
// Boosts already thanked are remembered, so one boost is never thanked twice.
const MAX_REMEMBERED = 1000;
// The variables that need the server's boost numbers fresh from Discord.
const COUNT_VARIABLES = ["boosts", "tier"];
const POST_PERMISSIONS = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages];

export class InvalidBoostThanks extends Error {
  name = "InvalidBoostThanks";
}

const isSnowflake = (value) => typeof value === "string" && /^\d{17,20}$/.test(value);

// The saved setting, cleaned up, or null when the thank-you is off.
export function normalizeBoostThanks(value) {
  if (!value || typeof value !== "object" || !isSnowflake(value.channelId)) {
    return null;
  }
  const message = typeof value.message === "string" && value.message.trim() ? value.message.trim().slice(0, MAX_MESSAGE_LENGTH) : null;
  return { channelId: value.channelId, message };
}

// Checks a value from the dashboard or /welcome. Returns what to save (null
// switches the thank-you off). Throws InvalidBoostThanks.
export function checkBoostThanks(value, { channelOk = () => true } = {}) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new InvalidBoostThanks("Send the boost thank-you as an object.");
  }
  if (!isSnowflake(value.channelId) || !channelOk(value.channelId)) {
    throw new InvalidBoostThanks("Pick a text channel from this server for the boost thank-you.");
  }
  if (value.message !== null && value.message !== undefined && typeof value.message !== "string") {
    throw new InvalidBoostThanks("Send the boost thank-you message as text.");
  }
  const message = typeof value.message === "string" ? value.message.replace(/\r\n?/g, "\n").trim() : "";
  if (message.length > MAX_MESSAGE_LENGTH) {
    throw new InvalidBoostThanks(`Keep the boost thank-you under ${MAX_MESSAGE_LENGTH} characters.`);
  }
  return { channelId: value.channelId, message: message || null };
}

export const describeBoostThanks = (value) => {
  const config = normalizeBoostThanks(value);
  return config ? `in <#${config.channelId}>${config.message ? " · own message" : ""}` : "off";
};

// Fills in the variables. The member's name and the server's name can't add
// formatting; only {user} mentions anyone.
export function renderBoostTemplate(template, { member, guild }) {
  const name = member.displayName ?? member.user?.globalName ?? member.user?.username ?? "";
  return fillVariables(template, "boost", {
    user: `<@${member.id}>`,
    username: escapeMarkdown(name),
    server: escapeMarkdown(guild.name ?? ""),
    boosts: new Intl.NumberFormat("en-US").format(guild.premiumSubscriptionCount ?? 0),
    tier: String(guild.premiumTier ?? 0),
  }).slice(0, 2000);
}

// The thank-you for `member`, in the server's own words or the default.
export function boostPayload(config, { member, guild, language }) {
  return { content: renderBoostTemplate(config.message ?? translate(language, "boostThanksDefault"), { member, guild }) };
}

// Whether this change is a member starting to boost. `oldMember` is Discord's
// copy from before the change, which is partial when the bot didn't know them.
export function startedBoosting(oldMember, newMember, now = Date.now()) {
  const since = newMember.premiumSinceTimestamp ?? null;
  if (!since || newMember.user?.bot) {
    return false;
  }
  if (oldMember && !oldMember.partial) {
    return !oldMember.premiumSinceTimestamp;
  }
  return Math.abs(now - since) < RECENT_BOOST_MS;
}

// Options: guildSettings, logger, forcedLanguage, now (tests)
export function createBoostThanks({ guildSettings, logger, forcedLanguage, now = Date.now }) {
  // "<server>:<member>" -> the "boosting since" time already thanked.
  const thanked = new Map();
  const warned = new Set();

  function remember(key, since) {
    thanked.delete(key);
    thanked.set(key, since);
    // Map keeps insertion order, so the first is the oldest.
    while (thanked.size > MAX_REMEMBERED) {
      thanked.delete(thanked.keys().next().value);
    }
  }

  return {
    async memberUpdated(oldMember, newMember) {
      const guild = newMember.guild;
      const config = normalizeBoostThanks(guildSettings.get(guild.id, Setting.BOOST_THANKS));
      if (!config || !startedBoosting(oldMember, newMember, now())) {
        return;
      }
      const key = `${guild.id}:${newMember.id}`;
      if (thanked.get(key) === newMember.premiumSinceTimestamp) {
        return;
      }
      // Remembered before posting, so two updates at once can't both thank.
      remember(key, newMember.premiumSinceTimestamp);

      const channel = guild.channels.cache.get(config.channelId);
      if (!channel?.isTextBased?.() || !canPost(channel)) {
        if (!warned.has(guild.id)) {
          warned.add(guild.id);
          logger.warn("Couldn't post a boost thank-you. Give the bot View Channel and Send Messages in its channel.", { guildId: guild.id });
        }
        if (channel?.isTextBased?.()) {
          reportIfMissing(guild, { feature: "welcome", permissions: POST_PERMISSIONS, channel, logger });
        }
        return;
      }
      const language = pickLanguage(guild.preferredLocale, forcedLanguage);
      const template = config.message ?? translate(language, "boostThanksDefault");
      // Discord may tell the bot about the member before the server's new boost
      // count, so a message that shows the count asks for the server afresh.
      if (COUNT_VARIABLES.some((name) => usedVariables(template, "boost").includes(name))) {
        await guild.fetch?.().catch((error) => logger.debug("Couldn't refresh a server's boost count", { guildId: guild.id, error }));
      }
      try {
        await channel.send({ ...boostPayload(config, { member: newMember, guild, language }), allowedMentions: { users: [newMember.id] } });
        warned.delete(guild.id);
      } catch (error) {
        logger.warn("Couldn't post a boost thank-you", { guildId: guild.id, error });
      }
    },

    // A member who leaves loses their boost; a later one is a new boost.
    memberLeft(member) {
      thanked.delete(`${member.guild.id}:${member.id}`);
    },
  };
}
