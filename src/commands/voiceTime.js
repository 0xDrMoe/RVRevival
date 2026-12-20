// /voicetime: how long members have spent in voice channels (see voice/voiceTime.js).
//
//   /voicetime member [member]     someone's total time in voice, and their place
//   /voicetime top [page]          the members with the most time in voice
//   /voicetime tracking enabled    switch counting on or off (Manage Server)
//
// Anyone can look; only Manage Server can switch tracking. It's on by default.

import { EmbedBuilder, InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { accentColor, withBrandFooter } from "../branding/branding.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { Setting } from "../settings/guildSettings.js";
import { formatVoiceTime, voiceTimeOn } from "../voice/voiceTime.js";
import { VoiceTimeStore } from "../voice/voiceTimeStore.js";
import { withDescription } from "./moderation.js";

const COMMAND_NAME = "voicetime";
export const VOICE_TOP_PAGE = 10;
const VOICE_COLOR = 0x3ba55d;
const MEDALS = ["🥇", "🥈", "🥉"];

export function buildVoiceTimeCommandData() {
  return withDescription(new SlashCommandBuilder().setName(COMMAND_NAME).setContexts(InteractionContextType.Guild), "voiceTimeCommandDescription")
    .addSubcommand((sub) =>
      withDescription(sub.setName("member"), "voiceTimeMemberDescription").addUserOption((option) =>
        withDescription(option.setName("member"), "voiceTimeMemberOption"),
      ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("top"), "voiceTimeTopDescription").addIntegerOption((option) =>
        withDescription(option.setName("page"), "voiceTimePageOption").setMinValue(1),
      ),
    )
    .addSubcommand((sub) =>
      withDescription(sub.setName("tracking"), "voiceTimeTrackingDescription").addBooleanOption((option) =>
        withDescription(option.setName("enabled"), "voiceTimeTrackingOption").setRequired(true),
      ),
    )
    .toJSON();
}

// Options: guildSettings, store (VoiceTimeStore), voiceTime (voice/voiceTime.js
// createVoiceTime: adds the stay in progress to a total, and stops counting
// at once when tracking is switched off), forcedLanguage
export function createVoiceTimeCommand({ guildSettings, store = new VoiceTimeStore(), voiceTime, forcedLanguage }) {
  const totalFor = (guildId, userId) => (voiceTime ? voiceTime.totalFor(guildId, userId) : store.totalFor(guildId, userId));

  async function execute(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const text = (key, values) => translate(language, key, values);
    const number = (value) => new Intl.NumberFormat(language).format(value);
    const refuse = async (key) => {
      await interaction.reply({ content: text(key), flags: MessageFlags.Ephemeral });
      return result(Status.REFUSED, key);
    };
    if (!interaction.inCachedGuild()) {
      return refuse("guildOnly");
    }
    const guild = interaction.guild;
    const subcommand = interaction.options.getSubcommand();

    if (subcommand === "tracking") {
      if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
        return refuse("settingsNoPermission");
      }
      const enabled = interaction.options.getBoolean("enabled", true);
      if (enabled) {
        await guildSettings.clear(guild.id, Setting.VOICE_TIME);
      } else {
        await guildSettings.set(guild.id, Setting.VOICE_TIME, false);
      }
      // Starts with whoever is connected now, or stops counting them.
      await voiceTime?.check(guild);
      const key = enabled ? "voiceTimeTrackingOn" : "voiceTimeTrackingOff";
      await interaction.reply({ content: text(key), flags: MessageFlags.Ephemeral });
      return result(Status.SUCCESS, key);
    }

    if (!voiceTimeOn(guildSettings, guild.id)) {
      return refuse("voiceTimeOff");
    }

    if (subcommand === "top") {
      const { members } = store.summary(guild.id);
      if (members === 0) {
        await interaction.reply({ content: text("voiceTimeTopEmpty"), allowedMentions: { parse: [] } });
        return result(Status.SUCCESS, "voiceTimeTopEmpty");
      }
      const pages = Math.ceil(members / VOICE_TOP_PAGE);
      const page = Math.min(interaction.options.getInteger("page") ?? 1, pages);
      const offset = (page - 1) * VOICE_TOP_PAGE;
      const lines = store.top(guild.id, { limit: VOICE_TOP_PAGE, offset }).map((entry, index) => {
        const place = offset + index + 1;
        return text("voiceTimeTopLine", { place: MEDALS[place - 1] ?? `**${place}.**`, member: `<@${entry.userId}>`, time: formatVoiceTime(entry.totalMs) });
      });
      const myRank = store.rank(guild.id, interaction.user.id);
      const footer = text("leaderboardFooter", { page, pages }) + (myRank ? ` · ${text("leaderboardYou", { rank: number(myRank) })}` : "");
      const embed = new EmbedBuilder()
        .setColor(accentColor(guildSettings, guild.id, VOICE_COLOR))
        .setTitle(text("voiceTimeTopTitle", { server: guild.name }).slice(0, 256))
        .setDescription(lines.join("\n"))
        .setFooter({ text: footer });
      withBrandFooter(embed, guildSettings, guild.id);
      await interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
      return result(Status.SUCCESS, "voiceTimeTopTitle");
    }

    const user = interaction.options.getUser("member") ?? interaction.user;
    if (user.bot) {
      return refuse("voiceTimeBot");
    }
    const total = totalFor(guild.id, user.id);
    if (total < 60_000) {
      await interaction.reply({ content: text("voiceTimeMemberNone", { user: `<@${user.id}>` }), allowedMentions: { parse: [] } });
      return result(Status.SUCCESS, "voiceTimeMemberNone");
    }
    const lines = [text("voiceTimeMember", { user: `<@${user.id}>`, time: formatVoiceTime(total) })];
    const rank = store.rank(guild.id, user.id);
    if (rank) {
      lines.push(text("voiceTimeMemberRank", { rank: number(rank), total: number(store.summary(guild.id).members) }));
    }
    await interaction.reply({ content: lines.join("\n"), allowedMentions: { parse: [] } });
    return result(Status.SUCCESS, "voiceTimeMember");
  }

  return { name: COMMAND_NAME, data: buildVoiceTimeCommandData(), execute };
}
