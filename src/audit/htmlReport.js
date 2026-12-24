// /serveraudit's full report as one self-contained HTML page: no scripts or
// styles from anywhere else, so it opens straight from Discord's download.
// Sections: summary, findings by area, every permission one by one, every
// role with each permission on or off, every channel with each entry per
// permission, the reference tables, and what passed.
//
// Every name in it comes from a server, so everything goes through esc().

import { referenceMarkdown } from "./inventory.js";
import { channelMatrix, nodeMatrix, roleMatrix } from "./nodeMatrix.js";
import { NODE_GROUPS, PERMISSION_NODES, TIER_LABEL, TIERS } from "./permissionNodes.js";
import { answerText } from "./management.js";
import { comparisonLines, LABEL } from "./report.js";
import { Area, helpers as h, SEVERITIES, SEVERITY_WEIGHT } from "./serverAudit.js";

const KIND = { 0: "text", 2: "voice", 4: "category", 5: "announcement", 13: "stage", 15: "forum", 16: "media" };
const SCOPE = { server: "Server-wide only", voice: "Voice channels", all: "Everywhere" };
const TIER_NOTE = { critical: "Can take the server over or empty it.", staff: "Only staff should hold these.", sensitive: "Fine for trusted members, a nuisance or a leak for everyone.", everyday: "What ordinary members normally have." };
const ITEMS_OPEN = 12;

export const esc = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const known = (value) => (value === null || value === undefined ? "not read" : String(value));
const slug = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const chip = (text, kind = "") => `<span class="chip ${kind}">${esc(text)}</span>`;
const chips = (nodes) => nodes.map((node) => chip(node.label, node.tier)).join(" ");
// Escaped text, with the report's own **bold** kept.
const inline = (text) => esc(text).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");

const STYLE = `
:root{--bg:#f6f7f9;--card:#fff;--text:#1c1f26;--soft:#5b6472;--line:#dfe3ea;--accent:#6d4aff;--critical:#d92d3a;--high:#e8590c;--medium:#c98a00;--low:#3b5bdb;--info:#5b6472;--ok:#1f9d55;--off:#a3abb8}
@media (prefers-color-scheme:dark){:root{--bg:#14161b;--card:#1d2027;--text:#e8eaf0;--soft:#9aa3b2;--line:#2e333d;--accent:#a08bff;--critical:#ff6b75;--high:#ff9457;--medium:#f2c14e;--low:#7f9cff;--info:#9aa3b2;--ok:#4cd787;--off:#5d6675}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.wrap{max-width:1180px;margin:0 auto;padding:0 20px 80px}
nav{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line);padding:10px 20px;display:flex;flex-wrap:wrap;gap:6px 16px}
nav a{color:var(--soft);text-decoration:none;font-weight:600;font-size:14px}
nav a:hover{color:var(--accent)}
h1{font-size:28px;margin:28px 0 4px}
h2{font-size:22px;margin:48px 0 6px;padding-top:12px;border-top:2px solid var(--line);scroll-margin-top:56px}
h3{font-size:17px;margin:28px 0 8px;scroll-margin-top:56px}
p{margin:6px 0}
.soft{color:var(--soft)}
.small{font-size:13px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:16px 0}
.stat{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 14px}
.stat b{display:block;font-size:22px}
.score{font-size:44px;font-weight:800;line-height:1}
.card{background:var(--card);border:1px solid var(--line);border-left:5px solid var(--info);border-radius:10px;padding:14px 16px;margin:12px 0}
.card.critical{border-left-color:var(--critical)}.card.high{border-left-color:var(--high)}.card.medium{border-left-color:var(--medium)}.card.low{border-left-color:var(--low)}
.card h4{margin:0 0 4px;font-size:16px}
.badge{display:inline-block;border-radius:999px;padding:1px 9px;font-size:12px;font-weight:700;color:#fff;background:var(--info);margin-right:6px;vertical-align:middle}
.badge.critical{background:var(--critical)}.badge.high{background:var(--high)}.badge.medium{background:var(--medium)}.badge.low{background:var(--low)}.badge.ok{background:var(--ok)}
.fix{margin-top:8px;padding:8px 12px;border-radius:8px;background:color-mix(in srgb,var(--ok) 12%,transparent)}
ul{margin:6px 0;padding-left:22px}
li{margin:2px 0;overflow-wrap:anywhere}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:10px;margin:10px 0;font-size:14px}
th,td{text-align:left;vertical-align:top;padding:7px 10px;border-bottom:1px solid var(--line);overflow-wrap:anywhere}
th{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--soft)}
tr:last-child td{border-bottom:0}
.scroll{overflow-x:auto}
.chip{display:inline-block;border:1px solid var(--line);border-radius:6px;padding:0 7px;margin:2px 2px 2px 0;font-size:13px;white-space:nowrap}
.chip.critical{border-color:var(--critical);color:var(--critical)}.chip.staff{border-color:var(--high);color:var(--high)}.chip.sensitive{border-color:var(--medium);color:var(--medium)}.chip.everyday{border-color:var(--ok);color:var(--ok)}
.chip.off{color:var(--off);border-style:dashed;text-decoration:line-through}
.chip.plain{color:var(--soft)}
details{background:var(--card);border:1px solid var(--line);border-radius:10px;margin:8px 0;padding:0 14px}
details.child{margin-left:26px}
summary{cursor:pointer;padding:10px 0;font-weight:600}
details[open]{padding-bottom:12px}
.yes{color:var(--ok);font-weight:700}.no{color:var(--critical);font-weight:700}.none{color:var(--off)}
.warn{color:var(--critical);font-weight:700}
.tools{display:flex;gap:10px;flex-wrap:wrap;margin:10px 0}
input[type=search]{flex:1;min-width:200px;padding:8px 12px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--text);font:inherit}
button{padding:8px 12px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--text);font:inherit;cursor:pointer}
.legend{display:flex;flex-wrap:wrap;gap:6px 14px;margin:8px 0}
@media print{nav,.tools{display:none}details{break-inside:avoid}}
`;

