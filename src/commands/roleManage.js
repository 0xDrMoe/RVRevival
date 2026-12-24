// Managing the server's roles themselves, as subcommands of /role
// (commands/memberTools.js holds the ones that change a member's roles):
//
//   /role create name [color] [hoist] [mentionable] [reason]
//   /role delete role [reason]            asks with a Confirm button first
//   /role rename role name
//   /role color role color                a hex code, an RGB value or "none"
//   /role hoist role [on]                 left out, `on` flips the setting
//   /role mentionable role [on]
//   /role icon role [emoji] [image] [remove]    needs server boost level 2
//   /role move role where target          just above or below another role
//   /role permissions role action permission    give or take one permission
//   /role clone role [name]
//   /role list                            every role with its member count
//
// The rules, on top of Discord's own:
// - Only members who really have Manage Roles may use these (the mod role or a
//   grant on the Permissions page is enough for /role add and /role remove,
//   but not for these).
// - Nobody can touch a role at or above their own highest role, or the bot's;
//   @everyone and roles that belong to a bot or integration are left alone.
// - New roles start with no permissions. Administrator can never be given
//   here. Nobody can give a permission they don't have, and admin or moderator
//   permissions (permissions/moderatorPermissions.js) only by the server owner
//   or an administrator. The same holds for the permissions a copy would get.
// - Deleting a role counts toward the anti-nuke limit of whoever asked.
// Every change is posted in the mod-log channel with who did it.

