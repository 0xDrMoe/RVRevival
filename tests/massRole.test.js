import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { buildMassRoleCommandData, createMassRoleCommand, pickTargets, runMassRole, WHO } from "../src/commands/massRole.js";
import { discordError } from "./helpers/fakes.js";

const GUILD_ID = "900000000000000001";
const OWNER_ID = "900000000000000002";
const MOD_ID = "900000000000000003";
const ROLE_ID = "800000000000000001";
const OTHER_ROLE_ID = "800000000000000002";

function fakeMember(id, { bot = false, roleIds = [], fail } = {}) {
  const roles = new Set(roleIds);
  return {
    id,
    user: { id, bot },
    roles: {
      cache: { has: (roleId) => roles.has(roleId) },
      add: vi.fn(async (roleId) => {
        if (fail) {
          throw fail;
        }
        roles.add(roleId);
      }),
      remove: vi.fn(async (roleId) => {
        roles.delete(roleId);
      }),
    },
  };
}

function setup({ members, permissions = [PermissionFlagsBits.ManageRoles], userId = MOD_ID, rolePermissions = [], loaded = true } = {}) {
  const role = { id: ROLE_ID, position: 5, managed: false, permissions: new PermissionsBitField(rolePermissions) };
  const cache = new Map(members.map((member) => [member.id, member]));
  const guild = {
    id: GUILD_ID,
    ownerId: OWNER_ID,
    members: { me: { id: "bot", roles: { highest: { position: 50 } } }, cache },
  };
  const modLog = { post: vi.fn(async () => {}) };
  const command = createMassRoleCommand({
    guildSettings: { get: () => undefined },
    modLog,
    memberLoader: { loadAll: vi.fn(async () => loaded) },
  });
  const interaction = (subcommand, { who = WHO.HUMANS, hasRole = null } = {}) => ({
    locale: "en-US",
    guildId: GUILD_ID,
    guild,
    user: { id: userId, tag: "mod" },
    member: { id: userId, roles: { highest: { position: 20 }, cache: new Map() } },
    memberPermissions: { has: (bit) => permissions.includes(bit) },
    inCachedGuild: () => true,
    options: {
      getSubcommand: () => subcommand,
      getRole: (name) => (name === "role" ? role : hasRole),
      getString: () => who,
    },
    deferred: false,
    replied: false,
    reply: vi.fn(async function () {
      this.replied = true;
    }),
    deferReply: vi.fn(async function () {
      this.deferred = true;
    }),
    editReply: vi.fn(async () => {}),
  });
  return { command, interaction, modLog, role };
}