// Filter boxes and "open all" buttons. No data leaves the page.
const SCRIPT = `
document.querySelectorAll("[data-filter]").forEach(function (box) {
  box.addEventListener("input", function () {
    var typed = box.value.trim().toLowerCase();
    document.querySelectorAll(box.dataset.filter).forEach(function (row) {
      row.hidden = typed !== "" && row.textContent.toLowerCase().indexOf(typed) === -1;
    });
  });
});
document.querySelectorAll("[data-open]").forEach(function (button) {
  button.addEventListener("click", function () {
    var all = document.querySelectorAll(button.dataset.open);
    var open = !all[0] || !all[0].open;
    all.forEach(function (row) { row.open = open; });
  });
});
`;

function findingCard(finding, number) {
  const items = finding.items.map((item) => `<li>${esc(item)}</li>`).join("");
  const list = finding.items.length === 0 ? "" : finding.items.length > ITEMS_OPEN ? `<details><summary>Where (${finding.items.length})</summary><ul>${items}</ul></details>` : `<p class="soft small"><strong>Where (${finding.items.length})</strong></p><ul>${items}</ul>`;
  return `<div class="card ${finding.severity}" id="finding-${number}">
<h4><span class="badge ${finding.severity}">${LABEL[finding.severity]}</span>${number}. ${esc(finding.title)}</h4>
<p class="soft small">${SEVERITY_WEIGHT[finding.severity] > 0 ? `Costs ${SEVERITY_WEIGHT[finding.severity]} points` : "No points lost"}${finding.repair?.length > 0 ? " · has a Fix button in Discord" : ""} · <code>${esc(finding.id)}</code></p>
<p>${esc(finding.detail)}</p>
${list}
<div class="fix"><strong>How to fix:</strong> ${esc(finding.fix)}</div>
</div>`;
}

