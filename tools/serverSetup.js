// Builds a Discord server from a layout (see tools/supportServerLayout.js)
// through the bot's REST API. Safe to run again: it finds roles and channels by
// name, creates what's missing, fixes what differs and never deletes anything.
// Overwrites for roles and members the layout doesn't mention are kept.
//
// `api` is { get, post, patch, put }(path, body) returning Discord's JSON, so
// tests can pass a fake server. With dryRun, nothing is written and every
// change is only logged.

import { PermissionFlagsBits, SnowflakeUtil } from "discord.js";
import { ChannelKind } from "./supportServerLayout.js";

export const ChannelType = Object.freeze({ TEXT: 0, VOICE: 2, CATEGORY: 4, ANNOUNCEMENT: 5, FORUM: 15 });
const KIND_TYPE = { [ChannelKind.TEXT]: ChannelType.TEXT, [ChannelKind.VOICE]: ChannelType.VOICE, [ChannelKind.ANNOUNCEMENT]: ChannelType.ANNOUNCEMENT, [ChannelKind.FORUM]: ChannelType.FORUM };
// Types a layout channel may already have and still be the same channel.
const SAME_FAMILY = { [ChannelType.TEXT]: [ChannelType.TEXT, ChannelType.ANNOUNCEMENT], [ChannelType.ANNOUNCEMENT]: [ChannelType.ANNOUNCEMENT, ChannelType.TEXT], [ChannelType.FORUM]: [ChannelType.FORUM, ChannelType.TEXT], [ChannelType.VOICE]: [ChannelType.VOICE] };
const OverwriteType = Object.freeze({ ROLE: 0, MEMBER: 1 });

// Discord guild settings: at least Medium verification (account older than
// 5 minutes), scan media from everyone, notify on mentions only.
const VERIFICATION_MEDIUM = 2;
const CONTENT_FILTER_ALL = 2;
const NOTIFY_MENTIONS = 1;
const SUPPRESS_EMBEDS = 1 << 2;
// How far back a channel is searched for the message Rabble posted.
const MESSAGES_CHECKED = 50;

export class SetupError extends Error {}

export const bitsOf = (names = []) => names.reduce((bits, name) => {
  const bit = PermissionFlagsBits[name];
  if (bit === undefined) throw new SetupError(`Unknown permission "${name}" in the layout.`);
  return bits | bit;
}, 0n);

const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const hex = (color) => `#${color.toString(16).padStart(6, "0")}`;
const byPosition = (a, b) => a.position - b.position || (isRealId(a.id) && isRealId(b.id) ? (BigInt(a.id) < BigInt(b.id) ? -1 : 1) : String(a.id).localeCompare(String(b.id)));
const isRealId = (id) => /^\d{15,25}$/.test(String(id));

// Merges overwrite lists: later entries win where they disagree.
function mergeOverwrites(lists) {
  const merged = new Map();
  for (const entry of lists.flat()) {
    const current = merged.get(entry.target) ?? { allow: new Set(), deny: new Set() };
    for (const name of entry.allow ?? []) { current.allow.add(name); current.deny.delete(name); }
    for (const name of entry.deny ?? []) { current.deny.add(name); current.allow.delete(name); }
    merged.set(entry.target, current);
  }
  return merged;
}

