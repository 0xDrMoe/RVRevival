import { describe, expect, it, vi } from "vitest";
import { createTimeCommand } from "../src/commands/time.js";
import { buildUserInfoCard } from "../src/commands/infoCommands.js";
import { createPersonalData } from "../src/members/personalData.js";
import { findTimeZone, localTime, suggestTimeZones, TimeZoneStore, utcOffsetLabel } from "../src/members/timeZones.js";
import { openDatabase } from "../src/storage/database.js";
import { factOf } from "./helpers/cards.js";

const ME = "300000000000000001";
const OTHER = "300000000000000002";
const NOW = Date.UTC(2026, 11, 2, 20, 52);

function interaction({ subcommand, options = {}, focused = "" }) {
  return {
    locale: "en-US",
    user: { id: ME },
    options: {
      getSubcommand: () => subcommand,
      getString: (name) => options[name] ?? null,
      getUser: (name) => options[name] ?? null,
      getFocused: () => focused,
    },
    reply: vi.fn(async () => {}),
    respond: vi.fn(async () => {}),
  };
}

describe("time zones", () => {
  it("finds zones as typed and suggests cities first", () => {
    expect(findTimeZone(" america/toronto ")).toBe("America/Toronto");
    expect(findTimeZone("new york")).toBeNull();
    expect(findTimeZone("america/new york")).toBe("America/New_York");
    expect(suggestTimeZones("toron")[0]).toBe("America/Toronto");
    expect(suggestTimeZones("")).toHaveLength(25);
    expect(utcOffsetLabel("America/Toronto", NOW)).toBe("UTC-05:00");
    expect(utcOffsetLabel("UTC", NOW)).toBe("UTC+00:00");
    expect(localTime("America/Toronto", NOW, "en")).toBe("Wed 3:52 PM");
  });

  it("saves, shows and clears a member's zone", async () => {
    const timeZones = new TimeZoneStore();
    const command = createTimeCommand({ timeZones, now: () => NOW });
    const set = interaction({ subcommand: "set", options: { timezone: "america/toronto" } });
    expect(await command.execute(set)).toMatchObject({ key: "timeSaved", values: { zone: "America/Toronto", offset: "UTC-05:00" } });
    expect(timeZones.get(ME)).toBe("America/Toronto");
    expect((await command.execute(interaction({ subcommand: "set", options: { timezone: "Mars/Olympus" } }))).key).toBe("timeBadZone");

    const show = interaction({ subcommand: "show" });
    expect((await command.execute(show)).key).toBe("timeShowYou");
    expect(show.reply.mock.calls[0][0].flags).toBeUndefined();
    expect(show.reply.mock.calls[0][0].content).toContain("3:52");
    expect((await command.execute(interaction({ subcommand: "show", options: { member: { id: OTHER } } }))).key).toBe("timeNotSet");

    expect((await command.execute(interaction({ subcommand: "clear" }))).key).toBe("timeCleared");
    expect((await command.execute(interaction({ subcommand: "clear" }))).key).toBe("timeNothingToClear");

    const auto = interaction({ subcommand: "set", focused: "berl" });
    await command.autocomplete(auto);
    expect(auto.respond.mock.calls[0][0][0]).toEqual({ name: "Europe/Berlin", value: "Europe/Berlin" });
  });

  it("shows local time in /userinfo and is deleted by /mydata", () => {
    const message = buildUserInfoCard({ user: { id: ME, username: "me", createdTimestamp: 0 }, guild: { id: "1" }, language: "en", color: 0x7c5cff, timeZone: "Europe/Berlin", now: NOW });
    expect(factOf(message, "Local time")).toBe("Wed 9:52 PM · Europe/Berlin");

    const db = openDatabase();
    new TimeZoneStore(db).set(ME, "Europe/Berlin");
    const personalData = createPersonalData({ database: db });
    expect(personalData.summary(ME).find((entry) => entry.key === "timeZone").count).toBe(1);
    personalData.deleteAll(ME);
    expect(new TimeZoneStore(db).get(ME)).toBeNull();
  });
});
