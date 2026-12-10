// Custom commands with limits (roles, channels) and buttons (community/tags.js).
import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { createTagCommands } from "../src/commands/tags.js";
import { cleanTagExtras, MAX_TAG_BUTTONS, TAG_BUTTON_PREFIX, tagAllowed, tagComponents } from "../src/community/tags.js";
import { translate } from "../src/i18n/i18n.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";

const GUILD_ID = "900000000000000001";
const USER_ID = "300000000000000020";
const VIP = "700000000000000010";
const NEWS = "700000000000000011";
const MODS = "700000000000000012";
const BOT_ROLE = "700000000000000099";
const CHAT = "800000000000000001";
const HELP = "800000000000000002";

const fails = () => {
  const problems = [];
  return { problems, problem: (text) => problems.push(text) };
};

describe("a custom command's extras", () => {
  it("keeps only the parts in use, tidied", () => {
    expect(cleanTagExtras({ name: "faq", content: "x" })).toEqual({});
    expect(cleanTagExtras({ name: "faq", roleIds: [], channelIds: [], buttons: [] })).toEqual({});
    expect(
      cleanTagExtras({
        name: "faq",
        roleIds: [VIP, VIP],
        channelIds: [HELP],
        buttons: [
          { label: "  Our   site ", kind: "link", value: " https://example.com/a " },
          { label: "Get news", kind: "role", value: NEWS },
          { label: "Rules", kind: "tag", value: "Server Rules" },
        ],
      }),
    ).toEqual({
      roleIds: [VIP],
      channelIds: [HELP],
      buttons: [
        { label: "Our site", kind: "link", value: "https://example.com/a" },
        { label: "Get news", kind: "role", value: NEWS },
        { label: "Rules", kind: "tag", value: "server-rules" },
      ],
    });
  });

  it.each([
    ["a role that isn't the server's", { roleIds: ["1"] }, { roleOk: () => false }],
    ["a channel that isn't the server's", { channelIds: ["1"] }, { channelOk: () => false }],
    ["too many buttons", { buttons: Array.from({ length: MAX_TAG_BUTTONS + 1 }, (_, n) => ({ label: `b${n}`, kind: "link", value: "https://example.com" })) }, {}],
    ["a button with no label", { buttons: [{ label: " ", kind: "link", value: "https://example.com" }] }, {}],
    ["an unknown action", { buttons: [{ label: "x", kind: "ban", value: "1" }] }, {}],
    ["a link that isn't https", { buttons: [{ label: "x", kind: "link", value: "http://example.com" }] }, {}],
    ["a link that is a script", { buttons: [{ label: "x", kind: "link", value: "javascript:alert(1)" }] }, {}],
    ["a role with moderator permissions", { buttons: [{ label: "x", kind: "role", value: MODS }] }, { grantable: (id) => id !== MODS }],
    ["a button that opens itself", { buttons: [{ label: "x", kind: "tag", value: "faq" }] }, {}],
    ["a button for a command that doesn't exist", { buttons: [{ label: "x", kind: "tag", value: "nope" }] }, { tagExists: () => false }],
    ["two buttons for the same role", { buttons: [{ label: "a", kind: "role", value: NEWS }, { label: "b", kind: "role", value: NEWS }] }, {}],
  ])("refuses %s", (_what, extras, checks) => {
    const { problems, problem } = fails();
    cleanTagExtras({ name: "faq", ...extras }, { problem, ...checks });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('"faq"');
  });

  it("says who may post a command, and where", () => {
    const tag = { name: "vip", content: "x", roleIds: [VIP], channelIds: [HELP] };
    expect(tagAllowed({ name: "open", content: "x" })).toEqual({ ok: true });
    expect(tagAllowed(tag, { roleIds: [NEWS], channelIds: [HELP] })).toEqual({ ok: false, reason: "role" });
    expect(tagAllowed(tag, { roleIds: [VIP], channelIds: [CHAT] })).toEqual({ ok: false, reason: "channel" });
    // A thread counts as its parent channel.
    expect(tagAllowed(tag, { roleIds: [VIP], channelIds: ["800000000000000077", HELP] })).toEqual({ ok: true });
  });

  it("builds one row of buttons", () => {
    expect(tagComponents({ name: "a", content: "x" })).toEqual([]);
    const [row] = tagComponents({
      buttons: [
        { label: "Site", kind: "link", value: "https://example.com" },
        { label: "News", kind: "role", value: NEWS },
        { label: "Rules", kind: "tag", value: "rules" },
      ],
    });
    expect(row.components).toEqual([
      { type: 2, style: 5, label: "Site", url: "https://example.com" },
      { type: 2, style: 1, label: "News", custom_id: `tagbtn:r:${NEWS}` },
      { type: 2, style: 2, label: "Rules", custom_id: "tagbtn:t:rules" },
    ]);
  });
});

