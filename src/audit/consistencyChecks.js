// /serveraudit's tidiness checks (audit/serverAudit.js calls this): permissions
// repeated across roles, cosmetic roles that carry permissions, channel
// permission entries that do nothing, and categories out of step with their
// channels. Most come with a repair (audit/repairs.js) that changes nobody's
// access; the ones that do change access say so.

import { Setting } from "../settings/guildSettings.js";
import { inertBits, labelsIn, nodesIn } from "./permissionNodes.js";

const CATEGORY = 4;
// Role names that are about looks, pings or progress, not about what a member may do.
const COLOURS = "red|orange|yellow|green|blue|purple|violet|pink|black|white|grey|gray|brown|cyan|teal|magenta|lime|gold|silver|crimson|lavender|mint|peach|navy|maroon|turquoise|indigo|coral|rose|sky blue|aqua";
const COSMETIC_NAME = new RegExp(
  `^(?:(?:light |dark |pastel |hot |neon )?(?:${COLOURS})|(?:level|lvl|lv|tier|rank)\\s*\\d+|(?:he|she|they|it|any|ask)\\s*/\\s*\\w+(?:\\s*/\\s*\\w+)?|.*\\b(?:pings?|notifs?|notifications?|alerts?)|(?:pc|xbox|playstation|ps[45]|switch|mobile|steam|epic)|(?:na|eu|asia|oce|sa|africa|europe|north america|south america|oceania))$`,
  "i",
);

const signature = (overwrites) =>
  [...overwrites]
    .filter((entry) => entry.allow !== 0n || entry.deny !== 0n)
    .map((entry) => `${entry.id}:${entry.allow}:${entry.deny}`)
    .sort()
    .join("|");

