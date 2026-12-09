// /modlogs user:@someone [type]: a member's moderation history, newest first.
//
// The list comes in pages of MODLOGS_PAGE_SIZE with Previous and Next buttons,
// and a menu under it opens any case on the page for its full details (with a
// Back button to the list). The right-click "Moderation history" app shows the
// same view.
//
// Nothing is kept in memory: every button and menu carries what it needs in
// its custom ID, so they keep working after the bot restarts.
//
//   ml:p:<moderator>:<user>:<type or "all">:<page>   show that page
//   ml:c:<moderator>:<user>:<type or "all">:<page>   menu; its value is a case number
//
// Usable by members with Moderate Members or the mod role from /settings.

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  escapeMarkdown,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  time,
  TimestampStyles,
} from "discord.js";
import { discordLocalizations, pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { isModerator } from "../moderation/checks.js";
import { CaseAction } from "../moderation/caseStore.js";
import { actionName, buildCaseEmbed } from "../moderation/modLog.js";
import { commandVerdict, withGrant } from "../permissions/commandRules.js";
import { begin } from "./cases.js";
import { withDescription } from "./moderation.js";

export const MODLOGS_PAGE_SIZE = 10;
export const MODLOGS_PREFIX = "ml:";
const ALL_TYPES = "all";
// Discord's limits for a menu option.
const OPTION_LABEL_LENGTH = 100;
const OPTION_DESCRIPTION_LENGTH = 100;

// Choice names for /modlogs type, the same words cases use.
const ACTION_KEYS = {
  [CaseAction.BAN]: "caseActionBan",
  [CaseAction.SOFTBAN]: "caseActionSoftban",
  [CaseAction.UNBAN]: "caseActionUnban",
  [CaseAction.KICK]: "caseActionKick",
  [CaseAction.TIMEOUT]: "caseActionTimeout",
  [CaseAction.UNTIMEOUT]: "caseActionUntimeout",
  [CaseAction.WARN]: "caseActionWarn",
  [CaseAction.NOTE]: "caseActionNote",
};

// The case that ends each kind of punishment early.
const LIFTED_BY = {
  [CaseAction.BAN]: CaseAction.UNBAN,
  [CaseAction.TIMEOUT]: CaseAction.UNTIMEOUT,
};

const isCaseAction = (value) => Object.values(CaseAction).includes(value);
const isSnowflake = (value) => /^\d{17,20}$/.test(value ?? "");
const customId = (kind, { invokerId, userId, type, page }) => `${MODLOGS_PREFIX}${kind}:${invokerId}:${userId}:${type ?? ALL_TYPES}:${page}`;

// "ml:p:<moderator>:<user>:<type>:<page>" -> its parts, or null when it isn't one.
export function parseModlogsId(id) {
  const [prefix, kind, invokerId, userId, type, page] = String(id).split(":");
  if (`${prefix}:` !== MODLOGS_PREFIX || !["p", "c"].includes(kind) || !isSnowflake(invokerId) || !isSnowflake(userId)) {
    return null;
  }
  if ((type !== ALL_TYPES && !isCaseAction(type)) || !/^\d{1,6}$/.test(page)) {
    return null;
  }
  return { kind, invokerId, userId, type: type === ALL_TYPES ? undefined : type, page: Number(page) };
}

const oneLine = (reason) => reason.replace(/\s+/g, " ").trim();
const shortened = (value, length) => (value.length > length ? `${value.slice(0, length - 1)}…` : value);

export function buildModlogsCommandData() {
  const command = new SlashCommandBuilder()
    .setName("modlogs")
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers);
  return withDescription(command, "modlogsCommandDescription")
    .addUserOption((option) => withDescription(option.setName("user"), "modlogsUserOptionDescription").setRequired(true))
    .addStringOption((option) =>
      withDescription(option.setName("type"), "modlogsTypeOptionDescription").addChoices(
        ...Object.values(CaseAction).map((action) => ({
          name: translate("en", ACTION_KEYS[action]),
          name_localizations: discordLocalizations(ACTION_KEYS[action]),
          value: action,
        })),
      ),
    )
    .toJSON();
}

// One line per case: "**#12** Ban · 3 days ago · reason". `page` and `pages`
// (page counted from 0) add "Page 2 of 5" to the footer.
export function buildModlogsEmbed(user, cases, total, language, { page = 0, pages = 1 } = {}) {
  const text = (key, values) => translate(language, key, values);
  const lines = cases.map((moderationCase) => {
    const when = time(Math.floor(moderationCase.createdAt / 1000), TimestampStyles.RelativeTime);
    const reason = shortened(oneLine(moderationCase.reason ?? text("caseNoReason")), 80);
    return `**#${moderationCase.number}** ${actionName(language, moderationCase)} · ${when} · ${escapeMarkdown(reason)}`;
  });
  const footer = [text("modlogsPage", { page: page + 1, pages, total }), text("caseFooter", { id: user.id })];
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(text("modlogsTitle", { user: user.tag ?? user.username ?? user.id }))
    .setDescription(lines.join("\n"))
    .setFooter({ text: footer.join(" · ") });
}

