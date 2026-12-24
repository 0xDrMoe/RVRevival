// About the bot itself:
//
//   /botinfo [private]   a card with the bot's servers, members and commands,
//                        what is new in the latest version, its status (uptime,
//                        ping, memory, versions) under a fold, and Dashboard,
//                        Add to server, Vote and Privacy buttons
//   /ping                how quickly Discord and the bot answer (only you see it)
//
// Everyone can use them. Nothing is saved.

import { readFileSync } from "node:fs";
import { InteractionContextType, MessageFlags, SlashCommandBuilder, version as discordJsVersion } from "discord.js";
import { accentColor } from "../branding/branding.js";
import { CHANGELOG } from "../dashboard/public/changelog.js";
import { plainText } from "../dashboard/public/pageMeta.js";
import { BRAND_COLOR } from "../guilds/guildJoin.js";
import { voteUrl } from "../config.js";
import { inviteLink } from "../guilds/invite.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { beside, block, buttonRow, card, clip, divider, fold, folds, linkButton, sendCard, thumbnail, withFlags } from "../messages/cards.js";
import { withDescription } from "./moderation.js";

// How many of the latest version's changes show without opening the fold, and
// how much text the rest may take.
const HIGHLIGHTS = 3;
const CHANGE_LIMIT = 300;
const MORE_CHANGES_LIMIT = 1500;

const BOT_VERSION = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version;

export function buildBotInfoCommandData() {
  return withDescription(new SlashCommandBuilder().setName("botinfo"), "botInfoCommandDescription")
    .setContexts(InteractionContextType.Guild)
    .addBooleanOption((option) => withDescription(option.setName("private"), "infoPrivateOptionDescription"))
    .toJSON();
}

export function buildPingCommandData() {
  return withDescription(new SlashCommandBuilder().setName("ping"), "pingCommandDescription")
    .setContexts(InteractionContextType.Guild)
    .toJSON();
}

// The numbers on the card, from the bot's cache. `memoryBytes` is the
// process's resident memory.
export function botStats(client, { memoryBytes = process.memoryUsage().rss } = {}) {
  let members = 0;
  for (const guild of client.guilds.cache.values()) {
    members += guild.memberCount ?? 0;
  }
  return {
    servers: client.guilds.cache.size,
    members,
    // Discord reports -1 until the first heartbeat comes back.
    pingMs: client.ws?.ping >= 0 ? Math.round(client.ws.ping) : null,
    readyAt: client.readyTimestamp ?? null,
    memoryMb: Math.round(memoryBytes / (1024 * 1024)),
  };
}

// Link buttons: the dashboard and Privacy Policy (when DASHBOARD_URL is set)
// and the invite link. With a dashboard, the invite goes through its /invite
// address, which brings the person to their new server's dashboard afterwards.
// A VOTE_URL that isn't an address is reported by the config check at start;
// here it only means no button.
function safeVoteUrl() {
  try {
    return voteUrl();
  } catch {
    return null;
  }
}

export function botInfoButtons({ clientId, dashboardUrl, language, voteLink = null }) {
  const text = (key) => translate(language, key);
  return [
    dashboardUrl ? linkButton(text("botInfoDashboard"), dashboardUrl, "🦋") : null,
    clientId ? linkButton(text("botInfoInvite"), dashboardUrl ? `${dashboardUrl}/invite` : inviteLink(clientId)) : null,
    voteLink ? linkButton(text("botInfoVote"), voteLink, "⭐") : null,
    dashboardUrl ? linkButton(text("botInfoPrivacy"), `${dashboardUrl}/privacy`) : null,
  ].filter(Boolean);
}

// One change as a list line. A change too long for the card keeps the whole
// sentences that fit. A cut anywhere else could split a **bold** or `code`
// pair and leave its marks showing, so text that has to be cut mid-sentence
// loses its marks first.
const marksPaired = (text) => text.split("**").length % 2 === 1 && text.split("`").length % 2 === 1;
function changeLine(item) {
  if (item.length <= CHANGE_LIMIT) {
    return `- ${item}`;
  }
  let kept = "";
  for (const sentence of item.split(/(?<=[.!?])\s+/)) {
    const longer = kept ? `${kept} ${sentence}` : sentence;
    if (longer.length > CHANGE_LIMIT) {
      break;
    }
    kept = longer;
  }
  return `- ${kept && marksPaired(kept) ? kept : clip(plainText(item), CHANGE_LIMIT)}`;
}

// A release's changes as one list, the way the changelog page orders them.
const changesOf = (release) => (release?.changes ?? []).flatMap((group) => group.items).map(changeLine);

// As many of `lines` as fit in `limit` characters.
function fitLines(lines, limit) {
  const kept = [];
  let size = 0;
  for (const line of lines) {
    if (size + line.length + 1 > limit) {
      break;
    }
    kept.push(line);
    size += line.length + 1;
  }
  return kept;
}