const overwriteKey = (list) => JSON.stringify(
  list.map((o) => [String(o.id), Number(o.type), String(BigInt(o.allow ?? 0)), String(BigInt(o.deny ?? 0))]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
);

export async function setupServer({ api, guildId, layout, dashboardUrl = "https://rabble.bot", community = true, dryRun = false, log = console.log }) {
  if (!isRealId(guildId)) throw new SetupError(`"${guildId}" isn't a server ID. In Discord, turn on Developer Mode, right-click the server icon and pick Copy Server ID.`);
  const summary = { created: 0, updated: 0, warnings: [], guildId, supporterRoleId: null };
  const warn = (text) => { summary.warnings.push(text); log(`  ! ${text}`); };
  let fakeIds = 0;
  const change = async (kind, text, run, fake) => {
    summary[kind === "create" ? "created" : "updated"] += 1;
    log(`  ${dryRun ? "would " : ""}${text}`);
    if (dryRun) return typeof fake === "function" ? fake(`new-${(fakeIds += 1)}`) : fake;
    return run();
  };

  // ---- Who the bot is and what it may do ---------------------------------
  const me = await api.get("/users/@me");
  const guild = await api.get(`/guilds/${guildId}`);
  const member = await api.get(`/guilds/${guildId}/members/${me.id}`);
  let roles = guild.roles;
  const everyone = roles.find((role) => role.id === guildId);
  const myRoles = roles.filter((role) => member.roles.includes(role.id));
  const myPermissions = [everyone, ...myRoles].reduce((bits, role) => bits | BigInt(role.permissions), 0n);
  if (guild.owner_id !== me.id && !(myPermissions & PermissionFlagsBits.Administrator)) {
    throw new SetupError(
      `${me.username} needs Administrator in "${guild.name}" for the setup (it creates roles with permissions it doesn't have itself). `
      + "Server Settings > Roles > Rabble: switch on Administrator and drag Rabble to the top of the list, then run this again. You can switch Administrator off afterwards.",
    );
  }
  // Rabble's highest role, looked up again whenever the roles are re-read.
  const myTopId = myRoles.reduce((top, role) => (role.position > (top?.position ?? 0) ? role : top), null)?.id;
  const canEdit = (role) => role.position < (roles.find((r) => r.id === myTopId)?.position ?? 0);
  log(`Setting up "${guild.name}" (${guildId}) as ${me.username}${dryRun ? " (dry run, nothing is changed)" : ""}`);

  // ---- Roles --------------------------------------------------------------
  log("\nRoles");
  const everyoneBits = bitsOf(layout.EVERYONE_PERMISSIONS);
  if (BigInt(everyone.permissions) !== everyoneBits) {
    await change("update", "set @everyone's permissions (no @everyone pings, no private threads)", () => api.patch(`/guilds/${guildId}/roles/${guildId}`, { permissions: String(everyoneBits) }));
  }
  const roleIds = new Map();
  for (const spec of layout.ROLES) {
    const body = { name: spec.name, permissions: String(bitsOf(spec.permissions)), color: spec.color, hoist: spec.hoist, mentionable: false };
    const existing = roles.find((role) => !role.managed && sameName(role.name, spec.name));
    if (!existing) {
      const created = await change("create", `create role ${spec.name}${spec.color ? ` (${hex(spec.color)})` : ""}`, () => api.post(`/guilds/${guildId}/roles`, body), (id) => ({ id, ...body, position: 1 }));
      roles = [...roles, created];
      roleIds.set(spec.name, created.id);
      continue;
    }
    roleIds.set(spec.name, existing.id);
    if (!canEdit(existing)) {
      warn(`${existing.name} is above Rabble's role, so it was left as it is. Drag Rabble above it to let the setup manage it.`);
      continue;
    }
    const differs = BigInt(existing.permissions) !== BigInt(body.permissions) || existing.color !== body.color || existing.hoist !== body.hoist;
    if (differs) await change("update", `fix role ${existing.name} (permissions, color or display)`, () => api.patch(`/guilds/${guildId}/roles/${existing.id}`, { permissions: body.permissions, color: body.color, hoist: body.hoist }));
  }
  summary.supporterRoleId = roleIds.get(layout.SUPPORTER_ROLE) ?? null;

  // Order: the layout's roles right under Rabble, top to bottom, then any
  // other roles below Rabble in their current order.
  if (!dryRun) roles = await api.get(`/guilds/${guildId}/roles`);
  const below = roles.filter((role) => role.id !== guildId && canEdit(role)).sort(byPosition).reverse();
  const ours = layout.ROLES.map((spec) => below.find((role) => role.id === roleIds.get(spec.name))).filter(Boolean);
  const wanted = [...ours, ...below.filter((role) => !ours.includes(role))];
  if (wanted.some((role, index) => role !== below[index])) {
    const positions = wanted.map((role, index) => ({ id: role.id, position: wanted.length - index }));
    await change("update", "put the roles in order under Rabble", () => api.patch(`/guilds/${guildId}/roles`, positions));
  }

  // ---- Channels -----------------------------------------------------------
  let channels = await api.get(`/guilds/${guildId}/channels`);
  const claimed = new Set();
  const targetOf = (target) => {
    if (target === "@everyone") return { id: guildId, type: OverwriteType.ROLE };
    if (target === "@bot") return { id: me.id, type: OverwriteType.MEMBER };
    const id = roleIds.get(target);
    if (!id) throw new SetupError(`The layout gives permissions to "${target}", which isn't one of its roles.`);
    return { id, type: OverwriteType.ROLE };
  };
  // The full overwrite list for a channel: ours, plus anyone else's already there.
  const overwritesFor = (lists, existing = []) => {
    const ourList = [...mergeOverwrites(lists)].map(([target, { allow, deny }]) => ({ ...targetOf(target), allow: String(bitsOf([...allow])), deny: String(bitsOf([...deny])) }));
    const ourIds = new Set(ourList.map((o) => o.id));
    return [...ourList, ...existing.filter((o) => !ourIds.has(o.id)).map(({ id, type, allow, deny }) => ({ id, type, allow, deny }))];
  };
  const findChannel = (names, types, parentId) => {
    const matches = channels.filter((c) => !claimed.has(c.id) && types.includes(c.type) && names.some((name) => sameName(c.name, name)));
    return matches.find((c) => c.parent_id === parentId) ?? matches[0];
  };
  const isCommunity = () => (guild.features ?? []).includes("COMMUNITY");

  const categoriesDone = new Map();
  const ensureCategory = async (spec) => {
    if (categoriesDone.has(spec.name)) return categoriesDone.get(spec.name);
    const overwrites = overwritesFor([spec.overwrites]);
    let category = findChannel([spec.name], [ChannelType.CATEGORY]);
    if (!category) {
      category = await change("create", `create category ${spec.name}`, () => api.post(`/guilds/${guildId}/channels`, { name: spec.name, type: ChannelType.CATEGORY, permission_overwrites: overwrites }), (id) => ({ id, name: spec.name, type: ChannelType.CATEGORY, position: 999 }));
      channels = [...channels, category];
    } else {
      const full = overwritesFor([spec.overwrites], category.permission_overwrites);
      if (overwriteKey(full) !== overwriteKey(category.permission_overwrites ?? [])) {
        await change("update", `fix permissions of ${spec.name}`, () => api.patch(`/channels/${category.id}`, { permission_overwrites: full }));
      }
    }
    claimed.add(category.id);
    categoriesDone.set(spec.name, category);
    return category;
  };

  const ensureChannel = async (categorySpec, category, spec) => {
    let type = KIND_TYPE[spec.kind];
    if (type === ChannelType.ANNOUNCEMENT && !isCommunity()) type = ChannelType.TEXT;
    if (type === ChannelType.FORUM && !isCommunity()) type = ChannelType.TEXT;
    const lists = [categorySpec.overwrites, spec.overwrites ?? []];
    const forum = type === ChannelType.FORUM;
    const tags = forum ? (spec.tags ?? []).map((tag) => ({ name: tag.name, moderated: tag.moderated, emoji_name: tag.emoji })) : undefined;
    const label = spec.kind === ChannelKind.VOICE ? `🔊 ${spec.name}` : `#${spec.name}`;
    let channel = findChannel([spec.name, ...(spec.aliases ?? [])], SAME_FAMILY[KIND_TYPE[spec.kind]], category.id);

    if (!channel) {
      const body = {
        name: spec.name, type, parent_id: isRealId(category.id) ? category.id : undefined, permission_overwrites: overwritesFor(lists),
        ...(spec.topic && type !== ChannelType.VOICE ? { topic: spec.topic } : {}),
        ...(spec.slowmode ? { rate_limit_per_user: spec.slowmode } : {}),
        ...(forum ? { available_tags: tags, ...(spec.reaction ? { default_reaction_emoji: { emoji_name: spec.reaction } } : {}) } : {}),
      };
      const fake = (id) => ({ id, ...body, parent_id: category.id, position: 999 });
      try {
        channel = await change("create", `create ${label} in ${categorySpec.name}${type !== KIND_TYPE[spec.kind] ? " (as a text channel: needs Community)" : ""}`, () => api.post(`/guilds/${guildId}/channels`, body), fake);
      } catch (error) {
        if (type === ChannelType.TEXT) throw error;
        warn(`Couldn't create ${label} as a ${spec.kind} channel (${error.message}), so it's a text channel.`);
        const { available_tags: _tags, default_reaction_emoji: _emoji, ...text } = body;
        channel = await change("create", `create ${label} as a text channel`, () => api.post(`/guilds/${guildId}/channels`, { ...text, type: ChannelType.TEXT }), fake);
      }
      channels = [...channels, channel];
      claimed.add(channel.id);
      return { channel, created: true };
    }

    claimed.add(channel.id);
    const patch = {};
    if (!sameName(channel.name, spec.name)) patch.name = spec.name;
    if (channel.parent_id !== category.id && isRealId(category.id)) patch.parent_id = category.id;
    if (type === ChannelType.ANNOUNCEMENT && channel.type === ChannelType.TEXT) patch.type = ChannelType.ANNOUNCEMENT;
    if (spec.topic && channel.type !== ChannelType.VOICE && (channel.topic ?? "") !== spec.topic) patch.topic = spec.topic;
    if ((spec.slowmode ?? 0) !== (channel.rate_limit_per_user ?? 0) && channel.type !== ChannelType.VOICE) patch.rate_limit_per_user = spec.slowmode ?? 0;
    const full = overwritesFor(lists, channel.permission_overwrites);
    if (overwriteKey(full) !== overwriteKey(channel.permission_overwrites ?? [])) patch.permission_overwrites = full;
    if (channel.type === ChannelType.FORUM && tags) {
      // Keep tags someone added in Discord; add the layout's missing ones.
      const have = channel.available_tags ?? [];
      const missing = tags.filter((tag) => !have.some((t) => sameName(t.name, tag.name)));
      if (missing.length) patch.available_tags = [...have, ...missing];
    }
    if (Object.keys(patch).length) {
      const what = Object.keys(patch).map((key) => ({ parent_id: "category", permission_overwrites: "permissions", rate_limit_per_user: "slowmode", available_tags: "tags", type: "type: announcement" })[key] ?? key);
      await change("update", `fix ${label} (${what.join(", ")})`, () => api.patch(`/channels/${channel.id}`, patch));
    }
    return { channel, created: false };
  };

  // Community needs its rules and updates channels first, and announcement
  // channels and forums need Community.
  log("\nChannels");
  const placed = new Map();
  const place = async (categorySpec, spec) => {
    if (placed.has(spec.name)) return placed.get(spec.name);
    const category = await ensureCategory(categorySpec);
    const result = await ensureChannel(categorySpec, category, spec);
    placed.set(spec.name, result);
    return result;
  };
  const special = (flag) => layout.CATEGORIES.flatMap((c) => c.channels.filter((ch) => ch[flag]).map((ch) => [c, ch]))[0];
  const [rulesCategory, rulesSpec] = special("rules") ?? [];
  const [updatesCategory, updatesSpec] = special("updates") ?? [];

  if (community && rulesSpec && updatesSpec) {
    const rules = (await place(rulesCategory, rulesSpec)).channel;
    const updates = (await place(updatesCategory, updatesSpec)).channel;
    const settings = {};
    if ((guild.verification_level ?? 0) < VERIFICATION_MEDIUM) settings.verification_level = VERIFICATION_MEDIUM;
    if ((guild.explicit_content_filter ?? 0) !== CONTENT_FILTER_ALL) settings.explicit_content_filter = CONTENT_FILTER_ALL;
    if ((guild.default_message_notifications ?? 0) !== NOTIFY_MENTIONS) settings.default_message_notifications = NOTIFY_MENTIONS;
    if (!isCommunity()) settings.features = [...(guild.features ?? []), "COMMUNITY"];
    if (guild.rules_channel_id !== rules.id) settings.rules_channel_id = rules.id;
    if (guild.public_updates_channel_id !== updates.id) settings.public_updates_channel_id = updates.id;
    if (Object.keys(settings).length) {
      log("\nServer settings");
      const text = settings.features ? `turn on Community (rules in #${rulesSpec.name}, Discord's notices in #${updatesSpec.name}, Medium verification, scan media from everyone)` : "fix Community settings (rules channel, updates channel, verification, media scan, notifications)";
      try {
        await change("update", text, () => api.patch(`/guilds/${guildId}`, settings));
        if (settings.features) guild.features = settings.features;
      } catch (error) {
        warn(`Couldn't turn on Community (${error.message}). Announcement channels and forums are made as text channels. Turn it on in Server Settings > Enable Community, then run this again.`);
      }
      log("\nChannels");
    }
  }

  for (const categorySpec of layout.CATEGORIES) {
    await ensureCategory(categorySpec);
    for (const spec of categorySpec.channels) await place(categorySpec, spec);
  }

  // Order: the layout's categories first, each with its channels in layout
  // order, then everything else as it was.
  if (!dryRun) channels = await api.get(`/guilds/${guildId}/channels`);
  const idOfName = (name, type) => channels.find((c) => claimed.has(c.id) && (type === ChannelType.CATEGORY ? c.type === type : c.type !== ChannelType.CATEGORY) && sameName(c.name, name))?.id;
  const positions = [];
  const order = (current, wantedIds) => {
    const sorted = [...current].sort(byPosition);
    const want = [...wantedIds.map((id) => sorted.find((c) => c.id === id)).filter(Boolean), ...sorted.filter((c) => !wantedIds.includes(c.id))];
    if (want.some((c, index) => c !== sorted[index])) want.forEach((c, index) => positions.push({ id: c.id, position: index }));
  };
  const categories = channels.filter((c) => c.type === ChannelType.CATEGORY);
  order(categories, layout.CATEGORIES.map((spec) => idOfName(spec.name, ChannelType.CATEGORY)));
  for (const categorySpec of layout.CATEGORIES) {
    const categoryId = idOfName(categorySpec.name, ChannelType.CATEGORY);
    const inside = channels.filter((c) => c.parent_id === categoryId && c.type !== ChannelType.CATEGORY);
    // Discord lists voice channels after text ones by itself; order each group.
    const voice = (c) => c.type === ChannelType.VOICE;
    const ids = categorySpec.channels.map((spec) => placed.get(spec.name)?.channel.id);
    order(inside.filter((c) => !voice(c)), ids);
    order(inside.filter(voice), ids);
  }
  if (positions.length && !positions.some((p) => !isRealId(p.id))) {
    await change("update", "put the categories and channels in order", () => api.patch(`/guilds/${guildId}/channels`, positions));
  } else if (dryRun && layout.CATEGORIES.some((spec) => !isRealId(idOfName(spec.name, ChannelType.CATEGORY) ?? "x"))) {
    log("  would put the categories and channels in order");
  }
  const leftover = channels.filter((c) => !claimed.has(c.id) && !(c.parent_id && claimed.has(c.parent_id)));
  if (leftover.length) log(`\nLeft as they were (not in the layout): ${leftover.map((c) => (c.type === ChannelType.CATEGORY ? c.name : `#${c.name}`)).join(", ")}`);

  // ---- Onboarding ---------------------------------------------------------
  if (isCommunity() && layout.ONBOARDING_PROMPTS?.length) {
    log("\nOnboarding");
    const current = await api.get(`/guilds/${guildId}/onboarding`).catch(() => null);
    if (current?.enabled) {
      log("  already on, left as it is");
    } else {
      const publicSpecs = layout.CATEGORIES
        .filter((spec) => !mergeOverwrites([spec.overwrites]).get("@everyone")?.deny.has("ViewChannel"))
        .flatMap((spec) => spec.channels.filter((ch) => !mergeOverwrites([spec.overwrites, ch.overwrites ?? []]).get("@everyone")?.deny.has("ViewChannel")));
      const publicChannels = publicSpecs.map((spec) => placed.get(spec.name)?.channel.id).filter(isRealId);
      const kept = (current?.prompts ?? []).filter((prompt) => !layout.ONBOARDING_PROMPTS.some((p) => sameName(p.title, prompt.title)));
      const prompts = [
        ...kept,
        ...layout.ONBOARDING_PROMPTS.map((prompt) => ({
          id: SnowflakeUtil.generate().toString(), type: 0, title: prompt.title, single_select: prompt.singleSelect, required: prompt.required, in_onboarding: true,
          options: prompt.options.map((option) => ({
            id: SnowflakeUtil.generate().toString(), title: option.title, description: option.description, emoji_name: option.emoji,
            role_ids: option.roles.map((name) => roleIds.get(name)).filter(Boolean), channel_ids: [],
          })),
        })),
      ];
      try {
        await change("update", `switch on Onboarding (${publicSpecs.length} default channels, ping roles to pick)`, () => api.put(`/guilds/${guildId}/onboarding`, { prompts, default_channel_ids: publicChannels, enabled: true, mode: 0 }));
      } catch (error) {
        warn(`Couldn't switch on Onboarding (${error.message}). Set it up in Server Settings > Onboarding.`);
      }
    }
  }

  // ---- First messages -----------------------------------------------------
  // Posted into an empty channel. On later runs, the message Rabble posted
  // there is edited to match the layout and the current dashboard address.
  // Messages by anyone else are never touched.
  const messages = layout.CATEGORIES.flatMap((c) => c.channels).filter((spec) => spec.message && layout.MESSAGES?.[spec.message]);
  if (messages.length) {
    log(`\nMessages (links go to ${dashboardUrl})`);
    if (/cedartechsolutions|rumbleverse/i.test(dashboardUrl)) warn(`DASHBOARD_URL is still ${dashboardUrl}. Set it to https://rabble.bot in .env and run this again to update the links.`);
    const linkTo = (name) => {
      const id = placed.get(name)?.channel.id;
      return id && isRealId(id) ? `<#${id}>` : `#${name}`;
    };
    for (const spec of messages) {
      const { channel, created } = placed.get(spec.name);
      const content = layout.MESSAGES[spec.message].replaceAll("{dashboard}", dashboardUrl).replace(/\{#([\w-]+)\}/g, (_, name) => linkTo(name));
      if (content.length > 2000) throw new SetupError(`The ${spec.message} message is ${content.length} characters; Discord allows 2,000.`);
      const recent = created ? [] : await api.get(`/channels/${channel.id}/messages?limit=${MESSAGES_CHECKED}`);
      // Newest first from Discord, so the last of Rabble's is the one it posted first.
      const mine = recent.filter((message) => message.author?.id === me.id).at(-1);
      const body = { content, allowed_mentions: { parse: [] }, flags: SUPPRESS_EMBEDS };
      if (mine) {
        if (mine.content !== content) await change("update", `update the ${spec.message} message in #${spec.name}`, () => api.patch(`/channels/${channel.id}/messages/${mine.id}`, body));
      } else if (!recent.length) {
        await change("create", `post the ${spec.message} message in #${spec.name}`, () => api.post(`/channels/${channel.id}/messages`, body));
      } else {
        log(`  #${spec.name} already has messages that Rabble didn't post, so none was added`);
      }
    }
  }

  return summary;
}
