// Giving or taking one role from many members at once:
//
//   /massrole add role who [has-role]      who: humans, bots or everyone
//   /massrole remove role who [has-role]   has-role: only members who have that role too
//   /massrole cancel                       stops the one running in this server
//   /role in in-role role [action]         the same for every member who has in-role,
//                                          after a Confirm button that shows how many
//
// Needs Manage Roles or the mod role, with the same role checks as /role (not
// @everyone, not a bot's role, below your highest role and the bot's). Only
// the server owner can hand out a role with admin or moderator powers this
// way. One job runs per server; Discord lets a bot change roughly one member
// a second, so big servers take a while. The reply shows the progress for as
// long as Discord allows (15 minutes); the final count is also posted in the
// mod-log channel. A restart stops a running job.

import { randomBytes } from "node:crypto";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { createMemberLoader } from "../guilds/memberCache.js";
import { discordLocalizations, pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { buildActionLogEmbed, noModLog } from "../moderation/modLog.js";
import { auditReason } from "../moderation/moderationService.js";
import { getDiscordErrorCode, isPermissionError } from "../utils/discordErrors.js";
import { beginModerationCommand } from "./commandHelpers.js";
import { roleProblem } from "./memberTools.js";
import { withDescription } from "./moderation.js";
import { LogRoute } from "../logs/logRoutes.js";
import { markLoggedMemberChange } from "../logs/recentIds.js";

export const WHO = Object.freeze({ HUMANS: "humans", BOTS: "bots", EVERYONE: "everyone" });

// Roles only the owner may give to many members at once.
export const POWERFUL_PERMISSIONS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageWebhooks,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.MentionEveryone,
];

// How often the progress in the reply is updated, and when to stop updating
// it (Discord lets a reply be edited for 15 minutes).
const PROGRESS_EVERY_MS = 10_000;
const REPLY_EDITABLE_MS = 14 * 60_000;
// Discord error codes for a member who left or a role that was deleted.
const UNKNOWN_MEMBER = 10007;
const UNKNOWN_ROLE = 10011;
// The Confirm and Cancel buttons of /role in: "rolein:<token>:go|cancel".
export const ROLE_IN_PREFIX = "rolein:";
// How long the Confirm button works.
const CONFIRM_MS = 5 * 60_000;
// Roughly how many members Discord lets the bot change in a minute.
const CHANGES_PER_MINUTE = 60;

export function buildMassRoleCommandData() {
  const command = new SlashCommandBuilder()
    .setName("massrole")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles);
  const options = (sub) =>
    sub
      .addRoleOption((option) => withDescription(option.setName("role"), "massRoleRoleOptionDescription").setRequired(true))
      .addStringOption((option) =>
        withDescription(option.setName("who"), "massRoleWhoOptionDescription")
          .setRequired(true)
          .addChoices(
            ...Object.values(WHO).map((value) => {
              const key = `massRoleWho_${value}`;
              return { name: translate("en", key), name_localizations: discordLocalizations(key), value };
            }),
          ),
      )
      .addRoleOption((option) => withDescription(option.setName("has-role"), "massRoleHasRoleOptionDescription"));
  return withDescription(command, "massRoleCommandDescription")
    .addSubcommand((sub) => options(withDescription(sub.setName("add"), "massRoleAddDescription")))
    .addSubcommand((sub) => options(withDescription(sub.setName("remove"), "massRoleRemoveDescription")))
    .addSubcommand((sub) => withDescription(sub.setName("cancel"), "massRoleCancelDescription"))
    .toJSON();
}

// The members a job changes, from the member cache.
export function pickTargets(members, { roleId, adding, who, hasRoleId }) {
  return [...members].filter((member) => {
    if (who === WHO.HUMANS && member.user?.bot) {
      return false;
    }
    if (who === WHO.BOTS && !member.user?.bot) {
      return false;
    }
    if (hasRoleId && !member.roles.cache.has(hasRoleId)) {
      return false;
    }
    return member.roles.cache.has(roleId) !== adding;
  });
}

