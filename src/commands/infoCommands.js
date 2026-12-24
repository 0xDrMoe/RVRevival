// Cards about a member, their avatar, and a role:
//
//   /userinfo [member] [private]   account age, join date, roles and key permissions
//                                  (both under folds), and a "Bot owner" line on
//                                  the bot's owner
//   /whois [member] [private]      the same as /userinfo, under its other name
//   /avatar [member] [private]     profile picture, server picture and banner, full size
//   /roleinfo role [private]       colour, members, position, settings, key permissions
//
// Everyone can use them. Leave out `member` for yourself. The cards are posted
// in the channel unless `private` is True. Nothing is saved, and mentions in
// the cards never ping.

import { formatVoiceTime, voiceTimeOn } from "../voice/voiceTime.js";
import { botOwnerId } from "../members/botOwner.js";
import { createRoleCounts } from "../members/roleCounts.js";
import { localTime, noTimeZones } from "../members/timeZones.js";
import { EmbedBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { accentColor } from "../branding/branding.js";
import { BRAND_COLOR } from "../guilds/guildJoin.js";
import { createMemberLoader } from "../guilds/memberCache.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { beside, block, card, clip, divider, fold, folds, sendCard, thumbnail, withFlags } from "../messages/cards.js";
import { withDescription } from "./moderation.js";
import { inRabbleServer, worksAnywhere } from "./anywhere.js";

// The permissions worth showing on a card, in this order, with their names.
// Administrator alone is shown when someone has it, since it includes the rest.
export const KEY_PERMISSIONS = [
  ["ManageGuild", "permManageGuild"],
  ["ManageRoles", "permManageRoles"],
  ["ManageChannels", "permManageChannels"],
  ["ManageMessages", "permManageMessages"],
  ["ManageNicknames", "permManageNicknames"],
  ["ManageWebhooks", "permManageWebhooks"],
  ["BanMembers", "permBanMembers"],
  ["KickMembers", "permKickMembers"],
  ["ModerateMembers", "permModerateMembers"],
  ["ViewAuditLog", "permViewAuditLog"],
  ["MentionEveryone", "permMentionEveryone"],
];

// How many role mentions a user card lists under its Roles fold before "and N
// more", and how much text they may take.
const MAX_ROLES_SHOWN = 60;
const ROLES_LIMIT = 1500;
// How many role names fit in the fold's one-line summary.
const ROLE_NAMES_SHOWN = 3;

const seconds = (timestamp) => Math.floor(timestamp / 1000);
const dateLine = (timestamp) => `<t:${seconds(timestamp)}:D> · <t:${seconds(timestamp)}:R>`;
const yesNo = (text, value) => text(value ? "infoYes" : "infoNo");
// "📅 **Created** 3 May 2024", one fact per line. A label that brings its own
// emoji has none in front.
const factLines = (facts) => facts.map(([emoji, label, value]) => `${emoji ? `${emoji} ` : ""}**${label}** ${value}`).join("\n");

// The names of the key permissions in `permissions` (a PermissionsBitField).
export function keyPermissionNames(permissions, text) {
  if (!permissions) {
    return [];
  }
  if (permissions.has(PermissionFlagsBits.Administrator)) {
    return [text("permAdministrator")];
  }
  return KEY_PERMISSIONS.filter(([flag]) => permissions.has(PermissionFlagsBits[flag])).map(([, key]) => text(key));
}

// A member's roles, highest first, without @everyone.
const sortedRoles = (roles, guildId) => [...roles].filter((role) => role.id !== guildId).sort((a, b) => b.position - a.position);

// Role mentions, highest first, without @everyone, at most MAX_ROLES_SHOWN
// and never more than ROLES_LIMIT characters.
export function roleList(roles, text, guildId) {
  const sorted = sortedRoles(roles, guildId);
  if (sorted.length === 0) {
    return text("infoNone");
  }
  const shown = [];
  let length = 0;
  for (const role of sorted.slice(0, MAX_ROLES_SHOWN)) {
    const mention = `<@&${role.id}>`;
    // Leave room for the "and N more" note.
    if (length + mention.length + 1 > ROLES_LIMIT - 40) {
      break;
    }
    shown.push(mention);
    length += mention.length + 1;
  }
  const hidden = sorted.length - shown.length;
  return hidden > 0 ? `${shown.join(" ")} ${text("infoMoreRoles", { count: hidden })}` : shown.join(" ");
}

// The highest few roles by name, for a fold's summary: "Admin, Helper and 4 more".
export function roleNames(roles, text, guildId) {
  const sorted = sortedRoles(roles, guildId);
  const names = sorted.slice(0, ROLE_NAMES_SHOWN).map((role) => role.name);
  const hidden = sorted.length - names.length;
  return hidden > 0 ? `${names.join(", ")} ${text("infoMoreRoles", { count: hidden })}` : names.join(", ");
}

const privateOption = (option) => withDescription(option.setName("private"), "infoPrivateOptionDescription");

// /whois is /userinfo under the name many people try first: same options, same card.
const WHOIS_COMMAND_NAME = "whois";

export function buildUserInfoCommandData(name = "userinfo") {
  const descriptionKey = name === WHOIS_COMMAND_NAME ? "whoisAliasCommandDescription" : "userInfoCommandDescription";
  return withDescription(worksAnywhere(new SlashCommandBuilder().setName(name)), descriptionKey)
    .addUserOption((option) => withDescription(option.setName("member"), "infoMemberOptionDescription"))
    .addBooleanOption(privateOption)
    .toJSON();
}

export function buildAvatarCommandData() {
  return withDescription(worksAnywhere(new SlashCommandBuilder().setName("avatar")), "avatarCommandDescription")
    .addUserOption((option) => withDescription(option.setName("member"), "infoMemberOptionDescription"))
    .addBooleanOption(privateOption)
    .toJSON();
}

export function buildRoleInfoCommandData() {
  return withDescription(new SlashCommandBuilder().setName("roleinfo").setContexts(InteractionContextType.Guild), "roleInfoCommandDescription")
    .addRoleOption((option) => withDescription(option.setName("role"), "roleInfoRoleOptionDescription").setRequired(true))
    .addBooleanOption(privateOption)
    .toJSON();
}

// The user card. `member` is undefined for someone who isn't in the server.
//
//   player                                      [avatar]
//   @player · Captain
//   👑 Server owner, 💎 Boosting since…, ⏳ Timed out…
//   ─────────────────────────────────────────
//   Bot owner, Account created, Joined the server, Local time, Time in voice
//   ▸ Roles (12)          Admin, Helper and 10 more
//   ▸ Key permissions     Ban Members, Kick Members
//   ID: …
//
// `timeZone`: their own time zone (/time set), shown with their local time.
// `ownerId`: the bot's owner (members/botOwner.js), who gets their own line.
// `voiceMs`: their time in this server's voice channels (voice/voiceTime.js),
// shown from one minute up.
// `messages` is { total, lastAt } from Discord's message search, or null
// when it isn't known. `lastAt` is only passed for staff (see memberActivity).
export function buildUserInfoCard({ user, member, guild, language, color, timeZone = null, voiceMs = 0, messages = null, now = Date.now(), ownerId = botOwnerId() }) {
  const text = (key, values) => translate(language, key, values);

  const badges = [];
  if (member && member.id === guild?.ownerId) {
    badges.push(text("userInfoOwner"));
  }
  if (user.bot) {
    badges.push(text("userInfoBot"));
  }
  if (member?.premiumSinceTimestamp) {
    badges.push(text("userInfoBooster", { since: `<t:${seconds(member.premiumSinceTimestamp)}:D>` }));
  }
  if (member?.communicationDisabledUntilTimestamp && member.communicationDisabledUntilTimestamp > Date.now()) {
    badges.push(text("userInfoTimedOut", { until: `<t:${seconds(member.communicationDisabledUntilTimestamp)}:R>` }));
  }
  // Discord says whether a member is server muted or deafened even while they
  // aren't in a voice channel. Unknown (null) shows nothing.
  if (member?.voice?.serverMute === true) {
    badges.push(text("userInfoServerMuted"));
  }
  if (member?.voice?.serverDeaf === true) {
    badges.push(text("userInfoServerDeafened"));
  }
  if (member?.pending) {
    badges.push(text("userInfoPending"));
  }
  // Outside a server that has Rabble there is no server to be a member of.
  if (!member && guild) {
    badges.push(text("userInfoNotMember"));
  }
  const name = member?.nickname ?? user.globalName;
  const avatar = member?.displayAvatarURL?.({ size: 256 }) ?? user.displayAvatarURL?.({ size: 256 }) ?? null;

  const facts = [];
  if (user.id === ownerId) {
    facts.push([null, text("userInfoBotOwner"), text("userInfoBotOwnerAbout")]);
  }
  // The server tag a person wears beside their name, and whether it is this server's.
  const tag = user.primaryGuild?.identityEnabled ? user.primaryGuild.tag : null;
  if (tag) {
    const here = guild && user.primaryGuild.identityGuildId === guild.id ? ` · ${text("userInfoServerTagHere")}` : "";
    facts.push(["🏷️", text("userInfoServerTag"), `\`${String(tag).replace(/`/g, "'")}\`${here}`]);
  }
  facts.push(["📅", text("userInfoCreated"), dateLine(user.createdTimestamp)]);
  if (member?.joinedTimestamp) {
    facts.push(["📥", text("userInfoJoined"), dateLine(member.joinedTimestamp)]);
  }
  if (timeZone) {
    facts.push(["🕒", text("userInfoLocalTime"), `${localTime(timeZone, now, language)} · ${timeZone}`]);
  }
  if (voiceMs >= 60_000) {
    facts.push(["🔊", text("userInfoVoiceTime"), formatVoiceTime(voiceMs)]);
  }
  if (messages?.total > 0) {
    const sent = new Intl.NumberFormat(language).format(messages.total);
    const last = messages.lastAt ? text("userInfoLastMessage", { when: `<t:${seconds(messages.lastAt)}:R>` }) : null;
    facts.push(["💬", text("userInfoMessages"), [sent, last].filter(Boolean).join(" · ")]);
  }

  const roles = member ? [...(member.roles?.cache?.values?.() ?? [])] : [];
  const roleCount = roles.filter((role) => role.id !== guild?.id).length;
  const permissions = member ? keyPermissionNames(member.permissions, text) : [];

  return card({
    color: member?.displayColor || color,
    parts: [
      beside(
        [`## ${clip(user.tag ?? user.username, 100)}`, `<@${user.id}>${name ? ` · ${name}` : ""}`, ...badges].join("\n"),
        avatar ? thumbnail(avatar, { alt: user.tag ?? user.username }) : null,
      ),
      divider(),
      factLines(facts),
      folds(
        member ? fold({ label: text("userInfoRoles", { count: roleCount }), description: roleNames(roles, text, guild.id) || text("infoNone") }, block(roleList(roles, text, guild.id))) : null,
        permissions.length > 0 ? fold({ label: text("infoKeyPermissions"), description: permissions.join(", ") }, block(permissions.map((permission) => `- ${permission}`).join("\n"))) : null,
      ),
      `-# ${text("infoIdFooter", { id: user.id })}`,
    ],
  });
}