export function consistencyChecks({ snapshot, add, pass, Severity, Area, h }) {
  const { guild, roles, channels } = snapshot;
  const settings = snapshot.rabble?.settings ?? {};
  const everyone = roles.find((role) => role.id === guild.id);
  if (!everyone) {
    return;
  }
  const all = [...h.CRITICAL_PERMISSIONS, ...h.STAFF_PERMISSIONS];
  const namesOf = labelsIn;
  const count = (bits) => nodesIn(bits).length;
  const human = roles.filter((role) => role.id !== guild.id && !role.managed);
  const roleById = new Map(roles.map((role) => [role.id, role]));
  const everyoneAdmin = h.isAdmin(everyone.permissions);
  const byPosition = (a, b) => b.position - a.position;

  // --- Permissions repeated on roles -------------------------------------------------

  const admin = h.bit("Administrator");
  // What a role lists for nothing: what @everyone gives anyway, or, on an
  // Administrator role, everything besides Administrator.
  const surplus = (role) => (h.isAdmin(role.permissions) ? role.permissions & ~admin : role.permissions & everyone.permissions);
  const repeated = human.filter((role) => nodesIn(surplus(role)).length > 0).sort(byPosition);
  if (repeated.length > 0 && !everyoneAdmin) {
    add(
      Severity.LOW,
      Area.ROLES,
      "repeated-role-permissions",
      `${h.plural(repeated.length, "role")} repeat permissions ${repeated.every((role) => h.isAdmin(role.permissions)) ? "Administrator already includes" : "@everyone already gives"}`,
      "Every member has these through @everyone, and Administrator already includes every permission, so listing them on a role too does nothing. It also hides a trap: switch one off for @everyone later, or take Administrator away, and these roles quietly keep it.",
      "Clear them from each role, so a role only lists what it adds. Nobody gains or loses anything.",
      repeated.map((role) => `${h.roleLabel(role)}: ${count(surplus(role))} repeated (${h.isAdmin(role.permissions) ? "Administrator already includes " : ""}${namesOf(surplus(role))})`),
      repeated.map((role) => ({ op: "roleRemove", roleId: role.id, remove: surplus(role), safe: true })),
    );
  } else {
    pass("No role repeats permissions @everyone already gives.");
  }

  const twins = new Map();
  for (const role of human) {
    const extra = role.permissions & ~everyone.permissions;
    if (h.held(role.permissions, all).length > 0) {
      twins.set(String(extra), [...(twins.get(String(extra)) ?? []), role]);
    }
  }
  const sameStaff = [...twins.values()].filter((group) => group.length > 1);
  if (sameStaff.length > 0) {
    add(
      Severity.INFO,
      Area.ROLES,
      "identical-staff-roles",
      `${h.plural(sameStaff.length, "set")} of staff roles with identical permissions`,
      "Roles in a set give exactly the same permissions. That's fine when they differ in rank or channel access, and clutter when they don't.",
      "Merge the ones that mean the same thing, or keep one as the permission role and make the others plain titles.",
      sameStaff.map((group) => `${group.sort(byPosition).map(h.roleLabel).join(", ")}: ${h.names(h.held(group[0].permissions, all))}`),
    );
  }

  // --- Cosmetic roles that carry permissions ---------------------------------------------

  const list = (value) => (Array.isArray(value) ? value : []);
  const known = new Map();
  for (const color of list(settings[Setting.COLORS])) {
    known.set(color?.roleId, "color role");
  }
  for (const reward of list(settings[Setting.LEVELING]?.rewards)) {
    known.set(reward?.roleId, "level reward");
  }
  known.set(settings[Setting.BIRTHDAYS]?.roleId, "birthday role");
  known.set(settings[Setting.WEEKLY_BOARD_ROLE], "weekly top member role");
  const cosmetic = human
    .map((role) => ({ role, why: known.get(role.id) ?? (COSMETIC_NAME.test(h.clean(role.name)) ? "by its name" : null), extra: role.permissions & ~everyone.permissions }))
    .filter((entry) => entry.why && entry.extra !== 0n && !everyoneAdmin)
    .sort((a, b) => byPosition(a.role, b.role));
  if (cosmetic.length > 0) {
    const strong = cosmetic.some((entry) => h.held(entry.extra, all).length > 0);
    add(
      strong ? Severity.MEDIUM : Severity.LOW,
      Area.ROLES,
      "cosmetic-role-permissions",
      `${h.plural(cosmetic.length, "cosmetic role")} carry permissions`,
      "Roles for colors, levels, pings, pronouns, platforms or regions should only label a member. These also give permissions @everyone doesn't have, so picking a color or reaching a level changes what someone can do.",
      "Clear their permissions. Holders lose the extras listed. If one is on purpose (a level that unlocks images), leave it.",
      cosmetic.map((entry) => `${h.roleLabel(entry.role)} (${entry.why}): ${namesOf(entry.extra)}`),
      cosmetic.map((entry) => ({ op: "roleRemove", roleId: entry.role.id, remove: entry.role.permissions })),
    );
  } else {
    pass("No cosmetic role (color, level, ping, pronoun, platform, region) carries extra permissions.");
  }

  // --- Channel permission entries that do nothing --------------------------------------------

  const items = [];
  const repair = [];
  let entries = 0;
  // A synced channel has its category's entries: it is reported once, on the
  // category, and the fix is applied to the category and every channel synced
  // with it, so they stay in sync.
  const syncedWith = (category) => channels.filter((child) => child.parentId === category.id && child.synced === true);
  for (const channel of channels) {
    if (channel.synced === true) {
      continue;
    }
    const followers = channel.type === CATEGORY ? syncedWith(channel) : [];
    const inert = inertBits(channel);
    const own = channel.overwrites.find((entry) => entry.id === guild.id);
    const everyoneDeny = own?.deny ?? 0n;
    const roleDenies = channel.overwrites.filter((entry) => entry.type === "role" && entry.id !== guild.id).reduce((bits, entry) => bits | entry.deny, 0n);
    for (const entry of channel.overwrites) {
      const target = entry.type === "member" ? `member ${entry.id}` : entry.id === guild.id ? "@everyone" : roleById.has(entry.id) ? h.roleLabel(roleById.get(entry.id)) : `deleted role ${entry.id}`;
      const note = (text, op) => {
        entries += 1;
        items.push(`${h.channelLabel(channel)}${followers.length > 0 ? ` (and ${h.plural(followers.length, "synced channel")})` : ""}: ${target}: ${text}`);
        for (const place of [channel, ...followers]) {
          repair.push({ channelId: place.id, targetId: entry.id, type: entry.type, safe: true, ...op });
        }
      };
      if (entry.allow === 0n && entry.deny === 0n) {
        note("an empty entry (everything neutral)", { op: "overwriteDelete" });
        continue;
      }
      // Bits that have no effect in this kind of channel, whoever they are for.
      const dead = (entry.allow | entry.deny) & inert;
      if (dead !== 0n) {
        note(`sets ${namesOf(dead)}, which ${channel.type === CATEGORY || (dead & ~inertBits({ type: CATEGORY })) === 0n ? "only count server-wide" : "do nothing in a channel without voice"}`, { op: "overwriteChange", removeAllow: entry.allow & inert, removeDeny: entry.deny & inert });
      }
      if (entry.type === "member") {
        continue;
      }
      const role = roleById.get(entry.id);
      if (!role) {
        note("the role was deleted", { op: "overwriteDelete" });
        continue;
      }
      if (entry.id !== guild.id && h.isAdmin(role.permissions)) {
        note("an Administrator role ignores channel permissions", { op: "overwriteDelete" });
        continue;
      }
      if (everyoneAdmin) {
        continue;
      }
      if (entry.id === guild.id) {
        // Allowing what @everyone has anyway.
        const extra = entry.allow & everyone.permissions;
        if (extra !== 0n) {
          note(`allows ${namesOf(extra)}, which @everyone has anyway`, { op: "overwriteChange", removeAllow: extra });
        }
        continue;
      }
      // Denying what the channel already denies everyone.
      const deniedTwice = entry.deny & everyoneDeny;
      // Allowing what the role has anyway and nothing in the channel takes away.
      const allowedAnyway = entry.allow & (everyone.permissions | role.permissions) & ~everyoneDeny & ~roleDenies;
      if (deniedTwice !== 0n || allowedAnyway !== 0n) {
        note(
          [deniedTwice !== 0n ? `denies ${namesOf(deniedTwice)}, already denied for @everyone here` : null, allowedAnyway !== 0n ? `allows ${namesOf(allowedAnyway)}, which it has anyway` : null].filter(Boolean).join("; "),
          { op: "overwriteChange", removeDeny: deniedTwice, removeAllow: allowedAnyway },
        );
      }
    }
  }
  if (entries > 0) {
    add(
      Severity.LOW,
      Area.CHANNELS,
      "unneeded-overwrites",
      `${h.plural(entries, "channel permission entry", "channel permission entries")} that do nothing`,
      "Allows for what a role has anyway, denies the channel already applies to everyone, permissions that have no effect in that kind of channel, empty entries, and entries for deleted or Administrator roles. They change nobody's access and make every channel harder to read and to audit.",
      "Reset them to neutral (/). Entries left empty are removed. Nobody gains or loses anything.",
      items,
      repair,
    );
  } else {
    pass("Channel permissions have no entries that do nothing.");
  }

  // --- Categories out of step with their channels ----------------------------------------------

  const mismatch = [];
  const mismatchRepair = [];
  const strays = [];
  const strayRepair = [];
  for (const category of channels.filter((channel) => channel.type === CATEGORY)) {
    const children = channels.filter((channel) => channel.parentId === category.id);
    if (children.length < 2) {
      continue;
    }
    const groups = new Map();
    for (const child of children) {
      const key = signature(child.overwrites);
      groups.set(key, [...(groups.get(key) ?? []), child]);
    }
    const [majorityKey, majority] = [...groups].sort((a, b) => b[1].length - a[1].length)[0];
    const own = signature(category.overwrites);
    if (majorityKey !== own && majority.length > children.length / 2) {
      mismatch.push(`${h.channelLabel(category)}: ${majority.length} of ${children.length} channels share permissions the category doesn't have`);
      mismatchRepair.push({ op: "overwritesSet", channelId: category.id, overwrites: majority[0].overwrites.filter((entry) => entry.allow !== 0n || entry.deny !== 0n), safe: true });
    } else if (majorityKey === own && majority.length < children.length) {
      for (const child of children.filter((entry) => signature(entry.overwrites) !== own)) {
        strays.push(`${h.channelLabel(child)} differs from ${h.channelLabel(category)} (${majority.length} of ${children.length} follow it)`);
        strayRepair.push({ op: "sync", channelId: child.id });
      }
    }
  }
  if (mismatch.length > 0) {
    add(
      Severity.LOW,
      Area.CHANNELS,
      "category-mismatch",
      `${h.plural(mismatch.length, "category", "categories")} don't match most of their channels`,
      "Most channels inside share one set of permissions, but the category has another, so they all show as not synced and a new channel there starts with the wrong permissions.",
      "Give the category the permissions most of its channels share. Those channels then count as synced, and no channel's access changes.",
      mismatch,
      mismatchRepair,
    );
  }
  if (strays.length > 0) {
    add(
      Severity.INFO,
      Area.CHANNELS,
      "category-strays",
      `${h.plural(strays.length, "channel")} don't follow their category`,
      "Most channels in these categories are synced; these have their own permissions. Often on purpose (a read-only channel, a staff corner), sometimes a leftover.",
      "Sync the leftovers with the category. A synced channel takes the category's permissions, so its own are replaced: check the list first.",
      strays,
      strayRepair,
    );
  }
  if (mismatch.length === 0 && strays.length === 0 && channels.some((channel) => channel.type === CATEGORY)) {
    pass("Every category matches the channels inside it.");
  }

  // --- Channels with the same name ---------------------------------------------------------

  const byName = new Map();
  for (const channel of channels.filter((entry) => entry.type !== CATEGORY)) {
    const key = `${channel.type}:${h.clean(channel.name).toLowerCase()}`;
    byName.set(key, [...(byName.get(key) ?? []), channel]);
  }
  const sameName = [...byName.values()].filter((group) => group.length > 1);
  if (sameName.length > 0) {
    add(Severity.LOW, Area.CHANNELS, "duplicate-channels", `${h.plural(sameName.length, "channel name")} used more than once`, "Members and staff can't tell them apart in a mention or a permission list.", "Rename them, or merge the ones that do the same job.", sameName.map((group) => `${h.channelLabel(group[0])} x${group.length}`));
  }
}
