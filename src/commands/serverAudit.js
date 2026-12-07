// /serveraudit: a full, read-only audit of a server's roles, permissions,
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
// The answer is private: embeds with page buttons, plus the whole report as a
// Markdown file. Nothing is changed in the server or in Rabble's settings.

import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, InteractionContextType, MessageFlags, SlashCommandBuilder } from "discord.js";
import { randomBytes } from "node:crypto";
import { auditEmbeds, auditMarkdown, reportFileName } from "../audit/report.js";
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

export function buildServerAuditCommandData() {
  return new SlashCommandBuilder()
    .setName(COMMAND_NAME)
    .setDescription("Developers only: audit a server's roles, permissions and setup (read-only)")
    .setContexts(InteractionContextType.Guild)
    // Hidden from non-admins by default (developerCommands.js opens the list where a
    // developer isn't an admin); the bot checks for a developer itself.
    .setDefaultMemberPermissions(0n)
    .addStringOption((option) => option.setName("server").setDescription("Another server Rabble is in, by ID (default: this one)").setAutocomplete(true))
    .toJSON();
}

export function pageButtons(sessionId, page, pages) {
  const button = (target, label, disabled) =>
    new ButtonBuilder().setCustomId(`${PREFIX}${sessionId}:${target}`).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(disabled);
  return new ActionRowBuilder().addComponents(
    button(page - 1, "Previous", page <= 0),
    new ButtonBuilder().setCustomId(`${PREFIX}${sessionId}:here`).setLabel(`${page + 1} / ${pages}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
    button(page + 1, "Next", page >= pages - 1),
  );
}

// Options:
//   developers     { isDeveloper(userId) } (dashboard/developer.js createDeveloperCheck)
//   guildSettings, memberLoader (guilds/memberCache.js), logger
//   collect, now   for tests
export function createServerAuditCommand({ developers, guildSettings, memberLoader, logger, collect = collectSnapshot, now = Date.now }) {
  // session id -> { userId, embeds, expiresAt }
  const sessions = new Map();

  function remember(userId, embeds) {
    for (const [id, session] of sessions) {
      if (session.expiresAt <= now()) {
        sessions.delete(id);
      }
    }
    while (sessions.size >= MAX_SESSIONS) {
      sessions.delete(sessions.keys().next().value);
    }
    const id = randomBytes(6).toString("hex");
    sessions.set(id, { userId, embeds, expiresAt: now() + SESSION_MS });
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

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const snapshot = await collect(guild, { guildSettings, memberLoader });
    const audit = auditServer(snapshot);
    const embeds = auditEmbeds(audit, guild);
    const sessionId = remember(interaction.user.id, embeds);
    const report = new AttachmentBuilder(Buffer.from(auditMarkdown(audit, guild, { takenAt: snapshot.takenAt }), "utf8"), { name: reportFileName(guild, snapshot.takenAt) });
    await interaction.editReply({
      embeds: [embeds[0]],
      components: embeds.length > 1 ? [pageButtons(sessionId, 0, embeds.length)] : [],
      files: [report],
      allowedMentions: { parse: [] },
    });
    logger?.info("A developer ran a server audit", { userId: interaction.user.id, guildId: guild.id, score: audit.score, findings: audit.findings.length });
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

  // Previous and Next. Only the person who ran the audit can turn its pages.
  async function turnPage(interaction) {
    const [sessionId, target] = interaction.customId.slice(PREFIX.length).split(":");
    const session = sessions.get(sessionId);
    const page = Number(target);
    if (!session || session.expiresAt <= now() || session.userId !== interaction.user.id || !Number.isInteger(page) || page < 0 || page >= session.embeds.length) {
      await interaction.reply({ content: EXPIRED, flags: MessageFlags.Ephemeral });
      return null;
    }
    // The report file stays attached: only the embed and buttons are replaced.
    await interaction.update({ embeds: [session.embeds[page]], components: [pageButtons(sessionId, page, session.embeds.length)] });
    return null;
  }

  return {
    name: COMMAND_NAME,
    data: buildServerAuditCommandData(),
    // Left out of the global registration, the dashboard's command list and
    // each server's command rules (permissions/commandRules.js).
    devOnly: true,
    execute,
    autocomplete,
    componentPrefixes: { [PREFIX]: { label: "Server audit page", handle: turnPage } },
  };
}
