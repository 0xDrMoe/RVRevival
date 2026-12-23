import { ChannelType, ComponentType, MessageFlags } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { buildServerInfoCommandData, buildServerInfoCard, createServerInfoCommand, serverInfoCounts } from "../src/commands/serverInfo.js";
import { CARD_FLAG, cardSize, MAX_CARD_PARTS, MAX_CARD_TEXT, plainLayout } from "../src/messages/cards.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { colorOf, factOf, fold, linesOf, partsOf, textOf, thumbnailOf } from "./helpers/cards.js";

const GUILD_ID = "900000000000000001";
const OWNER_ID = "900000000000000002";

const collection = (items) => ({ size: items.length, values: () => items.values() });

function fakeGuild({ members = [], ...overrides } = {}) {
  return {
    id: GUILD_ID,
    name: "Butterfly Club",
    description: "A place for butterflies",
    vanityURLCode: null,
    ownerId: OWNER_ID,
    createdTimestamp: 1_600_000_000_000,
    memberCount: 4,
    premiumSubscriptionCount: 7,
    premiumTier: 2,
    verificationLevel: 2,
    features: ["COMMUNITY", "SOME_INTERNAL_FLAG", "VERIFIED"],
    members: { cache: collection(members) },
    channels: {
      cache: collection([
        { type: ChannelType.GuildText },
        { type: ChannelType.GuildAnnouncement },
        { type: ChannelType.GuildForum },
        { type: ChannelType.GuildVoice },
        { type: ChannelType.GuildStageVoice },
        { type: ChannelType.GuildCategory },
        { type: ChannelType.PublicThread },
      ]),
    },
    roles: { cache: collection([{}, {}, {}]) },
    emojis: { cache: collection([{}, {}]) },
    stickers: { cache: collection([{}]) },
    iconURL: () => "https://cdn.discordapp.com/icons/1/a.png",
    bannerURL: () => null,
    ...overrides,
  };
}

