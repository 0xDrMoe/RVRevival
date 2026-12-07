// Commands for Rabble's developers (command.devOnly, such as /serveraudit)
// are never registered globally. The bot adds them, as server commands, only to:
//   - every server a developer is a member of (the application's owner, its
//     Developer Portal team, DEVELOPER_IDS), or owns;
//   - the servers listed in DEVELOPER_GUILD_IDS (.env).
// Each command still checks who is asking on every use.
//
// Who sees it there: where every developer in the server has Administrator,
// only admins do (Discord hides it from everyone else). Where a developer is
// an ordinary member, Discord can't show a command to one person only, so the
// whole server sees it in the list, and anyone else who runs it is refused.
//
// On start that's one member lookup per developer and server, then one request
// per command and server. Creating a server command that already exists
// updates it, and the server's other commands are left alone (no bulk
// overwrite). The same runs when a developer joins a server or the bot is
// added to one.

import { PermissionFlagsBits } from "discord.js";

export const developerCommands = (commands) => [...commands.values()].filter((command) => command.devOnly);

// A developer's membership in `guild`, or null when they aren't in it.
async function memberOf(guild, userId) {
  const cached = guild.members?.cache?.get(userId);
  if (cached) {
    return cached;
  }
  try {
    return (await guild.members.fetch({ user: userId })) ?? null;
  } catch {
    return null;
  }
}

// How the developers are in `guild`: null when none is, else
// { adminsOnly } (true when each of them has Administrator or owns it).
export async function developerPresence(guild, developerIds) {
  let present = false;
  let adminsOnly = true;
  for (const userId of developerIds) {
    if (guild.ownerId === userId) {
      present = true;
      continue;
    }
    const member = await memberOf(guild, userId);
    if (member) {
      present = true;
      adminsOnly &&= Boolean(member.permissions?.has?.(PermissionFlagsBits.Administrator));
    }
  }
  return present ? { adminsOnly } : null;
}

// A command's JSON for a server: hidden from non-admins, or open to the list.
export function dataFor(command, adminsOnly) {
  const { default_member_permissions: _hidden, ...open } = command.data;
  return adminsOnly ? { ...open, default_member_permissions: "0" } : open;
}

// Options: application (client.application), commands, developers
// ({ isDeveloper, developerIds }), guildIds (DEVELOPER_GUILD_IDS), logger.
// Nothing here throws.
export function createDeveloperCommandSync({ application, commands, developers, guildIds = [], logger }) {
  const devOnly = developerCommands(commands);
  const listed = new Set(guildIds);
  const active = devOnly.length > 0 && Boolean(developers);

  // Adds the commands to `guild` when it should have them. Returns whether it has them now.
  async function guild(target, ids) {
    if (!active) {
      return false;
    }
    try {
      const presence = await developerPresence(target, ids ?? (await developers.developerIds()));
      if (!presence && !listed.has(target.id)) {
        return false;
      }
      for (const command of devOnly) {
        await application.commands.create(dataFor(command, presence?.adminsOnly ?? true), target.id);
      }
      return true;
    } catch (error) {
      logger.warn("Couldn't add the developer commands to a server", { guildId: target.id, error });
      return false;
    }
  }

  // Every server, one after the other. Returns the IDs that have the commands.
  async function all(guilds) {
    if (!active) {
      return [];
    }
    let ids;
    try {
      ids = await developers.developerIds();
    } catch (error) {
      logger.warn("Couldn't list the developers", { error });
      return [];
    }
    const done = [];
    for (const target of guilds) {
      if (await guild(target, ids)) {
        done.push(target.id);
      }
    }
    logger.info("Developer commands are available", { commands: devOnly.map((command) => command.name), servers: done.length });
    return done;
  }

  // A developer joined `member.guild`: the commands follow them there.
  async function memberJoined(member) {
    if (!active || member.user?.bot || !(await developers.isDeveloper(member.id).catch(() => false))) {
      return false;
    }
    return guild(member.guild);
  }

  return { all, guild, memberJoined };
}
