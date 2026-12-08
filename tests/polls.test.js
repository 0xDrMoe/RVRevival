import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { buildPollCommandData, createPollCommand } from "../src/commands/poll.js";
import { Status } from "../src/logs/actionLog.js";
import { createPersonalData } from "../src/members/personalData.js";
import { MOD_ROLE_COMMANDS } from "../src/permissions/commandRules.js";
import { PLAN_LIMITS } from "../src/plans/plans.js";
import { createPollScheduler } from "../src/polls/pollScheduler.js";
import { PollStore } from "../src/polls/pollStore.js";
import { buildPollMessage, countResults, deletePollForDeletedMessage, KEEP_ENDED_MS, parseButtonId, resultLine, votersText } from "../src/polls/polls.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { openDatabase } from "../src/storage/database.js";

const GUILD_ID = "900000000000000001";
const CHANNEL_ID = "800000000000000001";
const AUTHOR_ID = "300000000000000001";
const ROLE_ID = "700000000000000005";
const MOD_ROLE_ID = "700000000000000001";
const HOUR = 60 * 60 * 1000;
const user = (n) => `30000000000000010${n}`;

function fakeGuild({ canPost = true, messageGone = false } = {}) {
  const sent = [];
  const edits = [];
  const message = {
    id: "600000000000000001",
    edit: vi.fn(async (payload) => edits.push(payload)),
    delete: vi.fn(async () => {}),
  };
  const channel = {
    id: CHANNEL_ID,
    isTextBased: () => true,
    permissionsFor: () => ({ has: () => canPost }),
    send: vi.fn(async (payload) => {
      sent.push(payload);
      return message;
    }),
    messages: {
      fetch: vi.fn(async () => {
        if (messageGone) {
          throw Object.assign(new Error("Unknown Message"), { code: 10008 });
        }
        return message;
      }),
    },
  };
  return {
    sent,
    edits,
    channel,
    message,
    guild: { id: GUILD_ID, name: "RV", preferredLocale: "en-US", channels: { cache: new Map([[CHANNEL_ID, channel]]) }, members: { me: {} } },
  };
}

const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() };

function fakeInteraction(guild, { subcommand, options = {}, manageMessages = true, roleIds = [], userId = AUTHOR_ID, customId, focused = "" } = {}) {
  const get = (name) => options[name] ?? null;
  return {
    locale: "en-US",
    guildId: GUILD_ID,
    guild,
    channel: guild.channels.cache.get(CHANNEL_ID),
    channelId: CHANNEL_ID,
    customId,
    user: { id: userId },
    member: { id: userId, roles: { cache: new Map(roleIds.map((id) => [id, {}])) } },
    deferred: false,
    replied: false,
    inCachedGuild: () => true,
    memberPermissions: { has: (bit) => manageMessages && bit === PermissionFlagsBits.ManageMessages },
    options: { getSubcommand: () => subcommand, getString: get, getInteger: get, getBoolean: get, getChannel: get, getRole: get, getFocused: () => focused },
    reply: vi.fn(async function () {
      this.replied = true;
    }),
    deferReply: vi.fn(async function () {
      this.deferred = true;
    }),
    editReply: vi.fn(async () => {}),
    update: vi.fn(async function () {
      this.replied = true;
    }),
    followUp: vi.fn(async () => {}),
    respond: vi.fn(async () => {}),
  };
}

function setup({ now = () => 1_000_000, guildOptions } = {}) {
  const polls = new PollStore();
  const guildSettings = new GuildSettings();
  const world = fakeGuild(guildOptions);
  const command = createPollCommand({ polls, guildSettings, logger, now });
  const run = (subcommand, options = {}, extra = {}) => {
    const interaction = fakeInteraction(world.guild, { subcommand, options, ...extra });
    return command.execute(interaction).then((outcome) => ({ outcome, interaction }));
  };
  const click = async (pollId, optionId, userId, extra = {}) => {
    const interaction = fakeInteraction(world.guild, { customId: `poll:${pollId}:${optionId}`, userId, manageMessages: false, ...extra });
    await command.componentPrefixes["poll:"].handle(interaction);
    // What the member was told, wherever it was sent.
    const told = (interaction.followUp.mock.calls[0] ?? interaction.reply.mock.calls[0])?.[0];
    return { interaction, told };
  };
  const create = (options = {}, extra = {}) => run("create", { question: "Which game?", "option-1": "Chess", "option-2": "Go", "option-3": "Checkers", ...options }, extra);
  return { polls, guildSettings, command, run, click, create, ...world };
}

