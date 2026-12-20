import { PermissionFlagsBits } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { buildUserInfoEmbed, voiceMsOf } from "../src/commands/infoCommands.js";
import { buildVoiceTimeCommandData, createVoiceTimeCommand } from "../src/commands/voiceTime.js";
import { Status } from "../src/logs/actionLog.js";
import { createPersonalData } from "../src/members/personalData.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { openDatabase } from "../src/storage/database.js";
import { createVoiceTime, formatVoiceTime, voiceTimeOn } from "../src/voice/voiceTime.js";
import { VoiceTimeStore } from "../src/voice/voiceTimeStore.js";
import { fakeLogger } from "./helpers/fakes.js";

const GUILD_ID = "900000000000000001";
const OTHER_GUILD_ID = "900000000000000002";
const VOICE_ID = "800000000000000001";
const SECOND_VOICE_ID = "800000000000000002";
const AFK_ID = "800000000000000009";
const ME = "300000000000000001";
const FRIEND = "300000000000000002";
const MUSIC_BOT = "300000000000000003";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

// A server whose voice states the test moves people through.
function setup({ guildId = GUILD_ID } = {}) {
  let time = 1_000_000;
  const guildSettings = new GuildSettings();
  const store = new VoiceTimeStore();
  const voiceTime = createVoiceTime({ guildSettings, store, logger: fakeLogger(), now: () => time });
  const states = new Map();
  const known = new Map();
  const guild = {
    id: guildId,
    afkChannelId: AFK_ID,
    voiceStates: { cache: states },
    members: { fetch: vi.fn(async (id) => known.get(id) ?? Promise.reject(new Error("Unknown Member"))) },
  };
  const person = (id, bot = false) => ({ id, user: { id, username: `user-${id.slice(-1)}`, bot } });
  const stateOf = (id, channelId, { bot = false, member = person(id, bot) } = {}) => ({ id, guild, channelId, member });
  // Moves someone to a channel (null = disconnects), like Discord's event.
  const move = (id, channelId, options) => {
    const before = states.get(id) ?? stateOf(id, null, options);
    const after = stateOf(id, channelId, options);
    if (channelId) {
      states.set(id, after);
    } else {
      states.delete(id);
    }
    voiceTime.voiceStateUpdate(before, after);
  };
  return { guild, guildSettings, store, voiceTime, states, known, person, stateOf, move, advance: (ms) => (time += ms), client: { guilds: { cache: new Map([[guildId, guild]]) } } };
}

describe("voice time store", () => {
  it("adds up time per member and per server, and ranks members", () => {
    const store = new VoiceTimeStore();
    expect(store.add({ guildId: GUILD_ID, userId: ME, userTag: "me", ms: 90 * MINUTE, now: 5 })).toBe(90 * MINUTE);
    expect(store.add({ guildId: GUILD_ID, userId: ME, ms: 30 * MINUTE, now: 9 })).toBe(2 * HOUR);
    store.add({ guildId: GUILD_ID, userId: FRIEND, ms: 5 * HOUR });
    store.add({ guildId: OTHER_GUILD_ID, userId: ME, ms: HOUR });
    // Nothing, or less than nothing, changes nothing.
    expect(store.add({ guildId: GUILD_ID, userId: ME, ms: 0 })).toBe(2 * HOUR);
    expect(store.add({ guildId: GUILD_ID, userId: ME, ms: -50 })).toBe(2 * HOUR);

    expect(store.get(GUILD_ID, ME)).toEqual({ guildId: GUILD_ID, userId: ME, userTag: "me", totalMs: 2 * HOUR, updatedAt: 9 });
    expect(store.totalFor(GUILD_ID, "300000000000000099")).toBe(0);
    expect(store.top(GUILD_ID).map((entry) => entry.userId)).toEqual([FRIEND, ME]);
    expect(store.top(GUILD_ID, { limit: 1, offset: 1 }).map((entry) => entry.userId)).toEqual([ME]);
    expect(store.rank(GUILD_ID, ME)).toBe(2);
    expect(store.rank(GUILD_ID, "300000000000000099")).toBeUndefined();
    expect(store.summary(GUILD_ID)).toEqual({ members: 2, totalMs: 7 * HOUR });
    expect(store.totals(GUILD_ID)).toEqual(new Map([[ME, 2 * HOUR], [FRIEND, 5 * HOUR]]));
    expect(store.reset(GUILD_ID, ME)).toBe(true);
    expect(store.totalFor(OTHER_GUILD_ID, ME)).toBe(HOUR);
  });
});

