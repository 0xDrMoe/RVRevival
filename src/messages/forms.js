// Forms (modals) with Discord's newest kinds of field, such as the colour
// picker (new in December 2026).
//
//   await showForm(interaction, ({ plain }) => buildForm({ plain }));
//
// shows the form with those fields. If Discord turns it down, the same form is
// shown again with `plain: true`, which should build it with text boxes only.

import { RESTJSONErrorCodes } from "discord.js";
import { logger as defaultLogger } from "../utils/logger.js";

// A form has to open within three seconds of the click. After Discord turns
// one down, forms open in the plain layout straight away for this long, then
// the bot tries the newest fields again.
export const PLAIN_FORM_FOR_MS = 10 * 60 * 1000;

let plainUntil = 0;
let warned = false;

export function resetFormFallback() {
  plainUntil = 0;
  warned = false;
}

export async function showForm(interaction, build, { logger = defaultLogger, now = Date.now() } = {}) {
  if (now < plainUntil) {
    return interaction.showModal(build({ plain: true }));
  }
  try {
    return await interaction.showModal(build({ plain: false }));
  } catch (error) {
    if (error?.code !== RESTJSONErrorCodes.InvalidFormBodyOrContentType) {
      throw error;
    }
    // If this fails too, the newest fields weren't the problem.
    const shown = await interaction.showModal(build({ plain: true }));
    plainUntil = now + PLAIN_FORM_FOR_MS;
    if (!warned) {
      warned = true;
      logger.warn("Discord turned down a form with one of the newest fields, so forms open in the plain layout for now", { error });
    }
    return shown;
  }
}

// What a submitted form holds for the field `customId`, as a list of values:
// the pick of a radio group, the ticks of a checkbox group or the picks of a
// menu. Null when the form didn't have the field. Reading it this way works
// for the newest fields and for the plain layout alike.
export function pickedValues(interaction, customId) {
  const field = interaction.fields?.fields?.get(customId);
  if (!field) {
    return null;
  }
  if (Array.isArray(field.values) || typeof field.values?.[Symbol.iterator] === "function") {
    return [...field.values];
  }
  return typeof field.value === "string" && field.value !== "" ? [field.value] : [];
}