// The card:
//
//   Rabble                                        [avatar]
//   What the bot is.
//   12 servers · 3,456 members · 96 commands
//   ─────────────────────────────────────────
//   What's new in 3.51.0                     [Changelog ↗]
//   - the first changes of the latest version
//   ▸ Other changes     4 more in this release
//   ▸ Status            Ping 42 ms · Memory 120 MB
//   ─────────────────────────────────────────
//   [Dashboard ↗] [Add to server ↗] [Vote ↗] [Privacy ↗]
//
// `release` is the changelog's newest version; its text is English, like the
// changelog page. `buttons` is botInfoButtons().
export function buildBotInfoCard({ client, language, color, commandCount, stats = botStats(client), dashboardUrl, buttons = [], release = CHANGELOG[0] }) {
  const text = (key, values) => translate(language, key, values);
  const number = (value) => new Intl.NumberFormat(language).format(value);
  const name = client.user?.username ?? "Rabble";
  const avatar = client.user?.displayAvatarURL?.({ size: 256 });
  const ping = stats.pingMs === null ? "?" : text("pingMs", { ms: number(stats.pingMs) });
  const memory = text("botInfoMemoryValue", { mb: number(stats.memoryMb) });

  const changes = changesOf(release);
  const more = fitLines(changes.slice(HIGHLIGHTS), MORE_CHANGES_LIMIT);
  const whatsNew =
    changes.length > 0
      ? beside(
          `### ${text("botInfoWhatsNew", { version: release.version })}\n${changes.slice(0, HIGHLIGHTS).join("\n")}`,
          dashboardUrl ? linkButton(text("botInfoChangelog"), `${dashboardUrl}/changelog#v${release.version}`) : null,
        )
      : null;

  return card({
    color,
    parts: [
      beside(`## ${name}\n${text("botInfoAbout", { name })}`, avatar ? thumbnail(avatar, { alt: name }) : null),
      `-# 🖥️ **${number(stats.servers)}** ${text("botInfoServers")} · 👥 **${number(stats.members)}** ${text("botInfoMembers")} · ⌨️ **${number(commandCount)}** ${text("botInfoCommands")}`,
      divider(),
      whatsNew,
      folds(
        more.length > 0
          ? fold({ label: text("botInfoMoreChanges"), description: text("botInfoMoreChangesCount", { count: number(changes.length - HIGHLIGHTS) }) }, block(more.join("\n")))
          : null,
        fold(
          { label: text("botInfoStatus"), description: `${text("botInfoPing")} ${ping} · ${text("botInfoMemory")} ${memory}` },
          block(
            [
              `**${text("botInfoOnlineSince")}** ${stats.readyAt ? `<t:${Math.floor(stats.readyAt / 1000)}:R>` : "?"}`,
              `**${text("botInfoPing")}** ${ping}`,
              `**${text("botInfoMemory")}** ${memory}`,
              `-# ${text("botInfoFooter", { version: BOT_VERSION, node: process.versions.node, discordjs: discordJsVersion })}`,
            ].join("\n"),
          ),
        ),
      ),
      buttons.length > 0 ? [divider(), buttonRow(buttons)] : null,
    ],
  });
}

// Options: guildSettings (for the Branding colour), forcedLanguage,
// dashboardUrl, commandCount() (how many slash commands the bot has), now
// `voteLink`: the bot's voting page on a bot list (VOTE_URL), for a Vote button.
export function createBotInfoCommands({ guildSettings, forcedLanguage, dashboardUrl, commandCount = () => 0, now = Date.now, voteLink = safeVoteUrl() }) {
  async function botinfo(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const color = interaction.guildId ? accentColor(guildSettings, interaction.guildId, BRAND_COLOR) : BRAND_COLOR;
    const message = buildBotInfoCard({
      client: interaction.client,
      language,
      color,
      commandCount: commandCount(),
      dashboardUrl,
      buttons: botInfoButtons({ clientId: interaction.client.user?.id ?? interaction.applicationId, dashboardUrl, language, voteLink }),
    });
    const flags = interaction.options.getBoolean("private") ? MessageFlags.Ephemeral : null;
    await sendCard((layout) => interaction.reply(withFlags(layout, flags)), message);
    return result(Status.SUCCESS);
  }

  async function ping(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const started = now();
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const roundTrip = Math.max(0, now() - started);
    const gateway = interaction.client.ws?.ping >= 0 ? Math.round(interaction.client.ws.ping) : null;
    const number = (value) => new Intl.NumberFormat(language).format(value);
    await interaction.editReply({
      content: translate(language, "pingResult", {
        roundTrip: number(roundTrip),
        gateway: gateway === null ? "?" : number(gateway),
      }),
    });
    return result(Status.SUCCESS);
  }

  return [
    { name: "botinfo", data: buildBotInfoCommandData(), execute: botinfo },
    { name: "ping", data: buildPingCommandData(), execute: ping },
  ];
}
