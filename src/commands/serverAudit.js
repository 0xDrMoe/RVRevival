// /serveraudit: a full audit of a server's roles, permissions,
// channels, safety settings, invites, webhooks and Rabble setup, with a score,
// findings by severity and a fix for each (audit/serverAudit.js).
//
// For Rabble's developers only (the same people as the dashboard's Developer
// section: the application's owner, its Developer Portal team and
// DEVELOPER_IDS). It is never registered globally: the bot adds it only to
// servers a developer is in (commands/developerCommands.js), and checks who
// is asking on every use, so anyone else there who finds it still can't run it.
// `server` audits any other server Rabble is in, by ID.
//
// Findings marked 🔧 have a Fix button. Pressing one shows exactly what would
// change; nothing happens until Apply is pressed, and Undo puts it back for as
// long as the audit's buttons work. "Fix all safe" does the same for every fix
// that changes nobody's access, in one go. Fixes are applied only for a
// developer who is an Administrator (or the owner) of the audited server:
// someone who could make the same change by hand. The audit itself never
// changes anything.
//
// The answer is a card (messages/cards.js) split into sections (an overview,
// one per area, every permission one by one, what passed) with a menu to jump
// between them and page buttons inside them. Each finding is a fold with its
// Fix button beside it. The whole report follows as two files in a message of
// its own: an HTML page (every role and channel, permission by permission)
// and the same as Markdown.
//
// Each audit is remembered in short (audit/history.js), so the next one says
// what is new, what was fixed and how the score moved. "Check again" runs the
// audit afresh in place, which shows what a fix did.
//
// Permissions don't say why a server is set up the way it is, so the audit
// asks (audit/management.js): what kind of server it is, which roles are meant
// to give Administrator, which roles above the staff are staff titles, and so
// on. The "Questions" buttons under the overview open a form of up to five,
// the answers are kept for the server, and the findings are judged by them
// from then on.
//
// It is private by default. `public: true` posts it in the channel instead,
// and a private answer has a "Post in channel" button that does the same
// afterwards. Either way only the developer who ran it can use its buttons.

import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder, StringSelectMenuBuilder } from "discord.js";
import { randomBytes } from "node:crypto";

import { auditRecord, compareAudits } from "../audit/history.js";
import { questionForms, toAnswer } from "../audit/management.js";
import { formValues, questionForm } from "../audit/questionForm.js";
import { applyRepair, describeOperation, isSafe } from "../audit/repairs.js";
import { auditHtml } from "../audit/htmlReport.js";
import { auditColor, auditMarkdown, auditPages, auditSections, reportFileName } from "../audit/report.js";
import { auditServer } from "../audit/serverAudit.js";
import { collectSnapshot } from "../audit/snapshot.js";
import { result, Status } from "../logs/actionLog.js";
import { card, sendCard } from "../messages/cards.js";
import { showForm } from "../messages/forms.js";

export const COMMAND_NAME = "serveraudit";
export const PREFIX = "saudit:";
// How long the buttons of one audit keep working, and how many audits are kept.
const SESSION_MS = 30 * 60 * 1000;
const MAX_SESSIONS = 20;
const DISCORD_ID = /^\d{17,20}$/;
// How many earlier scores the overview shows before this one.
const TREND = 5;

const REFUSED = "This command is only for Rabble's developers.";
const EXPIRED = "This audit has expired. Run /serveraudit again.";
const NOT_YOURS = "Only the developer who ran this audit can use its buttons.";
const NOT_ADMIN = "Fixes can only be applied in a server where you are an Administrator or the owner. You can still read the audit and fix things by hand.";
const GONE = "Rabble is no longer in that server.";
const FILES = "📎 **The whole audit as files.** Open the .html in a browser for every permission, role and channel, one at a time. The .md is the same as plain text.";
const SHARE = "share";
const SECTION = "section";
const RECHECK = "recheck";
const REPORT = "files";
const ASK = "ask";
const ANSWER = "answer";
const PREVIEW_LINES = 15;