// Whether a timed or liftable punishment still stands, as a line for the case
// details, or null when the bot can't tell (warnings, kicks, notes…).
export function caseStatusLine(moderationCase, { store, language, now = Date.now() }) {
  const text = (key, values) => translate(language, key, values);
  const liftedBy = LIFTED_BY[moderationCase.action];
  if (!liftedBy) {
    return null;
  }
  const lifted = store.nextCaseOfAction(moderationCase.guildId, moderationCase.userId, liftedBy, moderationCase.number);
  if (lifted && (!moderationCase.expiresAt || lifted.createdAt < moderationCase.expiresAt)) {
    return text("caseStatusLifted", { number: lifted.number });
  }
  if (!moderationCase.expiresAt) {
    return null;
  }
  const end = time(Math.floor(moderationCase.expiresAt / 1000), TimestampStyles.RelativeTime);
  return text(moderationCase.expiresAt > now ? "caseStatusActive" : "caseStatusEnded", { time: end });
}

// Builds the two screens. Options:
//   store          the CaseStore
//   dashboardUrl   adds an "Open on the dashboard" button to case details (may be unset)
//   now            the clock (tests)
export function createModlogsView({ store, dashboardUrl, now = Date.now }) {
  // The list: a page of cases, the page buttons and the menu that opens one.
  // `user` is a User, or just { id } when Discord couldn't find them.
  // Returns message options, or null when the member has no such cases.
  function listPage({ guildId, invokerId, user, type, page = 0, language }) {
    const text = (key, values) => translate(language, key, values);
    const counts = store.countCases(guildId, user.id);
    const total = type ? (counts[type] ?? 0) : Object.values(counts).reduce((sum, count) => sum + count, 0);
    if (total === 0) {
      return null;
    }
    const pages = Math.ceil(total / MODLOGS_PAGE_SIZE);
    // Cases can be deleted between two presses.
    const current = Math.min(Math.max(page, 0), pages - 1);
    const cases = store.listCases(guildId, user.id, MODLOGS_PAGE_SIZE, type, current * MODLOGS_PAGE_SIZE);
    const shownUser = user.tag || user.username ? user : { id: user.id, tag: cases[0]?.userTag };
    const ids = { invokerId, userId: user.id, type };

    const menu = new StringSelectMenuBuilder()
      .setCustomId(customId("c", { ...ids, page: current }))
      .setPlaceholder(text("modlogsPickCase"))
      .addOptions(
        cases.map((moderationCase) => ({
          label: shortened(`#${moderationCase.number} · ${actionName(language, moderationCase)}`, OPTION_LABEL_LENGTH),
          description: shortened(oneLine(moderationCase.reason ?? text("caseNoReason")) || text("caseNoReason"), OPTION_DESCRIPTION_LENGTH),
          value: String(moderationCase.number),
        })),
      );
    const components = [new ActionRowBuilder().addComponents(menu)];
    if (pages > 1) {
      components.push(
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(customId("p", { ...ids, page: Math.max(current - 1, 0) }))
            .setLabel(text("modlogsPrevious"))
            .setEmoji("◀️")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(current === 0),
          new ButtonBuilder()
            // Past the last page when disabled, so the two IDs always differ.
            .setCustomId(customId("p", { ...ids, page: current + 1 }))
            .setLabel(text("modlogsNext"))
            .setEmoji("▶️")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(current >= pages - 1),
        ),
      );
    }
    return {
      content: "",
      embeds: [buildModlogsEmbed(shownUser, cases, total, language, { page: current, pages })],
      components,
      allowedMentions: { parse: [] },
    };
  }

  // One case in full, with Back to the page it was opened from. Returns null
  // when the case is gone or belongs to someone else.
  function casePage({ guildId, invokerId, userId, type, page, number, language }) {
    const text = (key, values) => translate(language, key, values);
    const moderationCase = store.getCase(guildId, number);
    if (!moderationCase || moderationCase.userId !== userId) {
      return null;
    }
    const embed = buildCaseEmbed(moderationCase, language);
    const status = caseStatusLine(moderationCase, { store, language, now: now() });
    if (status) {
      embed.addFields({ name: text("caseStatus"), value: status, inline: true });
    }
    const buttons = [
      new ButtonBuilder()
        .setCustomId(customId("p", { invokerId, userId, type, page }))
        .setLabel(text("modlogsBack"))
        .setEmoji("↩️")
        .setStyle(ButtonStyle.Secondary),
    ];
    if (moderationCase.logChannelId && moderationCase.logMessageId) {
      buttons.push(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setLabel(text("modlogsOpenLogPost"))
          .setURL(`https://discord.com/channels/${guildId}/${moderationCase.logChannelId}/${moderationCase.logMessageId}`),
      );
    }
    if (dashboardUrl) {
      buttons.push(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setLabel(text("modlogsOpenDashboard"))
          .setURL(`${dashboardUrl}/g/${guildId}/cases?case=${moderationCase.number}`),
      );
    }
    return { content: "", embeds: [embed], components: [new ActionRowBuilder().addComponents(buttons)], allowedMentions: { parse: [] } };
  }

  return { listPage, casePage };
}

