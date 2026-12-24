// Right-click moderation (Apps menu on a member or a message):
//   Moderate member    moderators: a form with what to do and why
//   Moderate message   the same for the message's author, with "Delete this message"
//
// The form lists only what this moderator may do to this person. Sending it
// runs the same action as /warn, /timeout, /kick, /ban or /note, with the same
// checks, case and DM (commands/moderation.js). A server's rules for those
// commands (the dashboard's Permissions page) hold here too: with /ban switched
// off or kept to some roles, "Ban" is offered to the same people as /ban.

import {
  ApplicationCommandType,
  CheckboxGroupBuilder,
  ContextMenuCommandBuilder,
  InteractionContextType,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  RadioGroupBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { discordLocalizations, pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { pickedValues, showForm } from "../messages/forms.js";
import { hierarchyProblem, isModerator, outsiderProblem } from "../moderation/checks.js";
import { commandVerdict, withGrant } from "../permissions/commandRules.js";
import { createModerationRunner, MAX_REASON_LENGTH, moderationAction, permissionNameKey } from "./moderation.js";

export const MODERATE_MEMBER_COMMAND = "Moderate member";
export const MODERATE_MESSAGE_COMMAND = "Moderate message";
export const MODERATE_FORM_PREFIX = "modform:";
// The form's fields.
const ACTION = "action";
const REASON = "reason";
const EXTRAS = "extras";
// The boxes under "Also".
const DELETE_MESSAGE = "deleteMessage";
const DELETE_RECENT = "deleteRecent";
const DAY_SECONDS = 24 * 60 * 60;
// Discord's limits for a form.
const MAX_TITLE = 45;
const MAX_OPTION = 100;

// What the form offers, in this order. `action` is the slash command that
// carries it out; a timeout's length is part of the choice, so the form needs
// no box for it.
export const MODERATE_CHOICES = Object.freeze([
  { value: "warn", action: "warn", labelKey: "modFormWarn" },
  { value: "timeout:10m", action: "timeout", duration: "10m", labelKey: "modFormTimeout10m" },
  { value: "timeout:1h", action: "timeout", duration: "1h", labelKey: "modFormTimeout1h" },
  { value: "timeout:1d", action: "timeout", duration: "1d", labelKey: "modFormTimeout1d" },
  { value: "timeout:7d", action: "timeout", duration: "7d", labelKey: "modFormTimeout1w" },
  { value: "kick", action: "kick", labelKey: "modFormKick" },
  { value: "ban", action: "ban", labelKey: "modFormBan" },
  { value: "note", action: "note", labelKey: "modFormNote", aboutKey: "modFormNoteAbout" },
]);

// The form itself. `choices` are entries of MODERATE_CHOICES, `extras` the
// boxes under "Also" ([{ value, labelKey }]). `plain` builds it with menus
// only, for when Discord turns the newer fields down.
export function moderateForm({ customId, language, userName, choices, extras = [], plain = false }) {
  const text = (key, values) => translate(language, key, values);
  const options = choices.map((choice) => ({
    label: text(choice.labelKey).slice(0, MAX_OPTION),
    value: choice.value,
    ...(choice.aboutKey ? { description: text(choice.aboutKey).slice(0, MAX_OPTION) } : {}),
  }));
  const action = new LabelBuilder().setLabel(text("modFormAction").slice(0, MAX_TITLE));
  // A radio group needs two choices to pick between.
  if (plain || options.length < 2) {
    action.setStringSelectMenuComponent(new StringSelectMenuBuilder().setCustomId(ACTION).setRequired(true).setMinValues(1).setMaxValues(1).addOptions(options));
  } else {
    action.setRadioGroupComponent(new RadioGroupBuilder().setCustomId(ACTION).setRequired(true).addOptions(options));
  }
  const reason = new LabelBuilder()
    .setLabel(text("modFormReason").slice(0, MAX_TITLE))
    .setDescription(text("modFormReasonAbout").slice(0, MAX_OPTION))
    .setTextInputComponent(new TextInputBuilder().setCustomId(REASON).setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(MAX_REASON_LENGTH));
  const form = new ModalBuilder()
    .setCustomId(customId)
    .setTitle(text("modFormTitle", { user: userName }).slice(0, MAX_TITLE))
    .addLabelComponents(action, reason);
  if (extras.length > 0) {
    const boxes = extras.map((extra) => ({ label: text(extra.labelKey).slice(0, MAX_OPTION), value: extra.value }));
    const also = new LabelBuilder().setLabel(text("modFormAlso").slice(0, MAX_TITLE));
    if (plain) {
      also.setStringSelectMenuComponent(new StringSelectMenuBuilder().setCustomId(EXTRAS).setRequired(false).setMinValues(0).setMaxValues(boxes.length).addOptions(boxes));
    } else {
      also.setCheckboxGroupComponent(new CheckboxGroupBuilder().setCustomId(EXTRAS).setRequired(false).setMinValues(0).setMaxValues(boxes.length).addOptions(boxes));
    }
    form.addLabelComponents(also);
  }
  return form;
}

function menuData(name, nameKey, type) {
  return new ContextMenuCommandBuilder()
    .setName(name)
    .setNameLocalizations(discordLocalizations(nameKey))
    .setType(type)
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .toJSON();
}

// Options: guildSettings, moderation (moderation/moderationService.js),
// forcedLanguage, logger. Without `moderation` (registering) only the data is used.
export function createModerateMenus({ guildSettings, moderation, forcedLanguage, logger }) {
  const act = createModerationRunner({ guildSettings, moderation, forcedLanguage, logger });

  const replyPrivately = async (interaction, key, values = {}, status = Status.REFUSED) => {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    await interaction.reply({ content: translate(language, key, values), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    return result(status, key, values);
  };

  // Whether this moderator may use the slash command behind an action here,
  // by the server's rules for that command: the same steps the bot takes
  // before running the command itself. Returns { memberPermissions } (what
  // they act with) or { refusal, values } (why not).
  function accessFor(interaction, spec) {
    const verdict = commandVerdict(interaction, { name: spec.name, data: { default_member_permissions: String(spec.permission) } }, guildSettings);
    if (verdict.refusal) {
      return { refusal: verdict.refusal, values: verdict.values ?? {} };
    }
    let memberPermissions = interaction.memberPermissions;
    if (verdict.grant) {
      memberPermissions = withGrant(memberPermissions, verdict.grant);
    } else if (verdict.only !== undefined) {
      memberPermissions = withGrant(0n, verdict.only);
    }
    if (!isModerator({ memberPermissions, member: interaction.member, guildId: interaction.guildId }, spec.permission, guildSettings)) {
      return { refusal: "modNoPermission", values: {} };
    }
    return { memberPermissions };
  }

  // What this moderator may do to this person: the actions the server lets
  // them use, less those that need a member when the person has left, and
  // timeouts for an administrator, which Discord never allows.
  function choicesFor(interaction, member) {
    const admin = Boolean(member?.permissions?.has?.(PermissionFlagsBits.Administrator));
    return MODERATE_CHOICES.filter((choice) => {
      const spec = moderationAction(choice.action);
      if (accessFor(interaction, spec).refusal) {
        return false;
      }
      if (!member && !spec.targetsOutsiders) {
        return false;
      }
      return !(spec.forTimeout && admin);
    });
  }

  // Opens the form, or says at once why nothing can be done, so nobody types
  // a reason for an action that would be refused anyway.
  async function open(interaction, { user, member, target, extras }) {
    if (!interaction.inCachedGuild()) {
      return replyPrivately(interaction, "guildOnly");
    }
    const guild = interaction.guild;
    const values = { user: `<@${user.id}>` };
    const problem = member
      ? hierarchyProblem({ moderator: interaction.member, target: member, botId: guild.members.me?.id, ownerId: guild.ownerId })
      : outsiderProblem({ moderator: interaction.member, userId: user.id, botId: guild.members.me?.id });
    if (problem) {
      return replyPrivately(interaction, problem, values);
    }
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const choices = choicesFor(interaction, member);
    if (choices.length === 0) {
      return replyPrivately(interaction, member ? "modNoPermission" : "modMemberNotFound", { ...values, permission: translate(language, "permModerateMembers") });
    }
    // A ban can clear the person's recent messages; only offered when banning is.
    const boxes = [...extras, ...(choices.some((choice) => choice.action === "ban") ? [{ value: DELETE_RECENT, labelKey: "modFormDeleteRecent" }] : [])];
    const build = ({ plain }) => moderateForm({ customId: `${MODERATE_FORM_PREFIX}${target}`, language, userName: user.username, choices, extras: boxes, plain });
    await showForm(interaction, build, { logger });
    return undefined;
  }

  const moderateMember = (interaction) =>
    open(interaction, { user: interaction.targetUser, member: interaction.targetMember ?? null, target: `u:${interaction.targetUser.id}`, extras: [] });

  async function moderateMessage(interaction) {
    if (!interaction.inCachedGuild()) {
      return replyPrivately(interaction, "guildOnly");
    }
    const message = interaction.targetMessage;
    if (message.system || message.webhookId) {
      return replyPrivately(interaction, "modFormNoAuthor");
    }
    // Discord sends the message without its author's membership, so an author
    // the bot hasn't seen lately is looked up: someone who left can only be
    // banned or noted.
    const members = interaction.guild.members;
    const member = message.member ?? members.cache.get(message.author.id) ?? (await members.fetch(message.author.id).catch(() => null));
    return open(interaction, {
      user: message.author,
      member,
      target: `m:${message.channelId}:${message.id}:${message.author.id}`,
      extras: [{ value: DELETE_MESSAGE, labelKey: "modFormDeleteMessage" }],
    });
  }

  // Deletes the message the form was opened on. Returns the line to tell the moderator.
  async function deleteMessage(interaction, channelId, messageId, text) {
    if (!isModerator(interaction, PermissionFlagsBits.ManageMessages, guildSettings)) {
      return text("modFormDeleteNotAllowed");
    }
    try {
      const channel = interaction.guild.channels.cache.get(channelId);
      const message = await channel.messages.fetch(messageId);
      await message.delete();
      return text("modFormMessageDeleted");
    } catch (error) {
      logger?.debug("Couldn't delete a message from the Moderate form", { guildId: interaction.guildId, error });
      return text("modFormMessageNotDeleted");
    }
  }

  // The form was sent: carry it out.
  async function submitted(interaction) {
    if (!interaction.inCachedGuild()) {
      return replyPrivately(interaction, "guildOnly");
    }
    const [kind, ...parts] = interaction.customId.slice(MODERATE_FORM_PREFIX.length).split(":");
    const userId = parts.at(-1);
    const choice = MODERATE_CHOICES.find((entry) => entry.value === pickedValues(interaction, ACTION)?.[0]);
    if (!choice || !/^\d{17,20}$/.test(userId ?? "")) {
      return replyPrivately(interaction, "modFormNothingPicked");
    }
    const extras = new Set(pickedValues(interaction, EXTRAS) ?? []);
    let reason = "";
    try {
      reason = interaction.fields.getTextInputValue(REASON);
    } catch {
      // The form had no reason box.
    }
    // Fetching the member and acting can take longer than Discord's three seconds.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const guild = interaction.guild;
    const member = await guild.members.fetch(userId).catch(() => null);
    const user = member?.user ?? (await interaction.client.users.fetch(userId).catch(() => null));
    if (!user) {
      await interaction.editReply({ content: translate(pickLanguage(interaction.locale, forcedLanguage), "modMemberNotFound", { user: `<@${userId}>` }), allowedMentions: { parse: [] } });
      return result(Status.REFUSED, "modMemberNotFound", { user: `<@${userId}>` });
    }
    const spec = moderationAction(choice.action);
    // The form may have been open a while, or be an old one: what they may do
    // is checked again, and the action runs with what the server's rules give
    // them for it. A Discord permission alone doesn't get past a rule.
    const access = accessFor(interaction, spec);
    if (access.refusal) {
      const language = pickLanguage(interaction.locale, forcedLanguage);
      const values = { ...access.values, permission: translate(language, permissionNameKey(spec.permission)) };
      await interaction.editReply({ content: translate(language, access.refusal, values), allowedMentions: { parse: [] } });
      return result(Status.REFUSED, access.refusal, values);
    }
    interaction.memberPermissions = access.memberPermissions;
    const also =
      kind === "m" && extras.has(DELETE_MESSAGE) ? async ({ text }) => [await deleteMessage(interaction, parts[0], parts[1], text)] : null;
    return act(spec, interaction, {
      user,
      member,
      inputs: {
        reason,
        duration: choice.duration ?? null,
        deleteMessageSeconds: choice.action === "ban" && extras.has(DELETE_RECENT) ? DAY_SECONDS : null,
      },
      also,
    });
  }

  return [
    {
      name: MODERATE_MEMBER_COMMAND,
      data: menuData(MODERATE_MEMBER_COMMAND, "contextModerateMember", ApplicationCommandType.User),
      execute: moderateMember,
      componentPrefixes: { [MODERATE_FORM_PREFIX]: { label: "Moderate form", handle: submitted } },
    },
    { name: MODERATE_MESSAGE_COMMAND, data: menuData(MODERATE_MESSAGE_COMMAND, "contextModerateMessage", ApplicationCommandType.Message), execute: moderateMessage },
  ];
}