describe("/massrole", () => {
  it("has add, remove and cancel", () => {
    const data = buildMassRoleCommandData();
    expect(data.options.map((option) => option.name)).toEqual(["add", "remove", "cancel"]);
    expect(data.options[0].options.map((option) => option.name)).toEqual(["role", "who", "has-role"]);
    expect(data.options[0].options[1].choices.map((choice) => choice.value)).toEqual(["humans", "bots", "everyone"]);
  });

  it("picks members by who and has-role, skipping those already done", () => {
    const members = [
      fakeMember("1"),
      fakeMember("2", { bot: true }),
      fakeMember("3", { roleIds: [ROLE_ID] }),
      fakeMember("4", { roleIds: [OTHER_ROLE_ID] }),
    ];
    const ids = (list) => list.map((member) => member.id);
    expect(ids(pickTargets(members, { roleId: ROLE_ID, adding: true, who: WHO.HUMANS }))).toEqual(["1", "4"]);
    expect(ids(pickTargets(members, { roleId: ROLE_ID, adding: true, who: WHO.BOTS }))).toEqual(["2"]);
    expect(ids(pickTargets(members, { roleId: ROLE_ID, adding: true, who: WHO.EVERYONE }))).toEqual(["1", "2", "4"]);
    expect(ids(pickTargets(members, { roleId: ROLE_ID, adding: true, who: WHO.EVERYONE, hasRoleId: OTHER_ROLE_ID }))).toEqual(["4"]);
    expect(ids(pickTargets(members, { roleId: ROLE_ID, adding: false, who: WHO.EVERYONE }))).toEqual(["3"]);
  });

  it("skips members who left and stops when the bot loses the permission", async () => {
    const members = [fakeMember("1"), fakeMember("2", { fail: discordError(10007) }), fakeMember("3", { fail: discordError(50013) }), fakeMember("4")];
    const counts = await runMassRole({ members, roleId: ROLE_ID, adding: true, reason: "r", job: { cancelled: false } });
    expect(counts).toMatchObject({ done: 1, skipped: 1, failed: 0, total: 4, stopped: "noPermission" });
    expect(members[3].roles.add).not.toHaveBeenCalled();
  });

  it("stops when cancelled", async () => {
    const job = { cancelled: false };
    const members = [fakeMember("1"), fakeMember("2")];
    const counts = await runMassRole({
      members,
      roleId: ROLE_ID,
      adding: true,
      reason: "r",
      job,
      onProgress: () => {
        job.cancelled = true;
      },
    });
    expect(counts).toMatchObject({ done: 1, stopped: "cancelled" });
  });

  it("gives the role to every person and logs it", async () => {
    const members = [fakeMember("1"), fakeMember("2", { bot: true }), fakeMember("3")];
    const { command, interaction, modLog } = setup({ members });
    const reply = interaction("add");
    const outcome = await command.execute(reply);
    expect(outcome).toMatchObject({ status: "success", key: "massRoleAddedDone", values: { done: 2, total: 2 } });
    expect(members[0].roles.add).toHaveBeenCalledWith(ROLE_ID, expect.stringContaining("Mass role add"));
    expect(members[1].roles.add).not.toHaveBeenCalled();
    expect(modLog.post).toHaveBeenCalledTimes(1);
    expect(reply.editReply.mock.calls.at(-1)[0].content).toContain("gave <@&800000000000000001> to 2 of 2");
  });

  it("refuses without Manage Roles, and never gives a role with moderator powers, not even for the owner", async () => {
    const members = [fakeMember("1")];
    expect((await setup({ members, permissions: [] }).command.execute(setup({ members, permissions: [] }).interaction("add"))).key).toBe("modNoPermission");
    const risky = setup({ members, rolePermissions: [PermissionFlagsBits.BanMembers] });
    expect((await risky.command.execute(risky.interaction("add"))).key).toBe("massRoleTooPowerful");
    const owner = setup({ members, rolePermissions: [PermissionFlagsBits.BanMembers], userId: OWNER_ID });
    expect((await owner.command.execute(owner.interaction("add"))).key).toBe("massRoleTooPowerful");
    expect(members[0].roles.add).not.toHaveBeenCalled();
    // Any permission on the shared staff list counts, like Manage Nicknames.
    const mild = setup({ members, rolePermissions: [PermissionFlagsBits.ManageNicknames], userId: OWNER_ID });
    expect((await mild.command.execute(mild.interaction("add"))).key).toBe("massRoleTooPowerful");
    // Taking a powerful role away is always fine.
    const removing = setup({ members: [fakeMember("1", { roleIds: [ROLE_ID] })], rolePermissions: [PermissionFlagsBits.BanMembers] });
    expect((await removing.command.execute(removing.interaction("remove"))).key).toBe("massRoleRemovedDone");
  });

  it("says when the member list can't be loaded, or nobody needs changing", async () => {
    const offline = setup({ members: [fakeMember("1")], loaded: false });
    expect((await offline.command.execute(offline.interaction("add"))).key).toBe("massRoleNoMemberList");
    const done = setup({ members: [fakeMember("1", { roleIds: [ROLE_ID] })] });
    expect((await done.command.execute(done.interaction("add"))).key).toBe("massRoleNobody");
  });

  it("runs one at a time per server, and cancel stops it", async () => {
    let release;
    const slow = fakeMember("1");
    slow.roles.add = vi.fn(() => new Promise((resolve) => (release = resolve)));
    const { command, interaction } = setup({ members: [slow, fakeMember("2")] });
    const running = command.execute(interaction("add"));
    await vi.waitFor(() => expect(slow.roles.add).toHaveBeenCalled());
    expect((await command.execute(interaction("add"))).key).toBe("massRoleBusy");
    expect((await command.execute(interaction("cancel"))).key).toBe("massRoleCancelling");
    release();
    expect((await running).key).toBe("massRoleCancelled");
    expect((await command.execute(interaction("cancel"))).key).toBe("massRoleNothingRunning");
  });
});

