// /pro: the plan in Discord, Try Pro free for the owner, member backing links,
// and the offer after a free plan's limit.
import { MessageFlags } from "discord.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createProCommand, PRO_TRIAL_PREFIX, UPSELL_EVERY_MS } from "../src/commands/pro.js";
import { createInteractionHandler } from "../src/interactionHandler.js";
import { result, Status } from "../src/logs/actionLog.js";
import { PlanStore, TRIAL_DAYS } from "../src/plans/plans.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";

const GUILD_ID = "900000000000000001";
const OWNER_ID = "700000000000000001";
const MEMBER_ID = "700000000000000002";
const DASHBOARD = "https://dash.example.com";
const NOW = Date.UTC(2026, 11, 16, 12);

function fakeInteraction({ userId = MEMBER_ID, replied = false } = {}) {
  return {
    locale: "en-US",
    guildId: GUILD_ID,
    guild: { id: GUILD_ID, name: "Butterflies", ownerId: OWNER_ID },
    user: { id: userId },
    inGuild: () => true,
    inCachedGuild: () => true,
    replied,
    deferred: false,
    reply: vi.fn(async () => {}),
    followUp: vi.fn(async () => {}),
  };
}
const replyOf = (interaction) => interaction.reply.mock.calls[0][0];
const buttonsOf = (message) => message.components.flatMap((row) => row.toJSON().components);
const refusedForLimit = () => result(Status.REFUSED, "purgeTooMany", { max: 100, note: " Pro raises this to 200." });

describe("/pro", () => {
  let db;
  let plans;
  let settings;
  let at;
  let command;
  beforeEach(() => {
    db = openDatabase();
    at = NOW;
    plans = new PlanStore(db, { now: () => at });
    settings = new GuildSettings(db);
    command = createProCommand({ plans, guildSettings: settings, dashboardUrl: DASHBOARD, logger: fakeLogger(), now: () => at });
  });
  afterEach(() => closeDatabase(db));

  it("shows a free server's plan, with Try Pro free for the owner only", async () => {
    const owner = fakeInteraction({ userId: OWNER_ID });
    expect((await command.execute(owner)).status).toBe("success");
    const reply = replyOf(owner);
    expect(reply.flags).toBe(MessageFlags.Ephemeral);
    expect(reply.content).toContain("**Butterflies** is on the free plan.");
    const [trial, back, compare] = buttonsOf(reply);
    expect(trial.custom_id).toBe(`${PRO_TRIAL_PREFIX}:go`);
    expect(back.url).toBe(`${DASHBOARD}/pro?back=${GUILD_ID}`);
    expect(compare.url).toBe(`${DASHBOARD}/pro?section=compare`);

    const member = fakeInteraction();
    await command.execute(member);
    expect(buttonsOf(replyOf(member)).map((button) => button.custom_id ?? button.url)).toEqual([`${DASHBOARD}/pro?back=${GUILD_ID}`, `${DASHBOARD}/pro?section=compare`]);
    expect(replyOf(member).content).toContain("ask them to run /pro");
  });

  it("leaves out Put my Pro here when the managers turned member backing off", async () => {
    await settings.set(GUILD_ID, Setting.MEMBER_BACKING, false);
    const member = fakeInteraction();
    await command.execute(member);
    expect(buttonsOf(replyOf(member)).map((button) => button.url)).toEqual([`${DASHBOARD}/pro?section=compare`]);
  });

  it("lets only the owner start the trial, once", async () => {
    const member = fakeInteraction();
    const handle = command.componentPrefixes[PRO_TRIAL_PREFIX].handle;
    expect((await handle(member)).key).toBe("proTrialOwnerOnly");
    expect(plans.plan(GUILD_ID)).toBe("free");

    const owner = fakeInteraction({ userId: OWNER_ID });
    const started = await handle(owner);
    expect(started).toMatchObject({ status: "success", key: "proTrialStarted" });
    expect(plans.get(GUILD_ID)).toMatchObject({ plan: "pro", source: "trial", expiresAt: NOW + TRIAL_DAYS * 24 * 60 * 60 * 1000, updatedBy: OWNER_ID });
    expect((await handle(fakeInteraction({ userId: OWNER_ID }))).key).toBe("proTrialHasPro");

    // Now on a trial: /pro says until when, with no trial button.
    const after = fakeInteraction({ userId: OWNER_ID });
    await command.execute(after);
    expect(replyOf(after).content).toContain("is on a Pro trial until");
    expect(buttonsOf(replyOf(after)).some((button) => button.custom_id)).toBe(false);

    at += (TRIAL_DAYS + 1) * 24 * 60 * 60 * 1000;
    expect((await handle(fakeInteraction({ userId: OWNER_ID }))).key).toBe("proTrialUsed");
  });

  it("names who gives the server Pro", async () => {
    plans.subscriptions.save({ provider: "stripe", externalId: "sub_1", userId: MEMBER_ID, status: "active" });
    plans.subscriptions.pick(MEMBER_ID, GUILD_ID);
    const interaction = fakeInteraction({ userId: OWNER_ID });
    await command.execute(interaction);
    expect(replyOf(interaction).content).toContain(`has Pro, thanks to <@${MEMBER_ID}>`);
  });

  it("offers Pro after a free limit, at most once per 10 minutes per person", async () => {
    const first = fakeInteraction({ replied: true });
    expect(await command.upsell(first, refusedForLimit())).toBe(true);
    const offer = first.followUp.mock.calls[0][0];
    expect(offer.flags).toBe(MessageFlags.Ephemeral);
    expect(offer.content).toContain("Need more room?");

    const again = fakeInteraction({ replied: true });
    expect(await command.upsell(again, refusedForLimit())).toBe(false);
    at += UPSELL_EVERY_MS;
    expect(await command.upsell(again, refusedForLimit())).toBe(true);

    // Not for other refusals, or on a Pro server.
    expect(await command.upsell(fakeInteraction({ userId: OWNER_ID, replied: true }), result(Status.REFUSED, "guildOnly"))).toBe(false);
    plans.startTrial(GUILD_ID);
    expect(await command.upsell(fakeInteraction({ userId: OWNER_ID, replied: true }), refusedForLimit())).toBe(false);
  });

  it("is offered by the interaction handler after a refused command", async () => {
    const full = { name: "purge", data: { name: "purge" }, execute: vi.fn(async (interaction) => {
      await interaction.reply({ content: "full" });
      interaction.replied = true;
      return refusedForLimit();
    }) };
    const commands = new Map([["purge", full], ["pro", command]]);
    const handler = createInteractionHandler({ commands, logger: fakeLogger() });
    const interaction = {
      ...fakeInteraction(),
      commandName: "purge",
      isChatInputCommand: () => true,
      isAutocomplete: () => false,
      isButton: () => false,
      isAnySelectMenu: () => false,
      isModalSubmit: () => false,
      isMessageComponent: () => false,
      isContextMenuCommand: () => false,
      isCommand: () => true,
      memberPermissions: null,
    };
    await handler(interaction);
    expect(full.execute).toHaveBeenCalled();
    expect(interaction.followUp).toHaveBeenCalledTimes(1);
  });
});
