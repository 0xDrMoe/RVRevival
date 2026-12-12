// /vote: the voting page, when you can vote again, and the opt-in reminder.
import { MessageFlags } from "discord.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createVoteCommand, nextVoteAt, VOTE_EVERY_MS, VOTE_REMIND_PREFIX } from "../src/commands/vote.js";
import { SUPPORTED_LANGUAGES, translate } from "../src/i18n/i18n.js";
import { limitOf } from "../src/plans/plans.js";
import { ReminderStore } from "../src/reminders/reminderStore.js";
import { VoteStore } from "../src/stats/votes.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";

const GUILD_ID = "900000000000000001";
const USER_ID = "700000000000000001";
const VOTE_URL = "https://lists.example.com/bot/1/vote";
const NOW = Date.UTC(2026, 11, 10, 12);
const HOUR = 60 * 60 * 1000;

function fakeInteraction({ inGuild = true, locale = "en-US" } = {}) {
  return {
    locale,
    guildId: inGuild ? GUILD_ID : null,
    channelId: "800000000000000001",
    user: { id: USER_ID },
    inGuild: () => inGuild,
    reply: vi.fn(async () => {}),
  };
}
const replyOf = (interaction) => interaction.reply.mock.calls[0][0];

describe("/vote", () => {
  let db;
  let votes;
  let reminders;
  let command;
  beforeEach(() => {
    db = openDatabase();
    votes = new VoteStore(db, { now: () => NOW });
    reminders = new ReminderStore(db);
    command = createVoteCommand({ votes, reminders, voteLinks: [VOTE_URL], now: () => NOW });
  });
  afterEach(() => closeDatabase(db));

  it("works out when someone can vote next", () => {
    expect(nextVoteAt(null, NOW)).toBe(NOW);
    expect(nextVoteAt({ lastVoteAt: NOW - HOUR }, NOW)).toBe(NOW - HOUR + VOTE_EVERY_MS);
    expect(nextVoteAt({ lastVoteAt: NOW - 2 * VOTE_EVERY_MS }, NOW)).toBe(NOW);
  });

  it("replies privately with the voting page and a Remind me button", async () => {
    const interaction = fakeInteraction();
    const outcome = await command.execute(interaction);
    const reply = replyOf(interaction);
    expect(outcome.status).toBe("success");
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    const [vote, remind] = reply.components[0].toJSON().components;
    expect(vote.url).toBe(VOTE_URL);
    expect(remind.custom_id.startsWith(VOTE_REMIND_PREFIX)).toBe(true);
    // Someone who never voted isn't told about a last vote.
    expect(reply.content).not.toContain("<t:");
  });

  it("shows one button per list, named after its site, when the bot is on two", async () => {
    const dbl = "https://www.discordbotlist.com/bots/rabble/upvote";
    const both = createVoteCommand({ votes, reminders, voteLinks: [VOTE_URL, dbl], now: () => NOW });
    const interaction = fakeInteraction();
    await both.execute(interaction);
    const buttons = replyOf(interaction).components[0].toJSON().components;
    expect(buttons.map((button) => button.url ?? "remind")).toEqual([VOTE_URL, dbl, "remind"]);
    expect(buttons.slice(0, 2).map((button) => button.label)).toEqual(["lists.example.com", "discordbotlist.com"]);
  });

  it("shows the last vote and when the next one is allowed", async () => {
    votes.record({ userId: USER_ID, voteId: "a", at: NOW - HOUR });
    const interaction = fakeInteraction();
    await command.execute(interaction);
    const { content } = replyOf(interaction);
    expect(content).toContain(`<t:${Math.floor((NOW - HOUR) / 1000)}:R>`);
    expect(content).toContain(`<t:${Math.floor((NOW - HOUR + VOTE_EVERY_MS) / 1000)}:R>`);
  });

  it("says so when no voting page is set, and refuses outside a server", async () => {
    const none = createVoteCommand({ votes, reminders, voteLinks: [], now: () => NOW });
    const interaction = fakeInteraction();
    expect((await none.execute(interaction)).status).toBe("failed");
    expect(replyOf(interaction).content).toBe(translate("en", "voteNotSetUp"));
    const outside = fakeInteraction({ inGuild: false });
    expect((await command.execute(outside)).status).toBe("refused");
  });

  it("sets one private reminder only when the button is pressed", async () => {
    const press = command.componentPrefixes[VOTE_REMIND_PREFIX].handle;
    await command.execute(fakeInteraction());
    expect(reminders.listForUser(GUILD_ID, USER_ID)).toEqual([]);

    votes.record({ userId: USER_ID, voteId: "a", at: NOW - HOUR });
    expect((await press(fakeInteraction())).status).toBe("success");
    const [reminder] = reminders.listForUser(GUILD_ID, USER_ID);
    expect(reminder).toMatchObject({ private: true, repeat: null, dueAt: NOW - HOUR + VOTE_EVERY_MS });
    expect(reminder.text).toContain(VOTE_URL);

    // A second press doesn't set a second one.
    const again = fakeInteraction();
    expect((await press(again)).status).toBe("refused");
    expect(replyOf(again).content).toBe(translate("en", "voteRemindAlready", { when: `<t:${Math.floor(reminder.dueAt / 1000)}:R>` }));
    expect(reminders.listForUser(GUILD_ID, USER_ID)).toHaveLength(1);
  });

  it("reminds in 12 hours when the person can vote right now", async () => {
    await command.componentPrefixes[VOTE_REMIND_PREFIX].handle(fakeInteraction());
    expect(reminders.listForUser(GUILD_ID, USER_ID)[0].dueAt).toBe(NOW + VOTE_EVERY_MS);
  });

  it("respects the server's reminders-per-member limit", async () => {
    for (let n = 0; n < limitOf(GUILD_ID, "remindersPerMember"); n += 1) {
      reminders.add({ guildId: GUILD_ID, channelId: "1", userId: USER_ID, text: `r${n}`, createdAt: NOW, dueAt: NOW + HOUR });
    }
    const interaction = fakeInteraction();
    expect((await command.componentPrefixes[VOTE_REMIND_PREFIX].handle(interaction)).status).toBe("refused");
    expect(reminders.listForUser(GUILD_ID, USER_ID).some((reminder) => reminder.text.includes(VOTE_URL))).toBe(false);
  });

  it.each(SUPPORTED_LANGUAGES)("has every string in %s", (language) => {
    for (const key of ["voteCommandDescription", "voteNotSetUp", "voteIntro", "voteLast", "voteNext", "voteReady", "voteThanks", "voteOpen", "voteRemindMe", "voteReminderText", "voteRemindSet", "voteRemindAlready"]) {
      expect(translate(language, key)).not.toBe(key);
    }
  });
});