describe("counting voice time", () => {
  it("writes time as days, hours and minutes", () => {
    expect(formatVoiceTime(0)).toBe("0m");
    expect(formatVoiceTime(59_999)).toBe("0m");
    expect(formatVoiceTime(5 * MINUTE)).toBe("5m");
    expect(formatVoiceTime(2 * HOUR)).toBe("2h");
    expect(formatVoiceTime(3 * 24 * HOUR + 4 * HOUR + 12 * MINUTE + 59_000)).toBe("3d 4h 12m");
    expect(formatVoiceTime(40 * 24 * HOUR + MINUTE)).toBe("40d 1m");
  });

  it("counts from joining to leaving, and across a move between channels", () => {
    const t = setup();
    t.move(ME, VOICE_ID);
    t.advance(10 * MINUTE);
    // The stay in progress counts before it's saved.
    expect(t.store.totalFor(GUILD_ID, ME)).toBe(0);
    expect(t.voiceTime.totalFor(GUILD_ID, ME)).toBe(10 * MINUTE);
    t.move(ME, SECOND_VOICE_ID);
    t.advance(5 * MINUTE);
    t.move(ME, null);
    t.advance(HOUR);
    expect(t.store.get(GUILD_ID, ME)).toMatchObject({ totalMs: 15 * MINUTE, userTag: "user-1" });
    expect(t.voiceTime.totalFor(GUILD_ID, ME)).toBe(15 * MINUTE);
  });

  it("counts alone, muted or deafened, but not in the AFK channel and not bots", () => {
    const t = setup();
    t.move(ME, VOICE_ID);
    t.advance(MINUTE);
    // A mute or deafen is an update with the same channel: the stay goes on.
    t.voiceTime.voiceStateUpdate(t.states.get(ME), { ...t.states.get(ME), selfMute: true, deaf: true });
    t.advance(MINUTE);
    t.move(ME, AFK_ID);
    t.advance(HOUR);
    t.move(ME, null);
    expect(t.store.totalFor(GUILD_ID, ME)).toBe(2 * MINUTE);

    t.move(MUSIC_BOT, VOICE_ID, { bot: true });
    t.advance(HOUR);
    t.move(MUSIC_BOT, null, { bot: true });
    expect(t.store.get(GUILD_ID, MUSIC_BOT)).toBeUndefined();
  });

  it("saves everyone still connected on the minute check, without counting twice", async () => {
    const t = setup();
    t.move(ME, VOICE_ID);
    t.advance(MINUTE);
    await t.voiceTime.check(t.guild);
    expect(t.store.totalFor(GUILD_ID, ME)).toBe(MINUTE);
    t.advance(MINUTE);
    await t.voiceTime.check(t.guild);
    t.advance(30_000);
    t.move(ME, null);
    expect(t.store.totalFor(GUILD_ID, ME)).toBe(2 * MINUTE + 30_000);
  });

  it("picks up people who were connected before the bot started, looking up the ones it doesn't know", async () => {
    const t = setup();
    // Known member, unknown member (a person) and unknown member (a bot).
    t.states.set(ME, t.stateOf(ME, VOICE_ID));
    t.states.set(FRIEND, t.stateOf(FRIEND, VOICE_ID, { member: null }));
    t.states.set(MUSIC_BOT, t.stateOf(MUSIC_BOT, VOICE_ID, { member: null }));
    t.known.set(FRIEND, t.person(FRIEND));
    t.known.set(MUSIC_BOT, t.person(MUSIC_BOT, true));
    await t.voiceTime.checkAll(t.client);
    expect(t.guild.members.fetch).toHaveBeenCalledTimes(2);
    t.advance(3 * MINUTE);
    await t.voiceTime.checkAll(t.client);
    expect(t.store.totals(GUILD_ID)).toEqual(new Map([[ME, 3 * MINUTE], [FRIEND, 3 * MINUTE]]));
  });

  it("closes a stay that ended without an event", async () => {
    const t = setup();
    t.move(ME, VOICE_ID);
    t.advance(MINUTE);
    t.states.delete(ME);
    await t.voiceTime.check(t.guild);
    t.advance(HOUR);
    await t.voiceTime.check(t.guild);
    expect(t.store.totalFor(GUILD_ID, ME)).toBe(MINUTE);
    expect(t.voiceTime.totalFor(GUILD_ID, ME)).toBe(MINUTE);
  });

  it("counts nothing while a server has it switched off, and keeps what was saved", async () => {
    const t = setup();
    t.move(ME, VOICE_ID);
    t.advance(MINUTE);
    await t.voiceTime.check(t.guild);
    await t.guildSettings.set(GUILD_ID, Setting.VOICE_TIME, false);
    expect(voiceTimeOn(t.guildSettings, GUILD_ID)).toBe(false);
    t.advance(HOUR);
    await t.voiceTime.check(t.guild);
    t.move(FRIEND, VOICE_ID);
    t.advance(HOUR);
    t.move(FRIEND, null);
    expect(t.store.totals(GUILD_ID)).toEqual(new Map([[ME, MINUTE]]));
    // Back on: counting starts again from now for whoever is connected.
    await t.guildSettings.clear(GUILD_ID, Setting.VOICE_TIME);
    await t.voiceTime.check(t.guild);
    t.advance(2 * MINUTE);
    await t.voiceTime.check(t.guild);
    expect(t.store.totalFor(GUILD_ID, ME)).toBe(3 * MINUTE);
  });

  it("saves what's open when the bot shuts down", () => {
    const t = setup();
    t.move(ME, VOICE_ID);
    t.advance(7 * MINUTE);
    t.voiceTime.stop();
    expect(t.store.totalFor(GUILD_ID, ME)).toBe(7 * MINUTE);
    t.advance(HOUR);
    expect(t.voiceTime.totalFor(GUILD_ID, ME)).toBe(7 * MINUTE);
  });
});

