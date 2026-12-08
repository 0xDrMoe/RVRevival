// How /serveraudit shows an audit (audit/serverAudit.js): embeds split into
// sections (an overview, one per area, the permissions one by one, and what
// passed), a few findings per page, and the whole thing as files: Markdown
// here, HTML in htmlReport.js. English only: the command is for Rabble's developers.

import { EmbedBuilder } from "discord.js";
import { inventoryMarkdown } from "./inventory.js";
import { nodeMatrix } from "./nodeMatrix.js";
import { TIER_LABEL, TIERS } from "./permissionNodes.js";
import { Area, SEVERITIES, SEVERITY_WEIGHT } from "./serverAudit.js";

export const MARK = { critical: "🟥", high: "🟧", medium: "🟨", low: "🟦", info: "⬜" };
export const LABEL = { critical: "Critical", high: "High", medium: "Medium", low: "Low", info: "Info" };
const COLOR = { critical: 0xed4245, high: 0xf97316, medium: 0xf59e0b, low: 0x5865f2, info: 0x57f287 };
// Room under Discord's 4096-character embed description.
const PAGE_CHARS = 3600;
const ITEMS_PER_FINDING = 6;
const FIX_FIRST = 5;
const HOLDERS_SHOWN = 4;
const TIER_NOTE = { critical: "can take the server over or empty it", staff: "only staff should hold these", sensitive: "fine for trusted members, a nuisance or a leak for everyone", everyday: "what ordinary members normally have" };

// The sections of the answer, in menu order. Areas are added between
// "overview" and "permissions" under their own names.
export const Section = { OVERVIEW: "overview", PERMISSIONS: "permissions", PASSED: "passed" };
const SECTION_LABEL = { [Section.OVERVIEW]: "Overview", [Section.PERMISSIONS]: "Permissions, one by one", [Section.PASSED]: "Checked and fine" };
const AREA_EMOJI = { [Area.ROLES]: "🎭", [Area.CHANNELS]: "📁", [Area.SAFETY]: "🛡️", [Area.MEMBERS]: "👥", [Area.ACCESS]: "🔗", [Area.RABBLE]: "🦋" };
const areaKey = (area) => `area${Object.values(Area).indexOf(area)}`;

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
    `*${LABEL[finding.severity]}${SEVERITY_WEIGHT[finding.severity] > 0 ? ` · costs ${SEVERITY_WEIGHT[finding.severity]} points` : " · no points lost"}*`,
    finding.detail,
    finding.items.length > 0 ? `**Where (${finding.items.length})**` : null,
    ...shown,
    rest > 0 ? `• and ${rest} more in the report files` : null,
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

// How many Fix buttons fit under one page (3 rows of 5, under the page
// buttons and the section menu).
export const FIXES_PER_PAGE = 15;

const counted = (findings) => SEVERITIES.map((severity) => [severity, findings.filter((finding) => finding.severity === severity).length]).filter(([, count]) => count > 0);