function setup(tags) {
  const guildSettings = new GuildSettings();
  guildSettings.set(GUILD_ID, Setting.TAGS, tags);
  const [tag, manage] = createTagCommands({ guildSettings, now: () => 1_000_000 });
  const roles = new Map([
    [VIP, { id: VIP, position: 2, managed: false, permissions: { has: () => false, bitfield: 0n } }],
    [NEWS, { id: NEWS, position: 3, managed: false, permissions: { has: () => false, bitfield: 0n } }],
    [MODS, { id: MODS, position: 4, managed: false, permissions: { has: (bit) => bit === PermissionFlagsBits.BanMembers, bitfield: PermissionFlagsBits.BanMembers } }],
  ]);
  const me = { roles: { highest: { position: 10 } }, permissions: { has: () => true } };
  const guild = { id: GUILD_ID, ownerId: "1", roles: { cache: roles }, members: { me } };
  const interaction = ({ name, customId, memberRoles = [], channelId = CHAT, parentId = null, staff = false } = {}) => {
    const held = new Map(memberRoles.map((id) => [id, roles.get(id) ?? { id }]));
    return {
      locale: "en-US",
      guildId: GUILD_ID,
      guild,
      channelId,
      channel: { isThread: () => parentId !== null, parentId },
      user: { id: USER_ID },
      customId,
      member: {
        roles: {
          cache: held,
          add: vi.fn(async (id) => held.set(id, roles.get(id))),
          remove: vi.fn(async (id) => held.delete(id)),
        },
      },
      inCachedGuild: () => true,
      memberPermissions: { has: (bit) => staff && bit === PermissionFlagsBits.ManageMessages },
      options: { getString: () => name, getUser: () => null },
      fields: { getTextInputValue: () => "New text" },
      reply: vi.fn(async () => {}),
      showModal: vi.fn(async () => {}),
    };
  };
  return { guildSettings, tag, manage, interaction, press: tag.componentPrefixes[TAG_BUTTON_PREFIX].handle, roles, me };
}

const said = (interaction) => interaction.reply.mock.calls[0][0];