const placeList = (entries) =>
  entries.length === 0
    ? '<span class="none">none</span>'
    : `${entries.length > 6 ? `<details><summary>${entries.length} entries</summary>` : ""}<ul>${entries.map((entry) => `<li>${esc(entry.target)} in ${esc(h.channelLabel(entry.channel))}${entry.inert ? ' <span class="soft">(does nothing there)</span>' : ""}</li>`).join("")}</ul>${entries.length > 6 ? "</details>" : ""}`;

function permissionsSection(snapshot) {
  const matrix = nodeMatrix(snapshot);
  const parts = [
    '<h2 id="permissions">Permissions, one by one</h2>',
    `<p class="soft">Every permission Discord has: what it lets someone do, who holds it server-wide, and every channel entry that allows or denies it. Channels synced with their category are covered by the category's entry.</p>`,
    matrix.adminRoles.length > 0 ? `<p><strong>Administrator roles hold all of them and ignore channel entries:</strong> ${matrix.adminRoles.map((role) => chip(h.roleLabel(role), "critical")).join(" ")}</p>` : "<p>No role has Administrator: only the owner holds everything.</p>",
    '<div class="tools"><input type="search" data-filter="#permissions tbody tr" placeholder="Filter permissions, roles or channels" aria-label="Filter permissions"></div>',
  ];
  for (const tier of TIERS) {
    const rows = matrix.nodes.filter((entry) => entry.node.tier === tier);
    parts.push(
      `<h3 id="tier-${tier}">${chip(TIER_LABEL[tier], tier)} ${esc(TIER_NOTE[tier])}</h3>`,
      '<div class="scroll"><table><thead><tr><th style="width:26%">Permission</th><th style="width:10%">Counts</th><th style="width:22%">Held by</th><th style="width:21%">Allowed in channels</th><th style="width:21%">Denied in channels</th></tr></thead><tbody>',
      ...rows.map(
        (entry) =>
          `<tr><td><strong>${esc(entry.node.label)}</strong><br><span class="soft small">${esc(entry.node.what)}</span></td><td class="small">${esc(SCOPE[entry.node.scope])}</td><td>${
            entry.everyone ? `<span class="${entry.warn ? "warn" : "yes"}">Every member${entry.warn ? " (members don't normally need this)" : ""}</span>` : entry.roles.length > 0 ? entry.roles.map((role) => chip(h.roleLabel(role), "plain")).join(" ") : `<span class="none">${esc(entry.summary)}</span>`
          }</td><td>${placeList(entry.allows)}</td><td>${placeList(entry.denies)}</td></tr>`,
      ),
      "</tbody></table></div>",
    );
  }
  return parts;
}

function rolesSection(snapshot) {
  const rows = roleMatrix(snapshot);
  const parts = [
    `<h2 id="roles">Roles, permission by permission (${rows.length})</h2>`,
    '<p class="soft">Top of the role list first. Open a role to see every permission, on or off. A struck-through permission is off.</p>',
    `<div class="legend">${TIERS.map((tier) => chip(TIER_LABEL[tier], tier)).join(" ")} ${chip("off", "off")}</div>`,
    '<div class="tools"><input type="search" data-filter="#roles-list > details" placeholder="Filter roles by name or permission" aria-label="Filter roles"><button type="button" data-open="#roles-list > details">Open or close all</button></div>',
    '<div id="roles-list">',
  ];
  for (const entry of rows) {
    const { role } = entry;
    const isEveryone = role.id === snapshot.guild.id;
    const strong = entry.nodes.filter((node) => node.tier === "critical" || node.tier === "staff");
    const badges = [
      entry.admin ? chip("Administrator", "critical") : null,
      !entry.admin && strong.length > 0 ? chip(`${strong.length} staff or server-control`, "staff") : null,
      role.managed ? chip("bot or integration", "plain") : null,
      role.mentionable ? chip("pingable", "plain") : null,
      chip(role.members === null || role.members === undefined ? "members not counted" : h.plural(role.members, "member"), "plain"),
      chip(entry.admin ? "every permission" : `${entry.nodes.length} of ${PERMISSION_NODES.length} on`, "plain"),
    ].filter(Boolean);
    const held = new Set(entry.admin ? PERMISSION_NODES : entry.nodes);
    parts.push(
      `<details><summary>${esc(isEveryone ? "@everyone" : h.roleLabel(role))} ${badges.join(" ")}</summary>`,
      `<p class="soft small">Position ${esc(role.position)} · ID ${esc(role.id)}</p>`,
      entry.admin ? "<p><strong>Administrator:</strong> every permission below is on, in every channel, whatever the channel says.</p>" : isEveryone ? "<p>What every member gets, with or without other roles.</p>" : `<p><strong>Adds on top of @everyone:</strong> ${entry.extra.length > 0 ? chips(entry.extra) : '<span class="none">nothing</span>'}</p>`,
      ...NODE_GROUPS.map((group) => `<p><span class="soft small">${esc(group)}</span><br>${PERMISSION_NODES.filter((node) => node.group === group).map((node) => chip(node.label, held.has(node) ? node.tier : "off")).join(" ")}</p>`),
      "</details>",
    );
  }
  parts.push("</div>");
  return parts;
}