describe("/poll command data", () => {
  it("has the subcommands, and two required answers out of ten", () => {
    const data = buildPollCommandData();
    expect(data.options.map((option) => option.name)).toEqual(["create", "edit", "end", "reopen", "delete", "results", "list"]);
    const create = data.options[0].options;
    expect(create.filter((option) => option.required).map((option) => option.name)).toEqual(["question", "option-1", "option-2"]);
    expect(create.filter((option) => option.name.startsWith("option-"))).toHaveLength(10);
    expect(BigInt(data.default_member_permissions)).toBe(PermissionFlagsBits.ManageMessages);
    expect(MOD_ROLE_COMMANDS.has("poll")).toBe(true);
  });
});

describe("/poll create", () => {
  it("posts the poll with one button per answer and saves it", async () => {
    const { create, polls, sent } = setup();
    const { outcome } = await create({ duration: "2h" });
    expect(outcome.status).toBe(Status.SUCCESS);
    const [poll] = polls.running(GUILD_ID);
    expect(poll).toMatchObject({ question: "Which game?", maxChoices: 1, anonymous: false, messageId: "600000000000000001", endsAt: 1_000_000 + 2 * HOUR });
    expect(poll.options.map((option) => option.label)).toEqual(["Chess", "Go", "Checkers"]);
    const buttons = sent[0].components.flatMap((row) => row.toJSON().components);
    expect(buttons.map((button) => button.custom_id)).toEqual([`poll:${poll.id}:1`, `poll:${poll.id}:2`, `poll:${poll.id}:3`]);
    expect(sent[0].allowedMentions).toEqual({ parse: [] });
  });

  it("splits ten answers over two rows", () => {
    const options = Array.from({ length: 10 }, (_, index) => ({ id: index + 1, label: `Answer ${index + 1}` }));
    const message = buildPollMessage({ id: 1, question: "Q", options, maxChoices: 1, endsAt: null, endedAt: null }, { language: "en" });
    expect(message.components.map((row) => row.toJSON().components.length)).toEqual([5, 5]);
  });

  it("stays open without a duration", async () => {
    const { create, polls } = setup();
    await create();
    expect(polls.running(GUILD_ID)[0].endsAt).toBeNull();
    expect(polls.due(Number.MAX_SAFE_INTEGER)).toEqual([]);
  });

  it("refuses members without Manage Messages, and lets the mod role in", async () => {
    const { run, create, guildSettings, polls } = setup();
    const refused = await create({}, { manageMessages: false });
    expect(refused.outcome.status).toBe(Status.REFUSED);
    expect(polls.running(GUILD_ID)).toHaveLength(0);
    await guildSettings.set(GUILD_ID, Setting.MOD_ROLES, [MOD_ROLE_ID]);
    const allowed = await run("create", { question: "Q", "option-1": "A", "option-2": "B" }, { manageMessages: false, roleIds: [MOD_ROLE_ID] });
    expect(allowed.outcome.status).toBe(Status.SUCCESS);
  });

  it("refuses duplicate answers, bad durations and channels it can't post in", async () => {
    const { create, polls } = setup();
    expect((await create({ "option-3": "chess" })).outcome.key).toBe("pollDuplicateOptions");
    expect((await create({ duration: "soon" })).outcome.key).toBe("pollBadDuration");
    expect((await create({ duration: "30s" })).outcome.key).toBe("pollOutOfRange");
    expect((await create({ duration: "100d" })).outcome.key).toBe("pollOutOfRange");
    expect(polls.running(GUILD_ID)).toHaveLength(0);
    const blocked = setup({ guildOptions: { canPost: false } });
    expect((await blocked.create()).outcome.key).toBe("pollCannotPost");
    expect(blocked.polls.running(GUILD_ID)).toHaveLength(0);
  });

  it("never lets members pick more answers than there are", async () => {
    const { create, polls } = setup();
    await create({ choices: 9 });
    expect(polls.running(GUILD_ID)[0].maxChoices).toBe(3);
  });

  it("stops at the plan's number of open polls", async () => {
    const { create, polls } = setup();
    for (let index = 0; index < PLAN_LIMITS.polls.free; index += 1) {
      expect((await create()).outcome.status).toBe(Status.SUCCESS);
    }
    const { outcome } = await create();
    expect(outcome.key).toBe("pollTooMany");
    expect(polls.countRunning(GUILD_ID)).toBe(PLAN_LIMITS.polls.free);
  });
});

