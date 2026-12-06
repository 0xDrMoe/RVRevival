// Keeps Discord's copy of the global slash commands in step with the code.
//
// `npm run register -- --global` saves a fingerprint (a SHA-256 of the
// commands it sent) in data/bot.db. When the bot starts, it works out the
// fingerprint of its own commands and compares: if they differ, the commands
// changed since the last registration. The bot then registers them itself
// (one bulk overwrite), unless AUTO_REGISTER_COMMANDS=off, in which case it
// only warns, in the console and on the dashboard's Developer page.

import { createHash } from "node:crypto";
import { createCommands } from "./index.js";
import { registeredCommandData } from "../permissions/commandRules.js";
import { GuildSettings } from "../settings/guildSettings.js";
import { COMMANDS_REPORT } from "../stats/botHealth.js";


// What would be sent to Discord: each command's JSON, without the permission
// it needs (the bot checks that itself, see permissions/commandRules.js).
export function commandPayload(commands) {
  return [...commands].map((command) => registeredCommandData(typeof command.data?.toJSON === "function" ? command.data.toJSON() : command.data));
}

// The commands built exactly as `npm run register` builds them, so both
// fingerprints come from the same list.
export function registrationPayload(logger) {
  return commandPayload(createCommands({ logger, guildSettings: new GuildSettings() }).values());
}

// Object keys sorted, so the same commands always give the same text.
function stable(value) {
  if (Array.isArray(value)) {
    return value.map(stable);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .filter((key) => value[key] !== undefined)
        .sort()
        .map((key) => [key, stable(value[key])]),
    );
  }
  return value;
}

export function commandsHash(payload) {
  return createHash("sha256").update(JSON.stringify(stable(payload))).digest("hex");
}

// How many commands of each kind, for the Developer page.
export function commandCounts(payload) {
  const counts = { slash: 0, user: 0, message: 0 };
  for (const command of payload) {
    const type = command.type ?? 1;
    if (type === 1) {
      counts.slash += 1;
    } else if (type === 2) {
      counts.user += 1;
    } else if (type === 3) {
      counts.message += 1;
    }
  }
  return counts;
}

export const autoRegisterOn = (env = process.env) => !/^(off|false|0|no)$/i.test(env.AUTO_REGISTER_COMMANDS?.trim() ?? "");

// Saved after a global registration (by register-commands.js or the bot).
export function recordRegistration(health, { hash, counts, by, now = Date.now() }) {
  health.writeHealth({ hash, counts, registeredAt: now, by }, now, `${COMMANDS_REPORT}:registered`);
}

// Compares, registers if needed and allowed, and saves the outcome for the
// Developer page. `application` is client.application (commands.set does the
// bulk overwrite). Returns the state: "up-to-date", "registered", "stale" or
// "failed".
export async function syncCommands({ application, health, logger, payload, auto = true, now = Date.now }) {
  const hash = commandsHash(payload);
  const counts = commandCounts(payload);
  const registered = health.readHealth(`${COMMANDS_REPORT}:registered`)?.report ?? null;
  const save = (state, extra = {}) => {
    try {
      health.writeHealth({ state, hash, counts, auto, registeredAt: registered?.registeredAt ?? null, ...extra }, now(), COMMANDS_REPORT);
    } catch (error) {
      logger.warn("Couldn't record the command registration status", { error });
    }
  };

  if (registered?.hash === hash) {
    save("up-to-date");
    return "up-to-date";
  }
  if (!auto) {
    logger.warn("The slash commands changed since they were last registered. Run: npm run register -- --global");
    save("stale");
    return "stale";
  }
  try {
    await application.commands.set(payload);
    const at = now();
    recordRegistration(health, { hash, counts, by: "bot", now: at });
    logger.info("Registered the changed slash commands globally (may take up to an hour to show)", { commands: payload.length });
    save("registered", { registeredAt: at });
    return "registered";
  } catch (error) {
    logger.error("Couldn't register the changed slash commands. Run: npm run register -- --global", { error });
    save("failed", { error: String(error?.message ?? error).slice(0, 200) });
    return "failed";
  }
}
