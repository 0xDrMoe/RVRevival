// The AI assistant inside tickets (ai/ticketAssistant.js does the AI part):
//
//   - when a ticket opens, its triage (priority, a summary, a better category,
//     articles that may answer it) is saved on the ticket and posted in the
//     ticket log, which only staff see;
//   - the ✨ Staff assist button under a ticket's first message shows staff
//     that triage, privately, with Summarize ticket and Suggest reply;
//   - Suggest reply shows a draft only the staff member sees; they edit it
//     (or send it as it is) and it's posted with their name on it;
//   - when a ticket closes, an AI summary goes in the ticket log and its history;
//   - on servers that turn it on (memberReplies), the AI answers the member
//     itself from the knowledge base, when the ticket opens and when they
//     write, until staff reply, the member presses "Talk to a person" or
//     "This solved it", the AI hands off, or it has answered maxReplies
//     times. Every answer says it's from an AI, and has both buttons.
//
// Apart from those answers, nothing the AI writes reaches a member unless a
// staff member sends it. Every use is in the ticket's history and the ticket
// log (TicketEvent.AI_USED).

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { AiErrorCode } from "../ai/client.js";
import { AiFeature, conversationFromMessages, MAX_REPLY_LENGTH, noTicketAssistant } from "../ai/ticketAssistant.js";
import { accentColor } from "../branding/branding.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { findCategory } from "./categories.js";
import { findPanel } from "./panels.js";
import { priorityLabel, TicketEvent } from "./ticketLog.js";
import { fetchThreadMessages } from "./transcript.js";
import { CLOSE_BUTTON, isTicketStaff, serverLanguage, TICKET_COLOR } from "./tickets.js";

export const ASSIST_BUTTON = "tk:ai";
export const AI_PREFIX = "tk:ai:";
const SUMMARIZE = `${AI_PREFIX}sum`;
const SUGGEST = `${AI_PREFIX}reply`;
const EDIT = `${AI_PREFIX}edit:`;
const SEND = `${AI_PREFIX}send:`;
const MODAL = `${AI_PREFIX}m:`;
const SOLVED = `${AI_PREFIX}ok:`;
const PERSON = `${AI_PREFIX}person:`;
const REPLY_INPUT = "reply";

// The newest messages the AI reads for Summarize and Suggest reply (a
// server can lower it: access.messageLimit).
export const MAX_AI_MESSAGES = 300;
// One AI request per staff member this often by default, so a busy button
// can't drain the month (a server sets its own: access.cooldownSeconds).
export const AI_COOLDOWN_MS = 8_000;
// How long a suggested reply can still be sent.
export const DRAFT_TTL_MS = 30 * 60_000;
const MAX_DRAFTS = 500;
// How long the AI waits after a member's message before answering, so a
// thought typed over a few messages gets one answer.
export const MEMBER_REPLY_DELAY_MS = 6_000;

// Why the AI stopped answering a member (tickets.ai_stopped).
export const AiStop = Object.freeze({ STAFF: "staff", PERSON: "person", SOLVED: "solved", HANDOFF: "handoff", LIMIT: "limit" });
const AI_COLOR = 0xc061cb;

const ERROR_KEYS = {
  [AiErrorCode.OFF]: "ticketAiErrorOff",
  [AiErrorCode.LIMIT]: "ticketAiErrorLimit",
  [AiErrorCode.REFUSED]: "ticketAiErrorRefused",
  [AiErrorCode.RATE_LIMITED]: "ticketAiErrorBusy",
  [AiErrorCode.BAD_OUTPUT]: "ticketAiErrorFailed",
  [AiErrorCode.FAILED]: "ticketAiErrorFailed",
};
const errorKey = (error) => ERROR_KEYS[error?.code] ?? "ticketAiErrorFailed";

// The ✨ Staff assist button for a ticket's first message.
export function assistButton(language) {
  return new ButtonBuilder().setCustomId(ASSIST_BUTTON).setStyle(ButtonStyle.Secondary).setEmoji("✨").setLabel(translate(language, "ticketAiAssistButton"));
}