describe("voting", () => {
  it("counts a vote, moves it and takes it back", async () => {
    const { create, click, polls } = setup();
    await create();
    const [poll] = polls.running(GUILD_ID);
    const first = await click(poll.id, 1, user(1));
    expect(first.interaction.update).toHaveBeenCalledTimes(1);
    expect(first.told.flags).toBe(MessageFlags.Ephemeral);
    expect(first.told.content).toContain("Chess");
    expect(polls.tally(poll.id)).toEqual(new Map([[1, 1]]));

    await click(poll.id, 2, user(1));
    expect(polls.tally(poll.id)).toEqual(new Map([[2, 1]]));
    await click(poll.id, 2, user(1));
    expect(polls.countVoters(poll.id)).toBe(0);
  });

  it("lets members pick several answers up to the poll's number", async () => {
    const { create, click, polls } = setup();
    await create({ choices: 2 });
    const [poll] = polls.running(GUILD_ID);
    await click(poll.id, 1, user(1));
    await click(poll.id, 2, user(1));
    const third = await click(poll.id, 3, user(1));
    expect(third.interaction.update).not.toHaveBeenCalled();
    expect(third.told.content).toContain("2");
    expect(polls.userVotes(poll.id, user(1))).toEqual([1, 2]);
    expect(polls.countVoters(poll.id)).toBe(1);
  });

  it("only lets the poll's role vote", async () => {
    const { create, click, polls } = setup();
    await create({ role: { id: ROLE_ID } });
    const [poll] = polls.running(GUILD_ID);
    const refused = await click(poll.id, 1, user(1));
    expect(refused.told.content).toContain(`<@&${ROLE_ID}>`);
    expect(refused.told.allowedMentions).toEqual({ parse: [] });
    await click(poll.id, 1, user(2), { roleIds: [ROLE_ID] });
    expect(polls.countVoters(poll.id)).toBe(1);
  });

  it("refuses votes on ended, expired, deleted and foreign polls", async () => {
    let time = 1_000_000;
    const { create, click, polls, run } = setup({ now: () => time });
    await create({ duration: "1h" });
    const [poll] = polls.running(GUILD_ID);
    time += 2 * HOUR;
    await click(poll.id, 1, user(1));
    expect(polls.countVoters(poll.id)).toBe(0);
    await run("end", { poll: poll.id });
    await click(poll.id, 1, user(1));
    await click(999, 1, user(1));
    await click(poll.id, 42, user(1));
    expect(polls.countVoters(poll.id)).toBe(0);
  });

  it("shows bars and counts, or hides them until the poll ends", () => {
    const poll = { id: 3, question: "Q", options: [{ id: 1, label: "A" }, { id: 2, label: "B" }], maxChoices: 1, endsAt: null, endedAt: null, hideResults: false };
    const tally = new Map([[1, 3], [2, 1]]);
    const open = buildPollMessage(poll, { language: "en", tally, voters: 4 }).embeds[0].toJSON().description;
    expect(open).toContain("75% (3)");
    expect(open).toContain("25% (1)");
    const hidden = buildPollMessage({ ...poll, hideResults: true }, { language: "en", tally, voters: 4 }).embeds[0].toJSON().description;
    expect(hidden).not.toContain("75%");
    expect(hidden).toContain("4");
    const ended = buildPollMessage({ ...poll, hideResults: true, endedAt: 5000 }, { language: "en", tally, voters: 4 });
    expect(ended.embeds[0].toJSON().description).toContain("75% (3)");
    expect(ended.components[0].toJSON().components.every((button) => button.disabled)).toBe(true);
  });

  it("names the winner, a tie or no votes", () => {
    const poll = { question: "Q", options: [{ id: 1, label: "A" }, { id: 2, label: "B" }] };
    expect(resultLine(poll, new Map([[1, 2], [2, 1]]), "en")).toContain("**A** won with 2");
    expect(resultLine(poll, new Map([[1, 1], [2, 1]]), "en")).toContain("tie");
    expect(resultLine(poll, new Map(), "en")).toContain("Nobody voted");
    expect(countResults(poll, new Map([[1, 1], [2, 2]])).map((option) => option.percent)).toEqual([33, 67]);
    expect(parseButtonId("poll:12:3")).toEqual({ pollId: 12, optionId: 3 });
    expect(parseButtonId("poll:12")).toBeUndefined();
  });
});

