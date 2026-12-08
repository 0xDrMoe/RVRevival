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
// long as the audit's buttons work. Fixes are applied only for a developer who
// is an Administrator (or the owner) of the audited server: someone who could
// make the same change by hand. The audit itself never changes anything.
//
// The answer is split into sections (an overview, one per area, every
// permission one by one, what passed) with a menu to jump between them and
// page buttons inside them, plus the whole report as two files: an HTML page
// (every role and channel, permission by permission) and the same as Markdown.
// It is private by default. `public: true` posts it in the channel instead,
// and a private answer has a "Post in channel" button that does the same
// afterwards. Either way only the developer who ran it can turn the pages.

import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder, StringSelectMenuBuilder } from "discord.js";
import { randomBytes } from "node:crypto";

import { applyRepair, describeOperation, isSafe } from "../audit/repairs.js";
import { auditHtml } from "../audit/htmlReport.js";
import { auditMarkdown, auditPages, auditSections, reportFileName } from "../audit/report.js";
import { auditServer } from "../audit/serverAudit.js";
import { collectSnapshot } from "../audit/snapshot.js";
import { result, Status } from "../logs/actionLog.js";

export const COMMAND_NAME = "serveraudit";
export const PREFIX = "saudit:";
// How long the page buttons of one audit keep working, and how many audits are kept.
const SESSION_MS = 30 * 60 * 1000;
const MAX_SESSIONS = 20;
const DISCORD_ID = /^\d{17,20}$/;

const REFUSED = "This command is only for Rabble's developers.";
const EXPIRED = "This audit has expired. Run /serveraudit again.";
const NOT_YOURS = "Only the developer who ran this audit can use its buttons.";
const NOT_ADMIN = "Fixes can only be applied in a server where you are an Administrator or the owner. You can still read the audit and fix things by hand.";
const SHARE = "share";
const SECTION = "section";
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
  );
}

// One "Fix N" button per fixable finding on the page, five to a row.
export function fixButtons(sessionId, numbers, fixed = new Set()) {
  const rows = [];
  for (let start = 0; start < numbers.length && rows.length < 3; start += 5) {
    rows.push(
      new ActionRowBuilder().addComponents(
        numbers.slice(start, start + 5).map((number) =>
          new ButtonBuilder()
            .setCustomId(`${PREFIX}${sessionId}:fix:${number}`)
            .setLabel(fixed.has(number) ? `Fixed ${number}` : `Fix ${number}`)
            .setStyle(ButtonStyle.Success)
            .setDisabled(fixed.has(number)),
        ),
      ),
    );
  }
  return rows;
}

