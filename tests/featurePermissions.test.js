import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCheckupEmbed, fitLines } from "../src/commands/checkup.js";
import { serverCheckup } from "../src/dashboard/checkup.js";
import { createInteractionHandler } from "../src/interactionHandler.js";
import { apiPermissionReader } from "../src/permissions/apiPermissions.js";
import {
  addedProblems,
  problemLines,
  reportIfMissing,
  reportMissingPermissions,
  serverProblems,
  setPermissionReportSink,
} from "../src/permissions/botAccess.js";
import { evaluateNeeds, featureNeeds, missingNames, newProblems } from "../src/permissions/featureNeeds.js";
import { Setting } from "../src/settings/guildSettings.js";

const GUILD = "100000000000000001";
const BOT = "100000000000000002";
const BOT_ROLE = "100000000000000003";
const OTHER_ROLE = "100000000000000004";
const WELCOME = "200000000000000001";
const LOGS = "200000000000000002";
const CATEGORY = "200000000000000003";
const TICKETS = "200000000000000004";

const bits = (...names) => names.reduce((all, name) => all | PermissionFlagsBits[name], 0n);
const fakeLogger = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() });

describe("featureNeeds", () => {
  it("needs nothing when nothing is switched on", () => {
    expect(featureNeeds({})).toEqual([]);
  });

  it("asks for posting in the welcome channel, files when the card is on", () => {
    expect(featureNeeds({ [Setting.WELCOME_CHANNEL]: WELCOME })).toEqual([
      { feature: "welcome", permissions: ["ViewChannel", "SendMessages", "EmbedLinks"], channelId: WELCOME, optional: false },
    ]);
    expect(featureNeeds({ [Setting.WELCOME_CHANNEL]: WELCOME, [Setting.WELCOME_CARD]: true })[0].permissions).toContain("AttachFiles");
  });

  it("asks for what automod's actions do, and nothing for log-only rules", () => {
    const needs = (action) =>
      featureNeeds({ [Setting.AUTOMOD]: { enabled: true, rules: { invites: { enabled: true, action } } } }).filter((need) => need.feature === "automod");
    expect(needs("timeout")[0].permissions.sort()).toEqual(["ManageMessages", "ModerateMembers"]);
    expect(needs("delete")[0].permissions).toEqual(["ManageMessages"]);
    expect(needs("log")).toEqual([]);
    // Automod off: nothing.
    expect(featureNeeds({ [Setting.AUTOMOD]: { enabled: false, rules: { invites: { enabled: true, action: "timeout" } } } })).toEqual([]);
  });

  it("marks log webhooks and the audit log optional", () => {
    const needs = featureNeeds({ [Setting.LOGS_CHANNEL]: LOGS });
    expect(needs.filter((need) => need.optional).flatMap((need) => need.permissions).sort()).toEqual(["ManageWebhooks", "ViewAuditLog"]);
  });

  it("asks for the voice status permission as an extra for music, unless that's switched off", () => {
    expect(featureNeeds({ [Setting.MUSIC]: { defaultVolume: 50 } })).toEqual([
      { feature: "music", permissions: ["Connect", "Speak"], channelId: null, optional: false },
      { feature: "music", permissions: ["SetVoiceChannelStatus"], channelId: null, optional: true },
    ]);
    expect(featureNeeds({ [Setting.MUSIC]: { channelStatus: false } })).toEqual([{ feature: "music", permissions: ["Connect", "Speak"], channelId: null, optional: false }]);
  });

  it("checks ticket channels in their category, and thread panels in the panel channel", () => {
    const threads = featureNeeds({ [Setting.TICKETS]: { channelId: TICKETS } });
    expect(threads).toEqual([expect.objectContaining({ feature: "tickets", channelId: TICKETS, permissions: expect.arrayContaining(["CreatePrivateThreads"]) })]);
    const channels = featureNeeds({ [Setting.TICKETS]: { channelId: TICKETS }, [Setting.TICKET_PANEL]: { mode: "channel", categoryId: CATEGORY } });
    expect(channels.map((need) => need.channelId)).toEqual([TICKETS, CATEGORY]);
    expect(channels[1].permissions).toEqual(expect.arrayContaining(["ManageChannels", "ManageRoles"]));
  });

  it("asks for Manage Roles for autoroles, color roles and anti-nuke's role stripping", () => {
    const features = (settings) => featureNeeds(settings).filter((need) => need.permissions.includes("ManageRoles")).map((need) => need.feature);
    expect(features({ [Setting.AUTOROLES]: [OTHER_ROLE] })).toEqual(["roles"]);
    expect(features({ [Setting.COLORS]: [{ roleId: OTHER_ROLE }] })).toEqual(["colors"]);
    expect(features({ [Setting.ANTI_NUKE]: { enabled: true } })).toEqual(["antinuke"]);
  });

  it("never throws on broken saved values", () => {
    expect(() => featureNeeds({ [Setting.AUTOMOD]: "nope", [Setting.ROLE_PANELS]: [null, 5], [Setting.LOG_ROUTES]: 7, [Setting.CHANNEL_AUTOMATION]: [] })).not.toThrow();
  });
});

