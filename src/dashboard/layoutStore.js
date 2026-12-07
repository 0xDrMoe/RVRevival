// Each person's own dashboard layouts (the order, size and visibility of a
// page's cards) in data/bot.db, table dashboard_layouts: one row per person and
// page, so a layout follows them to any browser they log in from. The rules
// for a layout are in public/layoutModel.js.

import { openDatabase } from "../storage/database.js";
import { cleanLayout, isLayoutPage, MAX_LAYOUT_PAGES } from "./public/layoutModel.js";

export class LayoutStore {
  #statements;

  constructor(database = ":memory:") {
    const db = typeof database === "string" ? openDatabase(database) : database;
    this.#statements = {
      list: db.prepare("SELECT page, layout, updated_at FROM dashboard_layouts WHERE user_id = ?"),
      has: db.prepare("SELECT 1 FROM dashboard_layouts WHERE user_id = ? AND page = ?"),
      count: db.prepare("SELECT COUNT(*) AS total FROM dashboard_layouts WHERE user_id = ?"),
      set: db.prepare(`
        INSERT INTO dashboard_layouts (user_id, page, layout, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT (user_id, page) DO UPDATE SET layout = excluded.layout, updated_at = excluded.updated_at`),
      delete: db.prepare("DELETE FROM dashboard_layouts WHERE user_id = ? AND page = ?"),
    };
  }

  // { page: { layout, updatedAt } } for everything the person arranged. A row
  // that no longer reads as a layout is left out.
  list(userId) {
    const layouts = {};
    for (const row of this.#statements.list.all(userId)) {
      let layout = null;
      try {
        layout = cleanLayout(JSON.parse(row.layout));
      } catch {
        // Left out.
      }
      if (layout) {
        layouts[row.page] = { layout, updatedAt: row.updated_at };
      }
    }
    return layouts;
  }

  // Keeps `layout` for the page. Returns { layout, updatedAt }, or
  // { error: "bad-page" | "bad-layout" | "too-many" } when it can't be kept.
  set(userId, page, layout, now = Date.now()) {
    if (!isLayoutPage(page)) {
      return { error: "bad-page" };
    }
    const clean = cleanLayout(layout);
    if (!clean) {
      return { error: "bad-layout" };
    }
    if (!this.#statements.has.get(userId, page) && Number(this.#statements.count.get(userId).total) >= MAX_LAYOUT_PAGES) {
      return { error: "too-many" };
    }
    this.#statements.set.run(userId, page, JSON.stringify(clean), now);
    return { layout: clean, updatedAt: now };
  }

  // True when there was a layout to remove.
  delete(userId, page) {
    return this.#statements.delete.run(userId, page).changes > 0;
  }
}