describe("/poll edit", () => {
  it("rewords, adds and removes answers, keeping the other votes", async () => {
    const { create, click, run, polls, edits } = setup();
    await create();
    const [poll] = polls.running(GUILD_ID);
    await click(poll.id, 1, user(1));
    await click(poll.id, 2, user(2));
    const { outcome } = await run("edit", { poll: poll.id, question: "Which board game?", option: 1, text: "Chess 960", "remove-option": 2, "add-option": "Shogi" });
    expect(outcome.key).toBe("pollEdited");
    const edited = polls.get(poll.id);
    expect(edited.question).toBe("Which board game?");
    expect(edited.options).toEqual([
      { id: 1, label: "Chess 960" },
      { id: 3, label: "Checkers" },
      { id: 4, label: "Shogi" },
    ]);
    expect(polls.tally(poll.id)).toEqual(new Map([[1, 1]]));
    expect(edits.at(-1).embeds[0].toJSON().title).toContain("Which board game?");
  });

  it("changes the end time, the choices and who can vote", async () => {
    const { create, run, polls } = setup();
    await create({ duration: "1h", role: { id: ROLE_ID } });
    const [poll] = polls.running(GUILD_ID);
    await run("edit", { poll: poll.id, duration: "none", choices: 2, role: { id: GUILD_ID }, "hide-results": true });
    expect(polls.get(poll.id)).toMatchObject({ endsAt: null, maxChoices: 2, requiredRoleId: null, hideResults: true });
    await run("edit", { poll: poll.id, duration: "3h" });
    expect(polls.get(poll.id).endsAt).toBe(1_000_000 + 3 * HOUR);
  });

  it("refuses edits with nothing to change, half an answer change, or too few answers", async () => {
    const { run, polls } = setup();
    await run("create", { question: "Q", "option-1": "A", "option-2": "B" });
    const [poll] = polls.running(GUILD_ID);
    expect((await run("edit", { poll: poll.id })).outcome.key).toBe("pollEditNothing");
    expect((await run("edit", { poll: poll.id, option: 1 })).outcome.key).toBe("pollEditOptionPair");
    expect((await run("edit", { poll: poll.id, "remove-option": 1 })).outcome.key).toBe("pollTooFewOptions");
    expect((await run("edit", { poll: poll.id, "remove-option": 5 })).outcome.key).toBe("pollNoSuchOption");
    expect((await run("edit", { poll: poll.id, "add-option": "a" })).outcome.key).toBe("pollDuplicateOptions");
    expect((await run("edit", { poll: 999, question: "X" })).outcome.key).toBe("pollNotFound");
    expect(polls.get(poll.id).options).toHaveLength(2);
  });

  it("refuses to edit an ended poll", async () => {
    const { create, run, polls } = setup();
    await create();
    const [poll] = polls.running(GUILD_ID);
    await run("end", { poll: poll.id });
    expect((await run("edit", { poll: poll.id, question: "X" })).outcome.key).toBe("pollEditEnded");
  });
});