describe("/voicetime", () => {
  function commandSetup() {
    const t = setup();
    const command = createVoiceTimeCommand({ guildSettings: t.guildSettings, store: t.store, voiceTime: t.voiceTime });
    const run = async (subcommand, options = {}, { userId = ME, canManage = false } = {}) => {
      const interaction = {
        locale: "en-US",
        guildId: GUILD_ID,
        guild: { ...t.guild, name: "Rumble" },
        user: { id: userId },
        memberPermissions: { has: (bit) => canManage && bit === PermissionFlagsBits.ManageGuild },
        inCachedGuild: () => true,
        options: {
          getSubcommand: () => subcommand,
          getUser: (name) => options[name] ?? null,
          getInteger: (name) => options[name] ?? null,
          getBoolean: (name) => options[name] ?? null,
        },
        reply: vi.fn(async () => {}),
      };
      const outcome = await command.execute(interaction);
      return { outcome, sent: interaction.reply.mock.calls[0][0] };
    };
    return { ...t, run };
  }

  it("has member, top and tracking subcommands", () => {
    const data = buildVoiceTimeCommandData();
    expect(data.name).toBe("voicetime");
    expect(data.options.map((option) => option.name)).toEqual(["member", "top", "tracking"]);
    // Everyone can use it; tracking checks Manage Server itself.
    expect(data.default_member_permissions).toBeUndefined();
  });

  it("shows a member's time and place, with the stay in progress", async () => {
    const t = commandSetup();
    expect((await t.run("member")).outcome.key).toBe("voiceTimeMemberNone");
    t.store.add({ guildId: GUILD_ID, userId: FRIEND, ms: 30 * HOUR });
    t.store.add({ guildId: GUILD_ID, userId: ME, ms: 2 * HOUR });
    t.move(ME, VOICE_ID);
    t.advance(15 * MINUTE);
    const mine = await t.run("member");
    expect(mine.outcome).toMatchObject({ status: Status.SUCCESS, key: "voiceTimeMember" });
    expect(mine.sent.content).toBe(`<@${ME}> has spent **2h 15m** in voice channels here.\nThat's place **2** of 2.`);
    expect(mine.sent.allowedMentions).toEqual({ parse: [] });
    const theirs = await t.run("member", { member: { id: FRIEND, bot: false } });
    expect(theirs.sent.content).toContain("**1d 6h**");
    expect((await t.run("member", { member: { id: MUSIC_BOT, bot: true } })).outcome).toMatchObject({ status: Status.REFUSED, key: "voiceTimeBot" });
  });

  it("lists the members with the most time, in pages", async () => {
    const t = commandSetup();
    expect((await t.run("top")).outcome.key).toBe("voiceTimeTopEmpty");
    for (let index = 1; index <= 12; index += 1) {
      t.store.add({ guildId: GUILD_ID, userId: `3000000000000001${String(index).padStart(2, "0")}`, ms: index * HOUR });
    }
    t.store.add({ guildId: GUILD_ID, userId: ME, ms: 30 * MINUTE });
    const first = (await t.run("top")).sent.embeds[0].toJSON();
    expect(first.title).toBe("Most time in voice · Rumble");
    expect(first.description.split("\n")).toHaveLength(10);
    expect(first.description.split("\n")[0]).toBe("🥇 <@300000000000000112> · **12h**");
    expect(first.footer.text).toContain("Page 1 of 2");
    expect(first.footer.text).toContain("#13");
    // A page past the end shows the last one.
    const last = (await t.run("top", { page: 9 })).sent.embeds[0].toJSON();
    expect(last.description.split("\n")).toEqual(["**11.** <@300000000000000102> · **2h**", "**12.** <@300000000000000101> · **1h**", `**13.** <@${ME}> · **30m**`]);
  });

  it("lets only Manage Server switch tracking, and refuses to show anything while it's off", async () => {
    const t = commandSetup();
    expect((await t.run("tracking", { enabled: false })).outcome).toMatchObject({ status: Status.REFUSED, key: "settingsNoPermission" });
    t.move(ME, VOICE_ID);
    t.advance(MINUTE);
    t.states.get(ME).guild = t.guild;
    expect((await t.run("tracking", { enabled: false }, { canManage: true })).outcome.key).toBe("voiceTimeTrackingOff");
    expect(t.guildSettings.get(GUILD_ID, Setting.VOICE_TIME)).toBe(false);
    expect((await t.run("member")).outcome).toMatchObject({ status: Status.REFUSED, key: "voiceTimeOff" });
    expect((await t.run("top")).outcome.key).toBe("voiceTimeOff");
    t.advance(HOUR);
    expect((await t.run("tracking", { enabled: true }, { canManage: true })).outcome.key).toBe("voiceTimeTrackingOn");
    expect(t.guildSettings.get(GUILD_ID, Setting.VOICE_TIME)).toBeUndefined();
    // The hour it was off isn't counted; the member is counted again from now.
    t.advance(2 * MINUTE);
    expect(t.voiceTime.totalFor(GUILD_ID, ME)).toBe(2 * MINUTE);
  });
});