function channelsSection(snapshot) {
  const rows = channelMatrix(snapshot);
  const parts = [
    `<h2 id="channels">Channels, permission by permission (${rows.length})</h2>`,
    '<p class="soft">In the order Discord shows them. Open a channel to see each entry in its permissions, one permission per row: <span class="yes">✓ allow</span>, <span class="no">✕ deny</span>, <span class="none">/ not set</span>. Permissions no entry touches are left out: the server-wide setting applies to them.</p>',
    '<div class="tools"><input type="search" data-filter="#channels-list > details" placeholder="Filter channels by name, role or permission" aria-label="Filter channels"><button type="button" data-open="#channels-list > details">Open or close all</button></div>',
    '<div id="channels-list">',
  ];
  for (const row of rows) {
    const { channel } = row;
    const badges = [
      chip(KIND[channel.type] ?? `type ${channel.type}`, "plain"),
      row.synced === true ? chip("synced with category", "everyday") : row.synced === false ? chip("not synced with category", "sensitive") : null,
      row.visible ? chip("@everyone sees it", "plain") : chip("private", "staff"),
      chip(h.plural(row.entries.length, "entry", "entries"), "plain"),
    ].filter(Boolean);
    const touched = PERMISSION_NODES.filter((node) => row.entries.some((entry) => entry.allow.includes(node) || entry.deny.includes(node)));
    const inert = new Set(row.entries.flatMap((entry) => entry.inert));
    const cell = (entry, node) => (entry.allow.includes(node) ? '<td class="yes">✓</td>' : entry.deny.includes(node) ? '<td class="no">✕</td>' : '<td class="none">/</td>');
    parts.push(`<details${row.depth > 0 ? ' class="child"' : ""}><summary>${esc(h.channelLabel(channel))} ${badges.join(" ")}</summary>`, `<p class="soft small">ID ${esc(channel.id)}${row.parent ? ` · in ${esc(h.channelLabel(row.parent))}` : ""}</p>`);
    if (row.entries.length === 0) {
      parts.push("<p>No entries of its own: server-wide permissions apply.</p>");
    } else if (touched.length === 0) {
      parts.push(`<p>Entries with everything left neutral: ${row.entries.map((entry) => chip(entry.target, "plain")).join(" ")}</p>`);
    } else {
      parts.push(
        `<div class="scroll"><table><thead><tr><th>Permission</th>${row.entries.map((entry) => `<th>${esc(entry.target)}</th>`).join("")}</tr></thead><tbody>`,
        ...touched.map((node) => `<tr><td>${chip(node.label, node.tier)}${inert.has(node) ? ' <span class="soft small">does nothing in this kind of channel</span>' : ""}</td>${row.entries.map((entry) => cell(entry, node)).join("")}</tr>`),
        "</tbody></table></div>",
      );
    }
    parts.push(
      row.visible
        ? `<p><strong>@everyone here:</strong> ${row.gained.length + row.lost.length === 0 ? "the same as server-wide." : ""}${row.gained.length > 0 ? ` gains ${chips(row.gained)}` : ""}${row.lost.length > 0 ? ` loses ${row.lost.map((node) => chip(node.label, "off")).join(" ")}` : ""}</p>`
        : "<p><strong>@everyone here:</strong> can't see the channel.</p>",
      "</details>",
    );
  }
  parts.push("</div>");
  return parts;
}

