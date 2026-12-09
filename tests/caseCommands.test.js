import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCaseCommand, createClearWarnsCommand, createModstatsCommand } from "../src/commands/cases.js";
import { createModlogsCommand, MODLOGS_PAGE_SIZE, parseModlogsId } from "../src/commands/modlogs.js";
import { Status } from "../src/logs/actionLog.js";
import { CaseAction, CaseStore } from "../src/moderation/caseStore.js";
import { createModerationService } from "../src/moderation/moderationService.js";
import { GuildSettings } from "../src/settings/guildSettings.js";
import { fakeLogger } from "./helpers/fakes.js";
import { GUILD_ID, MOD_ID, TARGET_ID, fakeMember, fakeUser } from "./helpers/moderationFakes.js";

function fakeInteraction({ subcommand, number, reason, user, permissions = [PermissionFlagsBits.ModerateMembers], locale = "en-US" }) {
  const moderator = fakeMember(MOD_ID);
  return {
    locale,
    guildId: GUILD_ID,
    guild: { id: GUILD_ID },
    user: moderator.user,
    member: moderator,
    inCachedGuild: () => true,
    memberPermissions: { has: (bit) => permissions.includes(bit) },
    options: {
      getSubcommand: () => subcommand,
      getInteger: () => number,
      getString: () => reason,
      getUser: () => user,
    },
    reply: vi.fn(async () => {}),
  };
}

describe("/case and /modlogs", () => {
  let store;
  let moderation;
  let modLog;
  let caseCommand;
  let modlogsCommand;

  beforeEach(() => {
    store = new CaseStore();
    modLog = { postCase: vi.fn(async () => {}), refreshCase: vi.fn(async () => true), post: vi.fn() };
    moderation = createModerationService({ store, modLog, logger: fakeLogger() });
    const options = { guildSettings: new GuildSettings(), moderation };
    caseCommand = createCaseCommand(options);
    modlogsCommand = createModlogsCommand(options);
    for (const action of [CaseAction.WARN, CaseAction.TIMEOUT, CaseAction.BAN]) {
      store.createCase({ guildId: GUILD_ID, action, userId: TARGET_ID, moderatorId: MOD_ID, reason: `${action} reason` });
    }
  });

  afterEach(() => store.close());

  it("shows a case in the moderator's language", async () => {
    const interaction = fakeInteraction({ subcommand: "view", number: 2, locale: "fr" });
    expect(await caseCommand.execute(interaction)).toMatchObject({ status: Status.SUCCESS });
    expect(interaction.reply.mock.calls[0][0].embeds[0].toJSON().title).toBe("Cas 2 · Exclusion");
  });

  it("says when a case doesn't exist", async () => {
    const interaction = fakeInteraction({ subcommand: "view", number: 99 });
    expect(await caseCommand.execute(interaction)).toMatchObject({ status: Status.REFUSED, key: "caseNotFound" });
  });

  it("changes a reason and refreshes the mod-log post", async () => {
    const interaction = fakeInteraction({ subcommand: "reason", number: 1, reason: "  repeated spam " });
    expect(await caseCommand.execute(interaction)).toMatchObject({ status: Status.SUCCESS, key: "caseReasonUpdated" });
    expect(store.getCase(GUILD_ID, 1).reason).toBe("repeated spam");
    expect(modLog.refreshCase).toHaveBeenCalledTimes(1);
  });

  it("only lets Manage Server delete cases", async () => {
    const mod = fakeInteraction({ subcommand: "delete", number: 1 });
    expect(await caseCommand.execute(mod)).toMatchObject({ status: Status.REFUSED, key: "caseDeleteNoPermission" });

    const admin = fakeInteraction({
      subcommand: "delete",
      number: 1,
      permissions: [PermissionFlagsBits.ModerateMembers, PermissionFlagsBits.ManageGuild],
    });
    expect(await caseCommand.execute(admin)).toMatchObject({ status: Status.SUCCESS, key: "caseDeleted" });
    expect(store.getCase(GUILD_ID, 1)).toBeUndefined();
  });

  it("refuses members who can't moderate", async () => {
    const interaction = fakeInteraction({ subcommand: "view", number: 1, permissions: [] });
    expect(await caseCommand.execute(interaction)).toMatchObject({ status: Status.REFUSED, key: "modNoPermission" });
  });

  it("lists a member's history, newest first", async () => {
    const interaction = fakeInteraction({ user: fakeUser(TARGET_ID, { tag: "member" }) });
    await modlogsCommand.execute(interaction);
    const embed = interaction.reply.mock.calls[0][0].embeds[0].toJSON();
    expect(embed.title).toBe("Moderation history of member");
    expect(embed.description.split("\n").map((line) => line.split(" · ")[0])).toEqual([
      "**#3** Ban",
      "**#2** Timeout",
      "**#1** Warning",
    ]);
  });

  it("says when a member has no cases", async () => {
    const interaction = fakeInteraction({ user: fakeUser("300000000000000055") });
    expect(await modlogsCommand.execute(interaction)).toMatchObject({ key: "modlogsNone" });
  });
});