describe("voice time elsewhere", () => {
  const user = { id: ME, username: "me", tag: "me", createdTimestamp: 0, bot: false };

  it("shows on /userinfo from a minute up, unless the server switched it off", async () => {
    const t = setup();
    const embedFor = (voiceMs) => buildUserInfoEmbed({ user, guild: { id: GUILD_ID }, language: "en", color: 1, voiceMs }).toJSON();
    expect(embedFor(3 * HOUR + 5 * MINUTE).fields.find((field) => field.name === "Time in voice")).toMatchObject({ value: "3h 5m", inline: true });
    expect(embedFor(59_000).fields.some((field) => field.name === "Time in voice")).toBe(false);

    t.store.add({ guildId: GUILD_ID, userId: ME, ms: HOUR });
    expect(voiceMsOf(t.voiceTime, t.guildSettings, GUILD_ID, user)).toBe(HOUR);
    expect(voiceMsOf(t.voiceTime, t.guildSettings, GUILD_ID, { ...user, bot: true })).toBe(0);
    expect(voiceMsOf(undefined, t.guildSettings, GUILD_ID, user)).toBe(0);
    await t.guildSettings.set(GUILD_ID, Setting.VOICE_TIME, false);
    expect(voiceMsOf(t.voiceTime, t.guildSettings, GUILD_ID, user)).toBe(0);
  });

  it("is listed and deleted by /mydata, in every server", () => {
    const db = openDatabase();
    const store = new VoiceTimeStore(db);
    store.add({ guildId: GUILD_ID, userId: ME, ms: HOUR });
    store.add({ guildId: OTHER_GUILD_ID, userId: ME, ms: HOUR });
    store.add({ guildId: GUILD_ID, userId: FRIEND, ms: HOUR });
    const personalData = createPersonalData({ database: db });
    expect(personalData.summary(ME).find((entry) => entry.key === "voiceTime")).toEqual({ key: "voiceTime", count: 2 });
    expect(personalData.deleteAll(ME)).toBe(2);
    expect(store.totalFor(GUILD_ID, ME)).toBe(0);
    expect(store.totalFor(GUILD_ID, FRIEND)).toBe(HOUR);
  });
});
