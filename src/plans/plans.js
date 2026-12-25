// Each server's plan (free or Pro) and the limits that come with it. The
// numbers are in dashboard/public/planLimits.js, shared with the dashboard page.
//
// Free has every feature, with no ads, and nothing free is ever taken away.
// Pro raises the limits (and later adds supporter extras).
//
// Plans are saved in data/bot.db, table guild_plans. A server gets Pro by:
//   - a grant from the bot's developers (Developer page), for partner, small
//     or non-profit servers, with or without an end date
//   - its one free trial (TRIAL_DAYS), started by the owner on the dashboard
//   - a subscription: someone who pays put their Pro on it (subscriptions.js;
//     source "subscription", no row here)
// Pro whose end date has passed reads as free; the row stays, so a server's
// trial is never offered twice. The bot and the dashboard read the table on
// every check, so a change shows up in both processes at once.
//
// The bot and the dashboard call usePlanStore(store) when they start. Until
// then (in tests and `npm run register`) every server is on the free plan.

import { translate } from "../i18n/i18n.js";
import { ceilingFor, exceedsLimit, LEGACY_PLAN, limitFor, limitsFor, normalizePlan, Plan, PLAN_LIMITS, proRaises } from "../dashboard/public/planLimits.js";
import { SubscriptionStore } from "./subscriptions.js";

export { ceilingFor, exceedsLimit, LEGACY_PLAN, limitFor, limitsFor, Plan, PLAN_LIMITS, proRaises };

export const ProSource = Object.freeze({ GRANT: "grant", TRIAL: "trial", SUBSCRIPTION: "subscription" });
export const PRO_SOURCES = Object.freeze(Object.values(ProSource));
export const TRIAL_DAYS = 7;
// The reminders a trial's starter gets: one this long before it ends, and one
// when it has ended (not if that was longer ago than TRIAL_ENDED_LATE_MS).
export const TRIAL_SOON_MS = 2 * 24 * 60 * 60 * 1000;
export const TRIAL_ENDED_LATE_MS = 3 * 24 * 60 * 60 * 1000;
export const TrialNotice = Object.freeze({ SOON: "soon", ENDED: "ended" });
const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_PLAN_NOTE = 200;

export class TrialUnavailable extends Error {
  name = "TrialUnavailable";
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

export class PlanStore {
  #statements;
  #now;

