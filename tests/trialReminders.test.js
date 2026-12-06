import { describe, expect, it, vi } from "vitest";
import { Plan, PlanStore, ProSource, TRIAL_DAYS, TRIAL_ENDED_LATE_MS, TRIAL_SOON_MS, TrialNotice } from "../src/plans/plans.js";
import { createTrialReminders, trialReminderMessage } from "../src/plans/trialReminders.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { fakeLogger } from "./helpers/fakes.js";

const DAY = 24 * 60 * 60 * 1000;
const GUILD = "900000000000000001";
const OTHER = "900000000000000002";
const OWNER = "300000000000000001";

function setup() {
  const db = openDatabase();
  const clock = { now: Date.UTC(2026, 11, 1) };
  const plans = new PlanStore(db, { now: () => clock.now });
  const user = { id: OWNER };
  const guild = (id, name) => ({ id, name, preferredLocale: "en-US", members: { fetch: vi.fn(async (userId) => (userId === OWNER ? { user } : Promise.reject(new Error("Unknown Member")))) } });
  const client = { guilds: { cache: new Map([[GUILD, guild(GUILD, "Butterfly Garden")]]) } };
  const send = vi.fn(async () => {});
  const reminders = createTrialReminders({ client, plans, logger: fakeLogger(), dashboardUrl: "https://rabble.example", send });
  return { db, clock, plans, client, send, reminders, user, guild };
}

describe("trial reminders", () => {
  it("reminds the person who started the trial two days before it ends, once", async () => {
    const { db, clock, plans, send, reminders, user } = setup();
    plans.startTrial(GUILD, { by: OWNER });
    expect(await reminders.sweep()).toBe(0);
    clock.now += TRIAL_DAYS * DAY - TRIAL_SOON_MS - 1000;
    expect(await reminders.sweep()).toBe(0);
    clock.now += 2000;
    expect(plans.trialReminders()).toMatchObject([{ guildId: GUILD, kind: TrialNotice.SOON, startedBy: OWNER, late: false }]);
    expect(await reminders.sweep()).toBe(1);
    const [to, message] = send.mock.calls[0];
    expect(to).toBe(user);
    expect(message.embeds[0].data.title).toBe("Your Pro trial on Butterfly Garden ends soon");
    expect(message.embeds[0].data.description).toContain("nothing you saved is deleted");
    expect(message.components[0].components[0].data.url).toBe(`https://rabble.example/pro?server=${GUILD}`);
    expect(await reminders.sweep()).toBe(0);
    expect(send).toHaveBeenCalledOnce();
    closeDatabase(db);
  });

  it("says when the trial has ended, once, and never for an old one", async () => {
    const { db, clock, plans, client, send, reminders, guild } = setup();
    plans.startTrial(GUILD, { by: OWNER });
    clock.now += TRIAL_DAYS * DAY + 1000;
    // The "ends soon" one was missed (the bot was off): only "ended" goes out.
    expect(await reminders.sweep()).toBe(1);
    expect(send.mock.calls[0][1].embeds[0].data.title).toBe("Your Pro trial on Butterfly Garden has ended");
    expect(await reminders.sweep()).toBe(0);
    // A trial that ended long ago is marked done without a message.
    client.guilds.cache.set(OTHER, guild(OTHER, "Other"));
    plans.startTrial(OTHER, { by: OWNER });
    clock.now += TRIAL_DAYS * DAY + TRIAL_ENDED_LATE_MS + 1000;
    expect(await reminders.sweep()).toBe(0);
    expect(plans.trialReminders()).toEqual([]);
    expect(send).toHaveBeenCalledOnce();
    closeDatabase(db);
  });

  it("stays quiet when the server kept Pro, the person left, or their DMs are closed", async () => {
    const { db, clock, plans, client, send, reminders, guild } = setup();
    // Granted Pro after the trial started: nothing to warn about.
    plans.startTrial(GUILD, { by: OWNER });
    plans.grant(GUILD, Plan.PRO, { source: ProSource.GRANT });
    clock.now += TRIAL_DAYS * DAY;
    expect(await reminders.sweep()).toBe(0);
    // Started by someone who has since left.
    client.guilds.cache.set(OTHER, guild(OTHER, "Other"));
    plans.startTrial(OTHER, { by: "300000000000000009" });
    clock.now += TRIAL_DAYS * DAY - DAY;
    expect(await reminders.sweep()).toBe(0);
    expect(send).not.toHaveBeenCalled();
    // Closed DMs: tried once, not again.
    const third = "900000000000000003";
    client.guilds.cache.set(third, guild(third, "Third"));
    plans.startTrial(third, { by: OWNER });
    clock.now += TRIAL_DAYS * DAY - DAY;
    send.mockRejectedValueOnce(Object.assign(new Error("Cannot send messages to this user"), { code: 50007 }));
    expect(await reminders.sweep()).toBe(0);
    expect(await reminders.sweep()).toBe(0);
    expect(send).toHaveBeenCalledOnce();
    closeDatabase(db);
  });

  it("writes the message without a button when there's no dashboard", () => {
    const message = trialReminderMessage({ kind: TrialNotice.SOON, guildName: "S", guildId: GUILD, expiresAt: DAY, language: "en", dashboardUrl: undefined });
    expect(message.components).toEqual([]);
    expect(message.embeds[0].data.title).toBe("Your Pro trial on S ends soon");
  });
});
