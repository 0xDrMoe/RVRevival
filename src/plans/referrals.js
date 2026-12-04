// Referrals: everyone has a link (/pro?ref=CODE). When someone new subscribes
// through it and their first payment goes through, whoever shared the link
// gets a free month: a credit on their next Stripe invoice when they pay by
// card, or else a month of Pro for SERVERS_PER_SUBSCRIPTION servers (a
// "reward" subscription). Each new subscriber counts once, and nobody can
// refer themselves.
//
// Tables referral_codes and referrals (migration 59).

import { randomInt } from "node:crypto";
import { Provider } from "./subscriptions.js";

export const REWARD_DAYS = 31;
export const RewardKind = Object.freeze({ CREDIT: "credit", MONTH: "month" });
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const CODE = /^[a-z2-9]{8}$/;
const SNOWFLAKE = /^\d{17,20}$/;

export const cleanReferralCode = (text) => {
  const code = String(text ?? "").trim().toLowerCase();
  return CODE.test(code) ? code : null;
};

export class ReferralStore {
  #statements;
  #now;
  #subscriptions;

  constructor(db, { subscriptions, now = Date.now } = {}) {
    this.#now = now;
    this.#subscriptions = subscriptions;
    this.#statements = {
      codeOf: db.prepare("SELECT code FROM referral_codes WHERE user_id = ?"),
      userOf: db.prepare("SELECT user_id FROM referral_codes WHERE code = ?"),
      addCode: db.prepare("INSERT INTO referral_codes (user_id, code, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING"),
      record: db.prepare("INSERT INTO referrals (referred_id, referrer_id, subscription_id, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING"),
      bySubscription: db.prepare("SELECT * FROM referrals WHERE subscription_id = ? AND rewarded_at IS NULL"),
      rewarded: db.prepare("UPDATE referrals SET rewarded_at = ?, reward = ? WHERE referred_id = ? AND rewarded_at IS NULL"),
      setReward: db.prepare("UPDATE referrals SET reward = ? WHERE referred_id = ?"),
      counts: db.prepare("SELECT COUNT(*) AS total, COUNT(rewarded_at) AS rewarded FROM referrals WHERE referrer_id = ?"),
    };
  }

  // The person's referral code, made the first time.
  codeFor(userId) {
    const user = String(userId);
    const known = this.#statements.codeOf.get(user)?.code;
    if (known) {
      return known;
    }
    for (let tries = 0; tries < 5; tries += 1) {
      const code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
      if (!this.#statements.userOf.get(code)) {
        this.#statements.addCode.run(user, code, this.#now());
        return this.#statements.codeOf.get(user).code;
      }
    }
    throw new Error("Couldn't make a unique referral code.");
  }

  // Whose code this is, or null.
  referrerOf(code) {
    const clean = cleanReferralCode(code);
    return clean ? (this.#statements.userOf.get(clean)?.user_id ?? null) : null;
  }

  // Whether `userId` may be referred by the person behind `code`: a real code,
  // not their own, and they've never paid for Pro. Returns the referrer or null.
  referrerFor(code, userId) {
    const referrer = this.referrerOf(code);
    if (!referrer || referrer === String(userId) || this.#subscriptions.firstPaidAt(userId) !== null) {
      return null;
    }
    return referrer;
  }

  // Notes that `referredId` subscribed through `referrerId`'s link (once per person).
  record({ referredId, referrerId, subscriptionId }) {
    if (!SNOWFLAKE.test(String(referredId)) || !SNOWFLAKE.test(String(referrerId)) || String(referredId) === String(referrerId) || !subscriptionId) {
      return false;
    }
    return Number(this.#statements.record.run(String(referredId), String(referrerId), String(subscriptionId), this.#now()).changes) > 0;
  }

  // The referral waiting on this subscription's first payment, or null.
  pendingFor(subscriptionId) {
    const row = this.#statements.bySubscription.get(String(subscriptionId));
    return row ? { referredId: row.referred_id, referrerId: row.referrer_id, subscriptionId: row.subscription_id } : null;
  }

  // Rewards the referrer for this referral, once. `credit` (async, optional)
  // tries a Stripe credit for them and returns true when it worked; otherwise
  // they get a month of Pro. Returns the reward kind, or null when it was
  // already rewarded.
  async reward(referral, { credit = null } = {}) {
    const pending = this.pendingFor(referral.subscriptionId);
    if (!pending) {
      return null;
    }
    // Marked first, so two webhooks at once can't both reward it.
    if (Number(this.#statements.rewarded.run(this.#now(), RewardKind.MONTH, pending.referredId).changes) !== 1) {
      return null;
    }
    if (credit && (await credit(pending.referrerId).catch(() => false))) {
      this.#statements.setReward.run(RewardKind.CREDIT, pending.referredId);
      return RewardKind.CREDIT;
    }
    this.#subscriptions.grantDays({ provider: Provider.REWARD, externalId: `ref:${pending.referredId}`, userId: pending.referrerId, days: REWARD_DAYS });
    return RewardKind.MONTH;
  }

  // { total, rewarded } for the person's link.
  counts(userId) {
    const row = this.#statements.counts.get(String(userId));
    return { total: Number(row.total), rewarded: Number(row.rewarded) };
  }
}