// Options:
//   developers     { isDeveloper(userId) } (dashboard/developer.js createDeveloperCheck)
//   guildSettings, memberLoader (guilds/memberCache.js), logger
//   collect, repair, now   for tests
export function createServerAuditCommand({ developers, guildSettings, memberLoader, logger, collect = collectSnapshot, repair = applyRepair, now = Date.now }) {
  // session id -> { userId, isPublic, expiresAt, audit }, where `audit` is shared
  // by a private answer and its public copy:
  //   { guildId, pages, sections, reports: [{ text, name }], findings, label, fixed: Set, undo: Map }
  const sessions = new Map();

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

  // The page's embed with its controls: page buttons, sharing, the section
  // menu, and a Fix button per fixable finding.
  function view(sessionId, session, page) {
    const { pages, sections, fixed } = session.audit;
    return {
      embeds: [pages[page].embed],
      components: [pageButtons(sessionId, page, pages.length, { share: !session.isPublic }), sectionMenu(sessionId, sections, pages[page].section), ...fixButtons(sessionId, pages[page].fixable, fixed)],
    };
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
    const snapshot = await collect(guild, { guildSettings, memberLoader });
    const audit = auditServer(snapshot);
    const roleNames = new Map(snapshot.roles.map((role) => [role.id, role.id === guild.id ? "@everyone" : `@${role.name}`]));
    const channelNames = new Map(snapshot.channels.map((channel) => [channel.id, `#${channel.name}`]));
    const pages = auditPages(audit, guild, snapshot);
    const session = {
      guildId: guild.id,
      pages,
      sections: auditSections(pages).map((section) => ({ ...section, findings: audit.findings.filter((finding) => finding.area === section.label).length })),
      reports: [
        { text: auditHtml(audit, guild, { takenAt: snapshot.takenAt, snapshot }), name: reportFileName(guild, snapshot.takenAt, "html") },
        { text: auditMarkdown(audit, guild, { takenAt: snapshot.takenAt, snapshot }), name: reportFileName(guild, snapshot.takenAt) },
      ],
      findings: audit.findings,
      label: { role: (id) => roleNames.get(id) ?? `role ${id}`, channel: (id) => channelNames.get(id) ?? `channel ${id}` },
      fixed: new Set(),
      undo: new Map(),
    };
    const sessionId = remember(interaction.user.id, session, isPublic);
    await interaction.editReply({ ...view(sessionId, sessions.get(sessionId), 0), files: reportFiles(session.reports), allowedMentions: { parse: [] } });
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

  // Every button and menu of an audit. Only the person who ran it can use them.
  async function pressed(interaction) {
    const [sessionId, action, argument] = interaction.customId.slice(PREFIX.length).split(":");
    const session = sessions.get(sessionId);
    if (!session || session.expiresAt <= now()) {
      await interaction.reply({ content: EXPIRED, flags: MessageFlags.Ephemeral });
      return null;
    }
    if (session.userId !== interaction.user.id) {
      await interaction.reply({ content: NOT_YOURS, flags: MessageFlags.Ephemeral });
      return null;
    }
    if (action === SHARE) {
      return share(interaction, session);
    }
    if (action === "cancel") {
      await interaction.update({ content: "Cancelled. Nothing was changed.", components: [] });
      return null;
    }
    if (action === "fix" || action === "apply" || action === "undo") {
      const number = Number(argument);
      const finding = session.audit.findings[number - 1];
      if (!Number.isInteger(number) || !finding || !(finding.repair?.length > 0)) {
        await interaction.reply({ content: EXPIRED, flags: MessageFlags.Ephemeral });
        return null;
      }
      return action === "fix" ? preview(interaction, sessionId, session, number, finding) : change(interaction, sessionId, session, number, finding, action === "undo");
    }
    const page = action === SECTION ? (session.audit.sections.find((section) => section.key === interaction.values?.[0])?.first ?? -1) : Number(action);
    if (!Number.isInteger(page) || page < 0 || page >= session.audit.pages.length) {
      await interaction.reply({ content: EXPIRED, flags: MessageFlags.Ephemeral });
      return null;
    }
    // The report files stay attached: only the embed and buttons are replaced.
    await interaction.update(view(sessionId, session, page));
    return null;
  }

  // Posts a private audit in the channel: the same pages and file, as a new
  // message with its own buttons.
  async function share(interaction, session) {
    const publicId = remember(session.userId, session.audit, true);
    await interaction.reply({ ...view(publicId, sessions.get(publicId), 0), files: reportFiles(session.audit.reports), allowedMentions: { parse: [] } });
    return result(Status.SUCCESS);
  }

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
    await interaction.reply({
      content,
      components: [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`${PREFIX}${sessionId}:apply:${number}`).setLabel("Apply fix").setStyle(safe ? ButtonStyle.Success : ButtonStyle.Danger),
          new ButtonBuilder().setCustomId(`${PREFIX}${sessionId}:cancel`).setLabel("Cancel").setStyle(ButtonStyle.Secondary),
        ),
      ],
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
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

  // Applies a fix, or undoes one.
  async function change(interaction, sessionId, session, number, finding, undoing) {
    const { audit } = session;
    const operations = undoing ? audit.undo.get(number) : finding.repair;
    if (!operations || operations.length === 0 || (!undoing && audit.fixed.has(number))) {
      await interaction.update({ content: undoing ? "There is nothing left to undo." : "This fix was already applied.", components: [] });
      return null;
    }
    const guild = await serverToFix(interaction, audit.guildId);
    if (!guild) {
      await interaction.update({ content: NOT_ADMIN, components: [] });
      return result(Status.REFUSED, "notAdministrator");
    }
    // Many changes can take a while under Discord's rate limits.
    await interaction.deferUpdate();
    const who = `${interaction.user.username ?? "developer"} (${interaction.user.id})`;
    const outcome = await repair(guild, operations, { reason: `Server audit ${undoing ? "undo" : "fix"} by ${who}: ${finding.title}`.slice(0, 500) });
    if (undoing) {
      audit.undo.delete(number);
      audit.fixed.delete(number);
    } else {
      audit.undo.set(number, outcome.undo);
      if (outcome.failed.length === 0) {
        audit.fixed.add(number);
      }
    }
    logger?.info(undoing ? "A developer undid a server audit fix" : "A developer applied a server audit fix", {
      userId: interaction.user.id,
      guildId: guild.id,
      finding: finding.id,
      done: outcome.done,
      unchanged: outcome.unchanged,
      failed: outcome.failed.length,
    });
    const content = [
      `**${undoing ? "Undid fix" : "Fix"} ${number}: ${finding.title}**`,
      `${outcome.done} changed, ${outcome.unchanged} already fine, ${outcome.failed.length} failed.`,
      ...outcome.failed.slice(0, 5).map((failure) => `• ${describeOperation(failure.op, audit.label)}: ${failure.error}`),
      outcome.failed.length > 5 ? `• and ${outcome.failed.length - 5} more failures` : null,
      outcome.failed.length > 0 ? "Failures usually mean Rabble's role is below the role it has to change, or it lacks Manage Roles or Manage Channels there." : null,
      undoing ? null : "Run /serveraudit again to see the new score.",
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 2000);
    const canUndo = !undoing && outcome.undo.length > 0;
    await interaction.editReply({
      content,
      components: canUndo ? [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`${PREFIX}${sessionId}:undo:${number}`).setLabel("Undo").setStyle(ButtonStyle.Secondary))] : [],
      allowedMentions: { parse: [] },
    });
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