// Runs a job: changes each member in turn, skipping members who left, and
// stops on cancel or when the bot loses the permission. Returns the counts.
export async function runMassRole({ members, roleId, adding, reason, job, onProgress = () => {} }) {
  const counts = { done: 0, skipped: 0, failed: 0, total: members.length, stopped: null };
  for (const member of members) {
    if (job.cancelled) {
      counts.stopped = "cancelled";
      break;
    }
    try {
      markLoggedMemberChange(member.guild?.id, member.id);
      await (adding ? member.roles.add(roleId, reason) : member.roles.remove(roleId, reason));
      counts.done += 1;
    } catch (error) {
      const code = getDiscordErrorCode(error);
      if (code === UNKNOWN_MEMBER) {
        counts.skipped += 1;
      } else if (code === UNKNOWN_ROLE) {
        counts.stopped = "roleDeleted";
        break;
      } else if (isPermissionError(error)) {
        counts.stopped = "noPermission";
        break;
      } else {
        counts.failed += 1;
      }
    }
    await onProgress(counts);
  }
  return counts;
}

// Options:
//   guildSettings    for the mod role
//   modLog           posts the result in the mod-log channel
//   forcedLanguage
//   memberLoader     guilds/memberCache.js (one is made if left out)
//   now              for tests
//
// The command object also has `roleIn`, which /role runs for `/role in`
// (commands/memberTools.js), so both share the one job per server.
export function createMassRoleCommand({ guildSettings, modLog = noModLog, forcedLanguage, memberLoader = createMemberLoader(), now = Date.now }) {
  // guildId -> { cancelled, startedBy }
  const jobs = new Map();
  // /role in confirmations waiting for their button: token -> entry.
  const pending = new Map();

  const minutesFor = (count) => Math.max(1, Math.ceil(count / CHANGES_PER_MINUTE));
  const show = (interaction, content, components = []) => interaction.editReply({ content, components, allowedMentions: { parse: [] } });

  // Why this change can't start, as a reply key, or undefined when it can.
  function jobProblem({ guild, moderator, role, hasRole, adding }) {
    if (jobs.has(guild.id)) {
      return "massRoleBusy";
    }
    const problem = roleProblem({ role, moderator, bot: guild.members.me, guild });
    if (problem) {
      return problem;
    }
    if (adding && moderator.id !== guild.ownerId && POWERFUL_PERMISSIONS.some((flag) => role.permissions?.has(flag))) {
      return "massRoleTooPowerful";
    }
    if (hasRole && hasRole.id === role.id) {
      return "massRoleSameRole";
    }
    return undefined;
  }

  // Runs the change and reports it. `begin` acknowledges the interaction;
  // after it the reply is edited. Checks (jobProblem) come first, by the caller.
  async function runJob({ interaction, role, hasRole, who, adding, text, answer, begin }) {
    const guild = interaction.guild;
    const values = { role: `<@&${role.id}>` };
    const job = { cancelled: false, startedBy: interaction.user.id };
    jobs.set(guild.id, job);
    try {
      await begin(text("massRoleLoading"));
      const loaded = await memberLoader.loadAll(guild, { timeMs: 120_000 });
      if (!loaded) {
        return await answer(Status.FAILED, "massRoleNoMemberList");
      }
      const targets = pickTargets(guild.members.cache.values(), { roleId: role.id, adding, who, hasRoleId: hasRole?.id });
      if (targets.length === 0) {
        return await answer(Status.SUCCESS, "massRoleNobody", values);
      }

      const started = now();
      let lastProgress = started;
      const progressValues = (counts) => ({
        ...values,
        done: counts.done + counts.skipped + counts.failed,
        total: counts.total,
        minutes: minutesFor(counts.total - counts.done - counts.skipped - counts.failed),
      });
      await show(interaction, text(adding ? "massRoleAdding" : "massRoleRemoving", progressValues({ done: 0, skipped: 0, failed: 0, total: targets.length })));

      const counts = await runMassRole({
        members: targets,
        roleId: role.id,
        adding,
        reason: auditReason(interaction.user, adding ? "Mass role add" : "Mass role remove"),
        job,
        onProgress: async (current) => {
          const time = now();
          if (time - lastProgress < PROGRESS_EVERY_MS || time - started > REPLY_EDITABLE_MS) {
            return;
          }
          lastProgress = time;
          await show(interaction, text(adding ? "massRoleAdding" : "massRoleRemoving", progressValues(current))).catch(() => {});
        },
      });

      const doneKey =
        counts.stopped === "cancelled"
          ? "massRoleCancelled"
          : counts.stopped === "noPermission"
            ? "massRoleLostPermission"
            : counts.stopped === "roleDeleted"
              ? "massRoleRoleDeleted"
              : adding
                ? "massRoleAddedDone"
                : "massRoleRemovedDone";
      const doneValues = { ...values, done: counts.done, total: counts.total, skipped: counts.skipped, failed: counts.failed };
      await modLog.post(guild, () => ({
        embed: buildActionLogEmbed({
          moderator: interaction.user,
          summary: `**Mass role ${adding ? "add" : "remove"}** · <@&${role.id}>`,
          lines: [
            `Who: ${who}${hasRole ? ` with <@&${hasRole.id}>` : ""}`,
            `Changed ${counts.done} of ${counts.total}${counts.skipped ? `, ${counts.skipped} left the server` : ""}${counts.failed ? `, ${counts.failed} failed` : ""}`,
            ...(counts.stopped ? [`Stopped: ${counts.stopped}`] : []),
          ],
          color: 0x9b59b6,
        }),
      }), { route: LogRoute.MASS_ROLE });
      const status = counts.stopped && counts.stopped !== "cancelled" ? Status.FAILED : Status.SUCCESS;
      if (now() - started > REPLY_EDITABLE_MS) {
        // The reply can't be edited any more; the mod log has the result.
        return result(status, doneKey, doneValues);
      }
      return await answer(status, doneKey, doneValues);
    } finally {
      jobs.delete(guild.id);
    }
  }

  async function execute(interaction) {
    const { text, answer, refusal } = beginModerationCommand(interaction, {
      permission: PermissionFlagsBits.ManageRoles,
      permissionKey: "permManageRoles",
      guildSettings,
      forcedLanguage,
    });
    if (refusal) {
      return refusal();
    }
    const guild = interaction.guild;
    const subcommand = interaction.options.getSubcommand();

    if (subcommand === "cancel") {
      const job = jobs.get(guild.id);
      if (!job) {
        return answer(Status.REFUSED, "massRoleNothingRunning");
      }
      job.cancelled = true;
      return answer(Status.SUCCESS, "massRoleCancelling");
    }

    const role = interaction.options.getRole("role", true);
    const hasRole = interaction.options.getRole("has-role");
    const who = interaction.options.getString("who", true);
    const adding = subcommand === "add";

    const problem = jobProblem({ guild, moderator: interaction.member, role, hasRole, adding });
    if (problem) {
      return answer(Status.REFUSED, problem, { role: `<@&${role.id}>` });
    }
    return runJob({
      interaction,
      role,
      hasRole,
      who,
      adding,
      text,
      answer,
      begin: async (content) => {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await show(interaction, content);
      },
    });
  }

  // --- /role in -------------------------------------------------------------------

  function remember(entry) {
    for (const [token, old] of pending) {
      if (now() - old.createdAt > CONFIRM_MS) {
        pending.delete(token);
      }
    }
    const token = randomBytes(6).toString("hex");
    pending.set(token, { ...entry, createdAt: now() });
    return token;
  }

  // /role in: checks, counts the members and asks with a Confirm button.
  async function roleIn(interaction) {
    const { language, text, answer, refusal } = beginModerationCommand(interaction, {
      permission: PermissionFlagsBits.ManageRoles,
      permissionKey: "permManageRoles",
      guildSettings,
      forcedLanguage,
    });
    if (refusal) {
      return refusal();
    }
    const guild = interaction.guild;
    const inRole = interaction.options.getRole("in-role", true);
    const role = interaction.options.getRole("role", true);
    const adding = interaction.options.getString("action") !== "remove";
    const values = { role: `<@&${role.id}>`, inRole: `<@&${inRole.id}>` };

    if (inRole.id === guild.id) {
      return answer(Status.REFUSED, "roleInEveryone");
    }
    const problem = jobProblem({ guild, moderator: interaction.member, role, hasRole: inRole, adding });
    if (problem) {
      return answer(Status.REFUSED, problem === "massRoleSameRole" ? "roleTwoDifferent" : problem, values);
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await show(interaction, text("massRoleLoading"));
    if (!(await memberLoader.loadAll(guild, { timeMs: 120_000 }))) {
      return answer(Status.FAILED, "massRoleNoMemberList");
    }
    const count = pickTargets(guild.members.cache.values(), { roleId: role.id, adding, who: WHO.EVERYONE, hasRoleId: inRole.id }).length;
    if (count === 0) {
      return answer(Status.SUCCESS, "massRoleNobody", values);
    }

    const token = remember({ guildId: guild.id, userId: interaction.user.id, roleId: role.id, inRoleId: inRole.id, adding });
    const confirmValues = { ...values, count, minutes: minutesFor(count) };
    const key = adding ? "roleInConfirmAdd" : "roleInConfirmRemove";
    await show(interaction, text(key, confirmValues), [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`${ROLE_IN_PREFIX}${token}:go`).setStyle(ButtonStyle.Danger).setLabel(translate(language, "roleConfirmButton")),
        new ButtonBuilder().setCustomId(`${ROLE_IN_PREFIX}${token}:cancel`).setStyle(ButtonStyle.Secondary).setLabel(translate(language, "cleanupCancel")),
      ),
    ]);
    return result(Status.SUCCESS, key, confirmValues);
  }

  // The Confirm or Cancel button under a /role in question.
  async function handleRoleInButton(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const text = (key, values) => translate(language, key, values);
    // Replaces the question (and its buttons) with the answer.
    const answer = async (status, key, values = {}) => {
      const payload = { content: text(key, values), components: [], allowedMentions: { parse: [] } };
      await (interaction.deferred || interaction.replied ? interaction.editReply(payload) : interaction.update(payload));
      return result(status, key, values);
    };

    const match = /^([0-9a-f]{12}):(go|cancel)$/.exec((interaction.customId ?? "").slice(ROLE_IN_PREFIX.length));
    const entry = match && pending.get(match[1]);
    if (match) {
      pending.delete(match[1]);
    }
    if (match?.[2] !== "go") {
      return answer(Status.SUCCESS, "cleanupCancelled");
    }
    if (!entry || now() - entry.createdAt > CONFIRM_MS || entry.guildId !== interaction.guildId || entry.userId !== interaction.user.id) {
      return answer(Status.REFUSED, "cleanupExpired");
    }

    // The roles may have changed while the question was open, so check again.
    const guild = interaction.guild;
    const role = guild.roles.cache.get(entry.roleId);
    const inRole = guild.roles.cache.get(entry.inRoleId);
    if (!role || !inRole) {
      return answer(Status.REFUSED, "roleInRoleGone");
    }
    const { adding } = entry;
    const problem = jobProblem({ guild, moderator: interaction.member, role, hasRole: inRole, adding });
    if (problem) {
      return answer(Status.REFUSED, problem, { role: `<@&${role.id}>` });
    }
    return runJob({
      interaction,
      role,
      hasRole: inRole,
      who: WHO.EVERYONE,
      adding,
      text,
      answer,
      begin: (content) => interaction.update({ content, components: [], allowedMentions: { parse: [] } }),
    });
  }

  return {
    name: "massrole",
    data: buildMassRoleCommandData(),
    execute,
    roleIn,
    componentPrefixes: { [ROLE_IN_PREFIX]: { label: "Mass role confirmation", handle: handleRoleInButton } },
  };
}
