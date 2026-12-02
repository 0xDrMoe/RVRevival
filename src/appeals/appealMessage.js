// The message staff get about a ban appeal, and deciding an appeal.
//
// The dashboard posts the message (through Discord's API) when someone
// appeals; it has Accept and Deny buttons that the bot handles
// (appealButtons.js), and a link to the appeal on the dashboard. Whichever
// side decides, the message is edited: the buttons go and the decision shows.
// Both sides decide through decideAppeal(), so an appeal is only ever decided
// once, and a ban Discord refused to lift leaves the appeal open.

import { PermissionFlagsBits } from "discord.js";
import { translate } from "../i18n/i18n.js";
import { AppealStatus } from "./appealStore.js";

// Button custom IDs: "appeal:<number>:accept" and "appeal:<number>:deny". The
// reason form that follows uses "appealform:<number>:<decision>".
export const APPEAL_BUTTON_PREFIX = "appeal:";
export const APPEAL_FORM_PREFIX = "appealform:";
export const APPEAL_REASON_INPUT = "reason";
export const Decision = Object.freeze({ ACCEPT: "accept", DENY: "deny" });
const DECISIONS = Object.values(Decision);

const ID_PATTERN = /^appeal(?:form)?:(\d{1,9}):(accept|deny)$/;

export const appealButtonId = (number, decision) => `${APPEAL_BUTTON_PREFIX}${number}:${decision}`;
export const appealFormId = (number, decision) => `${APPEAL_FORM_PREFIX}${number}:${decision}`;

// { number, decision } from a button or form custom ID, or null.
export function parseAppealId(customId) {
  const match = ID_PATTERN.exec(customId ?? "");
  if (!match) {
    return null;
  }
  const number = Number(match[1]);
  return number > 0 && DECISIONS.includes(match[2]) ? { number, decision: match[2] } : null;
}

const COLORS = { [AppealStatus.OPEN]: 0xfee75c, [AppealStatus.ACCEPTED]: 0x57f287, [AppealStatus.DENIED]: 0xed4245 };
const DEFAULT_QUESTION = "Why should the ban be lifted?";

export const appealUrl = (dashboardUrl, guildId, number) => (dashboardUrl ? `${dashboardUrl}/g/${guildId}/appeals?appeal=${number}` : null);

// The embed: who appealed, the ban reason, their answers and, once decided,
// who decided and why. Raw API JSON, so the dashboard and the bot can both send it.
export function appealEmbed(appeal, language) {
  const fields = [
    { name: "Ban reason", value: (appeal.banReason ?? "*none given*").slice(0, 1024) },
    ...appeal.answers.map((entry) => ({ name: (entry.question ?? DEFAULT_QUESTION).slice(0, 256), value: entry.answer.slice(0, 1024) })),
  ];
  if (appeal.status !== AppealStatus.OPEN) {
    const who = appeal.decidedBy ? `<@${appeal.decidedBy}>` : "—";
    const lines = [translate(language, appeal.status === AppealStatus.ACCEPTED ? "appealDecisionAccepted" : "appealDecisionDenied", { who })];
    if (appeal.decisionReason) {
      lines.push(translate(language, "dmReason", { reason: appeal.decisionReason }));
    }
    fields.push({ name: translate(language, "appealDecisionField"), value: lines.join("\n").slice(0, 1024) });
  }
  return {
    color: COLORS[appeal.status] ?? COLORS[AppealStatus.OPEN],
    title: `Ban appeal #${appeal.number}`,
    description: `<@${appeal.userId}> (${appeal.userTag ?? appeal.userId}) asks to be unbanned.`,
    fields,
    footer: { text: `User ID ${appeal.userId}` },
    timestamp: new Date(appeal.createdAt).toISOString(),
  };
}