import { randomBytes } from "node:crypto";
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, escapeMarkdown, MessageFlags, PermissionFlagsBits } from "discord.js";
import { hexToInt, intToHex, parseColor } from "../colors/colors.js";
import { discordLocalizations, pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { LogRoute } from "../logs/logRoutes.js";
import { buildActionLogEmbed, noModLog } from "../moderation/modLog.js";
import { auditReason } from "../moderation/moderationService.js";
import { permissionName } from "../permissions/botAccess.js";
import { MODERATOR_PERMISSION_BITS } from "../permissions/moderatorPermissions.js";
import { isPermissionError, isRoleLimitError } from "../utils/discordErrors.js";
import { withDescription } from "./moderation.js";

// Discord's limits.
export const MAX_ROLE_NAME_LENGTH = 100;
export const MAX_ROLES = 250;
export const MAX_ICON_BYTES = 256 * 1024;
const ICON_TYPES = ["image/png", "image/jpeg", "image/webp"];
// The same, as the file picker's filter. The picker is a convenience: the
// file is still checked when it arrives.
const ICON_FILE_TYPES = [".png", ".jpg", ".jpeg", ".webp"];
const ICON_FEATURE = "ROLE_ICONS";
const MAX_CHOICES = 25;

// The Confirm and Cancel buttons of /role delete: "roledel:<token>:go|cancel".
export const ROLE_DELETE_PREFIX = "roledel:";
const CONFIRM_MS = 5 * 60 * 1000;

export const MOVE_WHERE = Object.freeze(["above", "below"]);
export const PERMISSION_ACTIONS = Object.freeze(["grant", "revoke"]);
// Every permission by its discord.js name ("ManageMessages"), deprecated doubles left out.
export const PERMISSION_NAMES = Object.freeze(
  Object.keys(PermissionFlagsBits).filter((name) => !["ManageEmojisAndStickers"].includes(name)),
);

export const ROLE_MANAGE_SUBCOMMANDS = Object.freeze([
  "create",
  "delete",
  "rename",
  "color",
  "hoist",
  "mentionable",
  "icon",
  "move",
  "permissions",
  "clone",
  "list",
]);

const LOG_COLOR = 0x9b59b6;

const choicesOf = (values, prefix) =>
  values.map((value) => {
    const key = `${prefix}${value}`;
    return { name: translate("en", key), name_localizations: discordLocalizations(key), value };
  });

// Adds the subcommands above to the /role builder.
export function addRoleManageSubcommands(command) {
  const roleOption = (option) => withDescription(option.setName("role"), "roleOptionDescription").setRequired(true);
  const nameOption = (key, required) => (option) =>
    withDescription(option.setName("name"), key).setRequired(required).setMinLength(1).setMaxLength(MAX_ROLE_NAME_LENGTH);
  const colorOption = (required) => (option) =>
    withDescription(option.setName("color"), "roleColorOptionDescription").setRequired(required).setMaxLength(20);
  const reasonOption = (option) => withDescription(option.setName("reason"), "modReasonOptionDescription").setMaxLength(512);
  const onOption = (option) => withDescription(option.setName("on"), "roleOnOptionDescription");

  return command
    .addSubcommand((sub) =>
      withDescription(sub.setName("create"), "roleCreateDescription")
        .addStringOption(nameOption("roleNameOptionDescription", true))
        .addStringOption(colorOption(false))
        .addBooleanOption((option) => withDescription(option.setName("hoist"), "roleHoistOptionDescription"))
        .addBooleanOption((option) => withDescription(option.setName("mentionable"), "roleMentionableOptionDescription"))
        .addStringOption(reasonOption),
    )
    .addSubcommand((sub) => withDescription(sub.setName("delete"), "roleDeleteDescription").addRoleOption(roleOption).addStringOption(reasonOption))
    .addSubcommand((sub) =>
      withDescription(sub.setName("rename"), "roleRenameDescription").addRoleOption(roleOption).addStringOption(nameOption("roleNewNameOptionDescription", true)),
    )
    .addSubcommand((sub) => withDescription(sub.setName("color"), "roleColorDescription").addRoleOption(roleOption).addStringOption(colorOption(true)))
    .addSubcommand((sub) => withDescription(sub.setName("hoist"), "roleHoistDescription").addRoleOption(roleOption).addBooleanOption(onOption))
    .addSubcommand((sub) => withDescription(sub.setName("mentionable"), "roleMentionableDescription").addRoleOption(roleOption).addBooleanOption(onOption))
    .addSubcommand((sub) =>
      withDescription(sub.setName("icon"), "roleIconDescription")
        .addRoleOption(roleOption)
        .addStringOption((option) => withDescription(option.setName("emoji"), "roleIconEmojiOptionDescription").setMaxLength(80))
        .addAttachmentOption((option) => withDescription(option.setName("image"), "roleIconImageOptionDescription").setFileTypes(...ICON_FILE_TYPES))
        .addBooleanOption((option) => withDescription(option.setName("remove"), "roleIconRemoveOptionDescription")),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("move"), "roleMoveDescription")
        .addRoleOption(roleOption)
        .addStringOption((option) =>
          withDescription(option.setName("where"), "roleMoveWhereOptionDescription").setRequired(true).addChoices(...choicesOf(MOVE_WHERE, "roleMove_")),
        )
        .addRoleOption((option) => withDescription(option.setName("target"), "roleMoveTargetOptionDescription").setRequired(true)),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("permissions"), "rolePermissionsDescription")
        .addRoleOption(roleOption)
        .addStringOption((option) =>
          withDescription(option.setName("action"), "rolePermActionOptionDescription")
            .setRequired(true)
            .addChoices(...choicesOf(PERMISSION_ACTIONS, "rolePermAction_")),
        )
        .addStringOption((option) =>
          withDescription(option.setName("permission"), "rolePermissionOptionDescription").setRequired(true).setAutocomplete(true).setMaxLength(100),
        ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("clone"), "roleCloneDescription").addRoleOption(roleOption).addStringOption(nameOption("roleCloneNameOptionDescription", false)),
    )
    .addSubcommand((sub) => withDescription(sub.setName("list"), "roleListDescription"));
}

// --- Rules ------------------------------------------------------------------------

const topPosition = (member) => member?.roles?.highest?.position ?? 0;
const isOwner = (member, guild) => member.id === guild.ownerId;
const isAdministrator = (member, guild) => isOwner(member, guild) || Boolean(member.permissions?.has?.(PermissionFlagsBits.Administrator));

// The member's own Manage Roles permission: the mod role or a grant on the
// dashboard's Permissions page doesn't count.
const hasManageRoles = (member) => Boolean(member?.permissions?.has?.(PermissionFlagsBits.ManageRoles));

// A role's permissions as a bigint, from a discord.js Role or plain test data.
export function permissionBits(role) {
  const permissions = role?.permissions;
  return BigInt(permissions?.bitfield ?? permissions ?? 0);
}

// The names of the permissions in `bits`.
export const namesOf = (bits) => PERMISSION_NAMES.filter((name) => (bits & PermissionFlagsBits[name]) !== 0n);

