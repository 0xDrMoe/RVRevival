// Changing a member's roles and nickname:
//
//   /role add member:@someone role:@Role [reason]
//   /role remove member:@someone role:@Role [reason]
//   /role change member:@someone add:@Role remove:@Role [reason]   both in one go
//   /role in in-role:@Role role:@Role [action]   every member who has in-role
//                                                (runs in commands/massRole.js)
//   /role info role [private]             the same card as /roleinfo
//   /role create, delete, rename, color, hoist, mentionable, icon, move,
//   permissions, clone, list              the roles themselves (commands/roleManage.js)
//   /nick member:@someone [nickname]      leave nickname empty to reset it
//
// /role needs Manage Roles and /nick needs Manage Nicknames (or the mod role
// for either). Nobody can hand out a role at or above their own highest role,
// or above the bot's. A role with admin or moderator permissions
// (permissions/moderatorPermissions.js) can only be given by the server owner
// or an administrator, so the mod role or a role allowed on the Permissions
// page can't promote anyone. Each change is posted in the mod-log channel.

import { InteractionContextType, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { discordLocalizations, translate } from "../i18n/i18n.js";
import { Status } from "../logs/actionLog.js";
import { hierarchyProblem } from "../moderation/checks.js";
import { buildActionLogEmbed, noModLog } from "../moderation/modLog.js";
import { isModeratorRole } from "../permissions/moderatorPermissions.js";
import { auditReason } from "../moderation/moderationService.js";
import { isPermissionError } from "../utils/discordErrors.js";
import { beginModerationCommand } from "./commandHelpers.js";
import { withDescription } from "./moderation.js";
import { addRoleManageSubcommands, createRoleManager, ROLE_MANAGE_SUBCOMMANDS } from "./roleManage.js";
import { LogRoute } from "../logs/logRoutes.js";
import { markLoggedMemberChange } from "../logs/recentIds.js";

// Discord's longest nickname.
const MAX_NICKNAME_LENGTH = 32;
// What /role in can do with the role.
export const ROLE_IN_ACTIONS = Object.freeze(["add", "remove"]);

const memberOption = (option) =>
  withDescription(option.setName("member"), "modMemberOptionDescription").setRequired(true);
const reasonOption = (option) =>
  withDescription(option.setName("reason"), "modReasonOptionDescription").setMaxLength(512);

export function buildRoleCommandData() {
  const command = new SlashCommandBuilder()
    .setName("role")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles);
  const roleOption = (option) => withDescription(option.setName("role"), "roleOptionDescription").setRequired(true);
  const data = withDescription(command, "roleCommandDescription")
    .addSubcommand((sub) =>
      withDescription(sub.setName("add"), "roleAddDescription")
        .addUserOption(memberOption)
        .addRoleOption(roleOption)
        .addStringOption(reasonOption),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("remove"), "roleRemoveDescription")
        .addUserOption(memberOption)
        .addRoleOption(roleOption)
        .addStringOption(reasonOption),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("change"), "roleChangeDescription")
        .addUserOption(memberOption)
        .addRoleOption((option) => withDescription(option.setName("add"), "roleChangeAddOptionDescription").setRequired(true))
        .addRoleOption((option) => withDescription(option.setName("remove"), "roleChangeRemoveOptionDescription").setRequired(true))
        .addStringOption(reasonOption),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("in"), "roleInDescription")
        .addRoleOption((option) => withDescription(option.setName("in-role"), "roleInInRoleOptionDescription").setRequired(true))
        .addRoleOption((option) => withDescription(option.setName("role"), "roleInRoleOptionDescription").setRequired(true))
        .addStringOption((option) =>
          withDescription(option.setName("action"), "roleInActionOptionDescription").addChoices(
            ...ROLE_IN_ACTIONS.map((value) => {
              const key = `roleInAction_${value}`;
              return { name: translate("en", key), name_localizations: discordLocalizations(key), value };
            }),
          ),
        ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("info"), "roleInfoCommandDescription")
        .addRoleOption((option) => withDescription(option.setName("role"), "roleInfoRoleOptionDescription").setRequired(true))
        .addBooleanOption((option) => withDescription(option.setName("private"), "infoPrivateOptionDescription")),
    );
  return addRoleManageSubcommands(data).toJSON();
}

export function buildNickCommandData() {
  const command = new SlashCommandBuilder()
    .setName("nick")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageNicknames);
  return withDescription(command, "nickCommandDescription")
    .addUserOption(memberOption)
    .addStringOption((option) =>
      withDescription(option.setName("nickname"), "nickOptionDescription").setMaxLength(MAX_NICKNAME_LENGTH),
    )
    .toJSON();
}

