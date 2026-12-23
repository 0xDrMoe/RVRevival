import { ChannelType, ComponentType, MessageFlags, PermissionFlagsBits } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { buildEmbedForm, createEmbedCommand, findMessage, parseColor, parseFormId, readFormColor } from "../src/commands/embed.js";
import { SentMessageStore } from "../src/messages/sentMessageStore.js";
import { openDatabase } from "../src/storage/database.js";

const GUILD_ID = "900000000000000001";
const CHANNEL_ID = "900000000000000010";
const MESSAGE_ID = "900000000000000020";
const BOT_ID = "900000000000000099";
const MOD_ID = "900000000000000030";

const settings = { get: () => undefined };

function fakeChannel({ memberCanPost = true, botCanPost = true, message } = {}) {
  return {
    id: CHANNEL_ID,
    guildId: GUILD_ID,
    type: ChannelType.GuildText,
    permissionsFor: (who) => ({ has: () => (who.id === BOT_ID ? botCanPost : memberCanPost) }),
    send: vi.fn(async (body) => ({ id: MESSAGE_ID, url: "https://discord.com/channels/x/y/z", ...body })),
    messages: { fetch: vi.fn(async (id) => (message && id === message.id ? message : Promise.reject(new Error("Unknown Message")))) },
  };
}

function fakeInteraction({ channel = fakeChannel(), subcommand = "post", options = {}, fields = {}, customId, permissions = [PermissionFlagsBits.ManageMessages] } = {}) {
  const member = { id: MOD_ID, roles: { cache: new Map() } };
  return {
    locale: "en-US",
    guildId: GUILD_ID,
    channelId: CHANNEL_ID,
    channel,
    customId,
    user: { id: MOD_ID },
    member,
    memberPermissions: { has: (bit) => permissions.includes(bit) },
    client: { user: { id: BOT_ID } },
    guild: { id: GUILD_ID, members: { me: { id: BOT_ID } }, channels: { cache: new Map([[CHANNEL_ID, channel]]) } },
    inCachedGuild: () => true,
    options: {
      getSubcommand: () => subcommand,
      getChannel: (name) => options[name] ?? null,
      getString: (name) => options[name] ?? null,
    },
    fields: { getTextInputValue: (id) => fields[id] ?? "" },
    deferred: false,
    replied: false,
    reply: vi.fn(async function () {
      this.replied = true;
    }),
    deferReply: vi.fn(async function () {
      this.deferred = true;
    }),
    editReply: vi.fn(async () => {}),
    showModal: vi.fn(async () => {}),
  };
}

const formHandler = (command) => command.componentPrefixes["embedform:"].handle;

describe("embed helpers", () => {
  it("reads colours", () => {
    expect(parseColor("#7c5cff")).toBe(0x7c5cff);
    expect(parseColor("ABC")).toBe(0xaabbcc);
    expect(parseColor("")).toBeNull();
    expect(parseColor("red")).toBeUndefined();
  });

  it("reads form IDs and message links", () => {
    expect(parseFormId(`embedform:post:${CHANNEL_ID}`)).toEqual({ mode: "post", channelId: CHANNEL_ID, messageId: null });
    expect(parseFormId(`embedform:edit:${CHANNEL_ID}:${MESSAGE_ID}`)).toEqual({ mode: "edit", channelId: CHANNEL_ID, messageId: MESSAGE_ID });
    expect(parseFormId(`embedform:edit:${CHANNEL_ID}`)).toBeNull();
    expect(parseFormId(`embedform:post:${CHANNEL_ID}:${MESSAGE_ID}`)).toBeNull();
    expect(findMessage(MESSAGE_ID, { guildId: GUILD_ID, channelId: CHANNEL_ID })).toEqual({ channelId: CHANNEL_ID, messageId: MESSAGE_ID });
    expect(findMessage(`https://discord.com/channels/${GUILD_ID}/${CHANNEL_ID}/${MESSAGE_ID}`, { guildId: GUILD_ID })).toEqual({ channelId: CHANNEL_ID, messageId: MESSAGE_ID });
    expect(findMessage(`https://discord.com/channels/111111111111111111/${CHANNEL_ID}/${MESSAGE_ID}`, { guildId: GUILD_ID })).toBeNull();
  });

  it("builds a form with five fields, filled in when editing", () => {
    const form = buildEmbedForm("en", `embedform:edit:${CHANNEL_ID}:${MESSAGE_ID}`, { title: "Rules", color: "#ffffff" }).toJSON();
    expect(form.title).toBe("Edit embed");
    expect(form.components).toHaveLength(5);
    expect(form.components[0].component.value).toBe("Rules");
    expect(form.components.map((field) => field.component.custom_id)).toEqual(["title", "description", "color", "image", "footer"]);
  });

  it("asks for the colour with a colour picker, set to the embed's colour", () => {
    const id = `embedform:post:${CHANNEL_ID}`;
    const picker = buildEmbedForm("en", id, { color: "#ff8800" }).toJSON().components[2];
    expect(picker.label).toBe("Colour");
    expect(picker.component).toEqual({ type: ComponentType.ColorPicker, custom_id: "color", required: false, default: 0xff8800 });
    // An embed without a colour starts the picker with none chosen.
    expect(buildEmbedForm("en", id, {}).toJSON().components[2].component.default).toBeUndefined();

    // The plain form has a box to type the hex code in.
    const typed = buildEmbedForm("en", id, { color: "#ff8800" }, { plain: true }).toJSON().components[2];
    expect(typed.label).toBe("Colour, like #7c5cff");
    expect(typed.component).toMatchObject({ type: ComponentType.TextInput, custom_id: "color", value: "#ff8800", max_length: 7 });
  });

  it("reads the colour from the picker or from what was typed", () => {
    const picked = (value) => ({ fields: new Map([["color", { type: ComponentType.ColorPicker, value }]]), getPickedColor: () => value });
    expect(readFormColor(picked(0x00ff00))).toEqual({ color: 0x00ff00, typed: "" });
    expect(readFormColor(picked(0))).toEqual({ color: 0, typed: "" });
    expect(readFormColor(picked(null))).toEqual({ color: null, typed: "" });
    const typed = (value) => ({ fields: new Map([["color", { type: ComponentType.TextInput, value }]]), getTextInputValue: () => value });
    expect(readFormColor(typed(" #00ff00 "))).toEqual({ color: 0x00ff00, typed: "#00ff00" });
    expect(readFormColor(typed(""))).toEqual({ color: null, typed: "" });
    expect(readFormColor(typed("green"))).toEqual({ color: undefined, typed: "green" });
  });
});

