// The /rolepanel command and its buttons: admins post messages with a button
// per role (or one dropdown), and members pick to give themselves the role (or
// take it away).
//
//   /rolepanel create channel:#roles title:<…> description:<…> mode:<…> layout:<…>   post a new, empty panel
//   /rolepanel add panel:<…> role:@PC emoji:🖥️ label:<…>                  add a button to it
//   /rolepanel remove panel:<…> role:@PC                                   remove a button
//   /rolepanel delete panel:<…>                                            delete the panel and its message
//   /rolepanel list
//   /rolepanel setup [panel]                                               a private editor for all of it (rolePanelWizard.js)
//
// Needs Manage Roles. Roles with moderator or admin permissions, managed roles
// and roles above the bot or the admin can't go on a panel.

import {
  ChannelType,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import {
  BUTTON_PREFIX,
  cleanEmoji,
  CONFIRM_PREFIX,
  confirmId,
  layoutOf,
  MAX_DESCRIPTION_LENGTH,
  MAX_LABEL_LENGTH,
  MAX_PANEL_ROLES,
  MAX_TITLE_LENGTH,
  MENU_CONFIRM_PREFIX,
  MENU_PREFIX,
  menuConfirmId,
  panelCheck,
  PanelLayout,
  PanelMode,
  panelsOf,
  panelTexts,
  parseButtonId,
  parseConfirmId,
  parseMenuConfirmId,
  parseMenuId,
  PickAction,
  publishPanel,
  roleProblem,
  rolesAtPlaces,
} from "../community/rolePanels.js";
import { discordLocalizations, pickLanguage, translate } from "../i18n/i18n.js";
import { limitOf, limitValues } from "../plans/plans.js";
import { result, Status } from "../logs/actionLog.js";
import { Setting } from "../settings/guildSettings.js";
import { accentColor } from "../branding/branding.js";
import { isPermissionError } from "../utils/discordErrors.js";
import { KeyedLock } from "../utils/keyedLock.js";
import { addRoles, removeRoles } from "../utils/memberRoles.js";
import { createRolePanelWizard, WIZARD_PREFIX } from "./rolePanelWizard.js";

const COMMAND_NAME = "rolepanel";

function withDescription(builder, key) {
  return builder.setDescription(translate("en", key)).setDescriptionLocalizations(discordLocalizations(key));
}

const panelOption = (option) =>
  withDescription(option.setName("panel"), "rolePanelPanelOptionDescription").setRequired(true).setAutocomplete(true);

export function buildRolePanelCommandData() {
  const command = new SlashCommandBuilder()
    .setName(COMMAND_NAME)
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles);
  return withDescription(command, "rolePanelCommandDescription")
    .addSubcommand((sub) =>
      withDescription(sub.setName("setup"), "rolePanelSetupDescription").addIntegerOption((option) =>
        withDescription(option.setName("panel"), "rolePanelSetupPanelOptionDescription").setAutocomplete(true),
      ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("create"), "rolePanelCreateDescription")
        .addChannelOption((option) =>
          withDescription(option.setName("channel"), "rolePanelChannelOptionDescription")
            .setRequired(true)
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
        )
        .addStringOption((option) =>
          withDescription(option.setName("title"), "rolePanelTitleOptionDescription").setRequired(true).setMaxLength(MAX_TITLE_LENGTH),
        )
        .addStringOption((option) =>
          withDescription(option.setName("description"), "rolePanelDescriptionOptionDescription").setMaxLength(
            MAX_DESCRIPTION_LENGTH,
          ),
        )
        .addStringOption((option) =>
          withDescription(option.setName("mode"), "rolePanelModeOptionDescription").addChoices(
            ...Object.values(PanelMode).map((mode) => ({
              name: translate("en", `rolePanelMode_${mode}`),
              name_localizations: discordLocalizations(`rolePanelMode_${mode}`),
              value: mode,
            })),
          ),
        )
        .addStringOption((option) =>
          withDescription(option.setName("layout"), "rolePanelLayoutOptionDescription").addChoices(
            ...Object.values(PanelLayout).map((layout) => ({
              name: translate("en", `rolePanelLayout_${layout}`),
              name_localizations: discordLocalizations(`rolePanelLayout_${layout}`),
              value: layout,
            })),
          ),
        ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("add"), "rolePanelAddDescription")
        .addIntegerOption(panelOption)
        .addRoleOption((option) => withDescription(option.setName("role"), "rolePanelRoleOptionDescription").setRequired(true))
        .addStringOption((option) => withDescription(option.setName("emoji"), "rolePanelEmojiOptionDescription").setMaxLength(64))
        .addStringOption((option) =>
          withDescription(option.setName("label"), "rolePanelLabelOptionDescription").setMaxLength(MAX_LABEL_LENGTH),
        ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("remove"), "rolePanelRemoveDescription")
        .addIntegerOption(panelOption)
        .addRoleOption((option) => withDescription(option.setName("role"), "rolePanelRoleOptionDescription").setRequired(true)),
    )
    .addSubcommand((sub) => withDescription(sub.setName("delete"), "rolePanelDeleteDescription").addIntegerOption(panelOption))
    .addSubcommand((sub) => withDescription(sub.setName("list"), "rolePanelListDescription"))
    .toJSON();
}

