// What /serveraudit remembers between runs (data/bot.db).
//
// A short record of each audit (table server_audits), so the next one can say
// what is new, what was fixed and how the score moved. A record is the score
// and the findings by id, severity, title and how many places each one named.
// Never the report itself, and nobody's name.
//
//   const history = new AuditHistory(db);
//   const previous = history.latest(guildId);
//   const comparison = compareAudits(previous, audit);
//   history.save(guildId, auditRecord(audit, { takenAt }));
//
// And the answers to the questions the audit asks about how the server is run
// (table server_audit_answers, audit/management.js), so it asks once:
//
//   history.answers(guildId)              → { [question id]: answer }
//   history.saveAnswers(guildId, answers)

import { openDatabase } from "../storage/database.js";
import { cleanAnswers } from "./management.js";
import { SEVERITIES } from "./serverAudit.js";

// How many audits are kept per server.
export const KEEP_AUDITS = 30;

const rank = (severity) => {
  const place = SEVERITIES.indexOf(severity);
  return place === -1 ? SEVERITIES.length : place;
};

// The audit as it is remembered.
export function auditRecord(audit, { takenAt = Date.now() } = {}) {
  return {
    takenAt,
    score: audit.score,
    grade: audit.grade,
    // Whether the member list loaded: without it, checks that need it don't run.
    complete: Boolean(audit.facts?.membersKnown),
    findings: audit.findings.map((finding) => ({ id: finding.id, severity: finding.severity, title: finding.title, items: finding.items?.length ?? 0 })),
  };
}

// What couldn't be read: findings like "Couldn't check invites".
const unread = (findings) =>
  findings
    .map((finding) => finding.id)
    .filter((id) => id.startsWith("unchecked-"))
    .sort()
    .join("|");

// `audit` against the record of the audit before it. null without a record.
//   takenAt, score, grade   of the earlier audit
//   scoreChange             points gained (or lost, below zero)
//   fresh                   findings that weren't there before
//   gone                    [{ id, severity, title }] of findings that are no longer there
//   worse, better           [{ finding, was: { severity, items } }] still there, but changed:
//                           a different severity, or more or fewer places
//   sameCover               false when the two audits couldn't read the same things, so
//                           some of the differences come from that
export function compareAudits(previous, audit) {
  if (!previous) {
    return null;
  }
  const before = new Map(previous.findings.map((finding) => [finding.id, finding]));
  const now = new Set(audit.findings.map((finding) => finding.id));
  const worse = [];
  const better = [];
  for (const finding of audit.findings) {
    const was = before.get(finding.id);
    if (!was) {
      continue;
    }
    const step = rank(was.severity) - rank(finding.severity) || (finding.items?.length ?? 0) - (was.items ?? 0);
    if (step !== 0) {
      (step > 0 ? worse : better).push({ finding, was: { severity: was.severity, items: was.items ?? 0 } });
    }
  }
  return {
    takenAt: previous.takenAt,
    score: previous.score,
    grade: previous.grade,
    scoreChange: audit.score - previous.score,
    fresh: audit.findings.filter((finding) => !before.has(finding.id)),
    gone: previous.findings.filter((finding) => !now.has(finding.id)).sort((a, b) => rank(a.severity) - rank(b.severity)),
    worse,
    better,
    sameCover: previous.complete === Boolean(audit.facts?.membersKnown) && unread(previous.findings) === unread(audit.findings),
  };
}

const toRecord = (row) => {
  let findings = [];
  try {
    const parsed = JSON.parse(row.findings);
    findings = Array.isArray(parsed) ? parsed.filter((finding) => finding && typeof finding.id === "string") : [];
  } catch {
    // A row nobody can read counts as an audit that found nothing.
  }
  return { takenAt: Number(row.taken_at), score: Number(row.score), grade: row.grade, complete: Number(row.complete) === 1, findings };
};

export class AuditHistory {
  #statements;

  // `database` is an open database, or a file name (":memory:" for tests).
  constructor(database = ":memory:") {
    const db = typeof database === "string" ? openDatabase(database) : database;
    this.#statements = {
      add: db.prepare("INSERT INTO server_audits (guild_id, taken_at, score, grade, complete, findings) VALUES (:guildId, :takenAt, :score, :grade, :complete, :findings)"),
      recent: db.prepare("SELECT * FROM server_audits WHERE guild_id = ? ORDER BY taken_at DESC, id DESC LIMIT ?"),
      trim: db.prepare(
        "DELETE FROM server_audits WHERE guild_id = :guildId AND id NOT IN (SELECT id FROM server_audits WHERE guild_id = :guildId ORDER BY taken_at DESC, id DESC LIMIT :keep)",
      ),
      dropNewest: db.prepare("DELETE FROM server_audits WHERE id = (SELECT id FROM server_audits WHERE guild_id = ? ORDER BY taken_at DESC, id DESC LIMIT 1)"),
      answers: db.prepare("SELECT answers FROM server_audit_answers WHERE guild_id = ?"),
      saveAnswers: db.prepare(
        "INSERT INTO server_audit_answers (guild_id, answers, updated_at) VALUES (:guildId, :answers, :now) ON CONFLICT (guild_id) DO UPDATE SET answers = excluded.answers, updated_at = excluded.updated_at",
      ),
    };
  }

  // Saves a record (auditRecord) and drops the server's oldest beyond KEEP_AUDITS.
  // `replace`: it takes the place of the newest one, for the same audit judged
  // again after a question was answered.
  save(guildId, record, { replace = false } = {}) {
    if (replace) {
      this.#statements.dropNewest.run(guildId);
    }
    this.#statements.add.run({
      guildId,
      takenAt: Math.floor(record.takenAt),
      score: Math.round(record.score),
      grade: String(record.grade),
      complete: record.complete ? 1 : 0,
      findings: JSON.stringify(record.findings),
    });
    this.#statements.trim.run({ guildId, keep: KEEP_AUDITS });
  }

  // The server's audits, newest first.
  recent(guildId, limit = KEEP_AUDITS) {
    return this.#statements.recent.all(guildId, Math.max(1, Math.min(KEEP_AUDITS, Math.floor(limit)))).map(toRecord);
  }

  // The newest one, or undefined.
  latest(guildId) {
    return this.recent(guildId, 1)[0];
  }

  // The server's answers to the audit's questions: {} when it has given none.
  answers(guildId) {
    const row = this.#statements.answers.get(guildId);
    if (!row) {
      return {};
    }
    try {
      return cleanAnswers(JSON.parse(row.answers));
    } catch {
      return {};
    }
  }

  saveAnswers(guildId, answers, now = Date.now()) {
    this.#statements.saveAnswers.run({ guildId, answers: JSON.stringify(cleanAnswers(answers)), now: Math.floor(now) });
  }
}
