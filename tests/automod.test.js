import { AttachmentFlags, AttachmentFlagsBitField, Embed, EmbedFlags, PermissionFlagsBits } from "discord.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAutomod, PUNISH_COOLDOWN_MS, REPOST_WATCH_MS, textOf, wordsOf } from "../src/automod/automod.js";
import { defaultAutomod, withPath } from "../src/automod/config.js";
import { flaggedKinds, isAgeRestricted } from "../src/automod/flaggedMedia.js";
import { RecentIds } from "../src/logs/recentIds.js";
import { CaseAction, CaseStore } from "../src/moderation/caseStore.js";
import { createModerationService } from "../src/moderation/moderationService.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { fakeLogger } from "./helpers/fakes.js";
import { BOT_ID, fakeMember, GUILD_ID, STAFF_ROLE_ID, TARGET_ID } from "./helpers/moderationFakes.js";

const CHANNEL_ID = "800000000000000001";
const OTHER_GUILD_ID = "900000000000000099";

// A message's files, each with the marks Discord's scanning put on it.
const files = (...flags) => new Map(flags.map((bits, index) => [String(index + 1), { name: `file-${index + 1}.png`, flags: new AttachmentFlagsBitField(bits).freeze() }]));
// A link preview with the marks Discord's scanning put on it.
const preview = (flags) => new Embed({ url: "https://example.com/picture", flags });
const EXPLICIT = AttachmentFlags.ContainsExplicitContent;
const GORE = AttachmentFlags.ContainsGoreContent;
const SELF_HARM = AttachmentFlags.ContainsSelfHarmContent;
const FLAGGED_NOTICE = `<@${TARGET_ID}>, your message was removed: Discord marked its picture, video or link preview as sensitive content.`;
// A forward: no text of its own, only the message it carries.
const carrying = (carried) => new Map([["555", { content: "", attachments: new Map(), embeds: [], ...carried }]]);

// Automod with these rules switched on: { rule: { action?, ...settings } }.
function automodWith(rules, extra = {}) {
  let config = { ...defaultAutomod(), enabled: true, ...extra };
  for (const [rule, settings] of Object.entries(rules)) {
    config = withPath(config, ["rules", rule], { ...config.rules[rule], enabled: true, ...settings });
  }
  return config;
}

