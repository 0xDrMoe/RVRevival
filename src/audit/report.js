// How /serveraudit shows an audit (audit/serverAudit.js): cards (messages/cards.js)
// split into sections (an overview, one per area, the permissions one by one,
// and what passed), with every finding in its own fold and its Fix button
// beside it, and the whole thing as files: Markdown here, HTML in
// htmlReport.js. English only: the command is for Rabble's developers.

import { beside, block, divider, fold, folds, MAX_FOLDS } from "../messages/cards.js";
import { inventoryMarkdown } from "./inventory.js";
import { ago } from "./joinChecks.js";
import { answerText } from "./management.js";
import { nodeMatrix } from "./nodeMatrix.js";
import { TIER_LABEL, TIERS } from "./permissionNodes.js";
import { isSafe } from "./repairs.js";
import { Area, SEVERITIES, SEVERITY_WEIGHT } from "./serverAudit.js";

export const MARK = { critical: "🟥", high: "🟧", medium: "🟨", low: "🟦", info: "⬜" };
export const LABEL = { critical: "Critical", high: "High", medium: "Medium", low: "Low", info: "Info" };
const COLOR = { critical: 0xed4245, high: 0xf97316, medium: 0xf59e0b, low: 0x5865f2, info: 0x57f287 };
// Discord allows one message 4,000 characters of text and 40 parts. The
// command puts up to 10 parts of buttons and menus under a page and the card
// is one itself, so a page keeps to these.
export const PAGE_TEXT = 3600;
export const PAGE_PARTS = 26;
const ITEMS_PER_FINDING = 6;
const FIX_FIRST = 5;
const HOLDERS_SHOWN = 4;
// How many findings one "since the last audit" list names.
const CHANGES_SHOWN = 12;
const TIER_NOTE = { critical: "can take the server over or empty it", staff: "only staff should hold these", sensitive: "fine for trusted members, a nuisance or a leak for everyone", everyday: "what ordinary members normally have" };
// Findings this bad are unfolded from the start.
const OPEN_FROM_START = new Set(["critical", "high"]);

// The sections of the answer, in menu order. Areas are added between
// "questions" and "permissions" under their own names.
export const Section = { OVERVIEW: "overview", QUESTIONS: "questions", PERMISSIONS: "permissions", PASSED: "passed" };
const SECTION_LABEL = { [Section.OVERVIEW]: "Overview", [Section.QUESTIONS]: "How the server is run", [Section.PERMISSIONS]: "Permissions, one by one", [Section.PASSED]: "Checked and fine" };
// How many of a question's choices its fold lists.
const CHOICES_SHOWN = 12;
const AREA_EMOJI = { [Area.ROLES]: "🎭", [Area.CHANNELS]: "📁", [Area.SAFETY]: "🛡️", [Area.MEMBERS]: "👥", [Area.ACCESS]: "🔗", [Area.RABBLE]: "🦋" };
const areaKey = (area) => `area${Object.values(Area).indexOf(area)}`;

const worst = (audit) => SEVERITIES.find((severity) => audit.counts[severity] > 0) ?? "info";
const known = (value) => (value === null || value === undefined ? "not read" : String(value));
const count = (number, one, many = `${one}s`) => `${number} ${number === 1 ? one : many}`;
const fixable = (finding) => finding.repair?.length > 0;
const cost = (finding) => (SEVERITY_WEIGHT[finding.severity] > 0 ? `costs ${count(SEVERITY_WEIGHT[finding.severity], "point")}` : "no points lost");

// The colour of the card's stripe: that of the worst finding.
export const auditColor = (audit) => COLOR[worst(audit)];

function scoreBar(score) {
  const filled = Math.round(score / 10);
  return `${"▰".repeat(filled)}${"▱".repeat(10 - filled)}`;
}

// What a finding's fold holds: what is wrong, where, and how to fix it. The
// files have every place; the card the first few, and fewer still when the
// lines are long.
export function findingBody(finding, limit = 1800) {
  for (let shown = Math.min(ITEMS_PER_FINDING, finding.items.length); shown >= 0; shown -= 1) {
    const rest = finding.items.length - shown;
    const text = [
      finding.detail,
      finding.items.length > 0 ? `**Where (${finding.items.length})**` : null,
      ...finding.items.slice(0, shown).map((item) => `• ${item}`),
      rest > 0 ? `• ${shown > 0 ? "and " : ""}${rest} ${shown > 0 ? "more " : ""}in the report files` : null,
      `**Fix:** ${finding.fix}`,
    ]
      .filter(Boolean)
      .join("\n");
    if (text.length <= limit || shown === 0) {
      return text.slice(0, limit);
    }
  }
  return "";
}

