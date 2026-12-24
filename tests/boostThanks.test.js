import { ChannelType } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import {
  boostPayload,
  checkBoostThanks,
  createBoostThanks,
  describeBoostThanks,
  InvalidBoostThanks,
  normalizeBoostThanks,
  RECENT_BOOST_MS,
  renderBoostTemplate,
  startedBoosting,
} from "../src/community/boostThanks.js";
import { variableError } from "../src/dashboard/public/variables.js";
import { checkSettingChanges, describeValue, InvalidSetting } from "../src/dashboard/settingsRules.js";
import { translate } from "../src/i18n/i18n.js";
import { featureNeeds } from "../src/permissions/featureNeeds.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { buildTestMessages, TestKind, TestReason, TestUnavailable } from "../src/testing/testMessages.js";
import { fakeLogger } from "./helpers/fakes.js";

const GUILD_ID = "900000000000000001";
const CHANNEL_ID = "800000000000000001";
const USER_ID = "300000000000000020";
const NOW = Date.parse("2026-12-24T12:00:00Z");
const MINUTE = 60_000;

// A server with 13 boosts as the bot last heard; Discord itself says 14 once asked.
function fakeGuild({ canPost = true } = {}) {
  const guild = {
    id: GUILD_ID,
    name: "Rumbleverse *Revival*",
    preferredLocale: "en-US",
    premiumSubscriptionCount: 13,
    premiumTier: 1,
    members: { me: { id: "100000000000000001" } },
  };
  const channel = {
    id: CHANNEL_ID,
    guild,
    isTextBased: () => true,
    permissionsFor: () => ({ has: () => canPost }),
    send: vi.fn(async () => ({})),
  };
  guild.channels = { cache: new Map([[CHANNEL_ID, channel]]) };
  guild.fetch = vi.fn(async () => {
    guild.premiumSubscriptionCount = 14;
    guild.premiumTier = 2;
    return guild;
  });
  return guild;
}

// A member as Discord's events give them: `since` is when they started boosting.
const fakeMember = (guild, { since = null, partial = false, bot = false, id = USER_ID, name = "Big_Rumbler" } = {}) => ({
  id,
  guild,
  partial,
  premiumSinceTimestamp: since,
  displayName: name,
  user: { id, username: name, bot },
});

async function setup({ saved = { channelId: CHANNEL_ID, message: null }, canPost = true } = {}) {
  const guild = fakeGuild({ canPost });
  const guildSettings = new GuildSettings();
  if (saved) {
    await guildSettings.set(GUILD_ID, Setting.BOOST_THANKS, saved);
  }
  let time = NOW;
  const logger = fakeLogger();
  const boostThanks = createBoostThanks({ guildSettings, logger, now: () => time });
  const update = (before, after) => boostThanks.memberUpdated(fakeMember(guild, before), fakeMember(guild, after));
  return {
    guild,
    guildSettings,
    boostThanks,
    logger,
    update,
    send: guild.channels.cache.get(CHANNEL_ID).send,
    later: (ms) => {
      time += ms;
    },
  };
}

describe("the boost thank-you setting", () => {
  it("reads what was saved, and is off without a channel", () => {
    expect(normalizeBoostThanks({ channelId: CHANNEL_ID, message: "  Thanks {user}  " })).toEqual({ channelId: CHANNEL_ID, message: "Thanks {user}" });
    expect(normalizeBoostThanks({ channelId: CHANNEL_ID })).toEqual({ channelId: CHANNEL_ID, message: null });
    expect(normalizeBoostThanks({ message: "Thanks" })).toBeNull();
    expect(normalizeBoostThanks(undefined)).toBeNull();
    expect(normalizeBoostThanks("yes")).toBeNull();
  });

  it("checks what the dashboard sends", () => {
    expect(checkBoostThanks({ channelId: CHANNEL_ID, message: "  Thanks {user}\r\nfor boost {boosts}  " })).toEqual({ channelId: CHANNEL_ID, message: "Thanks {user}\nfor boost {boosts}" });
    expect(checkBoostThanks({ channelId: CHANNEL_ID, message: "" })).toEqual({ channelId: CHANNEL_ID, message: null });
    expect(checkBoostThanks(null)).toBeNull();
    expect(() => checkBoostThanks({ channelId: "nope" })).toThrow(InvalidBoostThanks);
    expect(() => checkBoostThanks({ channelId: CHANNEL_ID }, { channelOk: () => false })).toThrow(InvalidBoostThanks);
    expect(() => checkBoostThanks({ channelId: CHANNEL_ID, message: 5 })).toThrow(InvalidBoostThanks);
    expect(() => checkBoostThanks({ channelId: CHANNEL_ID, message: "x".repeat(1001) })).toThrow(InvalidBoostThanks);
    expect(() => checkBoostThanks([CHANNEL_ID])).toThrow(InvalidBoostThanks);
  });

  it("is saved from the dashboard with the same checks, and refuses variables it can't fill", () => {
    const server = { guildId: GUILD_ID, channels: [{ id: CHANNEL_ID, type: ChannelType.GuildText }, { id: "800000000000000050", type: ChannelType.GuildVoice }], roles: [] };
    const check = (value) => checkSettingChanges({ [Setting.BOOST_THANKS]: value }, server)[Setting.BOOST_THANKS];
    expect(check({ channelId: CHANNEL_ID, message: "Thanks {user}, that's boost {boosts}!" })).toEqual({ channelId: CHANNEL_ID, message: "Thanks {user}, that's boost {boosts}!" });
    expect(check(null)).toBeNull();
    expect(() => check({ channelId: "800000000000000099", message: null })).toThrow(InvalidSetting);
    // A voice channel can't take the message.
    expect(() => check({ channelId: "800000000000000050", message: null })).toThrow(InvalidSetting);
    // {members} belongs to welcome messages, {level} to level-ups.
    expect(() => check({ channelId: CHANNEL_ID, message: "We have {members} members" })).toThrow(InvalidSetting);
    expect(() => check({ channelId: CHANNEL_ID, message: "Level {level}" })).toThrow(InvalidSetting);
    expect(describeValue(Setting.BOOST_THANKS, { channelId: CHANNEL_ID, message: "Hi" })).toBe(`in <#${CHANNEL_ID}> · own message`);
    expect(describeValue(Setting.BOOST_THANKS, null)).toBe("off");
    expect(describeBoostThanks({ channelId: CHANNEL_ID, message: null })).toBe(`in <#${CHANNEL_ID}>`);
  });

  it("has a default message in every language that only uses its own variables", () => {
    for (const language of ["en", "es", "de", "fr", "pt", "it", "ar"]) {
      const text = translate(language, "boostThanksDefault");
      expect(variableError(text, "boost"), language).toBeNull();
      expect(text, language).toContain("{user}");
    }
  });
});

