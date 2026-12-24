import { ComponentType, PermissionFlagsBits as P, PermissionsBitField } from "discord.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createModerateMenus, MODERATE_CHOICES, MODERATE_FORM_PREFIX, moderateForm } from "../src/commands/moderateMenus.js";
import { Status } from "../src/logs/actionLog.js";
import { resetFormFallback } from "../src/messages/forms.js";
import { CaseAction, CaseStore } from "../src/moderation/caseStore.js";
import { createModerationService } from "../src/moderation/moderationService.js";
import { MOD_ROLE_COMMANDS } from "../src/permissions/commandRules.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { fakeLogger } from "./helpers/fakes.js";
import { BOT_ID, GUILD_ID, MOD_ID, OWNER_ID, TARGET_ID, fakeGuild, fakeMember, fakeUser } from "./helpers/moderationFakes.js";

const CHANNEL_ID = "500000000000000001";
const MESSAGE_ID = "600000000000000001";
const HELPER_ROLE = "700000000000000002";
const EVERYTHING = [P.ModerateMembers, P.KickMembers, P.BanMembers, P.ManageMessages];
const HOUR = 60 * 60 * 1000;

describe("the Moderate form", () => {
  const build = (options = {}) => moderateForm({ customId: "modform:u:1", language: "en", userName: "kaz", choices: MODERATE_CHOICES, ...options }).toJSON();

  it("lists the actions as a radio group, with a reason and the boxes under Also", () => {
    const form = build({ extras: [{ value: "deleteMessage", labelKey: "modFormDeleteMessage" }, { value: "deleteRecent", labelKey: "modFormDeleteRecent" }] });
    expect(form).toMatchObject({ custom_id: "modform:u:1", title: "Moderate kaz" });
    expect(form.components.map((part) => [part.label, part.component.type, part.component.custom_id])).toEqual([
      ["What to do", ComponentType.RadioGroup, "action"],
      ["Reason", ComponentType.TextInput, "reason"],
      ["Also", ComponentType.CheckboxGroup, "extras"],
    ]);
    expect(form.components[0].component.required).toBe(true);
    expect(form.components[0].component.options.map((option) => [option.label, option.value])).toEqual([
      ["Warn", "warn"],
      ["Time out for 10 minutes", "timeout:10m"],
      ["Time out for 1 hour", "timeout:1h"],
      ["Time out for 1 day", "timeout:1d"],
      ["Time out for 1 week", "timeout:7d"],
      ["Kick", "kick"],
      ["Ban", "ban"],
      ["Add a note", "note"],
    ]);
    expect(form.components[0].component.options.at(-1).description).toBe("Only staff see it. The member isn't told.");
    expect(form.components[1]).toMatchObject({ description: "Goes on the case and, unless it is a note, to the member.", component: { required: true, max_length: 512, style: 2 } });
    expect(form.components[2].component).toMatchObject({ required: false, min_values: 0, max_values: 2 });
    expect(form.components[2].component.options.map((option) => option.label)).toEqual(["Delete this message", "If banning: delete their messages from the last day"]);
  });

  it("uses menus when Discord turns the newer fields down, or when there is only one thing to pick", () => {
    const plain = build({ plain: true, extras: [{ value: "deleteMessage", labelKey: "modFormDeleteMessage" }] });
    expect(plain.components.map((part) => part.component.type)).toEqual([ComponentType.StringSelect, ComponentType.TextInput, ComponentType.StringSelect]);
    expect(plain.components[0].component).toMatchObject({ required: true, min_values: 1, max_values: 1 });
    expect(plain.components[2].component).toMatchObject({ required: false, min_values: 0, max_values: 1 });
    const single = build({ choices: MODERATE_CHOICES.filter((choice) => choice.value === "note") });
    expect(single.components.map((part) => part.component.type)).toEqual([ComponentType.StringSelect, ComponentType.TextInput]);
    // A long name still fits Discord's 45 characters for a title.
    expect(build({ userName: "x".repeat(60) }).title).toHaveLength(45);
  });

  it("is in every language", () => {
    for (const language of ["es", "de", "fr", "pt", "it", "ar"]) {
      const form = moderateForm({ customId: "x", language, userName: "kaz", choices: MODERATE_CHOICES, extras: [{ value: "deleteRecent", labelKey: "modFormDeleteRecent" }] }).toJSON();
      expect(form.components[0].component.options.map((option) => option.label)).not.toContain("Warn");
      expect(form.title).toContain("kaz");
    }
  });
});

