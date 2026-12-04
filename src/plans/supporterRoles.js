// Supporter roles: a thank-you role for people who have Pro.
//
//   - In the Rabble support server (SUPPORT_GUILD_ID), everyone with an
//     active subscription, gift or reward gets SUPPORTER_ROLE_ID while they're
//     a member. It's given when they join, and checked every SYNC_EVERY_MS.
//   - In any server, the admins can pick a "Pro supporter" role
//     (Setting.PRO_SUPPORTER_ROLE): the bot gives it to whoever gives that
//     server Pro with their subscription, and takes it off when they no longer
//     do. Nobody else keeps it, so the role should be one only the bot hands out.
//
// The bot needs Manage Roles, above the role. Roles it can't give are skipped
// with a warning in the console (once per server).

import { Events, PermissionFlagsBits } from "discord.js";
import { Setting } from "../settings/guildSettings.js";

export const SYNC_EVERY_MS = 15 * 60 * 1000;
// Members fetched at once from Discord.
const FETCH_BATCH = 100;

// Whether the bot can give and take `role` in its server.
const canManage = (guild, role) => {
  const me = guild.members.me;
  return Boolean(me?.permissions.has(PermissionFlagsBits.ManageRoles) && role && !role.managed && role.comparePositionTo(me.roles.highest) < 0);
};

// Options: client, plans (PlanStore; plans.subscriptions is read too),
// guildSettings, supportServer ({ guildId, roleId } or null), logger, now.
export function createSupporterRoles({ client, plans, guildSettings, supportServer = null, logger }) {
  const subscriptions = plans.subscriptions;
  const warned = new Set();
  let timer;
  let running = false;

  const warnOnce = (guild, message) => {
    if (!warned.has(guild.id)) {
      warned.add(guild.id);
      logger.warn(message, { guildId: guild.id });
    }
  };

  // Gives `role` to exactly `wanted` (user IDs) among the server's members,
  // taking it from the others who have it. Members not in the server are skipped.
  async function syncRole(guild, role, wanted, reason) {
    if (!canManage(guild, role)) {
      warnOnce(guild, "Couldn't keep the supporter role up to date. Give the bot Manage Roles, with its role above the supporter role.");
      return { added: 0, removed: 0 };
    }
    let added = 0;
    let removed = 0;
    for (const member of role.members.values()) {
      if (!wanted.has(member.id)) {
        await member.roles.remove(role, reason).then(() => (removed += 1), () => {});
      }
    }
    const missing = [...wanted].filter((id) => !role.members.has(id));
    for (let index = 0; index < missing.length; index += FETCH_BATCH) {
      const found = await guild.members.fetch({ user: missing.slice(index, index + FETCH_BATCH) }).catch(() => null);
      for (const member of found?.values() ?? []) {
        if (!member.roles.cache.has(role.id)) {
          await member.roles.add(role, reason).then(() => (added += 1), () => {});
        }
      }
    }
    return { added, removed };
  }

  async function syncSupportServer() {
    const guild = supportServer && client.guilds.cache.get(supportServer.guildId);
    const role = guild?.roles.cache.get(supportServer.roleId);
    if (!guild || !role) {
      return;
    }
    await syncRole(guild, role, subscriptions.activeUserIds(), "Rabble Pro supporter");
  }

  // Each server's own Pro supporter role.
  async function syncServerRoles() {
    for (const guildId of guildSettings.guildIds()) {
      const roleId = guildSettings.get(guildId, Setting.PRO_SUPPORTER_ROLE);
      const guild = roleId && client.guilds.cache.get(guildId);
      const role = guild?.roles.cache.get(roleId);
      if (!role) {
        continue;
      }
      const subscriber = plans.get(guildId).subscriber;
      await syncRole(guild, role, new Set(subscriber ? [subscriber] : []), "Gives this server Pro");
    }
  }

  async function sync() {
    if (running) {
      return;
    }
    running = true;
    try {
      await syncSupportServer();
      await syncServerRoles();
    } catch (error) {
      logger.warn("Couldn't update the supporter roles", { error });
    } finally {
      running = false;
    }
  }

  // Someone joining the support server gets the role at once.
  const onJoin = async (member) => {
    if (!supportServer || member.guild.id !== supportServer.guildId || !subscriptions.activeUserIds().has(member.id)) {
      return;
    }
    const role = member.guild.roles.cache.get(supportServer.roleId);
    if (canManage(member.guild, role)) {
      await member.roles.add(role, "Rabble Pro supporter").catch((error) => logger.warn("Couldn't give a supporter their role", { error }));
    }
  };

  return {
    sync,
    onJoin,
    start() {
      clearInterval(timer);
      client.on(Events.GuildMemberAdd, onJoin);
      timer = setInterval(sync, SYNC_EVERY_MS);
      timer.unref?.();
      sync();
    },
    stop() {
      clearInterval(timer);
      client.off(Events.GuildMemberAdd, onJoin);
    },
  };
}