describe("/embed", () => {
  it("opens the form with the server's colour", async () => {
    const command = createEmbedCommand({ guildSettings: settings });
    const interaction = fakeInteraction();
    expect(await command.execute(interaction)).toBeNull();
    const form = interaction.showModal.mock.calls[0][0].toJSON();
    expect(form.custom_id).toBe(`embedform:post:${CHANNEL_ID}`);
    expect(form.components[2].component).toMatchObject({ type: ComponentType.ColorPicker, default: 0x7c5cff });
  });

  it("opens the form with a box for the colour when Discord turns the picker down", async () => {
    const command = createEmbedCommand({ guildSettings: settings });
    const refusedOnce = fakeInteraction();
    refusedOnce.showModal.mockImplementationOnce(async () => Promise.reject(Object.assign(new Error("Invalid Form Body"), { code: 50035 })));
    expect(await command.execute(refusedOnce)).toBeNull();
    expect(refusedOnce.showModal).toHaveBeenCalledTimes(2);
    expect(refusedOnce.showModal.mock.calls[0][0].toJSON().components[2].component.type).toBe(ComponentType.ColorPicker);
    expect(refusedOnce.showModal.mock.calls[1][0].toJSON().components[2].component).toMatchObject({ type: ComponentType.TextInput, value: "#7c5cff" });

    // For a while after that, forms open plain at once: there's no time to try twice on every click.
    const next = fakeInteraction();
    await command.execute(next);
    expect(next.showModal).toHaveBeenCalledTimes(1);
    expect(next.showModal.mock.calls[0][0].toJSON().components[2].component.type).toBe(ComponentType.TextInput);

    // Any other failure is passed on as it is.
    const broken = fakeInteraction();
    broken.showModal.mockImplementation(async () => Promise.reject(Object.assign(new Error("Unknown interaction"), { code: 10062 })));
    await expect(command.execute(broken)).rejects.toThrow("Unknown interaction");
  });

  it("posts the colour picked in the form", async () => {
    const command = createEmbedCommand({ guildSettings: settings });
    const channel = fakeChannel();
    const interaction = fakeInteraction({ channel, customId: `embedform:post:${CHANNEL_ID}`, fields: { title: "Rules" } });
    interaction.fields.fields = new Map([["color", { type: ComponentType.ColorPicker, value: 0x00ff00 }]]);
    interaction.fields.getPickedColor = () => 0x00ff00;
    expect((await formHandler(command)(interaction)).key).toBe("embedPosted");
    expect(channel.send.mock.calls[0][0].embeds).toEqual([{ title: "Rules", color: 0x00ff00 }]);
  });

  it("refuses members without Manage Messages, and channels they can't post in", async () => {
    const command = createEmbedCommand({ guildSettings: settings });
    const noPermission = fakeInteraction({ permissions: [] });
    expect((await command.execute(noPermission)).key).toBe("modNoPermission");
    const blocked = fakeInteraction({ channel: fakeChannel({ memberCanPost: false }) });
    expect((await command.execute(blocked)).key).toBe("embedYouCantPost");
    const botBlocked = fakeInteraction({ channel: fakeChannel({ botCanPost: false }) });
    expect((await command.execute(botBlocked)).key).toBe("embedBotCantPost");
  });

  it("posts the embed and lists it for the dashboard", async () => {
    const sentMessages = new SentMessageStore(openDatabase(":memory:"));
    const command = createEmbedCommand({ guildSettings: settings, sentMessages });
    const channel = fakeChannel();
    const interaction = fakeInteraction({
      channel,
      customId: `embedform:post:${CHANNEL_ID}`,
      fields: { title: "Rules", description: "Be nice", color: "#ff0000", image: "", footer: "Thanks" },
    });
    const outcome = await formHandler(command)(interaction);
    expect(outcome.key).toBe("embedPosted");
    expect(channel.send).toHaveBeenCalledWith({
      content: undefined,
      embeds: [{ title: "Rules", description: "Be nice", color: 0xff0000, footer: { text: "Thanks" } }],
      allowedMentions: { parse: [] },
    });
    expect(sentMessages.get(GUILD_ID, MESSAGE_ID)).toMatchObject({ summary: "Rules", sentBy: MOD_ID });
  });

  it("refuses an empty form, a bad colour and a bad image link", async () => {
    const command = createEmbedCommand({ guildSettings: settings });
    const run = (fields) => formHandler(command)(fakeInteraction({ customId: `embedform:post:${CHANNEL_ID}`, fields }));
    expect((await run({ footer: "only a footer" })).key).toBe("embedEmpty");
    expect((await run({ title: "T", color: "blue" })).key).toBe("embedBadColor");
    expect((await run({ title: "T", image: "javascript:alert(1)" })).key).toBe("embedInvalid");
  });

  it("edits a bot embed and keeps what the form doesn't show", async () => {
    const message = {
      id: MESSAGE_ID,
      url: "https://discord.com/channels/x/y/z",
      author: { id: BOT_ID },
      content: "Read this:",
      embeds: [
        { toJSON: () => ({ title: "Old", description: "Old text", fields: [{ name: "A", value: "1" }], thumbnail: { url: "https://x/t.png" } }) },
        { toJSON: () => ({ title: "Second" }) },
      ],
    };
    message.edit = vi.fn(async () => message);
    const channel = fakeChannel({ message });
    const command = createEmbedCommand({ guildSettings: settings });

    const open = fakeInteraction({ channel, subcommand: "edit", options: { message: MESSAGE_ID } });
    message.embeds[0].title = "Old";
    message.embeds[0].description = "Old text";
    await command.execute(open);
    expect(open.showModal.mock.calls[0][0].toJSON().components[0].component.value).toBe("Old");

    const save = fakeInteraction({ channel, customId: `embedform:edit:${CHANNEL_ID}:${MESSAGE_ID}`, fields: { title: "New", description: "New text" } });
    const outcome = await formHandler(command)(save);
    expect(outcome.key).toBe("embedEdited");
    expect(message.edit).toHaveBeenCalledWith({
      content: "Read this:",
      embeds: [{ title: "New", description: "New text", fields: [{ name: "A", value: "1", inline: false }], thumbnail: { url: "https://x/t.png" } }, { title: "Second" }],
      allowedMentions: { parse: [] },
    });
  });

  it("refuses an edit that makes the message's embeds too long together", async () => {
    const message = { id: MESSAGE_ID, author: { id: BOT_ID }, content: "", embeds: [{ toJSON: () => ({ title: "Old" }) }, { toJSON: () => ({ description: "x".repeat(4000) }) }], edit: vi.fn() };
    const command = createEmbedCommand({ guildSettings: settings });
    const save = fakeInteraction({ channel: fakeChannel({ message }), customId: `embedform:edit:${CHANNEL_ID}:${MESSAGE_ID}`, fields: { description: "y".repeat(2001) } });
    expect((await formHandler(command)(save)).key).toBe("embedInvalid");
    expect(message.edit).not.toHaveBeenCalled();
  });

  it("only edits the bot's own messages", async () => {
    const message = { id: MESSAGE_ID, author: { id: "1" }, embeds: [{}] };
    const command = createEmbedCommand({ guildSettings: settings });
    const interaction = fakeInteraction({ channel: fakeChannel({ message }), subcommand: "edit", options: { message: MESSAGE_ID } });
    expect((await command.execute(interaction)).key).toBe("embedNotMine");
    expect(interaction.reply.mock.calls[0][0].flags).toBe(MessageFlags.Ephemeral);
  });
});
