// /colorpreview: a color as a picture, anywhere, with no roles involved.
import { MessageFlags } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { ANYWHERE_CONTEXTS, ANYWHERE_INSTALLS } from "../src/commands/anywhere.js";
import { buildColorPreviewCommandData, createColorPreviewCommand } from "../src/commands/colorPreview.js";
import { listFontMetrics } from "../src/colors/listImage.js";
import {
  buildPreviewSvg,
  contrastRatio,
  DARK_BACKGROUND,
  describeColor,
  fitText,
  LIGHT_BACKGROUND,
  previewChoices,
  readability,
  readPreviewColor,
  renderColorPreview,
} from "../src/colors/previewImage.js";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

function fakeInteraction(options = {}, extra = {}) {
  return {
    locale: "en-US",
    user: { id: "1", username: "moe", globalName: "Moe" },
    options: { getString: (name) => options[name] ?? null, getFocused: () => options.focused ?? "" },
    reply: vi.fn(async () => {}),
    deferReply: vi.fn(async () => {}),
    editReply: vi.fn(async () => {}),
    respond: vi.fn(async () => {}),
    ...extra,
  };
}

describe("reading a color", () => {
  it("takes hex codes, rgb, ready-made names and random", () => {
    expect(readPreviewColor("#FF8800")).toBe("#ff8800");
    expect(readPreviewColor("f80")).toBe("#ff8800");
    expect(readPreviewColor("rgb(255, 136, 0)")).toBe("#ff8800");
    expect(readPreviewColor("  Light   TEAL ")).toBe("#8fd8cf");
    expect(readPreviewColor("random", () => 0.5)).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("gives nothing for anything else", () => {
    for (const bad of ["", "   ", "nope", "#12345", "300, 0, 0", null, undefined]) {
      expect(readPreviewColor(bad), String(bad)).toBeUndefined();
    }
  });
});

describe("suggestions while typing", () => {
  it("offers random and ready-made colors before anything is typed, 25 at most", () => {
    const choices = previewChoices("");
    expect(choices).toHaveLength(25);
    expect(choices[0]).toEqual({ label: "random", value: "random" });
  });

  it("puts the typed color first, with its closest name", () => {
    expect(previewChoices("#e53935")[0]).toEqual({ label: "#e53935 (Red)", value: "#e53935" });
  });

  it("lists names that start with the text before names that contain it", () => {
    const labels = previewChoices("teal").map((choice) => choice.label);
    expect(labels[0]).toBe("Teal (#26a69a)");
    expect(labels).toContain("Light Teal (#8fd8cf)");
    expect(labels.indexOf("Teal (#26a69a)")).toBeLessThan(labels.indexOf("Light Teal (#8fd8cf)"));
  });

  it("only ever suggests something the command can read", () => {
    for (const typed of ["", "re", "#abc", "ran", "zzz"]) {
      for (const choice of previewChoices(typed)) {
        expect(readPreviewColor(choice.value), choice.label).toBeDefined();
      }
    }
  });
});

describe("a color's facts", () => {
  it("gives rgb, hsl, the closest name and the contrast on both themes", () => {
    const color = describeColor("#ff8800");
    expect(color).toMatchObject({ hex: "#ff8800", rgb: "255, 136, 0", hsl: "32°, 100%, 50%", name: "Orange" });
    expect(color.onDark).toBeCloseTo(contrastRatio("#ff8800", DARK_BACKGROUND), 5);
    expect(color.onLight).toBeCloseTo(contrastRatio("#ff8800", LIGHT_BACKGROUND), 5);
  });

  it("measures contrast the usual way", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#123456", "#123456")).toBe(1);
    expect([readability(4.5), readability(4.49), readability(3), readability(2.99)]).toEqual(["good", "ok", "ok", "poor"]);
  });
});

describe("the picture", () => {
  it("writes the hex code and the name in the color, on a dark and a light panel", async () => {
    const metrics = await listFontMetrics();
    const { svg, width, height } = buildPreviewSvg({ hex: "#ff8800", name: "Moe <b>" }, metrics);
    expect([width, height]).toEqual([880, 320]);
    expect(svg).toContain(">#ff8800</text>");
    expect(svg).toContain(`fill="${DARK_BACKGROUND}"`);
    expect(svg).toContain(`fill="${LIGHT_BACKGROUND}"`);
    // Whatever the name holds is escaped, never markup.
    expect(svg).not.toContain("<b>");
    expect(svg.match(/fill="#ff8800">Moe /g)).toHaveLength(2);
    expect(svg).not.toContain("linearGradient");
  });

  it("draws two colors as a gradient, with both codes", async () => {
    const metrics = await listFontMetrics();
    const { svg } = buildPreviewSvg({ hex: "#8b5cf6", hex2: "#ec4899", name: "Moe" }, metrics);
    expect(svg).toContain('<stop offset="0" stop-color="#8b5cf6"/><stop offset="1" stop-color="#ec4899"/>');
    expect(svg).toContain(">#8b5cf6</text>");
    expect(svg).toContain(">#ec4899</text>");
    expect(svg.match(/fill="url\(#n\)">Moe</g)).toHaveLength(2);
  });

  it("drops what the font can't draw, cuts long names and falls back to the color's name", async () => {
    const metrics = await listFontMetrics();
    expect(fitText("🦋 Moe 🦋", metrics, 34, 400, "Orange")).toBe("Moe");
    expect(fitText("🦋🦋", metrics, 34, 400, "Orange")).toBe("Orange");
    const cut = fitText("A name that is far too long to fit on the panel", metrics, 34, 300, "Orange");
    expect(cut.endsWith("…")).toBe(true);
    expect(metrics.width(cut, 34)).toBeLessThanOrEqual(300);
    expect(buildPreviewSvg({ hex: "#e53935", name: "🦋" }, metrics).svg).toContain(">Red</text>");
  });

  it("comes out as a PNG", async () => {
    const png = await renderColorPreview({ hex: "#8b5cf6", hex2: "#ec4899", name: "Moe" });
    expect(png.subarray(0, 4)).toEqual(PNG_SIGNATURE);
    expect(png.length).toBeGreaterThan(2000);
  });
});

describe("/colorpreview", () => {
  const render = vi.fn(async () => Buffer.from("png"));
  const command = () => createColorPreviewCommand({ render, random: () => 0.5 });

  it("works anywhere, for server and user installs", () => {
    const data = buildColorPreviewCommandData();
    expect(data.contexts).toEqual([...ANYWHERE_CONTEXTS]);
    expect(data.integration_types).toEqual([...ANYWHERE_INSTALLS]);
    expect(data.options.map((option) => [option.name, option.required ?? false, option.autocomplete])).toEqual([
      ["color", true, true],
      ["gradient", false, true],
    ]);
  });

  it("posts the picture with the color's facts, in a DM as well as a server", async () => {
    render.mockClear();
    const interaction = fakeInteraction({ color: "#FF8800" });
    const outcome = await command().execute(interaction);
    expect(outcome.status).toBe("success");
    expect(render).toHaveBeenCalledWith({ hex: "#ff8800", hex2: null, name: "Moe" });
    expect(interaction.deferReply).toHaveBeenCalledWith();
    const { embeds, files, allowedMentions } = interaction.editReply.mock.calls[0][0];
    expect(allowedMentions).toEqual({ parse: [] });
    expect(files).toHaveLength(1);
    const embed = embeds[0].toJSON();
    expect(embed).toMatchObject({ title: "#ff8800 · Orange", color: 0xff8800, image: { url: "attachment://color-preview.png" } });
    expect(embed.fields.map((field) => [field.name, field.value])).toEqual([
      ["Hex", "`#ff8800`"],
      ["RGB", "`255, 136, 0`"],
      ["HSL", "`32°, 100%, 50%`"],
      ["On dark theme", "Easy to read (5.3:1)"],
      ["On light theme", "Hard to read (2.4:1)"],
    ]);
  });

  it("uses the name someone has in the server they are in", async () => {
    render.mockClear();
    await command().execute(fakeInteraction({ color: "teal" }, { member: { displayName: "Server Moe" } }));
    expect(render).toHaveBeenCalledWith({ hex: "#26a69a", hex2: null, name: "Server Moe" });
  });

  it("previews two colors as a gradient, and one color given twice as itself", async () => {
    render.mockClear();
    const interaction = fakeInteraction({ color: "#8b5cf6", gradient: "236, 72, 153" });
    await command().execute(interaction);
    expect(render).toHaveBeenCalledWith({ hex: "#8b5cf6", hex2: "#ec4899", name: "Moe" });
    const embed = interaction.editReply.mock.calls[0][0].embeds[0].toJSON();
    expect(embed.title).toBe("#8b5cf6 → #ec4899");
    expect(embed.fields).toHaveLength(2);
    expect(embed.fields[1].value).toContain("RGB `236, 72, 153`");

    await command().execute(fakeInteraction({ color: "#8b5cf6", gradient: "8b5cf6" }));
    expect(render).toHaveBeenLastCalledWith({ hex: "#8b5cf6", hex2: null, name: "Moe" });
  });

  it("refuses what isn't a color, privately, without pinging or formatting what was typed", async () => {
    render.mockClear();
    for (const options of [{ color: "@everyone **hi**" }, { color: "#ff8800", gradient: "@everyone **hi**" }]) {
      const interaction = fakeInteraction(options);
      const outcome = await command().execute(interaction);
      expect(outcome.status).toBe("refused");
      const reply = interaction.reply.mock.calls[0][0];
      expect(reply.flags).toBe(MessageFlags.Ephemeral);
      expect(reply.allowedMentions).toEqual({ parse: [] });
      expect(reply.content).toContain("@everyone \\*\\*hi\\*\\*");
      expect(interaction.deferReply).not.toHaveBeenCalled();
    }
    expect(render).not.toHaveBeenCalled();
  });

  it("still gives the facts when the picture can't be drawn", async () => {
    const logger = { warn: vi.fn() };
    const broken = createColorPreviewCommand({ logger, render: async () => Promise.reject(new Error("no renderer")) });
    const interaction = fakeInteraction({ color: "random" });
    const outcome = await broken.execute(interaction);
    expect(outcome.status).toBe("success");
    const { embeds, files } = interaction.editReply.mock.calls[0][0];
    expect(files).toEqual([]);
    expect(embeds[0].toJSON().image).toBeUndefined();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("suggests colors while typing", async () => {
    const interaction = fakeInteraction({ focused: "tea" });
    await command().autocomplete(interaction);
    const choices = interaction.respond.mock.calls[0][0];
    expect(choices[0]).toEqual({ name: "Teal (#26a69a)", value: "#26a69a" });
    expect(choices.length).toBeLessThanOrEqual(25);
  });
});
