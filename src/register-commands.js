// Registers the bot's slash commands with Discord. Run it once, and again
// whenever a command's name, description or options change:
//
//   npm run register                    only in DISCORD_GUILD_ID (shows up instantly)
//   npm run register -- --global        in every server the bot is in (can take an hour)
//   npm run register -- --clear-guild   remove the commands from DISCORD_GUILD_ID
//   npm run register -- --clear-global  remove the global commands
//
// Each run replaces the whole list of commands in that scope.
//
// A global registration also saves a fingerprint of the commands in
// data/bot.db, so the bot can tell when they changed since (it then registers
// them itself on start, see commands/registration.js).

import { REST, Routes } from "discord.js";
import { commandCounts, commandsHash, recordRegistration, registrationPayload } from "./commands/registration.js";
import { ConfigError, loadRegisterConfig } from "./config.js";
import { BotHealthStore } from "./stats/botHealth.js";
import { closeDatabase, DEFAULT_DATABASE_FILE, openDatabase } from "./storage/database.js";
import { logger, registerSecret } from "./utils/logger.js";

const MODES = {
  "": { global: false, clear: false },
  "--global": { global: true, clear: false },
  "--clear-guild": { global: false, clear: true },
  "--clear-global": { global: true, clear: true },
};

function readMode(args) {
  const flag = args[0] ?? "";
  if (args.length > 1 || !(flag in MODES)) {
    throw new ConfigError("Use no option, or one of: --global, --clear-guild, --clear-global.");
  }
  return MODES[flag];
}

async function register() {
  const mode = readMode(process.argv.slice(2));
  const config = loadRegisterConfig(process.env, { needsGuildId: !mode.global });
  registerSecret(config.token);

  const commands = mode.clear ? [] : registrationPayload(logger);
  const route = mode.global
    ? Routes.applicationCommands(config.clientId)
    : Routes.applicationGuildCommands(config.clientId, config.guildId);

  await new REST().setToken(config.token).put(route, { body: commands });

  if (mode.global) {
    rememberRegistration(commands, mode.clear);
  }

  const where = mode.global ? "globally (may take up to an hour to appear)" : `in server ${config.guildId}`;
  if (mode.clear) {
    logger.info(`Removed all commands ${where}`);
  } else {
    logger.info(`Registered commands ${where}`, { commands: commands.map((command) => command.name) });
  }
}

// Saves (or, after --clear-global, forgets) the fingerprint. Not being able to
// is only a warning: the bot would then register the commands once more.
function rememberRegistration(commands, cleared) {
  let db;
  try {
    db = openDatabase(DEFAULT_DATABASE_FILE);
    const health = new BotHealthStore(db);
    recordRegistration(health, { hash: cleared ? null : commandsHash(commands), counts: commandCounts(commands), by: "register" });
  } catch (error) {
    logger.warn("Registered, but couldn't save the fingerprint in data/bot.db", { error });
  } finally {
    if (db) {
      closeDatabase(db);
    }
  }
}

register().catch((error) => {
  if (error instanceof ConfigError) {
    logger.error(error.message);
  } else {
    logger.error("Registering commands failed", { error });
  }
  process.exitCode = 1;
});
