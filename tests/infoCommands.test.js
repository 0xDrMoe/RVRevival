import { MessageFlags, PermissionFlagsBits, PermissionsBitField } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { buildBotInfoCard, botInfoButtons, botStats, createBotInfoCommands } from "../src/commands/botInfo.js";
import {
  buildAvatarEmbeds,
  buildRoleInfoCard,
  buildUserInfoCard,
  createInfoCommands,
  imageLinks,
  keyPermissionNames,
  roleList,
  roleNames,
} from "../src/commands/infoCommands.js";
import { DEFAULT_BOT_OWNER_ID, botOwnerId, isBotOwner } from "../src/members/botOwner.js";
import { createMemberLoader } from "../src/guilds/memberCache.js";
import { translate } from "../src/i18n/i18n.js";
import { CARD_FLAG, cardSize, MAX_CARD_PARTS, MAX_CARD_TEXT, plainLayout } from "../src/messages/cards.js";
import { colorOf, factOf, fold, foldsOf, linesOf, linksOf, partsOf, textOf, thumbnailOf } from "./helpers/cards.js";

const GUILD_ID = "900000000000000001";
const OWNER_ID = "900000000000000002";
const USER_ID = "900000000000000003";
const text = (key, values) => translate("en", key, values);

const role = (id, position, overrides = {}) => ({ id, position, name: `role-${id}`, color: 0, hoist: false, mentionable: false, tags: null, permissions: new PermissionsBitField(), createdTimestamp: 1_500_000_000_000, ...overrides });

function fakeUser(overrides = {}) {
  return {
    id: USER_ID,
    tag: "player",
    username: "player",
    globalName: "Player One",
    bot: false,
    avatar: "abc",
    banner: null,
    createdTimestamp: 1_600_000_000_000,
    displayAvatarURL: ({ extension = "webp", size } = {}) => `https://cdn/avatars/${USER_ID}/abc.${extension}?size=${size}`,
    bannerURL: ({ extension = "png", size } = {}) => `https://cdn/banners/${USER_ID}/b.${extension}?size=${size}`,
    ...overrides,
  };
}

function fakeMember(user, overrides = {}) {
  const roles = [role(GUILD_ID, 0), role("1", 1), role("2", 5)];
  return {
    id: user.id,
    user,
    nickname: "Captain",
    displayName: "Captain",
    displayColor: 0xff0000,
    joinedTimestamp: 1_700_000_000_000,
    premiumSinceTimestamp: null,
    communicationDisabledUntilTimestamp: null,
    pending: false,
    avatar: null,
    roles: { cache: new Map(roles.map((entry) => [entry.id, entry])) },
    permissions: new PermissionsBitField([PermissionFlagsBits.BanMembers, PermissionFlagsBits.SendMessages]),
    displayAvatarURL: () => "https://cdn/member.png",
    avatarURL: ({ extension = "png", size } = {}) => `https://cdn/guild-avatar.${extension}?size=${size}`,
    ...overrides,
  };
}

describe("info helpers", () => {
  it("lists key permissions, or only Administrator when someone has it", () => {
    expect(keyPermissionNames(new PermissionsBitField([PermissionFlagsBits.KickMembers, PermissionFlagsBits.SendMessages]), text)).toEqual(["Kick Members"]);
    expect(keyPermissionNames(new PermissionsBitField([PermissionFlagsBits.Administrator, PermissionFlagsBits.KickMembers]), text)).toEqual(["Administrator"]);
    expect(keyPermissionNames(null, text)).toEqual([]);
  });

  it("lists roles highest first, without @everyone, and says how many more there are", () => {
    const many = (count) => [role(GUILD_ID, 0), ...Array.from({ length: count }, (_, index) => role(`1000000000000000${String(index).padStart(2, "0")}`, index + 1))];
    const list = roleList(many(25), text, GUILD_ID);
    expect(list.startsWith("<@&100000000000000024>")).toBe(true);
    expect(list).not.toContain(`<@&${GUILD_ID}>`);
    expect(list.split(" ")).toHaveLength(25);
    expect(roleList(many(70), text, GUILD_ID).endsWith("and 10 more")).toBe(true);
    expect(roleList([role(GUILD_ID, 0)], text, GUILD_ID)).toBe("None");
  });

  it("names the highest few roles for the fold's summary", () => {
    const roles = [role(GUILD_ID, 0), role("1", 1), role("2", 5), role("3", 3), role("4", 2)];
    expect(roleNames(roles, text, GUILD_ID)).toBe("role-2, role-3, role-4 and 1 more");
    expect(roleNames(roles.slice(0, 3), text, GUILD_ID)).toBe("role-2, role-1");
    expect(roleNames([role(GUILD_ID, 0)], text, GUILD_ID)).toBe("");
  });

  it("links every image format, GIF only when animated", () => {
    const make = ({ extension, size }) => `https://x/${extension}/${size}`;
    expect(imageLinks(make, false)).toBe("[PNG](https://x/png/4096) · [JPG](https://x/jpg/4096) · [WebP](https://x/webp/4096)");
    expect(imageLinks(make, true)).toContain("[GIF](https://x/gif/4096)");
  });
});