// Links to an image in each format Discord offers, like "PNG · WebP · GIF".
export function imageLinks(makeUrl, animated) {
  const formats = [["PNG", "png"], ["JPG", "jpg"], ["WebP", "webp"], ...(animated ? [["GIF", "gif"]] : [])];
  return formats.map(([label, extension]) => `[${label}](${makeUrl({ extension, size: 4096 })})`).join(" · ");
}

// One embed per picture: the profile picture, the server picture (if the
// member set one) and the profile banner (if they have one).
export function buildAvatarEmbeds({ user, member, language, color }) {
  const text = (key, values) => translate(language, key, values);
  const embeds = [];
  const add = (titleKey, makeUrl, hash) => {
    const animated = Boolean(hash?.startsWith("a_"));
    embeds.push(
      new EmbedBuilder()
        .setColor(color)
        .setTitle(text(titleKey, { name: member?.displayName ?? user.globalName ?? user.username }).slice(0, 256))
        .setDescription(imageLinks(makeUrl, animated))
        .setImage(makeUrl({ extension: animated ? "gif" : "png", size: 1024 })),
    );
  };
  add("avatarProfile", (options) => user.displayAvatarURL(options), user.avatar);
  if (member?.avatar) {
    add("avatarServer", (options) => member.avatarURL(options), member.avatar);
  }
  if (user.banner) {
    add("avatarBanner", (options) => user.bannerURL(options), user.banner);
  }
  return embeds;
}