describe("evaluateNeeds", () => {
  const reader = (server, channels = {}) => ({ server: () => server, channel: (id) => channels[id] ?? null });

  it("lists only what's missing, merged per feature and channel", () => {
    const needs = [
      { feature: "welcome", permissions: ["ViewChannel", "SendMessages"], channelId: WELCOME, optional: false },
      { feature: "welcome", permissions: ["EmbedLinks"], channelId: WELCOME, optional: false },
      { feature: "roles", permissions: ["ManageRoles"], channelId: null, optional: false },
    ];
    const problems = evaluateNeeds(needs, reader(bits("ManageRoles"), { [WELCOME]: bits("ViewChannel") }));
    expect(problems).toEqual([{ feature: "welcome", channelId: WELCOME, missing: ["SendMessages", "EmbedLinks"], optional: false }]);
  });

  it("skips channels that no longer exist and lets Administrator do everything", () => {
    const needs = [{ feature: "welcome", permissions: ["SendMessages"], channelId: WELCOME, optional: false }];
    expect(evaluateNeeds(needs, reader(0n))).toEqual([]);
    expect(missingNames(bits("Administrator"), ["BanMembers"])).toEqual([]);
  });

  it("finds what a change added", () => {
    const before = [{ feature: "roles", channelId: null, missing: ["ManageRoles"], optional: false }];
    const after = [...before, { feature: "automod", channelId: null, missing: ["ModerateMembers"], optional: false }];
    expect(newProblems(before, after)).toEqual([after[1]]);
  });
});

describe("apiPermissionReader", () => {
  const guild = {
    roles: [
      { id: GUILD, permissions: String(bits("ViewChannel", "SendMessages")), position: 0 },
      { id: BOT_ROLE, permissions: String(bits("EmbedLinks", "ManageRoles")), position: 5 },
    ],
  };
  const me = { user: { id: BOT }, roles: [BOT_ROLE] };

  it("adds up the bot's roles server-wide", () => {
    const reader = apiPermissionReader({ guildId: GUILD, guild, channels: [], me });
    expect(reader.server()).toBe(bits("ViewChannel", "SendMessages", "EmbedLinks", "ManageRoles"));
    expect(reader.topPosition).toBe(5);
  });

  it("applies @everyone, role and member overwrites in Discord's order", () => {
    const channels = [
      {
        id: WELCOME,
        type: 0,
        permission_overwrites: [
          { id: GUILD, type: 0, allow: "0", deny: String(bits("SendMessages", "EmbedLinks")) },
          { id: BOT_ROLE, type: 0, allow: String(bits("SendMessages")), deny: "0" },
          { id: BOT, type: 1, allow: "0", deny: String(bits("ManageRoles")) },
        ],
      },
      { id: LOGS, type: 0, permission_overwrites: [{ id: BOT_ROLE, type: 0, allow: "0", deny: String(bits("ViewChannel")) }] },
      { id: "300000000000000001", type: 11, parent_id: WELCOME },
    ];
    const reader = apiPermissionReader({ guildId: GUILD, guild, channels, me });
    // @everyone loses Embed Links there; the bot's role overwrite gives Send Messages back.
    expect(reader.channel(WELCOME)).toBe(bits("ViewChannel", "SendMessages"));
    // No View Channel means nothing in that channel.
    expect(reader.channel(LOGS)).toBe(0n);
    // Threads use their parent's.
    expect(reader.channel("300000000000000001")).toBe(reader.channel(WELCOME));
    expect(reader.channel("999999999999999999")).toBeNull();
  });

  it("knows nothing without the bot's member", () => {
    expect(apiPermissionReader({ guildId: GUILD, guild, channels: [], me: null })).toBeNull();
  });
});