// The AI's triage as embed fields, in the staff member's language.
function triageFields(language, triage, panel) {
  if (!triage) {
    return [];
  }
  const better = triage.categoryId && panel ? findCategory(panel.categories, triage.categoryId) : null;
  return [
    { name: translate(language, "ticketAiPriority"), value: priorityLabel(triage.priority), inline: true },
    { name: translate(language, "ticketAiNeedsStaff"), value: translate(language, triage.needsStaff === false ? "ticketAiNeedsStaffMaybeNot" : "ticketAiNeedsStaffYes"), inline: true },
    { name: translate(language, "ticketAiSummary"), value: triage.summary.slice(0, 1024) },
    better ? { name: translate(language, "ticketAiBetterCategory"), value: better.label.slice(0, 1024) } : null,
    triage.articles?.length
      ? { name: translate(language, "ticketAiArticles"), value: triage.articles.map((article) => `• ${article.title}`).join("\n").slice(0, 1024) }
      : null,
  ].filter(Boolean);
}

// The AI label under a reply staff sent. Always there: a server picks the
// wording (replies.disclosure), not whether it shows.
export function replyFooter(language, options) {
  const name = options?.persona?.name || "Rabble AI";
  return translate(language, options?.replies?.disclosure === "assisted" ? "ticketAiFooterAssisted" : "ticketAiFooterChecked", { name }).slice(0, 2048);
}

// The label under every answer the AI posts to a member. Not a setting.
export function memberFooter(language, name) {
  return translate(language, "ticketAiMemberFooter", { name }).slice(0, 2048);
}

// "This solved it" and "Talk to a person" under an answer to a member.
export function memberButtons(language, ticketId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`${SOLVED}${ticketId}`).setStyle(ButtonStyle.Success).setEmoji("✅").setLabel(translate(language, "ticketAiSolvedButton")),
    new ButtonBuilder().setCustomId(`${PERSON}${ticketId}`).setStyle(ButtonStyle.Secondary).setEmoji("🙋").setLabel(translate(language, "ticketAiPersonButton")),
  );
}

