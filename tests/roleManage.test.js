import { PermissionFlagsBits } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemberToolCommands } from "../src/commands/memberTools.js";
import {
  grantProblem,
  manageProblem,
  MAX_ROLES,
  positionNextTo,
  readIconEmoji,
  readRoleColor,
  ROLE_DELETE_PREFIX,
  ROLE_MANAGE_SUBCOMMANDS,
} from "../src/commands/roleManage.js";
import { Status } from "../src/logs/actionLog.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { discordError } from "./helpers/fakes.js";
import { BOT_ID, GUILD_ID, MOD_ID, OWNER_ID, STAFF_ROLE_ID, fakeGuild, fakeMember } from "./helpers/moderationFakes.js";

const P = PermissionFlagsBits;
const ROLE_ID = "700000000000000005";
const OTHER_ID = "700000000000000006";
const NEW_ID = "700000000000000099";

// A role whose setters record what they were given.
function fakeRole(overrides = {}) {
  const role = {
    id: ROLE_ID,
    name: "Tournament",
    position: 5,
    managed: false,
    hoist: false,
    mentionable: false,
    color: 0,
    colors: { primaryColor: 0, secondaryColor: null, tertiaryColor: null },
    icon: null,
    unicodeEmoji: null,
    permissions: { bitfield: 0n },
    members: new Map(),
    ...overrides,
  };
  for (const setter of ["setName", "setColors", "setHoist", "setMentionable", "setPermissions", "setPosition", "edit", "delete"]) {
    role[setter] ??= vi.fn(async () => role);
  }
  return role;
}

describe("role management rules", () => {
  const guild = { id: GUILD_ID, ownerId: OWNER_ID };
  const bot = fakeMember(BOT_ID, { position: 50, permissions: [P.ManageRoles, P.ManageMessages, P.KickMembers] });
  const moderator = fakeMember(MOD_ID, { position: 10, permissions: [P.ManageRoles, P.ManageMessages, P.KickMembers] });

  it("leaves @everyone, managed roles and roles at or above the member or the bot alone", () => {
    const check = (role, who = moderator) => manageProblem({ role, moderator: who, bot, guild });
    expect(check(fakeRole())).toBeUndefined();
    expect(check(fakeRole({ id: GUILD_ID, position: 0 }))).toBe("roleManageEveryone");
    expect(check(fakeRole({ managed: true }))).toBe("roleManageManaged");
    expect(check(fakeRole({ position: 10 }))).toBe("roleAboveYou");
    const owner = fakeMember(OWNER_ID, { position: 1 });
    expect(check(fakeRole({ position: 10 }), owner)).toBeUndefined();
    expect(check(fakeRole({ position: 50 }), owner)).toBe("roleAboveBot");
  });

  it("never gives Administrator, a permission the member lacks, or staff permissions from a non-admin", () => {
    const check = (bits, who = moderator, as = bot) => grantProblem({ bits, moderator: who, bot: as, guild })?.key;
    expect(check(P.SendMessages)).toBe("YouLack");
    expect(check(P.ManageMessages)).toBe("StaffOnly");
    expect(check(P.Administrator)).toBe("Administrator");
    const owner = fakeMember(OWNER_ID, { position: 1 });
    expect(check(P.Administrator, owner)).toBe("Administrator");
    expect(check(P.ManageMessages, owner)).toBeUndefined();
    expect(check(P.BanMembers, owner)).toBe("BotLacks");
    const admin = fakeMember(MOD_ID, { position: 10, permissions: [P.Administrator, P.ManageMessages, P.BanMembers] });
    expect(check(P.ManageMessages, admin)).toBeUndefined();
    const helper = fakeMember(MOD_ID, { position: 10, permissions: [P.ManageRoles, P.AddReactions] });
    const reacting = fakeMember(BOT_ID, { position: 50, permissions: [P.AddReactions] });
    expect(check(P.AddReactions, helper, reacting)).toBeUndefined();
    expect(grantProblem({ bits: P.SendMessages | P.AddReactions, moderator: helper, bot: reacting, guild })).toEqual({ key: "YouLack", bits: P.SendMessages });
  });

  it("works out where a role goes next to another", () => {
    expect(positionNextTo({ position: 2 }, { position: 6 }, "above")).toBe(6);
    expect(positionNextTo({ position: 2 }, { position: 6 }, "below")).toBe(5);
    expect(positionNextTo({ position: 8 }, { position: 6 }, "above")).toBe(7);
    expect(positionNextTo({ position: 8 }, { position: 6 }, "below")).toBe(6);
  });

  it("reads colours and icon emojis", () => {
    expect(readRoleColor("#FF8800")).toEqual({ value: 0xff8800 });
    expect(readRoleColor("255, 136, 0")).toEqual({ value: 0xff8800 });
    expect(readRoleColor("none")).toEqual({ value: 0 });
    expect(readRoleColor("orange-ish")).toBeUndefined();
    expect(readIconEmoji("🦋")).toEqual({ unicodeEmoji: "🦋" });
    expect(readIconEmoji("<:rabble:123456789012345678>")).toEqual({ icon: "https://cdn.discordapp.com/emojis/123456789012345678.png?size=128" });
    expect(readIconEmoji("butterfly")).toBeUndefined();
    expect(readIconEmoji("12")).toBeUndefined();
  });
});

