// /serverinfo [private]: a card about this server (owner, age, members,
// channels, roles, boosts and verification level), with its notable features
// under a fold.
//
// Everyone can use it. The colour is the server's embed colour from the
// dashboard's Branding page. Nothing is fetched from Discord: everything comes
// from the cache, so it answers instantly even on big servers.

import { ChannelType, InteractionContextType, MessageFlags, SlashCommandBuilder } from "discord.js";
import { accentColor, brandFooter } from "../branding/branding.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { BRAND_COLOR } from "../guilds/guildJoin.js";
import { beside, block, card, clip, divider, fold, folds, gallery, sendCard, thumbnail, withFlags } from "../messages/cards.js";
import { withDescription } from "./moderation.js";

const COMMAND_NAME = "serverinfo";

// Discord's server features worth showing, in this order. Each has a
// serverInfoFeature_<NAME> translation; the rest are internal or rare.
export const SHOWN_FEATURES = [
  "VERIFIED",
  "PARTNERED",
  "COMMUNITY",
  "DISCOVERABLE",
  "GUILD_ONBOARDING",
  "WELCOME_SCREEN_ENABLED",
  "MEMBER_VERIFICATION_GATE_ENABLED",
  "AUTO_MODERATION",
  "NEWS",
  "ROLE_ICONS",
  "VANITY_URL",
  "ANIMATED_ICON",
  "BANNER",
  "INVITE_SPLASH",
];

const TEXT_TYPES = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildMedia]);
const VOICE_TYPES = new Set([ChannelType.GuildVoice, ChannelType.GuildStageVoice]);

export function buildServerInfoCommandData() {
  return withDescription(new SlashCommandBuilder().setName(COMMAND_NAME).setContexts(InteractionContextType.Guild), "serverInfoCommandDescription")
    .addBooleanOption((option) => withDescription(option.setName("private"), "serverInfoPrivateOptionDescription"))
    .toJSON();
}

// The numbers in the embed. Bots are counted from the member cache, so the
// people/bots split is only given when every member is cached.
export function serverInfoCounts(guild) {
  const members = guild.memberCount ?? 0;
  const cached = [...(guild.members?.cache?.values?.() ?? [])];
  const bots = cached.length > 0 && cached.length >= members ? cached.filter((member) => member.user?.bot).length : null;
  const channels = { text: 0, voice: 0, categories: 0 };
  for (const channel of guild.channels?.cache?.values?.() ?? []) {
    if (TEXT_TYPES.has(channel.type)) {
      channels.text += 1;
    } else if (VOICE_TYPES.has(channel.type)) {
      channels.voice += 1;
    } else if (channel.type === ChannelType.GuildCategory) {
      channels.categories += 1;
    }
  }
  return {
    members,
    bots,
    humans: bots === null ? null : Math.max(0, members - bots),
    channels,
    // Without @everyone.
    roles: Math.max(0, (guild.roles?.cache?.size ?? 1) - 1),
    emojis: guild.emojis?.cache?.size ?? 0,
    stickers: guild.stickers?.cache?.size ?? 0,
    boosts: guild.premiumSubscriptionCount ?? 0,
    tier: guild.premiumTier ?? 0,
  };
}

// The card:
//
//   Butterfly Club                              [icon]
//   The server's description and vanity link.
//   ─────────────────────────────────────────
//   Owner, Created, Members, Channels, Roles, Emojis, Boosts, Verification
//   ▸ Features          Verified, Community
//   [banner]
//   Server ID: …
//
// `footer` is the server's own footer line (Branding, Pro), or null.
export function buildServerInfoCard(guild, { language, color, footer = null }) {
  const text = (key, values) => translate(language, key, values);
  const number = (value) => new Intl.NumberFormat(language).format(value);
  const counts = serverInfoCounts(guild);
  const created = Math.floor(guild.createdTimestamp / 1000);
  const features = SHOWN_FEATURES.filter((feature) => guild.features?.includes(feature)).map((feature) => text(`serverInfoFeature_${feature}`));
  const verification = Number.isInteger(guild.verificationLevel) && guild.verificationLevel >= 0 && guild.verificationLevel <= 4 ? guild.verificationLevel : 0;
  const icon = guild.iconURL?.({ size: 256 });
  const banner = guild.bannerURL?.({ size: 1024 });
  const members =
    counts.bots === null
      ? number(counts.members)
      : // "4\nPeople: 3 · Bots: 1" on one line.
        text("serverInfoMembersValue", { total: number(counts.members), humans: number(counts.humans), bots: number(counts.bots) }).replace("\n", " · ");
  const facts = [
    ["👑", "serverInfoOwner", guild.ownerId ? `<@${guild.ownerId}>` : "?"],
    ["📅", "serverInfoCreated", `<t:${created}:D> · <t:${created}:R>`],
    ["👥", "serverInfoMembers", members],
    ["💬", "serverInfoChannels", text("serverInfoChannelsValue", { text: number(counts.channels.text), voice: number(counts.channels.voice), categories: number(counts.channels.categories) })],
    ["🏷️", "serverInfoRoles", number(counts.roles)],
    ["😀", "serverInfoEmojis", text("serverInfoEmojisValue", { emojis: number(counts.emojis), stickers: number(counts.stickers) })],
    ["🚀", "serverInfoBoosts", text("serverInfoBoostsValue", { count: number(counts.boosts), tier: number(counts.tier) })],
    ["🛡️", "serverInfoVerification", text(`serverInfoVerification_${verification}`)],
  ];
  const about = [guild.description ? clip(guild.description, 1000) : null, guild.vanityURLCode ? `https://discord.gg/${guild.vanityURLCode}` : null].filter(Boolean);

  return card({
    color,
    parts: [
      beside([`## ${clip(guild.name, 100)}`, ...about].join("\n"), icon ? thumbnail(icon, { alt: guild.name }) : null),
      divider(),
      facts.map(([emoji, key, value]) => `${emoji} **${text(key)}** ${value}`).join("\n"),
      folds(
        fold(
          { label: text("serverInfoFeatures"), description: features.length > 0 ? features.join(", ") : text("serverInfoNoFeatures") },
          block(features.length > 0 ? features.map((feature) => `- ${feature}`).join("\n") : text("serverInfoNoFeatures")),
        ),
      ),
      banner ? gallery(banner) : null,
      `-# ${[text("serverInfoFooter", { id: guild.id }), footer].filter(Boolean).join(" · ")}`,
    ],
  });
}

// Options: guildSettings, forcedLanguage
export function createServerInfoCommand({ guildSettings, forcedLanguage }) {
  async function execute(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    if (!interaction.inCachedGuild()) {
      await interaction.reply({ content: translate(language, "guildOnly"), flags: MessageFlags.Ephemeral });
      return result(Status.REFUSED, "guildOnly");
    }
    const guild = interaction.guild;
    const message = buildServerInfoCard(guild, { language, color: accentColor(guildSettings, guild.id, BRAND_COLOR), footer: brandFooter(guildSettings, guild.id) });
    const flags = interaction.options.getBoolean("private") ? MessageFlags.Ephemeral : null;
    await sendCard((layout) => interaction.reply(withFlags(layout, flags)), message);
    return result(Status.SUCCESS);
  }

  return { name: COMMAND_NAME, data: buildServerInfoCommandData(), execute };
}