// The heading of a finding's fold. `number` is its place in the audit, which
// the Fix buttons and the report files use too.
export const findingLabel = (finding, number) => `${number}. ${finding.title}`;
export const findingNote = (finding) => `${MARK[finding.severity]} ${LABEL[finding.severity]} · ${cost(finding)}${fixable(finding) ? " · 🔧 Fix button inside" : ""}`;

const counted = (findings) => SEVERITIES.map((severity) => [severity, findings.filter((finding) => finding.severity === severity).length]).filter(([, total]) => total > 0);
const pointsLost = (findings) => findings.reduce((sum, finding) => sum + (SEVERITY_WEIGHT[finding.severity] ?? 0), 0);

// Where a question stands, in a few words.
export const questionState = (question) => (!question.answered ? "❓ Not answered yet" : question.open ? "❓ Something is new since your answer" : "✅ Answered");

// What a question's fold holds: why the audit asks, the standing answer, and
// the choices as the form will show them.
export function questionBody(question) {
  const several = question.kind === "pick";
  const mark = (option) => (several ? (option.selected ? "☑" : "☐") : option.selected ? "◉" : "○");
  const lines = question.options.slice(0, CHOICES_SHOWN).map((option) => `${mark(option)} ${option.label}${option.description ? ` · ${option.description}` : ""}`);
  const rest = question.options.length - lines.length;
  return [
    question.detail,
    question.answered ? `**Your answer:** ${answerText(question)}` : `**Not answered yet.**${several && question.options.some((option) => option.selected) ? " The ticks below are the audit's own guess, ready for you to confirm or change." : " Until then the audit assumes nothing."}`,
    ...lines,
    rest > 0 ? `and ${rest} more in the form` : null,
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 1800);
}

