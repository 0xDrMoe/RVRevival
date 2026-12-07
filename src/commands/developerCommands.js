// Commands for Rabble's developers (command.devOnly, such as /serveraudit)
// are never registered globally, so no other server sees them. The bot adds
// them, as server commands, only to:
//   - every server owned by a developer (the application's owner, its
//     Developer Portal team, DEVELOPER_IDS);
//   - the servers listed in DEVELOPER_GUILD_IDS (.env).
// Each command still checks who is asking on every use.
//
// One request per command and server on start. Creating a server command
// that already exists updates it, and the server's other commands are left
// alone (no bulk overwrite).

export const developerCommands = (commands) => [...commands.values()].filter((command) => command.devOnly);

// The servers that get the developer commands.
export async function developerGuilds({ guilds, developers, guildIds = [] }) {
  const listed = new Set(guildIds);
  const chosen = [];
  for (const guild of guilds) {
    if (listed.has(guild.id) || (await developers.isDeveloper(guild.ownerId).catch(() => false))) {
      chosen.push(guild);
    }
  }
  return chosen;
}

// Registers them. Returns the IDs of the servers that now have them. Never throws.
export async function registerDeveloperCommands({ application, guilds, commands, developers, guildIds = [], logger }) {
  const devOnly = developerCommands(commands);
  if (devOnly.length === 0 || !developers) {
    return [];
  }
  const done = [];
  for (const guild of await developerGuilds({ guilds, developers, guildIds })) {
    try {
      for (const command of devOnly) {
        await application.commands.create(command.data, guild.id);
      }
      done.push(guild.id);
    } catch (error) {
      logger.warn("Couldn't add the developer commands to a server", { guildId: guild.id, error });
    }
  }
  if (done.length > 0) {
    logger.info("Developer commands are available", { commands: devOnly.map((command) => command.name), servers: done.length });
  } else {
    logger.info("No server gets the developer commands: none is owned by a developer or listed in DEVELOPER_GUILD_IDS");
  }
  return done;
}