// Why `moderator` can't edit or delete `role`, or undefined if they can.
export function manageProblem({ role, moderator, bot, guild }) {
  if (role.id === guild.id) {
    return "roleManageEveryone";
  }
  if (role.managed) {
    return "roleManageManaged";
  }
  if (!isOwner(moderator, guild) && role.position >= topPosition(moderator)) {
    return "roleAboveYou";
  }
  if (role.position >= topPosition(bot)) {
    return "roleAboveBot";
  }
  return undefined;
}

// Why `moderator` can't give a role the permissions in `bits`, as
// { key, bits } (the permissions in the way), or undefined if they can.
// `bot` must hold them too, or Discord refuses.
export function grantProblem({ bits, moderator, bot, guild }) {
  if ((bits & PermissionFlagsBits.Administrator) !== 0n) {
    return { key: "Administrator", bits: PermissionFlagsBits.Administrator };
  }
  const has = (member, bit) => Boolean(member?.permissions?.has?.(bit));
  const missingFrom = (member) => PERMISSION_NAMES.reduce((sum, name) => ((bits & PermissionFlagsBits[name]) !== 0n && !has(member, PermissionFlagsBits[name]) ? sum | PermissionFlagsBits[name] : sum), 0n);
  if (!isOwner(moderator, guild)) {
    const lacking = missingFrom(moderator);
    if (lacking !== 0n) {
      return { key: "YouLack", bits: lacking };
    }
  }
  const staff = bits & MODERATOR_PERMISSION_BITS;
  if (staff !== 0n && !isAdministrator(moderator, guild)) {
    return { key: "StaffOnly", bits: staff };
  }
  const botLacking = missingFrom(bot);
  if (botLacking !== 0n) {
    return { key: "BotLacks", bits: botLacking };
  }
  return undefined;
}

// Where `role` must go to sit just above or below `target`, as a position
// (Discord shifts the roles in between).
export function positionNextTo(role, target, where) {
  if (where === "above") {
    return role.position < target.position ? target.position : target.position + 1;
  }
  return role.position < target.position ? target.position - 1 : target.position;
}

// The colour typed for a role: { value } (0 = no colour) or undefined.
export function readRoleColor(text) {
  const value = String(text ?? "").trim().toLowerCase();
  if (["none", "default", "off", "remove", "0"].includes(value)) {
    return { value: 0 };
  }
  const hex = parseColor(value);
  return hex ? { value: hexToInt(hex) } : undefined;
}

