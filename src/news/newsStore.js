// Rabble news: short announcements the bot's developers write on the
// dashboard (/dev/news). A post can go two places, each on its own:
//   - the site: the public /news page and the news card on the dashboard,
//     for everyone (`site`);
//   - by DM (newsSender.js), only to people who turned "Rabble news" on for
//     their account (members/accountPrefs.js) (`dm`).
//
// The dashboard and the bot are two processes that share the database: the
// dashboard queues a post here, and the bot picks it up within a minute.
// A post goes out once. `cursor` is the last person reached, so a restart
// carries on where it stopped and nobody gets it twice.

import { openDatabase } from "../storage/database.js";

export const MAX_NEWS_TITLE = 100;
export const MAX_NEWS_BODY = 1500;
export const MAX_NEWS_LINK = 300;
// Real news (not a test to yourself) at most this often, so a slip of the
// hand can't DM everyone twice and the DMs stay rare enough to be welcome.
export const NEWS_GAP_MS = 24 * 60 * 60 * 1000;
// How many past posts the Developer page lists.
export const NEWS_HISTORY = 20;
// How many posts the public news page shows.
export const NEWS_ON_SITE = 30;

export const NewsStatus = Object.freeze({ QUEUED: "queued", SENDING: "sending", SENT: "sent", CANCELLED: "cancelled" });

const toPost = (row) =>
  row && {
    id: row.id,
    title: row.title,
    body: row.body,
    link: row.link ?? null,
    onlyUser: row.only_user ?? null,
    createdBy: row.created_by,
    createdByName: row.created_by_name ?? null,
    createdAt: row.created_at,
    status: row.status,
    cursor: row.cursor ?? "",
    audience: row.audience,
    sent: row.sent,
    failed: row.failed,
    finishedAt: row.finished_at ?? null,
    site: row.site === 1,
    dm: row.dm === 1,
  };

// What anyone may read of a post on the site: no names, no counts.
export const publicPost = (post) => ({ id: post.id, title: post.title, body: post.body, link: post.link, at: post.createdAt });

// A link for the news button: https only, or null.
export function newsLink(value) {
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && url.href.length <= MAX_NEWS_LINK ? url.href : null;
  } catch {
    return null;
  }
}

export class NewsStore {
  #statements;

  constructor(database = ":memory:", { now = Date.now } = {}) {
    const db = typeof database === "string" ? openDatabase(database) : database;
    this.now = now;
    this.#statements = {
      insert: db.prepare("INSERT INTO news_posts (title, body, link, only_user, created_by, created_by_name, created_at, audience, site, dm, status, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"),
      // On the site, newest first. A test to one person is never there.
      published: db.prepare("SELECT * FROM news_posts WHERE site = 1 AND only_user IS NULL ORDER BY id DESC LIMIT ?"),
      setSite: db.prepare("UPDATE news_posts SET site = ? WHERE id = ? AND only_user IS NULL"),
      get: db.prepare("SELECT * FROM news_posts WHERE id = ?"),
      list: db.prepare("SELECT * FROM news_posts ORDER BY id DESC LIMIT ?"),
      next: db.prepare("SELECT * FROM news_posts WHERE status IN ('queued', 'sending') ORDER BY id LIMIT 1"),
      // The newest real post that reached (or will reach) people by DM.
      lastReal: db.prepare("SELECT created_at FROM news_posts WHERE only_user IS NULL AND dm = 1 AND (status != 'cancelled' OR sent > 0) ORDER BY id DESC LIMIT 1"),
      start: db.prepare("UPDATE news_posts SET status = 'sending' WHERE id = ? AND status = 'queued'"),
      progress: db.prepare("UPDATE news_posts SET cursor = ?, sent = sent + ?, failed = failed + ? WHERE id = ? AND status = 'sending'"),
      finish: db.prepare("UPDATE news_posts SET status = 'sent', finished_at = ? WHERE id = ? AND status = 'sending'"),
      cancel: db.prepare("UPDATE news_posts SET status = 'cancelled', finished_at = ? WHERE id = ? AND status IN ('queued', 'sending')"),
    };
  }

  // Saves a post. `onlyUser` makes it a test for that one person (by DM, never
  // on the site). `site` shows it on the site at once; `dm` queues it for the
  // bot to send. A post that is only for the site is finished as soon as it is saved.
  queue({ title, body, link = null, onlyUser = null, createdBy, createdByName = null, audience = 0, site = false, dm = true }) {
    const at = this.now();
    const onSite = Boolean(site) && onlyUser === null;
    const byDm = Boolean(dm) || onlyUser !== null;
    const { lastInsertRowid } = this.#statements.insert.run(
      title,
      body,
      link,
      onlyUser,
      createdBy,
      createdByName,
      at,
      byDm ? audience : 0,
      onSite ? 1 : 0,
      byDm ? 1 : 0,
      byDm ? NewsStatus.QUEUED : NewsStatus.SENT,
      byDm ? null : at,
    );
    return this.get(Number(lastInsertRowid));
  }

  // What the site shows, newest first.
  published(limit = NEWS_ON_SITE) {
    return this.#statements.published.all(limit).map(toPost);
  }

  // Puts a post on the site or takes it off. False for a test or a post that is gone.
  setSite(id, on) {
    return this.#statements.setSite.run(on ? 1 : 0, id).changes > 0;
  }

  get(id) {
    return toPost(this.#statements.get.get(id)) ?? null;
  }

  // Newest first.
  list(limit = NEWS_HISTORY) {
    return this.#statements.list.all(limit).map(toPost);
  }

  // The post waiting or part-way sent (oldest first), or null.
  next() {
    return toPost(this.#statements.next.get()) ?? null;
  }

  // When real news may next be queued: 0 when it may now.
  nextAllowedAt() {
    const last = this.#statements.lastReal.get()?.created_at;
    const at = last === undefined ? 0 : last + NEWS_GAP_MS;
    return at > this.now() ? at : 0;
  }

  start(id) {
    this.#statements.start.run(id);
  }

  // After each person: where the send has got to. False when the post was
  // cancelled meanwhile (the sender stops).
  progress(id, { cursor, sent = 0, failed = 0 }) {
    return this.#statements.progress.run(cursor, sent, failed, id).changes > 0;
  }

  finish(id) {
    this.#statements.finish.run(this.now(), id);
  }

  // Stops a post that is waiting or part-way sent. False when it already finished.
  cancel(id) {
    return this.#statements.cancel.run(this.now(), id).changes > 0;
  }
}