// The Markdown reference tables (inventory.js) as HTML.
function referenceSection(snapshot) {
  const parts = ['<h2 id="reference">Reference</h2>', '<p class="soft">Everything else the audit read.</p>'];
  let rows = [];
  const flush = () => {
    if (rows.length === 0) {
      return;
    }
    const cells = rows.map((line) => line.slice(1, -1).split(" | ").map((text) => text.trim()));
    parts.push(`<div class="scroll"><table><thead><tr>${cells[0].map((text) => `<th>${inline(text)}</th>`).join("")}</tr></thead><tbody>`, ...cells.slice(2).map((row) => `<tr>${row.map((text) => `<td>${inline(text)}</td>`).join("")}</tr>`), "</tbody></table></div>");
    rows = [];
  };
  for (const line of referenceMarkdown(snapshot)) {
    if (line.startsWith("|")) {
      rows.push(line.trim());
      continue;
    }
    flush();
    if (line.startsWith("## ")) {
      parts.push(`<h3 id="ref-${slug(line.slice(3))}">${inline(line.slice(3))}</h3>`);
    } else if (line !== "" && !line.startsWith("# ") && line !== "Everything the audit read, for reference.") {
      parts.push(`<p>${inline(line)}</p>`);
    }
  }
  flush();
  return parts;
}

// The whole audit as an HTML document. Without `snapshot` it is the summary,
// the findings and what passed.
// What changed since the audit before, as a section; nothing without one.
function changesSection(changes) {
  if (!changes) {
    return [];
  }
  const list = (title, entries) => (entries.length > 0 ? `<h3>${esc(title)} (${entries.length})</h3><ul>${entries.map((entry) => `<li>${esc(entry)}</li>`).join("")}</ul>` : "");
  return [
    `<h2 id="changes">Since the last audit <span class="soft small">(${esc(changes.when)})</span></h2>`,
    `<p>${esc(changes.score)} · ${esc(changes.summary)}</p>`,
    list("New", changes.fresh),
    list("Fixed", changes.gone),
    list("Worse", changes.worse),
    list("Better", changes.better),
    changes.note ? `<p class="soft">${esc(changes.note)}</p>` : "",
  ];
}

// What the audit asked the people who run the server, and their answers.
function questionsSection(audit) {
  const questions = audit.questions ?? [];
  if (questions.length === 0) {
    return [];
  }
  return [
    '<h2 id="questions">How the server is run</h2>',
    '<p class="soft">What the audit asked the people who run the server, and what they answered. The findings are judged by these answers.</p>',
    ...questions.map((question) => `<h3>${esc(question.title)}</h3><p>${esc(question.detail)}</p><p><strong>Answer:</strong> ${esc(answerText(question))}${question.answered && question.open ? ' <span class="soft">(something is new since this answer)</span>' : ""}</p>`),
    (audit.judged ?? []).length > 0 ? `<h3>What the answers changed</h3><ul>${audit.judged.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>` : "",
  ];
}