describe("/poll end, reopen, delete, results and list", () => {
  it("ends a poll: closes the buttons and posts the outcome under it", async () => {
    const { create, click, run, polls, sent, edits } = setup();
    await create();
    const [poll] = polls.running(GUILD_ID);
    await click(poll.id, 2, user(1));
    const { outcome } = await run("end", { poll: poll.id });
    expect(outcome.key).toBe("pollEndedNow");
    expect(polls.get(poll.id).endedAt).toBe(1_000_000);
    expect(edits.at(-1).components[0].toJSON().components.every((button) => button.disabled)).toBe(true);
    expect(sent.at(-1).content).toContain("**Go** won");
    expect(sent.at(-1).reply.messageReference).toBe("600000000000000001");
    expect((await run("end", { poll: poll.id })).outcome.key).toBe("pollAlreadyEnded");
  });

  it("reopens an ended poll with its votes", async () => {
    const { create, click, run, polls, edits } = setup();
    await create();
    const [poll] = polls.running(GUILD_ID);
    await click(poll.id, 2, user(1));
    expect((await run("reopen", { poll: poll.id })).outcome.key).toBe("pollNotEnded");
    await run("end", { poll: poll.id });
    const { outcome } = await run("reopen", { poll: poll.id, duration: "1d" });
    expect(outcome.key).toBe("pollReopened");
    expect(polls.get(poll.id)).toMatchObject({ endedAt: null, endsAt: 1_000_000 + 24 * HOUR });
    expect(polls.tally(poll.id)).toEqual(new Map([[2, 1]]));
    expect(edits.at(-1).components[0].toJSON().components.some((button) => button.disabled)).toBe(false);
  });

  it("can't reopen a poll whose message is gone", async () => {
    const { create, run, polls } = setup({ guildOptions: { messageGone: true } });
    await create();
    const [poll] = polls.running(GUILD_ID);
    await run("end", { poll: poll.id });
    expect((await run("reopen", { poll: poll.id })).outcome.key).toBe("pollMessageGone");
    expect(polls.get(poll.id).endedAt).not.toBeNull();
  });

  it("deletes a poll with its message and votes", async () => {
    const { create, click, run, polls, message } = setup();
    await create();
    const [poll] = polls.running(GUILD_ID);
    await click(poll.id, 1, user(1));
    expect((await run("delete", { poll: poll.id })).outcome.key).toBe("pollDeleted");
    expect(polls.get(poll.id)).toBeUndefined();
    expect(polls.countVoters(poll.id)).toBe(0);
    expect(message.delete).toHaveBeenCalledTimes(1);
  });

  it("shows staff the results with who voted, but never for an anonymous poll", async () => {
    const { create, click, run, polls } = setup();
    await create({ "hide-results": true });
    await create({ anonymous: true });
    const [open, secret] = polls.running(GUILD_ID);
    await click(open.id, 1, user(1));
    await click(secret.id, 1, user(1));
    const shown = (await run("results", { poll: open.id })).interaction.reply.mock.calls[0][0];
    expect(shown.flags).toBe(MessageFlags.Ephemeral);
    expect(shown.embeds[0].toJSON().description).toContain("100% (1)");
    expect(shown.files).toHaveLength(1);
    expect(shown.files[0].attachment.toString()).toContain(user(1));
    const hidden = (await run("results", { poll: secret.id })).interaction.reply.mock.calls[0][0];
    expect(hidden.files).toEqual([]);
    expect(votersText(open, polls.voters(open.id))).toContain("1. Chess (1)");
  });

  it("lists open and ended polls, and suggests the right ones", async () => {
    const { create, run, polls, command, guild } = setup();
    expect((await run("list")).outcome.key).toBe("pollListEmpty");
    await create({ duration: "1h" });
    await create({ question: "Second?" });
    const [first, second] = polls.running(GUILD_ID);
    await run("end", { poll: second.id });
    const listed = (await run("list")).interaction.reply.mock.calls[0][0].embeds[0].description;
    expect(listed).toContain(`#${first.id}`);
    expect(listed).toContain("Ended lately");
    expect(listed).toContain("Second?");

    const suggest = async (subcommand, focused = "") => {
      const interaction = fakeInteraction(guild, { subcommand, focused });
      await command.autocomplete(interaction);
      return interaction.respond.mock.calls[0][0].map((choice) => choice.value);
    };
    expect(await suggest("end")).toEqual([first.id]);
    expect(await suggest("reopen")).toEqual([second.id]);
    expect(await suggest("delete")).toEqual([first.id, second.id]);
    expect(await suggest("results", "second")).toEqual([second.id]);
  });
});