describe("serverCheckup features", () => {
  it("says what each switched-on feature lacks", () => {
    const guild = { roles: [{ id: GUILD, permissions: String(bits("ViewChannel", "SendMessages")), position: 0 }] };
    const checkup = serverCheckup({
      guildId: GUILD,
      guild,
      channels: [{ id: WELCOME, type: 0, permission_overwrites: [] }],
      me: { roles: [] },
      botId: BOT,
      settings: { [Setting.WELCOME_CHANNEL]: WELCOME, [Setting.AUTOROLES]: [OTHER_ROLE] },
    });
    expect(checkup.features).toEqual([
      { feature: "roles", channelId: null, missing: ["ManageRoles"], optional: false },
      { feature: "welcome", channelId: WELCOME, missing: ["EmbedLinks"], optional: false },
    ]);
  });
});

// A discord.js-like server for the bot's side.
function fakeGuild({ server = 0n, channels = {}, settings = {}, roles = {} } = {}) {
  const me = {
    permissions: new PermissionsBitField(server),
    roles: { highest: { position: 5 } },
  };
  const channelCache = new Map(
    Object.entries(channels).map(([id, channelBits]) => [id, { id, type: 0, name: id, permissionsFor: () => new PermissionsBitField(channelBits) }]),
  );
  return {
    guild: {
      id: GUILD,
      preferredLocale: "en-US",
      members: { me },
      channels: { cache: channelCache },
      roles: { cache: new Map(Object.entries(roles)) },
    },
    guildSettings: { all: () => settings, get: (_, key) => settings[key] },
  };
}

describe("serverProblems (bot)", () => {
  it("finds missing permissions and roles above the bot's", () => {
    const { guild, guildSettings } = fakeGuild({
      server: bits("ViewChannel"),
      settings: { [Setting.AUTOROLES]: [OTHER_ROLE] },
      roles: { [OTHER_ROLE]: { id: OTHER_ROLE, position: 9, managed: false } },
    });
    const problems = serverProblems(guild, guildSettings);
    expect(problems.features).toEqual([{ feature: "roles", channelId: null, missing: ["ManageRoles"], optional: false }]);
    expect(problems.rolesTooHigh).toEqual([{ roleId: OTHER_ROLE, use: "autorole", page: "roles" }]);
    expect(problemLines("en", guild, problems)).toEqual([
      "**Roles & panels**: needs Manage Roles server-wide",
      `**Roles & panels**: <@&${OTHER_ROLE}> is at or above Rabble's highest role, so Rabble can't give it`,
    ]);
  });

  it("only reports what a change added", () => {
    const before = { checked: true, features: [{ feature: "roles", channelId: null, missing: ["ManageRoles"], optional: false }], rolesTooHigh: [] };
    const after = {
      checked: true,
      features: [...before.features, { feature: "logging", channelId: null, missing: ["ViewAuditLog"], optional: true }, { feature: "raid", channelId: null, missing: ["KickMembers"], optional: false }],
      rolesTooHigh: [],
    };
    expect(addedProblems(before, after).features).toEqual([after.features[2]]);
  });

  it("can't tell without the bot's member", () => {
    expect(serverProblems({ id: GUILD, members: {} }, { all: () => ({}) }).checked).toBe(false);
  });
});