describe("Moderate member and Moderate message", () => {
  let store;
  let guildSettings;
  let apps;
  let guild;
  let members;
  let moderator;
  let target;

  beforeEach(() => {
    resetFormFallback();
    store = new CaseStore();
    guildSettings = new GuildSettings();
    const moderation = createModerationService({ store, logger: fakeLogger() });
    apps = new Map(createModerateMenus({ guildSettings, moderation, logger: fakeLogger() }).map((command) => [command.name, command]));
    guild = fakeGuild();
    moderator = fakeMember(MOD_ID, { position: 10 });
    target = fakeMember(TARGET_ID, { position: 1, tag: "kaz" });
    members = new Map([[MOD_ID, moderator], [TARGET_ID, target]]);
    guild.members.cache = members;
    guild.members.fetch = vi.fn(async (id) => members.get(id) ?? Promise.reject(Object.assign(new Error("Unknown Member"), { code: 10007 })));
  });

  afterEach(() => {
    store.close();
    resetFormFallback();
  });

  function base({ permissions = EVERYTHING, by = moderator, ...rest } = {}) {
    const interaction = {
      locale: "en-US",
      guildId: GUILD_ID,
      guild,
      user: by.user,
      member: by,
      deferred: false,
      replied: false,
      inCachedGuild: () => true,
      memberPermissions: new PermissionsBitField(permissions),
      client: { users: { fetch: vi.fn(async (id) => fakeUser(id)) } },
      showModal: vi.fn(async () => {}),
      reply: vi.fn(async () => {
        interaction.replied = true;
      }),
      deferReply: vi.fn(async () => {
        interaction.deferred = true;
      }),
      editReply: vi.fn(async () => {}),
      ...rest,
    };
    return interaction;
  }
  const onMember = (options = {}) => base({ targetUser: (options.targetMember ?? target).user, targetMember: target, ...options });
  const formOf = (interaction) => interaction.showModal.mock.calls[0][0].toJSON();
  const offered = (interaction) => formOf(interaction).components[0].component.options.map((option) => option.value);
  const submit = (customId, fields, options = {}) =>
    base({ customId, fields: { fields: new Map(Object.entries(fields)), getTextInputValue: (id) => fields[id]?.value ?? "" }, ...options });
  const send = (interaction) => apps.get("Moderate member").componentPrefixes[MODERATE_FORM_PREFIX].handle(interaction);
  const said = (interaction) => interaction.editReply.mock.calls.at(-1)[0].content;

  it("registers both apps for moderators, in servers only, and lets the mod role use them", () => {
    expect([...apps.values()].map((command) => [command.name, command.data.type, command.data.default_member_permissions, command.data.contexts])).toEqual([
      ["Moderate member", 2, String(P.ModerateMembers), [0]],
      ["Moderate message", 3, String(P.ModerateMembers), [0]],
    ]);
    expect(apps.get("Moderate member").data.name_localizations.de).toBe("Mitglied moderieren");
    expect(MOD_ROLE_COMMANDS.has("Moderate member") && MOD_ROLE_COMMANDS.has("Moderate message")).toBe(true);
  });

  it("opens the form with only what this moderator may do to this member", async () => {
    const all = onMember();
    expect(await apps.get("Moderate member").execute(all)).toBeUndefined();
    expect(formOf(all)).toMatchObject({ custom_id: `${MODERATE_FORM_PREFIX}u:${TARGET_ID}`, title: "Moderate kaz" });
    expect(offered(all)).toEqual(MODERATE_CHOICES.map((choice) => choice.value));
    // A ban can clear recent messages, so its box is there.
    expect(formOf(all).components[2].component.options.map((option) => option.value)).toEqual(["deleteRecent"]);

    // Timeout Members alone: no kick, no ban, and no box about bans.
    const helper = onMember({ permissions: [P.ModerateMembers] });
    await apps.get("Moderate member").execute(helper);
    expect(offered(helper)).toEqual(["warn", "timeout:10m", "timeout:1h", "timeout:1d", "timeout:7d", "note"]);
    expect(formOf(helper).components).toHaveLength(2);

    // The mod role counts for everything, as it does for the slash commands.
    await guildSettings.set(GUILD_ID, Setting.MOD_ROLES, [HELPER_ROLE]);
    const byRole = onMember({ permissions: [], by: fakeMember(MOD_ID, { position: 10, roleIds: [HELPER_ROLE] }) });
    await apps.get("Moderate member").execute(byRole);
    expect(offered(byRole)).toEqual(MODERATE_CHOICES.map((choice) => choice.value));

    // Discord never lets anyone time out an administrator.
    target = fakeMember(TARGET_ID, { position: 1, permissions: [P.Administrator] });
    const admin = onMember();
    await apps.get("Moderate member").execute(admin);
    expect(offered(admin)).toEqual(["warn", "kick", "ban", "note"]);

    // Someone who left can only be banned or noted.
    const left = base({ targetUser: fakeUser(TARGET_ID), targetMember: null });
    await apps.get("Moderate member").execute(left);
    expect(offered(left)).toEqual(["ban", "note"]);
  });

  it("says at once when nothing can be done, without opening the form", async () => {
    const refused = async (interaction) => {
      const outcome = await apps.get("Moderate member").execute(interaction);
      expect(interaction.showModal).not.toHaveBeenCalled();
      expect(interaction.reply.mock.calls[0][0].flags).toBe(64);
      return outcome;
    };
    expect(await refused(base({ targetUser: moderator.user, targetMember: moderator }))).toMatchObject({ status: Status.REFUSED, key: "modSelf" });
    const bot = guild.members.me;
    expect(await refused(base({ targetUser: bot.user, targetMember: bot }))).toMatchObject({ key: "modBot" });
    const owner = fakeMember(OWNER_ID, { position: 100 });
    expect(await refused(base({ targetUser: owner.user, targetMember: owner }))).toMatchObject({ key: "modOwner" });
    const senior = fakeMember("300000000000000030", { position: 20 });
    expect(await refused(base({ targetUser: senior.user, targetMember: senior }))).toMatchObject({ key: "modTargetHigher" });
    expect(await refused(onMember({ permissions: [] }))).toMatchObject({ key: "modNoPermission" });
    expect(await refused({ ...onMember(), inCachedGuild: () => false })).toMatchObject({ key: "guildOnly" });
  });

  it("follows the server's rules for the command behind each choice", async () => {
    await guildSettings.set(GUILD_ID, Setting.COMMAND_RULES, { ban: { disabled: true }, kick: { roleIds: [HELPER_ROLE] }, warn: { blockedRoleIds: [HELPER_ROLE] } });
    // /ban is off for everyone here: neither Ban nor its box is offered.
    const all = onMember();
    await apps.get("Moderate member").execute(all);
    expect(offered(all)).not.toContain("ban");
    expect(formOf(all).components).toHaveLength(2);
    // A role given /kick may kick from the form too, and a role blocked from /warn can't warn.
    const helper = onMember({ permissions: [P.ModerateMembers], by: fakeMember(MOD_ID, { position: 10, roleIds: [HELPER_ROLE] }) });
    await apps.get("Moderate member").execute(helper);
    expect(offered(helper)).toEqual(["timeout:10m", "timeout:1h", "timeout:1d", "timeout:7d", "kick", "note"]);
    // And the kick goes through for them when the form is sent.
    const sent = submit(`${MODERATE_FORM_PREFIX}u:${TARGET_ID}`, { action: { value: "kick" }, reason: { value: "spam" } }, { permissions: [P.ModerateMembers], by: fakeMember(MOD_ID, { position: 10, roleIds: [HELPER_ROLE] }) });
    expect(await send(sent)).toMatchObject({ status: Status.SUCCESS, key: "modKicked" });
    expect(target.kick).toHaveBeenCalledTimes(1);
    // A ban sent anyway (an old form) is refused, even for someone with Ban Members: the server switched /ban off.
    const banned = submit(`${MODERATE_FORM_PREFIX}u:${TARGET_ID}`, { action: { value: "ban" }, reason: { value: "spam" } });
    expect(await send(banned)).toMatchObject({ status: Status.REFUSED, key: "commandRuleDisabled" });
    expect(said(banned)).toBe("`/ban` is turned off in this server.");
    // So is a warning from a role the server blocked from /warn.
    const blocked = submit(`${MODERATE_FORM_PREFIX}u:${TARGET_ID}`, { action: { value: "warn" }, reason: { value: "spam" } }, { by: fakeMember(MOD_ID, { position: 10, roleIds: [HELPER_ROLE] }) });
    expect(await send(blocked)).toMatchObject({ status: Status.REFUSED, key: "commandRuleBlocked" });
    // And an action their permissions don't cover.
    const beyond = submit(`${MODERATE_FORM_PREFIX}u:${TARGET_ID}`, { action: { value: "timeout:1h" }, reason: { value: "spam" } }, { permissions: [P.KickMembers] });
    expect(await send(beyond)).toMatchObject({ status: Status.REFUSED, key: "commandNoPermission" });
    expect(said(beyond)).toContain("You can't use `/timeout` here.");
    expect(guild.members.ban).not.toHaveBeenCalled();
    expect(target.timeout).not.toHaveBeenCalled();
    expect(store.getCase(GUILD_ID, 2)).toBeUndefined();
  });

  it("carries out what the form says, with a case and the same answer as the slash command", async () => {
    const timeout = submit(`${MODERATE_FORM_PREFIX}u:${TARGET_ID}`, { action: { value: "timeout:1h" }, reason: { value: "  flooding the chat  " } });
    expect(await send(timeout)).toMatchObject({ status: Status.SUCCESS, key: "modTimedOut" });
    expect(timeout.deferReply.mock.calls[0][0].flags).toBe(64);
    expect(target.timeout.mock.calls[0][0]).toBe(HOUR);
    expect(said(timeout)).toContain("Case #1");
    expect(store.getCase(GUILD_ID, 1)).toMatchObject({ action: CaseAction.TIMEOUT, userId: TARGET_ID, moderatorId: MOD_ID, reason: "flooding the chat" });

    // The plain layout answers with a menu's values.
    const warn = submit(`${MODERATE_FORM_PREFIX}u:${TARGET_ID}`, { action: { values: ["warn"] }, reason: { value: "be kind" } });
    expect(await send(warn)).toMatchObject({ key: "modWarned" });
    expect(store.getCase(GUILD_ID, 2)).toMatchObject({ action: CaseAction.WARN, reason: "be kind" });

    // A ban is for good, and clears a day of messages only when its box is ticked.
    const ban = submit(`${MODERATE_FORM_PREFIX}u:${TARGET_ID}`, { action: { value: "ban" }, reason: { value: "raid" }, extras: { values: ["deleteRecent"] } });
    expect(await send(ban)).toMatchObject({ key: "modBanned" });
    expect(guild.members.ban.mock.calls[0]).toEqual([TARGET_ID, expect.objectContaining({ deleteMessageSeconds: 24 * 60 * 60 })]);
    expect(store.getCase(GUILD_ID, 3).action).toBe(CaseAction.BAN);
    expect(store.getCase(GUILD_ID, 3).expiresAt ?? null).toBeNull();

    // Someone who isn't in the server: a note still works, a warning doesn't.
    members.delete(TARGET_ID);
    const note = submit(`${MODERATE_FORM_PREFIX}u:${TARGET_ID}`, { action: { value: "note" }, reason: { value: "left before we could talk" } });
    expect(await send(note)).toMatchObject({ key: "modNoted" });
    const late = submit(`${MODERATE_FORM_PREFIX}u:${TARGET_ID}`, { action: { value: "warn" }, reason: { value: "x" } });
    expect(await send(late)).toMatchObject({ status: Status.REFUSED, key: "modMemberNotFound" });
  });

  it("refuses a form it can't read", async () => {
    const nothing = submit(`${MODERATE_FORM_PREFIX}u:${TARGET_ID}`, { reason: { value: "x" } });
    expect(await send(nothing)).toMatchObject({ status: Status.REFUSED, key: "modFormNothingPicked" });
    const unknown = submit(`${MODERATE_FORM_PREFIX}u:${TARGET_ID}`, { action: { value: "obliterate" }, reason: { value: "x" } });
    expect(await send(unknown)).toMatchObject({ key: "modFormNothingPicked" });
    const noTarget = submit(`${MODERATE_FORM_PREFIX}u:nobody`, { action: { value: "warn" }, reason: { value: "x" } });
    expect(await send(noTarget)).toMatchObject({ key: "modFormNothingPicked" });
    expect(store.getCase(GUILD_ID, 1)).toBeUndefined();
  });

  it("moderates a message's author, and deletes the message when asked", async () => {
    const message = { id: MESSAGE_ID, channelId: CHANNEL_ID, author: target.user, member: target, system: false, webhookId: null, delete: vi.fn(async () => {}) };
    guild.channels.cache.set(CHANNEL_ID, { id: CHANNEL_ID, messages: { fetch: vi.fn(async (id) => (id === MESSAGE_ID ? message : Promise.reject(new Error("Unknown Message")))) } });
    const opened = base({ targetMessage: message });
    expect(await apps.get("Moderate message").execute(opened)).toBeUndefined();
    const form = formOf(opened);
    expect(form.custom_id).toBe(`${MODERATE_FORM_PREFIX}m:${CHANNEL_ID}:${MESSAGE_ID}:${TARGET_ID}`);
    expect(form.custom_id.length).toBeLessThanOrEqual(100);
    expect(form.components[2].component.options.map((option) => option.value)).toEqual(["deleteMessage", "deleteRecent"]);

    const sent = submit(form.custom_id, { action: { value: "warn" }, reason: { value: "no slurs" }, extras: { values: ["deleteMessage"] } });
    expect(await send(sent)).toMatchObject({ status: Status.SUCCESS, key: "modWarned" });
    expect(message.delete).toHaveBeenCalledTimes(1);
    expect(said(sent)).toContain("Case #1");
    expect(said(sent)).toContain("The message was deleted.");

    // Without the box the message stays.
    const kept = submit(form.custom_id, { action: { value: "warn" }, reason: { value: "again" } });
    await send(kept);
    expect(message.delete).toHaveBeenCalledTimes(1);
    // Deleting needs Manage Messages; the warning still counts.
    const helper = submit(form.custom_id, { action: { value: "warn" }, reason: { value: "third" }, extras: { values: ["deleteMessage"] } }, { permissions: [P.ModerateMembers] });
    expect(await send(helper)).toMatchObject({ key: "modWarned" });
    expect(said(helper)).toContain("The message was left alone");
    expect(message.delete).toHaveBeenCalledTimes(1);
    // A message that is gone by then.
    const gone = submit(`${MODERATE_FORM_PREFIX}m:${CHANNEL_ID}:600000000000000009:${TARGET_ID}`, { action: { value: "warn" }, reason: { value: "fourth" }, extras: { values: ["deleteMessage"] } });
    await send(gone);
    expect(said(gone)).toContain("The message couldn't be deleted.");

    // An author the bot hasn't seen lately is looked up; one who left can only be banned or noted.
    members.delete(TARGET_ID);
    const stale = base({ targetMessage: { ...message, member: null } });
    members.set(TARGET_ID, target);
    guild.members.cache = new Map();
    await apps.get("Moderate message").execute(stale);
    expect(guild.members.fetch).toHaveBeenCalledWith(TARGET_ID);
    expect(offered(stale)).toContain("warn");
    members.delete(TARGET_ID);
    const left = base({ targetMessage: { ...message, member: null } });
    await apps.get("Moderate message").execute(left);
    expect(offered(left)).toEqual(["ban", "note"]);

    // Messages nobody wrote: system notices and webhooks.
    for (const odd of [{ ...message, system: true }, { ...message, webhookId: "800000000000000001" }]) {
      const refused = base({ targetMessage: odd });
      expect(await apps.get("Moderate message").execute(refused)).toMatchObject({ key: "modFormNoAuthor" });
      expect(refused.showModal).not.toHaveBeenCalled();
    }
  });

  it("opens with menus when Discord turns the radio group down", async () => {
    const interaction = onMember();
    interaction.showModal = vi.fn(async (modal) => {
      if (modal.toJSON().components.some((part) => part.component.type === ComponentType.RadioGroup)) {
        throw Object.assign(new Error("Invalid Form Body"), { code: 50035 });
      }
    });
    await apps.get("Moderate member").execute(interaction);
    expect(interaction.showModal).toHaveBeenCalledTimes(2);
    expect(interaction.showModal.mock.calls[1][0].toJSON().components.map((part) => part.component.type)).toEqual([ComponentType.StringSelect, ComponentType.TextInput, ComponentType.StringSelect]);
  });

  it("never acts on the bot or the moderator through an old form", async () => {
    const self = submit(`${MODERATE_FORM_PREFIX}u:${MOD_ID}`, { action: { value: "ban" }, reason: { value: "x" } });
    expect(await send(self)).toMatchObject({ status: Status.REFUSED, key: "modSelf" });
    members.set(BOT_ID, guild.members.me);
    const bot = submit(`${MODERATE_FORM_PREFIX}u:${BOT_ID}`, { action: { value: "kick" }, reason: { value: "x" } });
    expect(await send(bot)).toMatchObject({ status: Status.REFUSED, key: "modBot" });
    expect(guild.members.ban).not.toHaveBeenCalled();
  });
});
