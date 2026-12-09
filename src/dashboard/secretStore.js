// The site's secrets (easter eggs, public/fun.js) each person found, in
// data/bot.db, table dashboard_secrets: one row per person and secret, so what
// they found belongs to their Discord account and follows them to any browser.

import { openDatabase } from "../storage/database.js";
import { SECRETS } from "./public/fun.js";

export class SecretStore {
  #statements;

  constructor(database = ":memory:") {
    const db = typeof database === "string" ? openDatabase(database) : database;
    this.#statements = {
      list: db.prepare("SELECT secret FROM dashboard_secrets WHERE user_id = ?"),
      add: db.prepare("INSERT INTO dashboard_secrets (user_id, secret, found_at) VALUES (?, ?, ?) ON CONFLICT (user_id, secret) DO NOTHING"),
      clear: db.prepare("DELETE FROM dashboard_secrets WHERE user_id = ?"),
    };
  }

  // The secrets the person found, in the order fun.js lists them. A secret
  // that no longer exists is left out.
  list(userId) {
    const found = new Set(this.#statements.list.all(userId).map((row) => row.secret));
    return SECRETS.filter((id) => found.has(id));
  }

  // Notes each of `ids` as found (ones already found keep their first time,
  // anything that isn't a secret is skipped) and returns the whole list.
  add(userId, ids, now = Date.now()) {
    const wanted = new Set(Array.isArray(ids) ? ids : []);
    for (const id of SECRETS) {
      if (wanted.has(id)) {
        this.#statements.add.run(userId, id, now);
      }
    }
    return this.list(userId);
  }

  // How many were removed.
  clear(userId) {
    return Number(this.#statements.clear.run(userId).changes);
  }
}