// Options: takenAt, snapshot (adds the permissions, roles, channels and
// reference sections), comparison (history.js compareAudits).
export function auditHtml(audit, guild, { takenAt = Date.now(), snapshot = null, comparison = null } = {}) {
  const { facts } = audit;
  const changes = comparisonLines(comparison, audit, { now: takenAt });
  const numberOf = new Map(audit.findings.map((finding, index) => [finding, index + 1]));
  const areas = Object.values(Area).map((area) => ({ area, findings: audit.findings.filter((finding) => finding.area === area) }));
  const when = `${new Date(takenAt).toISOString().replace("T", " ").slice(0, 16)} UTC`;
  const stat = (label, value) => `<div class="stat"><b>${esc(value)}</b><span class="soft small">${esc(label)}</span></div>`;
  const body = [
    `<nav><a href="#top">Summary</a>${changes ? '<a href="#changes">Since the last audit</a>' : ""}${(audit.questions ?? []).length > 0 ? '<a href="#questions">How it is run</a>' : ""}<a href="#findings">Findings (${audit.findings.length})</a>${snapshot ? '<a href="#permissions">Permissions</a><a href="#roles">Roles</a><a href="#channels">Channels</a><a href="#reference">Reference</a>' : ""}<a href="#passed">Checked and fine (${audit.passes.length})</a></nav>`,
    '<div class="wrap" id="top">',
    `<h1>Server audit: ${esc(guild.name)}</h1>`,
    `<p class="soft">Server ID ${esc(guild.id)} · ${esc(when)} · the audit itself changes nothing</p>`,
    `<div class="grid"><div class="stat"><span class="score">${esc(audit.score)}</span><span class="soft"> / 100 · grade ${esc(audit.grade)}</span></div>${SEVERITIES.map((severity) => `<div class="stat"><b>${audit.counts[severity]}</b><span class="badge ${severity}">${LABEL[severity]}</span><span class="soft small">${SEVERITY_WEIGHT[severity]} points each</span></div>`).join("")}</div>`,
    `<div class="grid">${[
      ["Members", facts.members],
      ["Roles", facts.roles],
      ["Channels", facts.channels],
      ["Bots", known(facts.bots)],
      ["Administrator roles", facts.adminRoles],
      ["Admins besides the owner", known(facts.admins)],
      ["Webhooks", known(facts.webhooks)],
      ["Invites", known(facts.invites)],
    ]
      .map(([label, value]) => stat(label, value))
      .join("")}</div>`,
    facts.membersKnown
      ? ""
      : facts.roleCountsKnown
        ? "<p>The member list couldn't be loaded, so the staff roster and the checks on who left were skipped. Role sizes come from Discord's own counts.</p>"
        : "<p>The member list couldn't be loaded, so checks that count the members of a role were skipped.</p>",
    ...changesSection(changes),
    ...questionsSection(audit),
    '<h2 id="findings">Findings</h2>',
    audit.findings.length === 0 ? "<p>No weak spots found.</p>" : `<p class="soft">Worst first inside each area. The numbers match the Fix buttons in Discord.</p><ul>${areas.map(({ area, findings }) => `<li><a href="#area-${slug(area)}">${esc(area)}</a>: ${findings.length === 0 ? "nothing found" : h.plural(findings.length, "finding")}</li>`).join("")}</ul>`,
    ...areas.flatMap(({ area, findings }) => (findings.length === 0 ? [] : [`<h3 id="area-${slug(area)}">${esc(area)} (${findings.length})</h3>`, ...findings.map((finding) => findingCard(finding, numberOf.get(finding)))])),
    ...(snapshot ? [...permissionsSection(snapshot), ...rolesSection(snapshot), ...channelsSection(snapshot), ...referenceSection(snapshot)] : []),
    `<h2 id="passed">Checked and fine (${audit.passes.length})</h2>`,
    audit.passes.length > 0 ? `<ul>${audit.passes.map((line) => `<li><span class="yes">✓</span> ${esc(line)}</li>`).join("")}</ul>` : "<p>Nothing passed cleanly.</p>",
    "</div>",
  ];
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Server audit: ${esc(guild.name)}</title>
<style>${STYLE}</style>
</head>
<body>
${body.filter((part) => part !== "").join("\n")}
<script>${SCRIPT}</script>
</body>
</html>
`;
}