describe("/tag with limits and buttons", () => {
  const tags = [
    { name: "news", content: "Want pings?", buttons: [{ label: "Get news", kind: "role", value: NEWS }, { label: "Rules", kind: "tag", value: "rules" }] },
    { name: "rules", content: "Be kind." },
    { name: "vip", content: "VIP lounge info", roleIds: [VIP], channelIds: [HELP] },
  ];

  it("refuses members without the role or in the wrong channel, but not staff", async () => {
    const t = setup(tags);
    const noRole = t.interaction({ name: "vip", channelId: HELP });
    expect((await t.tag.execute(noRole)).status).toBe("refused");
    expect(said(noRole)).toMatchObject({ content: translate("en", "tagNotForYou"), flags: MessageFlags.Ephemeral });

    const wrongChannel = t.interaction({ name: "vip", memberRoles: [VIP] });
    await t.tag.execute(wrongChannel);
    expect(said(wrongChannel).content).toBe(translate("en", "tagNotHere"));

    const inThread = t.interaction({ name: "vip", memberRoles: [VIP], channelId: "800000000000000077", parentId: HELP });
    expect((await t.tag.execute(inThread)).status).toBe("success");

    // Staff can post it anywhere (a fresh setup: /tag has a short cooldown per member).
    const again = setup(tags);
    expect((await again.tag.execute(again.interaction({ name: "vip", staff: true }))).status).toBe("success");
  });

  it("posts the command with its buttons", async () => {
    const t = setup(tags);
    const posted = t.interaction({ name: "news" });
    await t.tag.execute(posted);
    expect(said(posted).components[0].components.map((button) => button.custom_id)).toEqual([`tagbtn:r:${NEWS}`, "tagbtn:t:rules"]);
    const plain = t.interaction({ name: "rules" });
    await t.tag.execute(plain);
    expect(said(plain).components).toBeUndefined();
  });

  it("gives the role on a press and takes it back on the next", async () => {
    const t = setup(tags);
    const first = t.interaction({ customId: `tagbtn:r:${NEWS}` });
    expect((await t.press(first)).status).toBe("success");
    expect(first.member.roles.add).toHaveBeenCalledWith(NEWS, expect.any(String));
    expect(said(first)).toMatchObject({ content: translate("en", "tagRoleGiven", { role: `<@&${NEWS}>` }), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

    const second = t.interaction({ customId: `tagbtn:r:${NEWS}`, memberRoles: [NEWS] });
    await t.press(second);
    expect(second.member.roles.remove).toHaveBeenCalledWith(NEWS, expect.any(String));
    expect(said(second).content).toBe(translate("en", "tagRoleRemoved", { role: `<@&${NEWS}>` }));
  });

  it("never gives a role that isn't on a command's button, or a dangerous one", async () => {
    const t = setup([...tags, { name: "bad", content: "x", buttons: [{ label: "Mod me", kind: "role", value: MODS }] }]);
    // A made-up button for a role no command offers.
    const forged = t.interaction({ customId: `tagbtn:r:${VIP}` });
    expect((await t.press(forged)).status).toBe("refused");
    expect(forged.member.roles.add).not.toHaveBeenCalled();
    expect(said(forged).content).toBe(translate("en", "tagButtonGone"));
    // Saved somehow, or the role gained moderator permissions since: still refused.
    const dangerous = t.interaction({ customId: `tagbtn:r:${MODS}` });
    expect((await t.press(dangerous)).status).toBe("failed");
    expect(dangerous.member.roles.add).not.toHaveBeenCalled();
    // A role above the bot.
    t.me.roles.highest.position = 1;
    const above = t.interaction({ customId: `tagbtn:r:${NEWS}` });
    expect((await t.press(above)).status).toBe("failed");
    expect(above.member.roles.add).not.toHaveBeenCalled();
    // A managed (bot) role offered by mistake.
    expect((await t.press(t.interaction({ customId: `tagbtn:r:${BOT_ROLE}` }))).status).toBe("refused");
  });

  it("shows another command privately, respecting its roles", async () => {
    const t = setup([...tags, { name: "menu", content: "Pick", buttons: [{ label: "VIP", kind: "tag", value: "vip" }] }]);
    const rules = t.interaction({ customId: "tagbtn:t:rules" });
    expect((await t.press(rules)).status).toBe("success");
    expect(said(rules)).toMatchObject({ content: "Be kind.", flags: MessageFlags.Ephemeral });
    const vip = t.interaction({ customId: "tagbtn:t:vip" });
    expect((await t.press(vip)).status).toBe("refused");
    const gone = t.interaction({ customId: "tagbtn:t:deleted" });
    expect((await t.press(gone)).status).toBe("refused");
  });

  it("keeps the buttons when the text is edited in Discord", async () => {
    const t = setup(tags);
    const form = t.manage.componentPrefixes["tagform:"].handle;
    await form(t.interaction({ customId: "tagform:edit:news", staff: true }));
    const saved = t.guildSettings.get(GUILD_ID, Setting.TAGS).find((tag) => tag.name === "news");
    expect(saved.content).toBe("New text");
    expect(saved.buttons).toEqual(tags[0].buttons);
  });
});

describe("custom command role buttons and permissions", () => {
  it("needs Manage Roles only when a saved button gives a role", async () => {
    const { featureNeeds } = await import("../src/permissions/featureNeeds.js");
    const link = { name: "site", content: "x", buttons: [{ label: "Open", kind: "link", value: "https://example.com" }] };
    const role = { name: "news", content: "x", buttons: [{ label: "News", kind: "role", value: "700000000000000003" }] };
    expect(featureNeeds({ [Setting.TAGS]: [link] }).filter((need) => need.feature === "tags")).toEqual([]);
    const needs = featureNeeds({ [Setting.TAGS]: [link, role] }).filter((need) => need.feature === "tags");
    expect(needs).toHaveLength(1);
    expect(needs[0].permissions).toEqual(["ManageRoles"]);
  });
});