describe("reportMissingPermissions", () => {
  afterEach(() => setPermissionReportSink(null));

  it("posts once a day for the same thing", () => {
    const sink = vi.fn(async () => {});
    setPermissionReportSink(sink);
    const { guild } = fakeGuild();
    const channel = { id: WELCOME };
    expect(reportMissingPermissions(guild, { feature: "welcome", permissions: ["SendMessages"], channel, now: 1000 })).toBe(true);
    expect(reportMissingPermissions(guild, { feature: "welcome", permissions: ["SendMessages"], channel, now: 2000 })).toBe(false);
    expect(reportMissingPermissions(guild, { feature: "welcome", permissions: ["SendMessages"], channel, now: 1000 + 25 * 3600_000 })).toBe(true);
    expect(sink).toHaveBeenCalledTimes(2);
    expect(sink.mock.calls[0][1].data.description).toContain("**Welcome & leave**: needs Send Messages in <#200000000000000001>");
  });

  it("reports only permissions the bot really lacks", () => {
    const sink = vi.fn(async () => {});
    setPermissionReportSink(sink);
    const { guild } = fakeGuild({ server: bits("ManageRoles"), channels: { [WELCOME]: bits("ViewChannel") } });
    expect(reportIfMissing(guild, { feature: "roles", permissions: [PermissionFlagsBits.ManageRoles] })).toBe(false);
    expect(reportIfMissing(guild, { feature: "welcome", permissions: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages], channel: guild.channels.cache.get(WELCOME) })).toBe(true);
    expect(sink.mock.calls[0][1].data.description).toContain("Send Messages");
    expect(sink.mock.calls[0][1].data.description).not.toContain("View Channel");
  });

  it("never throws", () => {
    setPermissionReportSink(() => {
      throw new Error("down");
    });
    expect(() => reportMissingPermissions({ id: GUILD }, { feature: "welcome", permissions: ["SendMessages"] })).not.toThrow();
  });
});

describe("/checkup", () => {
  it("says all is well, or lists required before optional", () => {
    const { guild } = fakeGuild();
    expect(buildCheckupEmbed("en", guild, { features: [], rolesTooHigh: [] }).data.description).toContain("every permission");
    const embed = buildCheckupEmbed("en", guild, {
      features: [
        { feature: "logging", channelId: null, missing: ["ViewAuditLog"], optional: true },
        { feature: "automod", channelId: null, missing: ["ModerateMembers"], optional: false },
      ],
      rolesTooHigh: [],
    });
    const text = embed.data.description;
    expect(text.indexOf("Automod")).toBeLessThan(text.indexOf("Optional"));
    expect(text).toContain("View Audit Log");
  });

  it("counts the lines that don't fit instead of cutting them", () => {
    const text = fitLines("en", ["a".repeat(10), "b".repeat(10), "c".repeat(10)], 22);
    expect(text).toBe(`${"a".repeat(10)}\n${"b".repeat(10)}\nAnd 1 more on the dashboard.`);
  });
});

describe("warning after a setup command", () => {
  it("tells staff privately what their change switched on that the bot can't do", async () => {
    const settings = {};
    const { guild, guildSettings } = fakeGuild({ server: bits("ViewChannel", "SendMessages"), settings });
    const followUp = vi.fn(async () => {});
    const command = {
      name: "automod",
      data: {},
      execute: vi.fn(async (interaction) => {
        settings[Setting.AUTOMOD] = { enabled: true, rules: { invites: { enabled: true, action: "timeout" } } };
        interaction.replied = true;
      }),
    };
    const handler = createInteractionHandler({ commands: new Map([["automod", command]]), logger: fakeLogger(), guildSettings });
    await handler({
      isAutocomplete: () => false,
      isChatInputCommand: () => true,
      inCachedGuild: () => true,
      commandName: "automod",
      guild,
      guildId: GUILD,
      user: { id: "1" },
      member: { roles: { cache: new Map() } },
      memberPermissions: new PermissionsBitField(PermissionFlagsBits.ManageGuild),
      locale: "en-US",
      replied: false,
      deferred: false,
      followUp,
      reply: vi.fn(async () => {}),
    });
    expect(followUp).toHaveBeenCalledTimes(1);
    const content = followUp.mock.calls[0][0].content;
    expect(content).toContain("**Automod**: needs Manage Messages, Timeout Members server-wide");
    expect(followUp.mock.calls[0][0].flags).toBeDefined();
  });

  it("says nothing to members without setup permissions", async () => {
    const { guild, guildSettings } = fakeGuild({ settings: {} });
    const followUp = vi.fn(async () => {});
    const command = { name: "rank", data: {}, execute: vi.fn(async (interaction) => (interaction.replied = true)) };
    const handler = createInteractionHandler({ commands: new Map([["rank", command]]), logger: fakeLogger(), guildSettings });
    await handler({
      isAutocomplete: () => false,
      isChatInputCommand: () => true,
      inCachedGuild: () => true,
      commandName: "rank",
      guild,
      guildId: GUILD,
      user: { id: "2" },
      member: { roles: { cache: new Map() } },
      memberPermissions: new PermissionsBitField(0n),
      locale: "en-US",
      followUp,
      reply: vi.fn(async () => {}),
    });
    expect(followUp).not.toHaveBeenCalled();
  });
});
