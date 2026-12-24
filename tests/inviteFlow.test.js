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
  return { begin, state, cookies: { rabble_oauth_state: cookieOf(begin, "rabble_oauth_state"), rabble_invite: cookieOf(begin, "rabble_invite") } };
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
    expect(cookieOf(callback, "rabble_session")).toBeDefined();
    expect(forgetBotGuilds).toHaveBeenCalledOnce();
    // The site's buttons point at /invite.
    const me = (await dash.send({ rabble_session: cookieOf(callback, "rabble_session") }, "GET", "/api/me")).json();
    expect(me.inviteUrl).toBe(`${ORIGIN}/invite`);
    await dash.app.close();
    closeDatabase(dash.db);
  });

  it("ignores a server ID on a plain login, a bad one, and a cancelled invite", async () => {
    const dash = await proDashboard({ discordExtra: { inviteUrl } });
    // A plain login with guild_id tacked on goes to the server list as usual.
    const login = await dash.app.inject({ method: "GET", url: "/auth/login" });
    const loginState = new URL(login.headers.location).searchParams.get("state");
    const plain = await dash.app.inject({ method: "GET", url: `/auth/callback?code=abc&state=${loginState}&guild_id=${G1}`, cookies: { rabble_oauth_state: cookieOf(login, "rabble_oauth_state") } });
    expect(plain.headers.location).toBe("/servers");
    // Not a server ID.
    const bad = await start(dash);
    const odd = await dash.app.inject({ method: "GET", url: `/auth/callback?code=abc&state=${bad.state}&guild_id=..%2Fdev`, cookies: bad.cookies });
    expect(odd.headers.location).toBe("/servers");
    // Cancel on Discord's page: back home, without the failed-login notice.
    const cancelled = await start(dash);
    const back = await dash.app.inject({ method: "GET", url: `/auth/callback?error=access_denied&state=${cancelled.state}`, cookies: cancelled.cookies });
    expect(back.headers.location).toBe("/");
    // Cancelling is quiet even when the browser lost the cookies from /invite.
    const lost = await dash.app.inject({ method: "GET", url: "/auth/callback?error=access_denied&state=x" });
    expect(lost.headers.location).toBe("/");
    // A wrong state without a server is still a failed login.
    const forged = await start(dash);
    const refused = await dash.app.inject({ method: "GET", url: "/auth/callback?code=abc&state=nope", cookies: forged.cookies });
    expect(refused.headers.location).toBe("/?login=failed");
    // ?guild= must be a server ID to be passed on.
    const { begin } = await start(dash, "/invite?guild=abc");
    expect(begin.headers.location).not.toContain("guild_id");
    await dash.app.close();
    closeDatabase(dash.db);
  });

  it("still reaches the new server's dashboard when the trip back can't be trusted", async () => {
    const forgetBotGuilds = vi.fn();
    const exchangeCode = vi.fn(async () => ({ accessToken: "token", expiresInSeconds: 3600 }));
    const dash = await proDashboard({ discordExtra: { inviteUrl, forgetBotGuilds, exchangeCode } });
    // The browser came back without the cookies from /invite (another browser,
    // or they ran out): the code isn't used, and a fresh login is started that
    // ends on the server's page.
    const stray = await dash.app.inject({ method: "GET", url: `/auth/callback?code=abc&state=whatever&guild_id=${G1}&permissions=8` });
    expect(exchangeCode).not.toHaveBeenCalled();
    const again = new URL(stray.headers.location);
    expect(again.origin + again.pathname).toBe("https://discord.com/oauth2/authorize");
    expect(cookieOf(stray, "rabble_session")).toBeUndefined();
    const cookies = { rabble_oauth_state: cookieOf(stray, "rabble_oauth_state"), rabble_next: cookieOf(stray, "rabble_next") };
    const callback = await dash.app.inject({ method: "GET", url: `/auth/callback?code=def&state=${again.searchParams.get("state")}`, cookies });
    expect(callback.headers.location).toBe(`/g/${G1}?added=1`);
    const session = cookieOf(callback, "rabble_session");
    expect(session).toBeDefined();
    expect(forgetBotGuilds).toHaveBeenCalledTimes(2);

    // The same trip arriving a second time, now logged in: straight to the
    // server's page, and the login is kept.
    const twice = await dash.app.inject({ method: "GET", url: `/auth/callback?code=abc&state=whatever&guild_id=${G1}`, cookies: { rabble_session: session } });
    expect(twice.headers.location).toBe(`/g/${G1}?added=1`);
    expect(cookieOf(twice, "rabble_session")).toBeUndefined();
    expect((await dash.send({ rabble_session: session }, "GET", "/api/me")).statusCode).toBe(200);
    // A repeated plain login while logged in shows no error either.
    const repeat = await dash.app.inject({ method: "GET", url: "/auth/callback?code=abc&state=whatever", cookies: { rabble_session: session } });
    expect(repeat.headers.location).toBe("/servers");

    // Discord refused the code (it was already used): same way out.
    exchangeCode.mockRejectedValueOnce(new Error("invalid_grant"));
    const begun = await start(dash);
    const used = await dash.app.inject({ method: "GET", url: `/auth/callback?code=abc&state=${begun.state}&guild_id=${G1}`, cookies: begun.cookies });
    expect(new URL(used.headers.location).pathname).toBe("/oauth2/authorize");

    // A server ID that isn't one never becomes an address.
    const odd = await dash.app.inject({ method: "GET", url: "/auth/callback?code=abc&state=x&guild_id=..%2Fdev" });
    expect(odd.headers.location).toBe("/?login=failed");
    // Adding the bot gets an hour, not a login's ten minutes.
    expect(begun.begin.cookies.find((entry) => entry.name === "rabble_oauth_state").maxAge).toBe(3600);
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
