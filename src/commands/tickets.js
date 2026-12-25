// The /tickets command and the ticket buttons.
//
//   /tickets panel channel:#support [staff-role:@Support] [title:…] [message:…]
//                                         post the panel in that channel: the one already there is posted
//                                         again, else a new panel is added (up to 10 per server); the title
//                                         and message are saved with its look, the staff role with its roles
//   /tickets off [channel:#…]             remove a panel (open tickets stay); the channel picks which
//   /tickets close [reason:…]             close the ticket you're in
//   /tickets add member:@x                bring someone into this ticket
//   /tickets remove member:@x             take them out again
//   /tickets list                         the open tickets
//   /tickets transfer member:@… [reason]  hand the ticket to another staff member (staff)
//   /tickets subrep-add member:@…         let another staff member write in a claimed ticket (its claimer)
//   /tickets subrep-remove member:@…      stop that
//   /tickets rename name:…                rename the ticket you're in (staff)
//   /tickets close-request [reason:…]     ask the member whether the ticket can be closed, with
//                                         Close and Keep open buttons for them (staff)
//   /tickets log [channel:#…]             where the ticket log goes (empty: the mod log)
//   /tickets log-event event:<…> enabled:<…>  switch one kind of ticket log entry off or on
//
// A server can have several panels (tickets/panels.js). Each panel's look
// (embed, buttons or dropdown, intro message, thread names), staff roles, who
// may open tickets, and categories (each with its own questions, staff roles,
// who may open it, intro and thread name) are set on the dashboard's Tickets
// page; see tickets/panel.js and tickets/categories.js.
//
// Members open a ticket with the panel's button, which asks what they need
// help with. The ticket is a private thread in the panel's channel, or (the
// panel's "mode") a private channel of its own in a category, with the member
// and the staff roles in it, and a Close button that the member or staff can
// press. Closing saves the transcript, then deletes the thread or channel (or,
// when the panel keeps closed tickets, locks and archives the thread, or hides
// the channel from the member and moves it to the closed category). Panel and off need Manage Server; the rest needs ticket staff
// (see tickets/tickets.js). Tickets are saved in data/bot.db (tickets/ticketStore.js).
// Closing a ticket saves its transcript. Everything that happens to a ticket,
// here or in Discord itself (renaming, archiving, adding people by hand,
// deleting the thread), goes in its history and the ticket log
// (tickets/ticketLog.js).

import {
  ActionRowBuilder,
  AttachmentBuilder,
  AuditLogEvent,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  CheckboxGroupBuilder,
  escapeMarkdown,
  FileUploadBuilder,
  InteractionContextType,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  RadioGroupBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  OverwriteType,
  ThreadAutoArchiveDuration,
} from "discord.js";
import { discordLocalizations, pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { saveAttachments } from "../logs/messageMedia.js";
import { pickedValues, showForm as showFormWithFallback } from "../messages/forms.js";
import { limitOf, limitValues } from "../plans/plans.js";
import { Setting } from "../settings/guildSettings.js";
import {
  addStaff,
  buildPanelComponents,
  categoryHasRoom,
  CLOSE_DELETE_DELAY_MS,
  isTicketChannel,
  TICKET_CHANNEL_ACCESS_EDIT,
  ticketChannelName,
  ticketChannelOverwrites,
  ticketChannelParent,
  buildPanelMessage,
  buildRatingRequest,
  buildTicketWelcome,
  CLAIM_BUTTON,
  CLOSE_BUTTON,
  RATE_PREFIX,
  FORM_ID,
  FORM_INPUT,
  isTicketStaff,
  MAX_MESSAGE_LENGTH,
  MAX_OPEN_TICKETS,
  MAX_REASON_LENGTH,
  MAX_SUBJECT_LENGTH,
  MAX_TITLE_LENGTH,
  FORM_PREFIX,
  MENU_ID,
  OPEN_BUTTON,
  OPEN_PREFIX,
  questionInput,
  serverLanguage,
  TICKET_PERMISSIONS,
  mayOpen,
  ticketStaffRoleIds,
  ticketThreadName,
} from "../tickets/tickets.js";
import {
  extraPanels,
  findPanel,
  isPosted,
  MAIN_PANEL,
  newPanelId,
  PANEL_PREFIX,
  panelCustomId,
  parsePanelCustomId,
  saveExtraPanels,
  saveMainPanel,
  ticketPanels,
} from "../tickets/panels.js";
import { normalizeLook } from "../tickets/panel.js";
import { MAX_BLOCK_REASON_LENGTH, MAX_TICKET_BLOCKS } from "../tickets/ticketStore.js";
import { idleStep, MAX_AUTO_CLOSE_HOURS, normalizeTicketSupport, warningHours } from "../tickets/support.js";
import { findCategory, MAX_QUESTION_FILES, MAX_SHOWN_CHOICES, subjectFromAnswers } from "../tickets/categories.js";
import { createReplyPinger } from "../tickets/replyPing.js";
import { closeLockedOut, createClaimLock, lockedOut, MAX_SUB_REPS } from "../tickets/claimLock.js";
import { buildTicketTranscript, fetchThreadMessages } from "../tickets/transcript.js";
import { buildTranscriptData } from "../transcripts/snapshot.js";
import { noTicketLog, TICKET_EVENTS, TicketEvent } from "../tickets/ticketLog.js";
import { assistButton, createTicketAi } from "../tickets/ticketAi.js";
import { noTicketAssistant } from "../ai/ticketAssistant.js";
import { isPermissionError } from "../utils/discordErrors.js";
import { accentColor } from "../branding/branding.js";
import { sendDm } from "../utils/dms.js";
import { servesGuild } from "../guilds/guildScope.js";

const COMMAND_NAME = "tickets";

// Discord refusing a channel because its category already has 50.
const isCategoryFullError = (error) => error?.code === 30013 || JSON.stringify(error?.rawError ?? {}).includes("CHANNEL_PARENT_MAX_CHANNELS");

function withDescription(builder, key) {
  return builder.setDescription(translate("en", key)).setDescriptionLocalizations(discordLocalizations(key));
}

const memberOption = (option) => withDescription(option.setName("member"), "ticketsMemberOptionDescription").setRequired(true);

// The /tickets log-event choices, named like "Opened" in each language.
const eventNameKey = (event) => `ticketLogEvent${event[0].toUpperCase()}${event.slice(1)}`;
export const TICKET_LOG_EVENT_CHOICES = TICKET_EVENTS.map((value) => ({
  name: translate("en", eventNameKey(value)),
  name_localizations: discordLocalizations(eventNameKey(value)),
  value,
}));

// What the bot needs in the ticket log channel.
const POST_LOGS = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.EmbedLinks,
  PermissionFlagsBits.AttachFiles,
];

// Discord writes the audit log entry a moment after sending the event.
const AUDIT_LOG_DELAY_MS = 1500;
// Entries older than this belong to an earlier change.
const AUDIT_LOG_MAX_AGE_MS = 30_000;
// People who join a ticket this soon after it opens came with it (the member,
// and the staff role brought in by the welcome message), so they aren't logged.
export const OPEN_GRACE_MS = 60_000;
// How long a change made with /tickets add or remove waits for Discord's event,
// which is then skipped (the command already logged it, with who did it).
const EXPECTED_CHANGE_MS = 30_000;

const sleepFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// /tickets block: how long the reason may be, and how many members a server
// can keep blocked (shared with the dashboard's Tickets page).
export { MAX_BLOCK_REASON_LENGTH, MAX_TICKET_BLOCKS };

export function buildTicketsCommandData() {
  const command = new SlashCommandBuilder()
    .setName(COMMAND_NAME)
    .setContexts(InteractionContextType.Guild)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);
  return withDescription(command, "ticketsCommandDescription")
    .addSubcommand((sub) =>
      withDescription(sub.setName("panel"), "ticketsPanelDescription")
        .addChannelOption((option) =>
          withDescription(option.setName("channel"), "ticketsPanelChannelOptionDescription")
            .setRequired(true)
            .addChannelTypes(ChannelType.GuildText),
        )
        .addRoleOption((option) => withDescription(option.setName("staff-role"), "ticketsPanelStaffRoleOptionDescription"))
        .addStringOption((option) =>
          withDescription(option.setName("title"), "ticketsPanelTitleOptionDescription").setMaxLength(MAX_TITLE_LENGTH),
        )
        .addStringOption((option) =>
          withDescription(option.setName("message"), "ticketsPanelMessageOptionDescription").setMaxLength(MAX_MESSAGE_LENGTH),
        ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("off"), "ticketsOffDescription").addChannelOption((option) =>
        withDescription(option.setName("channel"), "ticketsOffChannelOptionDescription").addChannelTypes(ChannelType.GuildText),
      ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("close"), "ticketsCloseDescription").addStringOption((option) =>
        withDescription(option.setName("reason"), "ticketsReasonOptionDescription").setMaxLength(MAX_REASON_LENGTH),
      ),
    )
    .addSubcommand((sub) => withDescription(sub.setName("add"), "ticketsAddDescription").addUserOption(memberOption))
    .addSubcommand((sub) => withDescription(sub.setName("remove"), "ticketsRemoveDescription").addUserOption(memberOption))
    .addSubcommand((sub) => withDescription(sub.setName("list"), "ticketsListDescription"))
    .addSubcommand((sub) =>
      withDescription(sub.setName("block"), "ticketsBlockDescription")
        .addUserOption(memberOption)
        .addStringOption((option) => withDescription(option.setName("reason"), "ticketsBlockReasonOptionDescription").setMaxLength(MAX_BLOCK_REASON_LENGTH)),
    )
    .addSubcommand((sub) => withDescription(sub.setName("unblock"), "ticketsUnblockDescription").addUserOption(memberOption))
    .addSubcommand((sub) => withDescription(sub.setName("blocked"), "ticketsBlockedDescription"))
    .addSubcommand((sub) => withDescription(sub.setName("claim"), "ticketsClaimDescription"))
    .addSubcommand((sub) =>
      withDescription(sub.setName("transfer"), "ticketsTransferDescription")
        .addUserOption((option) => withDescription(option.setName("member"), "ticketsTransferMemberOptionDescription").setRequired(true))
        .addStringOption((option) => withDescription(option.setName("reason"), "ticketsTransferReasonOptionDescription").setMaxLength(MAX_REASON_LENGTH)),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("subrep-add"), "ticketsSubRepAddDescription").addUserOption((option) =>
        withDescription(option.setName("member"), "ticketsSubRepMemberOptionDescription").setRequired(true),
      ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("subrep-remove"), "ticketsSubRepRemoveDescription").addUserOption((option) =>
        withDescription(option.setName("member"), "ticketsSubRepMemberOptionDescription").setRequired(true),
      ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("rename"), "ticketsRenameDescription").addStringOption((option) =>
        withDescription(option.setName("name"), "ticketsRenameNameOptionDescription").setRequired(true).setMinLength(1).setMaxLength(MAX_TICKET_NAME_LENGTH),
      ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("close-request"), "ticketsCloseRequestDescription").addStringOption((option) =>
        withDescription(option.setName("reason"), "ticketsReasonOptionDescription").setMaxLength(MAX_REASON_LENGTH),
      ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("auto-close"), "ticketsAutoCloseDescription").addIntegerOption((option) =>
        withDescription(option.setName("hours"), "ticketsAutoCloseHoursOptionDescription")
          .setRequired(true)
          .setMinValue(0)
          .setMaxValue(MAX_AUTO_CLOSE_HOURS),
      ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("ratings"), "ticketsRatingsDescription").addBooleanOption((option) =>
        withDescription(option.setName("enabled"), "ticketsRatingsEnabledOptionDescription").setRequired(true),
      ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("log"), "ticketsLogDescription").addChannelOption((option) =>
        withDescription(option.setName("channel"), "ticketsLogChannelOptionDescription").addChannelTypes(
          ChannelType.GuildText,
          ChannelType.GuildAnnouncement,
        ),
      ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("log-event"), "ticketsLogEventDescription")
        .addStringOption((option) =>
          withDescription(option.setName("event"), "ticketsLogEventOptionDescription")
            .setRequired(true)
            .addChoices(...TICKET_LOG_EVENT_CHOICES),
        )
        .addBooleanOption((option) => withDescription(option.setName("enabled"), "ticketsLogEnabledOptionDescription").setRequired(true)),
    )
    .toJSON();
}