// Options:
//   tickets        the TicketStore
//   assistant      the AI assistant (ai/ticketAssistant.js)
//   ticketLog      saves and posts what happens to tickets
//   memberReplyDelayMs  how long to wait after a member's message (tests use 0)
//   guildSettings, logger, forcedLanguage, now
export function createTicketAi({
  tickets,
  assistant = noTicketAssistant,
  ticketLog,
  guildSettings,
  logger,
  forcedLanguage,
  now = Date.now,
  memberReplyDelayMs = MEMBER_REPLY_DELAY_MS,
}) {
  // draft id -> { guildId, ticketId, channelId, userId, text, expires }
  const drafts = new Map();
  // staff member -> when they last asked the AI something
  const lastAsked = new Map();

  // Whether a ticket from this panel gets the Staff assist button. It shows
  // while the month's limit is used up too, and says so when pressed.
  const assistShown = (guildId, panelId) => {
    const reason = assistant.blocked(guildId, panelId, AiFeature.HELPERS);
    return reason === null || reason === "limit";
  };

  function saveDraft(entry) {
    const at = now();
    for (const [id, draft] of drafts) {
      if (draft.expires < at || drafts.size >= MAX_DRAFTS) {
        drafts.delete(id);
      }
    }
    const id = `${at.toString(36)}${Math.floor(Math.random() * 36 ** 4).toString(36)}`.slice(-12);
    drafts.set(id, { ...entry, expires: at + DRAFT_TTL_MS });
    return id;
  }

  function takeDraft(id) {
    const draft = drafts.get(id);
    return draft && draft.expires >= now() ? draft : undefined;
  }

  // Waits `cooldownMs` between one person's requests; true when they must wait.
  function coolingDown(userId, cooldownMs = AI_COOLDOWN_MS) {
    const at = now();
    const last = lastAsked.get(userId);
    if (last !== undefined && at - last < cooldownMs) {
      return true;
    }
    if (lastAsked.size > 1000) {
      lastAsked.clear();
    }
    lastAsked.set(userId, at);
    return false;
  }

  const panelOfTicket = (guildId, ticket) => findPanel(guildSettings, guildId, ticket.panelId);
  // ticket id -> the timer for its next answer to the member
  const pending = new Map();
  // tickets the AI is answering right now
  const answering = new Set();
  // ticket id -> when the AI last answered there
  const lastAnswered = new Map();

  // Staff assist roles (access.roleIds): when a server picks some, only ticket
  // staff with one of them (or Manage Server) can use the helpers.
  function mayUseAssist(interaction, options) {
    const roleIds = options.access?.roleIds ?? [];
    if (roleIds.length === 0 || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return true;
    }
    const roles = interaction.member?.roles;
    return roleIds.some((id) => (roles?.cache ? roles.cache.has(id) : Array.isArray(roles) && roles.includes(id)));
  }

  // A new ticket's triage: saved on the ticket and posted in the ticket log.
  // `answers` is the form ([{ question, answer }]). Never throws.
  async function triageOpened(guild, ticket, { panel, answers }) {
    if (assistant.blocked(guild.id, ticket.panelId, AiFeature.TRIAGE) !== null) {
      return undefined;
    }
    try {
      const categories = (panel?.categories ?? []).map((category) => ({ id: category.id, label: category.label, description: category.description ?? null }));
      const triage = await assistant.triage({ guildId: guild.id, guildName: guild.name, ticket, answers, categories, serverLanguage: serverLanguage(guild, forcedLanguage) });
      const saved = tickets.setTriage(ticket.id, triage) ?? ticket;
      const better = triage.categoryId ? findCategory(panel?.categories ?? [], triage.categoryId) : null;
      await ticketLog.record(guild, saved, { event: TicketEvent.AI_TRIAGED, triage: { ...triage, categoryLabel: better?.label ?? null }, detail: `${triage.priority}: ${triage.summary}` });
      return triage;
    } catch (error) {
      logger.debug("Couldn't triage a ticket with AI", { guildId: guild.id, ticket: ticket.number, code: error?.code });
      return undefined;
    }
  }

  // A closed ticket's AI summary, from the messages its transcript was saved
  // from (newest first). Saved on the ticket. null when it's off or fails. Never throws.
  async function summarizeClosed(guild, ticket, messages) {
    if (!guild || !messages?.length || assistant.blocked(guild.id, ticket.panelId, AiFeature.CLOSE_SUMMARY) !== null) {
      return null;
    }
    const conversation = conversationFromMessages(messages, ticket);
    if (!conversation.some((entry) => entry.role !== "bot")) {
      return null;
    }
    try {
      const summary = await assistant.closeSummary({ guildId: guild.id, guildName: guild.name, ticket, conversation, serverLanguage: serverLanguage(guild, forcedLanguage) });
      tickets.setAiSummary(ticket.id, summary);
      return summary;
    } catch (error) {
      logger.debug("Couldn't summarize a closed ticket with AI", { guildId: guild.id, ticket: ticket.number, code: error?.code });
      return null;
    }
  }

  // --- Answering members ----------------------------------------------------------

  const memberRepliesOn = (guildId, panelId) => assistant.blocked(guildId, panelId, AiFeature.MEMBER_REPLIES) === null;

  // Stops the AI answering in a ticket, once, and notes why in its history.
  async function stopAnswering(guild, ticket, reason, { actorId = null, detail } = {}) {
    const stopped = tickets.stopAi(ticket.id, reason);
    clearTimeout(pending.get(ticket.id));
    pending.delete(ticket.id);
    lastAnswered.delete(ticket.id);
    if (stopped && detail) {
      await ticketLog.record(guild, stopped, { event: TicketEvent.AI_USED, actorId, detail });
    }
    return stopped;
  }

  // Answers the member, when everything allows it. `answers` is the ticket's
  // form (on open). Never throws.
  async function answerMember(guild, channel, ticketId, { answers, first } = {}) {
    if (answering.has(ticketId)) {
      return undefined;
    }
    answering.add(ticketId);
    try {
      const ticket = tickets.get(ticketId);
      if (!ticket || ticket.closedAt !== null || ticket.aiStopped !== null || !memberRepliesOn(guild.id, ticket.panelId)) {
        return undefined;
      }
      const options = assistant.optionsFor(guild.id, ticket.panelId);
      if (ticket.firstResponseAt !== null) {
        await stopAnswering(guild, ticket, AiStop.STAFF);
        return undefined;
      }
      const language = serverLanguage(guild, forcedLanguage);
      const name = assistant.status(guild.id).name ?? "Rabble AI";
      if (ticket.aiReplies >= options.memberReplies.maxReplies) {
        if (await stopAnswering(guild, ticket, AiStop.LIMIT, { detail: "AI stopped answering the member: it reached its answers for this ticket" })) {
          await channel.send({ content: translate(language, "ticketAiMemberLimit", { name }), allowedMentions: { parse: [] } }).catch(() => undefined);
        }
        return undefined;
      }
      const messages = await fetchThreadMessages(channel, Math.min(MAX_AI_MESSAGES, options.access?.messageLimit ?? MAX_AI_MESSAGES));
      const conversation = conversationFromMessages(messages, ticket);
      const memberName = guild.members?.cache?.get(ticket.userId)?.displayName ?? "";
      const answer = await assistant.memberReply({
        guildId: guild.id,
        guildName: guild.name,
        ticket,
        answers,
        conversation,
        memberName,
        serverLanguage: language,
        first: first ?? ticket.aiReplies === 0,
      });
      // Staff may have replied, or the member pressed a button, while it was writing.
      const latest = tickets.get(ticketId);
      if (!answer || !latest || latest.closedAt !== null || latest.aiStopped !== null || latest.firstResponseAt !== null) {
        return undefined;
      }
      const embed = new EmbedBuilder()
        .setColor(AI_COLOR)
        .setAuthor({ name: translate(language, "ticketAiMemberAuthor", { name }).slice(0, 256) })
        .setDescription(answer.text)
        .setFooter({ text: memberFooter(language, name) });
      await channel.send({ embeds: [embed], components: answer.handoff ? [] : [memberButtons(language, ticketId)], allowedMentions: { parse: [] } });
      const counted = tickets.countAiReply(ticketId) ?? latest;
      if (lastAnswered.size > 1000) {
        lastAnswered.clear();
      }
      lastAnswered.set(ticketId, now());
      const articles = answer.articles.length ? ` (from: ${answer.articles.map((article) => article.title).join(", ")})` : "";
      await ticketLog.record(guild, counted, { event: TicketEvent.AI_USED, detail: `AI answered the member${articles}` });
      if (answer.handoff) {
        await stopAnswering(guild, counted, AiStop.HANDOFF, {
          detail: answer.urgent ? "URGENT: the member may be in danger. The AI handed the ticket to staff" : "AI handed the ticket to staff",
        });
      }
      return answer;
    } catch (error) {
      logger.debug("Couldn't answer a ticket member with AI", { guildId: guild.id, ticketId, code: error?.code, error });
      return undefined;
    } finally {
      answering.delete(ticketId);
    }
  }

  // A new ticket: the AI's first answer, when the server wants one on open.
  async function answerOpened(guild, ticket, { thread, answers }) {
    if (!thread || !memberRepliesOn(guild.id, ticket.panelId) || !assistant.optionsFor(guild.id, ticket.panelId).memberReplies.onOpen) {
      return undefined;
    }
    return answerMember(guild, thread, ticket.id, { answers, first: true });
  }

  // Someone wrote in an open ticket (tickets.js has noted the activity).
  // Staff writing stop the AI; the member writing starts the wait before it answers.
  function messageCreated(message, ticket) {
    if (ticket.aiStopped !== null || !message.guild || !memberRepliesOn(message.guildId, ticket.panelId)) {
      return;
    }
    if (message.author.id !== ticket.userId) {
      stopAnswering(message.guild, ticket, AiStop.STAFF, { actorId: message.author.id, detail: "AI stopped answering the member: someone else replied" }).catch((error) =>
        logger.debug("Couldn't stop the ticket AI", { guildId: message.guildId, error }),
      );
      return;
    }
    const options = assistant.optionsFor(message.guildId, ticket.panelId);
    // Without the Message Content intent the text is empty: nothing to answer.
    if (!options.memberReplies.followUps || (!message.content?.trim() && !message.attachments?.size)) {
      return;
    }
    const cooldown = (options.access?.cooldownSeconds ?? AI_COOLDOWN_MS / 1000) * 1000;
    const since = now() - (lastAnswered.get(ticket.id) ?? -Infinity);
    schedule(message.guild, message.channel, ticket.id, Math.max(memberReplyDelayMs, cooldown - since));
  }

  // Answers in `wait` ms, replacing any answer already waiting. While one is
  // being written, it tries again a little later.
  function schedule(guild, channel, ticketId, wait) {
    clearTimeout(pending.get(ticketId));
    const timer = setTimeout(() => {
      pending.delete(ticketId);
      if (answering.has(ticketId)) {
        schedule(guild, channel, ticketId, Math.max(memberReplyDelayMs, 1_000));
        return;
      }
      answerMember(guild, channel, ticketId);
    }, wait);
    timer.unref?.();
    pending.set(ticketId, timer);
  }

  // "This solved it" and "Talk to a person": the member (or staff) stops the AI.
  async function handleMemberButton(interaction, solved) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const ticketId = Number(interaction.customId.slice((solved ? SOLVED : PERSON).length));
    const ticket = tickets.get(ticketId);
    if (!interaction.inCachedGuild() || !ticket || ticket.guildId !== interaction.guildId || ticket.threadId !== interaction.channelId) {
      await interaction.reply({ content: translate(language, "ticketNotATicket"), flags: MessageFlags.Ephemeral });
      return result(Status.REFUSED, "ticketNotATicket");
    }
    if (ticket.userId !== interaction.user.id && !isTicketStaff(interaction, guildSettings, ticket)) {
      await interaction.reply({ content: translate(language, "ticketAiMemberOnly"), flags: MessageFlags.Ephemeral });
      return result(Status.REFUSED, "ticketAiMemberOnly");
    }
    if (ticket.closedAt !== null) {
      await interaction.reply({ content: translate(language, "ticketAlreadyClosed"), flags: MessageFlags.Ephemeral });
      return result(Status.REFUSED, "ticketAlreadyClosed");
    }
    const serverLang = serverLanguage(interaction.guild, forcedLanguage);
    const name = assistant.status(interaction.guildId).name ?? "Rabble AI";
    await stopAnswering(interaction.guild, ticket, solved ? AiStop.SOLVED : AiStop.PERSON, {
      actorId: interaction.user.id,
      detail: solved ? "The member said the AI's answer solved it" : "The member asked for a person",
    });
    // Takes the buttons off the answer, and says what happens next.
    await interaction.message?.edit?.({ components: [] }).catch(() => undefined);
    const close = new ButtonBuilder().setCustomId(CLOSE_BUTTON).setStyle(ButtonStyle.Secondary).setEmoji("🔒").setLabel(translate(serverLang, "ticketCloseButton"));
    await interaction.reply({
      content: translate(serverLang, solved ? "ticketAiSolvedReply" : "ticketAiPersonReply", { name }),
      components: solved ? [new ActionRowBuilder().addComponents(close)] : [],
      allowedMentions: { parse: [] },
    });
    return result(Status.SUCCESS, solved ? "ticketAiSolvedLog" : "ticketAiPersonLog", { number: ticket.number });
  }

  // The ticket a button was pressed in, if the person is its staff.
  async function staffTicket(interaction, language) {
    const ticket = tickets.byThread(interaction.channelId);
    const reply = (key, values) => interaction.reply({ content: translate(language, key, values), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    if (!interaction.inCachedGuild() || !ticket || ticket.guildId !== interaction.guildId) {
      await reply("ticketNotATicket");
      return { refused: result(Status.REFUSED, "ticketNotATicket") };
    }
    if (!isTicketStaff(interaction, guildSettings, ticket)) {
      await reply("ticketAiStaffOnly");
      return { refused: result(Status.REFUSED, "ticketAiStaffOnly") };
    }
    if (ticket.closedAt !== null) {
      await reply("ticketAlreadyClosed");
      return { refused: result(Status.REFUSED, "ticketAlreadyClosed") };
    }
    const options = assistant.optionsFor(interaction.guildId, ticket.panelId);
    if (!mayUseAssist(interaction, options)) {
      await reply("ticketAiRoleOnly");
      return { refused: result(Status.REFUSED, "ticketAiRoleOnly") };
    }
    return { ticket, options };
  }

  // ✨ Staff assist: the triage, this month's use, and the two helpers.
  async function handleAssist(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const { ticket, refused } = await staffTicket(interaction, language);
    if (refused) {
      return refused;
    }
    const reason = assistant.blocked(interaction.guildId, ticket.panelId, AiFeature.HELPERS);
    if (reason !== null && reason !== "limit") {
      await interaction.reply({ content: translate(language, "ticketAiErrorOff"), flags: MessageFlags.Ephemeral });
      return result(Status.REFUSED, "ticketAiErrorOff");
    }
    const status = assistant.status(interaction.guildId);
    const embed = new EmbedBuilder()
      .setColor(AI_COLOR)
      .setAuthor({ name: status.name ?? "Rabble AI" })
      .setTitle(translate(language, "ticketAiAssistTitle", { number: ticket.number }))
      .setDescription(translate(language, ticket.aiTriage ? "ticketAiAssistIntro" : "ticketAiAssistIntroNoTriage"))
      .addFields(triageFields(language, ticket.aiTriage, panelOfTicket(interaction.guildId, ticket)))
      .setFooter({ text: status.credits ? translate(language, "ticketAiCredits", { left: status.credits.left }) : translate(language, "ticketAiUsage", { used: status.requests, limit: status.limit }) });
    const limited = reason === "limit";
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(SUMMARIZE).setStyle(ButtonStyle.Primary).setEmoji("📝").setLabel(translate(language, "ticketAiSummarizeButton")).setDisabled(limited),
      new ButtonBuilder().setCustomId(SUGGEST).setStyle(ButtonStyle.Secondary).setEmoji("💬").setLabel(translate(language, "ticketAiSuggestButton")).setDisabled(limited),
    );
    await interaction.reply({
      ...(limited ? { content: translate(language, "ticketAiErrorLimit") } : {}),
      embeds: [embed],
      components: [row],
      flags: MessageFlags.Ephemeral,
    });
    return result(Status.SUCCESS, "ticketAiAssistLog", { number: ticket.number });
  }

  // Reads the ticket's conversation for Summarize and Suggest reply.
  async function conversationOf(interaction, ticket, limit = MAX_AI_MESSAGES) {
    const channel = interaction.channel ?? (await interaction.guild.channels.fetch(interaction.channelId).catch(() => null));
    const messages = channel ? await fetchThreadMessages(channel, Math.min(MAX_AI_MESSAGES, limit)) : [];
    return conversationFromMessages(messages, ticket);
  }

  // Runs one helper after the checks every helper shares. `work` returns what to show.
  async function runHelper(interaction, name, work) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const { ticket, options, refused } = await staffTicket(interaction, language);
    if (refused) {
      return refused;
    }
    const seconds = options.access?.cooldownSeconds ?? AI_COOLDOWN_MS / 1000;
    if (coolingDown(interaction.user.id, seconds * 1000)) {
      await interaction.reply({ content: translate(language, "ticketAiCooldown", { seconds }), flags: MessageFlags.Ephemeral });
      return result(Status.REFUSED, "ticketAiCooldown", { seconds });
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const conversation = await conversationOf(interaction, ticket, options.access?.messageLimit);
      const shown = await work({ ticket, conversation, language });
      await interaction.editReply(shown);
      await ticketLog.record(interaction.guild, ticket, { event: TicketEvent.AI_USED, actorId: interaction.user.id, detail: name });
      return result(Status.SUCCESS, "ticketAiUsedLog", { number: ticket.number, helper: name });
    } catch (error) {
      await interaction.editReply({ content: translate(language, errorKey(error)), embeds: [], components: [] });
      return result(Status.FAILED, errorKey(error));
    }
  }

  async function handleSummarize(interaction) {
    return runHelper(interaction, "Summarize ticket", async ({ ticket, conversation, language }) => {
      const summary = await assistant.summarize({ guildId: interaction.guildId, guildName: interaction.guild.name, ticket, conversation, language });
      const embed = new EmbedBuilder()
        .setColor(AI_COLOR)
        .setTitle(translate(language, "ticketAiSummaryTitle", { number: ticket.number }))
        .setDescription(summary)
        .setFooter({ text: translate(language, "ticketAiCheckIt") });
      return { content: "", embeds: [embed], components: [] };
    });
  }

  async function handleSuggest(interaction) {
    return runHelper(interaction, "Suggest reply", async ({ ticket, conversation, language }) => {
      const staffName = interaction.member?.displayName ?? interaction.user.username;
      const spoken = conversation.find((entry) => entry.role === "member")?.name;
      const memberName = interaction.guild.members?.cache?.get(ticket.userId)?.displayName ?? (spoken && spoken !== "someone" ? spoken : "");
      const text = await assistant.suggestReply({
        guildId: interaction.guildId,
        guildName: interaction.guild.name,
        ticket,
        conversation,
        staffName,
        memberName,
        serverLanguage: serverLanguage(interaction.guild, forcedLanguage),
      });
      const id = saveDraft({ guildId: interaction.guildId, ticketId: ticket.id, channelId: interaction.channelId, userId: interaction.user.id, text });
      const embed = new EmbedBuilder()
        .setColor(AI_COLOR)
        .setTitle(translate(language, "ticketAiDraftTitle"))
        .setDescription(text)
        .setFooter({ text: translate(language, "ticketAiDraftHelp") });
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`${EDIT}${id}`).setStyle(ButtonStyle.Primary).setEmoji("✏️").setLabel(translate(language, "ticketAiEditButton")),
        new ButtonBuilder().setCustomId(`${SEND}${id}`).setStyle(ButtonStyle.Secondary).setLabel(translate(language, "ticketAiSendButton")),
      );
      return { content: "", embeds: [embed], components: [row] };
    });
  }

  // The draft a button or form is for, if it's still there and theirs.
  async function draftFor(interaction, id, language) {
    const draft = takeDraft(id);
    if (!draft || draft.userId !== interaction.user.id || draft.channelId !== interaction.channelId) {
      await interaction.reply({ content: translate(language, "ticketAiDraftGone"), flags: MessageFlags.Ephemeral });
      return undefined;
    }
    return draft;
  }

  // Edit and send: the draft in a form, to change before it's posted.
  async function handleEdit(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const id = interaction.customId.slice(EDIT.length);
    const draft = await draftFor(interaction, id, language);
    if (!draft) {
      return result(Status.REFUSED, "ticketAiDraftGone");
    }
    const input = new TextInputBuilder()
      .setCustomId(REPLY_INPUT)
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true)
      .setMaxLength(MAX_REPLY_LENGTH)
      .setValue(draft.text.slice(0, MAX_REPLY_LENGTH));
    const form = new ModalBuilder()
      .setCustomId(`${MODAL}${id}`)
      .setTitle(translate(language, "ticketAiEditTitle").slice(0, 45))
      .addLabelComponents(new LabelBuilder().setLabel(translate(language, "ticketAiEditLabel").slice(0, 45)).setTextInputComponent(input));
    await interaction.showModal(form);
    return undefined;
  }

  // Posts the reply in the ticket with the staff member's name on it, and
  // counts it as staff answering (first response, inactivity).
  async function postReply(interaction, draft, text, edited) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const ticket = tickets.get(draft.ticketId);
    if (!ticket || ticket.closedAt !== null) {
      await interaction.reply({ content: translate(language, "ticketAlreadyClosed"), flags: MessageFlags.Ephemeral });
      return result(Status.REFUSED, "ticketAlreadyClosed");
    }
    drafts.delete(interaction.customId.slice(interaction.customId.lastIndexOf(":") + 1));
    const serverLang = serverLanguage(interaction.guild, forcedLanguage);
    const name = interaction.member?.displayName ?? interaction.user.username;
    const embed = new EmbedBuilder()
      .setColor(accentColor(guildSettings, interaction.guildId, TICKET_COLOR))
      .setAuthor({ name, iconURL: interaction.member?.displayAvatarURL?.() ?? interaction.user.displayAvatarURL?.() })
      .setDescription(text)
      .setFooter({ text: replyFooter(serverLang, assistant.optionsFor(interaction.guildId, ticket.panelId)) });
    const channel = interaction.channel ?? (await interaction.guild.channels.fetch(interaction.channelId).catch(() => null));
    try {
      await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
    } catch (error) {
      logger.warn("Couldn't post an AI-suggested ticket reply", { guildId: interaction.guildId, ticket: ticket.number, error });
      await interaction.reply({ content: translate(language, "ticketAiSendFailed"), flags: MessageFlags.Ephemeral });
      return result(Status.FAILED, "ticketAiSendFailed");
    }
    tickets.noteActivity(ticket.id, interaction.user.id, now());
    const done = { content: translate(language, "ticketAiSent"), embeds: [], components: [] };
    if (interaction.isFromMessage?.() || interaction.isButton?.()) {
      await interaction.update(done);
    } else {
      await interaction.reply({ ...done, flags: MessageFlags.Ephemeral });
    }
    await ticketLog.record(interaction.guild, ticket, {
      event: TicketEvent.AI_USED,
      actorId: interaction.user.id,
      detail: edited ? "Suggested reply sent after editing" : "Suggested reply sent as written",
    });
    return result(Status.SUCCESS, "ticketAiSentLog", { number: ticket.number });
  }

  async function handleSend(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const draft = await draftFor(interaction, interaction.customId.slice(SEND.length), language);
    return draft ? postReply(interaction, draft, draft.text, false) : result(Status.REFUSED, "ticketAiDraftGone");
  }

  async function handleForm(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const draft = await draftFor(interaction, interaction.customId.slice(MODAL.length), language);
    if (!draft) {
      return result(Status.REFUSED, "ticketAiDraftGone");
    }
    const text = interaction.fields.getTextInputValue(REPLY_INPUT).replace(/\r\n?/g, "\n").trim().slice(0, MAX_REPLY_LENGTH);
    if (!text) {
      await interaction.reply({ content: translate(language, "ticketAiDraftEmpty"), flags: MessageFlags.Ephemeral });
      return result(Status.REFUSED, "ticketAiDraftEmpty");
    }
    return postReply(interaction, draft, text, text !== draft.text);
  }

  // Every "tk:ai:…" button and form.
  function handleComponent(interaction) {
    const id = interaction.customId;
    if (id === SUMMARIZE) {
      return handleSummarize(interaction);
    }
    if (id === SUGGEST) {
      return handleSuggest(interaction);
    }
    if (id.startsWith(EDIT)) {
      return handleEdit(interaction);
    }
    if (id.startsWith(SEND)) {
      return handleSend(interaction);
    }
    if (id.startsWith(MODAL)) {
      return handleForm(interaction);
    }
    if (id.startsWith(SOLVED)) {
      return handleMemberButton(interaction, true);
    }
    if (id.startsWith(PERSON)) {
      return handleMemberButton(interaction, false);
    }
    return undefined;
  }

  return {
    assistShown,
    triageOpened,
    answerOpened,
    messageCreated,
    summarizeClosed,
    components: { [ASSIST_BUTTON]: { label: "Ticket staff assist button", handle: handleAssist } },
    componentPrefixes: { [AI_PREFIX]: { label: "Ticket AI helper", handle: handleComponent } },
  };
}
