// How /serveraudit shows an audit (audit/serverAudit.js): embeds, a few
// findings per page, and the whole thing as a Markdown file. English only:
// the command is for Rabble's developers.

import { EmbedBuilder } from "discord.js";
import { inventoryMarkdown } from "./inventory.js";
import { Area, SEVERITIES, SEVERITY_WEIGHT } from "./serverAudit.js";

const MARK = { critical: "🟥", high: "🟧", medium: "🟨", low: "🟦", info: "⬜" };
const LABEL = { critical: "Critical", high: "High", medium: "Medium", low: "Low", info: "Info" };
const COLOR = { critical: 0xed4245, high: 0xf97316, medium: 0xf59e0b, low: 0x5865f2, info: 0x57f287 };
// Room under Discord's 4096-character embed description.
const PAGE_CHARS = 3600;
const ITEMS_PER_FINDING = 6;
const FIX_FIRST = 5;

const worst = (audit) => SEVERITIES.find((severity) => audit.counts[severity] > 0) ?? "info";
const known = (value) => (value === null || value === undefined ? "not read" : String(value));

function scoreBar(score) {
  const filled = Math.round(score / 10);
  return `${"▰".repeat(filled)}${"▱".repeat(10 - filled)}`;
}

// One finding as embed text. The file has every item; the embed the first few.
// `number` is its place in the audit (the Fix buttons use it); 🔧 marks one
// that can be fixed with a button.
export function findingBlock(finding, number = null) {
  const shown = finding.items.slice(0, ITEMS_PER_FINDING).map((item) => `• ${item}`);
  const rest = finding.items.length - shown.length;
  return [
    `${MARK[finding.severity]} **${number === null ? "" : `${number}. `}${finding.title}**${finding.repair?.length > 0 ? " 🔧" : ""}`,
    finding.detail,
    ...shown,
    rest > 0 ? `• and ${rest} more in the report file` : null,
    `**Fix:** ${finding.fix}`,
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, PAGE_CHARS);
}

// Blocks packed into pages, never split: [[index, ...], ...] into `blocks`.
// A page also ends after `perPage` blocks marked in `counted` (Fix buttons fit 20).
export function pageGroups(blocks, limit = PAGE_CHARS, { counted = null, perPage = Infinity } = {}) {
  const pages = [];
  let current = [];
  let length = 0;
  let marked = 0;
  blocks.forEach((block, index) => {
    const isCounted = counted ? counted(index) : false;
    if (current.length > 0 && (length + block.length + 2 > limit || (isCounted && marked >= perPage))) {
      pages.push(current);
      current = [];
      length = 0;
      marked = 0;
    }
    current.push(index);
    length += block.length + 2;
    marked += isCounted ? 1 : 0;
  });
  if (current.length > 0) {
    pages.push(current);
  }
  return pages;
}

export const paginate = (blocks, limit = PAGE_CHARS) => pageGroups(blocks, limit).map((group) => group.map((index) => blocks[index]).join("\n\n"));

// How many Fix buttons fit under one page (4 rows of 5; the first row turns pages).
export const FIXES_PER_PAGE = 20;