describe("/serverinfo", () => {
  it("builds the command", () => {
    expect(buildServerInfoCommandData()).toMatchObject({ name: "serverinfo", options: [{ name: "private" }] });
  });

  it("counts channels by kind and leaves out @everyone and threads", () => {
    const counts = serverInfoCounts(fakeGuild());
    expect(counts.channels).toEqual({ text: 3, voice: 2, categories: 1 });
    expect(counts.roles).toBe(2);
    expect(counts.emojis).toBe(2);
    expect(counts.stickers).toBe(1);
  });

  it("splits people and bots only when every member is cached", () => {
    expect(serverInfoCounts(fakeGuild()).bots).toBeNull();
    const partial = fakeGuild({ members: [{ user: { bot: true } }] });
    expect(serverInfoCounts(partial).bots).toBeNull();
    const full = fakeGuild({ members: [{ user: { bot: true } }, { user: {} }, { user: {} }, { user: {} }] });
    expect(serverInfoCounts(full)).toMatchObject({ members: 4, humans: 3, bots: 1 });
  });

  it("shows the server's details in the chosen language", () => {
    const guild = fakeGuild({ vanityURLCode: "butterflies", members: [{ user: { bot: true } }, { user: {} }, { user: {} }, { user: {} }] });
    const message = buildServerInfoCard(guild, { language: "en", color: 0x123456 });
    expect(message.flags).toBe(CARD_FLAG);
    expect(colorOf(message)).toBe(0x123456);
    expect(linesOf(message).slice(0, 3)).toEqual(["## Butterfly Club", "A place for butterflies", "https://discord.gg/butterflies"]);
    expect(thumbnailOf(message)).toBe("https://cdn.discordapp.com/icons/1/a.png");
    expect(partsOf(message).some((part) => part.type === ComponentType.MediaGallery)).toBe(false);
    expect(factOf(message, "Owner")).toBe(`<@${OWNER_ID}>`);
    expect(factOf(message, "Created")).toBe("<t:1600000000:D> · <t:1600000000:R>");
    expect(factOf(message, "Members")).toBe("4 · People: 3 · Bots: 1");
    expect(factOf(message, "Channels")).toBe("Text: 3 · Voice: 2 · Categories: 1");
    expect(factOf(message, "Roles")).toBe("2");
    expect(factOf(message, "Emojis and stickers")).toBe("Emojis: 2 · Stickers: 1");
    expect(factOf(message, "Boosts")).toBe("7 (level 2)");
    expect(factOf(message, "Verification level")).toBe("Medium");
    expect(fold(message, "Features")).toEqual({ label: "Features", description: "Verified, Community", expanded: false, text: "- Verified\n- Community" });
    expect(linesOf(message).at(-1)).toBe(`-# Server ID: ${GUILD_ID}`);

    const spanish = buildServerInfoCard(fakeGuild({ features: [] }), { language: "es", color: 0 });
    expect(fold(spanish, "Funciones")).toMatchObject({ description: "Ninguna", text: "Ninguna" });
    expect(factOf(spanish, "Miembros")).toBe("4");
  });

  it("shows the server's banner as a picture, and its own footer line", () => {
    const guild = fakeGuild({ bannerURL: () => "https://cdn.discordapp.com/banners/1/b.png" });
    const message = buildServerInfoCard(guild, { language: "en", color: 1, footer: "Butterfly Club staff" });
    const gallery = partsOf(message).find((part) => part.type === ComponentType.MediaGallery);
    expect(gallery.items.map((item) => item.media.url)).toEqual(["https://cdn.discordapp.com/banners/1/b.png"]);
    expect(linesOf(message).at(-1)).toBe(`-# Server ID: ${GUILD_ID} · Butterfly Club staff`);
  });

  it("stays inside Discord's limits with every feature and the longest texts", () => {
    const features = ["VERIFIED", "PARTNERED", "COMMUNITY", "DISCOVERABLE", "GUILD_ONBOARDING", "WELCOME_SCREEN_ENABLED", "MEMBER_VERIFICATION_GATE_ENABLED", "AUTO_MODERATION", "NEWS", "ROLE_ICONS", "VANITY_URL", "ANIMATED_ICON", "BANNER", "INVITE_SPLASH"];
    const guild = fakeGuild({ name: "n".repeat(100), description: "d".repeat(300), vanityURLCode: "butterflies", features, bannerURL: () => "https://cdn.discordapp.com/banners/1/b.png" });
    for (const language of ["en", "es", "de", "fr", "pt", "it", "ar"]) {
      const message = buildServerInfoCard(guild, { language, color: 1, footer: "f".repeat(200) });
      for (const layout of [message, plainLayout(message)]) {
        const size = cardSize(layout);
        expect(size.parts, language).toBeLessThanOrEqual(MAX_CARD_PARTS);
        expect(size.text, language).toBeLessThanOrEqual(MAX_CARD_TEXT);
      }
      // Every feature is inside the fold, whatever fits on its heading.
      const featuresFold = partsOf(message).find((part) => part.type === ComponentType.Collapsible).items[0];
      expect(textOf({ components: featuresFold.components }).split("\n"), language).toHaveLength(features.length);
    }
  });

  it("replies with the branding colour, privately when asked", async () => {
    const guildSettings = new GuildSettings();
    await guildSettings.set(GUILD_ID, Setting.BRANDING, { color: 0xff8800 });
    const command = createServerInfoCommand({ guildSettings });
    const reply = vi.fn(async () => {});
    const interaction = (isPrivate) => ({
      locale: "en-US",
      guild: fakeGuild(),
      inCachedGuild: () => true,
      options: { getBoolean: () => isPrivate },
      reply,
    });
    expect(await command.execute(interaction(false))).toMatchObject({ status: "success" });
    expect(colorOf(reply.mock.calls[0][0])).toBe(0xff8800);
    expect(reply.mock.calls[0][0].flags).toBe(CARD_FLAG);
    expect(reply.mock.calls[0][0].allowedMentions).toEqual({ parse: [] });
    await command.execute(interaction(true));
    expect(reply.mock.calls[1][0].flags).toBe(MessageFlags.Ephemeral | CARD_FLAG);
  });

  it("uses Rabble's colour when the server has none, and refuses outside servers", async () => {
    const command = createServerInfoCommand({ guildSettings: new GuildSettings() });
    const reply = vi.fn(async () => {});
    await command.execute({ locale: "en-US", guild: fakeGuild(), inCachedGuild: () => true, options: { getBoolean: () => null }, reply });
    expect(colorOf(reply.mock.calls[0][0])).toBe(0x7c5cff);
    expect(await command.execute({ locale: "en-US", inCachedGuild: () => false, reply })).toMatchObject({ key: "guildOnly" });
  });
});
