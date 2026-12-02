import { ButtonStyle } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { createSaveMessageCommands, SAVE_DELETE_ID } from "../src/commands/saveMessage.js";
import { Status } from "../src/logs/actionLog.js";
import { buildDropMessage, createDropClaimer, dropButtonId, parseDropButton } from "../src/giveaways/drops.js";

const HOST = "300000000000000010";
const ROLE = "700000000000000001";
const WINNER = "300000000000000020";
const OTHER = "300000000000000030";

describe("drop buttons", () => {
  it("round-trip the host and role", () => {
    expect(parseDropButton(dropButtonId(HOST, ROLE))).toEqual({ hostId: HOST, roleId: ROLE });
    expect(parseDropButton(dropButtonId(HOST, null))).toEqual({ hostId: HOST, roleId: null });
    expect(parseDropButton("gdrop:nope")).toBeUndefined();
  });
});

function dropMessage(id = "m1") {
  const built = buildDropMessage({ prize: "Nitro", hostId: HOST, roleId: null, language: "en" });
  return { id, embeds: built.embeds.map((embed) => embed.toJSON()), components: built.components.map((row) => ({ components: row.components.map((button) => button.toJSON()) })) };
}

function click(userId, message, { roles = [], customId = dropButtonId(HOST, null) } = {}) {
  return {
    customId,
    locale: "en-US",
    guildId: "1",
    message,
    user: { id: userId },
    member: { roles: { cache: new Map(roles.map((role) => [role, {}])) } },
    inCachedGuild: () => true,
    reply: vi.fn(async () => {}),
    update: vi.fn(async () => {}),
    followUp: vi.fn(async () => {}),
  };
}

describe("claiming a drop", () => {
  const claimer = () => createDropClaimer({ language: () => "en", now: () => 1_700_000_000_000 });

  it("gives it to the first click only, even when clicks race", async () => {
    const claim = claimer();
    const message = dropMessage();
    const first = click(WINNER, message);
    const second = click(OTHER, message);
    await Promise.all([claim(first), claim(second)]);
    expect(first.update).toHaveBeenCalledTimes(1);
    const updated = first.update.mock.calls[0][0];
    expect(updated.components[0].components[0].data.disabled).toBe(true);
    expect(updated.embeds[0].data.title).toBe("🎁 Nitro");
    expect(first.followUp.mock.calls[0][0].content).toContain(`<@${WINNER}>`);
    expect(second.update).not.toHaveBeenCalled();
    expect(second.reply.mock.calls[0][0].content).toMatch(/already claimed/);
  });

  it("refuses the host, people without the role and claimed drops", async () => {
    const claim = claimer();
    const own = click(HOST, dropMessage("m2"));
    await claim(own);
    expect(own.reply.mock.calls[0][0].content).toMatch(/can't claim/);

    const noRole = click(WINNER, dropMessage("m3"), { customId: dropButtonId(HOST, ROLE) });
    await claim(noRole);
    expect(noRole.update).not.toHaveBeenCalled();

    const claimed = dropMessage("m4");
    claimed.components[0].components[0].disabled = true;
    const late = click(WINNER, claimed);
    await claim(late);
    expect(late.update).not.toHaveBeenCalled();
  });
});

describe("Save message", () => {
  const target = {
    content: "Patch notes are out",
    url: "https://discord.com/channels/1/2/3",
    channelId: "2",
    createdTimestamp: 1_700_000_000_000,
    guild: { name: "Rabble HQ" },
    author: { username: "moe", displayAvatarURL: () => "https://cdn.example/a.png" },
    attachments: new Map([
      ["a", { name: "shot.png", url: "https://cdn.example/shot.png", contentType: "image/png" }],
      ["b", { name: "notes.txt", url: "https://cdn.example/notes.txt", contentType: "text/plain" }],
    ]),
  };
  const interaction = () => ({ locale: "en-US", user: { id: WINNER }, targetMessage: target, reply: vi.fn(async () => {}) });

  it("DMs a copy with the image, other files, a jump link and Delete", async () => {
    const dm = vi.fn(async () => {});
    const [save] = createSaveMessageCommands({ dm });
    const asked = interaction();
    expect((await save.execute(asked)).key).toBe("saveDone");
    const copy = dm.mock.calls[0][1];
    const embed = copy.embeds[0].data;
    expect(embed.description).toContain("Patch notes are out");
    expect(embed.description).toContain("[notes.txt](https://cdn.example/notes.txt)");
    expect(embed.image.url).toBe("https://cdn.example/shot.png");
    const [jump, remove] = copy.components[0].components.map((button) => button.data);
    expect(jump).toMatchObject({ style: ButtonStyle.Link, url: target.url });
    expect(remove.custom_id).toBe(SAVE_DELETE_ID);
  });

  it("shows the copy privately when DMs are closed", async () => {
    const [save] = createSaveMessageCommands({ dm: vi.fn(async () => Promise.reject(Object.assign(new Error("closed"), { code: 50007 }))) });
    const asked = interaction();
    expect((await save.execute(asked)).key).toBe("saveDmClosed");
    expect(asked.reply.mock.calls[0][0].embeds).toHaveLength(1);
  });

  it("deletes a saved copy from the DM", async () => {
    const [save] = createSaveMessageCommands({ dm: vi.fn() });
    const message = { delete: vi.fn(async () => {}) };
    await save.components[SAVE_DELETE_ID].handle({ inGuild: () => false, deferUpdate: vi.fn(async () => {}), message });
    expect(message.delete).toHaveBeenCalled();
  });
});

describe("/firstmessage", () => {
  const first = { url: "https://discord.com/channels/1/2/9", author: { id: HOST }, createdTimestamp: 1_600_000_000_000 };
  const run = (canRead) => {
    const fetch = vi.fn(async () => new Map([["9", first]]));
    const channel = { id: "2", messages: { fetch }, permissionsFor: () => ({ has: () => canRead }) };
    fetch.mockResolvedValue({ first: () => first });
    const interaction = {
      locale: "en-US",
      channel,
      channelId: "2",
      member: {},
      guild: { members: { me: {} } },
      inCachedGuild: () => true,
      options: { getChannel: () => null },
      reply: vi.fn(async () => {}),
    };
    return { interaction, fetch };
  };

  it("links the oldest message", async () => {
    const [, command] = createSaveMessageCommands({ dm: vi.fn() });
    const { interaction, fetch } = run(true);
    expect((await command.execute(interaction)).status).toBe(Status.SUCCESS);
    expect(fetch).toHaveBeenCalledWith({ after: "0", limit: 1 });
    expect(interaction.reply.mock.calls[0][0].components[0].components[0].data.url).toBe(first.url);
  });

  it("refuses channels the member can't read", async () => {
    const [, command] = createSaveMessageCommands({ dm: vi.fn() });
    const { interaction, fetch } = run(false);
    expect((await command.execute(interaction)).key).toBe("firstMessageNoAccess");
    expect(fetch).not.toHaveBeenCalled();
  });
});