export function buildServerAuditCommandData() {
  return new SlashCommandBuilder()
    .setName(COMMAND_NAME)
    .setDescription("Developers only: audit a server's roles, permissions and setup, with optional fixes")
    .setContexts(InteractionContextType.Guild)
    // Hidden from non-admins by default (developerCommands.js opens the list where a
    // developer isn't an admin); the bot checks for a developer itself.
    .setDefaultMemberPermissions(0n)
    .addStringOption((option) => option.setName("server").setDescription("Another server Rabble is in, by ID (default: this one)").setAutocomplete(true))
    .addBooleanOption((option) => option.setName("public").setDescription("Post the audit in this channel for everyone to see (default: only you see it)"))
    .toJSON();
}

// The report files: the HTML page first, then the Markdown.
const reportFiles = (reports) => reports.map((report) => new AttachmentBuilder(Buffer.from(report.text, "utf8"), { name: report.name }));

// The menu that jumps to a section's first page.
export function sectionMenu(sessionId, sections, current) {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`${PREFIX}${sessionId}:${SECTION}`)
      .setPlaceholder("Jump to a section")
      .addOptions(sections.slice(0, 25).map((section) => ({ label: section.label.slice(0, 100), value: section.key, description: `${section.pages} ${section.pages === 1 ? "page" : "pages"}${section.findings > 0 ? ` · ${section.findings} ${section.findings === 1 ? "finding" : "findings"}` : ""}`, default: section.key === current }))),
  );
}

