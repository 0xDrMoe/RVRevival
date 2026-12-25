import { describe, expect, it } from "vitest";
import { createCommands } from "../src/commands/index.js";
import { GuildSettings } from "../src/settings/guildSettings.js";
import { fakeLogger } from "./helpers/fakes.js";

describe("command list", () => {
  it("builds every command for registration, without a database", () => {
    const commands = createCommands({ logger: fakeLogger(), guildSettings: new GuildSettings() });
    expect([...commands.keys()]).toEqual([
      "country",
      "country-staff",
      "country-help",
      "settings",
      "guide",
      "help",
      "dashboard",
      "vote",
      "pro",
      "ban",
      "unban",
      "kick",
      "timeout",
      "untimeout",
      "softban",
      "note",
      "warn",
      "purge",
      "massban",
      "nuke",
      "case",
      "modlogs",
      "modstats",
      "clearwarns",
      "lock",
      "unlock",
      "slowmode",
      "role",
      "nick",
      "massrole",
      "welcome",
      "test",
      "rolepanel",
      "color",
      "tag",
      "tags",
      "embed",
      "remind",
      "giveaway",
      "poll",
      "starboard",
      "tickets",
      "raid",
      "antinuke",
      "quarantine",
      "temprole",
      "voice",
      "autoresponder",
      "schedule",
      "feed",
      "stats",
      "afk",
      "serverinfo",
      "checkup",
      "userinfo",
      "whois",
      "avatar",
      "roleinfo",
      "botinfo",
      "ping",
      "coinflip",
      "roll",
      "choose",
      "8ball",
      "colorpreview",
      "sticky",
      "highlight",
      "mediaonly",
      "automate",
      "invites",
      "voicetime",
      "dehoist",
      "timestamp",
      "time",
      "mydata",
      "birthday",
      "rank",
      "leaderboard",
      "levels",
      "play",
      "search",
      "radio",
      "queue",
      "music",
      "playlist",
      "Report message",
      "User info",
      "Moderation history",
      "Moderate member",
      "Moderate message",
      "Remind me",
      "quote",
      "Make it a quote",
      "emoji",
      "Add emoji",
      "Save message",
      "firstmessage",
      "calendar",
      "event",
    ]);
    for (const command of commands.values()) {
      expect(command.data.name).toBe(command.name);
      // Right-click apps (types 2 and 3) have a name but no description.
      if (!command.data.type || command.data.type === 1) {
        expect(command.data.description.length).toBeGreaterThan(0);
      } else {
        expect(command.data.name.length).toBeLessThanOrEqual(32);
      }
    }
  });

  // Discord refuses a command whose names, descriptions and choices add up to
  // more than 4000 characters, counted for each language separately.
  it("keeps every command within Discord's size limit in every language", () => {
    const commands = createCommands({ logger: fakeLogger(), guildSettings: new GuildSettings() });
    for (const locale of [undefined, "en-GB", "es-ES", "es-419", "de", "fr", "pt-BR", "it"]) {
      const localized = (text, translations) => (locale && translations?.[locale]) || text || "";
      const size = (entry) =>
        entry.name.length +
        localized(entry.description, entry.description_localizations).length +
        (entry.choices ?? []).reduce((total, choice) => total + localized(choice.name, choice.name_localizations).length + String(choice.value).length, 0) +
        (entry.options ?? []).reduce((total, option) => total + size(option), 0);
      for (const command of commands.values()) {
        expect(size(command.data), `${command.name} in ${locale ?? "en-US"}`).toBeLessThanOrEqual(4000);
      }
    }
  });
});