describe("/role management subcommands", () => {
  let guild;
  let guildSettings;
  let modLog;
  let onModeratorAction;
  let command;
  let created;

  const logged = () => modLog.post.mock.calls.map(([, build]) => build().embed.toJSON());

  function interactionFor(subcommand, { role, target, options = {}, moderator, attachment } = {}) {
    const member = moderator ?? fakeMember(MOD_ID, { position: 10, permissions: [P.ManageRoles, P.SendMessages, P.ManageMessages] });
    const interaction = {
      locale: "en-US",
      guildId: GUILD_ID,
      guild,
      user: member.user,
      member,
      deferred: false,
      replied: false,
      inCachedGuild: () => true,
      memberPermissions: member.permissions,
      options: {
        getSubcommand: () => subcommand,
        getString: (name) => options[name] ?? null,
        getBoolean: (name) => options[name] ?? null,
        getRole: (name) => (name === "target" ? target : role),
        getAttachment: () => attachment ?? null,
      },
      reply: vi.fn(async () => {
        interaction.replied = true;
      }),
      editReply: vi.fn(async () => {}),
      deferReply: vi.fn(async () => {
        interaction.deferred = true;
      }),
    };
    return interaction;
  }

  beforeEach(() => {
    guild = fakeGuild({ bot: fakeMember(BOT_ID, { position: 50, permissions: [P.ManageRoles, P.SendMessages, P.ManageMessages] }) });
    created = [];
    guild.features = [];
    guild.roles = {
      cache: new Map(),
      create: vi.fn(async (options) => {
        const role = fakeRole({ id: NEW_ID, name: options.name, position: 1 });
        created.push(options);
        return role;
      }),
    };
    guildSettings = new GuildSettings();
    modLog = { post: vi.fn(async () => {}) };
    onModeratorAction = vi.fn();
    command = createMemberToolCommands({ guildSettings, modLog, onModeratorAction, massRole: {} }).find((entry) => entry.name === "role");
  });

  it("fits in Discord's 25 subcommands, each with a handler", () => {
    const names = command.data.options.map((option) => option.name);
    expect(names.length).toBeLessThanOrEqual(25);
    for (const name of ROLE_MANAGE_SUBCOMMANDS) {
      expect(names).toContain(name);
    }
  });

  it("needs the member's own Manage Roles permission, not just the mod role", async () => {
    await guildSettings.set(GUILD_ID, Setting.MOD_ROLES, STAFF_ROLE_ID);
    const helper = fakeMember(MOD_ID, { position: 10, roleIds: [STAFF_ROLE_ID] });
    const outcome = await command.execute(interactionFor("create", { options: { name: "Event" }, moderator: helper }));
    expect(outcome).toMatchObject({ status: Status.REFUSED, key: "roleManageNoPermission" });
    expect(guild.roles.create).not.toHaveBeenCalled();
    const stranger = fakeMember(MOD_ID, { position: 10 });
    expect(await command.execute(interactionFor("create", { options: { name: "Event" }, moderator: stranger }))).toMatchObject({ key: "modNoPermission" });
  });

  it("creates a role with no permissions and logs who did it", async () => {
    const outcome = await command.execute(interactionFor("create", { options: { name: " Event ", color: "#ff8800", hoist: true, reason: "Cup" } }));
    expect(outcome).toMatchObject({ status: Status.SUCCESS, key: "roleCreated" });
    expect(created[0]).toMatchObject({ name: "Event", colors: { primaryColor: 0xff8800 }, hoist: true, mentionable: false, permissions: [] });
    expect(created[0].reason).toContain("Cup");
    const [entry] = logged();
    expect(entry.title).toContain("Role created");
    expect(entry.footer.text).toBe(`Moderator ID ${MOD_ID}`);
    expect(modLog.post.mock.calls[0][2]).toEqual({ route: "roleChange" });
  });

  it("refuses a bad colour, and a full server", async () => {
    expect(await command.execute(interactionFor("create", { options: { name: "Event", color: "sparkly" } }))).toMatchObject({ key: "roleColorInvalid" });
    guild.roles.cache = new Map(Array.from({ length: MAX_ROLES }, (_, index) => [String(index), {}]));
    expect(await command.execute(interactionFor("create", { options: { name: "Event" } }))).toMatchObject({ key: "roleCreateLimit" });
    expect(guild.roles.create).not.toHaveBeenCalled();
  });

  it("says so when the bot may not manage roles", async () => {
    guild.roles.create = vi.fn(async () => {
      throw discordError(50013);
    });
    expect(await command.execute(interactionFor("create", { options: { name: "Event" } }))).toMatchObject({ status: Status.FAILED, key: "roleManageBotMissingPermission" });
    expect(modLog.post).not.toHaveBeenCalled();
  });

  describe("/role delete", () => {
    const press = (interaction, action, { user } = {}) => {
      const customId = interaction.reply.mock.calls[0][0].components[0].toJSON().components[action === "go" ? 0 : 1].custom_id;
      const member = user ?? interaction.member;
      return {
        locale: "en-US",
        customId,
        guildId: GUILD_ID,
        guild,
        user: member.user,
        member,
        memberPermissions: member.permissions,
        update: vi.fn(async () => {}),
      };
    };
    const handle = (button) => command.componentPrefixes[ROLE_DELETE_PREFIX].handle(button);

    it("asks first, then deletes, tells anti-nuke and logs it", async () => {
      const role = fakeRole({ members: new Map([["1", {}], ["2", {}]]) });
      guild.roles.cache.set(role.id, role);
      const ask = interactionFor("delete", { role, options: { reason: "Cup over" } });
      expect(await command.execute(ask)).toMatchObject({ status: Status.SUCCESS, key: "roleDeleteConfirm", values: { count: 2 } });
      expect(role.delete).not.toHaveBeenCalled();
      expect(ask.reply.mock.calls[0][0].components[0].toJSON().components[0].custom_id).toMatch(/^roledel:[0-9a-f]{12}:go$/);

      const button = press(ask, "go");
      expect(await handle(button)).toMatchObject({ status: Status.SUCCESS, key: "roleDeleted" });
      expect(role.delete).toHaveBeenCalledWith(expect.stringContaining("Cup over"));
      expect(onModeratorAction).toHaveBeenCalledWith(guild, MOD_ID, "roleDelete");
      expect(logged()[0].title).toContain("Role deleted");
      // The button only works once.
      expect(await handle(press(ask, "go"))).toMatchObject({ key: "cleanupExpired" });
      expect(role.delete).toHaveBeenCalledTimes(1);
    });

    it("does nothing on Cancel, for someone else, or when the role has moved out of reach", async () => {
      const role = fakeRole();
      guild.roles.cache.set(role.id, role);
      const first = interactionFor("delete", { role });
      await command.execute(first);
      expect(await handle(press(first, "cancel"))).toMatchObject({ key: "cleanupCancelled" });

      const second = interactionFor("delete", { role });
      await command.execute(second);
      const other = fakeMember("300000000000000077", { position: 40, permissions: [P.ManageRoles] });
      expect(await handle(press(second, "go", { user: other }))).toMatchObject({ key: "cleanupExpired" });

      const third = interactionFor("delete", { role });
      await command.execute(third);
      role.position = 30;
      expect(await handle(press(third, "go"))).toMatchObject({ status: Status.REFUSED, key: "roleAboveYou" });
      expect(role.delete).not.toHaveBeenCalled();
    });

    it("refuses protected roles before asking", async () => {
      expect(await command.execute(interactionFor("delete", { role: fakeRole({ managed: true }) }))).toMatchObject({ key: "roleManageManaged" });
      expect(await command.execute(interactionFor("delete", { role: fakeRole({ id: GUILD_ID, position: 0 }) }))).toMatchObject({ key: "roleManageEveryone" });
      expect(await command.execute(interactionFor("delete", { role: fakeRole({ position: 20 }) }))).toMatchObject({ key: "roleAboveYou" });
    });
  });

  it("renames, recolours and flips hoist and mentionable", async () => {
    const role = fakeRole();
    expect(await command.execute(interactionFor("rename", { role, options: { name: "Cup" } }))).toMatchObject({ key: "roleRenamed" });
    expect(role.setName).toHaveBeenCalledWith("Cup", expect.any(String));
    expect(await command.execute(interactionFor("rename", { role, options: { name: "Tournament" } }))).toMatchObject({ key: "roleNoChange" });

    expect(await command.execute(interactionFor("color", { role, options: { color: "f80" } }))).toMatchObject({ key: "roleColorSet", values: { color: "#ff8800" } });
    expect(role.setColors).toHaveBeenCalledWith({ primaryColor: 0xff8800 }, expect.any(String));
    const orange = fakeRole({ colors: { primaryColor: 0xff8800 } });
    expect(await command.execute(interactionFor("color", { role: orange, options: { color: "none" } }))).toMatchObject({ key: "roleColorCleared" });

    expect(await command.execute(interactionFor("hoist", { role }))).toMatchObject({ key: "roleHoistOn" });
    expect(role.setHoist).toHaveBeenCalledWith(true, expect.any(String));
    expect(await command.execute(interactionFor("hoist", { role, options: { on: false } }))).toMatchObject({ key: "roleNoChange" });
    expect(await command.execute(interactionFor("mentionable", { role: fakeRole({ mentionable: true }) }))).toMatchObject({ key: "roleMentionableOff" });
    expect(modLog.post).toHaveBeenCalledTimes(5);
  });

  it("sets an icon only on servers that can have one", async () => {
    const role = fakeRole();
    expect(await command.execute(interactionFor("icon", { role }))).toMatchObject({ key: "roleIconPickOne" });
    expect(await command.execute(interactionFor("icon", { role, options: { emoji: "🦋", remove: true } }))).toMatchObject({ key: "roleIconPickOne" });
    expect(await command.execute(interactionFor("icon", { role, options: { emoji: "🦋" } }))).toMatchObject({ key: "roleIconNeedsBoost" });
    expect(await command.execute(interactionFor("icon", { role, options: { remove: true } }))).toMatchObject({ key: "roleIconNone" });
    guild.features = ["ROLE_ICONS"];
    expect(await command.execute(interactionFor("icon", { role, options: { emoji: "nope" } }))).toMatchObject({ key: "roleIconBadEmoji" });
    expect(await command.execute(interactionFor("icon", { role, options: { emoji: "🦋" } }))).toMatchObject({ key: "roleIconSet" });
    expect(role.edit).toHaveBeenCalledWith(expect.objectContaining({ icon: null, unicodeEmoji: "🦋" }));
    const big = { contentType: "image/png", size: 300 * 1024, url: "https://cdn.example/a.png" };
    expect(await command.execute(interactionFor("icon", { role, attachment: big }))).toMatchObject({ key: "roleIconBadImage" });
    const gif = { contentType: "image/gif", size: 1000, url: "https://cdn.example/a.gif" };
    expect(await command.execute(interactionFor("icon", { role, attachment: gif }))).toMatchObject({ key: "roleIconBadImage" });
    const fine = { contentType: "image/png", size: 1000, url: "https://cdn.example/a.png" };
    expect(await command.execute(interactionFor("icon", { role, attachment: fine }))).toMatchObject({ key: "roleIconSet" });
    expect(role.edit).toHaveBeenLastCalledWith(expect.objectContaining({ icon: "https://cdn.example/a.png", unicodeEmoji: null }));
  });

  it("moves a role next to another, never to or past the member's top role", async () => {
    const role = fakeRole({ position: 2 });
    const target = fakeRole({ id: OTHER_ID, position: 6 });
    expect(await command.execute(interactionFor("move", { role, target, options: { where: "above" } }))).toMatchObject({ key: "roleMovedAbove" });
    expect(role.setPosition).toHaveBeenCalledWith(6, { reason: expect.any(String) });
    const top = fakeRole({ id: OTHER_ID, position: 10 });
    expect(await command.execute(interactionFor("move", { role, target: top, options: { where: "above" } }))).toMatchObject({ key: "roleMoveAboveYou" });
    expect(await command.execute(interactionFor("move", { role, target: top, options: { where: "below" } }))).toMatchObject({ key: "roleMovedBelow" });
    expect(role.setPosition).toHaveBeenLastCalledWith(9, { reason: expect.any(String) });
    const everyone = fakeRole({ id: GUILD_ID, position: 0 });
    expect(await command.execute(interactionFor("move", { role, target: everyone, options: { where: "below" } }))).toMatchObject({ key: "roleMoveBelowEveryone" });
    expect(await command.execute(interactionFor("move", { role, target: role, options: { where: "above" } }))).toMatchObject({ key: "roleTwoDifferent" });
    const owner = fakeMember(OWNER_ID, { position: 1, permissions: [P.ManageRoles] });
    const high = fakeRole({ id: OTHER_ID, position: 50 });
    expect(await command.execute(interactionFor("move", { role, target: high, options: { where: "above" }, moderator: owner }))).toMatchObject({ key: "roleMoveAboveBot" });
  });

  it("gives and takes one permission under the permission rules", async () => {
    const role = fakeRole();
    const grant = (permission, extra = {}) => command.execute(interactionFor("permissions", { role, options: { action: "grant", permission }, ...extra }));
    expect(await grant("Send Messages")).toMatchObject({ status: Status.SUCCESS, key: "rolePermGranted" });
    expect(role.setPermissions).toHaveBeenCalledWith(P.SendMessages, expect.any(String));
    expect(await grant("Administrator")).toMatchObject({ status: Status.REFUSED, key: "rolePermAdministrator" });
    expect(await grant("ManageMessages")).toMatchObject({ key: "rolePermStaffOnly" });
    expect(await grant("AddReactions")).toMatchObject({ key: "rolePermYouLack" });
    expect(await grant("Fly")).toMatchObject({ key: "rolePermUnknown" });
    const owner = fakeMember(OWNER_ID, { position: 1, permissions: [P.ManageRoles] });
    expect(await grant("ManageMessages", { moderator: owner })).toMatchObject({ key: "rolePermGranted" });
    expect(await grant("BanMembers", { moderator: owner })).toMatchObject({ key: "rolePermBotLacks" });
    expect(await grant("Administrator", { moderator: owner })).toMatchObject({ key: "rolePermAdministrator" });

    const talker = fakeRole({ permissions: { bitfield: P.SendMessages | P.ManageMessages } });
    const revoke = (permission) => command.execute(interactionFor("permissions", { role: talker, options: { action: "revoke", permission } }));
    expect(await revoke("ManageMessages")).toMatchObject({ key: "rolePermRevoked" });
    expect(talker.setPermissions).toHaveBeenCalledWith(P.SendMessages, expect.any(String));
    expect(await revoke("AddReactions")).toMatchObject({ key: "rolePermNotHas" });
    expect(await command.execute(interactionFor("permissions", { role: talker, options: { action: "grant", permission: "SendMessages" } }))).toMatchObject({ key: "rolePermAlreadyHas" });
  });

  it("suggests permissions as you type", async () => {
    const respond = vi.fn(async () => {});
    await command.autocomplete({ locale: "en-US", options: { getFocused: () => ({ name: "permission", value: "manage m" }) }, respond });
    expect(respond.mock.calls[0][0][0]).toEqual({ name: "Manage Messages", value: "ManageMessages" });
    await command.autocomplete({ locale: "en-US", options: { getFocused: () => ({ name: "permission", value: "" }) }, respond });
    expect(respond.mock.calls[1][0]).toHaveLength(25);
  });

  it("copies a role only with permissions the member could give", async () => {
    const plain = fakeRole({ hoist: true, colors: { primaryColor: 0x00ff00, secondaryColor: null, tertiaryColor: null }, permissions: { bitfield: P.SendMessages } });
    expect(await command.execute(interactionFor("clone", { role: plain, options: { name: "Copy" } }))).toMatchObject({ status: Status.SUCCESS, key: "roleCloned" });
    expect(created[0]).toMatchObject({ name: "Copy", hoist: true, permissions: P.SendMessages, colors: { primaryColor: 0x00ff00 } });
    const staff = fakeRole({ permissions: { bitfield: P.ManageMessages } });
    expect(await command.execute(interactionFor("clone", { role: staff }))).toMatchObject({ status: Status.REFUSED, key: "roleCloneStaffOnly" });
    const admin = fakeRole({ permissions: { bitfield: P.Administrator } });
    expect(await command.execute(interactionFor("clone", { role: admin }))).toMatchObject({ key: "roleCloneAdministrator" });
    const reacting = fakeRole({ permissions: { bitfield: P.AddReactions } });
    expect(await command.execute(interactionFor("clone", { role: reacting }))).toMatchObject({ key: "roleCloneYouLack", values: { permissions: "Add Reactions" } });
    expect(await command.execute(interactionFor("clone", { role: fakeRole({ id: GUILD_ID }) }))).toMatchObject({ key: "roleManageEveryone" });
    expect(guild.roles.create).toHaveBeenCalledTimes(1);
  });

  it("lists the roles from the top down, with a file when they don't fit", async () => {
    guild.roles.cache = new Map([
      [GUILD_ID, fakeRole({ id: GUILD_ID, name: "@everyone", position: 0 })],
      [ROLE_ID, fakeRole({ position: 2, members: new Map([["1", {}]]) })],
      [OTHER_ID, fakeRole({ id: OTHER_ID, name: "Staff", position: 7 })],
    ]);
    const interaction = interactionFor("list");
    expect(await command.execute(interaction)).toMatchObject({ status: Status.SUCCESS });
    const payload = interaction.editReply.mock.calls[0][0];
    expect(payload.embeds[0].toJSON().description).toBe(`1. <@&${OTHER_ID}> · 0\n2. <@&${ROLE_ID}> · 1`);
    expect(payload.files).toHaveLength(0);

    for (let index = 0; index < 240; index += 1) {
      const id = `7100000000000${String(index).padStart(5, "0")}`;
      guild.roles.cache.set(id, fakeRole({ id, name: `Role ${index}`, position: 10 + index }));
    }
    const long = interactionFor("list");
    await command.execute(long);
    const big = long.editReply.mock.calls[0][0];
    expect(big.files).toHaveLength(1);
    expect(big.embeds[0].toJSON().description.length).toBeLessThanOrEqual(4096);
    expect(big.embeds[0].toJSON().description.endsWith("…")).toBe(false);
  });

  it("lists and deletes with Discord's own member counts when it has them", async () => {
    const roleCounts = { of: vi.fn(async () => new Map([[ROLE_ID, 312]])), count: vi.fn(async () => 312) };
    const loadAll = vi.fn(async () => false);
    const counting = createMemberToolCommands({ guildSettings, modLog, massRole: {}, roleCounts, memberLoader: { loadAll } }).find((entry) => entry.name === "role");
    guild.roles.cache = new Map([
      [GUILD_ID, fakeRole({ id: GUILD_ID, name: "@everyone", position: 0 })],
      // The bot has one holder loaded; Discord knows of 312.
      [ROLE_ID, fakeRole({ position: 2, members: new Map([["1", {}]]) })],
      [OTHER_ID, fakeRole({ id: OTHER_ID, name: "Staff", position: 7 })],
    ]);
    const interaction = interactionFor("list");
    await counting.execute(interaction);
    const payload = interaction.editReply.mock.calls[0][0];
    expect(payload.embeds[0].toJSON().description).toBe(`1. <@&${OTHER_ID}> · 0\n2. <@&${ROLE_ID}> · 312`);
    // Exact counts: no member list to load, and no "may be short" note.
    expect(loadAll).not.toHaveBeenCalled();
    expect(payload.embeds[0].toJSON().footer.text).not.toContain("Some counts may be low");

    // When Discord can't say, the member list is loaded and counted as before.
    roleCounts.of.mockResolvedValueOnce(null);
    const fallback = interactionFor("list");
    await counting.execute(fallback);
    expect(loadAll).toHaveBeenCalledTimes(1);
    expect(fallback.editReply.mock.calls[0][0].embeds[0].toJSON().description).toContain(`<@&${ROLE_ID}> · 1`);
    expect(fallback.editReply.mock.calls[0][0].embeds[0].toJSON().footer.text).toContain("Some counts may be low");

    // The delete question names how many members really hold the role.
    const role = fakeRole({ members: new Map([["1", {}]]) });
    guild.roles.cache.set(role.id, role);
    expect(await counting.execute(interactionFor("delete", { role }))).toMatchObject({ key: "roleDeleteConfirm", values: { count: 312 } });
    expect(roleCounts.count).toHaveBeenCalledWith(guild, role.id);
  });

  it("offers only pictures a role icon can be made from", () => {
    const data = typeof command.data.toJSON === "function" ? command.data.toJSON() : command.data;
    const icon = data.options.find((option) => option.name === "icon");
    expect(icon.options.find((option) => option.name === "image").file_types).toEqual([".png", ".jpg", ".jpeg", ".webp"]);
  });

  it("hands /role info to /roleinfo", async () => {
    const roleInfo = vi.fn(async () => "card");
    const withInfo = createMemberToolCommands({ guildSettings, modLog, massRole: {}, roleInfo }).find((entry) => entry.name === "role");
    const interaction = interactionFor("info", { role: fakeRole(), moderator: fakeMember(MOD_ID, { position: 1 }) });
    expect(await withInfo.execute(interaction)).toBe("card");
  });
});
