import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { createAppealButtons } from "../src/appeals/appealButtons.js";
import {
  appealButtonId,
  appealComponents,
  appealEmbed,
  appealFormId,
  canDecideAppeals,
  decideAppeal,
  parseAppealId,
} from "../src/appeals/appealMessage.js";
import { AppealStatus, AppealStore } from "../src/appeals/appealStore.js";
import { Setting } from "../src/settings/guildSettings.js";

const GUILD_ID = "900000000000000001";
const USER_ID = "300000000000000001";
const MOD_ID = "300000000000000002";
const ROLE_ID = "700000000000000001";
const CHANNEL_ID = "800000000000000001";
const MESSAGE_ID = "610000000000000001";
const DASHBOARD = "https://dash.example";

function newAppeal(store = new AppealStore()) {
  store.add({ guildId: GUILD_ID, userId: USER_ID, userTag: "forrest", banReason: "spam", answers: [{ question: "Why?", answer: "Sorry" }], createdAt: 1 });
  store.setMessage(GUILD_ID, 1, CHANNEL_ID, MESSAGE_ID);
  return store;
}

describe("appeal message", () => {
  it("reads button and form IDs", () => {
    expect(parseAppealId(appealButtonId(4, "accept"))).toEqual({ number: 4, decision: "accept" });
    expect(parseAppealId(appealFormId(12, "deny"))).toEqual({ number: 12, decision: "deny" });
    for (const id of ["appeal:0:accept", "appeal:1:maybe", "appeal:x:deny", "rp:1:2", undefined]) {
      expect(parseAppealId(id)).toBeNull();
    }
  });

  it("has Accept, Deny and a dashboard link while open, then only the link", () => {
    const appeal = newAppeal().get(GUILD_ID, 1);
    const [row] = appealComponents(appeal, { language: "en", dashboardUrl: DASHBOARD });
    expect(row.components.map((button) => button.custom_id ?? button.url)).toEqual([
      "appeal:1:accept",
      "appeal:1:deny",
      `${DASHBOARD}/g/${GUILD_ID}/appeals?appeal=1`,
    ]);
    const decided = { ...appeal, status: AppealStatus.DENIED, decidedBy: MOD_ID, decisionReason: "Not yet" };
    expect(appealComponents(decided, { language: "en", dashboardUrl: DASHBOARD })[0].components).toHaveLength(1);
    expect(appealComponents(decided, { language: "en" })).toEqual([]);
    const embed = appealEmbed(decided, "en");
    expect(embed.fields.at(-1)).toEqual({ name: "Decision", value: `⛔ Denied by <@${MOD_ID}>.\nReason: Not yet` });
    expect(embed.color).toBe(0xed4245);
  });

  it("lets server managers and picked roles decide", () => {
    const config = { roleIds: [ROLE_ID] };
    expect(canDecideAppeals({ permissions: new PermissionsBitField(PermissionFlagsBits.ManageGuild), roleIds: [], config: { roleIds: [] } })).toBe(true);
    expect(canDecideAppeals({ permissions: PermissionFlagsBits.Administrator, roleIds: [], config })).toBe(true);
    expect(canDecideAppeals({ permissions: PermissionFlagsBits.BanMembers, roleIds: [ROLE_ID], config })).toBe(true);
    expect(canDecideAppeals({ permissions: PermissionFlagsBits.BanMembers, roleIds: ["700000000000000002"], config })).toBe(false);
    expect(canDecideAppeals({ permissions: 0n, roleIds: [ROLE_ID], config: { roleIds: [] } })).toBe(false);
  });

  it("decides once, and leaves the appeal open when the ban can't be lifted", async () => {
    const appeals = newAppeal();
    const steps = { liftBan: vi.fn(async () => Promise.reject(Object.assign(new Error("Missing Permissions"), { status: 403, code: 50013 }))), recordCase: vi.fn() };
    const failed = await decideAppeal({ appeals, guildId: GUILD_ID, number: 1, decision: "accept", decidedBy: MOD_ID, ...steps });
    expect(failed.error).toBe("unban-failed");
    expect(appeals.get(GUILD_ID, 1).status).toBe("open");

    // Already unbanned: still accepted, and the case is recorded separately.
    steps.liftBan.mockRejectedValueOnce(Object.assign(new Error("Unknown Ban"), { status: 404, code: 10026 }));
    const refresh = vi.fn();
    const notify = vi.fn(async () => Promise.reject(new Error("DMs closed")));
    const done = await decideAppeal({ appeals, guildId: GUILD_ID, number: 1, decision: "accept", reason: "ok", decidedBy: MOD_ID, ...steps, notify, refresh });
    expect(done.appeal).toMatchObject({ status: "accepted", decidedBy: MOD_ID, decisionReason: "ok" });
    expect(steps.recordCase).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledWith(expect.objectContaining({ status: "accepted", messageId: MESSAGE_ID }));

    const again = await decideAppeal({ appeals, guildId: GUILD_ID, number: 1, decision: "deny", decidedBy: USER_ID, ...steps });
    expect(again).toMatchObject({ error: "already-decided", appeal: { decidedBy: MOD_ID } });
    expect(await decideAppeal({ appeals, guildId: GUILD_ID, number: 9, decision: "deny", decidedBy: MOD_ID, ...steps })).toEqual({ error: "not-found" });
  });
});