describe("/userinfo", () => {
  const guild = { id: GUILD_ID, ownerId: OWNER_ID };

  it("shows a member's account, join date, roles and permissions", () => {
    const user = fakeUser();
    const message = buildUserInfoCard({ user, member: fakeMember(user, { premiumSinceTimestamp: 1_710_000_000_000 }), guild, language: "en", color: 1 });
    expect(message.flags).toBe(CARD_FLAG);
    expect(message.embeds).toBeUndefined();
    expect(colorOf(message)).toBe(0xff0000);
    expect(thumbnailOf(message)).toBe("https://cdn/member.png");
    expect(linesOf(message).slice(0, 3)).toEqual(["## player", `<@${USER_ID}> · Captain`, "💎 Boosting since <t:1710000000:D>"]);
    expect(factOf(message, "Account created")).toBe("<t:1600000000:D> · <t:1600000000:R>");
    expect(factOf(message, "Joined the server")).toBe("<t:1700000000:D> · <t:1700000000:R>");
    expect(textOf(message)).toContain(`-# ID: ${USER_ID}`);
  });

  it("shows the server tag a person wears, and whether it is this server's", () => {
    const tagged = (primaryGuild) => buildUserInfoCard({ user: fakeUser({ primaryGuild }), member: undefined, guild, language: "en", color: 1 });
    expect(factOf(tagged({ identityEnabled: true, identityGuildId: "1", tag: "RBL", badge: null }), "Server tag")).toBe("`RBL`");
    expect(factOf(tagged({ identityEnabled: true, identityGuildId: GUILD_ID, tag: "RBL", badge: null }), "Server tag")).toBe("`RBL` · this server's tag");
    // A tag that is switched off, missing or cleared shows nothing.
    for (const primaryGuild of [null, undefined, { identityEnabled: false, identityGuildId: "1", tag: "RBL" }, { identityEnabled: true, identityGuildId: "1", tag: null }]) {
      expect(textOf(tagged(primaryGuild))).not.toContain("Server tag");
    }
    // Typed text can't break out of the code mark.
    expect(factOf(tagged({ identityEnabled: true, identityGuildId: "1", tag: "A`B" }), "Server tag")).toBe("`A'B`");
  });

  it("folds the roles and key permissions away, with a summary on each fold", () => {
    const user = fakeUser();
    const message = buildUserInfoCard({ user, member: fakeMember(user), guild, language: "en", color: 1 });
    expect(foldsOf(message).map((item) => item.label)).toEqual(["Roles (2)", "Key permissions"]);
    expect(fold(message, "Roles (2)")).toEqual({ label: "Roles (2)", description: "role-2, role-1", expanded: false, text: "<@&2> <@&1>" });
    expect(fold(message, "Key permissions")).toMatchObject({ description: "Ban Members", text: "- Ban Members" });

    // Someone with no roles and no key permissions has no permissions fold.
    const plainMember = fakeMember(user, { roles: { cache: new Map([[GUILD_ID, role(GUILD_ID, 0)]]) }, permissions: new PermissionsBitField() });
    const plain = buildUserInfoCard({ user, member: plainMember, guild, language: "en", color: 1 });
    expect(foldsOf(plain)).toEqual([{ label: "Roles (0)", description: "None", expanded: false, text: "None" }]);
  });

  it("stays inside Discord's limits with as many roles as a member can have", () => {
    const user = fakeUser();
    const roles = [role(GUILD_ID, 0), ...Array.from({ length: 250 }, (_, index) => role(String(10n ** 18n + BigInt(index)), index + 1, { name: "r".repeat(100) }))];
    const member = fakeMember(user, { roles: { cache: new Map(roles.map((entry) => [entry.id, entry])) }, permissions: new PermissionsBitField(PermissionsBitField.All & ~PermissionFlagsBits.Administrator) });
    const message = buildUserInfoCard({ user, member, guild, language: "en", color: 1 });
    for (const layout of [message, plainLayout(message)]) {
      const size = cardSize(layout);
      expect(size.parts).toBeLessThanOrEqual(MAX_CARD_PARTS);
      expect(size.text).toBeLessThanOrEqual(MAX_CARD_TEXT);
    }
    for (const item of foldsOf(message)) {
      expect(item.description.length).toBeLessThanOrEqual(100);
    }
  });

  it("marks someone who isn't in the server, and the owner", () => {
    const user = fakeUser();
    const gone = buildUserInfoCard({ user, member: undefined, guild, language: "en", color: 7 });
    expect(colorOf(gone)).toBe(7);
    expect(linesOf(gone)).toContain("Not in this server");
    expect(factOf(gone, "Joined the server")).toBeUndefined();
    expect(foldsOf(gone)).toEqual([]);
    expect(thumbnailOf(gone)).toContain("/abc.webp");
    const owner = buildUserInfoCard({ user: fakeUser({ id: OWNER_ID }), member: fakeMember(fakeUser({ id: OWNER_ID })), guild, language: "en", color: 7 });
    expect(linesOf(owner)).toContain("👑 Server owner");
  });

  it("says when a member is server muted or deafened, even outside voice", () => {
    const user = fakeUser();
    const cardFor = (voice) => buildUserInfoCard({ user, member: fakeMember(user, { voice }), guild, language: "en", color: 7 });
    expect(linesOf(cardFor({ serverMute: true, serverDeaf: false }))).toContain("🔇 Server muted in voice");
    expect(linesOf(cardFor({ serverMute: false, serverDeaf: true }))).toContain("🙉 Server deafened in voice");
    // Discord hasn't said (null) or the member has neither: no line.
    for (const voice of [{ serverMute: null, serverDeaf: null }, { serverMute: false, serverDeaf: false }, undefined]) {
      expect(textOf(cardFor(voice))).not.toMatch(/muted|deafened/);
    }
  });

  it("gives the bot's owner a Bot owner line, in or out of the server", () => {
    const owner = fakeUser({ id: DEFAULT_BOT_OWNER_ID });
    const inServer = buildUserInfoCard({ user: owner, member: fakeMember(owner), guild, language: "en", color: 7 });
    expect(factOf(inServer, "🦋 Bot owner")).toBe("Created this bot and runs it.");
    // It is the first fact, above the account's dates.
    const lines = linesOf(inServer);
    expect(lines.findIndex((line) => line.includes("Bot owner"))).toBeLessThan(lines.findIndex((line) => line.includes("Account created")));
    const gone = buildUserInfoCard({ user: owner, member: undefined, guild, language: "en", color: 7 });
    expect(factOf(gone, "🦋 Bot owner")).toBeDefined();
    const someoneElse = buildUserInfoCard({ user: fakeUser(), member: undefined, guild, language: "en", color: 7 });
    expect(factOf(someoneElse, "🦋 Bot owner")).toBeUndefined();
    const picked = buildUserInfoCard({ user: fakeUser(), member: undefined, guild, language: "en", color: 7, ownerId: USER_ID });
    expect(factOf(picked, "🦋 Bot owner")).toBeDefined();
  });

  it("reads the bot owner from BOT_OWNER_ID, ignoring anything that isn't a user ID", () => {
    expect(botOwnerId({})).toBe(DEFAULT_BOT_OWNER_ID);
    expect(botOwnerId({ BOT_OWNER_ID: " 900000000000000003 " })).toBe(USER_ID);
    expect(botOwnerId({ BOT_OWNER_ID: "not-an-id" })).toBe(DEFAULT_BOT_OWNER_ID);
    expect(isBotOwner(DEFAULT_BOT_OWNER_ID, {})).toBe(true);
    expect(isBotOwner(USER_ID, {})).toBe(false);
    expect(isBotOwner(undefined, {})).toBe(false);
  });

  it("offers /whois as another name for /userinfo, with the same options and card", async () => {
    const commands = createInfoCommands({ guildSettings: { get: () => undefined } });
    const userinfo = commands.find((command) => command.name === "userinfo");
    const whois = commands.find((command) => command.name === "whois");
    expect(whois.data.name).toBe("whois");
    expect(whois.data.options).toEqual(userinfo.data.options);
    expect(whois.data.description).toContain("/userinfo");
    expect(whois.execute).toBe(userinfo.execute);
  });

  it("replies without pings, privately when asked", async () => {
    const user = fakeUser();
    const member = fakeMember(user);
    const [command] = createInfoCommands({ guildSettings: { get: () => undefined } });
    const interaction = {
      locale: "en-US",
      guild: { ...guild, id: GUILD_ID },
      user,
      member,
      inCachedGuild: () => true,
      options: { getUser: () => null, getMember: () => null, getBoolean: () => true },
      reply: vi.fn(async () => {}),
    };
    await command.execute(interaction);
    const reply = interaction.reply.mock.calls[0][0];
    expect(reply.flags).toBe(MessageFlags.Ephemeral | CARD_FLAG);
    expect(reply.allowedMentions).toEqual({ parse: [] });
    expect(textOf(reply)).toContain("Captain");

    // Posted in the channel without `private`.
    const open = { ...interaction, options: { ...interaction.options, getBoolean: () => null }, reply: vi.fn(async () => {}) };
    await command.execute(open);
    expect(open.reply.mock.calls[0][0].flags).toBe(CARD_FLAG);
  });

  it("shows how many messages the member has sent, and to staff when the last one was", async () => {
    const user = fakeUser();
    const cardFor = (messages) => buildUserInfoCard({ user, member: fakeMember(user), guild, language: "en", color: 1, messages });
    expect(factOf(cardFor({ total: 12_345, lastAt: 1_720_000_000_000 }), "Messages")).toBe("12,345 · last one <t:1720000000:R>");
    expect(factOf(cardFor({ total: 3, lastAt: null }), "Messages")).toBe("3");
    // Nothing is shown when it isn't known, or the member never wrote.
    expect(factOf(cardFor(null), "Messages")).toBeUndefined();
    expect(factOf(cardFor({ total: 0, lastAt: null }), "Messages")).toBeUndefined();
    expect(factOf(buildUserInfoCard({ user, member: fakeMember(user), guild, language: "de", color: 1, messages: { total: 12_345, lastAt: null } }), "Nachrichten")).toBe("12.345");

    const messageSearch = { activityOf: vi.fn(async () => ({ total: 40, lastAt: 1_720_000_000_000 })) };
    const [command] = createInfoCommands({ guildSettings: { get: () => undefined }, messageSearch });
    const ask = async (permissions) => {
      const interaction = {
        locale: "en-US",
        guild: { ...guild, id: GUILD_ID },
        user,
        member: fakeMember(user),
        memberPermissions: new PermissionsBitField(permissions),
        inCachedGuild: () => true,
        options: { getUser: () => null, getMember: () => null, getBoolean: () => true },
        reply: vi.fn(async () => {}),
      };
      await command.execute(interaction);
      return interaction.reply.mock.calls[0][0];
    };
    expect(factOf(await ask([PermissionFlagsBits.ManageMessages]), "Messages")).toBe("40 · last one <t:1720000000:R>");
    // When the last one was says something about channels a member may not see.
    expect(factOf(await ask([]), "Messages")).toBe("40");
    expect(messageSearch.activityOf).toHaveBeenCalledWith(expect.objectContaining({ id: GUILD_ID }), user.id);

    // A search that can't answer leaves the line out and the card still goes out.
    const [quiet] = createInfoCommands({ guildSettings: { get: () => undefined }, messageSearch: { activityOf: async () => null } });
    const interaction = { locale: "en-US", guild: { ...guild, id: GUILD_ID }, user, member: fakeMember(user), inCachedGuild: () => true, options: { getUser: () => null, getMember: () => null, getBoolean: () => null }, reply: vi.fn(async () => {}) };
    await quiet.execute(interaction);
    expect(factOf(interaction.reply.mock.calls[0][0], "Messages")).toBeUndefined();
    expect(textOf(interaction.reply.mock.calls[0][0])).toContain("Captain");
  });

  it("sends the card without folds when Discord refuses the new layout", async () => {
    const user = fakeUser();
    const [command] = createInfoCommands({ guildSettings: { get: () => undefined } });
    const refusal = Object.assign(new Error("Invalid Form Body"), { code: 50035 });
    const reply = vi.fn(async () => {});
    reply.mockRejectedValueOnce(refusal);
    const interaction = {
      locale: "en-US",
      guild: { ...guild, id: GUILD_ID },
      user,
      member: fakeMember(user),
      inCachedGuild: () => true,
      options: { getUser: () => null, getMember: () => null, getBoolean: () => null },
      reply,
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await command.execute(interaction);
    warn.mockRestore();
    expect(reply).toHaveBeenCalledTimes(2);
    const second = reply.mock.calls[1][0];
    expect(foldsOf(second)).toEqual([]);
    // Nothing is lost: the folds' headings and text are in the card itself.
    expect(textOf(second)).toContain("### Roles (2)");
    expect(textOf(second)).toContain("<@&2> <@&1>");
  });
});

describe("/userinfo and /avatar outside a server with the bot", () => {
  // A DM, or a server the bot isn't in, for people who added it to their account.
  const outside = (user, overrides = {}) => ({
    locale: "en-US",
    guildId: null,
    guild: null,
    user,
    member: null,
    inCachedGuild: () => false,
    options: { getUser: () => null, getMember: () => null, getBoolean: () => null },
    reply: vi.fn(async () => {}),
    deferReply: vi.fn(async () => {}),
    editReply: vi.fn(async () => {}),
    ...overrides,
  });

  it("shows the account alone, with nothing from a server", async () => {
    const user = fakeUser();
    const messageSearch = { activityOf: vi.fn(async () => ({ total: 40, lastAt: null })) };
    const [userinfo] = createInfoCommands({ guildSettings: { get: () => undefined }, messageSearch });
    const interaction = outside(user);
    expect((await userinfo.execute(interaction)).status).toBe("success");
    const reply = interaction.reply.mock.calls[0][0];
    expect(textOf(reply)).toContain("Player One");
    expect(textOf(reply)).not.toContain(text("userInfoNotMember"));
    expect(factOf(reply, "Messages")).toBeUndefined();
    expect(messageSearch.activityOf).not.toHaveBeenCalled();
    expect(reply.allowedMentions).toEqual({ parse: [] });

    // Someone else's account, in a server the bot isn't in: Discord's bare member data is left alone.
    const other = fakeUser({ id: OWNER_ID, globalName: "Somebody" });
    const elsewhere = outside(user, { guildId: "999000000000000009", options: { getUser: () => other, getMember: () => ({ nick: "raw" }), getBoolean: () => null } });
    await userinfo.execute(elsewhere);
    expect(textOf(elsewhere.reply.mock.calls[0][0])).toContain("Somebody");
  });

  it("shows a profile picture there too", async () => {
    const user = fakeUser({ fetch: vi.fn(async () => fakeUser({ banner: "bnr" })) });
    const avatar = createInfoCommands({ guildSettings: { get: () => undefined } }).find((command) => command.name === "avatar");
    const interaction = outside(user);
    expect((await avatar.execute(interaction)).status).toBe("success");
    const { embeds } = interaction.editReply.mock.calls[0][0];
    expect(embeds.map((embed) => embed.data.title)).toEqual(["Player One's profile picture", "Player One's banner"]);
  });
});

describe("/avatar", () => {
  it("shows the profile picture, then the server picture and banner when there are some", () => {
    const user = fakeUser({ avatar: "a_anim", banner: "bnr" });
    const embeds = buildAvatarEmbeds({ user, member: fakeMember(user, { avatar: "srv" }), language: "en", color: 1 });
    expect(embeds.map((embed) => embed.data.title)).toEqual(["Captain's profile picture", "Captain's server picture", "Captain's banner"]);
    expect(embeds[0].data.image.url).toContain(".gif?size=1024");
    expect(embeds[1].data.image.url).toBe("https://cdn/guild-avatar.png?size=1024");
    expect(buildAvatarEmbeds({ user: fakeUser(), member: undefined, language: "en", color: 1 })).toHaveLength(1);
  });
});

describe("/roleinfo", () => {
  const guild = { id: GUILD_ID, roles: { cache: { size: 11 } } };

  it("describes the role", () => {
    const managed = role("5", 10, { color: 0x00ff00, hoist: true, tags: { botId: "42" }, permissions: new PermissionsBitField([PermissionFlagsBits.ManageMessages]), iconURL: () => "https://cdn/role.png" });
    const message = buildRoleInfoCard({ role: managed, guild, language: "en", memberCount: 3, complete: true });
    expect(colorOf(message)).toBe(0x00ff00);
    expect(thumbnailOf(message)).toBe("https://cdn/role.png");
    expect(linesOf(message).slice(0, 3)).toEqual(["## role-5", "<@&5>", "Managed by <@42>"]);
    expect(factOf(message, "Colour")).toBe("#00ff00");
    expect(factOf(message, "Members")).toBe("3");
    expect(factOf(message, "Position")).toBe("1 of 10");
    expect(factOf(message, "Created")).toBe("<t:1500000000:D> · <t:1500000000:R>");
    expect(factOf(message, "Shown separately")).toBe("Yes");
    expect(factOf(message, "Anyone can mention")).toBe("No");
    expect(fold(message, "Key permissions")).toMatchObject({ description: "Manage Messages", text: "- Manage Messages" });
    expect(textOf(message)).toContain("-# ID: 5");
  });

  it("says when the count may be short", () => {
    const message = buildRoleInfoCard({ role: role("5", 1), guild, language: "en", memberCount: 3, complete: false });
    expect(factOf(message, "Members")).toBe("At least 3");
    expect(factOf(message, "Colour")).toBe("None");
    // A role with no colour, icon or key permissions: no accent, no picture.
    expect(colorOf(message)).toBeUndefined();
    expect(thumbnailOf(message)).toBeUndefined();
    expect(fold(message, "Key permissions")).toMatchObject({ description: "None", text: "None" });
    expect(factOf(buildRoleInfoCard({ role: role("5", 1), guild, language: "en", memberCount: null, complete: false }), "Members")).toBe("Unknown");
  });

  it("takes Discord's own count of a role, and loads the member list only when that fails", async () => {
    const loadAll = vi.fn(async () => false);
    const helper = role("5", 1, { members: { size: 4 } });
    const everyone = role(GUILD_ID, 0);
    const interactionIn = (guild) => {
      const interaction = {
        locale: "en-US",
        guild,
        deferred: false,
        inCachedGuild: () => true,
        options: { getRole: () => helper, getBoolean: () => true },
        reply: vi.fn(async () => {}),
        editReply: vi.fn(async () => {}),
        deferReply: vi.fn(async () => {
          interaction.deferred = true;
        }),
      };
      return interaction;
    };
    const guildWith = (fetchMemberCounts) => ({ id: GUILD_ID, memberCount: 9, roles: { fetchMemberCounts, cache: new Map([[GUILD_ID, everyone], ["5", helper]]) } });
    const roleinfoOf = () => createInfoCommands({ guildSettings: { get: () => undefined }, memberLoader: { loadAll } }).find((command) => command.name === "roleinfo");

    // Discord says 250, whatever the bot has loaded: exact, and no member list.
    const exact = interactionIn(guildWith(async () => new Map([["5", 250]])));
    await roleinfoOf().execute(exact);
    expect(factOf(exact.editReply.mock.calls[0][0], "Members")).toBe("250");
    expect(loadAll).not.toHaveBeenCalled();

    // Discord can't say: the member list is loaded, and a short list says so.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fallback = interactionIn(guildWith(async () => Promise.reject(new Error("Missing Access"))));
    await roleinfoOf().execute(fallback);
    expect(loadAll).toHaveBeenCalledTimes(1);
    expect(factOf(fallback.editReply.mock.calls[0][0], "Members")).toBe("At least 4");
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("answers right away for @everyone and after loading members for other roles", async () => {
    const commands = createInfoCommands({ guildSettings: { get: () => undefined }, memberLoader: { loadAll: async () => true }, roleCounts: { count: async () => null } });
    const roleinfo = commands.find((command) => command.name === "roleinfo");
    const everyone = role(GUILD_ID, 0);
    const helper = role("5", 1, { members: { size: 4 } });
    const fullGuild = { id: GUILD_ID, memberCount: 9, roles: { cache: new Map([[GUILD_ID, everyone], ["5", helper]]) } };
    const interactionFor = (picked) => {
      const interaction = {
        locale: "en-US",
        guild: fullGuild,
        deferred: false,
        inCachedGuild: () => true,
        options: { getRole: () => picked, getBoolean: () => true },
        reply: vi.fn(async () => {}),
        editReply: vi.fn(async () => {}),
        deferReply: vi.fn(async () => {
          interaction.deferred = true;
        }),
      };
      return interaction;
    };
    const first = interactionFor(everyone);
    await roleinfo.execute(first);
    expect(first.deferReply).not.toHaveBeenCalled();
    expect(first.reply.mock.calls[0][0].flags).toBe(MessageFlags.Ephemeral | CARD_FLAG);
    expect(factOf(first.reply.mock.calls[0][0], "Members")).toBe("9");

    const second = interactionFor(helper);
    await roleinfo.execute(second);
    expect(second.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    expect(second.reply).not.toHaveBeenCalled();
    // The deferred reply keeps its visibility; the edit only adds the card flag.
    expect(second.editReply.mock.calls[0][0].flags).toBe(CARD_FLAG);
    expect(factOf(second.editReply.mock.calls[0][0], "Members")).toBe("4");
  });
});

describe("member loader", () => {
  it("fetches once, shares a fetch in progress and skips fetching again for 10 minutes", async () => {
    let time = 0;
    const loader = createMemberLoader({ now: () => time });
    const fetch = vi.fn(async () => {});
    const guild = { id: GUILD_ID, memberCount: 5, members: { cache: { size: 2 }, fetch } };
    const [first, second] = await Promise.all([loader.loadAll(guild), loader.loadAll(guild)]);
    expect([first, second]).toEqual([true, true]);
    expect(fetch).toHaveBeenCalledTimes(1);
    time = 5 * 60_000;
    await loader.loadAll(guild);
    expect(fetch).toHaveBeenCalledTimes(1);
    time = 11 * 60_000;
    await loader.loadAll(guild);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("doesn't fetch when every member is cached, and reports a failed fetch", async () => {
    const loader = createMemberLoader();
    const fetch = vi.fn(async () => {
      throw new Error("GuildMembersTimeout");
    });
    expect(await loader.loadAll({ id: "1", memberCount: 2, members: { cache: { size: 2 }, fetch } })).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    expect(await loader.loadAll({ id: "1", memberCount: 3, members: { cache: { size: 2 }, fetch } })).toBe(false);
  });
});

describe("/botinfo and /ping", () => {
  const client = {
    user: { id: "123456789012345678", username: "Rabble", displayAvatarURL: () => "https://cdn/bot.png" },
    guilds: { cache: new Map([["1", { memberCount: 10 }], ["2", { memberCount: 32 }]]) },
    ws: { ping: 41.6 },
    readyTimestamp: 1_700_000_000_000,
  };

  it("counts servers and members from the cache", () => {
    expect(botStats(client, { memoryBytes: 50 * 1024 * 1024 })).toEqual({ servers: 2, members: 42, pingMs: 42, readyAt: 1_700_000_000_000, memoryMb: 50 });
    expect(botStats({ ...client, ws: { ping: -1 } }).pingMs).toBeNull();
  });

  const release = {
    version: "9.9.9",
    date: "2026-12-23",
    changes: [
      { title: "Added", items: ["First thing.", "Second thing."] },
      { title: "Changed", items: ["Third thing.", "Fourth thing."] },
      { title: "Fixed", items: ["Fifth thing."] },
    ],
  };
  const buttons = (options) => botInfoButtons({ clientId: "123456789012345678", dashboardUrl: "https://rabble.example", language: "en", ...options });
  const cardFor = (options = {}) =>
    buildBotInfoCard({ client, language: "en", color: 5, commandCount: 60, stats: botStats(client, { memoryBytes: 50 * 1024 * 1024 }), dashboardUrl: "https://rabble.example", buttons: buttons(), release, ...options });

  it("builds the card: who the bot is, its numbers and its picture", () => {
    const message = cardFor();
    expect(message.flags).toBe(CARD_FLAG);
    expect(colorOf(message)).toBe(5);
    expect(thumbnailOf(message)).toBe("https://cdn/bot.png");
    expect(linesOf(message)[0]).toBe("## Rabble");
    expect(textOf(message)).toContain("-# 🖥️ **2** Servers · 👥 **42** Members · ⌨️ **60** Commands");
    const size = cardSize(message);
    expect(size.parts).toBeLessThanOrEqual(MAX_CARD_PARTS);
    expect(size.text).toBeLessThanOrEqual(MAX_CARD_TEXT);
  });

  it("shows the newest version's first changes, with the rest and the status under folds", () => {
    const message = cardFor();
    expect(textOf(message)).toContain("### What's new in 9.9.9\n- First thing.\n- Second thing.\n- Third thing.");
    expect(linksOf(message)).toContain("https://rabble.example/changelog#v9.9.9");
    expect(fold(message, "Other changes")).toEqual({ label: "Other changes", description: "2 more in this release", expanded: false, text: "- Fourth thing.\n- Fifth thing." });
    const status = fold(message, "Status");
    expect(status.description).toBe("Ping 42 ms · Memory 50 MB");
    expect(status.text).toContain("**Online since** <t:1700000000:R>");
    expect(status.text).toContain("discord.js");

    // A short release has no "Other changes" fold; without a dashboard there
    // is no Changelog button.
    const short = cardFor({ release: { ...release, changes: [{ title: "Fixed", items: ["Only thing."] }] }, dashboardUrl: undefined, buttons: [] });
    expect(foldsOf(short).map((item) => item.label)).toEqual(["Status"]);
    expect(linksOf(short)).toEqual([]);
    expect(textOf(short)).toContain("- Only thing.");
  });

  it("never leaves half a bold or code pair when a change is too long for the card", () => {
    const paired = (line) => line.split("**").length % 2 === 1 && line.split("`").length % 2 === 1;
    // Whole sentences are kept while they fit.
    const sentences = `**Feature pages**: one page each. ${"Each says what you get. ".repeat(14)}Find them with \`/guide\` under **Features**.`;
    // One sentence that can only be cut in the middle of its bold words.
    const unbroken = `Now with **${"a very long name ".repeat(24)}** and \`/command\``;
    const message = cardFor({ release: { ...release, changes: [{ title: "Added", items: [sentences, unbroken, "**Short** `one`."] }] } });
    const [first, second, third] = linesOf(message).filter((line) => line.startsWith("- "));
    expect(first.startsWith("- **Feature pages**: one page each. Each says what you get.")).toBe(true);
    expect(first.endsWith("Each says what you get.")).toBe(true);
    expect(first.length).toBeLessThanOrEqual(302);
    expect(second.startsWith("- Now with a very long name a very long name")).toBe(true);
    expect(second).not.toContain("*");
    expect(second.length).toBeLessThanOrEqual(302);
    expect(third).toBe("- **Short** `one`.");
    for (const line of [first, second, third]) {
      expect(paired(line), line).toBe(true);
    }
  });

  it("shows the real changelog's newest version by default", async () => {
    const { CHANGELOG } = await import("../src/dashboard/public/changelog.js");
    const message = buildBotInfoCard({ client, language: "en", color: 5, commandCount: 60, stats: botStats(client, { memoryBytes: 0 }), dashboardUrl: "https://rabble.example", buttons: buttons() });
    expect(textOf(message)).toContain(`### What's new in ${CHANGELOG[0].version}`);
    for (const layout of [message, plainLayout(message)]) {
      const size = cardSize(layout);
      expect(size.parts).toBeLessThanOrEqual(MAX_CARD_PARTS);
      expect(size.text).toBeLessThanOrEqual(MAX_CARD_TEXT);
    }
  });

  it("puts the link buttons inside the card", () => {
    expect(buttons().map((button) => button.data.url)).toEqual(["https://rabble.example", "https://rabble.example/invite", "https://rabble.example/privacy"]);
    expect(botInfoButtons({ clientId: "1", dashboardUrl: undefined, language: "en" })).toHaveLength(1);
    const message = cardFor();
    expect(linksOf(message)).toEqual(["https://rabble.example/changelog#v9.9.9", "https://rabble.example", "https://rabble.example/invite", "https://rabble.example/privacy"]);
    // Every button is inside the card, not in a row under it.
    expect(message.components).toHaveLength(1);
    expect(partsOf(message).filter((part) => part.url).every((part) => part.label)).toBe(true);
  });

  it("replies with the card, privately when asked", async () => {
    const [botinfo] = createBotInfoCommands({ guildSettings: { get: () => undefined }, dashboardUrl: "https://rabble.example", commandCount: () => 60, voteLink: null });
    const interaction = (isPrivate) => ({ locale: "en-US", client, guildId: GUILD_ID, options: { getBoolean: () => isPrivate }, reply: vi.fn(async () => {}) });
    const open = interaction(null);
    await botinfo.execute(open);
    expect(open.reply.mock.calls[0][0].flags).toBe(CARD_FLAG);
    expect(open.reply.mock.calls[0][0].allowedMentions).toEqual({ parse: [] });
    const hidden = interaction(true);
    await botinfo.execute(hidden);
    expect(hidden.reply.mock.calls[0][0].flags).toBe(MessageFlags.Ephemeral | CARD_FLAG);
  });

  it("pings privately", async () => {
    let time = 1000;
    const [, ping] = createBotInfoCommands({ guildSettings: { get: () => undefined }, now: () => time });
    const interaction = {
      locale: "en-US",
      client,
      deferReply: vi.fn(async () => {
        time += 120;
      }),
      editReply: vi.fn(async () => {}),
    };
    await ping.execute(interaction);
    expect(interaction.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    expect(interaction.editReply.mock.calls[0][0].content).toBe("🏓 Pong! Round trip: **120 ms** · Gateway: **42 ms**");
  });
});