// Options:
//   guildSettings, logger, forcedLanguage
//   confirmations   roles/roleConfirmations.js; without it, clicks change roles right away
export function createRolePanelCommand({ guildSettings, logger, forcedLanguage, confirmations }) {
  // One change at a time per server, so two admins can't overwrite each other's panels.
  const locks = new KeyedLock();
  const save = (guildId, panels) =>
    panels.length > 0 ? guildSettings.set(guildId, Setting.ROLE_PANELS, panels) : guildSettings.clear(guildId, Setting.ROLE_PANELS);
  // Posts or edits the panel's message; undefined if the bot can't post there.
  const publish = async (panel, guild, texts) => {
    try {
      return await publishPanel(panel, guild, texts, accentColor(guildSettings, guild.id));
    } catch (error) {
      if (isPermissionError(error) || error.code === "NO_CHANNEL") {
        return undefined;
      }
      throw error;
    }
  };
  const wizard = createRolePanelWizard({ guildSettings, logger, forcedLanguage, locks, save, publish });

  async function execute(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const text = (key, values) => translate(language, key, values);
    // `tipKey` adds a second line to the reply (not to the log entry).
    const answer = async (status, key, values = {}, tipKey = null) => {
      const content = tipKey ? `${text(key, values)}\n${text(tipKey)}` : text(key, values);
      const payload = { content, allowedMentions: { parse: [] } };
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(payload);
      } else {
        await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
      }
      return result(status, key, values);
    };

    if (!interaction.inCachedGuild()) {
      return answer(Status.REFUSED, "guildOnly");
    }
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageRoles)) {
      return answer(Status.REFUSED, "rolePanelNoPermission");
    }
    const guild = interaction.guild;
    const guildId = interaction.guildId;
    // Panels in the server's language; the reply in the admin's.
    const panelWords = panelTexts(pickLanguage(guild.preferredLocale, forcedLanguage));
    const subcommand = interaction.options.getSubcommand();

    if (subcommand === "setup") {
      const started = await wizard.start(interaction, interaction.options.getInteger("panel"));
      return started.refusal ? answer(Status.REFUSED, started.refusal) : result(Status.SUCCESS);
    }

    if (subcommand === "list") {
      const panels = panelsOf(guildSettings, guildId);
      if (panels.length === 0) {
        return answer(Status.SUCCESS, "rolePanelListEmpty");
      }
      const lines = panels.map((panel) =>
        text("rolePanelListLine", {
          id: panel.id,
          title: panel.title,
          channel: `<#${panel.channelId}>`,
          roles: panel.roles.map((entry) => `<@&${entry.roleId}>`).join(" ") || "-",
          mode: text(`rolePanelMode_${panel.mode}`),
          layout: text(`rolePanelLayout_${layoutOf(panel)}`),
        }),
      );
      await interaction.reply({ content: lines.join("\n").slice(0, 2000), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      return result(Status.SUCCESS);
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    return locks.run(guildId, async () => {
      const panels = panelsOf(guildSettings, guildId);

      if (subcommand === "create") {
        if (panels.length >= limitOf(guildId, "rolePanels")) {
          return answer(Status.REFUSED, "rolePanelTooMany", limitValues(pickLanguage(interaction.locale, forcedLanguage), guildId, "rolePanels"));
        }
        const channel = interaction.options.getChannel("channel", true);
        const panel = {
          id: Math.max(0, ...panels.map((entry) => entry.id)) + 1,
          channelId: channel.id,
          messageId: null,
          title: interaction.options.getString("title", true).trim(),
          description: interaction.options.getString("description")?.replace(/\\n/g, "\n").trim() || "",
          mode: interaction.options.getString("mode") === PanelMode.UNIQUE ? PanelMode.UNIQUE : PanelMode.TOGGLE,
          layout: interaction.options.getString("layout") === PanelLayout.MENU ? PanelLayout.MENU : PanelLayout.BUTTONS,
          roles: [],
        };
        const posted = await publish(panel, guild, panelWords);
        if (!posted) {
          return answer(Status.FAILED, "rolePanelCannotPost", { channel: `<#${channel.id}>` });
        }
        await save(guildId, [...panels, posted]);
        // Community servers have Discord's own Onboarding, which we recommend over role panels.
        const tip = guild.features?.includes("COMMUNITY") ? "rolePanelOnboardingTip" : null;
        return answer(Status.SUCCESS, "rolePanelCreated", { id: posted.id, channel: `<#${channel.id}>` }, tip);
      }

      const panelId = interaction.options.getInteger("panel", true);
      const panel = panels.find((entry) => entry.id === panelId);
      if (!panel) {
        return answer(Status.REFUSED, "rolePanelNotFound");
      }
      const others = panels.filter((entry) => entry !== panel);

      if (subcommand === "delete") {
        const channel = guild.channels.cache.get(panel.channelId);
        if (panel.messageId && channel?.isTextBased?.()) {
          await channel.messages.delete(panel.messageId).catch(() => {});
        }
        await save(guildId, others);
        return answer(Status.SUCCESS, "rolePanelDeleted", { title: panel.title });
      }

      const role = interaction.options.getRole("role", true);
      const values = { role: `<@&${role.id}>`, title: panel.title };
      let next;
      if (subcommand === "add") {
        const problem = roleProblem(role, { guild, admin: interaction.member, bot: guild.members.me });
        if (problem) {
          return answer(Status.REFUSED, problem, values);
        }
        if (panel.roles.length >= MAX_PANEL_ROLES && !panel.roles.some((entry) => entry.roleId === role.id)) {
          return answer(Status.REFUSED, "rolePanelFull", { max: MAX_PANEL_ROLES });
        }
        const emojiText = interaction.options.getString("emoji");
        const emoji = emojiText ? cleanEmoji(emojiText) : undefined;
        if (emojiText && !emoji) {
          return answer(Status.REFUSED, "rolePanelBadEmoji");
        }
        const entry = { roleId: role.id, emoji: emoji ?? null, label: interaction.options.getString("label")?.trim() || null };
        // Adding a role that's already there updates its button.
        const exists = panel.roles.some((existing) => existing.roleId === role.id);
        next = {
          ...panel,
          roles: exists ? panel.roles.map((existing) => (existing.roleId === role.id ? entry : existing)) : [...panel.roles, entry],
        };
      } else {
        if (!panel.roles.some((entry) => entry.roleId === role.id)) {
          return answer(Status.REFUSED, "rolePanelRoleNotOnPanel", values);
        }
        next = { ...panel, roles: panel.roles.filter((entry) => entry.roleId !== role.id) };
      }
      const posted = await publish(next, guild, panelWords);
      if (!posted) {
        return answer(Status.FAILED, "rolePanelCannotPost", { channel: `<#${panel.channelId}>` });
      }
      await save(guildId, panels.map((entry) => (entry === panel ? posted : entry)));
      logger.info("Role panel changed", { guildId, panel: panel.id, subcommand, roleId: role.id });
      return answer(Status.SUCCESS, subcommand === "add" ? "rolePanelRoleAdded" : "rolePanelRoleRemoved", values);
    });
  }

  // Suggests the server's panels by title.
  async function autocomplete(interaction) {
    const typed = String(interaction.options.getFocused() ?? "").toLowerCase();
    const choices = panelsOf(guildSettings, interaction.guildId)
      .filter((panel) => panel.title.toLowerCase().includes(typed) || String(panel.id) === typed)
      .slice(0, 25)
      .map((panel) => ({ name: `#${panel.id} ${panel.title}`.slice(0, 100), value: panel.id }));
    await interaction.respond(choices);
  }

  // Checks a click (or a Confirm) on one of the panel's buttons. Returns
  // { panel, role } or { refusal: [status, key] }.
  function checkPick(interaction, parsed) {
    if (!interaction.inCachedGuild() || !parsed) {
      return { refusal: [Status.REFUSED, "rolePanelButtonGone"] };
    }
    const guild = interaction.guild;
    const panel = panelsOf(guildSettings, interaction.guildId).find((entry) => entry.id === parsed.panelId);
    const role = guild.roles.cache.get(parsed.roleId);
    if (!panel || !role || !panel.roles.some((entry) => entry.roleId === role.id)) {
      return { refusal: [Status.REFUSED, "rolePanelButtonGone"] };
    }
    // Checked again here: the role's permissions may have changed since it was added.
    const me = guild.members.me;
    if (roleProblem(role, { guild, bot: me }) || !me.permissions.has(PermissionFlagsBits.ManageRoles)) {
      return { refusal: [Status.FAILED, "rolePanelButtonBroken"] };
    }
    return { panel, role };
  }

  // What clicking the role would do: take it away, or give it (and in a
  // "unique" panel, take away the panel's other roles the member has).
  function planPick(member, panel, role) {
    if (member.roles.cache.has(role.id)) {
      return { action: PickAction.REMOVE, swapped: [] };
    }
    const swapped =
      panel.mode === PanelMode.UNIQUE
        ? panel.roles.map((entry) => entry.roleId).filter((id) => id !== role.id && member.roles.cache.has(id))
        : [];
    return { action: PickAction.ADD, swapped };
  }

  // Changes the member's roles. Returns [key, values] for the reply.
  async function applyPick(member, role, { action, swapped }) {
    const values = { role: `<@&${role.id}>` };
    if (action === PickAction.REMOVE) {
      await member.roles.remove(role.id, "Role panel");
      return ["rolePanelYouLost", values];
    }
    await removeRoles(member, swapped, "Role panel");
    await member.roles.add(role.id, "Role panel");
    return swapped.length > 0
      ? ["rolePanelYouSwapped", { ...values, old: swapped.map((id) => `<@&${id}>`).join(", ") }]
      : ["rolePanelYouGot", values];
  }

  // A member clicking one of the panel's buttons. With confirmations on, the
  // bot asks first; otherwise the role changes right away.
  async function handleButton(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const reply = async (status, key, values = {}, components = []) => {
      await interaction.reply({
        content: translate(language, key, values),
        components,
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });
      return result(status, key, values);
    };
    const parsed = parseButtonId(interaction.customId);
    const { panel, role, refusal } = checkPick(interaction, parsed);
    if (refusal) {
      return reply(...refusal);
    }
    const member = interaction.member;
    const plan = planPick(member, panel, role);

    if (confirmations?.isOn(interaction.guildId, member.id)) {
      const values = { role: `<@&${role.id}>`, old: plan.swapped.map((id) => `<@&${id}>`).join(", ") };
      const key =
        plan.action === PickAction.REMOVE ? "roleConfirmRemove" : plan.swapped.length > 0 ? "roleConfirmSwap" : "roleConfirmAdd";
      await interaction.reply({
        content: translate(language, key, values),
        components: [confirmations.promptRow(language, confirmId(panel.id, role.id, plan.action), { danger: plan.action === PickAction.REMOVE })],
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });
      // Asking isn't worth a log entry; confirming is.
      return null;
    }

    try {
      const [key, values] = await applyPick(member, role, plan);
      return reply(Status.SUCCESS, key, values, confirmations ? [confirmations.toggleRow(language, false)] : []);
    } catch (error) {
      if (isPermissionError(error)) {
        return reply(Status.FAILED, "rolePanelButtonBroken");
      }
      throw error;
    }
  }

  // Confirm, under the bot's "Add X?" question. The click is checked again, in
  // case the panel or the member's roles changed while the question was open.
  async function handleConfirm(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const answer = async (status, key, values = {}, components = []) => {
      await interaction.update({ content: translate(language, key, values), components, allowedMentions: { parse: [] } });
      return result(status, key, values);
    };
    const parsed = parseConfirmId(interaction.customId);
    const { panel, role, refusal } = checkPick(interaction, parsed);
    if (refusal) {
      return answer(...refusal);
    }
    const member = interaction.member;
    const plan = planPick(member, panel, role);
    if (plan.action !== parsed.action) {
      // They already got (or lost) the role some other way.
      const key = parsed.action === PickAction.ADD ? "rolePanelAlreadyHave" : "rolePanelAlreadyGone";
      return answer(Status.SUCCESS, key, { role: `<@&${role.id}>` });
    }
    try {
      const [key, values] = await applyPick(member, role, plan);
      const on = confirmations?.isOn(interaction.guildId, member.id) ?? false;
      return answer(Status.SUCCESS, key, values, confirmations ? [confirmations.toggleRow(language, on)] : []);
    } catch (error) {
      if (isPermissionError(error)) {
        return answer(Status.FAILED, "rolePanelButtonBroken");
      }
      throw error;
    }
  }

  // The panel's roles a member picked that can still be given, and the ones
  // that can't any more (deleted, or the bot may no longer give them).
  function sortPicked(guild, panel, roleIds) {
    const me = guild.members.me;
    const onPanel = [...new Set(roleIds)].filter((roleId) => panel.roles.some((entry) => entry.roleId === roleId));
    const usable = onPanel.filter((roleId) => {
      const role = guild.roles.cache.get(roleId);
      return role && !roleProblem(role, { guild, bot: me });
    });
    return { usable, broken: onPanel.filter((roleId) => !usable.includes(roleId)) };
  }

  const mentions = (roleIds) => roleIds.map((id) => `<@&${id}>`).join(", ");

  // Gives and takes the roles, one request each. Returns what to tell the
  // member (`content`; `broken` are roles that couldn't be changed) and what
  // the log says (`values`).
  async function applyMany(member, { add, remove }, language, broken = []) {
    const removed = await removeRoles(member, remove, "Role panel");
    const added = await addRoles(member, add, "Role panel");
    const lines = [
      added.length > 0 ? translate(language, "rolePanelMenuAdded", { roles: mentions(added) }) : null,
      removed.length > 0 ? translate(language, "rolePanelMenuRemoved", { roles: mentions(removed) }) : null,
      added.length + removed.length === 0 ? translate(language, "rolePanelMenuNothing") : null,
      broken.length > 0 ? translate(language, "rolePanelMenuSkipped", { roles: mentions(broken) }) : null,
    ].filter(Boolean);
    return { content: lines.join("\n"), values: { added: mentions(added) || "–", removed: mentions(removed) || "–" } };
  }

  // A member picking from a panel's dropdown. Each role picked is given, or
  // taken away if they have it, as its button would. The dropdown is shown
  // again as it was, so the pick doesn't stay selected, and the answer follows
  // privately.
  async function handleMenu(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    // Puts the panel's message back as it is, which clears the member's selection.
    const shown = interaction.message?.components ?? [];
    await (shown.length > 0 ? interaction.update({ components: shown }) : interaction.deferUpdate());
    const say = async (status, key, values = {}, { content = translate(language, key, values), components = [] } = {}) => {
      await interaction.followUp({ content, components, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      return result(status, key, values);
    };
    const parsed = parseMenuId(interaction.customId);
    const panel = parsed && interaction.inCachedGuild() ? panelsOf(guildSettings, interaction.guildId).find((entry) => entry.id === parsed.panelId) : undefined;
    if (!panel) {
      return say(Status.REFUSED, "rolePanelMenuGone");
    }
    const guild = interaction.guild;
    const member = interaction.member;
    const { usable, broken } = sortPicked(guild, panel, interaction.values ?? []);
    if (usable.length === 0) {
      return say(broken.length > 0 ? Status.FAILED : Status.REFUSED, broken.length > 0 ? "rolePanelMenuBroken" : "rolePanelMenuGone");
    }
    if (!guild.members.me.permissions.has(PermissionFlagsBits.ManageRoles)) {
      return say(Status.FAILED, "rolePanelMenuBroken");
    }
    const asking = confirmations?.isOn(interaction.guildId, member.id) ?? false;

    // One role (always, on a pick-only-one panel): exactly what its button does.
    if (panel.mode === PanelMode.UNIQUE || (usable.length === 1 && broken.length === 0)) {
      const role = guild.roles.cache.get(usable[0]);
      const plan = planPick(member, panel, role);
      if (asking) {
        const values = { role: `<@&${role.id}>`, old: mentions(plan.swapped) };
        const key = plan.action === PickAction.REMOVE ? "roleConfirmRemove" : plan.swapped.length > 0 ? "roleConfirmSwap" : "roleConfirmAdd";
        await say(Status.SUCCESS, key, values, {
          components: [confirmations.promptRow(language, confirmId(panel.id, role.id, plan.action), { danger: plan.action === PickAction.REMOVE })],
        });
        return null;
      }
      try {
        const [key, values] = await applyPick(member, role, plan);
        return say(Status.SUCCESS, key, values, { components: confirmations ? [confirmations.toggleRow(language, false)] : [] });
      } catch (error) {
        if (isPermissionError(error)) {
          return say(Status.FAILED, "rolePanelButtonBroken");
        }
        throw error;
      }
    }

    // Several roles: each one picked is toggled.
    const change = { add: usable.filter((id) => !member.roles.cache.has(id)), remove: usable.filter((id) => member.roles.cache.has(id)) };
    if (asking) {
      const content = [
        translate(language, "roleConfirmMenu"),
        change.add.length > 0 ? translate(language, "rolePanelMenuWillAdd", { roles: mentions(change.add) }) : null,
        change.remove.length > 0 ? translate(language, "rolePanelMenuWillRemove", { roles: mentions(change.remove) }) : null,
      ].filter(Boolean).join("\n");
      await say(Status.SUCCESS, "roleConfirmMenu", {}, {
        content,
        components: [confirmations.promptRow(language, menuConfirmId(panel, change), { danger: change.add.length === 0 })],
      });
      return null;
    }
    try {
      const { content, values } = await applyMany(member, change, language, broken);
      return say(Status.SUCCESS, "rolePanelMenuChanged", values, { content, components: confirmations ? [confirmations.toggleRow(language, false)] : [] });
    } catch (error) {
      if (isPermissionError(error)) {
        return say(Status.FAILED, "rolePanelMenuBroken");
      }
      throw error;
    }
  }

  // Confirm, under "Change your roles?". The roles are named by their place
  // on the panel, so the question only stands while the panel is unchanged.
  // What it said it would add is added and what it said it would remove is
  // removed, whatever the member's roles are by now.
  async function handleMenuConfirm(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const answer = async (status, key, values = {}, { content = translate(language, key, values), components = [] } = {}) => {
      await interaction.update({ content, components, allowedMentions: { parse: [] } });
      return result(status, key, values);
    };
    const parsed = parseMenuConfirmId(interaction.customId);
    const panel = parsed && interaction.inCachedGuild() ? panelsOf(guildSettings, interaction.guildId).find((entry) => entry.id === parsed.panelId) : undefined;
    // Several roles at once is never right on a pick-only-one panel.
    if (!panel || panel.mode === PanelMode.UNIQUE || panelCheck(panel) !== parsed.check) {
      return answer(Status.REFUSED, "rolePanelMenuStale");
    }
    const guild = interaction.guild;
    if (!guild.members.me.permissions.has(PermissionFlagsBits.ManageRoles)) {
      return answer(Status.FAILED, "rolePanelMenuBroken");
    }
    const add = sortPicked(guild, panel, rolesAtPlaces(panel, parsed.add));
    const remove = sortPicked(guild, panel, rolesAtPlaces(panel, parsed.remove));
    try {
      const { content, values } = await applyMany(interaction.member, { add: add.usable, remove: remove.usable }, language, [...add.broken, ...remove.broken]);
      const on = confirmations?.isOn(interaction.guildId, interaction.member.id) ?? false;
      return answer(Status.SUCCESS, "rolePanelMenuChanged", values, { content, components: confirmations ? [confirmations.toggleRow(language, on)] : [] });
    } catch (error) {
      if (isPermissionError(error)) {
        return answer(Status.FAILED, "rolePanelMenuBroken");
      }
      throw error;
    }
  }

  return {
    name: COMMAND_NAME,
    data: buildRolePanelCommandData(),
    execute,
    autocomplete,
    // Turning confirmations on or off, and Cancel (shared with the country picker).
    components: confirmations?.components ?? {},
    componentPrefixes: {
      [BUTTON_PREFIX]: { label: "Role panel button", handle: handleButton },
      [CONFIRM_PREFIX]: { label: "Role panel button", handle: handleConfirm },
      [MENU_PREFIX]: { label: "Role panel dropdown", handle: handleMenu },
      [MENU_CONFIRM_PREFIX]: { label: "Role panel dropdown", handle: handleMenuConfirm },
      [WIZARD_PREFIX]: { label: "Role panel setup", handle: wizard.handle },
    },
    // For tests.
    wizard,
  };
}