// A press on a /modlogs button or menu.
function fakePress({ customId, values, userId = MOD_ID, permissions = [PermissionFlagsBits.ModerateMembers], locale = "en-US" }) {
  const member = fakeMember(userId);
  return {
    locale,
    customId,
    values,
    guildId: GUILD_ID,
    guild: { id: GUILD_ID },
    user: member.user,
    member,
    inCachedGuild: () => true,
    memberPermissions: new PermissionsBitField(permissions),
    client: { users: { fetch: vi.fn(async (id) => fakeUser(id, { tag: "member" })) } },
    reply: vi.fn(async () => {}),
    update: vi.fn(async () => {}),
  };
}

describe("/modlogs pages and case details", () => {
  const DASHBOARD = "https://dashboard.example";
  const NOW = Date.UTC(2026, 11, 9);
  let store;
  let command;
  let press;

  const json = (message) => ({
    embed: message.embeds[0]?.toJSON(),
    rows: message.components.map((row) => row.toJSON().components),
  });
  const numbers = (embed) => embed.description.split("\n").map((line) => Number(line.match(/^\*\*#(\d+)\*\*/)[1]));
  const run = async (options = {}) => {
    const interaction = fakeInteraction({ user: fakeUser(TARGET_ID, { tag: "member" }), ...options });
    await command.execute(interaction);
    return json(interaction.reply.mock.calls[0][0]);
  };
  const updated = (interaction) => json(interaction.update.mock.calls[0][0]);

  beforeEach(() => {
    store = new CaseStore();
    const moderation = createModerationService({ store, modLog: { postCase: vi.fn(), refreshCase: vi.fn(), post: vi.fn() }, logger: fakeLogger() });
    command = createModlogsCommand({ guildSettings: new GuildSettings(), moderation, dashboardUrl: DASHBOARD, now: () => NOW });
    press = command.componentPrefixes["ml:"].handle;
    for (let index = 1; index <= 23; index++) {
      store.createCase({ guildId: GUILD_ID, action: index % 2 ? CaseAction.WARN : CaseAction.NOTE, userId: TARGET_ID, moderatorId: MOD_ID, reason: `reason ${index}` });
    }
  });

  afterEach(() => store.close());

  it("shows the first page with the page count, a case menu and page buttons", async () => {
    const { embed, rows } = await run();
    expect(numbers(embed)).toEqual([23, 22, 21, 20, 19, 18, 17, 16, 15, 14]);
    expect(embed.footer.text).toContain("Page 1 of 3 · 23 cases");
    const [[menu], [previous, next]] = rows;
    expect(menu.options).toHaveLength(MODLOGS_PAGE_SIZE);
    expect(menu.options[0]).toMatchObject({ label: "#23 · Warning", description: "reason 23", value: "23" });
    expect(previous.disabled).toBe(true);
    expect(next.disabled).toBe(false);
    expect(parseModlogsId(next.custom_id)).toEqual({ kind: "p", invokerId: MOD_ID, userId: TARGET_ID, type: undefined, page: 1 });
    expect(previous.custom_id).not.toBe(next.custom_id);
  });

  it("leaves the page buttons out when everything fits on one page", async () => {
    const { rows } = await run({ user: fakeUser(TARGET_ID), reason: undefined });
    expect(rows).toHaveLength(2);
    store.deleteCasesOfUser(GUILD_ID, TARGET_ID, CaseAction.WARN);
    store.deleteCase(GUILD_ID, 2);
    expect((await run()).rows).toHaveLength(1);
  });

  it("pages forward to the last page and keeps the type filter", async () => {
    const first = await run({ reason: CaseAction.WARN });
    expect(first.embed.footer.text).toContain("Page 1 of 2 · 12 cases");
    const next = fakePress({ customId: first.rows[1][1].custom_id });
    expect(await press(next)).toBeNull();
    const { embed, rows } = updated(next);
    expect(numbers(embed)).toEqual([3, 1]);
    expect(embed.title).toBe("Moderation history of member");
    expect(embed.footer.text).toContain("Page 2 of 2");
    expect(rows[1][0].disabled).toBe(false);
    expect(rows[1][1].disabled).toBe(true);
    expect(rows[1][0].custom_id).not.toBe(rows[1][1].custom_id);
  });

  it("falls back to the last page when cases were deleted since", async () => {
    const interaction = fakePress({ customId: `ml:p:${MOD_ID}:${TARGET_ID}:all:9` });
    await press(interaction);
    expect(updated(interaction).embed.footer.text).toContain("Page 3 of 3");
  });

  it("opens a case in full with Back, the mod log post and the dashboard link", async () => {
    store.updateReason?.(GUILD_ID, 15, "a long reason ".repeat(20).trim());
    store.setLogMessage(GUILD_ID, 15, "400000000000000001", "500000000000000001");
    const interaction = fakePress({ customId: `ml:c:${MOD_ID}:${TARGET_ID}:all:1`, values: ["15"] });
    expect(await press(interaction)).toBeNull();
    const { embed, rows } = updated(interaction);
    expect(embed.title).toBe("Case 15 · Warning");
    expect(embed.fields.find((field) => field.name === "Reason").value).toBe(store.getCase(GUILD_ID, 15).reason);
    const [back, post, dashboard] = rows[0];
    expect(post.url).toBe(`https://discord.com/channels/${GUILD_ID}/400000000000000001/500000000000000001`);
    expect(dashboard.url).toBe(`${DASHBOARD}/g/${GUILD_ID}/cases?case=15`);

    const again = fakePress({ customId: back.custom_id });
    await press(again);
    expect(updated(again).embed.footer.text).toContain("Page 2 of 3");
  });

  it("says whether a timed punishment is still running, ended or was lifted", async () => {
    const hour = 60 * 60 * 1000;
    const timed = (action, expiresAt) =>
      store.createCase({ guildId: GUILD_ID, action, userId: TARGET_ID, moderatorId: MOD_ID, durationMs: hour, expiresAt }).number;
    const status = async (number) => {
      const interaction = fakePress({ customId: `ml:c:${MOD_ID}:${TARGET_ID}:all:0`, values: [String(number)] });
      await press(interaction);
      return updated(interaction).embed.fields.find((field) => field.name === "Status")?.value;
    };
    const ended = timed(CaseAction.TIMEOUT, NOW - hour);
    const running = timed(CaseAction.TIMEOUT, NOW + hour);
    expect(await status(ended)).toMatch(/^Ended <t:\d+:R>$/);
    expect(await status(running)).toMatch(/^Active, ends <t:\d+:R>$/);
    expect(await status(1)).toBeUndefined();

    const ban = timed(CaseAction.BAN, Date.now() + 24 * hour);
    const unban = store.createCase({ guildId: GUILD_ID, action: CaseAction.UNBAN, userId: TARGET_ID, moderatorId: MOD_ID }).number;
    expect(await status(ban)).toBe(`Lifted early (case #${unban})`);
  });

  it("shows the list again when the chosen case is gone or is someone else's", async () => {
    const other = store.createCase({ guildId: GUILD_ID, action: CaseAction.BAN, userId: "300000000000000077", moderatorId: MOD_ID });
    for (const value of ["99", String(other.number), "nope"]) {
      const interaction = fakePress({ customId: `ml:c:${MOD_ID}:${TARGET_ID}:all:0`, values: [value] });
      await press(interaction);
      expect(updated(interaction).embed.title).toBe("Moderation history of member");
    }
  });

  it("clears the message when the member has no cases left", async () => {
    store.deleteCasesOfUser(GUILD_ID, TARGET_ID, CaseAction.WARN);
    store.deleteCasesOfUser(GUILD_ID, TARGET_ID, CaseAction.NOTE);
    const interaction = fakePress({ customId: `ml:p:${MOD_ID}:${TARGET_ID}:all:1` });
    await press(interaction);
    expect(interaction.update.mock.calls[0][0]).toMatchObject({ embeds: [], components: [] });
    expect(interaction.update.mock.calls[0][0].content).toContain("has no moderation cases");
  });

  it("only answers the moderator who ran the command, and only while they may use it", async () => {
    const customId = `ml:p:${MOD_ID}:${TARGET_ID}:all:1`;
    const stranger = fakePress({ customId, userId: "300000000000000088" });
    expect(await press(stranger)).toMatchObject({ status: Status.REFUSED, key: "modlogsNotYours" });
    expect(stranger.update).not.toHaveBeenCalled();

    const demoted = fakePress({ customId, permissions: [] });
    expect(await press(demoted)).toMatchObject({ status: Status.REFUSED, key: "modNoPermission" });
    expect(demoted.update).not.toHaveBeenCalled();
  });

  it("refuses custom IDs it can't read", async () => {
    for (const customId of ["ml:p:abc:def:all:0", `ml:x:${MOD_ID}:${TARGET_ID}:all:0`, `ml:p:${MOD_ID}:${TARGET_ID}:bogus:0`, `ml:p:${MOD_ID}:${TARGET_ID}:all:-1`]) {
      expect(parseModlogsId(customId)).toBeNull();
      expect(await press(fakePress({ customId }))).toMatchObject({ status: Status.REFUSED, key: "modlogsExpired" });
    }
  });
});

describe("/clearwarns", () => {
  let store;
  let modLog;
  let command;

  beforeEach(() => {
    store = new CaseStore();
    modLog = { post: vi.fn(async () => {}) };
    command = createClearWarnsCommand({ moderation: createModerationService({ store, logger: fakeLogger() }), modLog });
    for (const action of [CaseAction.WARN, CaseAction.WARN, CaseAction.BAN]) {
      store.createCase({ guildId: GUILD_ID, action, userId: TARGET_ID, moderatorId: MOD_ID });
    }
  });

  afterEach(() => store.close());

  const admin = [PermissionFlagsBits.ManageGuild];

  it("deletes only the member's warnings and posts it in the mod log", async () => {
    const interaction = fakeInteraction({ user: fakeUser(TARGET_ID), permissions: admin });
    expect(await command.execute(interaction)).toMatchObject({ status: Status.SUCCESS, key: "clearwarnsDone", values: { count: 2 } });
    expect(store.listCases(GUILD_ID, TARGET_ID).map((entry) => entry.action)).toEqual([CaseAction.BAN]);
    expect(modLog.post).toHaveBeenCalledTimes(1);

    const again = fakeInteraction({ user: fakeUser(TARGET_ID), permissions: admin });
    expect(await command.execute(again)).toMatchObject({ status: Status.REFUSED, key: "clearwarnsNone" });
  });

  it("is only for Manage Server", async () => {
    const interaction = fakeInteraction({ user: fakeUser(TARGET_ID) });
    expect(await command.execute(interaction)).toMatchObject({ status: Status.REFUSED, key: "caseDeleteNoPermission" });
    expect(store.listCases(GUILD_ID, TARGET_ID)).toHaveLength(3);
  });
});

describe("/modstats", () => {
  const NOW = Date.now();
  const OTHER_MOD = "100000000000000002";
  let store;
  let command;

  beforeEach(() => {
    store = new CaseStore();
    const moderation = createModerationService({ store, modLog: { postCase: vi.fn(), post: vi.fn() }, logger: fakeLogger() });
    command = createModstatsCommand({ guildSettings: new GuildSettings(), moderation, now: () => NOW });
    const add = (action, moderatorId, createdAt = NOW) =>
      store.createCase({ guildId: GUILD_ID, action, userId: TARGET_ID, moderatorId, moderatorTag: `mod-${moderatorId.slice(-1)}`, createdAt });
    add(CaseAction.WARN, MOD_ID);
    add(CaseAction.WARN, MOD_ID);
    add(CaseAction.BAN, MOD_ID);
    add(CaseAction.TIMEOUT, OTHER_MOD);
    add(CaseAction.KICK, OTHER_MOD, NOW - 40 * 86_400_000);
    add(CaseAction.WARN, "0");
  });

  afterEach(() => store.close());

  const run = async (options) => {
    const interaction = {
      locale: "en-US",
      guildId: GUILD_ID,
      guild: { id: GUILD_ID },
      user: fakeMember(MOD_ID).user,
      inCachedGuild: () => true,
      memberPermissions: { has: (bit) => bit === PermissionFlagsBits.ModerateMembers },
      options: { getString: (name) => options[name] ?? null, getUser: () => options.moderator ?? null },
      reply: vi.fn(async () => {}),
    };
    const outcome = await command.execute(interaction);
    return { outcome, reply: interaction.reply.mock.calls[0][0] };
  };

  it("counts each moderator's actions in the period, busiest first, without unknown moderators", async () => {
    expect(store.moderatorStats(GUILD_ID, { since: NOW - 30 * 86_400_000 })).toEqual([
      { id: MOD_ID, tag: expect.any(String), total: 3, actions: { warn: 2, ban: 1 } },
      { id: OTHER_MOD, tag: expect.any(String), total: 1, actions: { timeout: 1 } },
    ]);
    const { outcome, reply } = await run({});
    expect(outcome.status).toBe(Status.SUCCESS);
    const description = reply.embeds[0].toJSON().description;
    expect(description).toContain("**4** actions");
    expect(description.indexOf(`<@${MOD_ID}>`)).toBeLessThan(description.indexOf(`<@${OTHER_MOD}>`));
    expect(reply.embeds[0].toJSON().footer.text).toBe("Last 30 days");
  });

  it("shows one moderator over all time", async () => {
    const { reply } = await run({ period: "all", moderator: fakeUser(OTHER_MOD) });
    const description = reply.embeds[0].toJSON().description;
    expect(description).toContain("**2** actions");
    expect(description).toContain("**Kick:** 1");
  });
});