// Options:
//   guildSettings    for the mod role and the server's command rules
//   moderation       the moderation service (see moderation/moderationService.js)
//   forcedLanguage   reply in this language for everyone (BOT_LANGUAGE)
//   dashboardUrl     DASHBOARD_URL, for the link on case details (may be unset)
export function createModlogsCommand({ guildSettings, moderation, forcedLanguage, dashboardUrl, now = Date.now }) {
  // Without `moderation` (registering) only the data is used.
  const view = moderation ? createModlogsView({ store: moderation.store, dashboardUrl, now }) : null;
  const data = buildModlogsCommandData();

  async function execute(interaction) {
    const { language, answer, refusal } = begin(interaction, { guildSettings, forcedLanguage });
    if (refusal) {
      return refusal();
    }
    const user = interaction.options.getUser("user", true);
    const chosen = interaction.options.getString?.("type");
    const type = isCaseAction(chosen) ? chosen : undefined;
    const page = view.listPage({ guildId: interaction.guildId, invokerId: interaction.user.id, user, type, language });
    if (!page) {
      return type
        ? answer(Status.SUCCESS, "modlogsNoneOfType", { user: `<@${user.id}>`, type: translate(language, ACTION_KEYS[type]) })
        : answer(Status.SUCCESS, "modlogsNone", { user: `<@${user.id}>` });
    }
    await interaction.reply({ ...page, flags: MessageFlags.Ephemeral });
    return result(Status.SUCCESS);
  }

  // A press can come long after the command (the buttons outlive restarts), so
  // the moderator's access is checked again, the way the command's was.
  function stillAllowed(interaction) {
    const verdict = commandVerdict(interaction, { name: "modlogs", data }, guildSettings);
    if (verdict.refusal) {
      return false;
    }
    let memberPermissions = interaction.memberPermissions;
    if (verdict.grant) {
      memberPermissions = withGrant(memberPermissions, verdict.grant);
    } else if (verdict.only !== undefined) {
      memberPermissions = withGrant(0n, verdict.only);
    }
    return isModerator({ memberPermissions, member: interaction.member, guildId: interaction.guildId }, PermissionFlagsBits.ModerateMembers, guildSettings);
  }

  // Previous, Next, Back and the case menu. Looking around isn't logged, so
  // only refusals return an outcome.
  async function pressed(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const text = (key, values) => translate(language, key, values);
    const refuse = async (key, values = {}) => {
      await interaction.reply({ content: text(key, values), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      return result(Status.REFUSED, key, values);
    };
    const target = parseModlogsId(interaction.customId);
    if (!target || !interaction.inCachedGuild()) {
      return refuse("modlogsExpired");
    }
    if (target.invokerId !== interaction.user.id) {
      return refuse("modlogsNotYours");
    }
    if (!stillAllowed(interaction)) {
      return refuse("modNoPermission", { permission: text("permModerateMembers") });
    }
    const place = { guildId: interaction.guildId, invokerId: target.invokerId, type: target.type, language };

    if (target.kind === "c") {
      const number = Number(interaction.values?.[0]);
      const details = Number.isSafeInteger(number) ? view.casePage({ ...place, userId: target.userId, page: target.page, number }) : null;
      if (details) {
        await interaction.update(details);
        return null;
      }
      // The case was deleted since the list was shown: show the list as it is now.
    }
    const user = (await interaction.client?.users?.fetch(target.userId).catch(() => null)) ?? { id: target.userId };
    const page = view.listPage({ ...place, user, page: target.page });
    await interaction.update(
      page ?? { content: text("modlogsNone", { user: `<@${target.userId}>` }), embeds: [], components: [], allowedMentions: { parse: [] } },
    );
    return null;
  }

  return {
    name: "modlogs",
    data,
    execute,
    view,
    componentPrefixes: { [MODLOGS_PREFIX]: { label: "Moderation history buttons", handle: pressed } },
  };
}