// Lines packed into texts of at most `limit` characters, never split.
export function packLines(lines, limit = PAGE_TEXT) {
  const pages = [];
  let current = [];
  let length = 0;
  for (const line of lines) {
    if (current.length > 0 && length + line.length + 1 > limit) {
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

// A list for the overview: the first `shown` lines, then how many more there are.
const shortList = (lines, shown) => [...lines.slice(0, shown), lines.length > shown ? `and ${lines.length - shown} more in the report files` : null].filter(Boolean).join("\n");

// What changed since the audit before, as text lines (history.js compareAudits).
// Shared by the card, the Markdown file and the HTML page.
export function comparisonLines(comparison, audit, { now = Date.now(), numberOf = null } = {}) {
  if (!comparison) {
    return null;
  }
  const number = (finding) => (numberOf?.get(finding) ? `${numberOf.get(finding)}. ` : "");
  const places = (items) => count(items, "place");
  const moved = ({ finding, was }) =>
    `${MARK[finding.severity]} ${number(finding)}${finding.title}: ${was.severity !== finding.severity ? `was ${LABEL[was.severity] ?? was.severity}, now ${LABEL[finding.severity]}` : `${places(finding.items.length)}, was ${was.items}`}`;
  const { scoreChange } = comparison;
  const changes = [
    comparison.gone.length > 0 ? `${comparison.gone.length} fixed` : null,
    comparison.fresh.length > 0 ? `${comparison.fresh.length} new` : null,
    comparison.worse.length > 0 ? `${comparison.worse.length} worse` : null,
    comparison.better.length > 0 ? `${comparison.better.length} better` : null,
  ].filter(Boolean);
  return {
    when: ago(now, comparison.takenAt),
    score: scoreChange === 0 ? `Score ${audit.score}, as before` : `Score ${comparison.score} → ${audit.score}, ${scoreChange > 0 ? "up" : "down"} ${Math.abs(scoreChange)}`,
    summary: changes.length > 0 ? changes.join(" · ") : "nothing else changed",
    fresh: comparison.fresh.map((finding) => `${MARK[finding.severity]} ${number(finding)}${finding.title}`),
    gone: comparison.gone.map((finding) => `${MARK[finding.severity] ?? MARK.info} ${finding.title}`),
    worse: comparison.worse.map(moved),
    better: comparison.better.map(moved),
    note: comparison.sameCover ? null : "The two audits couldn't read the same things (the member list, or something Rabble wasn't allowed to see), so some of these differences come from that.",
  };
}

// One line per permission: who holds it, and how many channel entries touch
// it, by risk: [{ label, description, lines, open }], and the text above them.
function permissionTiers(snapshot) {
  const matrix = nodeMatrix(snapshot);
  const intro = `Every permission Discord has, with who holds it server-wide. ⚠️ marks one every member has that members don't normally need. The .html file adds every role and every channel, one permission at a time.${matrix.adminRoles.length > 0 ? `\n**Administrator roles hold all of them:** ${matrix.adminRoles.map((role) => `@${role.name}`.replace(/[`*_~|\\]/g, "")).join(", ")}` : ""}`.slice(0, 1500);
  const tiers = TIERS.map((tier) => ({
    label: TIER_LABEL[tier],
    description: TIER_NOTE[tier],
    open: tier === "critical" || tier === "staff",
    lines: matrix.nodes
      .filter((entry) => entry.node.tier === tier)
      .map((entry) => {
        const names = entry.summary.split(", ");
        const holders = entry.roles.length === 0 && !entry.everyone ? (entry.node.name === "Administrator" ? "the owner only" : "admins only") : entry.everyone || names.length <= HOLDERS_SHOWN ? entry.summary : `${names.slice(0, HOLDERS_SHOWN).join(", ")} and ${names.length - HOLDERS_SHOWN} more`;
        const inChannels = [entry.allows.length > 0 ? `${entry.allows.length} allow` : null, entry.denies.length > 0 ? `${entry.denies.length} deny` : null].filter(Boolean).join(", ");
        return `${entry.warn ? "⚠️ " : ""}**${entry.node.label}:** ${holders}${inChannels ? ` · channel entries: ${inChannels}` : ""}`.slice(0, 600);
      }),
  }));
  return { intro, tiers: tiers.filter((tier) => tier.lines.length > 0) };
}

// Folds packed into pages by Discord's two limits, never splitting one:
// [[fold index, ...], ...]. `sizes` is [{ text, parts }] per fold; every page
// starts with `used` already taken by its heading and small print.
export function packFolds(sizes, used = { text: 0, parts: 0 }, limits = { text: PAGE_TEXT, parts: PAGE_PARTS }) {
  const pages = [];
  let current = [];
  let text = used.text;
  let parts = used.parts;
  sizes.forEach((size, index) => {
    // Every tenth fold starts another folding section, which is a part too.
    const holder = current.length % MAX_FOLDS === 0 ? 1 : 0;
    if (current.length > 0 && (text + size.text > limits.text || parts + size.parts + holder > limits.parts)) {
      pages.push(current);
      current = [];
      text = used.text;
      parts = used.parts;
    }
    parts += size.parts + (current.length % MAX_FOLDS === 0 ? 1 : 0);
    text += size.text;
    current.push(index);
  });
  if (current.length > 0) {
    pages.push(current);
  }
  return pages;
}

// The audit as pages, in sections: an overview, one section per area that has
// findings (worst first inside each), the permissions one by one (needs
// `snapshot`), and what passed.
//
// [{ section, sectionLabel, fixable: [finding number, ...], parts({ fixButton }) }]
//
// parts() gives the page's card parts. `fixButton(number)` makes the button
// for a finding that can be fixed (the command knows the buttons' ids, and
// which fixes were already applied).
//
// Options: comparison (history.js compareAudits), trend (earlier scores,
// oldest first), now.
export function auditPages(audit, guild, snapshot = null, { comparison = null, trend = [], now = Date.now() } = {}) {
  const { facts } = audit;
  const real = audit.findings.filter((finding) => finding.severity !== "info");
  const withFix = audit.findings.filter(fixable);
  const safeFixes = withFix.filter((finding) => isSafe(finding.repair)).length;
  const numberOf = new Map(audit.findings.map((finding, index) => [finding, index + 1]));
  const name = guild.name;
  const all = [];
  const page = (section, sectionLabel, parts, numbers = []) => all.push({ section, sectionLabel, fixable: numbers, body: parts });

  // --- Overview ---------------------------------------------------------------------

  const changes = comparisonLines(comparison, audit, { now, numberOf });
  const scores = [...trend.slice(-5), audit.score];
  const since = changes
    ? [
        `**Since the last audit** (${changes.when})`,
        `${changes.score} · ${changes.summary}`,
        scores.length > 2 ? `Score over time: ${scores.map((score, index) => (index === scores.length - 1 ? `**${score}**` : String(score))).join(" · ")}` : null,
        changes.note ? `-# ${changes.note}` : null,
      ]
        .filter(Boolean)
        .join("\n")
    : "-# This is the first audit of this server on record. The next one will show what changed.";
  const questions = audit.questions ?? [];
  const judged = audit.judged ?? [];
  const waiting = questions.filter((question) => question.open).length;
  const asking =
    waiting > 0
      ? `❓ **${count(waiting, "question")}** about how this server is run ${waiting === 1 ? "is" : "are"} waiting for you. Your answers change how the findings are judged.`
      : questions.length > 0
        ? `🗣️ Judged by your answers to ${count(questions.length, "question")} about how this server is run.`
        : null;
  const areaLines = Object.values(Area).map((area) => {
    const findings = audit.findings.filter((finding) => finding.area === area);
    const parts = counted(findings);
    const lost = pointsLost(findings);
    return `${AREA_EMOJI[area]} **${area}:** ${parts.length > 0 ? `${lost > 0 ? `${count(lost, "point")} lost · ` : ""}${parts.map(([severity, total]) => `${total} ${LABEL[severity].toLowerCase()}`).join(", ")}` : "nothing found"}`;
  });
  // The folds under the overview, naming at most `shown` findings per list.
  const overviewFolds = (shown) =>
    [
      changes && changes.fresh.length > 0 ? { label: "🆕 New since the last audit", description: count(changes.fresh.length, "finding"), open: true, text: shortList(changes.fresh, shown) } : null,
      changes && changes.gone.length > 0 ? { label: "✅ Fixed since the last audit", description: count(changes.gone.length, "finding"), text: shortList(changes.gone, shown) } : null,
      changes && changes.worse.length + changes.better.length > 0
        ? {
            label: "↕️ Changed since the last audit",
            description: [changes.worse.length > 0 ? `${changes.worse.length} worse` : null, changes.better.length > 0 ? `${changes.better.length} better` : null].filter(Boolean).join(", "),
            text: shortList([...changes.worse.map((line) => `▲ ${line}`), ...changes.better.map((line) => `▼ ${line}`)], shown),
          }
        : null,
      judged.length > 0 ? { label: "🗣️ What your answers changed", description: count(judged.length, "change"), open: true, text: shortList(judged.map((line) => `• ${line}`), shown) } : null,
      { label: "📊 By area", description: "Where the points went", text: areaLines.join("\n") },
      {
        label: "🏠 The server at a glance",
        description: `${count(facts.members, "member")}, ${count(facts.roles, "role")}, ${count(facts.channels, "channel")}`,
        text: [
          `Members: ${facts.members} · Roles: ${facts.roles} · Channels: ${facts.channels} · Bots: ${known(facts.bots)}`,
          `Administrator roles: ${facts.adminRoles} · Admins besides the owner: ${known(facts.admins)}`,
          `Webhooks: ${known(facts.webhooks)} · Invites: ${known(facts.invites)}`,
          `${count(audit.passes.length, "check")} passed.`,
          facts.membersKnown
            ? null
            : facts.roleCountsKnown
              ? "The member list couldn't be loaded, so the staff roster and the checks on who left were skipped. Role sizes come from Discord's own counts."
              : "The member list couldn't be loaded, so member counts per role, the staff roster and the checks on who left were skipped.",
        ]
          .filter(Boolean)
          .join("\n"),
      },
      {
        label: "📖 How to read this",
        description: withFix.length > 0 ? `${count(withFix.length, "finding")} with a Fix button` : "Sections, fixes and the report files",
        text: [
          "• **The menu below** jumps between sections: one per area, then every permission one by one, then what passed.",
          questions.length > 0 ? "• **Questions** ask what permissions can't show: why things are set up the way they are. Your answers are kept for this server, and the audit judges by them from then on." : null,
          "• **Each finding is a fold.** Click its heading to read what is wrong, where, and how to fix it. The worst ones start unfolded.",
          withFix.length > 0 ? `• **🔧** marks a finding with a Fix button (${withFix.length} here). A fix is previewed first and changes nothing until you confirm, and can be undone.` : null,
          safeFixes > 1 ? `• **Fix all safe** applies the ${safeFixes} fixes that change nobody's access, in one go, after the same preview.` : null,
          "• **Check again** runs the audit afresh and shows what your changes did.",
          "• **The .html file** is the full report: every permission, every role and every channel's entries, one permission at a time. Open it in a browser. The .md file is the same as plain text. **Report files** sends both again as the audit stands now.",
        ]
          .filter(Boolean)
          .join("\n"),
      },
    ].filter(Boolean);
  const top = [
    [`## Server audit: ${name}`, `**Score ${audit.score}/100 (grade ${audit.grade})**  ${scoreBar(audit.score)}`, SEVERITIES.map((severity) => `${MARK[severity]} ${LABEL[severity]} ${audit.counts[severity]}`).join("  ")].join("\n"),
    [since, asking].filter(Boolean).join("\n\n"),
    real.length === 0 ? "No weak spots found." : `**Fix first**\n${real.slice(0, FIX_FIRST).map((finding) => `${MARK[finding.severity]} ${numberOf.get(finding)}. ${finding.title}${fixable(finding) ? " 🔧" : ""}`).join("\n")}`,
  ];
  // The lists of what changed get shorter until the page fits.
  const sizeOf = (list) => [...top, ...list.flatMap((entry) => [entry.label, entry.description, entry.text])].reduce((sum, text) => sum + text.length, 0) + 200;
  let shown = CHANGES_SHOWN;
  while (shown > 1 && sizeOf(overviewFolds(shown)) > PAGE_TEXT) {
    shown -= 1;
  }
  const folded = overviewFolds(shown);
  page(Section.OVERVIEW, SECTION_LABEL[Section.OVERVIEW], () => [
    block(top[0]),
    block(top[1]),
    divider(),
    block(top[2]),
    folds(folded.map((entry) => fold({ label: entry.label, description: entry.description, open: entry.open === true }, entry.text))),
  ]);

  // --- What the audit asks the people who run the server ------------------------------

  if (questions.length > 0) {
    const head = `${count(questions.length, "question")} about what permissions can't show: why things are set up the way they are. ${waiting > 0 ? `**${waiting} to answer.** ` : ""}Press a **Questions** button under the overview to answer or change them. Answers are kept for this server.`;
    const bodies = questions.map(questionBody);
    const groups = packFolds(
      questions.map((question, index) => ({ text: question.title.length + 40 + bodies[index].length, parts: 1 })),
      { text: head.length + name.length + 260, parts: 2 },
    );
    groups.forEach((group, index) => {
      page(Section.QUESTIONS, SECTION_LABEL[Section.QUESTIONS], () => [
        block(`## 🗣️ How the server is run${groups.length > 1 ? ` (${index + 1} of ${groups.length})` : ""}: ${name}\n${head}`),
        folds(group.map((entry) => fold({ label: `${entry + 1}. ${questions[entry].title}`, description: questionState(questions[entry]), open: questions[entry].open }, bodies[entry]))),
      ]);
    });
  }

  // --- One section per area -------------------------------------------------------------

  for (const area of Object.values(Area)) {
    const findings = audit.findings.filter((finding) => finding.area === area);
    if (findings.length === 0) {
      continue;
    }
    const lost = pointsLost(findings);
    const head = `${count(findings.length, "finding")}${lost > 0 ? ` · ${count(lost, "point")} lost` : ""}: ${counted(findings).map(([severity, total]) => `${MARK[severity]} ${total} ${LABEL[severity].toLowerCase()}`).join("  ")}`;
    const bodies = findings.map((finding) => findingBody(finding));
    const sizes = findings.map((finding, index) => ({
      text: findingLabel(finding, numberOf.get(finding)).length + findingNote(finding).length + bodies[index].length,
      // The text alone, or the text with its Fix button beside it.
      parts: fixable(finding) ? 3 : 1,
    }));
    // A heading and the small print at the foot are on every page.
    const groups = packFolds(sizes, { text: head.length + name.length + area.length + 220, parts: 2 });
    groups.forEach((group, index) => {
      const title = `## ${AREA_EMOJI[area]} ${area}${groups.length > 1 ? ` (${index + 1} of ${groups.length})` : ""}: ${name}`;
      page(
        areaKey(area),
        area,
        ({ fixButton }) => [
          block(`${title}\n${head}`),
          folds(
            group.map((entry) => {
              const finding = findings[entry];
              const number = numberOf.get(finding);
              const button = fixable(finding) ? fixButton?.(number) : null;
              return fold({ label: findingLabel(finding, number), description: findingNote(finding), open: OPEN_FROM_START.has(finding.severity) }, beside(bodies[entry], button));
            }),
          ),
        ],
        group.filter((entry) => fixable(findings[entry])).map((entry) => numberOf.get(findings[entry])),
      );
    });
  }

  // --- Every permission, and what passed ----------------------------------------------

  if (snapshot) {
    const { intro, tiers } = permissionTiers(snapshot);
    // A tier too long for one page carries on in a fold of its own on the next.
    const used = intro.length + name.length + 260;
    const pieces = tiers.flatMap((tier) => packLines(tier.lines, PAGE_TEXT - used - 160).map((text, index) => ({ ...tier, label: index === 0 ? tier.label : `${tier.label} (continued)`, text })));
    const groups = packFolds(
      pieces.map((piece) => ({ text: piece.label.length + piece.description.length + piece.text.length, parts: 1 })),
      { text: used, parts: 2 },
    );
    groups.forEach((group, index) => {
      page(Section.PERMISSIONS, SECTION_LABEL[Section.PERMISSIONS], () => [
        block(`## 🔑 Permissions, one by one${groups.length > 1 ? ` (${index + 1} of ${groups.length})` : ""}: ${name}${index === 0 ? `\n${intro}` : ""}`),
        folds(group.map((entry) => fold({ label: pieces[entry].label, description: pieces[entry].description, open: pieces[entry].open }, pieces[entry].text))),
      ]);
    });
  }
  if (audit.passes.length > 0) {
    const texts = packLines(
      audit.passes.map((line) => `✅ ${line}`.slice(0, 1000)),
      PAGE_TEXT - name.length - 260,
    );
    texts.forEach((text, index) => page(Section.PASSED, SECTION_LABEL[Section.PASSED], () => [block(`## ✅ Checked and fine${texts.length > 1 ? ` (${index + 1} of ${texts.length})` : ""}: ${name}\n${text}`)]));
  }

  return all.map((entry, index) => ({
    section: entry.section,
    sectionLabel: entry.sectionLabel,
    fixable: entry.fixable,
    parts: (options = {}) => [
      ...entry.body(options),
      block(`-# Page ${index + 1} of ${all.length} · ${entry.sectionLabel} · ${withFix.length > 0 ? "🔧 = has a Fix button. Nothing changes until you press one and confirm" : "Nothing was changed"}`),
    ],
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

const day = (time) => new Date(time).toISOString().slice(0, 10);

// The whole audit as Markdown, every item included.
// With `snapshot`, the inventory (inventory.js) follows the findings.
export function auditMarkdown(audit, guild, { takenAt = Date.now(), snapshot = null, comparison = null } = {}) {
  const changes = comparisonLines(comparison, audit, { now: takenAt });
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
    lines.push(
      audit.facts.roleCountsKnown
        ? "The member list couldn't be loaded, so the staff roster and the checks on who left were skipped. Role sizes come from Discord's own counts."
        : "The member list couldn't be loaded, so checks that count the members of a role were skipped.",
      "",
    );
  }
  if (changes) {
    lines.push(`## Since the last audit (${changes.when})`, "", `${changes.score} · ${changes.summary}`, "");
    for (const [title, entries] of [
      ["New", changes.fresh],
      ["Fixed", changes.gone],
      ["Worse", changes.worse],
      ["Better", changes.better],
    ]) {
      if (entries.length > 0) {
        lines.push(`### ${title} (${entries.length})`, "", ...entries.map((entry) => `- ${entry}`), "");
      }
    }
    if (changes.note) {
      lines.push(changes.note, "");
    }
  }
  if ((audit.questions ?? []).length > 0) {
    lines.push("## How the server is run", "", "What the audit asked the people who run the server, and what they answered. The findings below are judged by these answers.", "");
    for (const question of audit.questions) {
      lines.push(`### ${question.title}`, "", question.detail, "", `**Answer:** ${answerText(question)}${question.answered && question.open ? " (something is new since this answer)" : ""}`, "");
    }
    if ((audit.judged ?? []).length > 0) {
      lines.push("### What the answers changed", "", ...audit.judged.map((line) => `- ${line}`), "");
    }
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