describe("/role in", () => {
  const IN_ROLE_ID = OTHER_ROLE_ID;

  function setupIn({ members, userId = MOD_ID, permissions = [PermissionFlagsBits.ManageRoles], rolePermissions = [], now } = {}) {
    const role = { id: ROLE_ID, position: 5, managed: false, permissions: new PermissionsBitField(rolePermissions) };
    // A booster role: fine to filter by, never fine to hand out.
    const inRole = { id: IN_ROLE_ID, position: 6, managed: true, permissions: new PermissionsBitField() };
    const everyone = { id: GUILD_ID, position: 0, managed: false, permissions: new PermissionsBitField() };
    const roles = new Map([role, inRole, everyone].map((each) => [each.id, each]));
    const guild = {
      id: GUILD_ID,
      ownerId: OWNER_ID,
      roles: { cache: roles },
      members: { me: { id: "bot", roles: { highest: { position: 50 } } }, cache: new Map(members.map((member) => [member.id, member])) },
    };
    const modLog = { post: vi.fn(async () => {}) };
    const command = createMassRoleCommand({ guildSettings: { get: () => undefined }, modLog, memberLoader: { loadAll: vi.fn(async () => true) }, now });
    const base = (by = userId) => ({
      locale: "en-US",
      guildId: GUILD_ID,
      guild,
      user: { id: by, tag: "mod" },
      member: { id: by, roles: { highest: { position: 20 }, cache: new Map() } },
      memberPermissions: { has: (bit) => permissions.includes(bit) },
      inCachedGuild: () => true,
      deferred: false,
      replied: false,
      reply: vi.fn(async function () {
        this.replied = true;
      }),
      deferReply: vi.fn(async function () {
        this.deferred = true;
      }),
      update: vi.fn(async function () {
        this.replied = true;
      }),
      editReply: vi.fn(async () => {}),
    });
    const ask = ({ action = null, picked = { "in-role": inRole, role } } = {}) => ({
      ...base(),
      options: { getSubcommand: () => "in", getRole: (name) => picked[name], getString: () => action },
    });
    const press = (customId, by) => ({ ...base(by), customId, isButton: () => true });
    // The custom ID of a button under the question the command just asked.
    const buttonOf = (interaction, index = 0) => interaction.editReply.mock.calls.at(-1)[0].components[0].toJSON().components[index].custom_id;
    return { command, ask, press, buttonOf, modLog, guild, roles, role, inRole, everyone };
  }

  const members = () => [
    fakeMember("1", { roleIds: [OTHER_ROLE_ID] }),
    fakeMember("2", { roleIds: [OTHER_ROLE_ID], bot: true }),
    fakeMember("3"),
    fakeMember("4", { roleIds: [OTHER_ROLE_ID, ROLE_ID] }),
  ];

  it("asks first, then gives the role to every member with the other role", async () => {
    const list = members();
    const { command, ask, press, buttonOf, modLog } = setupIn({ members: list });
    const question = ask();
    expect(await command.roleIn(question)).toMatchObject({ status: "success", key: "roleInConfirmAdd", values: { count: 2 } });
    expect(question.editReply.mock.calls.at(-1)[0].content).toContain("**2** members");
    expect(list[0].roles.add).not.toHaveBeenCalled();

    const button = press(buttonOf(question));
    expect(await command.componentPrefixes["rolein:"].handle(button)).toMatchObject({ status: "success", key: "massRoleAddedDone", values: { done: 2, total: 2 } });
    expect(button.update).toHaveBeenCalledWith(expect.objectContaining({ components: [] }));
    expect(list[0].roles.add).toHaveBeenCalledWith(ROLE_ID, expect.stringContaining("Mass role add"));
    expect(list[1].roles.add).toHaveBeenCalled();
    expect(list[2].roles.add).not.toHaveBeenCalled();
    expect(list[3].roles.add).not.toHaveBeenCalled();
    expect(modLog.post).toHaveBeenCalledTimes(1);
    // The button works once.
    expect((await command.componentPrefixes["rolein:"].handle(press(button.customId))).key).toBe("cleanupExpired");
  });

  it("takes the role away with action remove", async () => {
    const list = members();
    const { command, ask, press, buttonOf } = setupIn({ members: list });
    const question = ask({ action: "remove" });
    expect(await command.roleIn(question)).toMatchObject({ key: "roleInConfirmRemove", values: { count: 1 } });
    expect((await command.componentPrefixes["rolein:"].handle(press(buttonOf(question)))).key).toBe("massRoleRemovedDone");
    expect(list[3].roles.remove).toHaveBeenCalledWith(ROLE_ID, expect.stringContaining("Mass role remove"));
    expect(list[0].roles.remove).not.toHaveBeenCalled();
  });

  it("changes nothing on Cancel, for someone else, or after five minutes", async () => {
    const list = members();
    let time = 1_000_000;
    const { command, ask, press, buttonOf } = setupIn({ members: list, now: () => time });
    const handle = command.componentPrefixes["rolein:"].handle;

    const cancelled = ask();
    await command.roleIn(cancelled);
    expect((await handle(press(buttonOf(cancelled, 1)))).key).toBe("cleanupCancelled");
    expect((await handle(press(buttonOf(cancelled)))).key).toBe("cleanupExpired");

    const stolen = ask();
    await command.roleIn(stolen);
    expect((await handle(press(buttonOf(stolen), "900000000000000009"))).key).toBe("cleanupExpired");

    const late = ask();
    await command.roleIn(late);
    time += 5 * 60_000 + 1;
    expect((await handle(press(buttonOf(late)))).key).toBe("cleanupExpired");
    expect(list[0].roles.add).not.toHaveBeenCalled();
  });

  it("refuses @everyone, managed or too-high roles, the same role twice, and powerful roles", async () => {
    const list = members();
    const { command, ask, role, inRole, everyone } = setupIn({ members: list });
    expect((await command.roleIn(ask({ picked: { "in-role": everyone, role } }))).key).toBe("roleInEveryone");
    expect((await command.roleIn(ask({ picked: { "in-role": inRole, role: everyone } }))).key).toBe("roleEveryone");
    expect((await command.roleIn(ask({ picked: { "in-role": role, role: inRole } }))).key).toBe("roleManaged");
    expect((await command.roleIn(ask({ picked: { "in-role": inRole, role: { ...role, position: 20 } } }))).key).toBe("roleAboveYou");
    expect((await command.roleIn(ask({ picked: { "in-role": inRole, role: { ...role, position: 60 } } }))).key).toBe("roleAboveYou");
    expect((await command.roleIn(ask({ picked: { "in-role": role, role } }))).key).toBe("roleTwoDifferent");

    const risky = setupIn({ members: list, rolePermissions: [PermissionFlagsBits.KickMembers] });
    expect((await risky.command.roleIn(risky.ask())).key).toBe("massRoleTooPowerful");
    const owner = setupIn({ members: list, rolePermissions: [PermissionFlagsBits.Administrator], userId: OWNER_ID });
    expect((await owner.command.roleIn(owner.ask())).key).toBe("massRoleTooPowerful");
    // Taking a powerful role away is fine.
    expect((await owner.command.roleIn(owner.ask({ action: "remove" }))).key).toBe("roleInConfirmRemove");
    const noPermission = setupIn({ members: list, permissions: [] });
    expect((await noPermission.command.roleIn(noPermission.ask())).key).toBe("modNoPermission");
    const nobody = setupIn({ members: [fakeMember("3")] });
    expect((await nobody.command.roleIn(nobody.ask())).key).toBe("massRoleNobody");
  });

  it("checks again on Confirm: a deleted role, or a job that started meanwhile", async () => {
    const list = members();
    const { command, ask, press, buttonOf, roles } = setupIn({ members: list });
    const handle = command.componentPrefixes["rolein:"].handle;

    let release;
    list[0].roles.add = vi.fn(() => new Promise((resolve) => (release = resolve)));
    const first = ask();
    const second = ask();
    await command.roleIn(first);
    await command.roleIn(second);
    const running = handle(press(buttonOf(first)));
    await vi.waitFor(() => expect(list[0].roles.add).toHaveBeenCalled());
    expect((await handle(press(buttonOf(second)))).key).toBe("massRoleBusy");
    expect((await command.roleIn(ask())).key).toBe("massRoleBusy");
    release();
    expect((await running).key).toBe("massRoleAddedDone");

    const gone = ask({ action: "remove" });
    await command.roleIn(gone);
    roles.delete(ROLE_ID);
    expect((await handle(press(buttonOf(gone)))).key).toBe("roleInRoleGone");
  });
});