// Why `moderator` can't give or take `role`, or undefined if they can.
// `giving` is true when the role is being given: a role with admin or
// moderator permissions is then refused unless `moderator` is the owner or
// has Discord's Administrator permission (their real one, not a command grant).
export function roleProblem({ role, moderator, bot, guild, giving = false }) {
  if (role.id === guild.id) {
    return "roleEveryone";
  }
  if (role.managed) {
    return "roleManaged";
  }
  if (moderator.id !== guild.ownerId && role.position >= (moderator.roles?.highest?.position ?? 0)) {
    return "roleAboveYou";
  }
  if (role.position >= (bot?.roles?.highest?.position ?? 0)) {
    return "roleAboveBot";
  }
  if (giving && isModeratorRole(role) && moderator.id !== guild.ownerId && !moderator.permissions?.has?.(PermissionFlagsBits.Administrator)) {
    return "roleDangerous";
  }
  return undefined;
}

// Options:
//   guildSettings    for the mod role (GuildSettings)
//   modLog           posts each change in the mod-log channel (see moderation/modLog.js)
//   forcedLanguage   reply in this language for everyone (BOT_LANGUAGE)
//   massRole         the /massrole command (commands/massRole.js), which runs /role in
//   roleInfo         /roleinfo's execute (commands/infoCommands.js), which runs /role info
//   memberLoader     loads the member list for /role list
//   onModeratorAction  tells anti-nuke about roles deleted through the bot
export function createMemberToolCommands({ guildSettings, modLog = noModLog, forcedLanguage, massRole, roleInfo, memberLoader, roleCounts = null, onModeratorAction, logger }) {
  const roleManager = createRoleManager({ modLog, forcedLanguage, memberLoader, roleCounts, onModeratorAction, logger });

  // /role change: gives one role and takes another. The role is given first,
  // so the member is never left with neither; if taking the other one then
  // fails, the first is taken back.
  async function changeRoles(interaction, answer) {
    const guild = interaction.guild;
    const member = interaction.options.getMember("member");
    const addRole = interaction.options.getRole("add", true);
    const removeRole = interaction.options.getRole("remove", true);
    const values = { user: `<@${interaction.options.getUser("member", true).id}>`, add: `<@&${addRole.id}>`, remove: `<@&${removeRole.id}>` };

    if (!member) {
      return answer(Status.REFUSED, "modMemberNotFound", values);
    }
    if (addRole.id === removeRole.id) {
      return answer(Status.REFUSED, "roleTwoDifferent", values);
    }
    const memberProblem = hierarchyProblem({
      moderator: interaction.member,
      target: member,
      botId: guild.members.me?.id,
      ownerId: guild.ownerId,
    });
    if (memberProblem && memberProblem !== "modSelf") {
      return answer(Status.REFUSED, memberProblem, values);
    }
    for (const chosen of [addRole, removeRole]) {
      const problem = roleProblem({ role: chosen, moderator: interaction.member, bot: guild.members.me, guild, giving: chosen === addRole });
      if (problem) {
        return answer(Status.REFUSED, problem, { ...values, role: `<@&${chosen.id}>` });
      }
    }
    const adds = !member.roles.cache.has(addRole.id);
    const removes = member.roles.cache.has(removeRole.id);
    if (!adds && !removes) {
      return answer(Status.REFUSED, "roleChangeNothing", values);
    }

    const reason = interaction.options.getString("reason")?.trim() || undefined;
    const audit = auditReason(interaction.user, reason);
    let added = false;
    try {
      markLoggedMemberChange(guild.id, member.id);
      if (adds) {
        await member.roles.add(addRole.id, audit);
        added = true;
      }
      if (removes) {
        await member.roles.remove(removeRole.id, audit);
      }
    } catch (error) {
      if (added) {
        await member.roles.remove(addRole.id, audit).catch(() => {});
      }
      if (!isPermissionError(error)) {
        throw error;
      }
      return answer(Status.FAILED, "roleBotMissingPermission", values);
    }

    await modLog.post(guild, () => ({
      embed: buildActionLogEmbed({
        moderator: interaction.user,
        summary: `**Roles changed** · <@${member.id}>`,
        lines: [
          ...(adds ? [`Added: <@&${addRole.id}>`] : []),
          ...(removes ? [`Removed: <@&${removeRole.id}>`] : []),
          ...(reason ? [`Reason: ${reason}`] : []),
        ],
        color: 0x9b59b6,
      }),
    }), { route: LogRoute.ROLE_CHANGE });
    return answer(Status.SUCCESS, adds && removes ? "roleChanged" : adds ? "roleChangedOnlyAdded" : "roleChangedOnlyRemoved", values);
  }

  async function role(interaction) {
    // /role in has its own start (a Confirm button, then one job per server).
    const subcommand = interaction.options.getSubcommand();
    if (subcommand === "in") {
      return massRole.roleIn(interaction);
    }
    // /role info is /roleinfo, which anyone may use.
    if (subcommand === "info" && roleInfo) {
      return roleInfo(interaction);
    }
    const context = beginModerationCommand(interaction, {
      permission: PermissionFlagsBits.ManageRoles,
      permissionKey: "permManageRoles",
      guildSettings,
      forcedLanguage,
    });
    const { answer, refusal } = context;
    if (refusal) {
      return refusal();
    }
    if (ROLE_MANAGE_SUBCOMMANDS.includes(subcommand)) {
      return roleManager.execute(interaction, context);
    }
    if (interaction.options.getSubcommand() === "change") {
      return changeRoles(interaction, answer);
    }
    const guild = interaction.guild;
    const member = interaction.options.getMember("member");
    const chosenRole = interaction.options.getRole("role", true);
    const adding = interaction.options.getSubcommand() === "add";
    const values = { user: `<@${interaction.options.getUser("member", true).id}>`, role: `<@&${chosenRole.id}>` };

    if (!member) {
      return answer(Status.REFUSED, "modMemberNotFound", values);
    }
    // Moderators may change their own roles (below their top role), but not
    // those of anyone at or above them.
    const memberProblem = hierarchyProblem({
      moderator: interaction.member,
      target: member,
      botId: guild.members.me?.id,
      ownerId: guild.ownerId,
    });
    if (memberProblem && memberProblem !== "modSelf") {
      return answer(Status.REFUSED, memberProblem, values);
    }
    const problem = roleProblem({ role: chosenRole, moderator: interaction.member, bot: guild.members.me, guild, giving: adding });
    if (problem) {
      return answer(Status.REFUSED, problem, values);
    }
    if (member.roles.cache.has(chosenRole.id) === adding) {
      return answer(Status.REFUSED, adding ? "roleAlreadyHas" : "roleNotHas", values);
    }

    const reason = interaction.options.getString("reason")?.trim() || undefined;
    try {
      const audit = auditReason(interaction.user, reason);
      markLoggedMemberChange(guild.id, member.id);
      await (adding ? member.roles.add(chosenRole.id, audit) : member.roles.remove(chosenRole.id, audit));
    } catch (error) {
      if (!isPermissionError(error)) {
        throw error;
      }
      return answer(Status.FAILED, "roleBotMissingPermission", values);
    }

    await modLog.post(guild, () => ({
      embed: buildActionLogEmbed({
        moderator: interaction.user,
        summary: `**Role ${adding ? "added" : "removed"}** · <@&${chosenRole.id}> ${adding ? "to" : "from"} <@${member.id}>`,
        lines: reason ? [`Reason: ${reason}`] : [],
        color: 0x9b59b6,
      }),
    }), { route: LogRoute.ROLE_CHANGE });
    return answer(Status.SUCCESS, adding ? "roleAdded" : "roleRemoved", values);
  }

  async function nick(interaction) {
    const { answer, refusal } = beginModerationCommand(interaction, {
      permission: PermissionFlagsBits.ManageNicknames,
      permissionKey: "permManageNicknames",
      guildSettings,
      forcedLanguage,
    });
    if (refusal) {
      return refusal();
    }
    const guild = interaction.guild;
    const member = interaction.options.getMember("member");
    const values = { user: `<@${interaction.options.getUser("member", true).id}>` };
    if (!member) {
      return answer(Status.REFUSED, "modMemberNotFound", values);
    }
    let problem = hierarchyProblem({
      moderator: interaction.member,
      target: member,
      bot: guild.members.me,
      ownerId: guild.ownerId,
    });
    if (problem === "modSelf") {
      // Renaming yourself is fine; Discord still needs the bot above you, and
      // nobody can rename the owner.
      const botPosition = guild.members.me?.roles?.highest?.position ?? 0;
      problem =
        member.id === guild.ownerId
          ? "modOwner"
          : botPosition <= (member.roles?.highest?.position ?? 0)
            ? "modBotLower"
            : undefined;
    }
    if (problem) {
      return answer(Status.REFUSED, problem, values);
    }

    const nickname = interaction.options.getString("nickname")?.trim() || null;
    const before = member.nickname;
    try {
      markLoggedMemberChange(interaction.guildId, member.id);
      await member.setNickname(nickname, auditReason(interaction.user, "Nickname change"));
    } catch (error) {
      if (!isPermissionError(error)) {
        throw error;
      }
      return answer(Status.FAILED, "nickBotMissingPermission", values);
    }

    const shown = (name) => (name ? `\`${name.replace(/`/g, "'")}\`` : "*none*");
    await modLog.post(guild, () => ({
      embed: buildActionLogEmbed({
        moderator: interaction.user,
        summary: `**Nickname changed** · <@${member.id}>`,
        lines: [`${shown(before)} → ${shown(nickname)}`],
        color: 0x9b59b6,
      }),
    }), { route: LogRoute.NICKNAME_CHANGE });
    return nickname
      ? answer(Status.SUCCESS, "nickSet", { ...values, nickname })
      : answer(Status.SUCCESS, "nickReset", values);
  }

  return [
    {
      name: "role",
      data: buildRoleCommandData(),
      execute: role,
      autocomplete: roleManager.autocomplete,
      componentPrefixes: roleManager.componentPrefixes,
    },
    { name: "nick", data: buildNickCommandData(), execute: nick },
  ];
}