// The audit as pages: a summary, then the findings, worst first.
// [{ embed (plain JSON), fixable: [finding number, ...] }]
export function auditPages(audit, guild) {
  const color = COLOR[worst(audit)];
  const { facts } = audit;
  const real = audit.findings.filter((finding) => finding.severity !== "info");
  const summary = new EmbedBuilder()
    .setColor(color)
    .setTitle(`Server audit: ${guild.name}`.slice(0, 256))
    .setDescription(
      [
        `**Score ${audit.score}/100 (grade ${audit.grade})**  ${scoreBar(audit.score)}`,
        SEVERITIES.map((severity) => `${MARK[severity]} ${LABEL[severity]} ${audit.counts[severity]}`).join("  "),
        "",
        real.length === 0 ? "No weak spots found." : `**Fix first**\n${real.slice(0, FIX_FIRST).map((finding, index) => `${index + 1}. ${finding.title}`).join("\n")}`,
      ].join("\n"),
    )
    .addFields(
      {
        name: "Server",
        value: [`Members: ${facts.members}`, `Roles: ${facts.roles}`, `Channels: ${facts.channels}`, `Bots: ${known(facts.bots)}`].join("\n"),
        inline: true,
      },
      {
        name: "Access",
        value: [`Administrator roles: ${facts.adminRoles}`, `Admins besides owner: ${known(facts.admins)}`, `Webhooks: ${known(facts.webhooks)}`, `Invites: ${known(facts.invites)}`].join("\n"),
        inline: true,
      },
      {
        name: "By area",
        value: Object.values(Area)
          .map((area) => {
            const found = audit.findings.filter((finding) => finding.area === area);
            const parts = SEVERITIES.map((severity) => [severity, found.filter((finding) => finding.severity === severity).length]).filter(([, count]) => count > 0);
            return `**${area}:** ${parts.length > 0 ? parts.map(([severity, count]) => `${count} ${LABEL[severity].toLowerCase()}`).join(", ") : "nothing found"}`;
          })
          .join("\n")
          .slice(0, 1024),
      },
      {
        name: "Checked and fine",
        value: `${audit.passes.length} checks passed. The report file lists them, with every role, channel, staff member, bot, invite and webhook.${facts.membersKnown ? "" : "\nThe member list couldn't be loaded, so member counts per role were skipped."}`,
      },
    );
  const blocks = audit.findings.map((finding, index) => findingBlock(finding, index + 1));
  const fixable = (index) => audit.findings[index].repair?.length > 0;
  const pages = pageGroups(blocks, PAGE_CHARS, { counted: fixable, perPage: FIXES_PER_PAGE }).map((group) => ({
    embed: new EmbedBuilder().setColor(color).setTitle(`Findings: ${guild.name}`.slice(0, 256)).setDescription(group.map((index) => blocks[index]).join("\n\n")),
    fixable: group.filter(fixable).map((index) => index + 1),
  }));
  const fixes = audit.findings.filter((finding) => finding.repair?.length > 0).length;
  const all = [{ embed: summary, fixable: [] }, ...pages];
  return all.map((page, index) => ({
    embed: page.embed.setFooter({ text: `Page ${index + 1} of ${all.length} · ${fixes > 0 ? "🔧 = has a Fix button. Nothing changes until you press one and confirm" : "Nothing was changed"}` }).toJSON(),
    fixable: page.fixable,
  }));
}

export const auditEmbeds = (audit, guild) => auditPages(audit, guild).map((page) => page.embed);

const day = (time) => new Date(time).toISOString().slice(0, 10);

// The whole audit as Markdown, every item included.
// With `snapshot`, the inventory (inventory.js) follows the findings.
export function auditMarkdown(audit, guild, { takenAt = Date.now(), snapshot = null } = {}) {
  const lines = [
    `# Server audit: ${guild.name}`,
    "",
    `Server ID ${guild.id} · ${new Date(takenAt).toISOString().replace("T", " ").slice(0, 16)} UTC · the audit itself changes nothing`,
    "",
    `## Score: ${audit.score}/100 (grade ${audit.grade})`,
    "",
    "| Severity | Findings | Points each |",
    "| --- | --- | --- |",
    ...SEVERITIES.map((severity) => `| ${LABEL[severity]} | ${audit.counts[severity]} | ${SEVERITY_WEIGHT[severity]} |`),
    "",
    `Members ${audit.facts.members} · roles ${audit.facts.roles} · channels ${audit.facts.channels} · bots ${known(audit.facts.bots)} · Administrator roles ${audit.facts.adminRoles} · admins besides the owner ${known(audit.facts.admins)} · webhooks ${known(audit.facts.webhooks)} · invites ${known(audit.facts.invites)}`,
    "",
  ];
  if (!audit.facts.membersKnown) {
    lines.push("The member list couldn't be loaded, so checks that count the members of a role were skipped.", "");
  }
  for (const area of Object.values(Area)) {
    const findings = audit.findings.filter((finding) => finding.area === area);
    if (findings.length === 0) {
      continue;
    }
    lines.push(`## ${area}`, "");
    for (const finding of findings) {
      lines.push(`### [${LABEL[finding.severity]}] ${finding.title}`, "", `\`${finding.id}\` · ${SEVERITY_WEIGHT[finding.severity]} points${finding.repair?.length > 0 ? " · has a Fix button" : ""}`, "", finding.detail, "", ...finding.items.map((item) => `- ${item}`), finding.items.length > 0 ? "" : null, `**Fix:** ${finding.fix}`, "");
    }
  }
  lines.push("## Checked and fine", "", ...(audit.passes.length > 0 ? audit.passes.map((line) => `- ${line}`) : ["Nothing passed cleanly."]), "");
  if (snapshot) {
    lines.push("---", "", ...inventoryMarkdown(snapshot));
  }
  return lines.filter((line) => line !== null).join("\n");
}

// "audit-my-server-2026-12-07.md"
export function reportFileName(guild, takenAt = Date.now()) {
  const slug = String(guild.name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `audit-${slug || guild.id}-${day(takenAt)}.md`;
}
