// Error messages the dashboard API sends, in every language the page has.
// The English text is the page's own (public/locales/en.json, keys "api_*");
// the answer carries the key and its values too, so the page shows the message
// in the reader's language and falls back to `message` (English) when its
// strings don't have the key.
//
//   reply.code(400).send({ error: "bad-user", ...apiMessage("useUserId") })
//   → { error: "bad-user", message: "Use a Discord user ID.", key: "api_useUserId" }

import { readFileSync } from "node:fs";
import { limitFor, PLAN_LIMITS, proRaises } from "./public/planLimits.js";

const ENGLISH = JSON.parse(readFileSync(new URL("./public/locales/en.json", import.meta.url), "utf8"));

// Every "{name}" in `text` replaced by values.name (left as it is when missing).
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (whole, name) => (Object.hasOwn(values, name) ? String(values[name]) : whole));

export function apiMessage(name, values) {
  const key = `api_${name}`;
  const english = ENGLISH[key];
  if (typeof english !== "string") {
    throw new Error(`No English text for the API message ${key}`);
  }
  return values ? { message: fill(english, values), key, values } : { message: english, key };
}

// The answer for "this server has as many as its plan allows" (plans/plans.js):
// the free plan's note says Pro raises it.
export function planLimitMessage(plan, key) {
  const limit = limitFor(plan, key);
  return proRaises(plan, key) ? apiMessage("planLimit", { limit, pro: PLAN_LIMITS[key].pro }) : apiMessage("planLimitPro", { limit });
}