// The emoji typed for a role icon: { unicodeEmoji } for a standard emoji,
// { icon: url } for a server emoji, or undefined.
export function readIconEmoji(text) {
  const value = String(text ?? "").trim();
  const custom = /^<a?:\w{2,32}:(\d{17,20})>$/.exec(value);
  if (custom) {
    return { icon: `https://cdn.discordapp.com/emojis/${custom[1]}.png?size=128` };
  }
  if (value.length > 0 && value.length <= 32 && /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[‍️⃣#*0-9]|\p{Emoji_Modifier})+$/u.test(value) && /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u.test(value)) {
    return { unicodeEmoji: value };
  }
  return undefined;
}

// Options:
//   modLog             posts each change in the mod-log channel
//   forcedLanguage     reply in this language for everyone (BOT_LANGUAGE)
//   memberLoader       loads the member list for /role list's counts, when
//                      Discord's own counts (roleCounts) can't be read
//   roleCounts         members per role from Discord (members/roleCounts.js)
//   onModeratorAction  (guild, moderatorId, "roleDelete") after a role is
//                      deleted, so anti-nuke counts deletions done through the bot
//   now                the clock (replaceable in tests)
export function createRoleManager({ modLog = noModLog, forcedLanguage, memberLoader, roleCounts = null, onModeratorAction, logger, now = Date.now }) {
  // token -> { guildId, userId, roleId, reason, createdAt }
  const pending = new Map();

  const mention = (role) => `<@&${role.id}>`;
  const plainName = (name) => `\`${String(name).replace(/`/g, "'")}\``;

  function log(guild, user, summary, lines = []) {
    return modLog.post(guild, () => ({ embed: buildActionLogEmbed({ moderator: user, summary, lines: lines.filter(Boolean), color: LOG_COLOR }) }), {
      route: LogRoute.ROLE_CHANGE,
    });
  }

  // Runs a change on Discord; a missing permission becomes a reply.
  async function attempt(answer, change) {
    try {
      return { value: await change() };
    } catch (error) {
      if (isRoleLimitError(error)) {
        return { outcome: await answer(Status.FAILED, "roleCreateLimit", { max: MAX_ROLES }) };
      }
      if (!isPermissionError(error)) {
        throw error;
      }
      return { outcome: await answer(Status.FAILED, "roleManageBotMissingPermission") };
    }
  }

  // The role option, checked: { role } or { outcome } when it's refused.
  async function editableRole(interaction, answer) {
    const role = interaction.options.getRole("role", true);
    const guild = interaction.guild;
    const problem = manageProblem({ role, moderator: interaction.member, bot: guild.members.me, guild });
    return problem ? { outcome: await answer(Status.REFUSED, problem, { role: mention(role) }) } : { role };
  }

  const reasonOf = (interaction) => interaction.options.getString("reason")?.trim() || undefined;

  async function create(interaction, { answer }) {
    const guild = interaction.guild;
    const name = interaction.options.getString("name", true).trim();
    if (!name) {
      return answer(Status.REFUSED, "roleNameEmpty");
    }
    const typedColor = interaction.options.getString("color");
    const color = typedColor === null ? { value: 0 } : readRoleColor(typedColor);
    if (!color) {
      return answer(Status.REFUSED, "roleColorInvalid", { value: plainName(typedColor) });
    }
    if (guild.roles.cache.size >= MAX_ROLES) {
      return answer(Status.REFUSED, "roleCreateLimit", { max: MAX_ROLES });
    }
    const hoist = interaction.options.getBoolean("hoist") ?? false;
    const mentionable = interaction.options.getBoolean("mentionable") ?? false;
    const reason = reasonOf(interaction);
    const { value: role, outcome } = await attempt(answer, () =>
      guild.roles.create({
        name,
        colors: { primaryColor: color.value },
        hoist,
        mentionable,
        // No permissions: the API would otherwise copy @everyone's.
        permissions: [],
        reason: auditReason(interaction.user, reason ?? "Role created"),
      }),
    );
    if (outcome) {
      return outcome;
    }
    await log(guild, interaction.user, `**Role created** · ${mention(role)}`, [
      `Name: ${plainName(name)}`,
      color.value ? `Colour: \`${intToHex(color.value)}\`` : null,
      hoist ? "Shown separately: yes" : null,
      mentionable ? "Mentionable: yes" : null,
      reason ? `Reason: ${reason}` : null,
    ]);
    return answer(Status.SUCCESS, "roleCreated", { role: mention(role) });
  }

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

  // /role delete: checks, then asks with a Confirm button.
  async function askDelete(interaction, { answer, language }) {
    const { role, outcome } = await editableRole(interaction, answer);
    if (outcome) {
      return outcome;
    }
    const token = remember({ guildId: interaction.guildId, userId: interaction.user.id, roleId: role.id, reason: reasonOf(interaction) });
    // Discord's own count is exact; the members the bot happens to hold are not.
    const holders = roleCounts ? await roleCounts.count(interaction.guild, role.id) : null;
    const values = { role: mention(role), count: holders ?? role.members?.size ?? 0 };
    await interaction.reply({
      content: translate(language, "roleDeleteConfirm", values),
      components: [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`${ROLE_DELETE_PREFIX}${token}:go`).setStyle(ButtonStyle.Danger).setLabel(translate(language, "roleDeleteButton")),
          new ButtonBuilder().setCustomId(`${ROLE_DELETE_PREFIX}${token}:cancel`).setStyle(ButtonStyle.Secondary).setLabel(translate(language, "cleanupCancel")),
        ),
      ],
      allowedMentions: { parse: [] },
      flags: MessageFlags.Ephemeral,
    });
    return result(Status.SUCCESS, "roleDeleteConfirm", values);
  }

  // The Confirm or Cancel button under a /role delete question.
  async function handleDeleteButton(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    // Replaces the question (and its buttons) with the answer.
    const answer = async (status, key, values = {}) => {
      const payload = { content: translate(language, key, values), components: [], allowedMentions: { parse: [] } };
      await (interaction.deferred || interaction.replied ? interaction.editReply(payload) : interaction.update(payload));
      return result(status, key, values);
    };

    const match = /^([0-9a-f]{12}):(go|cancel)$/.exec((interaction.customId ?? "").slice(ROLE_DELETE_PREFIX.length));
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
    // Things may have changed while the question was open, so check again.
    const guild = interaction.guild;
    const role = guild.roles.cache.get(entry.roleId);
    if (!role) {
      return answer(Status.REFUSED, "roleGone");
    }
    if (!hasManageRoles(interaction.member)) {
      return answer(Status.REFUSED, "roleManageNoPermission");
    }
    const problem = manageProblem({ role, moderator: interaction.member, bot: guild.members.me, guild });
    if (problem) {
      return answer(Status.REFUSED, problem, { role: mention(role) });
    }
    const name = role.name;
    const members = (roleCounts ? await roleCounts.count(guild, role.id) : null) ?? role.members?.size ?? 0;
    const { outcome } = await attempt(answer, () => role.delete(auditReason(interaction.user, entry.reason ?? "Role deleted")));
    if (outcome) {
      return outcome;
    }
    Promise.resolve(onModeratorAction?.(guild, interaction.user.id, "roleDelete")).catch((error) =>
      logger?.error("Anti-nuke failed on a role deletion", { error }),
    );
    await log(guild, interaction.user, `**Role deleted** · ${plainName(name)}`, [
      `Role ID: ${role.id}`,
      `Members who had it: ${members}`,
      entry.reason ? `Reason: ${entry.reason}` : null,
    ]);
    return answer(Status.SUCCESS, "roleDeleted", { name: escapeMarkdown(name) });
  }

  async function rename(interaction, { answer }) {
    const { role, outcome } = await editableRole(interaction, answer);
    if (outcome) {
      return outcome;
    }
    const name = interaction.options.getString("name", true).trim();
    if (!name) {
      return answer(Status.REFUSED, "roleNameEmpty");
    }
    const before = role.name;
    if (before === name) {
      return answer(Status.REFUSED, "roleNoChange", { role: mention(role) });
    }
    const failed = (await attempt(answer, () => role.setName(name, auditReason(interaction.user, "Role renamed")))).outcome;
    if (failed) {
      return failed;
    }
    await log(interaction.guild, interaction.user, `**Role renamed** · ${mention(role)}`, [`${plainName(before)} → ${plainName(name)}`]);
    return answer(Status.SUCCESS, "roleRenamed", { before: escapeMarkdown(before), role: mention(role) });
  }

  async function color(interaction, { answer }) {
    const { role, outcome } = await editableRole(interaction, answer);
    if (outcome) {
      return outcome;
    }
    const typed = interaction.options.getString("color", true);
    const chosen = readRoleColor(typed);
    if (!chosen) {
      return answer(Status.REFUSED, "roleColorInvalid", { value: plainName(typed) });
    }
    const before = role.colors?.primaryColor ?? role.color ?? 0;
    const gradient = Boolean(role.colors?.secondaryColor);
    if (before === chosen.value && !gradient) {
      return answer(Status.REFUSED, "roleNoChange", { role: mention(role) });
    }
    const failed = (await attempt(answer, () => role.setColors({ primaryColor: chosen.value }, auditReason(interaction.user, "Role colour changed")))).outcome;
    if (failed) {
      return failed;
    }
    const shown = (value) => (value ? `\`${intToHex(value)}\`` : "*none*");
    await log(interaction.guild, interaction.user, `**Role colour changed** · ${mention(role)}`, [`${shown(before)} → ${shown(chosen.value)}`]);
    return chosen.value
      ? answer(Status.SUCCESS, "roleColorSet", { role: mention(role), color: intToHex(chosen.value) })
      : answer(Status.SUCCESS, "roleColorCleared", { role: mention(role) });
  }

  // /role hoist and /role mentionable: `on` left out flips the setting.
  const flag = ({ property, setter, label, onKey, offKey }) =>
    async function setFlag(interaction, { answer }) {
      const { role, outcome } = await editableRole(interaction, answer);
      if (outcome) {
        return outcome;
      }
      const before = Boolean(role[property]);
      const on = interaction.options.getBoolean("on") ?? !before;
      if (on === before) {
        return answer(Status.REFUSED, "roleNoChange", { role: mention(role) });
      }
      const failed = (await attempt(answer, () => role[setter](on, auditReason(interaction.user, `${label} ${on ? "on" : "off"}`)))).outcome;
      if (failed) {
        return failed;
      }
      await log(interaction.guild, interaction.user, `**Role changed** · ${mention(role)}`, [`${label}: ${before ? "yes" : "no"} → ${on ? "yes" : "no"}`]);
      return answer(Status.SUCCESS, on ? onKey : offKey, { role: mention(role) });
    };
  const hoist = flag({ property: "hoist", setter: "setHoist", label: "Shown separately", onKey: "roleHoistOn", offKey: "roleHoistOff" });
  const mentionable = flag({ property: "mentionable", setter: "setMentionable", label: "Mentionable", onKey: "roleMentionableOn", offKey: "roleMentionableOff" });

  async function icon(interaction, { answer }) {
    const { role, outcome } = await editableRole(interaction, answer);
    if (outcome) {
      return outcome;
    }
    const typedEmoji = interaction.options.getString("emoji")?.trim() || null;
    const image = interaction.options.getAttachment("image");
    const remove = interaction.options.getBoolean("remove") === true;
    if ([typedEmoji, image, remove].filter(Boolean).length !== 1) {
      return answer(Status.REFUSED, "roleIconPickOne");
    }
    const values = { role: mention(role) };
    let edit;
    let shown;
    if (remove) {
      if (!role.icon && !role.unicodeEmoji) {
        return answer(Status.REFUSED, "roleIconNone", values);
      }
      edit = { icon: null, unicodeEmoji: null };
    } else {
      if (!interaction.guild.features?.includes(ICON_FEATURE)) {
        return answer(Status.REFUSED, "roleIconNeedsBoost");
      }
      if (typedEmoji) {
        const emoji = readIconEmoji(typedEmoji);
        if (!emoji) {
          return answer(Status.REFUSED, "roleIconBadEmoji", { value: plainName(typedEmoji) });
        }
        edit = emoji.unicodeEmoji ? { icon: null, unicodeEmoji: emoji.unicodeEmoji } : { icon: emoji.icon, unicodeEmoji: null };
        shown = emoji.unicodeEmoji ?? "a server emoji";
      } else {
        const type = String(image.contentType ?? "").split(";")[0].trim().toLowerCase();
        if (!ICON_TYPES.includes(type) || !(image.size > 0 && image.size <= MAX_ICON_BYTES)) {
          return answer(Status.REFUSED, "roleIconBadImage");
        }
        edit = { icon: image.url, unicodeEmoji: null };
        shown = "an uploaded picture";
      }
    }
    // Fetching the picture and uploading it can take longer than 3 seconds.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const failed = (await attempt(answer, () => role.edit({ ...edit, reason: auditReason(interaction.user, remove ? "Role icon removed" : "Role icon changed") }))).outcome;
    if (failed) {
      return failed;
    }
    await log(interaction.guild, interaction.user, `**Role icon ${remove ? "removed" : "changed"}** · ${mention(role)}`, [shown ? `New icon: ${shown}` : null]);
    return answer(Status.SUCCESS, remove ? "roleIconRemoved" : "roleIconSet", values);
  }

  async function move(interaction, { answer }) {
    const { role, outcome } = await editableRole(interaction, answer);
    if (outcome) {
      return outcome;
    }
    const guild = interaction.guild;
    const target = interaction.options.getRole("target", true);
    const where = interaction.options.getString("where", true) === "below" ? "below" : "above";
    const values = { role: mention(role), target: mention(target) };
    if (target.id === role.id) {
      return answer(Status.REFUSED, "roleTwoDifferent", values);
    }
    if (where === "below" && target.id === guild.id) {
      return answer(Status.REFUSED, "roleMoveBelowEveryone", values);
    }
    const position = positionNextTo(role, target, where);
    // The new place must still be under the moderator's top role and the bot's.
    if (!isOwner(interaction.member, guild) && position >= topPosition(interaction.member)) {
      return answer(Status.REFUSED, "roleMoveAboveYou", values);
    }
    if (position >= topPosition(guild.members.me)) {
      return answer(Status.REFUSED, "roleMoveAboveBot", values);
    }
    if (position === role.position) {
      return answer(Status.REFUSED, "roleNoChange", values);
    }
    const before = role.position;
    const failed = (await attempt(answer, () => role.setPosition(position, { reason: auditReason(interaction.user, "Role moved") }))).outcome;
    if (failed) {
      return failed;
    }
    await log(guild, interaction.user, `**Role moved** · ${mention(role)}`, [`Now just ${where} ${mention(target)}`, `Position: ${before} → ${position}`]);
    return answer(Status.SUCCESS, where === "above" ? "roleMovedAbove" : "roleMovedBelow", values);
  }

  // The permission typed or picked: its discord.js name, or undefined.
  function readPermission(typed, language) {
    const wanted = String(typed ?? "").trim().toLowerCase();
    const squashed = wanted.replace(/[\s_-]+/g, "");
    return PERMISSION_NAMES.find(
      (name) => name.toLowerCase() === squashed || permissionName(language, name).toLowerCase() === wanted || permissionName("en", name).toLowerCase() === wanted,
    );
  }

  async function permissions(interaction, { answer, language }) {
    const { role, outcome } = await editableRole(interaction, answer);
    if (outcome) {
      return outcome;
    }
    const guild = interaction.guild;
    const granting = interaction.options.getString("action", true) !== "revoke";
    const name = readPermission(interaction.options.getString("permission", true), language);
    if (!name) {
      return answer(Status.REFUSED, "rolePermUnknown");
    }
    const bit = PermissionFlagsBits[name];
    const values = { role: mention(role), permission: permissionName(language, name) };
    const current = permissionBits(role);
    if (((current & bit) !== 0n) === granting) {
      return answer(Status.REFUSED, granting ? "rolePermAlreadyHas" : "rolePermNotHas", values);
    }
    if (granting) {
      const problem = grantProblem({ bits: bit, moderator: interaction.member, bot: guild.members.me, guild });
      if (problem) {
        return answer(Status.REFUSED, `rolePerm${problem.key}`, values);
      }
    } else if (!guild.members.me?.permissions?.has?.(bit)) {
      // Discord only lets the bot switch off a permission it has itself.
      return answer(Status.REFUSED, "rolePermBotLacks", values);
    }
    const next = granting ? current | bit : current & ~bit;
    const failed = (await attempt(answer, () => role.setPermissions(next, auditReason(interaction.user, `Permission ${granting ? "given" : "taken"}: ${name}`)))).outcome;
    if (failed) {
      return failed;
    }
    await log(guild, interaction.user, `**Role permissions changed** · ${mention(role)}`, [`${granting ? "Given" : "Taken away"}: ${permissionName("en", name)}`]);
    return answer(Status.SUCCESS, granting ? "rolePermGranted" : "rolePermRevoked", values);
  }

  async function clone(interaction, { answer, language }) {
    const guild = interaction.guild;
    const source = interaction.options.getRole("role", true);
    if (source.id === guild.id) {
      return answer(Status.REFUSED, "roleManageEveryone", { role: mention(source) });
    }
    const name = (interaction.options.getString("name")?.trim() || source.name).slice(0, MAX_ROLE_NAME_LENGTH);
    const bits = permissionBits(source);
    const problem = grantProblem({ bits, moderator: interaction.member, bot: guild.members.me, guild });
    if (problem) {
      const list = namesOf(problem.bits).map((permission) => permissionName(language, permission)).join(", ");
      return answer(Status.REFUSED, `roleClone${problem.key}`, { role: mention(source), permissions: list });
    }
    if (guild.roles.cache.size >= MAX_ROLES) {
      return answer(Status.REFUSED, "roleCreateLimit", { max: MAX_ROLES });
    }
    const colors = source.colors?.primaryColor !== undefined
      ? { primaryColor: source.colors.primaryColor, secondaryColor: source.colors.secondaryColor ?? null, tertiaryColor: source.colors.tertiaryColor ?? null }
      : { primaryColor: source.color ?? 0 };
    const { value: role, outcome } = await attempt(answer, () =>
      guild.roles.create({
        name,
        colors,
        hoist: Boolean(source.hoist),
        mentionable: Boolean(source.mentionable),
        permissions: bits,
        reason: auditReason(interaction.user, `Copy of ${source.name}`),
      }),
    );
    if (outcome) {
      return outcome;
    }
    const copied = namesOf(bits).map((permission) => permissionName("en", permission));
    await log(guild, interaction.user, `**Role copied** · ${mention(source)} → ${mention(role)}`, [
      `Name: ${plainName(name)}`,
      `Permissions: ${copied.length > 0 ? copied.join(", ") : "none"}`,
    ]);
    return answer(Status.SUCCESS, "roleCloned", { source: mention(source), role: mention(role) });
  }

  async function list(interaction, { language }) {
    const guild = interaction.guild;
    const text = (key, values) => translate(language, key, values);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    // Discord counts every role in one request. Only if it can't does the bot
    // load the member list and count that.
    const counts = roleCounts ? await roleCounts.of(guild) : null;
    const complete = counts ? true : memberLoader ? await memberLoader.loadAll(guild, { timeMs: 10_000 }) : false;
    const membersOf = (role) => (counts ? (counts.get(role.id) ?? 0) : (role.members?.size ?? 0));
    const roles = [...guild.roles.cache.values()].filter((role) => role.id !== guild.id).sort((a, b) => b.position - a.position || (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
    if (roles.length === 0) {
      await interaction.editReply({ content: text("roleListEmpty") });
      return result(Status.SUCCESS, "roleListEmpty");
    }
    const number = new Intl.NumberFormat(language);
    const lines = roles.map((role, index) => `${index + 1}. ${mention(role)} · ${number.format(membersOf(role))}`);
    // Whole lines only: what doesn't fit is in the attached file.
    const shown = [];
    let length = 0;
    for (const line of lines) {
      if (length + line.length + 1 > 3900) {
        break;
      }
      shown.push(line);
      length += line.length + 1;
    }
    const notes = [text("roleListFooter")];
    if (!complete) {
      notes.push(text("roleListPartial"));
    }
    const files = [];
    if (shown.length < lines.length) {
      notes.push(text("roleListMore", { shown: shown.length, total: lines.length }));
      const file = roles.map((role, index) => `${index + 1}. ${role.name} (${role.id}) · ${membersOf(role)}`).join("\n");
      files.push(new AttachmentBuilder(Buffer.from(file, "utf8"), { name: "roles.txt" }));
    }
    const embed = new EmbedBuilder()
      .setColor(LOG_COLOR)
      .setTitle(text("roleListTitle", { count: number.format(roles.length) }))
      .setDescription(shown.join("\n"))
      .setFooter({ text: notes.join(" ").slice(0, 2048) });
    await interaction.editReply({ embeds: [embed], files, allowedMentions: { parse: [] } });
    return result(Status.SUCCESS, "roleListTitle", { count: roles.length });
  }

  const handlers = { create, delete: askDelete, rename, color, hoist, mentionable, icon, move, permissions, clone, list };

  return {
    // Runs one of ROLE_MANAGE_SUBCOMMANDS. `context` is what
    // beginModerationCommand returned (the member may use /role).
    async execute(interaction, context) {
      const subcommand = interaction.options.getSubcommand();
      // The mod role alone isn't enough to create, change or delete roles.
      if (subcommand !== "list" && !hasManageRoles(interaction.member)) {
        return context.answer(Status.REFUSED, "roleManageNoPermission");
      }
      return handlers[subcommand](interaction, context);
    },

    // Suggestions for /role permissions' `permission` option.
    async autocomplete(interaction) {
      const focused = interaction.options.getFocused(true);
      if (focused?.name !== "permission") {
        return interaction.respond([]);
      }
      const language = pickLanguage(interaction.locale, forcedLanguage);
      const typed = String(focused.value ?? "").trim().toLowerCase();
      const named = PERMISSION_NAMES.map((name) => ({ name: permissionName(language, name), value: name })).sort((a, b) => a.name.localeCompare(b.name, language));
      const starts = named.filter((entry) => entry.name.toLowerCase().startsWith(typed));
      const contains = named.filter((entry) => !starts.includes(entry) && (entry.name.toLowerCase().includes(typed) || entry.value.toLowerCase().includes(typed)));
      return interaction.respond([...starts, ...contains].slice(0, MAX_CHOICES).map((entry) => ({ name: entry.name.slice(0, 100), value: entry.value })));
    },

    componentPrefixes: { [ROLE_DELETE_PREFIX]: { label: "Role delete confirmation", handle: handleDeleteButton } },
  };
}