const timestamp = (ms, style) => `<t:${Math.floor(ms / 1000)}:${style}>`;
// Thread and channel names: Discord allows 100 characters.
const MAX_TICKET_NAME_LENGTH = 100;
// Close request buttons: tcr:<close|keep>:<ticket id>[:<who asked>]. Buttons
// from before the asker was added have no fourth part.
export const CLOSE_REQUEST_PREFIX = "tcr:";

// The form a ticket opens with: the category's questions, or "What do you
// need help with?". A question is a text box, a list to pick one or several
// from, or a place for files:
//   pick one       every choice shown at once (a radio group) for up to
//                  MAX_SHOWN_CHOICES, a dropdown for a longer list
//   pick several   boxes to tick
//   files          up to MAX_QUESTION_FILES
// A list's or a file question's hint goes under the question, since those
// have no box to put it in. `plain` builds the form with text boxes and
// dropdowns only, for when Discord turns the newer fields down: lists become
// dropdowns and file questions are left out (staff can ask in the ticket).
export function buildTicketForm(language, category, panelId, { plain = false } = {}) {
  const answerInput = (customId, question = {}) => {
    const input = new TextInputBuilder()
      .setCustomId(customId)
      .setStyle(question.style === "short" ? TextInputStyle.Short : TextInputStyle.Paragraph)
      .setRequired(question.required ?? true)
      .setMaxLength(Math.min(question.maxLength ?? MAX_SUBJECT_LENGTH, MAX_SUBJECT_LENGTH))
      .setPlaceholder(question.placeholder ?? translate(language, "ticketFormPlaceholder"));
    return question.minLength ? input.setMinLength(question.minLength) : input;
  };
  const form = new ModalBuilder()
    .setCustomId(panelCustomId(panelId, "form", category?.id))
    .setTitle((category?.label ?? translate(language, "ticketFormTitle")).slice(0, 45));
  // The choices of a list, each one's value its position.
  const optionsOf = (question) => question.choices.map((choice, index) => ({ label: choice, value: String(index) }));
  const required = (question) => question.required ?? true;
  // A dropdown: one pick, or as many as there are choices.
  const menuInput = (customId, question, most = 1) => {
    const menu = new StringSelectMenuBuilder()
      .setCustomId(customId)
      .setRequired(required(question))
      .setMinValues(required(question) ? 1 : 0)
      .setMaxValues(most)
      .addOptions(optionsOf(question));
    return question.placeholder ? menu.setPlaceholder(question.placeholder) : menu;
  };
  const hinted = (label, question) => (question.placeholder ? label.setDescription(question.placeholder) : label);
  const field = (question, index) => {
    const customId = questionInput(index);
    const label = new LabelBuilder().setLabel(question.label);
    const choices = question.choices ?? [];
    if (question.style === "file") {
      return plain
        ? null
        : hinted(label, question).setFileUploadComponent(
            new FileUploadBuilder().setCustomId(customId).setRequired(required(question)).setMinValues(required(question) ? 1 : 0).setMaxValues(MAX_QUESTION_FILES),
          );
    }
    if (question.style === "multi" && choices.length > 0) {
      return plain
        ? label.setStringSelectMenuComponent(menuInput(customId, question, choices.length))
        : hinted(label, question).setCheckboxGroupComponent(
            new CheckboxGroupBuilder()
              .setCustomId(customId)
              .setRequired(required(question))
              .setMinValues(required(question) ? 1 : 0)
              .setMaxValues(choices.length)
              .addOptions(optionsOf(question)),
          );
    }
    if (question.style === "choice" && choices.length > 0) {
      return !plain && choices.length <= MAX_SHOWN_CHOICES
        ? hinted(label, question).setRadioGroupComponent(new RadioGroupBuilder().setCustomId(customId).setRequired(required(question)).addOptions(optionsOf(question)))
        : label.setStringSelectMenuComponent(menuInput(customId, question));
    }
    return label.setTextInputComponent(answerInput(customId, question));
  };
  const fields = (category?.questions ?? []).map(field).filter(Boolean);
  if (fields.length > 0) {
    return form.addLabelComponents(fields);
  }
  return form.addLabelComponents(new LabelBuilder().setLabel(translate(language, "ticketFormLabel")).setTextInputComponent(answerInput(FORM_INPUT)));
}

// A question's answer, or undefined if the form didn't have it. A list
// answers with the text of what was picked ("" when nothing was; several
// picks are joined with commas); a choice that is no longer on the list is
// left out. A file question answers with the files' names, and the files
// themselves are posted in the ticket (formFiles below).
function formValue(interaction, customId, question = null) {
  try {
    if (question?.style === "choice" || question?.style === "multi") {
      const picked = pickedValues(interaction, customId);
      if (picked === null) {
        return undefined;
      }
      const texts = picked.map((value) => question.choices?.[Number(value)]).filter(Boolean);
      return question.style === "choice" ? (texts[0] ?? "") : texts.join(", ");
    }
    if (question?.style === "file") {
      const files = formFiles(interaction, customId);
      return files === null ? undefined : files.map((file) => `📎 ${file.name ?? "file"}`).join("\n");
    }
    return interaction.fields.getTextInputValue(customId);
  } catch {
    return undefined;
  }
}

// The files a form's file question came back with: a list (empty when the
// member added none), or null if the form didn't have the question.
function formFiles(interaction, customId) {
  if (!interaction.fields?.fields?.has?.(customId)) {
    return null;
  }
  try {
    return [...(interaction.fields.getUploadedFiles(customId)?.values() ?? [])].slice(0, MAX_QUESTION_FILES);
  } catch {
    return [];
  }
}

const cleanAnswer = (text) => (text ?? "").replace(/\r\n?/g, "\n").trim().slice(0, MAX_SUBJECT_LENGTH);

// The category a button, dropdown pick or form is for: undefined for the
// single default button, null when the category was removed since.
function categoryOf(panel, categoryId) {
  if (!categoryId) {
    return undefined;
  }
  return findCategory(panel.categories, categoryId) ?? null;
}

