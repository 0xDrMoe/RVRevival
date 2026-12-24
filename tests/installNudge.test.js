import { ApplicationIntegrationType, ButtonStyle, MessageFlags, PermissionFlagsBits, PermissionsBitField } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { addToServerLink, createInstallNudge, isUserInstallOnly, NUDGE_EVERY_MS } from "../src/guilds/installNudge.js";
import { inviteLink } from "../src/guilds/invite.js";
import { translate } from "../src/i18n/i18n.js";
import { createInteractionHandler } from "../src/interactionHandler.js";
import { result, Status } from "../src/logs/actionLog.js";
import { AccountPrefStore } from "../src/members/accountPrefs.js";
import { fakeLogger } from "./helpers/fakes.js";

const USER = "300000000000000001";
const GUILD = "900000000000000001";
const APP = "500000000000000001";

// A slash command from someone who added the bot to their own account.
function userInstallCommand({ guildId = GUILD, owners = { [ApplicationIntegrationType.UserInstall]: USER }, permissions = 0n, replied = true } = {}) {
  return {
    commandName: "country",
    locale: "en-US",
    guildId,
    guild: null,
    applicationId: APP,
    user: { id: USER },
    authorizingIntegrationOwners: owners,
    memberPermissions: new PermissionsBitField(permissions).freeze(),
    deferred: false,
    replied,
    isAutocomplete: () => false,
    isChatInputCommand: () => true,
    reply: vi.fn(async () => {}),
    editReply: vi.fn(async () => {}),
    followUp: vi.fn(async () => {}),
  };
}

function setup({ dashboardUrl = "https://rabble.bot" } = {}) {
  let time = Date.UTC(2026, 11, 24);
  const prefs = new AccountPrefStore(":memory:", { now: () => time });
  const nudge = createInstallNudge({ prefs, dashboardUrl, logger: fakeLogger() });
  return { prefs, nudge, pass: (ms) => (time += ms) };
}

const buttonsOf = (interaction, call = 0) => interaction.followUp.mock.calls[call][0].components[0].toJSON().components;

describe("who counts as a user install", () => {
  it("is someone who authorised the app themselves, where no server did", () => {
    expect(isUserInstallOnly(userInstallCommand())).toBe(true);
  });

  it("isn't a command in a server that has the bot, even from someone who also added it to their account", () => {
    expect(isUserInstallOnly(userInstallCommand({ owners: { [ApplicationIntegrationType.GuildInstall]: GUILD } }))).toBe(false);
    expect(isUserInstallOnly(userInstallCommand({ owners: { [ApplicationIntegrationType.GuildInstall]: GUILD, [ApplicationIntegrationType.UserInstall]: USER } }))).toBe(false);
  });

  it("isn't an interaction that says nothing about who authorised it", () => {
    expect(isUserInstallOnly({})).toBe(false);
    expect(isUserInstallOnly(null)).toBe(false);
  });
});

describe("the Add Rabble to a server note", () => {
  it("follows a user install's command privately, with the add button and the news offer", async () => {
    const { nudge } = setup();
    const interaction = userInstallCommand();
    expect(await nudge.after(interaction, result(Status.SUCCESS))).toBe(true);
    const sent = interaction.followUp.mock.calls[0][0];
    expect(sent.flags).toBe(MessageFlags.Ephemeral);
    expect(sent.content).toContain(translate("en", "installNudgeHere"));
    const [add, news] = buttonsOf(interaction);
    expect(add).toMatchObject({ style: ButtonStyle.Link, url: "https://rabble.bot/invite", label: translate("en", "installNudgeAdd") });
    expect(news.custom_id).toBe("news:on");
  });

  it("shows at most once a week per person", async () => {
    const { nudge, pass } = setup();
    await nudge.after(userInstallCommand(), result(Status.SUCCESS));
    const again = userInstallCommand();
    pass(NUDGE_EVERY_MS - 1000);
    expect(await nudge.after(again, result(Status.SUCCESS))).toBe(false);
    expect(again.followUp).not.toHaveBeenCalled();
    pass(1000);
    const later = userInstallCommand();
    expect(await nudge.after(later, result(Status.SUCCESS))).toBe(true);
  });

  it("never shows in a server that has the bot", async () => {
    const { nudge } = setup();
    const interaction = userInstallCommand({ owners: { [ApplicationIntegrationType.GuildInstall]: GUILD, [ApplicationIntegrationType.UserInstall]: USER } });
    expect(await nudge.after(interaction, result(Status.SUCCESS))).toBe(false);
    expect(interaction.followUp).not.toHaveBeenCalled();
  });

  it("doesn't offer the news to someone who already gets it", async () => {
    const { nudge, prefs } = setup();
    prefs.setNews(USER, true);
    const interaction = userInstallCommand();
    await nudge.after(interaction, result(Status.SUCCESS));
    expect(buttonsOf(interaction)).toHaveLength(1);
  });

  it("picks the server already for someone who can manage it, and nobody else", () => {
    expect(addToServerLink(userInstallCommand({ permissions: PermissionFlagsBits.ManageGuild }), "https://rabble.bot/")).toBe(`https://rabble.bot/invite?guild=${GUILD}`);
    expect(addToServerLink(userInstallCommand(), "https://rabble.bot")).toBe("https://rabble.bot/invite");
    expect(addToServerLink(userInstallCommand({ permissions: PermissionFlagsBits.Administrator }), undefined)).toBe(`${inviteLink(APP)}&guild_id=${GUILD}`);
  });

  it("between notes, still says why a server-only command can't work here", async () => {
    const { nudge } = setup();
    await nudge.after(userInstallCommand(), result(Status.SUCCESS));
    const refused = userInstallCommand();
    await nudge.after(refused, result(Status.REFUSED, "guildOnly"));
    expect(refused.followUp).toHaveBeenCalledWith({ content: translate("en", "installNeededHere"), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    const fine = userInstallCommand();
    await nudge.after(fine, result(Status.SUCCESS));
    expect(fine.followUp).not.toHaveBeenCalled();
  });

  it("stays quiet when the command never answered, and never throws", async () => {
    const { nudge } = setup();
    const silent = userInstallCommand({ replied: false });
    expect(await nudge.after(silent, undefined)).toBe(false);
    expect(silent.followUp).not.toHaveBeenCalled();
    const broken = userInstallCommand();
    broken.followUp.mockRejectedValueOnce(new Error("Discord is down"));
    await expect(nudge.after(broken, undefined)).resolves.toBe(false);
  });

  it("runs after a command through the interaction handler", async () => {
    const { nudge } = setup();
    const execute = vi.fn(async (interaction) => {
      interaction.replied = true;
    });
    const commands = new Map([["country", { name: "country", data: {}, execute }]]);
    const handle = createInteractionHandler({ commands, logger: fakeLogger(), installNudge: nudge });
    const interaction = userInstallCommand({ replied: false });
    await handle(interaction);
    expect(execute).toHaveBeenCalled();
    expect(interaction.followUp).toHaveBeenCalledTimes(1);
  });
});