  constructor(db, { now = Date.now, subscriptions = new SubscriptionStore(db, { now }) } = {}) {
    this.#now = now;
    this.subscriptions = subscriptions;
    this.#statements = {
      get: db.prepare("SELECT * FROM guild_plans WHERE guild_id = ?"),
      upsert: db.prepare(
        `INSERT INTO guild_plans (guild_id, plan, source, expires_at, note, trial_used_at, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (guild_id) DO UPDATE SET plan = excluded.plan, source = excluded.source, expires_at = excluded.expires_at,
           note = excluded.note, trial_used_at = COALESCE(guild_plans.trial_used_at, excluded.trial_used_at),
           updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      ),
      remove: db.prepare("DELETE FROM guild_plans WHERE guild_id = ?"),
      active: db.prepare("SELECT guild_id FROM guild_plans WHERE plan = 'pro' AND (expires_at IS NULL OR expires_at > ?)"),
      trialsDue: db.prepare(
        `SELECT guild_id, expires_at, updated_by, trial_notice FROM guild_plans
         WHERE source = 'trial' AND expires_at IS NOT NULL
           AND ((trial_notice < 1 AND expires_at > ? AND expires_at <= ?) OR (trial_notice < 2 AND expires_at <= ?))`,
      ),
      noteTrial: db.prepare("UPDATE guild_plans SET trial_notice = ? WHERE guild_id = ? AND trial_notice < ?"),
      legacy: db.prepare("SELECT 1 FROM legacy_guilds WHERE guild_id = ?"),
      kept: db.prepare("SELECT 1 FROM kept_features WHERE guild_id = ? AND feature = ?"),
      keptAll: db.prepare("SELECT feature FROM kept_features WHERE guild_id = ? ORDER BY feature"),
    };
  }

  // Whether the server is grandfathered: it had more than a free limit allows
  // when the limits went down (migration 86), so it keeps the earlier free
  // limits for good (planLimits.js `legacy`).
  legacy(guildId) {
    return Boolean(this.#statements.legacy.get(String(guildId)));
  }

  // Whether the server keeps a Pro feature it already had when the feature
  // moved to Pro (migration 88).
  kept(guildId, feature) {
    return Boolean(this.#statements.kept.get(String(guildId), String(feature)));
  }

  // The Pro features the server keeps: ["music247", ...].
  keptFeatures(guildId) {
    return this.#statements.keptAll.all(String(guildId)).map((row) => row.feature);
  }

  // Trials whose owner is due a reminder (plans/trialReminders.js):
  // [{ guildId, expiresAt, startedBy, kind }], kind "soon" from TRIAL_SOON_MS
  // before the end and "ended" once it's over. Each is due once; a trial that
  // ended more than TRIAL_ENDED_LATE_MS ago is `late` (the bot was down): it's
  // marked done without a message.
  trialReminders() {
    const now = this.#now();
    return this.#statements.trialsDue.all(now, now + TRIAL_SOON_MS, now).map((row) => ({
      guildId: row.guild_id,
      expiresAt: row.expires_at,
      startedBy: row.updated_by ?? null,
      kind: row.expires_at <= now ? TrialNotice.ENDED : TrialNotice.SOON,
      late: row.expires_at <= now - TRIAL_ENDED_LATE_MS,
    }));
  }

  // Marks a trial's reminder as sent (or not worth sending).
  noteTrialReminder(guildId, kind) {
    const level = kind === TrialNotice.ENDED ? 2 : 1;
    this.#statements.noteTrial.run(level, String(guildId), level);
  }

  // { plan, source, expiresAt, note, trialUsed, trialAvailable, updatedBy, updatedAt, subscriber }.
  // `plan` is what the server has now: Pro past its end date is free. A grant
  // or trial shows over a subscription; `subscriber` is whoever gives it Pro
  // with theirs, either way.
  get(guildId) {
    const row = this.#statements.get.get(String(guildId));
    const subscriber = this.subscriptions.proFrom(guildId);
    const active = Boolean(row) && row.plan === Plan.PRO && (row.expires_at === null || row.expires_at > this.#now());
    if (!active && subscriber) {
      return {
        plan: Plan.PRO,
        source: ProSource.SUBSCRIPTION,
        expiresAt: null,
        note: null,
        trialUsed: Boolean(row?.trial_used_at),
        trialAvailable: false,
        updatedBy: row?.updated_by ?? null,
        updatedAt: row?.updated_at ?? null,
        subscriber,
      };
    }
    if (!row) {
      return { plan: Plan.FREE, source: null, expiresAt: null, note: null, trialUsed: false, trialAvailable: true, updatedBy: null, updatedAt: null, subscriber: null };
    }
    return {
      subscriber,
      plan: active ? Plan.PRO : Plan.FREE,
      source: active ? row.source : null,
      expiresAt: active ? row.expires_at : null,
      note: active ? row.note : null,
      trialUsed: row.trial_used_at !== null,
      trialAvailable: row.trial_used_at === null && !active,
      // When the server's trial ran out, while nothing has replaced it since.
      trialEndedAt: !active && !subscriber && row.source === ProSource.TRIAL ? row.expires_at : null,
      updatedBy: row.updated_by ?? null,
      updatedAt: row.updated_at,
    };
  }

  plan(guildId) {
    return this.get(guildId).plan;
  }

  // Whether the server has custom branding (its own bot): a custom branding
  // subscription covers it, or the developers gave it Pro. A trial doesn't.
  branding(guildId) {
    if (this.subscriptions.brandingFrom(guildId)) {
      return true;
    }
    const state = this.get(guildId);
    return state.plan === Plan.PRO && state.source === ProSource.GRANT;
  }

  // A developer grant (or taking Pro away with plan "free"). `expiresAt` null
  // = no end. A server that had a trial keeps that noted.
  grant(guildId, plan, { by = null, source = ProSource.GRANT, expiresAt = null, note = null } = {}) {
    const id = String(guildId);
    const current = this.#statements.get.get(id);
    const at = this.#now();
    if (plan !== Plan.PRO) {
      if (current?.trial_used_at) {
        this.#statements.upsert.run(id, Plan.FREE, null, null, null, current.trial_used_at, by, at);
      } else {
        this.#statements.remove.run(id);
      }
      return this.get(id);
    }
    const cleanNote = typeof note === "string" && note.trim() ? note.trim().slice(0, MAX_PLAN_NOTE) : null;
    this.#statements.upsert.run(id, Plan.PRO, PRO_SOURCES.includes(source) ? source : ProSource.GRANT, expiresAt, cleanNote, source === ProSource.TRIAL ? at : null, by, at);
    return this.get(id);
  }

  // The server's one free trial. Throws TrialUnavailable("used") after a trial,
  // or ("has-pro") while it has Pro anyway.
  startTrial(guildId, { by = null } = {}) {
    const state = this.get(guildId);
    if (state.plan === Plan.PRO) {
      throw new TrialUnavailable("has-pro");
    }
    if (state.trialUsed) {
      throw new TrialUnavailable("used");
    }
    return this.grant(guildId, Plan.PRO, { by, source: ProSource.TRIAL, expiresAt: this.#now() + TRIAL_DAYS * DAY_MS, note: null });
  }

  // Servers with Pro right now.
  proGuildIds() {
    return new Set([...this.#statements.active.all(this.#now()).map((row) => row.guild_id), ...this.subscriptions.proGuildIds()]);
  }
}

const FREE_SOURCE = { plan: () => Plan.FREE };
let source = FREE_SOURCE;

// Where planOf() reads plans from: a PlanStore, or anything with plan(guildId).
export function usePlanStore(store) {
  source = store ?? FREE_SOURCE;
}

export function planOf(guildId) {
  if (!guildId) {
    return Plan.FREE;
  }
  try {
    return normalizePlan(source.plan(guildId));
  } catch {
    // A database hiccup never takes away what a server has: it reads as free
    // for this one check, and the next check asks again.
    return Plan.FREE;
  }
}

// Whether the server has custom branding. A plan source that only knows plans
// (tests) counts Pro as having it.
export function brandingOf(guildId) {
  if (!guildId) {
    return false;
  }
  try {
    return typeof source.branding === "function" ? Boolean(source.branding(guildId)) : normalizePlan(source.plan(guildId)) === Plan.PRO;
  } catch {
    return false;
  }
}

// Whether the server's own bot may run: it has custom branding, or the bot
// was set up while custom bots came with Pro (`kept`) and the server has Pro.
export const customBotAllowed = (guildId, bot = null) => brandingOf(guildId) || (bot?.kept === true && planOf(guildId) === Plan.PRO);

// Every server with Pro right now (empty until usePlanStore, or when it can't be read).
export function proGuildIds() {
  try {
    return source.proGuildIds?.() ?? new Set();
  } catch {
    return new Set();
  }
}

// The badge a person shows on their rank card: "early" (their first paid
// Pro began before the launch offer ended, kept for life), "supporter" (they
// have Pro from a subscription, gift or reward now), or null.
export const SupporterBadge = Object.freeze({ EARLY: "early", SUPPORTER: "supporter" });
let launchEndsAt = null;

// The launch offer's end (LAUNCH_OFFER_ENDS, ms), for the early badge; null = none.
export function useLaunchOfferEnd(at) {
  launchEndsAt = Number.isFinite(at) ? at : null;
}

export function supporterBadgeOf(userId) {
  const subscriptions = source.subscriptions;
  if (!userId || !subscriptions) {
    return null;
  }
  try {
    const first = subscriptions.firstPaidAt(userId);
    if (launchEndsAt !== null && first !== null && first < launchEndsAt) {
      return SupporterBadge.EARLY;
    }
    return subscriptions.servers(userId) > 0 ? SupporterBadge.SUPPORTER : null;
  } catch {
    return null;
  }
}

// Whether the server can use a Pro feature (dashboard/public/proFeatures.js):
// it has Pro, or it keeps the feature from before it moved to Pro. A plan
// source that only knows plans (tests) keeps nothing.
export function hasFeature(guildId, feature) {
  if (planOf(guildId) === Plan.PRO) {
    return true;
  }
  if (!guildId) {
    return false;
  }
  try {
    return typeof source.kept === "function" && Boolean(source.kept(guildId, feature));
  } catch {
    return false;
  }
}

// Whether the server keeps the free limits from before they went down. A plan
// source that only knows plans (tests) has none.
export function legacyOf(guildId) {
  if (!guildId) {
    return false;
  }
  try {
    return typeof source.legacy === "function" && Boolean(source.legacy(guildId));
  } catch {
    return false;
  }
}

// Which limits apply to the server: "pro", "free", or "legacy" for a free
// server that is grandfathered. Pass this (not planOf) wherever a limit or a
// "full" message is worked out.
export function limitPlanOf(guildId) {
  const plan = planOf(guildId);
  return plan === Plan.FREE && legacyOf(guildId) ? LEGACY_PLAN : plan;
}

export const limitOf = (guildId, key) => limitFor(limitPlanOf(guildId), key);
export const limitsOf = (guildId) => limitsFor(limitPlanOf(guildId));

// " Pro raises this to 100." in the reader's language, or "" when the
// server has Pro (or Pro allows no more). Added to "full" messages as
// {note}. `language` is a language code, or a command's text(key, values).
export function proNote(language, guildId, key) {
  if (!proRaises(limitPlanOf(guildId), key)) {
    return "";
  }
  const values = { max: PLAN_LIMITS[key].pro };
  return ` ${typeof language === "function" ? language("planProRaises", values) : translate(language, "planProRaises", values)}`;
}

// Whether adding brings `next` over the server's limit (see exceedsLimit).
export const refusesMore = (guildId, key, next, previous = 0) => exceedsLimit(next, limitOf(guildId, key), previous);

// The values for a "full" message: { max, note } (see proNote) plus `values`.
export const limitValues = (language, guildId, key, values = {}) => ({ ...values, max: limitOf(guildId, key), note: proNote(language, guildId, key) });