// Options:
//   tickets      the TicketStore (only needed to run the command, not to register it)
//   ticketLog    saves and posts what happens to tickets (tickets/ticketLog.js)
//   ticketAssistant  the AI assistant (ai/ticketAssistant.js; tickets/ticketAi.js
//                runs it in tickets): triage, Staff assist, close summaries,
//                answers to members
//   memberReplyDelayMs  how long the AI waits after a member writes (tests use 0)
//   fetchFile    downloads the files of a form's file questions (fetch by default)
//   guildSettings, logger, forcedLanguage, now, sleep
export function createTicketsCommand({
  tickets,
  guildSettings,
  logger,
  forcedLanguage,
  ticketLog = noTicketLog,
  ticketAssistant = noTicketAssistant,
  now = Date.now,
  sleep = sleepFor,
  memberReplyDelayMs,
  fetchFile = fetch,
  automod = null,
}) {
  const ticketAi = createTicketAi({ tickets, assistant: ticketAssistant, ticketLog, guildSettings, logger, forcedLanguage, now, memberReplyDelayMs });
  // "<thread id>:<user id>" -> when a change made by a command stops being expected.
  const expectedChanges = new Map();
  const replyPinger = createReplyPinger({ logger });
  const claimLock = createClaimLock({ logger, now, sleep });

  function expectChange(threadId, userId) {
    const at = now();
    for (const [key, until] of expectedChanges) {
      if (until < at) {
        expectedChanges.delete(key);
      }
    }
    expectedChanges.set(`${threadId}:${userId}`, at + EXPECTED_CHANGE_MS);
  }

  function wasExpected(threadId, userId) {
    const key = `${threadId}:${userId}`;
    const until = expectedChanges.get(key);
    expectedChanges.delete(key);
    return until !== undefined && until >= now();
  }

  // Who made a change in Discord itself, from the audit log (needs View Audit
  // Log). null when it's unknown or nobody did (Discord archiving a quiet thread).
  async function auditActor(guild, type, targetId, matches = () => true) {
    if (!guild?.members?.me?.permissions?.has(PermissionFlagsBits.ViewAuditLog)) {
      return null;
    }
    await sleep(AUDIT_LOG_DELAY_MS);
    try {
      const logs = await guild.fetchAuditLogs({ type, limit: 10 });
      const entry = logs.entries.find(
        (candidate) => candidate.targetId === targetId && now() - candidate.createdTimestamp < AUDIT_LOG_MAX_AGE_MS && matches(candidate),
      );
      return entry?.executorId ?? null;
    } catch (error) {
      logger.debug("Couldn't read the audit log for a ticket", { guildId: guild.id, error });
      return null;
    }
  }
  const changed = (key) => (entry) => entry.changes?.some((change) => change.key === key) ?? false;

  // Replies privately (or edits the deferred reply) and returns the log outcome.
  function answerer(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const text = (key, values) => translate(language, key, values);
    const answer = async (status, key, values = {}) => {
      const payload = { content: text(key, values), allowedMentions: { parse: [] } };
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(payload);
      } else {
        await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
      }
      return result(status, key, values);
    };
    return { language, text, answer };
  }

  // The panel's channel, if the bot can open tickets there. Tickets that are
  // channels of their own only need the panel channel to exist (their
  // category is checked when one is made).
  function usableChannel(guild, channelId, mode = "thread") {
    const channel = guild.channels.cache.get(channelId);
    const me = guild.members.me;
    if (channel?.type !== ChannelType.GuildText || !me) {
      return undefined;
    }
    return mode === "channel" || channel.permissionsFor(me)?.has(TICKET_PERMISSIONS) ? channel : undefined;
  }

  // The member's open ticket, unless its thread is gone or archived (then it's
  // closed on the spot, so they can open a new one). Normally the thread's own
  // events have closed it already; this catches what happened while the bot was offline.
  function liveTicket(guild, userId) {
    const ticket = tickets.openForUser(guild.id, userId);
    if (!ticket) {
      return undefined;
    }
    const thread = ticket.threadId && guild.channels.cache.get(ticket.threadId);
    if (thread && !thread.archived) {
      return ticket;
    }
    // Closed right away; the transcript and log entry follow without holding up the member.
    void closeQuietly(guild, ticket, { thread: thread || null, reason: thread ? "Thread archived" : "Thread deleted" });
    return undefined;
  }

  // Closes a ticket without a command (its thread was archived or is gone),
  // saves what it can of the transcript and logs it. Closing happens before
  // the first await, so callers needn't wait. Never throws.
  async function closeQuietly(guild, ticket, { thread, closedBy = null, reason }) {
    const closed = tickets.close(ticket.id, { closedBy, reason, closedAt: now() });
    if (!closed) {
      return undefined;
    }
    logger.info("Ticket closed", { guildId: ticket.guildId, ticket: ticket.number, reason });
    const saved = thread ? await saveTranscript(thread, closed, guild) : undefined;
    await ticketLog.record(guild, closed, {
      event: TicketEvent.CLOSED,
      actorId: closedBy,
      detail: reason,
      transcript: saved?.transcript,
      transcriptData: saved?.data,
      messageCount: saved?.messageCount,
      aiSummary: await ticketAi.summarizeClosed(guild, closed, saved?.messages),
    });
    // Archived by someone (or Discord) already: deleted when the panel
    // deletes closed tickets, else left as it is.
    await finishClosed(guild, thread, closed, saved, { delay: false, keep: false, reason: `Ticket #${ticket.number} closed (${reason})` });
    return closed;
  }

  // What happens to a closed ticket's thread or channel, by its panel's
  // setting: deleted (after `delay`, so people see it close), or kept (a
  // thread locked and archived, a channel hidden from the member and moved to
  // the closed category). It's only deleted once its transcript is saved
  // (`saved`); otherwise it's kept, so nothing is lost. `keep: false` leaves a
  // kept one as it is. Never throws.
  async function finishClosed(guild, place, ticket, saved, { delay = true, keep = true, reason }) {
    if (!place || !guild) {
      return;
    }
    const look = findPanel(guildSettings, guild.id, ticket.panelId)?.look ?? normalizeLook(null);
    if (look.onClose === "delete") {
      if (saved) {
        if (await deleteClosed(place, ticket, { delay, reason })) {
          return;
        }
      } else {
        logger.warn("Kept a closed ticket instead of deleting it: its transcript couldn't be saved", { guildId: guild.id, ticket: ticket.number });
      }
    }
    if (keep) {
      await keepClosed(guild, place, ticket, look, reason);
    }
  }

  // Deletes a closed ticket's thread or channel. Returns whether it's gone.
  async function deleteClosed(place, ticket, { delay, reason }) {
    if (delay) {
      await sleep(CLOSE_DELETE_DELAY_MS);
    }
    // Unarchived (so reopened) in the meantime: it stays.
    if (tickets.get(ticket.id)?.closedAt === null) {
      return true;
    }
    // Noted first, so the delete event doesn't log it as a ticket deleted by hand.
    tickets.markGone(ticket.id);
    try {
      await place.delete(reason);
      logger.info("Closed ticket deleted", { guildId: ticket.guildId, ticket: ticket.number });
      return true;
    } catch (error) {
      if (error?.status === 404 || error?.code === 10003) {
        return true;
      }
      tickets.markGone(ticket.id, false);
      logger.warn(
        isTicketChannel(place)
          ? "Couldn't delete a closed ticket's channel; give the bot Manage Channels there"
          : "Couldn't delete a closed ticket's thread; give the bot Manage Threads in its channel",
        { guildId: ticket.guildId, ticket: ticket.number, error },
      );
      return false;
    }
  }

  // Keeps a closed ticket readable for staff only.
  async function keepClosed(guild, place, ticket, look, reason) {
    if (!isTicketChannel(place)) {
      await place
        .edit({ locked: true, archived: true, reason })
        .catch((error) => logger.warn("Couldn't lock and archive a closed ticket", { guildId: ticket.guildId, ticket: ticket.number, error }));
      return;
    }
    // Everyone let in one by one (the member, people added) loses access; staff roles keep it.
    const botId = guild.members.me?.id;
    const people = [...(place.permissionOverwrites?.cache?.values() ?? [])].filter((entry) => entry.type === OverwriteType.Member && entry.id !== botId);
    for (const entry of people) {
      await place.permissionOverwrites
        .delete(entry.id, reason)
        .catch((error) => logger.warn("Couldn't take someone out of a closed ticket channel", { guildId: ticket.guildId, ticket: ticket.number, error }));
    }
    const closedCategoryId = look.closedCategoryId;
    if (closedCategoryId && place.parentId !== closedCategoryId) {
      if (categoryHasRoom(guild, closedCategoryId)) {
        await place
          .setParent(closedCategoryId, { lockPermissions: false, reason })
          .catch((error) => logger.warn("Couldn't move a closed ticket channel to the closed category", { guildId: ticket.guildId, ticket: ticket.number, error }));
      } else {
        logger.warn("The closed tickets category is full or gone; the closed ticket stays where it is", { guildId: ticket.guildId, ticket: ticket.number });
      }
    }
  }

  // Saves the conversation, as text and as data for the dashboard's
  // transcript page. Returns { transcript, data, messageCount, messages }, or undefined
  // if it couldn't be read. Never throws: a ticket whose history can't be read still closes.
  async function saveTranscript(thread, ticket, guild) {
    try {
      const messages = await fetchThreadMessages(thread);
      const names = {};
      for (const message of messages) {
        names[message.author.id] ??= message.author.tag ?? message.author.username;
      }
      for (const id of [ticket.userId, ticket.closedBy]) {
        const member = id && guild.members.cache.get(id);
        names[id] ??= member?.user?.tag ?? member?.user?.username;
      }
      const transcript = buildTicketTranscript({ ticket, guildName: guild.name, messages, names });
      const data = buildTranscriptData({ guild, channel: thread, messages });
      tickets.setTranscript(ticket.id, transcript, messages.length, data);
      return { transcript, data, messageCount: messages.length, messages };
    } catch (error) {
      logger.warn("Couldn't save a ticket's transcript", { guildId: guild.id, ticket: ticket.number, error });
      return undefined;
    }
  }

  // The claim lock on closing (tickets/claimLock.js): a refusal naming the
  // claimer when `interaction.user` may not close this claimed ticket, else null.
  function closeRefusal(interaction, ticket, { memberAccepting = false } = {}) {
    const locked = findPanel(guildSettings, ticket.guildId, ticket.panelId)?.look?.claimLock === true;
    if (!closeLockedOut({ ticket, userId: interaction.user.id, locked, memberAccepting })) {
      return null;
    }
    return answerer(interaction).answer(Status.REFUSED, "ticketCloseClaimedOnly", { user: `<@${ticket.claimedBy}>` });
  }

  // Marks the ticket closed, says so in the ticket, saves the transcript, then
  // deletes the thread or channel, or keeps it for staff (finishClosed).
  // Each step carries on when the one before failed, so a closed ticket is
  // never left open in Discord.
  async function closeTicket(interaction, ticket, reason) {
    const { answer } = answerer(interaction);
    const guild = interaction.guild;
    const closed = tickets.close(ticket.id, { closedBy: interaction.user.id, reason, closedAt: now() });
    if (!closed) {
      return answer(Status.REFUSED, "ticketAlreadyClosed");
    }
    const place = interaction.channel ?? (await guild.channels.fetch(interaction.channelId).catch(() => null));
    const language = serverLanguage(guild, forcedLanguage);
    const values = { user: `<@${interaction.user.id}>`, number: ticket.number, reason, seconds: CLOSE_DELETE_DELAY_MS / 1000 };
    const deleting = (findPanel(guildSettings, guild.id, ticket.panelId)?.look ?? normalizeLook(null)).onClose === "delete";
    const content = [translate(language, reason ? "ticketClosedReason" : "ticketClosedMessage", values), deleting ? translate(language, "ticketDeletingSoon", values) : null]
      .filter(Boolean)
      .join("\n");
    await interaction
      .reply({ content, allowedMentions: { parse: [] } })
      .catch((error) => logger.warn("Couldn't say a ticket is closed", { guildId: ticket.guildId, ticket: ticket.number, error }));
    const saved = place ? await saveTranscript(place, closed, guild) : undefined;
    await ticketLog.record(guild, closed, {
      event: TicketEvent.CLOSED,
      actorId: interaction.user.id,
      detail: reason,
      transcript: saved?.transcript,
      transcriptData: saved?.data,
      messageCount: saved?.messageCount,
      aiSummary: await ticketAi.summarizeClosed(guild, closed, saved?.messages),
    });
    logger.info("Ticket closed", { guildId: ticket.guildId, ticket: ticket.number });
    await finishClosed(guild, place, closed, saved, { reason: `Ticket #${ticket.number} closed by ${interaction.user.id}` });
    await askForRating(interaction.guild, closed);
    return result(Status.SUCCESS, "ticketClosedLog", { number: ticket.number });
  }

  // Claims the ticket for whoever asked, or lets go of it if they had it.
  // Someone else's claim can only be taken over with Manage Server.
  async function claimTicket(interaction, ticket) {
    const { answer } = answerer(interaction);
    const userId = interaction.user.id;
    const language = serverLanguage(interaction.guild, forcedLanguage);
    if (ticket.claimedBy && ticket.claimedBy !== userId && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return answer(Status.REFUSED, "ticketClaimedByOther", { user: `<@${ticket.claimedBy}>` });
    }
    const releasing = ticket.claimedBy === userId;
    const updated = tickets.claim(ticket.id, releasing ? null : userId, now());
    if (!updated) {
      return answer(Status.REFUSED, "ticketAlreadyClosed");
    }
    await interaction.reply({
      content: translate(language, releasing ? "ticketUnclaimedMessage" : "ticketClaimedMessage", { user: `<@${userId}>`, number: ticket.number }),
      allowedMentions: { parse: [] },
    });
    await ticketLog.record(interaction.guild, updated, {
      event: releasing ? TicketEvent.UNCLAIMED : TicketEvent.CLAIMED,
      actorId: userId,
      detail: !releasing && ticket.claimedBy ? `Taken over from <@${ticket.claimedBy}>` : null,
    });
    return result(Status.SUCCESS, releasing ? "ticketUnclaimedLog" : "ticketClaimedLog", { number: ticket.number });
  }

  // The server member behind `user` when they are staff for this ticket (not
  // a bot, not the member who opened it), else null.
  async function staffMemberFor(guild, user, ticket) {
    if (user.bot || user.id === ticket.userId) {
      return null;
    }
    const member = guild.members.cache.get(user.id) ?? (await guild.members.fetch?.(user.id).catch(() => null));
    return member && isTicketStaff({ guildId: guild.id, member, memberPermissions: member.permissions }, guildSettings, ticket) ? member : null;
  }

  // Makes sure a staff member can see the ticket: added to its thread, or
  // given access to its channel when they have none. Returns whether it worked.
  async function bringIn(place, member, ticket, reason) {
    try {
      if (!isTicketChannel(place)) {
        expectChange(ticket.threadId, member.id);
        await place.members.add(member.id);
      } else if (!place.permissionsFor(member)?.has(PermissionFlagsBits.ViewChannel)) {
        expectChange(ticket.threadId, member.id);
        await place.permissionOverwrites.edit(member.id, TICKET_CHANNEL_ACCESS_EDIT, { type: OverwriteType.Member, reason });
      }
      return true;
    } catch (error) {
      logger.debug("Couldn't bring a staff member into a ticket", { guildId: ticket.guildId, ticket: ticket.number, error });
      return false;
    }
  }

  // /tickets subrep-add and subrep-remove: who else may write in a claimed
  // ticket whose panel has the claim lock on (tickets/claimLock.js). Only
  // the staff member who claimed it, or someone with Manage Server.
  async function changeSubRep(interaction, ticket, adding) {
    const { answer } = answerer(interaction);
    const guild = interaction.guild;
    const actorId = interaction.user.id;
    const user = interaction.options.getUser("member", true);
    const values = { member: `<@${user.id}>`, user: `<@${actorId}>`, number: ticket.number, max: MAX_SUB_REPS };
    const locked = findPanel(guildSettings, guild.id, ticket.panelId)?.look?.claimLock === true;
    if (!ticket.claimedBy || !locked) {
      return answer(Status.REFUSED, "ticketSubRepNotNeeded");
    }
    if (ticket.claimedBy !== actorId && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return answer(Status.REFUSED, "ticketSubRepNoPermission", { user: `<@${ticket.claimedBy}>` });
    }
    const language = serverLanguage(guild, forcedLanguage);
    if (!adding) {
      if (!ticket.subReps.includes(user.id)) {
        return answer(Status.REFUSED, "ticketSubRepNot", values);
      }
      const updated = tickets.setSubReps(ticket.id, ticket.subReps.filter((subRep) => subRep !== user.id));
      if (!updated) {
        return answer(Status.REFUSED, "ticketAlreadyClosed");
      }
      await interaction.reply({ content: translate(language, "ticketSubRepRemovedMessage", values), allowedMentions: { parse: [] } });
      await ticketLog.record(guild, updated, { event: TicketEvent.SUB_REP_REMOVED, actorId, userIds: [user.id] });
      return result(Status.SUCCESS, "ticketSubRepRemovedLog", { number: ticket.number });
    }
    if (user.id === ticket.claimedBy || ticket.subReps.includes(user.id)) {
      return answer(Status.REFUSED, "ticketSubRepAlready", values);
    }
    if (ticket.subReps.length >= MAX_SUB_REPS) {
      return answer(Status.REFUSED, "ticketSubRepFull", values);
    }
    const member = await staffMemberFor(guild, user, ticket);
    if (!member) {
      return answer(Status.REFUSED, "ticketNotOnStaff", values);
    }
    if (!(await bringIn(interaction.channel, member, ticket, `Sub representative on ticket #${ticket.number}, added by ${actorId}`))) {
      return answer(Status.FAILED, "ticketCannotAdd", values);
    }
    const updated = tickets.setSubReps(ticket.id, [...ticket.subReps, user.id]);
    if (!updated) {
      return answer(Status.REFUSED, "ticketAlreadyClosed");
    }
    await interaction.reply({ content: translate(language, "ticketSubRepAddedMessage", values), allowedMentions: { users: [user.id] } });
    await ticketLog.record(guild, updated, { event: TicketEvent.SUB_REP_ADDED, actorId, userIds: [user.id] });
    return result(Status.SUCCESS, "ticketSubRepAddedLog", { number: ticket.number });
  }

  // /tickets transfer: hands the ticket to another staff member, who becomes
  // its claimer (so reply pings go to them from now on). The claimer can hand
  // over their own ticket and anyone on the ticket's staff can assign an
  // unclaimed one; moving someone else's claim needs Manage Server, like
  // taking it over does. The new person has to be staff for this ticket.
  async function transferTicket(interaction, ticket) {
    const { answer } = answerer(interaction);
    const guild = interaction.guild;
    const actorId = interaction.user.id;
    const user = interaction.options.getUser("member", true);
    const values = { member: `<@${user.id}>`, user: `<@${actorId}>`, number: ticket.number };
    if (user.id === actorId) {
      return answer(Status.REFUSED, "ticketTransferSelf");
    }
    if (user.id === ticket.claimedBy) {
      return answer(Status.REFUSED, "ticketTransferSame", values);
    }
    if (ticket.claimedBy && ticket.claimedBy !== actorId && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return answer(Status.REFUSED, "ticketClaimedByOther", { user: `<@${ticket.claimedBy}>` });
    }
    const member = await staffMemberFor(guild, user, ticket);
    if (!member) {
      return answer(Status.REFUSED, "ticketNotOnStaff", values);
    }
    if (!(await bringIn(interaction.channel, member, ticket, `Ticket #${ticket.number} transferred by ${actorId}`))) {
      return answer(Status.FAILED, "ticketCannotAdd", values);
    }
    const updated = tickets.claim(ticket.id, user.id, now());
    if (!updated) {
      return answer(Status.REFUSED, "ticketAlreadyClosed");
    }
    const reason = interaction.options.getString("reason")?.replace(/\s+/g, " ").trim() || null;
    const language = serverLanguage(guild, forcedLanguage);
    await interaction.reply({
      content: translate(language, reason ? "ticketTransferredReason" : "ticketTransferredMessage", { ...values, reason }),
      allowedMentions: { users: [user.id] },
    });
    await ticketLog.record(guild, updated, {
      event: TicketEvent.TRANSFERRED,
      actorId,
      userIds: [user.id],
      detail: [ticket.claimedBy ? `From <@${ticket.claimedBy}>` : "Wasn't claimed before", reason ? `Reason: ${reason}` : null].filter(Boolean).join("\n"),
    });
    return result(Status.SUCCESS, "ticketTransferredLog", { number: ticket.number });
  }

  // /tickets rename: Discord limits renames to 2 every 10 minutes per channel,
  // so the reply is deferred while discord.js waits its turn.
  async function renameTicket(interaction, ticket) {
    const { answer } = answerer(interaction);
    const place = interaction.channel;
    const name = interaction.options.getString("name", true).replace(/\s+/g, " ").trim().slice(0, MAX_TICKET_NAME_LENGTH);
    if (!name || typeof place?.setName !== "function") {
      return answer(Status.REFUSED, "ticketRenameInvalid");
    }
    const before = place.name;
    if (before === name) {
      return answer(Status.REFUSED, "ticketRenameSame");
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    expectChange(place.id, "rename");
    try {
      await place.setName(name, `Ticket #${ticket.number} renamed by ${interaction.user.id}`);
    } catch (error) {
      logger.debug("Couldn't rename a ticket", { guildId: ticket.guildId, ticket: ticket.number, error });
      return answer(Status.FAILED, "ticketRenameFailed");
    }
    const after = place.name ?? name;
    await ticketLog.record(interaction.guild, ticket, { event: TicketEvent.RENAMED, actorId: interaction.user.id, detail: `${before} → ${after}` });
    return answer(Status.SUCCESS, "ticketRenamed", { name: after, number: ticket.number });
  }

  // /tickets close-request: asks the member, in the ticket, whether it can be
  // closed. They (or staff) press Close or Keep open.
  async function requestClose(interaction, ticket) {
    const refusal = closeRefusal(interaction, ticket);
    if (refusal) {
      return refusal;
    }
    const language = serverLanguage(interaction.guild, forcedLanguage);
    const reason = interaction.options.getString("reason")?.trim() || null;
    const values = { member: `<@${ticket.userId}>`, staff: `<@${interaction.user.id}>`, reason };
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`${CLOSE_REQUEST_PREFIX}close:${ticket.id}:${interaction.user.id}`).setStyle(ButtonStyle.Success).setEmoji("✅").setLabel(translate(language, "ticketCloseRequestClose")),
      new ButtonBuilder().setCustomId(`${CLOSE_REQUEST_PREFIX}keep:${ticket.id}:${interaction.user.id}`).setStyle(ButtonStyle.Secondary).setEmoji("💬").setLabel(translate(language, "ticketCloseRequestKeep")),
    );
    await interaction.reply({
      content: translate(language, reason ? "ticketCloseRequestReason" : "ticketCloseRequestMessage", values),
      components: [row],
      allowedMentions: { users: [ticket.userId] },
    });
    return result(Status.SUCCESS, "ticketCloseRequestLog", { number: ticket.number });
  }

  // Close or Keep open under a close request: the member or staff.
  async function handleCloseRequest(interaction) {
    const { answer } = answerer(interaction);
    const [, choice, id, askedBy] = interaction.customId.split(":");
    const ticket = tickets.byThread(interaction.channelId);
    if (!interaction.inCachedGuild() || !ticket || ticket.guildId !== interaction.guildId || String(ticket.id) !== id) {
      return answer(Status.REFUSED, "ticketNotATicket");
    }
    if (ticket.userId !== interaction.user.id && !isTicketStaff(interaction, guildSettings, ticket)) {
      return answer(Status.REFUSED, "ticketCloseRequestNotYours");
    }
    if (ticket.closedAt !== null) {
      return answer(Status.REFUSED, "ticketAlreadyClosed");
    }
    const language = serverLanguage(interaction.guild, forcedLanguage);
    if (choice === "keep") {
      await interaction.update({ content: translate(language, "ticketCloseRequestKept", { user: `<@${interaction.user.id}>` }), components: [], allowedMentions: { parse: [] } });
      return result(Status.SUCCESS, "ticketCloseRequestKeptLog", { number: ticket.number });
    }
    // A claimed ticket closes only by its claimer, or by the member accepting
    // the claimer's own request.
    const refusal = closeRefusal(interaction, ticket, { memberAccepting: Boolean(askedBy) && askedBy === ticket.claimedBy });
    if (refusal) {
      return refusal;
    }
    // The buttons go first, so nobody presses Close twice.
    await interaction.message?.edit({ components: [] }).catch(() => {});
    return closeTicket(interaction, ticket, translate("en", "ticketCloseRequestReasonLog"));
  }

  // "Claim" in a ticket's first message.
  async function handleClaimButton(interaction) {
    const { answer } = answerer(interaction);
    const ticket = tickets.byThread(interaction.channelId);
    if (!interaction.inCachedGuild() || !ticket || ticket.guildId !== interaction.guildId) {
      return answer(Status.REFUSED, "ticketNotATicket");
    }
    if (!isTicketStaff(interaction, guildSettings, ticket)) {
      return answer(Status.REFUSED, "ticketStaffOnly");
    }
    if (ticket.closedAt !== null) {
      return answer(Status.REFUSED, "ticketAlreadyClosed");
    }
    return claimTicket(interaction, ticket);
  }

  // Sends the member a 1-5 star rating request by DM, when the server has
  // ratings on. Never throws: closed DMs only mean no rating.
  async function askForRating(guild, ticket) {
    if (!guild || !normalizeTicketSupport(guildSettings.get(guild.id, Setting.TICKET_SUPPORT)).ratings) {
      return;
    }
    try {
      const user = await guild.client.users.fetch(ticket.userId);
      await sendDm(user, buildRatingRequest(serverLanguage(guild, forcedLanguage), { ticket, serverName: guild.name }));
    } catch (error) {
      logger.debug("Couldn't ask for a ticket rating", { guildId: guild.id, ticket: ticket.number, error });
    }
  }

  // A star button in the rating DM.
  async function handleRating(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const [ticketId, stars] = interaction.customId.slice(RATE_PREFIX.length).split(":").map(Number);
    if (!Number.isInteger(ticketId) || !Number.isInteger(stars) || stars < 1 || stars > 5) {
      return undefined;
    }
    const rated = tickets.rate(ticketId, interaction.user.id, stars);
    if (!rated) {
      await interaction.reply({ content: translate(language, "ticketRatingAlready"), flags: MessageFlags.Ephemeral });
      return result(Status.REFUSED, "ticketRatingAlready");
    }
    await interaction.update({ content: translate(language, "ticketRatingThanks", { stars: "⭐".repeat(stars) }), components: [] });
    const guild = interaction.client.guilds.cache.get(rated.guildId);
    if (guild) {
      await ticketLog.record(guild, rated, { event: TicketEvent.RATED, actorId: interaction.user.id, detail: `${"⭐".repeat(stars)} (${stars}/5)` });
    }
    return result(Status.SUCCESS, "ticketRatedLog", { number: rated.number, stars });
  }

  // A message in a ticket keeps it from closing for inactivity and, from
  // anyone but the member, counts as the first response. The AI may answer
  // the member, or stop answering once someone else writes.
  // With the panel's reply pings on, the other side of the ticket is told
  // (tickets/replyPing.js). System messages (a pin, a rename) aren't replies.
  // With the panel's claim lock on, a claimed ticket only takes messages from
  // its claimer and their sub representatives (tickets/claimLock.js).
  function messageCreated(message) {
    if (message.author?.bot || message.system || !message.inGuild?.() || !(message.channel?.isThread?.() || isTicketChannel(message.channel))) {
      return;
    }
    const ticket = tickets.byThread(message.channelId);
    if (ticket && ticket.closedAt === null && ticket.guildId === message.guildId) {
      const panel = findPanel(guildSettings, ticket.guildId, ticket.panelId);
      // Claim lock: other staff's messages in a claimed ticket are removed,
      // and count for nothing below.
      if (panel?.look?.claimLock && ticket.claimedBy) {
        const member = message.member;
        const isStaff = Boolean(member) && isTicketStaff({ guildId: ticket.guildId, member, memberPermissions: member.permissions }, guildSettings, ticket);
        if (lockedOut({ message, ticket, isStaff })) {
          const notice = translate(serverLanguage(message.guild, forcedLanguage), "ticketClaimLockNotice", { user: `<@${message.author.id}>`, claimer: `<@${ticket.claimedBy}>` });
          return claimLock.block({ message, ticket, notice });
        }
      }
      tickets.noteActivity(ticket.id, message.author.id, message.createdTimestamp ?? now());
      ticketAi.messageCreated(message, ticket);
      if (panel?.look?.replyPing) {
        const category = findCategory(panel.categories, ticket.categoryId);
        return replyPinger.ping({ message, ticket, staffRoleIds: ticketStaffRoleIds(guildSettings, ticket.guildId, panel, category) });
      }
    }
    return undefined;
  }

  // Warns, then closes, tickets that went quiet, on servers with auto-close
  // on. Run every few minutes. Never throws.
  async function sweepIdle(client) {
    for (const ticket of tickets.allOpen().filter((row) => servesGuild(row.guildId))) {
      try {
        const support = normalizeTicketSupport(guildSettings.get(ticket.guildId, Setting.TICKET_SUPPORT));
        // A server whose plan allows less than it saved (Pro ended) closes at its plan's limit.
        const hours = Math.min(support.autoCloseHours, limitOf(ticket.guildId, "autoCloseHours"));
        const step = idleStep(ticket, hours, now());
        const guild = step && client.guilds.cache.get(ticket.guildId);
        const thread = guild?.channels.cache.get(ticket.threadId);
        if (!thread || thread.archived) {
          continue;
        }
        const language = serverLanguage(guild, forcedLanguage);
        if (step === "warn") {
          tickets.markIdleWarned(ticket.id, now());
          await thread.send({
            content: translate(language, "ticketIdleWarning", { user: `<@${ticket.userId}>`, hours: warningHours(hours) }),
            allowedMentions: { users: [ticket.userId] },
          });
          continue;
        }
        const reason = `No messages for ${hours} hours`;
        const closed = tickets.close(ticket.id, { closedBy: null, reason, closedAt: now() });
        if (!closed) {
          continue;
        }
        await thread
          .send({ content: translate(language, "ticketIdleClosed", { hours: hours }), allowedMentions: { parse: [] } })
          .catch(() => {});
        const saved = await saveTranscript(thread, closed, guild);
        await ticketLog.record(guild, closed, {
          event: TicketEvent.CLOSED,
          detail: reason,
          transcript: saved?.transcript,
          transcriptData: saved?.data,
          messageCount: saved?.messageCount,
          aiSummary: await ticketAi.summarizeClosed(guild, closed, saved?.messages),
        });
        logger.info("Ticket closed for inactivity", { guildId: ticket.guildId, ticket: ticket.number });
        await finishClosed(guild, thread, closed, saved, { delay: false, reason: `Ticket #${ticket.number} closed for inactivity` });
        await askForRating(guild, closed);
      } catch (error) {
        logger.warn("Couldn't check a ticket for inactivity", { guildId: ticket.guildId, ticket: ticket.number, error });
      }
    }
  }

  // /tickets block and unblock: stops a member from opening tickets, or lets
  // them again. A ticket they already have open stays as it is.
  async function changeBlock(interaction, block) {
    const { answer } = answerer(interaction);
    const guildId = interaction.guildId;
    const user = interaction.options.getUser("member", true);
    const values = { member: `<@${user.id}>` };
    if (!block) {
      return tickets.unblock(guildId, user.id) ? answer(Status.SUCCESS, "ticketUnblockDone", values) : answer(Status.REFUSED, "ticketUnblockNotBlocked", values);
    }
    if (user.id === interaction.user.id) {
      return answer(Status.REFUSED, "ticketBlockSelf");
    }
    if (user.bot) {
      return answer(Status.REFUSED, "ticketBlockBot");
    }
    const existing = tickets.blockOf(guildId, user.id);
    if (existing) {
      return answer(Status.REFUSED, "ticketBlockAlready", { ...values, moderator: `<@${existing.moderatorId}>`, when: timestamp(existing.createdAt, "R") });
    }
    if (tickets.countBlocks(guildId) >= MAX_TICKET_BLOCKS) {
      return answer(Status.REFUSED, "ticketBlockFull", { max: MAX_TICKET_BLOCKS });
    }
    const reason = interaction.options.getString("reason")?.trim() || null;
    tickets.block(guildId, user.id, { moderatorId: interaction.user.id, reason, createdAt: now() });
    logger.info("Member blocked from tickets", { guildId, userId: user.id, moderatorId: interaction.user.id });
    const open = liveTicket(interaction.guild, user.id);
    return open ? answer(Status.SUCCESS, "ticketBlockDoneOpen", { ...values, thread: `<#${open.threadId}>` }) : answer(Status.SUCCESS, "ticketBlockDone", values);
  }

  // /tickets blocked: who can't open tickets, newest first. Whole lines only,
  // as many as fit in one message.
  async function listBlocked(interaction) {
    const { text, answer } = answerer(interaction);
    const guildId = interaction.guildId;
    const total = tickets.countBlocks(guildId);
    if (total === 0) {
      return answer(Status.SUCCESS, "ticketsBlockedEmpty");
    }
    const lines = [text("ticketsBlockedTitle", { count: total })];
    let shown = 0;
    // Room is kept for the closing "Showing the newest…" line.
    const budget = 2000 - 120;
    for (const block of tickets.blocks(guildId)) {
      const values = { user: `<@${block.userId}>`, moderator: `<@${block.moderatorId}>`, when: timestamp(block.createdAt, "R") };
      const line = block.reason ? text("ticketsBlockedLineReason", { ...values, reason: escapeMarkdown(block.reason) }) : text("ticketsBlockedLine", values);
      if ([...lines, line].join("\n").length > budget) {
        break;
      }
      lines.push(line);
      shown += 1;
    }
    if (shown < total) {
      lines.push(text("ticketsBlockedShown", { shown, count: total }));
    }
    await interaction.reply({ content: lines.join("\n"), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    return result(Status.SUCCESS);
  }

  async function execute(interaction) {
    const { text, answer } = answerer(interaction);
    if (!interaction.inCachedGuild()) {
      return answer(Status.REFUSED, "guildOnly");
    }
    const guild = interaction.guild;
    const guildId = interaction.guildId;
    const subcommand = interaction.options.getSubcommand();

    if (["log", "log-event", "auto-close", "ratings"].includes(subcommand)) {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return answer(Status.REFUSED, "modNoPermission", { permission: text("permManageGuild") });
      }
      if (subcommand === "auto-close" || subcommand === "ratings") {
        const support = normalizeTicketSupport(guildSettings.get(guildId, Setting.TICKET_SUPPORT));
        if (subcommand === "auto-close") {
          const hours = interaction.options.getInteger("hours", true);
          if (hours > limitOf(guildId, "autoCloseHours")) {
            return answer(Status.REFUSED, "ticketAutoCloseTooLong", limitValues(pickLanguage(interaction.locale, forcedLanguage), guildId, "autoCloseHours"));
          }
          support.autoCloseHours = hours;
        } else {
          support.ratings = interaction.options.getBoolean("enabled", true);
        }
        if (support.autoCloseHours === 0 && !support.ratings) {
          await guildSettings.clear(guildId, Setting.TICKET_SUPPORT);
        } else {
          await guildSettings.set(guildId, Setting.TICKET_SUPPORT, support);
        }
        if (subcommand === "ratings") {
          return answer(Status.SUCCESS, support.ratings ? "ticketRatingsOn" : "ticketRatingsOff");
        }
        return support.autoCloseHours
          ? answer(Status.SUCCESS, "ticketAutoCloseOn", { hours: support.autoCloseHours, warning: warningHours(support.autoCloseHours) })
          : answer(Status.SUCCESS, "ticketAutoCloseOff");
      }
      if (subcommand === "log") {
        const picked = interaction.options.getChannel("channel");
        if (!picked) {
          await guildSettings.clear(guildId, Setting.TICKET_LOG_CHANNEL);
          return answer(Status.SUCCESS, "ticketLogCleared");
        }
        const channel = guild.channels.cache.get(picked.id);
        const me = guild.members.me;
        if (![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(channel?.type) || !me || !channel.permissionsFor(me)?.has(POST_LOGS)) {
          return answer(Status.FAILED, "ticketLogNeedsPermissions", { channel: `<#${picked.id}>` });
        }
        await guildSettings.set(guildId, Setting.TICKET_LOG_CHANNEL, channel.id);
        return answer(Status.SUCCESS, "ticketLogSet", { channel: `<#${channel.id}>` });
      }
      const event = interaction.options.getString("event", true);
      if (!TICKET_EVENTS.includes(event)) {
        return answer(Status.FAILED, "unexpected");
      }
      const enabled = interaction.options.getBoolean("enabled", true);
      const disabled = guildSettings.getList(guildId, Setting.DISABLED_TICKET_LOG_EVENTS);
      if (disabled.includes(event) === enabled) {
        await guildSettings.toggleInList(guildId, Setting.DISABLED_TICKET_LOG_EVENTS, event);
      }
      return answer(Status.SUCCESS, enabled ? "ticketLogEventOn" : "ticketLogEventOff", { event: text(eventNameKey(event)) });
    }

    if (subcommand === "panel" || subcommand === "off") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return answer(Status.REFUSED, "modNoPermission", { permission: text("permManageGuild") });
      }
      return subcommand === "off" ? removePanel(interaction, answer) : postPanel(interaction, answer);
    }

    if (subcommand === "list") {
      if (!isTicketStaff(interaction, guildSettings)) {
        return answer(Status.REFUSED, "ticketStaffOnly");
      }
      const open = tickets.listOpen(guildId);
      if (open.length === 0) {
        return answer(Status.SUCCESS, "ticketsListEmpty");
      }
      const lines = open.map((ticket) =>
        text("ticketsListLine", {
          number: ticket.number,
          thread: ticket.threadId ? `<#${ticket.threadId}>` : "—",
          user: `<@${ticket.userId}>`,
          when: timestamp(ticket.createdAt, "R"),
        }),
      );
      await interaction.reply({
        content: [text("ticketsListTitle", { count: open.length }), ...lines].join("\n").slice(0, 2000),
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });
      return result(Status.SUCCESS);
    }

    if (subcommand === "block" || subcommand === "unblock" || subcommand === "blocked") {
      if (!isTicketStaff(interaction, guildSettings)) {
        return answer(Status.REFUSED, "ticketStaffOnly");
      }
      return subcommand === "blocked" ? listBlocked(interaction) : changeBlock(interaction, subcommand === "block");
    }

    // close, add and remove work inside a ticket.
    const ticket = tickets.byThread(interaction.channelId);
    if (!ticket || ticket.guildId !== guildId) {
      return answer(Status.REFUSED, "ticketNotATicket");
    }
    if (subcommand === "close") {
      if (ticket.userId !== interaction.user.id && !isTicketStaff(interaction, guildSettings, ticket)) {
        return answer(Status.REFUSED, "ticketCloseNoPermission");
      }
      const refusal = closeRefusal(interaction, ticket);
      if (refusal) {
        return refusal;
      }
      return closeTicket(interaction, ticket, interaction.options.getString("reason")?.trim() || null);
    }
    if (!isTicketStaff(interaction, guildSettings, ticket)) {
      return answer(Status.REFUSED, "ticketStaffOnly");
    }
    if (ticket.closedAt !== null) {
      return answer(Status.REFUSED, "ticketAlreadyClosed");
    }
    if (subcommand === "claim") {
      return claimTicket(interaction, ticket);
    }
    if (subcommand === "transfer") {
      return transferTicket(interaction, ticket);
    }
    if (subcommand === "subrep-add" || subcommand === "subrep-remove") {
      return changeSubRep(interaction, ticket, subcommand === "subrep-add");
    }
    if (subcommand === "rename") {
      return renameTicket(interaction, ticket);
    }
    if (subcommand === "close-request") {
      return requestClose(interaction, ticket);
    }
    const user = interaction.options.getUser("member", true);
    const values = { member: `<@${user.id}>`, number: ticket.number };
    const place = interaction.channel;
    if (subcommand === "add") {
      expectChange(ticket.threadId, user.id);
      try {
        if (isTicketChannel(place)) {
          await place.permissionOverwrites.edit(user.id, TICKET_CHANNEL_ACCESS_EDIT, { type: OverwriteType.Member, reason: `Added to ticket #${ticket.number} by ${interaction.user.id}` });
        } else {
          await place.members.add(user.id);
        }
      } catch (error) {
        // Discord refuses people who can't see the panel's channel.
        logger.debug("Couldn't add someone to a ticket", { guildId, ticket: ticket.number, error });
        return answer(Status.FAILED, "ticketCannotAdd", values);
      }
      const outcome = await answer(Status.SUCCESS, "ticketAdded", values);
      await ticketLog.record(guild, ticket, { event: TicketEvent.MEMBER_ADDED, actorId: interaction.user.id, userIds: [user.id] });
      return outcome;
    }
    if (user.id === ticket.userId) {
      return answer(Status.REFUSED, "ticketCannotRemoveOwner");
    }
    expectChange(ticket.threadId, user.id);
    if (isTicketChannel(place)) {
      await place.permissionOverwrites.delete(user.id, `Removed from ticket #${ticket.number} by ${interaction.user.id}`);
    } else {
      await place.members.remove(user.id);
    }
    const outcome = await answer(Status.SUCCESS, "ticketRemoved", values);
    await ticketLog.record(guild, ticket, { event: TicketEvent.MEMBER_REMOVED, actorId: interaction.user.id, userIds: [user.id] });
    return outcome;
  }

  // Removes a posted panel's message, if it's still there.
  async function deletePanelMessage(guild, panel) {
    if (!panel?.channelId || !panel.messageId) {
      return;
    }
    await guild.channels.cache
      .get(panel.channelId)
      ?.messages?.delete(panel.messageId)
      .catch((error) => logger.debug("Couldn't delete an old ticket panel", { guildId: guild.id, error }));
  }

  // /tickets panel: posts the panel already in that channel again, the main
  // panel when it isn't posted anywhere, or else adds a new panel there.
  async function postPanel(interaction, answer) {
    const guild = interaction.guild;
    const guildId = guild.id;
    const picked = interaction.options.getChannel("channel", true);
    const channel = usableChannel(guild, picked.id);
    if (!channel) {
      return answer(Status.FAILED, "ticketCannotCreate", { channel: `<#${picked.id}>` });
    }
    const role = interaction.options.getRole("staff-role");
    if (role?.id === guildId) {
      return answer(Status.REFUSED, "ticketStaffEveryone");
    }
    const panels = ticketPanels(guildSettings, guildId);
    const [main, ...extras] = panels;
    const target =
      extras.find((panel) => panel.channelId === channel.id) ?? (!isPosted(main) || main.channelId === channel.id ? main : null);
    if (!target && panels.length >= limitOf(guildId, "ticketPanels")) {
      return answer(Status.REFUSED, "ticketPanelsFull", limitValues(pickLanguage(interaction.locale, forcedLanguage), guildId, "ticketPanels"));
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    // A title or message given here is kept in the look; left out, the saved one stays.
    const title = interaction.options.getString("title")?.trim() || null;
    const message = interaction.options.getString("message")?.trim() || null;
    const panel = target ?? { id: newPanelId(extras), channelId: null, messageId: null, staffRoleIds: [], openRoleIds: [], look: normalizeLook(null), categories: [] };
    const look = normalizeLook({ ...panel.look, ...(title ? { title } : {}), ...(message ? { description: message } : {}) });
    const staffRoleIds = role ? [role.id] : panel.staffRoleIds;
    let posted;
    try {
      posted = await channel.send(
        buildPanelMessage(serverLanguage(guild, forcedLanguage), { look, categories: panel.categories, color: accentColor(guildSettings, guildId), panelId: panel.id }),
      );
    } catch (error) {
      if (isPermissionError(error)) {
        return answer(Status.FAILED, "ticketCannotCreate", { channel: `<#${channel.id}>` });
      }
      throw error;
    }
    await deletePanelMessage(guild, target);
    if (panel.id === MAIN_PANEL) {
      if (title || message) {
        await guildSettings.set(guildId, Setting.TICKET_PANEL, look);
      }
      // The title and message are kept with the panel too, which tells the
      // dashboard this panel's whole message may be redrawn.
      await saveMainPanel(guildSettings, guildId, { channelId: channel.id, messageId: posted.id, staffRoleIds, title: look.title, message: look.description });
    } else {
      const saved = { ...panel, channelId: channel.id, messageId: posted.id, staffRoleIds, look };
      await saveExtraPanels(guildSettings, guildId, target ? extras.map((entry) => (entry.id === panel.id ? saved : entry)) : [...extras, saved]);
    }
    const staff = ticketStaffRoleIds(guildSettings, guildId, { staffRoleIds });
    const values = { channel: `<#${channel.id}>`, staff: staff.map((id) => `<@&${id}>`).join(" "), count: target ? panels.length : panels.length + 1 };
    const key = !target ? "ticketPanelAdded" : staff.length > 0 ? "ticketPanelPosted" : "ticketPanelPostedNoStaff";
    return answer(Status.SUCCESS, key, values);
  }

  // /tickets off: removes the panel in the channel given, or the only one.
  async function removePanel(interaction, answer) {
    const guild = interaction.guild;
    const guildId = guild.id;
    const posted = ticketPanels(guildSettings, guildId).filter(isPosted);
    if (posted.length === 0) {
      return answer(Status.REFUSED, "ticketPanelNone");
    }
    const picked = interaction.options.getChannel("channel");
    const removing = picked ? posted.filter((panel) => panel.channelId === picked.id) : posted;
    if (picked && removing.length === 0) {
      return answer(Status.REFUSED, "ticketPanelNoneThere", { channel: `<#${picked.id}>` });
    }
    if (!picked && removing.length > 1) {
      return answer(Status.REFUSED, "ticketPanelPickChannel", { count: posted.length, channels: posted.map((panel) => `<#${panel.channelId}>`).join(", ") });
    }
    for (const panel of removing) {
      await deletePanelMessage(guild, panel);
    }
    if (removing.some((panel) => panel.id === MAIN_PANEL)) {
      await saveMainPanel(guildSettings, guildId, { channelId: null, messageId: null });
    }
    const gone = new Set(removing.map((panel) => panel.id));
    const extras = extraPanels(guildSettings, guildId);
    if (extras.some((panel) => gone.has(panel.id))) {
      await saveExtraPanels(guildSettings, guildId, extras.filter((panel) => !gone.has(panel.id)));
    }
    return answer(Status.SUCCESS, "ticketPanelRemoved", { channel: `<#${removing[0].channelId}>` });
  }

  // The posted panel a button, dropdown or form belongs to, and what was picked.
  function panelOf(interaction) {
    const parsed = parsePanelCustomId(interaction.customId);
    const panel = parsed && interaction.inCachedGuild() ? findPanel(guildSettings, interaction.guildId, parsed.panelId) : undefined;
    return { parsed, panel: isPosted(panel) ? panel : undefined };
  }

  // "Open a ticket" (or a category's button) on a panel: asks what they need help with.
  async function handleOpenButton(interaction) {
    const { parsed, panel } = panelOf(interaction);
    return showForm(interaction, panel, () => categoryOf(panel, parsed.categoryId));
  }

  // A panel's dropdown: the same, for the category picked. The menu is
  // redrawn afterwards so it doesn't stay on that choice (Discord would
  // otherwise not let the same member pick it again).
  async function handleMenu(interaction) {
    const { panel } = panelOf(interaction);
    try {
      return await showForm(interaction, panel, () => findCategory(panel.categories, interaction.values?.[0]) ?? null);
    } finally {
      await resetMenu(interaction, panel);
    }
  }

  async function resetMenu(interaction, panel) {
    if (!panel || !interaction.inCachedGuild() || typeof interaction.message?.edit !== "function") {
      return;
    }
    await interaction.message
      .edit({ components: buildPanelComponents(serverLanguage(interaction.guild, forcedLanguage), { look: panel.look, categories: panel.categories, panelId: panel.id }) })
      .catch((error) => logger.debug("Couldn't reset the ticket panel's dropdown", { guildId: interaction.guildId, error }));
  }

  // Refuses members without one of the roles the category (or panel) asks for.
  function refuseNotAllowed(interaction, answer, panel, category) {
    // Staff stopped this member from opening tickets (/tickets block).
    if (tickets.blockOf(interaction.guildId, interaction.user.id)) {
      return answer(Status.REFUSED, "ticketOpenBlocked");
    }
    const check = mayOpen(interaction, panel, category);
    return check.allowed ? null : answer(Status.REFUSED, "ticketOpenNotAllowed", { roles: check.roleIds.map((id) => `<@&${id}>`).join(", ") });
  }

  async function showForm(interaction, panel, pickCategory) {
    const { language, answer } = answerer(interaction);
    if (!panel) {
      return answer(Status.REFUSED, "ticketsOff");
    }
    const category = pickCategory();
    if (category === null) {
      return answer(Status.REFUSED, "ticketCategoryGone");
    }
    const refused = refuseNotAllowed(interaction, answer, panel, category);
    if (refused) {
      return refused;
    }
    const open = liveTicket(interaction.guild, interaction.user.id);
    if (open) {
      return answer(Status.REFUSED, "ticketAlreadyOpen", { thread: `<#${open.threadId}>` });
    }
    await showFormWithFallback(interaction, ({ plain }) => buildTicketForm(language, category, panel.id, { plain }), { logger });
    return undefined;
  }

  // Posts the files a member added to the form in their new ticket: one
  // message per file question, the files uploaded again (the copies Discord
  // keeps for a form don't last). Files that can't be posted (too large for
  // this server, or the bot may not attach files here) are named, and the
  // member is asked to send them in the ticket. Never throws: the ticket is
  // already open.
  //
  // Discord scans what the bot posts like any other message, so the server's
  // flagged media rule (automod) treats these files as the member's own.
  async function postFormFiles({ thread, guild, uploads, userId, member }) {
    const language = serverLanguage(guild, forcedLanguage);
    for (const { question, files } of uploads) {
      const saved = await saveAttachments(files, { guild, fetchFile, reserved: 0 });
      const kept = saved.filter((entry) => entry.data);
      const lost = (entries) => translate(language, "ticketFormFilesLost", { files: entries.map((entry) => entry.attachment.name ?? "file").join(", "), user: `<@${userId}>` });
      const send = (entries) =>
        thread.send({
          content: [`📎 **${question}**`, entries.length < saved.length ? lost(saved.filter((entry) => !entries.includes(entry))) : null].filter(Boolean).join("\n").slice(0, 2000),
          files: entries.map((entry) => new AttachmentBuilder(entry.data, { name: entry.name })),
          allowedMentions: { users: entries.length < saved.length ? [userId] : [] },
        });
      let posted;
      try {
        posted = await send(kept);
      } catch (error) {
        logger.warn("Couldn't post a ticket form's files in the ticket", { guildId: guild.id, threadId: thread.id, error });
        // Most likely no Attach Files here: say which files are missing instead.
        await send([]).catch(() => {});
        continue;
      }
      if (kept.length > 0) {
        await Promise.resolve(automod?.handleRepost(posted, member)).catch((error) =>
          logger.warn("Automod couldn't check a ticket form's files", { guildId: guild.id, threadId: thread.id, error }),
        );
      }
    }
  }

  // The form: opens the ticket, as a private thread in its panel's channel or
  // a private channel of its own (the panel's mode).
  async function handleForm(interaction) {
    const { answer } = answerer(interaction);
    const { parsed, panel } = panelOf(interaction);
    if (!panel) {
      return answer(Status.REFUSED, "ticketsOff");
    }
    const guild = interaction.guild;
    const category = categoryOf(panel, parsed.categoryId);
    if (category === null) {
      return answer(Status.REFUSED, "ticketCategoryGone");
    }
    const refused = refuseNotAllowed(interaction, answer, panel, category);
    if (refused) {
      return refused;
    }
    const look = panel.look;
    const asChannel = look.mode === "channel";
    const channel = usableChannel(guild, panel.channelId, look.mode);
    if (!channel) {
      logger.warn("Can't open tickets in the panel's channel; check the bot's permissions there", { guildId: guild.id, channelId: panel.channelId });
      return answer(Status.FAILED, "ticketsBroken");
    }
    const where = asChannel ? ticketChannelParent(guild, channel, look) : null;
    if (where?.problem === "permissions") {
      logger.warn("Can't make ticket channels; give the bot View Channel, Send Messages, Embed Links, Read Message History, Manage Channels and Manage Permissions in the ticket category", {
        guildId: guild.id,
        categoryId: where.parent?.id ?? null,
      });
      return answer(Status.FAILED, "ticketsBroken");
    }
    if (where?.problem === "full") {
      logger.warn("The ticket category has 50 channels, Discord's limit; pick another category for this panel on the dashboard", { guildId: guild.id, categoryId: where.parent.id });
      return answer(Status.FAILED, "ticketCategoryFull");
    }
    const open = liveTicket(guild, interaction.user.id);
    if (open) {
      return answer(Status.REFUSED, "ticketAlreadyOpen", { thread: `<#${open.threadId}>` });
    }
    if (tickets.countOpen(guild.id) >= MAX_OPEN_TICKETS) {
      return answer(Status.REFUSED, "ticketTooMany");
    }
    // The form was built from the questions when the button was pressed; read
    // what came back rather than trusting the questions haven't changed since.
    const hasQuestions = category?.questions.length > 0;
    const asked = hasQuestions
      ? category.questions
          .map((question, index) => {
            const value = formValue(interaction, questionInput(index), question);
            return value === undefined ? null : { question: question.label, answer: cleanAnswer(value) || "—" };
          })
          .filter(Boolean)
      : [];
    // "What do you need help with?": what the form asks for a type without
    // questions, and what the plain form asks when it could ask none of them.
    const general = formValue(interaction, FORM_INPUT);
    const answers = asked.length > 0 || (hasQuestions && general === undefined) ? asked : [{ question: null, answer: cleanAnswer(general) || "—" }];
    // The files of the form's file questions, posted in the ticket once it exists.
    const uploads = (category?.questions ?? [])
      .map((question, index) => (question.style === "file" ? { question: question.label, files: formFiles(interaction, questionInput(index)) ?? [] } : null))
      .filter((upload) => upload?.files.length > 0);
    const ticket = tickets.open({
      guildId: guild.id,
      userId: interaction.user.id,
      subject: answers.length > 0 ? subjectFromAnswers(answers) : "—",
      category: category ? { id: category.id, label: category.label } : null,
      panelId: panel.id === MAIN_PANEL ? null : panel.id,
      createdAt: now(),
    });
    if (!ticket) {
      const existing = tickets.openForUser(guild.id, interaction.user.id);
      return answer(Status.REFUSED, "ticketAlreadyOpen", { thread: existing?.threadId ? `<#${existing.threadId}>` : "—" });
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const staffRoleIds = ticketStaffRoleIds(guildSettings, guild.id, panel, category);
    const nameValues = {
      number: ticket.number,
      displayName: interaction.member.displayName ?? interaction.user.username,
      username: interaction.user.username,
      category: category?.label,
      server: guild.name,
    };
    const nameFormat = category?.nameFormat ?? look.nameFormat;
    const reason = `Ticket #${ticket.number} opened by ${interaction.user.id}`;
    let thread;
    try {
      thread = asChannel
        ? await guild.channels.create({
            name: ticketChannelName(nameFormat, nameValues),
            type: ChannelType.GuildText,
            parent: where.parent?.id ?? null,
            topic: `Ticket #${ticket.number} · <@${interaction.user.id}>`,
            permissionOverwrites: ticketChannelOverwrites({ guild, userId: interaction.user.id, staffRoleIds }),
            reason,
          })
        : await channel.threads.create({
            name: ticketThreadName(nameFormat, nameValues),
            type: ChannelType.PrivateThread,
            invitable: false,
            autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek,
            reason,
          });
    } catch (error) {
      tickets.delete(ticket.id);
      if (isCategoryFullError(error)) {
        return answer(Status.FAILED, "ticketCategoryFull");
      }
      if (isPermissionError(error)) {
        return answer(Status.FAILED, "ticketsBroken");
      }
      throw error;
    }
    tickets.setThread(ticket.id, thread.id);

    const ping = category?.pingStaff ?? look.pingStaff;
    if (!asChannel) {
      await thread.members.add(interaction.user.id);
    }
    const welcome = buildTicketWelcome(serverLanguage(guild, forcedLanguage), {
      ticket: { ...ticket, userName: interaction.user.username },
      staffRoleIds,
      color: accentColor(guildSettings, guild.id),
      intro: category?.intro ?? look.intro,
      ping,
      server: guild.name,
      extraButtons: ticketAi.assistShown(guild.id, ticket.panelId) ? [assistButton(serverLanguage(guild, forcedLanguage))] : [],
    });
    await thread.send(welcome);
    await postFormFiles({ thread, guild, uploads, userId: interaction.user.id, member: interaction.member });
    logger.info("Ticket opened", { guildId: guild.id, ticket: ticket.number });
    const outcome = await answer(Status.SUCCESS, "ticketOpened", { thread: `<#${thread.id}>`, number: ticket.number });
    // After answering, since it can take a while on a big staff team. A
    // channel lets the staff roles in itself.
    if (!asChannel) {
      await addStaff({ thread, guild, staffRoleIds, logger, pinged: welcome.allowedMentions.roles.length > 0 });
    }
    await ticketLog.record(guild, { ...ticket, threadId: thread.id }, {
      event: TicketEvent.OPENED,
      actorId: interaction.user.id,
      detail: ticket.categoryLabel,
    });
    // After the member has their ticket: the AI reads the form, for staff, and
    // may answer the member (when the server has member answers on).
    await ticketAi.triageOpened(guild, { ...ticket, threadId: thread.id }, { panel, answers });
    await ticketAi.answerOpened(guild, { ...ticket, threadId: thread.id }, { thread, answers });
    return outcome;
  }

  // "Close ticket" inside a ticket.
  async function handleCloseButton(interaction) {
    const { answer } = answerer(interaction);
    const ticket = tickets.byThread(interaction.channelId);
    if (!interaction.inCachedGuild() || !ticket || ticket.guildId !== interaction.guildId) {
      return answer(Status.REFUSED, "ticketNotATicket");
    }
    if (ticket.userId !== interaction.user.id && !isTicketStaff(interaction, guildSettings, ticket)) {
      return answer(Status.REFUSED, "ticketCloseNoPermission");
    }
    const refusal = closeRefusal(interaction, ticket);
    if (refusal) {
      return refusal;
    }
    return closeTicket(interaction, ticket, null);
  }

  // A deleted ticket thread or channel closes its ticket. The transcript
  // can't be read any more, so only what was saved before is kept. Closed
  // tickets the bot deleted itself (on close, or the dashboard's clean-up)
  // were noted as gone first, and aren't logged again.
  async function threadDeleted(thread) {
    const ticket = tickets.byThread(thread.id);
    if (!ticket) {
      return;
    }
    if (ticket.placeGone && ticket.closedAt !== null) {
      return;
    }
    tickets.markGone(ticket.id);
    const asChannel = isTicketChannel(thread);
    const closed = tickets.close(ticket.id, { reason: asChannel ? "Channel deleted" : "Thread deleted", closedAt: now() });
    if (closed) {
      logger.info(`Ticket closed because its ${asChannel ? "channel" : "thread"} was deleted`, { guildId: ticket.guildId, ticket: ticket.number });
    }
    const guild = thread.guild;
    if (!guild) {
      return;
    }
    const actorId = await auditActor(guild, asChannel ? AuditLogEvent.ChannelDelete : AuditLogEvent.ThreadDelete, thread.id);
    await ticketLog.record(guild, closed ?? ticket, {
      event: TicketEvent.DELETED,
      actorId,
      detail: closed ? "The ticket was still open, so it was closed." : null,
    });
  }

  // A ticket's thread changed in Discord: renamed, archived (by staff, or by
  // Discord after a quiet week), or unarchived (which reopens the ticket).
  async function threadUpdated(oldThread, newThread) {
    const ticket = tickets.byThread(newThread.id);
    const guild = newThread.guild;
    if (!ticket || !oldThread || !guild || ticket.guildId !== guild.id) {
      return;
    }
    // Renames made with /tickets rename were logged already, with who did it.
    if (oldThread.name && newThread.name && oldThread.name !== newThread.name && !wasExpected(newThread.id, "rename")) {
      const actorId = await auditActor(guild, isTicketChannel(newThread) ? AuditLogEvent.ChannelUpdate : AuditLogEvent.ThreadUpdate, newThread.id, changed("name"));
      await ticketLog.record(guild, ticket, { event: TicketEvent.RENAMED, actorId, detail: `${oldThread.name} → ${newThread.name}` });
    }
    if (!oldThread.archived && newThread.archived && ticket.closedAt === null) {
      // Closed with /tickets close or the button already has closedAt set, so this is someone else.
      const actorId = await auditActor(guild, AuditLogEvent.ThreadUpdate, newThread.id, changed("archived"));
      await closeQuietly(guild, ticket, { thread: newThread, closedBy: actorId, reason: "Thread archived" });
    } else if (oldThread.archived && !newThread.archived && ticket.closedAt !== null) {
      const reopened = tickets.reopen(ticket.id);
      if (!reopened) {
        // The member has opened another ticket since; this one stays closed.
        return;
      }
      logger.info("Ticket reopened", { guildId: guild.id, ticket: ticket.number });
      const actorId = await auditActor(guild, AuditLogEvent.ThreadUpdate, newThread.id, changed("archived"));
      await ticketLog.record(guild, reopened, { event: TicketEvent.REOPENED, actorId, detail: "Thread unarchived" });
    }
  }

  // People joined or left a ticket's thread in Discord itself (mentioned,
  // added by hand, left). Changes made with /tickets add and remove were
  // logged already, with who made them.
  async function threadMembersUpdated(added, removed, thread) {
    const ticket = tickets.byThread(thread.id);
    const guild = thread.guild;
    if (!ticket || !guild || ticket.guildId !== guild.id) {
      return;
    }
    const botId = guild.members?.me?.id ?? thread.client?.user?.id;
    const people = (members) => [...(members?.keys() ?? [])].filter((id) => id !== botId && !wasExpected(thread.id, id));
    // Check every ID either way, so expected changes are used up.
    const addedIds = people(added);
    const removedIds = people(removed);
    if (addedIds.length > 0 && now() - ticket.createdAt >= OPEN_GRACE_MS) {
      await ticketLog.record(guild, ticket, { event: TicketEvent.MEMBER_ADDED, userIds: addedIds, detail: "Added in Discord (mentioned or added by hand)" });
    }
    if (removedIds.length > 0) {
      await ticketLog.record(guild, ticket, { event: TicketEvent.MEMBER_REMOVED, userIds: removedIds, detail: "Left, or removed in Discord" });
    }
  }

  function handlePanelComponent(interaction) {
    const kind = parsePanelCustomId(interaction.customId)?.kind;
    if (kind === "menu") {
      return handleMenu(interaction);
    }
    return kind === "form" ? handleForm(interaction) : handleOpenButton(interaction);
  }

  return {
    name: COMMAND_NAME,
    data: buildTicketsCommandData(),
    execute,
    threadDeleted,
    // A deleted ticket channel: the same as a deleted thread.
    channelDeleted: threadDeleted,
    threadUpdated,
    threadMembersUpdated,
    messageCreated,
    sweepIdle,
    components: {
      [CLAIM_BUTTON]: { label: "Claim ticket button", handle: handleClaimButton },
      [OPEN_BUTTON]: { label: "Open ticket button", handle: handleOpenButton },
      [FORM_ID]: { label: "Ticket form", handle: handleForm },
      [CLOSE_BUTTON]: { label: "Close ticket button", handle: handleCloseButton },
      [MENU_ID]: { label: "Ticket panel dropdown", handle: handleMenu },
      ...ticketAi.components,
    },
    componentPrefixes: {
      [OPEN_PREFIX]: { label: "Open ticket category button", handle: handleOpenButton },
      [FORM_PREFIX]: { label: "Ticket category form", handle: handleForm },
      // Every panel but the main one: "tk:p:<panel>:open|menu|form[:<category>]".
      [PANEL_PREFIX]: { label: "Ticket panel button, dropdown or form", handle: handlePanelComponent },
      [RATE_PREFIX]: { label: "Ticket rating", handle: handleRating },
      [CLOSE_REQUEST_PREFIX]: { label: "Ticket close request button", handle: handleCloseRequest },
      ...ticketAi.componentPrefixes,
    },
  };
}