describe("poll scheduler", () => {
  it("ends polls whose time is up, even long after, and forgets old ones", async () => {
    let time = 1_000_000;
    const { create, click, polls, guild, sent } = setup({ now: () => time });
    await create({ duration: "1h" });
    await create();
    const [timed, open] = polls.running(GUILD_ID);
    await click(timed.id, 1, user(1));
    const scheduler = createPollScheduler({ client: { guilds: { cache: new Map([[GUILD_ID, guild]]) } }, store: polls, logger, now: () => time });
    await scheduler.sweep();
    expect(polls.get(timed.id).endedAt).toBeNull();

    time += 5 * HOUR;
    await scheduler.sweep();
    expect(polls.get(timed.id).endedAt).toBe(time);
    expect(polls.get(open.id).endedAt).toBeNull();
    expect(sent.at(-1).content).toContain("**Chess** won");
    const announcements = sent.length;
    await scheduler.sweep();
    expect(sent).toHaveLength(announcements);

    time += KEEP_ENDED_MS + HOUR;
    await scheduler.sweep();
    expect(polls.get(timed.id)).toBeUndefined();
    expect(polls.voters(timed.id).size).toBe(0);
    expect(polls.get(open.id)).toBeDefined();
  });

  it("ends a poll quietly when its message was deleted", async () => {
    let time = 1_000_000;
    const { create, polls, guild, sent } = setup({ now: () => time, guildOptions: { messageGone: true } });
    await create({ duration: "1h" });
    const posted = sent.length;
    time += 2 * HOUR;
    await createPollScheduler({ client: { guilds: { cache: new Map([[GUILD_ID, guild]]) } }, store: polls, logger, now: () => time }).sweep();
    expect(polls.ended(GUILD_ID)).toHaveLength(1);
    expect(sent).toHaveLength(posted);
  });
});

describe("poll data", () => {
  it("deletes the poll when its message is deleted", async () => {
    const { create, click, polls } = setup();
    await create();
    const [poll] = polls.running(GUILD_ID);
    await click(poll.id, 1, user(1));
    expect(deletePollForDeletedMessage({ store: polls, messageId: "123", logger })).toBeUndefined();
    expect(deletePollForDeletedMessage({ store: polls, messageId: poll.messageId, logger }).id).toBe(poll.id);
    expect(polls.get(poll.id)).toBeUndefined();
    expect(polls.countVoters(poll.id)).toBe(0);
  });

  it("lists a member's votes in /mydata and deletes them", () => {
    const db = openDatabase();
    const polls = new PollStore(db);
    const poll = polls.create({ guildId: GUILD_ID, channelId: CHANNEL_ID, authorId: AUTHOR_ID, question: "Q", options: ["A", "B"], maxChoices: 2, createdAt: 1 });
    polls.castVote(poll, user(1), 1);
    polls.castVote(poll, user(1), 2);
    polls.castVote(poll, user(2), 1);
    const personal = createPersonalData({ database: db });
    expect(personal.summary(user(1)).find((entry) => entry.key === "pollVotes").count).toBe(2);
    personal.deleteAll(user(1));
    expect(polls.tally(poll.id)).toEqual(new Map([[1, 1]]));
  });
});