// The role card. `memberCount` is null when the member list couldn't be
// loaded; `complete` says whether the count is exact.
//
//   Moderator                                   [role icon]
//   @Moderator
//   Managed by …
//   ─────────────────────────────────────────
//   Colour, Members, Position, Created, Shown separately, Anyone can mention
//   ▸ Key permissions     Ban Members, Kick Members
//   ID: …
export function buildRoleInfoCard({ role, guild, language, memberCount, complete }) {
  const text = (key, values) => translate(language, key, values);
  const number = (value) => new Intl.NumberFormat(language).format(value);
  const hex = `#${role.color.toString(16).padStart(6, "0")}`;
  const totalRoles = Math.max(1, (guild.roles?.cache?.size ?? 1) - 1);
  const managedBy = role.tags?.botId
    ? text("roleInfoManagedBot", { bot: `<@${role.tags.botId}>` })
    : role.tags?.premiumSubscriberRole
      ? text("roleInfoManagedBoost")
      : role.tags?.integrationId || role.tags?.subscriptionListingId
        ? text("roleInfoManagedIntegration")
        : null;
  const icon = role.iconURL?.({ size: 128 });
  const members =
    memberCount === null ? text("roleInfoMembersUnknown") : complete ? number(memberCount) : text("roleInfoMembersAtLeast", { count: number(memberCount) });
  const permissions = keyPermissionNames(role.permissions, text);

  return card({
    color: role.color || null,
    parts: [
      beside([`## ${clip(role.name, 100)}`, `<@&${role.id}>`, managedBy].filter(Boolean).join("\n"), icon ? thumbnail(icon, { alt: role.name }) : null),
      divider(),
      factLines([
        ["🎨", text("roleInfoColor"), role.color ? hex : text("roleInfoNoColor")],
        ["👥", text("roleInfoMembers"), members],
        // Discord counts positions from the bottom; people read them from the top.
        ["↕️", text("roleInfoPosition"), text("roleInfoPositionValue", { position: number(Math.max(1, totalRoles - role.position + 1)), total: number(totalRoles) })],
        ["📅", text("roleInfoCreated"), dateLine(role.createdTimestamp)],
        ["📌", text("roleInfoHoisted"), yesNo(text, role.hoist)],
        ["🔔", text("roleInfoMentionable"), yesNo(text, role.mentionable)],
      ]),
      folds(
        fold(
          { label: text("infoKeyPermissions"), description: permissions.length > 0 ? permissions.join(", ") : text("infoNone") },
          block(permissions.length > 0 ? permissions.map((permission) => `- ${permission}`).join("\n") : text("infoNone")),
        ),
      ),
      `-# ${text("infoIdFooter", { id: role.id })}`,
    ],
  });
}