// One line per permission: who holds it, and how many channel entries touch it.
function permissionBlocks(snapshot) {
  const matrix = nodeMatrix(snapshot);
  const blocks = [
    `Every permission Discord has, with who holds it server-wide. ⚠️ marks one every member has that members don't normally need. The .html file adds every role and every channel, one permission at a time.${matrix.adminRoles.length > 0 ? `\n**Administrator roles hold all of them:** ${matrix.adminRoles.map((role) => `@${role.name}`.replace(/[`*_~|\\]/g, "")).join(", ")}` : ""}`.slice(0, 1500),
  ];
  for (const tier of TIERS) {
    const rows = matrix.nodes.filter((entry) => entry.node.tier === tier);
    blocks.push(`\n**${TIER_LABEL[tier]}** · ${TIER_NOTE[tier]}`);
    for (const entry of rows) {
      const names = entry.summary.split(", ");
      const holders = entry.roles.length === 0 && !entry.everyone ? (entry.node.name === "Administrator" ? "the owner only" : "admins only") : entry.everyone || names.length <= HOLDERS_SHOWN ? entry.summary : `${names.slice(0, HOLDERS_SHOWN).join(", ")} and ${names.length - HOLDERS_SHOWN} more`;
      const inChannels = [entry.allows.length > 0 ? `${entry.allows.length} allow` : null, entry.denies.length > 0 ? `${entry.denies.length} deny` : null].filter(Boolean).join(", ");
      blocks.push(`${entry.warn ? "⚠️ " : ""}**${entry.node.label}:** ${holders}${inChannels ? ` · channel entries: ${inChannels}` : ""}`.slice(0, 600));
    }
  }
  return blocks;
}

// Lines packed into page texts within `PAGE_CHARS`, never split.
function packLines(lines) {
  const pages = [];
  let current = [];
  let length = 0;
  for (const line of lines) {
    if (current.length > 0 && length + line.length + 1 > PAGE_CHARS) {
      pages.push(current.join("\n"));
      current = [];
      length = 0;
    }
    current.push(line);
    length += line.length + 1;
  }
  if (current.length > 0) {
    pages.push(current.join("\n"));
  }
  return pages;
}

// The audit as pages, in sections: an overview, one section per area that has
// findings (worst first inside each), the permissions one by one (needs
// `snapshot`), and what passed.
// [{ embed (plain JSON), fixable: [finding number, ...], section, sectionLabel }]
export function auditPages(audit, guild, snapshot = null) {
  const color = COLOR[worst(audit)];
  const { facts } = audit;
  const real = audit.findings.filter((finding) => finding.severity !== "info");
  const fixes = audit.findings.filter((finding) => finding.repair?.length > 0).length;
  const numberOf = new Map(audit.findings.map((finding, index) => [finding, index + 1]));
  const name = guild.name;
  const page = (section, sectionLabel, title, description, fixable = []) => ({ section, sectionLabel, fixable, embed: new EmbedBuilder().setColor(color).setTitle(title.slice(0, 256)).setDescription(description) });

  const summary = page(
    Section.OVERVIEW,
    SECTION_LABEL[Section.OVERVIEW],
    `Server audit: ${name}`,
    [
      `**Score ${audit.score}/100 (grade ${audit.grade})**  ${scoreBar(audit.score)}`,
      SEVERITIES.map((severity) => `${MARK[severity]} ${LABEL[severity]} ${audit.counts[severity]}`).join("  "),
      "",
      real.length === 0 ? "No weak spots found." : `**Fix first**\n${real.slice(0, FIX_FIRST).map((finding) => `${MARK[finding.severity]} ${numberOf.get(finding)}. ${finding.title}`).join("\n")}`,
    ].join("\n"),
  );
  summary.embed.addFields(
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
          const parts = counted(audit.findings.filter((finding) => finding.area === area));
          return `${AREA_EMOJI[area]} **${area}:** ${parts.length > 0 ? parts.map(([severity, count]) => `${count} ${LABEL[severity].toLowerCase()}`).join(", ") : "nothing found"}`;
        })
        .join("\n")
        .slice(0, 1024),
    },
    {
      name: "How to read this",
      value: [
        "• **The menu below** jumps between sections: one per area, then every permission one by one, then what passed.",
        fixes > 0 ? `• **🔧** marks a finding with a Fix button (${fixes} here). A fix is previewed first and changes nothing until you confirm.` : null,
        "• **The .html file** is the full report: every permission, every role and every channel's entries, one permission at a time. Open it in a browser. The .md file is the same as plain text.",
        facts.membersKnown ? null : "• The member list couldn't be loaded, so member counts per role were skipped.",
      ]
        .filter(Boolean)
        .join("\n"),
    },
    {
      name: "Checked and fine",
      value: `${audit.passes.length} checks passed.`,
    },
  );

  const all = [summary];
  for (const area of Object.values(Area)) {
    const findings = audit.findings.filter((finding) => finding.area === area);
    if (findings.length === 0) {
      continue;
    }
    const blocks = findings.map((finding) => findingBlock(finding, numberOf.get(finding)));
    const fixable = (index) => findings[index].repair?.length > 0;
    const head = `${findings.length} ${findings.length === 1 ? "finding" : "findings"}: ${counted(findings).map(([severity, count]) => `${MARK[severity]} ${count} ${LABEL[severity].toLowerCase()}`).join("  ")}`;
    const groups = pageGroups(blocks, PAGE_CHARS - head.length - 2, { counted: fixable, perPage: FIXES_PER_PAGE });
    groups.forEach((group, index) => {
      all.push(
        page(
          areaKey(area),
          area,
          `${AREA_EMOJI[area]} ${area}${groups.length > 1 ? ` (${index + 1} of ${groups.length})` : ""}: ${name}`,
          `${head}\n\n${group.map((entry) => blocks[entry]).join("\n\n")}`,
          group.filter(fixable).map((entry) => numberOf.get(findings[entry])),
        ),
      );
    });
  }
  if (snapshot) {
    const texts = packLines(permissionBlocks(snapshot));
    texts.forEach((text, index) => all.push(page(Section.PERMISSIONS, SECTION_LABEL[Section.PERMISSIONS], `🔑 Permissions, one by one${texts.length > 1 ? ` (${index + 1} of ${texts.length})` : ""}: ${name}`, text)));
  }
  if (audit.passes.length > 0) {
    const texts = packLines(audit.passes.map((line) => `✅ ${line}`.slice(0, 1000)));
    texts.forEach((text, index) => all.push(page(Section.PASSED, SECTION_LABEL[Section.PASSED], `✅ Checked and fine${texts.length > 1 ? ` (${index + 1} of ${texts.length})` : ""}: ${name}`, text)));
  }
  return all.map((entry, index) => ({
    embed: entry.embed.setFooter({ text: `Page ${index + 1} of ${all.length} · ${entry.sectionLabel} · ${fixes > 0 ? "🔧 = has a Fix button. Nothing changes until you press one and confirm" : "Nothing was changed"}`.slice(0, 2048) }).toJSON(),
    fixable: entry.fixable,
    section: entry.section,
    sectionLabel: entry.sectionLabel,
  }));
}

// The sections of `pages`, for the menu: [{ key, label, first (page index), pages }]
export function auditSections(pages) {
  const sections = [];
  pages.forEach((page, index) => {
    const last = sections.at(-1);
    if (last?.key === page.section) {
      last.pages += 1;
    } else {
      sections.push({ key: page.section, label: page.sectionLabel, first: index, pages: 1 });
    }
  });
  return sections;
}

export const auditEmbeds = (audit, guild, snapshot = null) => auditPages(audit, guild, snapshot).map((page) => page.embed);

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
export function reportFileName(guild, takenAt = Date.now(), extension = "md") {
  const slug = String(guild.name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `audit-${slug || guild.id}-${day(takenAt)}.${extension}`;
}