describe("automod", () => {
  let guildSettings;
  let store;
  let moderation;
  let modLog;
  let botDeletions;
  let automod;
  let clock;
  let member;
  let channel;
  let guild;
  let nextId;

  beforeEach(() => {
    guildSettings = new GuildSettings();
    store = new CaseStore();
    modLog = { postCase: vi.fn(async () => undefined), refreshCase: vi.fn(), post: vi.fn(async () => undefined) };
    clock = 1_700_000_000_000;
    const now = () => clock;
    moderation = createModerationService({ store, modLog, logger: fakeLogger(), now });
    botDeletions = new RecentIds();
    automod = createAutomod({ guildSettings, moderation, modLog, logger: fakeLogger(), botDeletions, now });
    member = Object.assign(fakeMember(TARGET_ID), { moderatable: true, kickable: true, bannable: true });
    channel = {
      id: CHANNEL_ID,
      parentId: null,
      permissionsFor: () => ({ has: () => false }),
      send: vi.fn(async () => ({ delete: vi.fn(async () => {}) })),
      bulkDelete: vi.fn(async () => {}),
      messages: { delete: vi.fn(async () => {}) },
    };
    guild = {
      id: GUILD_ID,
      name: "Rumbleverse",
      preferredLocale: "en-US",
      channels: { cache: new Map([[CHANNEL_ID, channel]]) },
      members: { fetch: vi.fn(async () => member), ban: vi.fn(async () => {}) },
    };
    nextId = 1000;
  });

  afterEach(() => automod.stop());

  function message(content, overrides = {}) {
    nextId += 1;
    return {
      id: String(nextId),
      guildId: GUILD_ID,
      channelId: CHANNEL_ID,
      content,
      createdTimestamp: clock,
      author: { id: TARGET_ID, bot: false },
      webhookId: null,
      system: false,
      inGuild: () => true,
      member,
      guild,
      channel,
      client: { user: { id: BOT_ID, tag: "Rabble#0001" }, fetchInvite: vi.fn(async () => ({ guild: { id: OTHER_GUILD_ID } })) },
      delete: vi.fn(async () => {}),
      ...overrides,
    };
  }

  const use = (config) => guildSettings.set(GUILD_ID, Setting.AUTOMOD, config);

  it("does nothing while automod is off", async () => {
    await use({ ...automodWith({ bannedWords: { words: ["noob"] } }), enabled: false });
    const sent = message("noob");
    await automod.handleMessage(sent);
    expect(sent.delete).not.toHaveBeenCalled();
  });

  it("deletes a banned word, tells the member and notes it in the mod log", async () => {
    await use(automodWith({ bannedWords: { words: ["noob"] } }));
    const sent = message("what a NOOB");
    await automod.handleMessage(sent);

    expect(sent.delete).toHaveBeenCalled();
    expect(botDeletions.has(sent.id)).toBe(true);
    expect(channel.send).toHaveBeenCalledWith({
      content: `<@${TARGET_ID}>, that word isn't allowed here.`,
      allowedMentions: { users: [TARGET_ID] },
    });
    expect(modLog.post).toHaveBeenCalledTimes(1);
    const { embed } = modLog.post.mock.calls[0][1]();
    expect(embed.data.title).toBe("Automod: Banned word");
    expect(store.countGuildCases(GUILD_ID)).toEqual({});
  });

  it("warns with a case when the rule says so", async () => {
    await use(automodWith({ invites: { action: "warn" } }));
    await automod.handleMessage(message("join discord.gg/other"));

    const [warning] = store.listCases(GUILD_ID, TARGET_ID);
    expect(warning).toMatchObject({ action: CaseAction.WARN, moderatorId: BOT_ID });
    expect(warning.reason).toBe('Automod · Invite link: "join discord.gg/other"');
    expect(member.user.send).toHaveBeenCalled();
  });

  it("looks up a repeated invite once, even when it arrives in a burst", async () => {
    await use(automodWith({ invites: {} }));
    const fetchInvite = vi.fn(async () => ({ guild: { id: GUILD_ID } }));
    const client = { user: { id: BOT_ID, tag: "Rabble#0001" }, fetchInvite };
    const burst = [message("discord.gg/home", { client }), message("discord.gg/home", { client }), message("discord.gg/home", { client })];
    await Promise.all(burst.map((sent) => automod.handleMessage(sent)));
    await automod.handleMessage(message("discord.gg/home again", { client }));
    expect(fetchInvite).toHaveBeenCalledTimes(1);
    expect(burst.every((sent) => !sent.delete.mock.calls.length)).toBe(true);
  });

  it("allows invites to the same server", async () => {
    await use(automodWith({ invites: {} }));
    const sent = message("discord.gg/home");
    sent.client.fetchInvite.mockResolvedValue({ guild: { id: GUILD_ID } });
    await automod.handleMessage(sent);
    expect(sent.delete).not.toHaveBeenCalled();
  });

  it("times out for mass mentions, for the configured length", async () => {
    await use(automodWith({ mentions: { limit: 3 } }, { timeoutMinutes: 15 }));
    await automod.handleMessage(message("<@1> <@2> <@3> hi"));

    expect(member.timeout).toHaveBeenCalledWith(15 * 60_000, expect.stringContaining("Automod · Mass mention"));
    expect(store.listCases(GUILD_ID, TARGET_ID)[0]).toMatchObject({ action: CaseAction.TIMEOUT });
  });

  it("times out for a scam link by default, before the links rule sees it", async () => {
    await use(automodWith({ scamLinks: {}, links: {} }));
    const sent = message("free nitro https://dlscord.gift/claim");
    await automod.handleMessage(sent);
    expect(sent.delete).toHaveBeenCalled();
    expect(member.timeout).toHaveBeenCalledWith(10 * 60_000, expect.stringContaining("Automod · Scam link"));
    expect(channel.send).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining("looks like a scam") }));
  });

  it("deletes too many emoji, too many lines and glitched text", async () => {
    await use(automodWith({ emojis: { limit: 5 }, lines: { limit: 4 }, zalgo: {} }));
    for (const content of ["😀".repeat(5), "a\nb\nc\nd", "H̷̡̢̛e̵̡͠l̸̢̛l̴̨̛ó̶̢"]) {
      const sent = message(content);
      await automod.handleMessage(sent);
      expect(sent.delete, content).toHaveBeenCalled();
    }
    const fine = message("👍 ok\nthanks");
    await automod.handleMessage(fine);
    expect(fine.delete).not.toHaveBeenCalled();
  });

  it("warns instead of timing out a member the bot can't time out", async () => {
    member.moderatable = false;
    await use(automodWith({ mentions: { limit: 2 } }));
    await automod.handleMessage(message("<@1> <@2>"));
    expect(member.timeout).not.toHaveBeenCalled();
    expect(store.listCases(GUILD_ID, TARGET_ID)[0]).toMatchObject({ action: CaseAction.WARN });
  });

  it("catches spam and deletes the whole burst", async () => {
    await use(automodWith({ spam: { action: "delete", messages: 3, seconds: 5 } }));
    const first = message("a");
    await automod.handleMessage(first);
    clock += 1000;
    await automod.handleMessage(message("b"));
    clock += 1000;
    const third = message("c");
    await automod.handleMessage(third);

    expect(channel.bulkDelete).toHaveBeenCalledWith([first.id, String(Number(first.id) + 1), third.id], true);
    // The count starts again afterwards.
    clock += 500;
    const fourth = message("d");
    await automod.handleMessage(fourth);
    expect(fourth.delete).not.toHaveBeenCalled();
  });

  it("doesn't count messages outside the spam window", async () => {
    await use(automodWith({ spam: { messages: 3, seconds: 5 } }));
    await automod.handleMessage(message("a"));
    clock += 10_000;
    await automod.handleMessage(message("b"));
    await automod.handleMessage(message("c"));
    expect(channel.bulkDelete).not.toHaveBeenCalled();
  });

  it("catches the same message repeated", async () => {
    await use(automodWith({ duplicates: { count: 3 } }));
    await automod.handleMessage(message("BUY GOLD"));
    clock += 20_000;
    await automod.handleMessage(message("buy   gold"));
    clock += 20_000;
    await automod.handleMessage(message("buy gold"));
    expect(channel.bulkDelete).toHaveBeenCalledTimes(1);
    expect(channel.bulkDelete.mock.calls[0][0]).toHaveLength(3);
  });

  it("only punishes once per burst", async () => {
    await use(automodWith({ caps: { action: "warn", minLength: 5 } }));
    await automod.handleMessage(message("STOP THAT NOW"));
    clock += 1000;
    const second = message("I SAID STOP");
    await automod.handleMessage(second);

    expect(second.delete).toHaveBeenCalled();
    expect(store.listCases(GUILD_ID, TARGET_ID)).toHaveLength(1);
    expect(channel.send).toHaveBeenCalledTimes(1);

    clock += PUNISH_COOLDOWN_MS;
    await automod.handleMessage(message("STILL SHOUTING"));
    expect(store.listCases(GUILD_ID, TARGET_ID)).toHaveLength(2);
  });

  it("applies the server's warning steps to its own warnings", async () => {
    await use(automodWith({ bannedWords: { action: "warn", words: ["noob"] } }));
    await guildSettings.set(GUILD_ID, Setting.WARN_THRESHOLDS, [{ count: 2, days: 1, action: "kick" }]);
    await automod.handleMessage(message("noob"));
    expect(member.kick).not.toHaveBeenCalled();
    clock += PUNISH_COOLDOWN_MS;
    await automod.handleMessage(message("noob again"));
    expect(member.kick).toHaveBeenCalledWith(expect.stringContaining("Automatic punishment: 2 warnings within 1 day"));
    expect(store.listCases(GUILD_ID, TARGET_ID).map((entry) => entry.action)).toEqual([
      CaseAction.KICK,
      CaseAction.WARN,
      CaseAction.WARN,
    ]);
  });

  it("counts a moderator's earlier warning toward the steps too", async () => {
    await use(automodWith({ bannedWords: { action: "warn", words: ["noob"] } }));
    await guildSettings.set(GUILD_ID, Setting.WARN_THRESHOLDS, [{ count: 2, days: 7, action: "timeout", minutes: 15 }]);
    await moderation.warn({ guild, member, moderator: { id: "9".repeat(18), tag: "mod" }, reason: "manual" });
    await automod.handleMessage(message("noob"));
    expect(member.timeout).toHaveBeenLastCalledWith(15 * 60_000, expect.stringContaining("Automatic punishment"));
  });

  it("checks edited messages, but not for spam", async () => {
    await use(automodWith({ links: {}, spam: { messages: 3, seconds: 5 } }));
    const edited = message("now with https://scam.example");
    await automod.handleEdit({ partial: false, content: "hello" }, edited);
    expect(edited.delete).toHaveBeenCalled();

    const same = message("hello");
    await automod.handleEdit({ partial: false, content: "hello" }, same);
    expect(same.delete).not.toHaveBeenCalled();
  });

  it.each([
    ["bots", (sent) => Object.assign(sent, { author: { id: TARGET_ID, bot: true } })],
    ["webhooks", (sent) => Object.assign(sent, { webhookId: "1" })],
    [
      "members with Manage Messages",
      (sent) => Object.assign(sent, { channel: { ...channel, permissionsFor: () => ({ has: (bit) => bit === PermissionFlagsBits.ManageMessages }) } }),
    ],
    ["the mod role", (sent) => Object.assign(sent, { member: fakeMember(TARGET_ID, { roleIds: [STAFF_ROLE_ID] }) })],
  ])("leaves %s alone", async (_name, change) => {
    await guildSettings.set(GUILD_ID, Setting.MOD_ROLES, STAFF_ROLE_ID);
    await use(automodWith({ bannedWords: { words: ["noob"] } }));
    const sent = change(message("noob"));
    await automod.handleMessage(sent);
    expect(sent.delete).not.toHaveBeenCalled();
  });

  it("leaves exempt roles, exempt channels (and their threads) and the /country channel alone", async () => {
    const ROLE = "700000000000000005";
    const CATEGORY = "800000000000000005";
    await use(automodWith({ bannedWords: { words: ["noob"] } }, { exemptRoleIds: [ROLE], exemptChannelIds: [CATEGORY] }));

    const byRole = message("noob", { member: fakeMember(TARGET_ID, { roleIds: [ROLE] }) });
    await automod.handleMessage(byRole);
    const inThread = message("noob", { channelId: "1", channel: { ...channel, id: "1", parentId: "2", parent: { parentId: CATEGORY } } });
    await automod.handleMessage(inThread);
    await guildSettings.set(GUILD_ID, Setting.COUNTRY_CHANNEL, CHANNEL_ID);
    const inCountry = message("noob");
    await automod.handleMessage(inCountry);

    for (const sent of [byRole, inThread, inCountry]) {
      expect(sent.delete).not.toHaveBeenCalled();
    }
  });

  it("only logs a log-only rule, once per member in the cooldown", async () => {
    await use(automodWith({ bannedWords: { action: "log", words: ["noob"] } }));
    const first = message("noob");
    expect(await automod.handleMessage(first)).toBe(false);
    await automod.handleMessage(message("noob again"));

    expect(first.delete).not.toHaveBeenCalled();
    expect(channel.send).not.toHaveBeenCalled();
    expect(modLog.post).toHaveBeenCalledTimes(1);
    expect(modLog.post.mock.calls[0][1]().embed.data.title).toBe("Automod (log only): Banned word");
    expect(store.countGuildCases(GUILD_ID)).toEqual({});
    clock += PUNISH_COOLDOWN_MS + 1;
    await automod.handleMessage(message("noob"));
    expect(modLog.post).toHaveBeenCalledTimes(2);
  });

  it("skips the notice when a rule says so, and uses the rule's own timeout", async () => {
    await use(automodWith({ mentions: { limit: 2, notify: false, timeoutMinutes: 45 } }, { timeoutMinutes: 15 }));
    const sent = message("<@1> <@2>");
    expect(await automod.handleMessage(sent)).toBe(true);
    expect(sent.delete).toHaveBeenCalled();
    expect(channel.send).not.toHaveBeenCalled();
    expect(member.timeout).toHaveBeenCalledWith(45 * 60_000, expect.any(String));
  });

  it("lets one rule skip its own roles and channels while the others still check", async () => {
    const ROLE = "700000000000000005";
    await use(
      automodWith({
        links: { exemptRoleIds: [ROLE], exemptChannelIds: ["800000000000000007"] },
        bannedWords: { words: ["noob"] },
      }),
    );
    const linkByRole = message("see https://example.com", { member: fakeMember(TARGET_ID, { roleIds: [ROLE] }) });
    await automod.handleMessage(linkByRole);
    expect(linkByRole.delete).not.toHaveBeenCalled();

    const linkInChannel = message("see https://example.com", { channelId: "800000000000000007", channel: { ...channel, id: "800000000000000007" } });
    await automod.handleMessage(linkInChannel);
    expect(linkInChannel.delete).not.toHaveBeenCalled();

    clock += PUNISH_COOLDOWN_MS + 1;
    const wordByRole = message("noob", { member: fakeMember(TARGET_ID, { roleIds: [ROLE] }) });
    await automod.handleMessage(wordByRole);
    expect(wordByRole.delete).toHaveBeenCalled();

    const linkElsewhere = message("see https://example.com");
    await automod.handleMessage(linkElsewhere);
    expect(linkElsewhere.delete).toHaveBeenCalled();
  });

  it("keeps going when it can't delete", async () => {
    await use(automodWith({ bannedWords: { action: "warn", words: ["noob"] } }));
    const sent = message("noob", { delete: vi.fn(async () => Promise.reject(Object.assign(new Error("Missing Permissions"), { code: 50013 }))) });
    await automod.handleMessage(sent);
    expect(store.listCases(GUILD_ID, TARGET_ID)).toHaveLength(1);
  });

  describe("flagged media", () => {
    it("removes a picture Discord marks as explicit and says why", async () => {
      await use(automodWith({ flaggedMedia: {} }));
      const sent = message("", { attachments: files(0, EXPLICIT) });
      expect(await automod.handleMessage(sent)).toBe(true);

      expect(sent.delete).toHaveBeenCalled();
      expect(channel.send).toHaveBeenCalledWith({ content: FLAGGED_NOTICE, allowedMentions: { users: [TARGET_ID] } });
      const { embed } = modLog.post.mock.calls[0][1]();
      expect(embed.data.title).toBe("Automod: Flagged media");
      expect(embed.data.description).toContain(`Message by <@${TARGET_ID}> deleted in <#${CHANNEL_ID}>`);
      expect(embed.data.description).toContain("**Matched:** explicit");
      expect(store.countGuildCases(GUILD_ID)).toEqual({});
    });

    it("reads link previews too, and names every kind it found", async () => {
      await use(automodWith({ flaggedMedia: { action: "warn" } }));
      const sent = message("look at this", { attachments: files(SELF_HARM), embeds: [preview(EmbedFlags.ContainsGoreContent)] });
      await automod.handleMessage(sent);

      expect(sent.delete).toHaveBeenCalled();
      const [warning] = store.listCases(GUILD_ID, TARGET_ID);
      expect(warning.reason).toBe('Automod · Flagged media (gore, self-harm): "look at this"');
    });

    it("leaves unmarked media, spoilers and animated pictures alone", async () => {
      await use(automodWith({ flaggedMedia: {} }));
      const sent = message("holiday", {
        attachments: files(0, AttachmentFlags.IsSpoiler | AttachmentFlags.IsAnimated),
        embeds: [preview(EmbedFlags.IsContentInventoryEntry), preview(undefined)],
      });
      expect(await automod.handleMessage(sent)).toBe(false);
      expect(sent.delete).not.toHaveBeenCalled();
    });

    it("leaves explicit media alone in an age-restricted channel and its threads, but not gore or self-harm", async () => {
      await use(automodWith({ flaggedMedia: {} }));
      const adults = { ...channel, nsfw: true };
      const explicit = message("", { attachments: files(EXPLICIT), channel: adults });
      const inThread = message("", { attachments: files(EXPLICIT), channel: { ...channel, id: "1", parentId: CHANNEL_ID, parent: { nsfw: true, parentId: null } }, channelId: "1" });
      const gore = message("", { attachments: files(EXPLICIT | GORE), channel: adults });
      await automod.handleMessage(explicit);
      await automod.handleMessage(inThread);
      await automod.handleMessage(gore);

      expect(explicit.delete).not.toHaveBeenCalled();
      expect(inThread.delete).not.toHaveBeenCalled();
      expect(gore.delete).toHaveBeenCalled();
      expect(modLog.post.mock.calls[0][1]().embed.data.description).toContain("**Matched:** gore");
      expect(isAgeRestricted({ nsfw: false, parent: { nsfw: true } })).toBe(false);
    });

    it("acts when Discord marks the media a moment after the message was sent", async () => {
      await use(automodWith({ flaggedMedia: {}, bannedWords: { words: ["noob"] } }));
      const before = message("my cat", { partial: false, attachments: files(0) });
      const after = message("my cat", { attachments: files(EXPLICIT) });
      await automod.handleEdit(before, after);
      expect(after.delete).toHaveBeenCalled();
      expect(modLog.post.mock.calls[0][1]().embed.data.title).toBe("Automod: Flagged media");
    });

    it("doesn't act twice on a mark it has already seen, or on an edit that changes nothing", async () => {
      await use(automodWith({ flaggedMedia: { action: "log" } }));
      const marked = () => message("my cat", { partial: false, attachments: files(EXPLICIT) });
      // Pinned, or a link preview loading: the same text and the same marks.
      await automod.handleEdit(marked(), marked());
      await automod.handleEdit(message("my cat", { partial: false }), message("my cat"));
      expect(modLog.post).not.toHaveBeenCalled();

      // A second kind of mark is news.
      await automod.handleEdit(marked(), message("my cat", { attachments: files(EXPLICIT | GORE) }));
      expect(modLog.post).toHaveBeenCalledTimes(1);
      expect(modLog.post.mock.calls[0][1]().embed.data.title).toBe("Automod (log only): Flagged media");
    });

    it("checks only this rule when the text hasn't changed", async () => {
      // The rule is off: a late mark must not make the other rules judge the old text again.
      await use(automodWith({ bannedWords: { words: ["noob"] } }));
      const after = message("noob", { attachments: files(GORE) });
      await automod.handleEdit(message("noob", { partial: false, attachments: files(0) }), after);
      expect(after.delete).not.toHaveBeenCalled();
    });

    it("can skip its own channels like any other rule", async () => {
      await use(automodWith({ flaggedMedia: { exemptChannelIds: [CHANNEL_ID] } }));
      const sent = message("", { attachments: files(GORE) });
      expect(await automod.handleMessage(sent)).toBe(false);
      expect(sent.delete).not.toHaveBeenCalled();
    });

    it("reads the marks whether discord.js wraps them or not", () => {
      expect(flaggedKinds({ attachments: new Map([["1", { flags: EXPLICIT | SELF_HARM }]]), embeds: [{ data: { flags: GORE } }] })).toEqual(["explicit", "gore", "self-harm"]);
      expect(flaggedKinds({ attachments: new Map([["1", {}]]), embeds: [{}] })).toEqual([]);
      expect(flaggedKinds({})).toEqual([]);
    });
  });

  describe("forwarded messages", () => {
    it("reads a forward as the message it carries", async () => {
      await use(automodWith({ bannedWords: { words: ["noob"] } }));
      const forward = message("", { messageSnapshots: carrying({ content: "what a noob" }) });
      expect(textOf(forward)).toBe("what a noob");
      expect(await automod.handleMessage(forward)).toBe(true);

      expect(forward.delete).toHaveBeenCalled();
      const { embed } = modLog.post.mock.calls[0][1]();
      expect(embed.data.title).toBe("Automod: Banned word");
      expect(embed.data.description).toContain("what a noob");
    });

    it("catches flagged media, scam links and invites inside a forward", async () => {
      await use(automodWith({ flaggedMedia: {}, invites: {} }));
      const media = message("", { messageSnapshots: carrying({ attachments: files(GORE) }) });
      const invite = message("", { messageSnapshots: carrying({ content: "join discord.gg/other" }) });
      await automod.handleMessage(media);
      clock += PUNISH_COOLDOWN_MS + 1;
      await automod.handleMessage(invite);

      expect(media.delete).toHaveBeenCalled();
      expect(invite.delete).toHaveBeenCalled();
    });

    it("doesn't count a forward's mentions, which ping no one", async () => {
      await use(automodWith({ mentions: { limit: 2 } }));
      const forward = message("", { messageSnapshots: carrying({ content: "<@1> <@2> <@3>" }) });
      expect(await automod.handleMessage(forward)).toBe(false);
      expect(forward.delete).not.toHaveBeenCalled();
    });

    it("counts the same message forwarded over and over as a repeat", async () => {
      await use(automodWith({ duplicates: { count: 3 } }));
      const forwards = [1, 2, 3].map(() => message("", { messageSnapshots: carrying({ content: "buy my course today" }) }));
      for (const forward of forwards) {
        await automod.handleMessage(forward);
      }
      expect(channel.bulkDelete).toHaveBeenCalledWith(forwards.map((forward) => forward.id), true);
    });

    it("keeps a member's own text when a message has both", () => {
      expect(textOf({ content: "mine", messageSnapshots: carrying({ content: "theirs" }) })).toBe("mine");
      expect(textOf({ content: "", messageSnapshots: new Map() })).toBe("");
      expect(textOf({})).toBe("");
    });
  });

  describe("polls", () => {
    const poll = (question, ...answers) => ({ question: { text: question }, answers: new Map(answers.map((text, index) => [index + 1, { text }])) });

    it("reads a poll's question and answers for banned words, invites and links", async () => {
      await use(automodWith({ bannedWords: { words: ["noob"] }, invites: {} }));
      const rude = message("", { poll: poll("Who carried?", "me", "the noob") });
      expect(wordsOf(rude)).toBe("Who carried?\nme\nthe noob");
      expect(await automod.handleMessage(rude)).toBe(true);
      expect(rude.delete).toHaveBeenCalled();
      const { embed } = modLog.post.mock.calls[0][1]();
      expect(embed.data.title).toBe("Automod: Banned word");
      expect(embed.data.description).toContain("Who carried?");

      clock += PUNISH_COOLDOWN_MS + 1;
      const advert = message("", { poll: poll("Join us?", "discord.gg/other", "no") });
      expect(await automod.handleMessage(advert)).toBe(true);
    });

    it("doesn't judge how a poll looks", async () => {
      await use(automodWith({ caps: { percent: 50, minLength: 5 }, lines: { limit: 3 }, emojis: { limit: 3 } }));
      const loud = message("", { poll: poll("BEST GAME EVER?", "CS 🎯", "LOL 🎮", "TFT 🎲", "WOW 🐉") });
      expect(await automod.handleMessage(loud)).toBe(false);
      expect(loud.delete).not.toHaveBeenCalled();
      expect(textOf(loud)).toBe("");
    });
  });

  describe("files the bot posts for a member", () => {
    // What the bot posted in a ticket: the files from the member's form.
    const posted = (overrides = {}) => message("📎 **Proof**", { author: { id: BOT_ID, bot: true }, member: null, ...overrides });

    it("treats flagged files as the member's own, and leaves a note that stays", async () => {
      vi.useFakeTimers();
      try {
        await use(automodWith({ flaggedMedia: {} }));
        const notice = { delete: vi.fn(async () => {}) };
        channel.send.mockResolvedValue(notice);
        const repost = posted({ attachments: files(EXPLICIT) });
        expect(await automod.handleRepost(repost, member)).toBe(true);

        expect(repost.delete).toHaveBeenCalled();
        expect(channel.send).toHaveBeenCalledWith({ content: FLAGGED_NOTICE, allowedMentions: { users: [TARGET_ID] } });
        const { embed } = modLog.post.mock.calls[0][1]();
        expect(embed.data.description).toContain(`Files <@${TARGET_ID}> sent with a form deleted in <#${CHANNEL_ID}>`);
        // The bot's own words aren't quoted as the member's.
        expect(embed.data.description).not.toContain("Proof");
        await vi.advanceTimersByTimeAsync(60_000);
        expect(notice.delete).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("punishes the member, not the bot, when the rule warns", async () => {
      await use(automodWith({ flaggedMedia: { action: "warn" } }));
      await automod.handleRepost(posted({ attachments: files(GORE) }), member);
      const [warning] = store.listCases(GUILD_ID, TARGET_ID);
      expect(warning).toMatchObject({ action: CaseAction.WARN, moderatorId: BOT_ID, reason: "Automod · Flagged media (gore)" });
    });

    it("keeps watching for a mark that comes late", async () => {
      await use(automodWith({ flaggedMedia: {} }));
      const repost = posted({ attachments: files(0) });
      expect(await automod.handleRepost(repost, member)).toBe(false);
      expect(repost.delete).not.toHaveBeenCalled();

      const marked = { ...repost, attachments: files(EXPLICIT), delete: vi.fn(async () => {}) };
      await automod.handleEdit({ ...repost, partial: false }, marked);
      expect(guild.members.fetch).toHaveBeenCalledWith(TARGET_ID);
      expect(marked.delete).toHaveBeenCalled();

      // Once handled it's no longer watched.
      const again = { ...marked, delete: vi.fn(async () => {}) };
      await automod.handleEdit({ ...repost, partial: false }, again);
      expect(again.delete).not.toHaveBeenCalled();
    });

    it("leaves the bot's other messages, staff and switched-off rules alone", async () => {
      await use(automodWith({ flaggedMedia: {} }));
      // Not posted for anyone: an ordinary bot message that gets marked later.
      const other = posted({ attachments: files(EXPLICIT) });
      await automod.handleEdit({ ...other, partial: false, attachments: files(0) }, other);
      expect(other.delete).not.toHaveBeenCalled();

      // Staff opening a ticket with a form.
      const staff = fakeMember(TARGET_ID, { roleIds: [STAFF_ROLE_ID] });
      await guildSettings.set(GUILD_ID, Setting.MOD_ROLES, STAFF_ROLE_ID);
      const byStaff = posted({ attachments: files(EXPLICIT) });
      expect(await automod.handleRepost(byStaff, staff)).toBe(false);
      expect(byStaff.delete).not.toHaveBeenCalled();

      await use(automodWith({ bannedWords: { words: ["noob"] } }));
      const ruleOff = posted({ attachments: files(EXPLICIT) });
      expect(await automod.handleRepost(ruleOff, member)).toBe(false);
      expect(ruleOff.delete).not.toHaveBeenCalled();
      expect(await automod.handleRepost(null, member)).toBe(false);
    });

    it("stops watching after a while", () => {
      expect(REPOST_WATCH_MS).toBeGreaterThanOrEqual(60_000);
    });
  });
});
