// The free Pro program: non-profit, education and partner servers (and other
// community servers) ask for Pro on the Pro page, and the bot's developers
// approve or decline on the Developer page. Approving is a developer grant
// with no end date (plans.js), noted with the program's name.
//
// Table pro_applications (migration 59). One open request per server.

export const ApplicationKind = Object.freeze({ NONPROFIT: "nonprofit", EDUCATION: "education", PARTNER: "partner", COMMUNITY: "community" });
export const APPLICATION_KINDS = Object.freeze(Object.values(ApplicationKind));
export const ApplicationStatus = Object.freeze({ PENDING: "pending", APPROVED: "approved", DECLINED: "declined" });
export const MAX_ABOUT = 1000;
export const MIN_ABOUT = 30;
// After a decline, a server can ask again after this long.
export const REAPPLY_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const SNOWFLAKE = /^\d{17,20}$/;

export class ApplicationRefused extends Error {
  name = "ApplicationRefused";
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

const toApplication = (row) => ({
  id: row.id,
  guildId: row.guild_id,
  userId: row.user_id,
  kind: row.kind,
  about: row.about,
  link: row.link ?? null,
  status: row.status,
  createdAt: row.created_at,
  decidedBy: row.decided_by ?? null,
  decidedAt: row.decided_at ?? null,
});

// An https link, at most 300 characters, or null. Throws for anything else.
function cleanLink(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  let url;
  try {
    url = new URL(String(value).trim());
  } catch {
    throw new ApplicationRefused("bad-link");
  }
  if (url.protocol !== "https:" || url.href.length > 300 || url.username || url.password) {
    throw new ApplicationRefused("bad-link");
  }
  return url.href;
}

export class ProApplicationStore {
  #statements;
  #now;

  constructor(db, { now = Date.now } = {}) {
    this.#now = now;
    this.#statements = {
      insert: db.prepare("INSERT INTO pro_applications (guild_id, user_id, kind, about, link, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)"),
      get: db.prepare("SELECT * FROM pro_applications WHERE id = ?"),
      latest: db.prepare("SELECT * FROM pro_applications WHERE guild_id = ? ORDER BY created_at DESC, id DESC LIMIT 1"),
      byStatus: db.prepare("SELECT * FROM pro_applications WHERE status = ? ORDER BY created_at LIMIT ?"),
      recent: db.prepare("SELECT * FROM pro_applications WHERE status != 'pending' ORDER BY decided_at DESC LIMIT ?"),
      decide: db.prepare("UPDATE pro_applications SET status = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'"),
    };
  }

  // A new request. Throws ApplicationRefused: "bad-kind", "too-short",
  // "too-long", "bad-link", "pending" (one is open) or "too-soon" (declined
  // less than REAPPLY_DAYS ago).
  apply({ guildId, userId, kind, about, link = null }) {
    if (!SNOWFLAKE.test(String(guildId)) || !SNOWFLAKE.test(String(userId))) {
      throw new TypeError("An application needs a server and a person.");
    }
    if (!APPLICATION_KINDS.includes(kind)) {
      throw new ApplicationRefused("bad-kind");
    }
    const text = typeof about === "string" ? about.trim() : "";
    if (text.length < MIN_ABOUT) {
      throw new ApplicationRefused("too-short");
    }
    if (text.length > MAX_ABOUT) {
      throw new ApplicationRefused("too-long");
    }
    const cleanedLink = cleanLink(link);
    const latest = this.latest(guildId);
    if (latest?.status === ApplicationStatus.PENDING) {
      throw new ApplicationRefused("pending");
    }
    if (latest?.status === ApplicationStatus.DECLINED && this.#now() - latest.decidedAt < REAPPLY_DAYS * DAY_MS) {
      throw new ApplicationRefused("too-soon");
    }
    const { lastInsertRowid } = this.#statements.insert.run(String(guildId), String(userId), kind, text, cleanedLink, this.#now());
    return this.get(Number(lastInsertRowid));
  }

  get(id) {
    const row = this.#statements.get.get(Number(id));
    return row ? toApplication(row) : null;
  }

  // The server's latest request, or null.
  latest(guildId) {
    const row = this.#statements.latest.get(String(guildId));
    return row ? toApplication(row) : null;
  }

  // Open requests, oldest first.
  pending(limit = 100) {
    return this.#statements.byStatus.all(ApplicationStatus.PENDING, limit).map(toApplication);
  }

  // Requests decided lately, newest first.
  decided(limit = 20) {
    return this.#statements.recent.all(limit).map(toApplication);
  }

  // Approves or declines an open request. Returns it, or null when it isn't open.
  decide(id, status, { by }) {
    if (![ApplicationStatus.APPROVED, ApplicationStatus.DECLINED].includes(status)) {
      throw new TypeError("Approve or decline.");
    }
    const changed = Number(this.#statements.decide.run(status, String(by), this.#now(), Number(id)).changes) > 0;
    return changed ? this.get(id) : null;
  }
}
