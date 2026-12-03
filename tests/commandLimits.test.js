// Discord's limits on application commands
// (https://docs.discord.com/developers/interactions/application-commands):
// per app, 100 global slash commands, 15 user apps and 15 message apps; per
// slash command, up to 25 options (or subcommands) at each level, 25 choices
// per option, and 8,000 characters for all names, descriptions and choice
// values together (the longest translation of each counts). Registering a
// list that breaks one fails as a whole, so this test catches it first.

import { describe, expect, it } from "vitest";
import { commandCounts, registrationPayload } from "../src/commands/registration.js";
import { fakeLogger } from "./helpers/fakes.js";

const LIMITS = { slash: 100, user: 15, message: 15 };
const MAX_OPTIONS = 25;
const MAX_CHOICES = 25;
const MAX_CHARACTERS = 8000;

const payload = registrationPayload(fakeLogger());

// The longest of a field and its translations.
const longest = (base, localizations) => Math.max(String(base ?? "").length, ...Object.values(localizations ?? {}).map((text) => String(text ?? "").length));

function characters(entry) {
  let total = longest(entry.name, entry.name_localizations) + longest(entry.description, entry.description_localizations);
  for (const choice of entry.choices ?? []) {
    total += longest(choice.name, choice.name_localizations) + String(choice.value).length;
  }
  for (const option of entry.options ?? []) {
    total += characters(option);
  }
  return total;
}

function* everyOption(entry, path = entry.name) {
  yield { path, entry };
  for (const option of entry.options ?? []) {
    yield* everyOption(option, `${path} ${option.name}`);
  }
}

describe("Discord's command limits", () => {
  const counts = commandCounts(payload);

  it("stays within the number of commands an app may have", () => {
    expect(counts.slash, "slash commands").toBeLessThanOrEqual(LIMITS.slash);
    expect(counts.user, "user apps (right-click a member)").toBeLessThanOrEqual(LIMITS.user);
    expect(counts.message, "message apps (right-click a message)").toBeLessThanOrEqual(LIMITS.message);
    expect(counts.slash + counts.user + counts.message).toBe(payload.length);
  });

  it("has no two commands of the same kind with the same name", () => {
    const keys = payload.map((command) => `${command.type ?? 1}:${command.name}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("keeps every slash command within the option, choice and size limits", () => {
    const problems = [];
    for (const command of payload.filter((entry) => (entry.type ?? 1) === 1)) {
      const size = characters(command);
      if (size > MAX_CHARACTERS) {
        problems.push(`/${command.name} has ${size} characters (limit ${MAX_CHARACTERS})`);
      }
      for (const { path, entry } of everyOption(command)) {
        if ((entry.options ?? []).length > MAX_OPTIONS) {
          problems.push(`/${path} has ${entry.options.length} options (limit ${MAX_OPTIONS})`);
        }
        if ((entry.choices ?? []).length > MAX_CHOICES) {
          problems.push(`/${path} has ${entry.choices.length} choices (limit ${MAX_CHOICES})`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  // Not a limit: a nudge to group new commands as subcommands before the
  // last few slots are gone. Raise it only on purpose.
  it("leaves room for new slash commands", () => {
    expect(counts.slash, "fold new commands into existing ones as subcommands").toBeLessThanOrEqual(95);
  });
});
