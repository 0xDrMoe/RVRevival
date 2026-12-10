// Quick setup: the basics in one pass after adding the bot.
import { ChannelType } from "discord.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dashboardSource } from "./helpers/pageSource.js";
import { G1, G2, ORIGIN, proDashboard } from "./helpers/proDashboard.js";

describe("Quick setup's logs channel", () => {
  let app;
  afterEach(async () => {
    await app?.close();
  });
  const post = (cookies, guildId = G1) => app.inject({ method: "POST", url: `/api/guilds/${guildId}/setup/log-channel`, cookies, headers: { origin: ORIGIN }, payload: {} });

  it("makes a private channel once, and hands back the same one afterwards", async () => {
    const made = [];
    const channels = [{ id: "800000000000000001", name: "general", type: ChannelType.GuildText, position: 0 }];
    const createPrivateChannel = vi.fn(async (guildId, name) => {
      const channel = { id: "800000000000000009", name, type: ChannelType.GuildText, position: 1 };
      channels.push(channel);
      made.push(guildId);
      return channel;
    });
    let login;
    ({ app, login } = await proDashboard({ discordExtra: { createPrivateChannel, channels: vi.fn(async () => channels) } }));
    const cookies = await login();
    const first = await post(cookies);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ channel: { id: "800000000000000009", name: "rabble-logs" }, created: true });
    expect(createPrivateChannel).toHaveBeenCalledWith(G1, "rabble-logs", expect.stringContaining("moe"));
    const again = await post(cookies);
    expect(again.json()).toMatchObject({ channel: { id: "800000000000000009" }, created: false });
    expect(made).toEqual([G1]);
    // The page can then save it as the logs channel like any other.
    const saved = await app.inject({ method: "PUT", url: `/api/guilds/${G1}/settings`, cookies, headers: { origin: ORIGIN }, payload: { logsChannelId: "800000000000000009" } });
    expect(saved.statusCode).toBe(200);
  });

  it("says so when the bot can't make channels, and is only for people who manage the server", async () => {
    const createPrivateChannel = vi.fn(async () => {
      throw Object.assign(new Error("Missing Permissions"), { status: 403 });
    });
    let login;
    ({ app, login } = await proDashboard({ discordExtra: { createPrivateChannel } }));
    const cookies = await login();
    const refused = await post(cookies);
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ error: "no-permission", key: "api_setupNoChannel" });
    expect((await post(cookies, G2)).statusCode).toBe(403);
    expect(createPrivateChannel).toHaveBeenCalledTimes(1);
    expect((await post({})).statusCode).toBe(401);
  });
});

describe("Quick setup on the page", () => {
  const page = dashboardSource();
  const dialog = page.slice(page.indexOf("function openQuickSetup("), page.indexOf("// --- Cases ---"));

  it("opens by itself for a server that just added the bot, and from the Setup card", () => {
    expect(page).toMatch(/if \(justAdded && manage && !data\.devView\) \{\s+queueMicrotask\(\(\) => openQuickSetup\(/);
    expect(page).toContain('t("quickOpen")');
  });

  it("saves only what was answered, in one request", () => {
    expect(dialog.match(/method: "PUT"/g)).toHaveLength(1);
    expect(dialog).toContain("if (Object.keys(changes).length > 0)");
    for (const setting of ["logsChannelId", "serverLogChannelId", "modRoleIds", "automod", "welcomeChannelId"]) {
      expect(dialog, setting).toContain(`changes.${setting} =`);
    }
    // A server that already has automod keeps its own setup.
    expect(dialog).toContain("automod.disabled = automodOn;");
  });
});
