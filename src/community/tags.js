// Custom commands ("tags"): saved answers staff write once and anyone can post
// with /tag, like the download link, how to report a bug or the FAQ. Saved in
// the server's settings (Setting.TAGS) as a list of { name, content }, sorted
// by name. Managed with /tags or on the dashboard's Custom commands page.
//
// A command can also have (set on the dashboard, left out when not used):
//   roleIds     only members with one of these roles can post it (staff always can)
//   channelIds  it can only be posted in these channels (and their threads)
//   buttons     up to MAX_TAG_BUTTONS under the posted message, each
//               { label, kind, value }: "link" opens an https address, "role"
//               gives the member who presses it a role (or takes it back),
//               "tag" shows them another custom command privately.

import { Setting } from "../settings/guildSettings.js";
import { ceilingFor } from "../dashboard/public/planLimits.js";

// The most any plan allows; each server's own limit is limitOf(guildId, "tags") (plans/plans.js).
export const MAX_TAGS = ceilingFor("tags");
export const MAX_TAG_NAME_LENGTH = 32;
export const MAX_TAG_LENGTH = 2000;
// Lowercase letters (any alphabet), digits and dashes, like slash command names.
const TAG_NAME = /^[\p{Ll}\p{Lo}\p{N}-]{1,32}$/u;

// "Download Link" -> "download-link"; undefined if it can't be a tag name.
export function cleanTagName(text) {
  const name = String(text ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/^-+|-+$/g, "");
  return TAG_NAME.test(name) ? name : undefined;
}

// What staff typed, ready to save: Windows new lines made plain, trimmed.
export const cleanTagContent = (text) => String(text ?? "").replace(/\r\n?/g, "\n").trim();

// The server's tags, with anything malformed dropped.
export function tagsOf(guildSettings, guildId) {
  const saved = guildSettings.get(guildId, Setting.TAGS);
  return Array.isArray(saved)
    ? saved.filter((tag) => tag && typeof tag.name === "string" && typeof tag.content === "string")
    : [];
}

export const sortTags = (tags) => [...tags].sort((a, b) => a.name.localeCompare(b.name));

export const MAX_TAG_BUTTONS = 3;
export const MAX_TAG_ROLES = 10;
export const MAX_TAG_CHANNELS = 10;
export const MAX_BUTTON_LABEL = 80; // Discord button labels
export const MAX_BUTTON_URL = 512; // Discord link buttons
export const TAG_BUTTON_KINDS = ["link", "role", "tag"];
// Custom IDs of a command's buttons: tagbtn:r:<role id> and tagbtn:t:<command name>.
export const TAG_BUTTON_PREFIX = "tagbtn:";

const HTTPS_URL = /^https:\/\/[^\s<>"']+$/;
const idList = (value) => (Array.isArray(value) ? [...new Set(value.filter((id) => typeof id === "string"))] : []);

// A command's roles, channels and buttons as saved, tidied. Returns only the
// keys in use: { roleIds?, channelIds?, buttons? }. `problem(text)` is called
// for anything that can't be saved (it should throw); without the checks
// (roleOk, channelOk, grantable, tagExists) everything well-formed passes.
export function cleanTagExtras(tag, { problem = () => {}, roleOk = () => true, channelOk = () => true, grantable = () => true, tagExists = () => true } = {}) {
  const extras = {};
  const name = tag?.name ?? "";
  const roleIds = idList(tag?.roleIds);
  if (roleIds.length > MAX_TAG_ROLES || !roleIds.every(roleOk)) {
    problem(`"${name}": pick up to ${MAX_TAG_ROLES} roles from this server for who can use it.`);
  } else if (roleIds.length > 0) {
    extras.roleIds = roleIds;
  }
  const channelIds = idList(tag?.channelIds);
  if (channelIds.length > MAX_TAG_CHANNELS || !channelIds.every(channelOk)) {
    problem(`"${name}": pick up to ${MAX_TAG_CHANNELS} text channels from this server for where it can be used.`);
  } else if (channelIds.length > 0) {
    extras.channelIds = channelIds;
  }
  const given = Array.isArray(tag?.buttons) ? tag.buttons : [];
  if (given.length > MAX_TAG_BUTTONS) {
    problem(`"${name}": a custom command has at most ${MAX_TAG_BUTTONS} buttons.`);
    return extras;
  }
  const buttons = [];
  for (const button of given) {
    const label = typeof button?.label === "string" ? button.label.replace(/\s+/g, " ").trim() : "";
    const value = typeof button?.value === "string" ? button.value.trim() : "";
    if (!label || label.length > MAX_BUTTON_LABEL) {
      problem(`"${name}": each button needs a label of 1 to ${MAX_BUTTON_LABEL} characters.`);
    } else if (!TAG_BUTTON_KINDS.includes(button.kind)) {
      problem(`"${name}": the "${label}" button has an unknown action.`);
    } else if (button.kind === "link" && !(HTTPS_URL.test(value) && value.length <= MAX_BUTTON_URL)) {
      problem(`"${name}": the "${label}" button needs an address that starts with https://.`);
    } else if (button.kind === "role" && !(roleOk(value) && grantable(value))) {
      problem(`"${name}": the "${label}" button needs a role from this server that isn't a bot's role or a role with moderator permissions.`);
    } else if (button.kind === "tag" && !(cleanTagName(value) && cleanTagName(value) !== name && tagExists(cleanTagName(value)))) {
      problem(`"${name}": the "${label}" button needs the name of another custom command.`);
    } else {
      buttons.push({ label, kind: button.kind, value: button.kind === "tag" ? cleanTagName(value) : value });
    }
  }
  const targets = buttons.filter((button) => button.kind !== "link").map((button) => `${button.kind}:${button.value}`);
  if (new Set(targets).size !== targets.length) {
    problem(`"${name}": two buttons do the same thing.`);
  } else if (buttons.length > 0) {
    extras.buttons = buttons;
  }
  return extras;
}

// Whether a member may post a command here: { ok: true }, or { ok: false,
// reason: "role" | "channel" }. `roleIds` are the member's roles; `channelIds`
// the channel's own ID and, for a thread, its parent's.
export function tagAllowed(tag, { roleIds = [], channelIds = [] } = {}) {
  if (tag.roleIds?.length > 0 && !tag.roleIds.some((id) => roleIds.includes(id))) {
    return { ok: false, reason: "role" };
  }
  if (tag.channelIds?.length > 0 && !tag.channelIds.some((id) => channelIds.includes(id))) {
    return { ok: false, reason: "channel" };
  }
  return { ok: true };
}

// A command's buttons as Discord components (one row), or [] without any.
export function tagComponents(tag) {
  const buttons = (tag.buttons ?? []).slice(0, MAX_TAG_BUTTONS);
  if (buttons.length === 0) {
    return [];
  }
  return [
    {
      type: 1,
      components: buttons.map((button) =>
        button.kind === "link"
          ? { type: 2, style: 5, label: button.label, url: button.value }
          : { type: 2, style: button.kind === "role" ? 1 : 2, label: button.label, custom_id: `${TAG_BUTTON_PREFIX}${button.kind === "role" ? "r" : "t"}:${button.value}` },
      ),
    },
  ];
}