// A person's time in a server's voice channels for their card: 0 for bots,
// and where the server switched counting off.
export function voiceMsOf(voiceTime, guildSettings, guildId, user) {
  return voiceTime && !user.bot && voiceTimeOn(guildSettings, guildId) ? voiceTime.totalFor(guildId, user.id) : 0;
}

// How many messages a member has sent in the server, for the user info card.
// Everyone sees the count. When the last one was sent says something about
// channels the person asking may not see, so only staff (Manage Messages) get
// that. Null when there is no search or it can't answer quickly.
export async function memberActivity(messageSearch, interaction, userId) {
  const activity = await messageSearch?.activityOf(interaction.guild, userId);
  if (!activity) {
    return null;
  }
  const staff = Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages));
  return { total: activity.total, lastAt: staff ? activity.lastAt : null };
}

// Options: guildSettings (for the Branding colour), forcedLanguage,
// memberLoader (guilds/memberCache.js; one is made if left out),
// voiceTime (voice/voiceTime.js, for the time in voice on /userinfo),
// messageSearch (moderation/messageSearch.js, for the messages sent on /userinfo)
export function createInfoCommands({ guildSettings, forcedLanguage, memberLoader = createMemberLoader(), timeZones = noTimeZones, voiceTime, messageSearch = null, roleCounts = createRoleCounts() }) {
  // Checks the server and works out the reply's language and visibility.
  const begin = (interaction) => {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const flags = interaction.options.getBoolean("private") ? MessageFlags.Ephemeral : undefined;
    const refuse = async () => {
      await interaction.reply({ content: translate(language, "guildOnly"), flags: MessageFlags.Ephemeral });
      return result(Status.REFUSED, "guildOnly");
    };
    return { language, flags, refuse, ok: interaction.inCachedGuild() };
  };
  const colorOf = (guild) => (guild ? accentColor(guildSettings, guild.id, BRAND_COLOR) : BRAND_COLOR);
  // The member picked (or the person asking), only where Rabble is in the
  // server: elsewhere Discord sends bare member data, and the card shows the
  // account alone.
  const memberOf = (interaction, user, here) => (here ? (interaction.options.getMember("member") ?? (user.id === interaction.user.id ? interaction.member : undefined)) : undefined);

  // Works anywhere (commands/anywhere.js): outside a server that has Rabble
  // the card is about the account, with nothing from a server.
  async function userinfo(interaction) {
    const { language, flags, ok: here } = begin(interaction);
    const user = interaction.options.getUser("member") ?? interaction.user;
    const member = memberOf(interaction, user, here);
    const message = buildUserInfoCard({
      user,
      member: member ?? undefined,
      guild: here ? interaction.guild : null,
      language,
      color: colorOf(here ? interaction.guild : null),
      timeZone: timeZones.get(user.id),
      voiceMs: here ? voiceMsOf(voiceTime, guildSettings, interaction.guildId, user) : 0,
      messages: here ? await memberActivity(messageSearch, interaction, user.id) : null,
    });
    await sendCard((layout) => interaction.reply(withFlags(layout, flags)), message);
    return result(Status.SUCCESS);
  }

  async function avatar(interaction) {
    const { language, flags, ok: here } = begin(interaction);
    await interaction.deferReply({ flags });
    const picked = interaction.options.getUser("member") ?? interaction.user;
    const member = memberOf(interaction, picked, here);
    // The banner only comes with a fresh fetch of the user. Without it the
    // card still shows the pictures.
    const user = await picked.fetch(true).catch(() => picked);
    const embeds = buildAvatarEmbeds({ user, member: member ?? undefined, language, color: colorOf(here ? interaction.guild : null) });
    await interaction.editReply({ embeds, allowedMentions: { parse: [] } });
    return result(Status.SUCCESS);
  }

  async function roleinfo(interaction) {
    const { language, flags, refuse, ok } = begin(interaction);
    if (!ok) {
      return refuse();
    }
    const role = interaction.options.getRole("role", true);
    const guild = interaction.guild;
    let memberCount;
    let complete = true;
    if (role.id === guild.id) {
      memberCount = guild.memberCount;
    } else {
      await interaction.deferReply({ flags });
      // Discord counts the role itself. Only if it can't does the bot count
      // the member list, which can take a few seconds to load.
      memberCount = await roleCounts.count(guild, role.id);
      if (memberCount === null) {
        complete = await memberLoader.loadAll(guild, { timeMs: 10_000 });
        memberCount = guild.roles.cache.get(role.id)?.members?.size ?? null;
      }
    }
    const message = buildRoleInfoCard({ role: guild.roles.cache.get(role.id) ?? role, guild, language, memberCount, complete });
    // A deferred reply already has its visibility; only the card flag is new.
    await sendCard((layout) => (interaction.deferred ? interaction.editReply(layout) : interaction.reply(withFlags(layout, flags))), message);
    return result(Status.SUCCESS);
  }

  return [
    { name: "userinfo", data: buildUserInfoCommandData(), execute: userinfo },
    { name: WHOIS_COMMAND_NAME, data: buildUserInfoCommandData(WHOIS_COMMAND_NAME), execute: userinfo },
    { name: "avatar", data: buildAvatarCommandData(), execute: avatar },
    { name: "roleinfo", data: buildRoleInfoCommandData(), execute: roleinfo },
  ];
}
