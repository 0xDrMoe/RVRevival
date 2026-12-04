// Pro as a gift: someone pays once (Stripe Checkout in payment mode, with
// the one-time gift prices) and gets a code to send to a friend, who redeems
// it on the Pro page. Redeeming gives them Pro for a month or a year (a
// "gift" subscription, subscriptions.js grantDays), for SERVERS_PER_SUBSCRIPTION
// servers of their choice, like a paid one. Codes never expire and work once.
//
// Table gift_codes (migration 59): one row per paid Checkout Session, so a
// webhook that arrives twice makes one code.

import { randomInt } from "node:crypto";
import { Provider } from "./subscriptions.js";

export const GiftPeriod = Object.freeze({ MONTH: "month", YEAR: "year" });
export const GIFT_DAYS = Object.freeze({ [GiftPeriod.MONTH]: 31, [GiftPeriod.YEAR]: 366 });
// No 0/O or 1/I/L, so a code read aloud or typed by hand comes out right.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const SNOWFLAKE = /^\d{17,20}$/;

export class GiftRefused extends Error {
  name = "GiftRefused";
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

// "RBL-XXXX-XXXX-XXXX": 12 random characters (about 59 bits).
export function newGiftCode(random = randomInt) {
  const part = () => Array.from({ length: 4 }, () => ALPHABET[random(ALPHABET.length)]).join("");
  return `RBL-${part()}-${part()}-${part()}`;
}

// A code as typed (any case, spaces, missing dashes) in its saved form, or null.
export function cleanGiftCode(text) {
  const chars = String(text ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .replace(/^RBL/, "");
  return chars.length === 12 && [...chars].every((char) => ALPHABET.includes(char)) ? `RBL-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8)}` : null;
}

const toGift = (row) => ({
  code: row.code,
  buyerId: row.buyer_id,
  period: row.period,
  createdAt: row.created_at,
  redeemedBy: row.redeemed_by ?? null,
  redeemedAt: row.redeemed_at ?? null,
});

export class GiftStore {
  #statements;
  #now;
  #subscriptions;
  #db;

  constructor(db, { subscriptions, now = Date.now } = {}) {
    this.#db = db;
    this.#now = now;
    this.#subscriptions = subscriptions;
    this.#statements = {
      bySession: db.prepare("SELECT * FROM gift_codes WHERE session_id = ?"),
      get: db.prepare("SELECT * FROM gift_codes WHERE code = ?"),
      insert: db.prepare("INSERT INTO gift_codes (code, buyer_id, period, session_id, created_at) VALUES (?, ?, ?, ?, ?)"),
      forBuyer: db.prepare("SELECT * FROM gift_codes WHERE buyer_id = ? ORDER BY created_at DESC LIMIT 50"),
      redeem: db.prepare("UPDATE gift_codes SET redeemed_by = ?, redeemed_at = ? WHERE code = ? AND redeemed_by IS NULL"),
    };
  }

  // The code for a paid Checkout Session, made the first time it's asked.
  createForSession({ sessionId, buyerId, period }) {
    if (typeof sessionId !== "string" || !sessionId || !SNOWFLAKE.test(String(buyerId)) || !Object.values(GiftPeriod).includes(period)) {
      throw new TypeError("A gift needs its Checkout Session, the buyer's Discord user ID and a month or a year.");
    }
    const known = this.#statements.bySession.get(sessionId);
    if (known) {
      return toGift(known);
    }
    for (let tries = 0; tries < 5; tries += 1) {
      const code = newGiftCode();
      if (!this.#statements.get.get(code)) {
        this.#statements.insert.run(code, String(buyerId), period, sessionId, this.#now());
        return toGift(this.#statements.get.get(code));
      }
    }
    throw new Error("Couldn't make a unique gift code.");
  }

  get(code) {
    const clean = cleanGiftCode(code);
    const row = clean ? this.#statements.get.get(clean) : null;
    return row ? toGift(row) : null;
  }

  // The gifts someone bought, newest first.
  boughtBy(userId) {
    return this.#statements.forBuyer.all(String(userId)).map(toGift);
  }

  // Redeems a code for `userId`: they get Pro for the gift's time. Throws
  // GiftRefused "not-found" or "used". Returns { gift, subscription }.
  redeem(code, userId) {
    const gift = this.get(code);
    if (!gift) {
      throw new GiftRefused("not-found");
    }
    if (gift.redeemedBy) {
      throw new GiftRefused("used");
    }
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      if (Number(this.#statements.redeem.run(String(userId), this.#now(), gift.code).changes) !== 1) {
        throw new GiftRefused("used");
      }
      const subscription = this.#subscriptions.grantDays({ provider: Provider.GIFT, externalId: gift.code, userId, days: GIFT_DAYS[gift.period] });
      this.#db.exec("COMMIT");
      return { gift: this.get(gift.code), subscription };
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }
}
