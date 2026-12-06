import { describe, expect, it, vi } from "vitest";
import { createDiscordApi } from "../src/dashboard/discordApi.js";
import { INVITE_PERMISSIONS } from "../src/guilds/invite.js";
import { closeDatabase } from "../src/storage/database.js";
import { G1, ORIGIN, proDashboard } from "./helpers/proDashboard.js";

const inviteUrl = (state, permissions, guildId) => `https://discord.com/oauth2/authorize?state=${state}&permissions=${permissions}${guildId ? `&guild_id=${guildId}` : ""}`;
const cookieOf = (response, name) => response.cookies.find((entry) => entry.name === name)?.value;

async function start(dash, url = "/invite") {
  const begin = await dash.app.inject({ method: "GET", url });
  const state = new URL(begin.headers.location).searchParams.get("state");
  return { begin, state, cookies: { rv_oauth_state: cookieOf(begin, "rv_oauth_state"), rv_invite: cookieOf(begin, "rv_invite") } };
}

describe("Add to Discord through the site", () => {
  it("builds an address that adds the bot and logs the person in", () => {
    const discord = createDiscordApi({ config: { token: "a.b.c", clientId: "100000000000000001", clientSecret: "s", url: ORIGIN } });
    const url = new URL(discord.inviteUrl("state123", INVITE_PERMISSIONS, G1));
    expect(url.origin + url.pathname).toBe("https://discord.com/oauth2/authorize");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "100000000000000001",
      response_type: "code",
      redirect_uri: `${ORIGIN}/auth/callback`,
      scope: "bot applications.commands identify guilds",
      permissions: INVITE_PERMISSIONS,
      state: "state123",
      guild_id: G1,
    });
    expect(new URL(discord.inviteUrl("s", INVITE_PERMISSIONS)).searchParams.has("guild_id")).toBe(false);
  });

  it("lands on the new server's dashboard, logged in", async () => {
    const forgetBotGuilds = vi.fn();
    const dash = await proDashboard({ discordExtra: { inviteUrl, forgetBotGuilds } });
    const { begin, state, cookies } = await start(dash, `/invite?guild=${G1}`);
    expect(begin.statusCode).toBe(302);
    expect(begin.headers.location).toBe(inviteUrl(state, INVITE_PERMISSIONS, G1));
    const callback = await dash.app.inject({ method: "GET", url: `/auth/callback?code=abc&state=${state}&guild_id=${G1}&permissions=8`, cookies });
    expect(callback.headers.location).toBe(`/g/${G1}?added=1`);
    expect(cookieOf(callback, "rv_session")).toBeDefined();
    expect(forgetBotGuilds).toHaveBeenCalledOnce();
    // The site's buttons point at /invite.
    const me = (await dash.send({ rv_session: cookieOf(callback, "rv_session") }, "GET", "/api/me")).json();
    expect(me.inviteUrl).toBe(`${ORIGIN}/invite`);
    await dash.app.close();
    closeDatabase(dash.db);
  });

  it("ignores a server ID on a plain login, a bad one, and a cancelled invite", async () => {
    const dash = await proDashboard({ discordExtra: { inviteUrl } });
    // A plain login with guild_id tacked on goes to the server list as usual.
    const login = await dash.app.inject({ method: "GET", url: "/auth/login" });
    const loginState = new URL(login.headers.location).searchParams.get("state");
    const plain = await dash.app.inject({ method: "GET", url: `/auth/callback?code=abc&state=${loginState}&guild_id=${G1}`, cookies: { rv_oauth_state: cookieOf(login, "rv_oauth_state") } });
    expect(plain.headers.location).toBe("/servers");
    // Not a server ID.
    const bad = await start(dash);
    const odd = await dash.app.inject({ method: "GET", url: `/auth/callback?code=abc&state=${bad.state}&guild_id=..%2Fdev`, cookies: bad.cookies });
    expect(odd.headers.location).toBe("/servers");
    // Cancel on Discord's page: back home, without the failed-login notice.
    const cancelled = await start(dash);
    const back = await dash.app.inject({ method: "GET", url: `/auth/callback?error=access_denied&state=${cancelled.state}`, cookies: cancelled.cookies });
    expect(back.headers.location).toBe("/");
    // A wrong state is still a failed login.
    const forged = await start(dash);
    const refused = await dash.app.inject({ method: "GET", url: `/auth/callback?code=abc&state=nope&guild_id=${G1}`, cookies: forged.cookies });
    expect(refused.headers.location).toBe("/?login=failed");
    // ?guild= must be a server ID to be passed on.
    const { begin } = await start(dash, "/invite?guild=abc");
    expect(begin.headers.location).not.toContain("guild_id");
    await dash.app.close();
    closeDatabase(dash.db);
  });

  it("falls back to Discord's plain invite page when it can't bring people back", async () => {
    const dash = await proDashboard();
    const begin = await dash.app.inject({ method: "GET", url: "/invite" });
    expect(begin.headers.location).toBe(`https://discord.com/oauth2/authorize?client_id=100000000000000001&scope=bot+applications.commands&permissions=${INVITE_PERMISSIONS}`);
    await dash.app.close();
    closeDatabase(dash.db);
  });
});
