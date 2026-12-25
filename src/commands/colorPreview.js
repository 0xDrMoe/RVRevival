// /colorpreview color [gradient]: shows a color before anyone uses it.
//
//   /colorpreview color:#ff8800              a hex code
//   /colorpreview color:255, 136, 0          an rgb triple
//   /colorpreview color:teal                 the name of a ready-made color
//   /colorpreview color:random               a random one
//   /colorpreview color:#8b5cf6 gradient:#ec4899   two colors as a gradient
//
// The answer is a picture (colors/previewImage.js): a swatch, and the
// person's name in the color on Discord's dark and light chat backgrounds,
// with the hex, RGB and HSL values, the closest ready-made color and how
// easily it reads on each background.
//
// It needs nothing from a server (no roles, no settings), so it works
// anywhere: in servers with Rabble, in DMs, and in servers without it for
// people who added Rabble to their own account (see anywhere.js). /color
// stays the command that gives color roles in servers with Rabble; this one
// never touches a role.

import { AttachmentBuilder, EmbedBuilder, escapeMarkdown, MessageFlags, SlashCommandBuilder } from "discord.js";
import { hexToInt } from "../colors/colors.js";
import { describeColor, previewChoices, readability, readPreviewColor, renderColorPreview } from "../colors/previewImage.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { result, Status } from "../logs/actionLog.js";
import { worksAnywhere } from "./anywhere.js";
import { withDescription } from "./moderation.js";

const COMMAND_NAME = "colorpreview";
const FILE_NAME = "color-preview.png";
// The longest text either option takes ("rgb(255, 136, 0)" and names fit easily).
const MAX_COLOR_INPUT = 40;

export function buildColorPreviewCommandData() {
  return withDescription(worksAnywhere(new SlashCommandBuilder().setName(COMMAND_NAME)), "colorPreviewCommandDescription")
    .addStringOption((option) =>
      withDescription(option.setName("color"), "colorPreviewColorOptionDescription").setRequired(true).setAutocomplete(true).setMaxLength(MAX_COLOR_INPUT),
    )
    .addStringOption((option) => withDescription(option.setName("gradient"), "colorPreviewGradientOptionDescription").setAutocomplete(true).setMaxLength(MAX_COLOR_INPUT))
    .toJSON();
}

// Text someone typed, safe to show back: one line, no markdown, not too long.
const quoted = (value) => escapeMarkdown(String(value).replace(/\s+/g, " ").trim().slice(0, MAX_COLOR_INPUT));

// The name shown in the picture: what the person is called where they are.
const displayNameOf = (interaction) => interaction.member?.displayName ?? interaction.member?.nick ?? interaction.user?.globalName ?? interaction.user?.username ?? "";

// Options: forcedLanguage, logger, random() (0 to 1, for "random"), render (for tests)
export function createColorPreviewCommand({ forcedLanguage, logger, random = Math.random, render = renderColorPreview } = {}) {
  async function execute(interaction) {
    const language = pickLanguage(interaction.locale, forcedLanguage);
    const text = (key, values) => translate(language, key, values);
    const refuse = async (key, values) => {
      await interaction.reply({ content: text(key, values), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      return result(Status.REFUSED, key, values);
    };
    const typed = interaction.options.getString("color", true);
    const typedGradient = interaction.options.getString("gradient");
    const hex = readPreviewColor(typed, random);
    if (!hex) {
      return refuse("colorPreviewBadColor", { value: quoted(typed) });
    }
    const second = typedGradient ? readPreviewColor(typedGradient, random) : null;
    if (typedGradient && !second) {
      return refuse("colorPreviewBadColor", { value: quoted(typedGradient) });
    }
    // The same color twice is just that color.
    const hex2 = second && second !== hex ? second : null;

    const colors = [hex, hex2].filter(Boolean).map(describeColor);
    const contrast = (ratio) => text(`colorPreviewContrast_${readability(ratio)}`, { ratio: new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(ratio) });
    const embed = new EmbedBuilder().setColor(hexToInt(hex));
    if (colors.length === 1) {
      const [color] = colors;
      embed.setTitle(`${color.hex} · ${color.name}`).addFields(
        { name: "Hex", value: `\`${color.hex}\``, inline: true },
        { name: "RGB", value: `\`${color.rgb}\``, inline: true },
        { name: "HSL", value: `\`${color.hsl}\``, inline: true },
        { name: text("colorPreviewOnDark"), value: contrast(color.onDark), inline: true },
        { name: text("colorPreviewOnLight"), value: contrast(color.onLight), inline: true },
      );
    } else {
      // A gradient: each end's facts side by side.
      embed.setTitle(colors.map((color) => color.hex).join(" → ")).addFields(
        colors.map((color) => ({
          name: `${color.hex} · ${color.name}`,
          value: [
            `RGB \`${color.rgb}\``,
            `HSL \`${color.hsl}\``,
            `${text("colorPreviewOnDark")}: ${contrast(color.onDark)}`,
            `${text("colorPreviewOnLight")}: ${contrast(color.onLight)}`,
          ].join("\n"),
          inline: true,
        })),
      );
    }

    // Drawing takes a moment the first time (the renderer loads on first use).
    await interaction.deferReply();
    let files = [];
    try {
      const png = await render({ hex, hex2, name: displayNameOf(interaction) });
      files = [new AttachmentBuilder(png, { name: FILE_NAME })];
      embed.setImage(`attachment://${FILE_NAME}`);
    } catch (error) {
      // The facts still go out; only the picture is missing.
      logger?.warn("Couldn't draw a color preview", { error });
    }
    await interaction.editReply({ embeds: [embed], files, allowedMentions: { parse: [] } });
    return result(Status.SUCCESS);
  }

  async function autocomplete(interaction) {
    const focused = interaction.options.getFocused();
    await interaction.respond(previewChoices(focused).map((choice) => ({ name: choice.label.slice(0, 100), value: choice.value })));
  }

  return { name: COMMAND_NAME, data: buildColorPreviewCommandData(), execute, autocomplete };
}