// Accept and Deny while the appeal is open, and always a link to the dashboard.
export function appealComponents(appeal, { language, dashboardUrl }) {
  const buttons = [];
  if (appeal.status === AppealStatus.OPEN) {
    buttons.push(
      { type: 2, style: 3, label: translate(language, "appealButtonAccept"), emoji: { name: "✅" }, custom_id: appealButtonId(appeal.number, Decision.ACCEPT) },
      { type: 2, style: 4, label: translate(language, "appealButtonDeny"), emoji: { name: "⛔" }, custom_id: appealButtonId(appeal.number, Decision.DENY) },
    );
  }
  const url = appealUrl(dashboardUrl, appeal.guildId, appeal.number);
  if (url) {
    buttons.push({ type: 2, style: 5, label: translate(language, "appealButtonOpen"), url });
  }
  return buttons.length > 0 ? [{ type: 1, components: buttons }] : [];
}

export const appealMessage = (appeal, options) => ({ embeds: [appealEmbed(appeal, options.language)], components: appealComponents(appeal, options) });

// Whether someone may accept or deny appeals: people who manage the server
// (as on the dashboard) and members with a role picked on the Ban appeals page.
// `permissions` is a PermissionsBitField or bigint; `roleIds` the member's roles.
export function canDecideAppeals({ permissions, roleIds = [], config }) {
  const bits = typeof permissions === "bigint" ? permissions : (permissions?.bitfield ?? 0n);
  if ((bits & PermissionFlagsBits.Administrator) !== 0n || (bits & PermissionFlagsBits.ManageGuild) !== 0n) {
    return true;
  }
  const allowed = config?.roleIds ?? [];
  return allowed.length > 0 && [...roleIds].some((id) => allowed.includes(id));
}

// The DM someone gets about the decision, in `language`.
export function decisionDm(language, decision, serverName, reason) {
  const lines = [translate(language, decision === Decision.ACCEPT ? "appealAcceptedDm" : "appealDeniedDm", { server: serverName })];
  if (reason) {
    lines.push(translate(language, "dmReason", { reason }));
  }
  return lines.join("\n").slice(0, 2000);
}

export const acceptedCaseReason = (number, reason) => `Appeal #${number} accepted${reason ? `: ${reason}` : ""}`;

// Discord's answer when the ban is already gone (Unknown Ban).
const isUnknownBan = (error) => error?.status === 404 || error?.code === 10026;

// Decides an open appeal. The appeal is claimed first, so two people pressing
// at once can't both unban; if Discord won't lift the ban, it's open again.
//   liftBan(appeal)      lifts the ban and records the unban case (accepting only)
//   recordCase(appeal)   records the unban case when the ban was already gone
//                        (Discord answered Unknown Ban)
//   notify(appeal)       DMs the person; failures are ignored
//   refresh(appeal)      updates the staff message; failures are logged
// Returns { appeal } or { error: "not-found" | "already-decided" | "unban-failed", appeal? }.
export async function decideAppeal({ appeals, guildId, number, decision, reason = null, decidedBy, liftBan, recordCase, notify, refresh, logger }) {
  if (!DECISIONS.includes(decision)) {
    throw new Error(`Unknown decision "${decision}"`);
  }
  const current = appeals.get(guildId, number);
  if (!current) {
    return { error: "not-found" };
  }
  const status = decision === Decision.ACCEPT ? AppealStatus.ACCEPTED : AppealStatus.DENIED;
  const decided = current.status === AppealStatus.OPEN ? appeals.decide(guildId, number, { status, decidedBy, reason }) : undefined;
  if (!decided) {
    return { error: "already-decided", appeal: appeals.get(guildId, number) };
  }

  if (decision === Decision.ACCEPT) {
    try {
      await liftBan(decided);
    } catch (error) {
      if (!isUnknownBan(error)) {
        logger?.warn("Couldn't lift a ban for an accepted appeal", { guildId, number, error });
        appeals.reopen(guildId, number, { status, decidedBy });
        return { error: "unban-failed", appeal: current };
      }
      try {
        await recordCase(decided);
      } catch (caseError) {
        logger?.warn("Couldn't record the unban case for an accepted appeal", { guildId, number, error: caseError });
      }
    }
  }
  await Promise.resolve()
    .then(() => notify?.(decided))
    .catch(() => {});
  await Promise.resolve()
    .then(() => refresh?.(decided))
    .catch((error) => logger?.warn("Couldn't update a ban appeal's staff message", { guildId, number, error }));
  return { appeal: decided };
}