describe("appeal buttons", () => {
  function setup({ roleIds = [], permissions = 0n, appealRoles = [ROLE_ID] } = {}) {
    const appeals = newAppeal();
    const guildSettings = { get: (guildId, setting) => (setting === Setting.APPEALS ? { enabled: true, roleIds: appealRoles } : undefined) };
    const moderation = { unban: vi.fn(async () => ({ number: 7 })), recordCase: vi.fn(async () => ({ number: 7 })) };
    const dm = vi.fn(async () => ({}));
    const { componentPrefixes } = createAppealButtons({ appeals, guildSettings, moderation, forcedLanguage: undefined, dashboardUrl: DASHBOARD, logger: { warn: vi.fn() }, dm });
    const banned = { id: USER_ID, tag: "forrest" };
    const message = { id: MESSAGE_ID, edit: vi.fn(async () => ({})) };
    const interaction = (customId, extra = {}) => ({
      customId,
      locale: "en-US",
      guildId: GUILD_ID,
      guild: { id: GUILD_ID, name: "Rabble HQ", preferredLocale: "en-US", channels: { fetch: vi.fn() } },
      user: { id: MOD_ID, tag: "mod" },
      member: { roles: { cache: new Map(roleIds.map((id) => [id, {}])) } },
      memberPermissions: new PermissionsBitField(permissions),
      client: { users: { fetch: vi.fn(async () => banned) } },
      message,
      inCachedGuild: () => true,
      isFromMessage: () => true,
      reply: vi.fn(async () => ({})),
      followUp: vi.fn(async () => ({})),
      showModal: vi.fn(async () => ({})),
      deferUpdate: vi.fn(async function deferUpdate() {
        this.deferred = true;
      }),
      deferReply: vi.fn(async () => ({})),
      editReply: vi.fn(async () => ({})),
      ...extra,
    });
    return { appeals, moderation, dm, message, banned, interaction, press: componentPrefixes["appeal:"].handle, submit: componentPrefixes["appealform:"].handle };
  }

  it("refuses people without Manage Server or a picked role, privately", async () => {
    const { press, interaction } = setup({ roleIds: ["700000000000000002"] });
    const pressed = interaction("appeal:1:accept");
    const outcome = await press(pressed);
    expect(outcome).toMatchObject({ status: "refused", key: "appealButtonNotAllowed" });
    expect(pressed.showModal).not.toHaveBeenCalled();
    expect(pressed.reply).toHaveBeenCalledWith(expect.objectContaining({ flags: 64 }));
  });

  it("asks for a reason, then accepts: lifts the ban, DMs them and updates the message", async () => {
    const { press, submit, interaction, appeals, moderation, dm, banned } = setup({ roleIds: [ROLE_ID] });
    const pressed = interaction("appeal:1:accept");
    expect(await press(pressed)).toBeUndefined();
    const form = pressed.showModal.mock.calls[0][0].toJSON();
    expect(form.custom_id).toBe("appealform:1:accept");
    expect(form.title).toBe("Accept ban appeal #1");

    const sent = interaction("appealform:1:accept", { fields: { getTextInputValue: () => "  Second chance " } });
    const outcome = await submit(sent);
    expect(outcome).toMatchObject({ status: "success", key: "appealButtonAccepted" });
    expect(sent.deferUpdate).toHaveBeenCalled();
    expect(moderation.unban).toHaveBeenCalledWith(expect.objectContaining({ user: banned, moderator: sent.user, reason: "Appeal #1 accepted: Second chance" }));
    expect(appeals.get(GUILD_ID, 1)).toMatchObject({ status: "accepted", decidedBy: MOD_ID, decisionReason: "Second chance" });
    expect(dm).toHaveBeenCalledWith(banned, expect.objectContaining({ content: "Your ban appeal for **Rabble HQ** was accepted. You can join again.\nReason: Second chance" }));
    const [edit] = sent.editReply.mock.calls[0];
    expect(edit.embeds[0].fields.at(-1).value).toContain(`Accepted by <@${MOD_ID}>`);
    expect(edit.components[0].components.map((button) => button.style)).toEqual([5]);
  });

  it("denies with no reason, and tells the next person it's decided", async () => {
    const { submit, press, interaction, appeals, moderation, message } = setup({ permissions: PermissionFlagsBits.ManageGuild, appealRoles: [] });
    const outcome = await submit(interaction("appealform:1:deny", { fields: { getTextInputValue: () => "" } }));
    expect(outcome).toMatchObject({ status: "success", key: "appealButtonDenied" });
    expect(moderation.unban).not.toHaveBeenCalled();
    expect(appeals.get(GUILD_ID, 1)).toMatchObject({ status: "denied", decisionReason: null });

    const late = interaction("appeal:1:accept");
    expect(await press(late)).toMatchObject({ key: "appealButtonDecided", values: { number: 1, who: `<@${MOD_ID}>` } });
    expect(late.showModal).not.toHaveBeenCalled();
    // A stale message gets its buttons taken off.
    expect(message.edit).toHaveBeenCalled();
  });

  it("keeps the appeal open when Discord won't lift the ban", async () => {
    const { submit, interaction, appeals, moderation, dm } = setup({ permissions: PermissionFlagsBits.Administrator });
    moderation.unban.mockRejectedValueOnce(Object.assign(new Error("Missing Permissions"), { status: 403, code: 50013 }));
    const sent = interaction("appealform:1:accept", { fields: { getTextInputValue: () => "" } });
    expect(await submit(sent)).toMatchObject({ status: "failed", key: "appealButtonUnbanFailed" });
    expect(sent.followUp).toHaveBeenCalledWith(expect.objectContaining({ flags: 64 }));
    expect(appeals.get(GUILD_ID, 1).status).toBe("open");
    expect(dm).not.toHaveBeenCalled();
  });

  it("says when the appeal is gone", async () => {
    const { press, interaction } = setup({ permissions: PermissionFlagsBits.Administrator });
    expect(await press(interaction("appeal:5:deny"))).toMatchObject({ key: "appealButtonGone" });
  });
});