// `share`: adds "Post in channel" (private answers only).
export function pageButtons(sessionId, page, pages, { share = false } = {}) {
  const button = (target, label, disabled) =>
    new ButtonBuilder().setCustomId(`${PREFIX}${sessionId}:${target}`).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(disabled);
  return new ActionRowBuilder().addComponents(
    button(page - 1, "Previous", page <= 0),
    new ButtonBuilder().setCustomId(`${PREFIX}${sessionId}:here`).setLabel(`${page + 1} / ${pages}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
    button(page + 1, "Next", page >= pages - 1),
    ...(share ? [new ButtonBuilder().setCustomId(`${PREFIX}${sessionId}:${SHARE}`).setLabel("Post in channel").setStyle(ButtonStyle.Primary)] : []),
    new ButtonBuilder().setCustomId(`${PREFIX}${sessionId}:${RECHECK}`).setLabel("Check again").setEmoji("🔄").setStyle(ButtonStyle.Secondary),
  );
}

// The button beside a finding that can be fixed.
export function fixButton(sessionId, number, fixed = new Set()) {
  return new ButtonBuilder()
    .setCustomId(`${PREFIX}${sessionId}:fix:${number}`)
    .setLabel(fixed.has(number) ? `Fixed ${number}` : `Fix ${number}`)
    .setStyle(ButtonStyle.Success)
    .setDisabled(fixed.has(number));
}

// The row under the overview: the report files, one button per form of
// questions, and "Fix all safe (4)" when more than one fix changes nobody's access.
//   forms       the questions in forms of five (audit/management.js questionForms)
//   safeFixes   how many safe fixes are left to apply
export function overviewRow(sessionId, { forms = [], safeFixes = 0 } = {}) {
  let first = 1;
  const asking = forms.map((questions, index) => {
    const waiting = questions.filter((question) => question.open).length;
    const range = forms.length === 1 ? "" : ` ${first} to ${first + questions.length - 1}`;
    first += questions.length;
    const label = forms.length === 1 && waiting === 0 ? "Change answers" : `${forms.length === 1 ? "Answer questions" : `Questions${range}`}${waiting > 0 ? ` (${waiting} to answer)` : ""}`;
    return new ButtonBuilder().setCustomId(`${PREFIX}${sessionId}:${ASK}:${index}`).setLabel(label).setEmoji("🗣️").setStyle(waiting > 0 ? ButtonStyle.Primary : ButtonStyle.Secondary);
  });
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`${PREFIX}${sessionId}:${REPORT}`).setLabel("Report files").setEmoji("📎").setStyle(ButtonStyle.Secondary),
    ...asking,
    ...(safeFixes > 1 ? [new ButtonBuilder().setCustomId(`${PREFIX}${sessionId}:fixsafe`).setLabel(`Fix all safe (${safeFixes})`).setEmoji("🔧").setStyle(ButtonStyle.Success)] : []),
  );
}

// Options:
//   developers     { isDeveloper(userId) } (dashboard/developer.js createDeveloperCheck)
//   guildSettings, memberLoader (guilds/memberCache.js), logger
//   history        earlier audits (audit/history.js AuditHistory); without it nothing is compared
//   collect, repair, now   for tests
export function createServerAuditCommand({ developers, guildSettings, memberLoader, logger, history = null, collect = collectSnapshot, repair = applyRepair, now = Date.now }) {
  // session id -> { userId, isPublic, expiresAt, audit }, where `audit` is shared
  // by a private answer and its public copy:
  //   { guild: { id, name }, base: { snapshot, earlier, answers }, color, pages, sections, questions,
  //     reports: [{ text, name }], findings, score, label,
  //     fixed: Set of finding numbers, undo: Map of token -> { operations, ids, title } }
  // `base` is what was read from the server and from the history; the rest is
  // how it was judged, and is made again when a question is answered.
  const sessions = new Map();
  let lastToken = 0;

  function remember(userId, audit, isPublic) {
    for (const [id, session] of sessions) {
      if (session.expiresAt <= now()) {
        sessions.delete(id);
      }
    }
    while (sessions.size >= MAX_SESSIONS) {
      sessions.delete(sessions.keys().next().value);
    }
    const id = randomBytes(6).toString("hex");
    sessions.set(id, { userId, audit, isPublic, expiresAt: now() + SESSION_MS });
    return id;
  }

  // Never throws: a failed lookup is a refusal.
  async function isDeveloper(userId) {
    try {
      return Boolean(await developers?.isDeveloper(userId));
    } catch (error) {
      logger?.warn("Couldn't check who is a developer", { error });
      return false;
    }
  }

  // A card, sent with `send`; in the plain layout if Discord turns its folds down.
  const show = (send, message) => (logger ? sendCard(send, message, { logger }) : sendCard(send, message));

  // The history, which never stops an audit: when it can't be read or
  // written, the audit carries on without it.
  function remembered(what, guildId, read, fallback) {
    if (!history) {
      return fallback;
    }
    try {
      return read();
    } catch (error) {
      logger?.warn(`Couldn't ${what} the server audit's history`, { error, guildId });
      return fallback;
    }
  }

  // Everything read for one audit: the server as it is, the audits before
  // this one (newest first) and the answers its management has given.
  async function read(guild) {
    const snapshot = await collect(guild, { guildSettings, memberLoader });
    return {
      snapshot,
      earlier: remembered("read", guild.id, () => history.recent(guild.id, TREND), []),
      answers: remembered("read", guild.id, () => history.answers(guild.id), {}),
    };
  }

  // Audits what was read, by the answers on record. `replace`: this takes the
  // place of the audit remembered a moment ago (the same one, judged again
  // after a question was answered) instead of counting as another.
  function judge(guild, base, { replace = false } = {}) {
    const { snapshot, earlier, answers } = base;
    const audit = auditServer(snapshot, { answers });
    const takenAt = snapshot.takenAt ?? now();
    const comparison = compareAudits(earlier[0], audit);
    remembered("save", guild.id, () => history.save(guild.id, auditRecord(audit, { takenAt }), { replace }), null);
    const roleNames = new Map(snapshot.roles.map((role) => [role.id, role.id === guild.id ? "@everyone" : `@${role.name}`]));
    const channelNames = new Map(snapshot.channels.map((channel) => [channel.id, `#${channel.name}`]));
    const pages = auditPages(audit, guild, snapshot, { comparison, trend: earlier.map((record) => record.score).reverse(), now: takenAt });
    return {
      guild: { id: guild.id, name: guild.name },
      base,
      color: auditColor(audit),
      pages,
      sections: auditSections(pages).map((section) => ({ ...section, findings: audit.findings.filter((finding) => finding.area === section.label).length })),
      questions: audit.questions,
      reports: [
        { text: auditHtml(audit, guild, { takenAt, snapshot, comparison }), name: reportFileName(guild, takenAt, "html") },
        { text: auditMarkdown(audit, guild, { takenAt, snapshot, comparison }), name: reportFileName(guild, takenAt) },
      ],
      findings: audit.findings,
      score: audit.score,
      label: { role: (id) => roleNames.get(id) ?? `role ${id}`, channel: (id) => channelNames.get(id) ?? `channel ${id}` },
      fixed: new Set(),
    };
  }

  const inspect = async (guild) => judge(guild, await read(guild));

  // The numbers of the findings whose fix changes nobody's access and wasn't applied yet.
  const safeFixes = (audit) => audit.findings.flatMap((finding, index) => (finding.repair?.length > 0 && isSafe(finding.repair) && !audit.fixed.has(index + 1) ? [index + 1] : []));

  // The page's card with its controls under it: page buttons, sharing and
  // "Check again", the section menu, and on the overview the report files,
  // the questions and "Fix all safe".
  function view(sessionId, session, page) {
    const { audit } = session;
    const current = audit.pages[page];
    return card({
      color: audit.color,
      parts: current.parts({ fixButton: (number) => fixButton(sessionId, number, audit.fixed) }),
      below: [
        pageButtons(sessionId, page, audit.pages.length, { share: !session.isPublic }),
        sectionMenu(sessionId, audit.sections, current.section),
        page === 0 ? overviewRow(sessionId, { forms: questionForms(audit.questions), safeFixes: safeFixes(audit).length }) : null,
      ],
    });
  }

  // The report files, in a message of their own under the card. The audit is
  // already on screen by then, so a failure here is only logged.
  async function sendFiles(interaction, audit, isPublic) {
    try {
      await interaction.followUp({ content: FILES, files: reportFiles(audit.reports), allowedMentions: { parse: [] }, ...(isPublic ? {} : { flags: MessageFlags.Ephemeral }) });
    } catch (error) {
      logger?.warn("Couldn't attach the server audit's report files", { error, guildId: audit.guild.id });
    }
  }

  async function execute(interaction) {
    if (!(await isDeveloper(interaction.user.id))) {
      await interaction.reply({ content: REFUSED, flags: MessageFlags.Ephemeral });
      return result(Status.REFUSED, "developersOnly");
    }
    const wanted = interaction.options.getString("server")?.trim();
    if (wanted && !DISCORD_ID.test(wanted)) {
      await interaction.reply({ content: "That isn't a server ID. Pick a server from the list, or paste its ID.", flags: MessageFlags.Ephemeral });
      return result(Status.REFUSED, "badServerId");
    }
    const guild = wanted ? interaction.client.guilds.cache.get(wanted) : interaction.guild;
    if (!guild?.members?.me) {
      await interaction.reply({ content: wanted ? "Rabble isn't in a server with that ID." : "Use this in a server.", flags: MessageFlags.Ephemeral });
      return result(Status.REFUSED, "unknownServer");
    }

    const isPublic = interaction.options.getBoolean?.("public") === true;
    await interaction.deferReply(isPublic ? {} : { flags: MessageFlags.Ephemeral });
    const audit = { ...(await inspect(guild)), undo: new Map() };
    const sessionId = remember(interaction.user.id, audit, isPublic);
    await show((message) => interaction.editReply(message), view(sessionId, sessions.get(sessionId), 0));
    await sendFiles(interaction, audit, isPublic);
    logger?.info("A developer ran a server audit", { userId: interaction.user.id, guildId: guild.id, public: isPublic, score: audit.score, findings: audit.findings.length });
    return result(Status.SUCCESS);
  }

  // Servers Rabble is in, by name or ID. Developers only; everyone else gets nothing.
  async function autocomplete(interaction) {
    if (!(await isDeveloper(interaction.user.id))) {
      await interaction.respond([]);
      return;
    }
    const typed = String(interaction.options.getFocused() ?? "").trim().toLowerCase();
    const matches = [...interaction.client.guilds.cache.values()]
      .filter((guild) => typed === "" || guild.id.startsWith(typed) || guild.name.toLowerCase().includes(typed))
      .sort((a, b) => (b.memberCount ?? 0) - (a.memberCount ?? 0))
      .slice(0, 25)
      .map((guild) => ({ name: `${guild.name} (${guild.memberCount ?? "?"} members)`.slice(0, 100), value: guild.id }));
    await interaction.respond(matches);
  }

  const expired = async (interaction) => {
    await interaction.reply({ content: EXPIRED, flags: MessageFlags.Ephemeral });
    return null;
  };

  // Every button and menu of an audit. Only the person who ran it can use them.
  async function pressed(interaction) {
    const [sessionId, action, argument] = interaction.customId.slice(PREFIX.length).split(":");
    const session = sessions.get(sessionId);
    if (!session || session.expiresAt <= now()) {
      return expired(interaction);
    }
    if (session.userId !== interaction.user.id) {
      await interaction.reply({ content: NOT_YOURS, flags: MessageFlags.Ephemeral });
      return null;
    }
    const { audit } = session;
    switch (action) {
      case SHARE:
        return share(interaction, session);
      case RECHECK:
        return recheck(interaction, sessionId, session);
      case REPORT:
        // The files as the audit stands now: after an answer or "Check again" they differ from the first ones.
        await interaction.reply({ content: FILES, files: reportFiles(audit.reports), allowedMentions: { parse: [] }, ...(session.isPublic ? {} : { flags: MessageFlags.Ephemeral }) });
        return result(Status.SUCCESS);
      case ASK:
        return askQuestions(interaction, sessionId, session, Number(argument));
      case ANSWER:
        return saveAnswers(interaction, sessionId, session, argument);
      case "cancel":
        await interaction.update({ content: "Cancelled. Nothing was changed.", components: [] });
        return null;
      case "fix":
      case "apply": {
        const number = Number(argument);
        const finding = audit.findings[number - 1];
        if (!Number.isInteger(number) || !finding || !(finding.repair?.length > 0)) {
          return expired(interaction);
        }
        return action === "fix" ? preview(interaction, sessionId, session, number, finding) : applyFixes(interaction, sessionId, session, [number]);
      }
      case "fixsafe":
        return previewSafe(interaction, sessionId, session);
      case "applysafe":
        return applyFixes(interaction, sessionId, session, safeFixes(audit), { many: true });
      case "undo":
        return undoFixes(interaction, session, Number(argument));
      default:
        break;
    }
    const page = action === SECTION ? (audit.sections.find((section) => section.key === interaction.values?.[0])?.first ?? -1) : Number(action);
    if (!Number.isInteger(page) || page < 0 || page >= audit.pages.length) {
      return expired(interaction);
    }
    await show((message) => interaction.update(message), view(sessionId, session, page));
    return null;
  }

  // Posts a private audit in the channel: the same pages and files, as new
  // messages with their own buttons.
  async function share(interaction, session) {
    const publicId = remember(session.userId, session.audit, true);
    await show((message) => interaction.reply(message), view(publicId, sessions.get(publicId), 0));
    await sendFiles(interaction, session.audit, true);
    return result(Status.SUCCESS);
  }

  // Runs the audit afresh in the same message. The private answer and its
  // public copy share one audit, so both show the new one from their next
  // press on. What was applied before can still be undone.
  async function recheck(interaction, sessionId, session) {
    const { audit } = session;
    const guild = interaction.client.guilds.cache.get(audit.guild.id);
    if (!guild?.members?.me) {
      await interaction.reply({ content: GONE, flags: MessageFlags.Ephemeral });
      return result(Status.REFUSED, "unknownServer");
    }
    // Reading a big server takes longer than Discord waits for an answer.
    await interaction.deferUpdate();
    const before = audit.score;
    Object.assign(audit, await inspect(guild));
    session.expiresAt = now() + SESSION_MS;
    await show((message) => interaction.editReply(message), view(sessionId, session, 0));
    logger?.info("A developer ran a server audit again", { userId: interaction.user.id, guildId: guild.id, before, score: audit.score, findings: audit.findings.length });
    return result(Status.SUCCESS);
  }

  // Opens one form of questions, each with its standing answer ticked.
  async function askQuestions(interaction, sessionId, session, index) {
    const forms = questionForms(session.audit.questions);
    const questions = forms[index];
    if (!questions) {
      return expired(interaction);
    }
    const customId = `${PREFIX}${sessionId}:${ANSWER}:${questions.map((question) => question.id).join(",")}`;
    const title = `About this server${forms.length > 1 ? ` (${index + 1} of ${forms.length})` : ""}`;
    const build = ({ plain }) => questionForm({ customId, title, questions, plain });
    await (logger ? showForm(interaction, build, { logger }) : showForm(interaction, build));
    return null;
  }

  // A submitted form: the answers are kept for the server, and the same
  // reading of it is judged again by them. `ids` are the questions the form asked.
  async function saveAnswers(interaction, sessionId, session, ids) {
    const { audit } = session;
    const asked = new Set(String(ids ?? "").split(","));
    const answers = { ...audit.base.answers };
    let given = 0;
    for (const question of audit.questions.filter((entry) => asked.has(entry.id))) {
      const values = formValues(interaction, question);
      const answer = values === null ? null : toAnswer(question, values, now());
      if (answer) {
        answers[question.id] = answer;
        given += 1;
      }
    }
    if (given === 0) {
      return expired(interaction);
    }
    remembered("save the answers in", audit.guild.id, () => history.saveAnswers(audit.guild.id, answers, now()), null);
    // Findings keep their fixes across the new numbering: a fix applied before the answer stays applied.
    const fixedIds = new Set([...audit.fixed].map((number) => audit.findings[number - 1]?.id));
    Object.assign(audit, judge(audit.guild, { ...audit.base, answers }, { replace: true }));
    audit.fixed = new Set(audit.findings.flatMap((finding, index) => (fixedIds.has(finding.id) ? [index + 1] : [])));
    await show((message) => interaction.update(message), view(sessionId, session, 0));
    logger?.info("A developer answered the server audit's questions", { userId: interaction.user.id, guildId: audit.guild.id, answered: given, score: audit.score });
    return result(Status.SUCCESS);
  }

  const confirmRow = (sessionId, target, label, safe) =>
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`${PREFIX}${sessionId}:${target}`).setLabel(label).setStyle(safe ? ButtonStyle.Success : ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`${PREFIX}${sessionId}:cancel`).setLabel("Cancel").setStyle(ButtonStyle.Secondary),
    );

  // What a fix would change, with Apply and Cancel. Private, and changes nothing.
  async function preview(interaction, sessionId, session, number, finding) {
    const lines = finding.repair.map((op) => `• ${describeOperation(op, session.audit.label)}`);
    const safe = isSafe(finding.repair);
    const content = [
      `**Fix ${number}: ${finding.title}**`,
      safe ? "Nobody gains or loses access: this only tidies up." : "⚠️ This changes what people can do. Read the list before applying.",
      "",
      `${lines.length} ${lines.length === 1 ? "change" : "changes"}:`,
      ...lines.slice(0, PREVIEW_LINES),
      lines.length > PREVIEW_LINES ? `• and ${lines.length - PREVIEW_LINES} more of the same kind (the report files list every one)` : null,
      "",
      "You can undo it with one button for 30 minutes after the audit.",
    ]
      .filter((line) => line !== null)
      .join("\n")
      .slice(0, 2000);
    await interaction.reply({ content, components: [confirmRow(sessionId, `apply:${number}`, "Apply fix", safe)], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    return null;
  }

  // The same for every safe fix at once: which findings, and how many changes each.
  async function previewSafe(interaction, sessionId, session) {
    const { audit } = session;
    const numbers = safeFixes(audit);
    if (numbers.length === 0) {
      await interaction.reply({ content: "There is no safe fix left to apply.", flags: MessageFlags.Ephemeral });
      return null;
    }
    const changes = numbers.reduce((sum, number) => sum + audit.findings[number - 1].repair.length, 0);
    const lines = numbers.map((number) => {
      const finding = audit.findings[number - 1];
      return `• ${number}. ${finding.title} (${finding.repair.length} ${finding.repair.length === 1 ? "change" : "changes"})`;
    });
    const content = [
      `**Fix all safe: ${numbers.length} ${numbers.length === 1 ? "finding" : "findings"}, ${changes} ${changes === 1 ? "change" : "changes"}**`,
      "Nobody gains or loses access: these only tidy up. Each finding's own Fix button lists its changes one by one, and so do the report files.",
      "",
      ...lines.slice(0, PREVIEW_LINES),
      lines.length > PREVIEW_LINES ? `• and ${lines.length - PREVIEW_LINES} more` : null,
      "",
      "You can undo all of it with one button for 30 minutes after the audit.",
    ]
      .filter((line) => line !== null)
      .join("\n")
      .slice(0, 2000);
    await interaction.reply({ content, components: [confirmRow(sessionId, "applysafe", `Apply ${numbers.length} ${numbers.length === 1 ? "fix" : "fixes"}`, true)], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    return null;
  }

  // The server to change, when this developer may change it: they must be its
  // owner or an Administrator there. Otherwise null.
  async function serverToFix(interaction, guildId) {
    if (!(await isDeveloper(interaction.user.id))) {
      return null;
    }
    const guild = interaction.client.guilds.cache.get(guildId);
    if (!guild) {
      return null;
    }
    if (guild.ownerId === interaction.user.id) {
      return guild;
    }
    const member = guild.members.cache.get(interaction.user.id) ?? (await guild.members.fetch({ user: interaction.user.id }).catch(() => null));
    return member?.permissions?.has?.(PermissionFlagsBits.Administrator) ? guild : null;
  }

  const who = (interaction) => `${interaction.user.username ?? "developer"} (${interaction.user.id})`;
  const failureLines = (failed, label) => [
    ...failed.slice(0, 5).map((failure) => `• ${describeOperation(failure.op, label)}: ${failure.error}`),
    failed.length > 5 ? `• and ${failed.length - 5} more failures` : null,
    failed.length > 0 ? "Failures usually mean Rabble's role is below the role it has to change, or it lacks Manage Roles, Manage Channels or Manage Server there." : null,
  ];

  // Applies the fixes of the findings numbered `numbers`, one after the other.
  // `many`: the answer is worded for "Fix all safe".
  async function applyFixes(interaction, sessionId, session, numbers, { many = false } = {}) {
    const { audit } = session;
    const todo = numbers.filter((number) => !audit.fixed.has(number));
    if (todo.length === 0) {
      await interaction.update({ content: many ? "These fixes were already applied." : "This fix was already applied.", components: [] });
      return null;
    }
    const guild = await serverToFix(interaction, audit.guild.id);
    if (!guild) {
      await interaction.update({ content: NOT_ADMIN, components: [] });
      return result(Status.REFUSED, "notAdministrator");
    }
    // Many changes can take a while under Discord's rate limits.
    await interaction.deferUpdate();
    const total = { done: 0, unchanged: 0, failed: [], undo: [] };
    const lines = [];
    for (const number of todo) {
      const finding = audit.findings[number - 1];
      const outcome = await repair(guild, finding.repair, { reason: `Server audit fix by ${who(interaction)}: ${finding.title}`.slice(0, 500) });
      total.done += outcome.done;
      total.unchanged += outcome.unchanged;
      total.failed.push(...outcome.failed);
      // Undone in the opposite order: the last finding's changes first.
      total.undo.unshift(...outcome.undo);
      if (outcome.failed.length === 0) {
        audit.fixed.add(number);
      }
      lines.push(`• ${number}. ${finding.title}: ${outcome.done} changed${outcome.failed.length > 0 ? `, ${outcome.failed.length} failed` : ""}`);
      logger?.info("A developer applied a server audit fix", { userId: interaction.user.id, guildId: guild.id, finding: finding.id, done: outcome.done, unchanged: outcome.unchanged, failed: outcome.failed.length });
    }
    const title = many ? `Fixed ${todo.length} ${todo.length === 1 ? "finding" : "findings"}` : `Fix ${todo[0]}: ${audit.findings[todo[0] - 1].title}`;
    let token = null;
    if (total.undo.length > 0) {
      lastToken += 1;
      token = lastToken;
      audit.undo.set(token, { operations: total.undo, ids: todo.map((number) => audit.findings[number - 1].id), title });
    }
    const content = [
      `**${title}**`,
      `${total.done} changed, ${total.unchanged} already fine, ${total.failed.length} failed.`,
      ...(many ? [...lines.slice(0, PREVIEW_LINES), lines.length > PREVIEW_LINES ? `• and ${lines.length - PREVIEW_LINES} more` : null] : []),
      ...failureLines(total.failed, audit.label),
      "Press **Check again** on the audit to see the new score.",
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 2000);
    await interaction.editReply({
      content,
      components: token === null ? [] : [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`${PREFIX}${sessionId}:undo:${token}`).setLabel(many ? "Undo all" : "Undo").setStyle(ButtonStyle.Secondary))],
      allowedMentions: { parse: [] },
    });
    return result(Status.SUCCESS);
  }

  // Puts back what one press of Apply changed.
  async function undoFixes(interaction, session, token) {
    const { audit } = session;
    const entry = audit.undo.get(token);
    if (!entry) {
      await interaction.update({ content: "There is nothing left to undo.", components: [] });
      return null;
    }
    const guild = await serverToFix(interaction, audit.guild.id);
    if (!guild) {
      await interaction.update({ content: NOT_ADMIN, components: [] });
      return result(Status.REFUSED, "notAdministrator");
    }
    await interaction.deferUpdate();
    const outcome = await repair(guild, entry.operations, { reason: `Server audit undo by ${who(interaction)}: ${entry.title}`.slice(0, 500) });
    audit.undo.delete(token);
    // By id, not number: the findings are numbered again when a question is answered.
    // After "Check again" the audit is new, and nothing in it counts as fixed anyway.
    audit.findings.forEach((finding, index) => {
      if (entry.ids.includes(finding.id)) {
        audit.fixed.delete(index + 1);
      }
    });
    logger?.info("A developer undid a server audit fix", { userId: interaction.user.id, guildId: guild.id, title: entry.title, done: outcome.done, unchanged: outcome.unchanged, failed: outcome.failed.length });
    const content = [`**Undid: ${entry.title}**`, `${outcome.done} changed, ${outcome.unchanged} already fine, ${outcome.failed.length} failed.`, ...failureLines(outcome.failed, audit.label)]
      .filter(Boolean)
      .join("\n")
      .slice(0, 2000);
    await interaction.editReply({ content, components: [], allowedMentions: { parse: [] } });
    return result(Status.SUCCESS);
  }

  return {
    name: COMMAND_NAME,
    data: buildServerAuditCommandData(),
    // Left out of the global registration, the dashboard's command list and
    // each server's command rules (permissions/commandRules.js).
    devOnly: true,
    execute,
    autocomplete,
    componentPrefixes: { [PREFIX]: { label: "Server audit button", handle: pressed } },
  };
}