describe("the boost thank-you message", () => {
  it("fills in the member, the server and its boosts, without letting names add formatting", () => {
    const guild = fakeGuild();
    const member = fakeMember(guild, { name: "**Big**_Rumbler" });
    const text = renderBoostTemplate("{user} ({username}) boosted {server}: {boosts} boosts, level {tier}. {members} {nope}", { member, guild });
    expect(text).toBe(`<@${USER_ID}> (\\*\\*Big\\*\\*\\_Rumbler) boosted Rumbleverse \\*Revival\\*: 13 boosts, level 1. {members} {nope}`);
    expect(boostPayload({ channelId: CHANNEL_ID, message: null }, { member, guild, language: "en" }).content).toBe(
      `💎 <@${USER_ID}> just boosted **Rumbleverse \\*Revival\\***. Thank you!`,
    );
    expect(boostPayload({ channelId: CHANNEL_ID, message: "Merci {username}" }, { member, guild, language: "fr" }).content).toBe("Merci \\*\\*Big\\*\\*\\_Rumbler");
  });

  it("can be sent as a test, with the tester as the member who boosted", async () => {
    const guild = fakeGuild();
    const guildSettings = new GuildSettings();
    const context = { guildSettings, guild, member: fakeMember(guild), language: "en" };
    let reason;
    try {
      buildTestMessages(TestKind.BOOST, context);
    } catch (error) {
      expect(error).toBeInstanceOf(TestUnavailable);
      reason = error.reason;
    }
    expect(reason).toBe(TestReason.BOOST_THANKS_OFF);
    expect(translate("en", `testReason_${reason}`)).toContain("/welcome boost");

    await guildSettings.set(GUILD_ID, Setting.BOOST_THANKS, { channelId: CHANNEL_ID, message: "Thanks {user}, boost number {boosts}!" });
    const [message] = buildTestMessages(TestKind.BOOST, context);
    expect(message.channelId).toBe(CHANNEL_ID);
    expect(message.payload.content).toContain(`Thanks <@${USER_ID}>, boost number 13!`);
    // The tester is pinged, as the member who boosted would be.
    expect(message.payload.allowedMentions.users).toEqual([USER_ID]);
  });
});

describe("noticing a boost", () => {
  const guild = fakeGuild();
  const before = (options) => fakeMember(guild, options);

  it("counts a member who wasn't boosting and now is", () => {
    expect(startedBoosting(before(), before({ since: NOW }), NOW)).toBe(true);
    // Known for a long time, with the boost only reaching the bot late.
    expect(startedBoosting(before(), before({ since: NOW - 10 * MINUTE }), NOW)).toBe(true);
  });

  it("ignores every other change to a member", () => {
    const since = NOW - 90 * 24 * 60 * MINUTE;
    expect(startedBoosting(before({ since }), before({ since }), NOW)).toBe(false);
    expect(startedBoosting(before(), before(), NOW)).toBe(false);
    // Stopped boosting.
    expect(startedBoosting(before({ since }), before(), NOW)).toBe(false);
    expect(startedBoosting(before(), before({ since: NOW, bot: true }), NOW)).toBe(false);
  });

  it("only trusts a fresh boost when it didn't know the member before", () => {
    // After a restart Discord's old copy is empty: a months-old booster changing their nickname is not a new boost.
    expect(startedBoosting(before({ partial: true }), before({ since: NOW - 90 * 24 * 60 * MINUTE }), NOW)).toBe(false);
    expect(startedBoosting(before({ partial: true }), before({ since: NOW - RECENT_BOOST_MS - 1 }), NOW)).toBe(false);
    expect(startedBoosting(before({ partial: true }), before({ since: NOW - 2000 }), NOW)).toBe(true);
    // Discord's clock and the host's can differ by a little either way.
    expect(startedBoosting(before({ partial: true }), before({ since: NOW + 1500 }), NOW)).toBe(true);
    expect(startedBoosting(null, before({ since: NOW - 2000 }), NOW)).toBe(true);
  });
});

describe("thanking a booster", () => {
  it("posts the thank-you once, pinging the member", async () => {
    const { update, send, guild } = await setup();
    await update({}, { since: NOW });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toEqual({
      content: `💎 <@${USER_ID}> just boosted **Rumbleverse \\*Revival\\***. Thank you!`,
      allowedMentions: { users: [USER_ID] },
    });
    // The default message shows no numbers, so Discord isn't asked for them.
    expect(guild.fetch).not.toHaveBeenCalled();
  });

  it("asks Discord for the boost count when the message shows it", async () => {
    const { update, send, guild } = await setup({ saved: { channelId: CHANNEL_ID, message: "{username} made it {boosts} boosts (level {tier})!" } });
    await update({}, { since: NOW });
    expect(guild.fetch).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].content).toBe("Big\\_Rumbler made it 14 boosts (level 2)!");
  });

  it("still thanks with the numbers it has when Discord can't be asked", async () => {
    const { update, send, guild, logger } = await setup({ saved: { channelId: CHANNEL_ID, message: "{boosts} boosts!" } });
    guild.fetch.mockRejectedValue(new Error("Discord is down"));
    await update({}, { since: NOW });
    expect(send.mock.calls[0][0].content).toBe("13 boosts!");
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("never thanks the same boost twice", async () => {
    const { update, send, later } = await setup();
    // The bot didn't know the member: two updates arrive right after the boost.
    await update({ partial: true }, { since: NOW });
    await update({ partial: true }, { since: NOW });
    later(5000);
    await update({}, { since: NOW });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("thanks again when a member stops and later boosts again, or leaves and comes back", async () => {
    const { update, send, later, boostThanks, guild } = await setup();
    await update({}, { since: NOW });
    later(40 * 24 * 60 * MINUTE);
    await update({ since: NOW }, {});
    await update({}, { since: NOW + 40 * 24 * 60 * MINUTE });
    expect(send).toHaveBeenCalledTimes(2);

    const other = "300000000000000021";
    await update({ id: other }, { id: other, since: NOW });
    expect(send).toHaveBeenCalledTimes(3);
    boostThanks.memberLeft(fakeMember(guild, { id: other }));
    await update({ id: other }, { id: other, since: NOW });
    expect(send).toHaveBeenCalledTimes(4);
  });

  it("stays quiet when it's off, for other changes, and for bots", async () => {
    const off = await setup({ saved: null });
    await off.update({}, { since: NOW });
    expect(off.send).not.toHaveBeenCalled();

    const on = await setup();
    await on.update({ since: NOW - 5 * MINUTE }, { since: NOW - 5 * MINUTE });
    await on.update({ since: NOW - 5 * MINUTE }, {});
    await on.update({}, { since: NOW, bot: true });
    await on.update({ partial: true }, { since: NOW - 30 * 24 * 60 * MINUTE });
    expect(on.send).not.toHaveBeenCalled();
  });

  it("warns once, and posts nothing, where the bot can't post or the channel is gone", async () => {
    const blocked = await setup({ canPost: false });
    await blocked.update({}, { since: NOW });
    await blocked.update({ id: "300000000000000021" }, { id: "300000000000000021", since: NOW });
    expect(blocked.send).not.toHaveBeenCalled();
    expect(blocked.logger.warn).toHaveBeenCalledTimes(1);
    expect(blocked.logger.warn.mock.calls[0][0]).toContain("View Channel and Send Messages");

    const gone = await setup({ saved: { channelId: "800000000000000099", message: null } });
    await expect(gone.update({}, { since: NOW })).resolves.toBeUndefined();
    expect(gone.send).not.toHaveBeenCalled();
  });

  it("doesn't crash when Discord refuses the message", async () => {
    const { update, send, logger } = await setup();
    send.mockRejectedValue(new Error("Missing Access"));
    await expect(update({}, { since: NOW })).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith("Couldn't post a boost thank-you", expect.objectContaining({ guildId: GUILD_ID }));
  });
});

describe("what the bot needs for it", () => {
  it("asks for View Channel and Send Messages in the thank-you channel", () => {
    const needs = featureNeeds({ [Setting.BOOST_THANKS]: { channelId: CHANNEL_ID, message: null } });
    const welcome = needs.filter((need) => need.feature === "welcome" && need.channelId === CHANNEL_ID);
    expect(welcome).toHaveLength(1);
    expect(welcome[0].permissions).toEqual(expect.arrayContaining(["ViewChannel", "SendMessages"]));
    expect(featureNeeds({ [Setting.BOOST_THANKS]: { message: "no channel" } })).toEqual([]);
  });
});
