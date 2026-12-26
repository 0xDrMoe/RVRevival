import { transcriptKey } from "../src/transcripts/linkPreview.js";
import { ChannelType } from "discord.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadDashboardConfig } from "../src/config.js";
import { assetVersion, buildDashboard, idCreatedAt } from "../src/dashboard/app.js";
import { canManage, DiscordApiError } from "../src/dashboard/discordApi.js";
import { SessionStore } from "../src/dashboard/sessions.js";
import { checkSettingChanges, InvalidSetting } from "../src/dashboard/settingsRules.js";
import { defaultAutomod } from "../src/automod/config.js";
import { DEFAULT_LEVELING } from "../src/leveling/config.js";
import { LevelStore } from "../src/leveling/levelStore.js";
import { TicketStore } from "../src/tickets/ticketStore.js";
import { BotStatsStore } from "../src/stats/botStats.js";
import { CommandUsageStore } from "../src/stats/commandUsage.js";
import { MemberEvent, MemberEventStore } from "../src/members/memberEventStore.js";
import { SavedRoles, SavedRoleStore } from "../src/members/savedRoleStore.js";
import { CaseAction, CaseStore } from "../src/moderation/caseStore.js";
import { GuildSettings, Setting } from "../src/settings/guildSettings.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";
import { VoiceTimeStore } from "../src/voice/voiceTimeStore.js";
import { fakeLogger } from "./helpers/fakes.js";

const URL_ORIGIN = "https://dash.example.com";
const GUILD_ID = "900000000000000001";
const OTHER_GUILD_ID = "900000000000000002";
const NO_BOT_GUILD_ID = "900000000000000003";
const USER_ID = "300000000000000001";
const ROLE_ID = "700000000000000001";
const TEXT_ID = "800000000000000001";
const LOGS_ID = "800000000000000002";
const VOICE_ID = "800000000000000003";
const SECRET = "x".repeat(40);
const MANAGE_GUILD = String(1 << 5);

const config = {
  token: ["a".repeat(24), "b".repeat(6), "c".repeat(27)].join("."),
  clientId: "100000000000000001",
  clientSecret: "client-secret",
  url: URL_ORIGIN,
  port: 3080,
  sessionSecret: SECRET,
};

function fakeDiscord() {
  return {
    clientId: config.clientId,
    authorizeUrl: (state) => `https://discord.com/oauth2/authorize?state=${state}`,
    exchangeCode: vi.fn(async () => ({ accessToken: "user-access-token", expiresInSeconds: 604800 })),
    revokeToken: vi.fn(async () => {}),
    fetchUser: vi.fn(async () => ({ id: USER_ID, username: "moe", global_name: "Moe", avatar: null })),
    fetchUserGuilds: vi.fn(async () => [
      { id: GUILD_ID, name: "Rumbleverse Revival", icon: null, owner: false, permissions: MANAGE_GUILD },
      { id: OTHER_GUILD_ID, name: "Just a member", icon: null, owner: false, permissions: "0" },
      { id: NO_BOT_GUILD_ID, name: "My own server", icon: "abc", owner: true, permissions: "0" },
    ]),
    botGuildIds: vi.fn(async () => new Set([GUILD_ID, OTHER_GUILD_ID])),
    botReach: vi.fn(async () => ({ servers: 2, members: 1500 })),
    guild: vi.fn(async (id) => ({
      id,
      name: "Rumbleverse Revival",
      icon: null,
      roles: [
        { id, name: "@everyone", color: 0, position: 0, managed: false },
        { id: ROLE_ID, name: "Mods", color: 0, position: 3, managed: false },
      ],
      emojis: [
        { id: "800000000000000001", name: "pog", animated: false, available: true, roles: [] },
        { id: "800000000000000002", name: "dance", animated: true, available: false, roles: [] },
      ],
    })),
    channels: vi.fn(async () => [
      { id: TEXT_ID, name: "general", type: ChannelType.GuildText, position: 1 },
      { id: LOGS_ID, name: "bot-logs", type: ChannelType.GuildText, position: 2 },
      { id: VOICE_ID, name: "Voice", type: ChannelType.GuildVoice, position: 3 },
    ]),
    member: vi.fn(async () => null),
    user: vi.fn(async () => null),
    ban: vi.fn(async () => null),
    searchMembers: vi.fn(async () => []),
    memberList: vi.fn(async () => ({ members: [], complete: true, loadedAt: Date.now() })),
    postMessage: vi.fn(async () => ({})),
    editMessage: vi.fn(async () => ({})),
    botUser: vi.fn(async () => ({ id: config.clientId, username: "rabble", global_name: "Rabble", avatar: "abc", banner: null })),
    botMember: vi.fn(async () => ({ nick: null, avatar: null, banner: null })),
    editBotProfile: vi.fn(async (guildId, profile) => ({ nick: profile.nick ?? null, avatar: profile.avatar ? "a_new" : null, banner: null })),
  };
}

describe("dashboard", () => {
  let db;
  let discord;
  let guildSettings;
  let store;
  let app;

  beforeEach(async () => {
    db = openDatabase();
    discord = fakeDiscord();
    guildSettings = new GuildSettings(db);
    store = new CaseStore(db);
    app = await buildDashboard({ config, db, discord, guildSettings, store, logger: fakeLogger() });
  });

  afterEach(async () => {
    await app.close();
    closeDatabase(db);
  });

  // Logs in through Discord (faked) and returns the session cookie header.
  async function login() {
    const start = await app.inject({ method: "GET", url: "/auth/login" });
    const stateCookie = start.cookies.find((cookie) => cookie.name === "rabble_oauth_state");
    const state = new URL(start.headers.location).searchParams.get("state");
    const callback = await app.inject({
      method: "GET",
      url: `/auth/callback?code=abc&state=${state}`,
      cookies: { rabble_oauth_state: stateCookie.value },
    });
    expect(callback.headers.location).toBe("/servers");
    const session = callback.cookies.find((cookie) => cookie.name === "rabble_session");
    expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax" });
    return { rabble_session: session.value };
  }

  const write = (cookies, method, url, payload) =>
    app.inject({ method, url, cookies, payload, headers: { origin: URL_ORIGIN } });

  it("serves the page with strict security headers", async () => {
    const page = await app.inject({ method: "GET", url: "/" });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain("Rabble");
    expect(page.headers["content-security-policy"]).toContain("script-src 'self'");
    expect(page.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(page.headers["x-content-type-options"]).toBe("nosniff");
    expect(page.headers["content-security-policy"]).toContain("object-src 'none'");
    expect(page.headers["x-frame-options"]).toBe("DENY");
    expect(page.headers["cross-origin-opener-policy"]).toBe("same-origin");
    expect(page.headers["permissions-policy"]).toContain("camera=()");
    expect(page.headers["strict-transport-security"]).toBe("max-age=31536000");
  });

  it("replaces this browser's old login when it logs in again", async () => {
    const first = await login();
    const start = await app.inject({ method: "GET", url: "/auth/login" });
    const state = new URL(start.headers.location).searchParams.get("state");
    const stateCookie = start.cookies.find((cookie) => cookie.name === "rabble_oauth_state");
    await app.inject({
      method: "GET",
      url: `/auth/callback?code=abc&state=${state}`,
      cookies: { ...first, rabble_oauth_state: stateCookie.value },
    });
    expect((await app.inject({ method: "GET", url: "/api/me", cookies: first })).statusCode).toBe(401);
  });

  it("fills in the site's address for link previews and compresses what it sends", async () => {
    for (const url of ["/", "/index.html"]) {
      const page = await app.inject({ method: "GET", url });
      expect(page.statusCode).toBe(200);
      expect(page.headers["content-type"]).toContain("text/html");
      expect(page.headers["cache-control"]).toBe("no-cache");
      expect(page.body).toContain(`<meta property="og:image" content="${URL_ORIGIN}/og-image.jpg" />`);
      expect(page.body).not.toContain("%BASE_URL%");
    }
    const script = await app.inject({ method: "GET", url: "/app.js", headers: { "accept-encoding": "br, gzip" } });
    expect(script.statusCode).toBe(200);
    expect(script.headers["content-encoding"]).toBe("br");
    const image = await app.inject({ method: "GET", url: "/og-image.jpg" });
    expect(image.statusCode).toBe(200);
    expect(image.headers["content-type"]).toBe("image/jpeg");
  });

  it("serves the page for every address the app draws, without logging in", async () => {
    for (const url of ["/", "/servers", "/guide", "/status", "/changelog", `/appeal/${GUILD_ID}`, `/g/${GUILD_ID}`, `/g/${GUILD_ID}/cases?user=1`]) {
      const page = await app.inject({ method: "GET", url });
      expect(page.statusCode, url).toBe(200);
      expect(page.headers["content-type"], url).toContain("text/html");
      expect(page.body, url).toMatch(/<script type="module" src="\/app\.js\?v=[0-9a-f]{12}">/);
    }
  });

  it("caches versioned scripts and styles for a year, and the page never", async () => {
    const page = await app.inject({ method: "GET", url: "/" });
    const version = page.body.match(/app\.js\?v=([0-9a-f]{12})/)[1];
    expect(page.body).toContain(`/style.css?v=${version}`);
    expect(page.body).toContain('"@type":"SoftwareApplication"');
    expect(page.body).toContain('<meta name="theme-color" content="#7c5cff" />');
    const script = await app.inject({ method: "GET", url: `/app.js?v=${version}` });
    expect(script.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    const unversioned = await app.inject({ method: "GET", url: "/guide.js" });
    expect(unversioned.headers["cache-control"]).not.toContain("immutable");
    const font = await app.inject({ method: "GET", url: "/og-image.jpg" });
    expect(font.headers["cache-control"]).toBe("public, max-age=604800");
    expect(assetVersion()).toBe(version);
  });

  it("gives each page its own title and link preview in the HTML", async () => {
    const pageAt = async (url) => (await app.inject({ method: "GET", url })).body;
    const home = await pageAt("/");
    expect(home).toContain("<title>Rabble: Discord bot and dashboard</title>");
    expect(home).toContain(`<link rel="canonical" href="${URL_ORIGIN}/" />`);
    expect(await pageAt("/index.html")).toBe(home);
    const topic = await pageAt("/guide?topic=cmdban&utm_source=discord");
    expect(topic).toContain("<title>/ban command · Rabble Guide</title>");
    expect(topic).toContain(`<link rel="canonical" href="${URL_ORIGIN}/guide?topic=cmdban" />`);
    expect(topic).toContain(`<meta property="og:url" content="${URL_ORIGIN}/guide?topic=cmdban" />`);
    expect(topic).toContain('<meta property="og:title" content="/ban command · Rabble Guide" />');
    expect(topic).not.toContain('"@type":"SoftwareApplication"');
    expect(await pageAt("/guide?topic=nope")).toBe(await pageAt("/guide"));
    expect(await pageAt("/status")).toContain('<meta property="og:title" content="Rabble status" />');
    expect(await pageAt("/changelog")).toContain("<title>Changelog · Rabble</title>");
    expect(await pageAt("/terms")).toContain('<meta property="og:title" content="Rabble Terms of Service" />');
    expect(await pageAt("/privacy")).toContain(`<meta property="og:url" content="${URL_ORIGIN}/privacy" />`);
    const cases = await pageAt(`/g/${GUILD_ID}/cases?user=1`);
    expect(cases).toContain("<title>Cases · Rabble dashboard</title>");
    expect(cases).toContain('<meta name="robots" content="noindex" />');
    expect(cases).not.toContain(GUILD_ID);
    expect(cases).not.toContain('rel="canonical"');
    for (const url of ["/", "/guide?part=moderation", "/servers", `/appeal/${GUILD_ID}`, "/terms"]) {
      const page = await pageAt(url);
      expect(page, url).not.toMatch(/%[A-Z_]+%/);
      expect(page.match(/<title>/g), url).toHaveLength(1);
      expect(page.match(/<meta name="description"/g), url).toHaveLength(1);
    }
  });

  it("tells search engines what to crawl", async () => {
    const robots = await app.inject({ method: "GET", url: "/robots.txt" });
    expect(robots.statusCode).toBe(200);
    expect(robots.body).toContain("Disallow: /api/");
    expect(robots.body).toContain(`Sitemap: ${URL_ORIGIN}/sitemap.xml`);
    const sitemap = await app.inject({ method: "GET", url: "/sitemap.xml" });
    expect(sitemap.headers["content-type"]).toContain("application/xml");
    for (const path of ["/", "/guide", "/status", "/changelog", "/terms", "/privacy", "/guide?part=moderation", "/guide?topic=cmdban"]) {
      expect(sitemap.body).toContain(`<loc>${URL_ORIGIN}${path}</loc>`);
    }
    expect(sitemap.body).not.toContain("/servers");
    expect(sitemap.body).not.toContain("/g/");
  });

  it("sends /discord to the support server's invite, and is a 404 until one is set", async () => {
    const unset = await app.inject({ method: "GET", url: "/discord", headers: { accept: "text/html" } });
    expect(unset.statusCode).toBe(404);
    expect(unset.headers["content-type"]).toContain("text/html");

    const invite = "https://discord.gg/rabble";
    const other = await buildDashboard({ config: { ...config, supportInvite: invite }, db, discord, guildSettings, store, logger: fakeLogger() });
    try {
      const response = await other.inject({ method: "GET", url: "/discord" });
      expect(response.statusCode).toBe(302);
      expect(response.headers.location).toBe(invite);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect((await other.inject({ method: "GET", url: "/discord?ref=x" })).headers.location).toBe(invite);
      expect((await other.inject({ method: "GET", url: "/api/public/stats" })).json().supportServer).toBe(true);
    } finally {
      await other.close();
    }
    const sitemap = await app.inject({ method: "GET", url: "/sitemap.xml" });
    expect(sitemap.body).not.toContain("/discord");
  });

  it("answers uptime monitors, with a 503 while the bot is offline", async () => {
    const offline = await app.inject({ method: "GET", url: "/healthz/bot" });
    expect(offline.statusCode).toBe(503);
    expect(offline.json()).toMatchObject({ bot: "offline" });
    const dashboard = await app.inject({ method: "GET", url: "/healthz" });
    expect(dashboard.statusCode).toBe(200);
    expect(dashboard.json()).toMatchObject({ dashboard: "ok", bot: "offline" });
    new BotStatsStore(db).heartbeat(Date.now(), 30);
    const online = await app.inject({ method: "GET", url: "/healthz/bot" });
    expect(online.statusCode).toBe(200);
    expect(online.json()).toMatchObject({ bot: "online", ping: 30 });
  });

  it("keeps files, the API and unknown addresses apart from the app's pages", async () => {
    const script = await app.inject({ method: "GET", url: "/guide.js" });
    expect(script.headers["content-type"]).toContain("javascript");
    expect((await app.inject({ method: "GET", url: "/api/me" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/nothing-here" })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/g/1/2/3" })).statusCode).toBe(404);
  });

  it("serves the Terms of Service and Privacy Policy without logging in", async () => {
    for (const [url, title] of [["/terms", "Terms of Service"], ["/privacy", "Privacy Policy"]]) {
      const page = await app.inject({ method: "GET", url });
      expect(page.statusCode).toBe(200);
      expect(page.headers["content-type"]).toContain("text/html");
      expect(page.headers["content-security-policy"]).toContain("script-src 'self'");
      expect(page.body).toContain(`<h1>${title}</h1>`);
      expect(page.body).toContain(`<link rel="canonical" href="${URL_ORIGIN}${url}" />`);
      expect(page.body).not.toMatch(/%[A-Z_]+%/);
      expect(page.body).toContain("add LEGAL_CONTACT");
    }
    const script = await app.inject({ method: "GET", url: "/legal.js" });
    expect(script.statusCode).toBe(200);
  });

  it("shows the contact from LEGAL_CONTACT on the Terms and Privacy pages, safely", async () => {
    const pageWith = async (legalContact, url = "/privacy") => {
      const other = await buildDashboard({ config: { ...config, legalContact }, db, discord, guildSettings, store, logger: fakeLogger() });
      try {
        return (await other.inject({ method: "GET", url })).body;
      } finally {
        await other.close();
      }
    };
    expect(await pageWith("team@example.com")).toContain('<a href="mailto:team@example.com">team@example.com</a>');
    expect(await pageWith("https://discord.gg/abc", "/terms")).toContain('<a href="https://discord.gg/abc" rel="noopener">https://discord.gg/abc</a>');
    const plain = await pageWith("<script>alert(1)</script> on Discord");
    expect(plain).toContain("&#60;script&#62;alert(1)&#60;/script&#62; on Discord");
    expect(plain).not.toContain("<script>alert");
    expect(plain).not.toContain("add LEGAL_CONTACT");
  });

  it("shares only bot-wide totals on the public stats, without a login, and reuses them", async () => {
    store.createCase({ guildId: GUILD_ID, action: CaseAction.WARN, userId: USER_ID, moderatorId: "2", reason: "secret reason" });
    const stats = new BotStatsStore(db);
    stats.started(Date.now() - 60_000);
    stats.heartbeat(Date.now(), 42);
    stats.countCommand();
    stats.countCommand();

    const response = await app.inject({ method: "GET", url: "/api/public/stats" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      servers: 2,
      members: 1500,
      commandsRun: 2,
      cases: 1,
      tickets: 0,
      online: true,
      upSince: expect.any(Number),
      ping: 42,
      uptime: { percent: 100, days: expect.any(Array) },
      inviteUrl: expect.stringContaining(`client_id=${config.clientId}`),
      partnerApply: null,
      supportServer: false,
      voteLink: false,
      aiReady: true,
    });
    expect(response.body).not.toContain("secret reason");
    expect(response.body).not.toContain(USER_ID);

    stats.countCommand();
    await app.inject({ method: "GET", url: "/api/public/stats" });
    expect(discord.botReach).toHaveBeenCalledTimes(1);
  });

  it("rounds members, commands, cases and tickets down to the nearest 100 on the public stats", async () => {
    discord.botReach.mockResolvedValue({ servers: 37, members: 12_399 });
    const stats = new BotStatsStore(db);
    for (let i = 0; i < 250; i += 1) {
      stats.countCommand();
    }
    for (let i = 0; i < 101; i += 1) {
      store.createCase({ guildId: GUILD_ID, action: CaseAction.WARN, userId: USER_ID, moderatorId: "2", reason: "r" });
    }
    const body = (await app.inject({ method: "GET", url: "/api/public/stats" })).json();
    // Servers stay exact; counts under 100 (tickets here) are sent as they are.
    expect(body).toMatchObject({ servers: 37, members: 12_300, commandsRun: 200, cases: 100, tickets: 0 });
  });

  it("still shows the bot's own numbers when Discord can't be reached", async () => {
    discord.botReach.mockRejectedValue(new Error("down"));
    const response = await app.inject({ method: "GET", url: "/api/public/stats" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ servers: null, members: null, commandsRun: 0, online: false, upSince: null });
  });

  it("logs in with Discord and lists only the servers the person can manage", async () => {
    const cookies = await login();
    const me = await app.inject({ method: "GET", url: "/api/me", cookies });
    expect(me.statusCode).toBe(200);
    expect(me.json().user).toMatchObject({ id: USER_ID, username: "Moe" });
    expect(me.json().guilds).toEqual([
      { id: GUILD_ID, name: "Rumbleverse Revival", icon: null, botPresent: true, access: "manage", plan: "free" },
      { id: NO_BOT_GUILD_ID, name: "My own server", icon: "abc", botPresent: false, access: "manage", plan: null },
    ]);
    expect(me.headers["cache-control"]).toBe("no-store");
  });

  it("refuses a login whose state doesn't match", async () => {
    const start = await app.inject({ method: "GET", url: "/auth/login" });
    const stateCookie = start.cookies.find((cookie) => cookie.name === "rabble_oauth_state");
    const callback = await app.inject({
      method: "GET",
      url: "/auth/callback?code=abc&state=forged",
      cookies: { rabble_oauth_state: stateCookie.value },
    });
    expect(callback.headers.location).toBe("/?login=failed");
    expect(callback.cookies.some((cookie) => cookie.name === "rabble_session" && cookie.value)).toBe(false);
    expect(discord.exchangeCode).not.toHaveBeenCalled();
  });

  it("needs a login for the API", async () => {
    expect((await app.inject({ method: "GET", url: "/api/me" })).statusCode).toBe(401);
    const wrong = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}`, cookies: { rabble_session: "made-up" } });
    expect(wrong.statusCode).toBe(401);
  });

  it("still reads a login cookie saved under its old name", async () => {
    const { rabble_session: token } = await login();
    const old = await app.inject({ method: "GET", url: "/api/me", cookies: { rv_session: token } });
    expect(old.statusCode).toBe(200);
    const out = await write({ rv_session: token }, "POST", "/auth/logout");
    expect(out.cookies.filter((cookie) => !cookie.value).map((cookie) => cookie.name).sort()).toEqual(["rabble_session", "rv_session"]);
    expect((await app.inject({ method: "GET", url: "/api/me", cookies: { rv_session: token } })).statusCode).toBe(401);
  });

  it("only opens servers the person manages and the bot is in", async () => {
    const cookies = await login();
    const ok = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}`, cookies });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().access).toBe("manage");
    expect(ok.json().roles).toEqual([
      { id: ROLE_ID, name: "Mods", country: false, color: 0, position: 3, managed: false, hoist: false, mentionable: false, permissions: "0", emoji: null },
    ]);
    expect(ok.json().channels.map((channel) => channel.id)).toEqual([TEXT_ID, LOGS_ID, VOICE_ID]);
    expect(ok.json().emojis).toEqual([
      { id: "800000000000000001", name: "pog", animated: false, available: true },
      { id: "800000000000000002", name: "dance", animated: true, available: false },
    ]);

    expect((await app.inject({ method: "GET", url: `/api/guilds/${OTHER_GUILD_ID}`, cookies })).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: `/api/guilds/${NO_BOT_GUILD_ID}`, cookies })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: "/api/guilds/not-an-id", cookies })).statusCode).toBe(404);
  });

  it("marks the roles named after a country, the way /country finds them", async () => {
    discord.guild.mockImplementation(async (id) => ({
      id,
      name: "Rumbleverse Revival",
      roles: [
        { id: "700000000000000011", name: "Canada", position: 4, managed: false },
        { id: "700000000000000012", name: "  côte d’ivoire ", position: 3, managed: false },
        { id: "700000000000000013", name: "Canada Fans", position: 2, managed: false },
        { id: "700000000000000014", name: "Canada", position: 1, managed: true },
      ],
    }));
    const cookies = await login();
    const { roles } = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}`, cookies })).json();
    expect(roles.map((role) => role.country)).toEqual([true, true, false, false]);
  });

  it("re-reads the server list from Discord only every few minutes", async () => {
    const cookies = await login();
    await app.inject({ method: "GET", url: "/api/me", cookies });
    await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}`, cookies });
    expect(discord.fetchUserGuilds).toHaveBeenCalledTimes(1);
    // A refresh right away reuses the list (Discord allows few of these).
    await app.inject({ method: "GET", url: "/api/me?refresh=1", cookies });
    expect(discord.fetchUserGuilds).toHaveBeenCalledTimes(1);
    const later = Date.now() + 20_000;
    vi.spyOn(Date, "now").mockReturnValue(later);
    await app.inject({ method: "GET", url: "/api/me?refresh=1", cookies });
    expect(discord.fetchUserGuilds).toHaveBeenCalledTimes(2);
  });

  it("ends the session when Discord no longer accepts the login", async () => {
    const cookies = await login();
    discord.fetchUserGuilds.mockRejectedValue(new DiscordApiError(401, "Unauthorized"));
    expect((await app.inject({ method: "GET", url: "/api/me", cookies })).statusCode).toBe(401);
    discord.fetchUserGuilds.mockResolvedValue([]);
    expect((await app.inject({ method: "GET", url: "/api/me", cookies })).statusCode).toBe(401);
  });

  it("saves settings, posts the change in the logs channel and refuses other sites", async () => {
    const cookies = await login();
    await guildSettings.set(GUILD_ID, Setting.LOGS_CHANNEL, LOGS_ID);

    const forged = await app.inject({
      method: "PUT",
      url: `/api/guilds/${GUILD_ID}/settings`,
      cookies,
      payload: { modRoleIds: [ROLE_ID] },
      headers: { origin: "https://evil.example" },
    });
    expect(forged.statusCode).toBe(403);
    expect(guildSettings.get(GUILD_ID, Setting.MOD_ROLES)).toBeUndefined();

    const saved = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, {
      modRoleIds: [ROLE_ID],
      disabledLogEvents: ["memberJoin"],
      logIgnoredChannels: [VOICE_ID],
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().settings).toMatchObject({ modRoleIds: [ROLE_ID], disabledLogEvents: ["memberJoin"] });
    expect(guildSettings.getList(GUILD_ID, Setting.LOG_IGNORED_CHANNELS)).toEqual([VOICE_ID]);
    const [channelId, payload] = discord.postMessage.mock.calls[0];
    expect(channelId).toBe(LOGS_ID);
    expect(payload.embeds[0].title).toBe("Settings changed");
    expect(payload.embeds[0].fields).toContainEqual({ name: "Mod roles", value: `added <@&${ROLE_ID}>` });

    const cleared = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { modRoleIds: null });
    expect(cleared.json().settings.modRoleIds).toBeUndefined();
  });

  it("rejects invalid settings without saving any of them", async () => {
    const cookies = await login();
    const cases = [
      { modRoleIds: [GUILD_ID] },
      { staffRoleIds: ["700000000000000099"] },
      // One role the old way, and more roles than a server may have.
      { modRoleIds: ROLE_ID },
      { staffRoleIds: Array.from({ length: 6 }, () => ROLE_ID) },
      { logsChannelId: VOICE_ID },
      { disabledLogEvents: ["everything"] },
      { somethingElse: "1" },
      { modRoleIds: [ROLE_ID], logsChannelId: "nope" },
    ];
    for (const payload of cases) {
      const response = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, payload);
      expect(response.statusCode, JSON.stringify(payload)).toBe(400);
    }
    expect(guildSettings.all(GUILD_ID)).toEqual({});
  });

  it("searches, edits and deletes cases", async () => {
    const cookies = await login();
    for (const action of [CaseAction.WARN, CaseAction.BAN, CaseAction.WARN]) {
      store.createCase({ guildId: GUILD_ID, action, userId: USER_ID, moderatorId: "2", reason: "spam" });
    }
    store.setLogMessage(GUILD_ID, 3, LOGS_ID, "600000000000000001");

    const warns = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/cases?action=warn`, cookies });
    expect(warns.json().cases.map((entry) => entry.number)).toEqual([3, 1]);
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/cases?user=abc`, cookies })).statusCode).toBe(400);

    const edited = await write(cookies, "PATCH", `/api/guilds/${GUILD_ID}/cases/3`, { reason: "  alt account " });
    expect(edited.json().case.reason).toBe("alt account");
    expect(discord.editMessage).toHaveBeenCalledWith(LOGS_ID, "600000000000000001", expect.objectContaining({ embeds: expect.any(Array) }));

    const tooLong = await write(cookies, "PATCH", `/api/guilds/${GUILD_ID}/cases/3`, { reason: "x".repeat(513) });
    expect(tooLong.statusCode).toBe(400);

    expect((await write(cookies, "DELETE", `/api/guilds/${GUILD_ID}/cases/2`)).statusCode).toBe(200);
    expect(store.getCase(GUILD_ID, 2)).toBeUndefined();
    expect((await write(cookies, "DELETE", `/api/guilds/${GUILD_ID}/cases/2`)).statusCode).toBe(404);
  });

  it("opens one case by number for the case window", async () => {
    const cookies = await login();
    store.createCase({ guildId: GUILD_ID, action: CaseAction.TIMEOUT, userId: USER_ID, userTag: "moe", moderatorId: "2", reason: "spam", durationMs: 3600000, dmSent: false });
    store.createCase({ guildId: OTHER_GUILD_ID, action: CaseAction.BAN, userId: USER_ID, moderatorId: "2" });

    const found = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/cases/1`, cookies });
    expect(found.statusCode).toBe(200);
    expect(found.json().case).toMatchObject({ number: 1, action: "timeout", userTag: "moe", reason: "spam", durationMs: 3600000, dmSent: false });

    for (const number of ["2", "0", "abc", "1.5"]) {
      const missing = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/cases/${number}`, cookies });
      expect(missing.statusCode, number).toBe(404);
    }
    // Another server's case is out of reach without access to that server.
    const other = await app.inject({ method: "GET", url: `/api/guilds/${OTHER_GUILD_ID}/cases/1`, cookies });
    expect(other.statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/cases/1` })).statusCode).toBe(401);
  });

  it("reads the Overview's 30 days of cases through the time index", () => {
    const plan = db
      .prepare("EXPLAIN QUERY PLAN SELECT COUNT(*) FROM cases WHERE guild_id = ? AND created_at >= ?")
      .all(GUILD_ID, 0)
      .map((row) => row.detail)
      .join("\n");
    expect(plan).toContain("cases_by_time");
  });

  it("lets members with a dashboard role see the cases but not the settings", async () => {
    const cookies = await login();
    await guildSettings.set(OTHER_GUILD_ID, Setting.DASHBOARD_ROLES, [ROLE_ID]);
    discord.member.mockResolvedValue({ roles: [ROLE_ID] });

    const me = (await app.inject({ method: "GET", url: "/api/me", cookies })).json();
    expect(me.guilds.find((guild) => guild.id === OTHER_GUILD_ID)).toMatchObject({ access: "cases", botPresent: true });
    expect(discord.member).toHaveBeenCalledWith(OTHER_GUILD_ID, USER_ID);

    const guild = await app.inject({ method: "GET", url: `/api/guilds/${OTHER_GUILD_ID}`, cookies });
    expect(guild.json()).toMatchObject({ access: "cases", settings: null, channels: [], roles: [], emojis: [] });
    expect((await app.inject({ method: "GET", url: `/api/guilds/${OTHER_GUILD_ID}/cases`, cookies })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: `/api/guilds/${OTHER_GUILD_ID}/stats`, cookies })).statusCode).toBe(200);
    const settings = await write(cookies, "PUT", `/api/guilds/${OTHER_GUILD_ID}/settings`, { modRoleIds: [ROLE_ID] });
    expect(settings.statusCode).toBe(403);

    // Changing or deleting a case needs Manage Server, like /case delete.
    store.createCase({ guildId: OTHER_GUILD_ID, action: CaseAction.BAN, userId: USER_ID, moderatorId: "2", reason: "raid" });
    expect((await write(cookies, "PATCH", `/api/guilds/${OTHER_GUILD_ID}/cases/1`, { reason: "nothing happened" })).statusCode).toBe(403);
    expect((await write(cookies, "DELETE", `/api/guilds/${OTHER_GUILD_ID}/cases/1`)).statusCode).toBe(403);
    expect(store.getCase(OTHER_GUILD_ID, 1)).toMatchObject({ reason: "raid" });

    // Losing the role (or the setting) closes the door again.
    discord.member.mockResolvedValue({ roles: [] });
    expect((await app.inject({ method: "GET", url: `/api/guilds/${OTHER_GUILD_ID}/cases`, cookies })).statusCode).toBe(403);
    discord.member.mockResolvedValue(null);
    const after = (await app.inject({ method: "GET", url: "/api/me", cookies })).json();
    expect(after.guilds.map((entry) => entry.id)).not.toContain(OTHER_GUILD_ID);
  });

  it("saves dashboard roles", async () => {
    const cookies = await login();
    const saved = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { dashboardRoleIds: [ROLE_ID, ROLE_ID] });
    expect(saved.json().settings.dashboardRoleIds).toEqual([ROLE_ID]);
    const everyone = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { dashboardRoleIds: [GUILD_ID] });
    expect(everyone.statusCode).toBe(400);
  });

  it("saves skipped setup steps in order and refuses unknown ones", async () => {
    const cookies = await login();
    const saved = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { setupSkipped: ["welcome", "country", "welcome"] });
    expect(saved.json().settings.setupSkipped).toEqual(["country", "welcome"]);
    const unknown = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { setupSkipped: ["everything"] });
    expect(unknown.statusCode).toBe(400);
    const cleared = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { setupSkipped: [] });
    expect(cleared.json().settings.setupSkipped).toBeUndefined();
  });

  it("shows automod with its defaults, and saves a valid configuration", async () => {
    await guildSettings.set(GUILD_ID, Setting.LOGS_CHANNEL, LOGS_ID);
    const cookies = await login();
    const guild = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}`, cookies });
    expect(guild.json().settings.automod).toEqual(defaultAutomod());

    const wanted = defaultAutomod();
    wanted.enabled = true;
    wanted.rules.invites = { enabled: true, action: "warn" };
    wanted.rules.links.allowedDomains = ["https://www.YouTube.com/"];
    wanted.exemptRoleIds = [ROLE_ID];
    wanted.exemptChannelIds = [VOICE_ID];
    const saved = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { automod: wanted });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().settings.automod.rules.links.allowedDomains).toEqual(["youtube.com"]);
    expect(guildSettings.get(GUILD_ID, Setting.AUTOMOD)).toMatchObject({ enabled: true, exemptRoleIds: [ROLE_ID] });
    const [, logged] = discord.postMessage.mock.calls.at(-1);
    expect(logged.embeds[0].fields).toEqual([{ name: "Automod", value: expect.stringContaining("**Rules › Invite link › Action:** `delete` → `warn`") }]);

    const bad = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, {
      automod: { ...wanted, timeoutMinutes: 0 },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toMatchObject({ error: "invalid-setting", setting: "automod" });
    const foreign = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, {
      automod: { ...wanted, exemptRoleIds: [GUILD_ID] },
    });
    expect(foreign.statusCode).toBe(400);
  });

  it("shows leveling with its defaults, saves it and refuses roles the bot shouldn't give", async () => {
    await guildSettings.set(GUILD_ID, Setting.LOGS_CHANNEL, LOGS_ID);
    const cookies = await login();
    const guild = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}`, cookies });
    expect(guild.json().settings.leveling).toEqual({ ...DEFAULT_LEVELING });

    const wanted = {
      ...DEFAULT_LEVELING,
      enabled: true,
      announce: "channel",
      announceChannelId: TEXT_ID,
      message: "  GG {user}, level {level}!  ",
      rewards: [{ level: 10, roleId: ROLE_ID }],
      noXpChannelIds: [VOICE_ID],
    };
    const saved = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { leveling: wanted });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().settings.leveling).toMatchObject({ enabled: true, message: "GG {user}, level {level}!", noXpChannelIds: [VOICE_ID] });
    const [, logged] = discord.postMessage.mock.calls.at(-1);
    expect(logged.embeds[0].fields[0].value).toContain(`**Rewards:** added level 10\n**No XP channel:** added <#${VOICE_ID}>`);

    // Saving the same thing again changes nothing and logs nothing.
    const posts = discord.postMessage.mock.calls.length;
    await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { leveling: { ...wanted, message: "GG {user}, level {level}!" } });
    expect(discord.postMessage.mock.calls.length).toBe(posts);

    const refusals = [
      { ...wanted, announceChannelId: VOICE_ID },
      { ...wanted, rewards: [{ level: 0, roleId: ROLE_ID }] },
      { ...wanted, rewards: [{ level: 5, roleId: GUILD_ID }] },
      { ...wanted, rewards: [{ level: 5, roleId: ROLE_ID }, { level: 6, roleId: ROLE_ID }] },
      { ...wanted, enabled: "yes" },
    ];
    for (const leveling of refusals) {
      const bad = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { leveling });
      expect(bad.statusCode).toBe(400);
      expect(bad.json()).toMatchObject({ error: "invalid-setting", setting: "leveling" });
    }
    discord.guild.mockImplementation(async (id) => ({
      id,
      name: "Rumbleverse Revival",
      roles: [{ id: ROLE_ID, name: "Admins", position: 5, managed: false, permissions: String(1 << 3) }],
    }));
    const admin = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { leveling: wanted });
    expect(admin.statusCode).toBe(400);
  });

  it("shows the XP leaderboard a page at a time, and a member's level in their history", async () => {
    const levels = new LevelStore(db);
    for (let index = 0; index < 30; index += 1) {
      levels.setXp(GUILD_ID, `3000000000000001${String(index).padStart(2, "0")}`, (index + 1) * 100, `member${index}`);
    }
    levels.setXp(GUILD_ID, "300000000000000999", 0, "nobody");
    const cookies = await login();
    const first = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/levels`, cookies })).json();
    expect(first).toMatchObject({ enabled: false, page: 1, pageSize: 25, total: 30 });
    expect(first.entries).toHaveLength(25);
    expect(first.entries[0]).toMatchObject({ rank: 1, userId: "300000000000000129", userTag: "member29", xp: 3000, level: 8 });
    const second = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/levels?page=2`, cookies })).json();
    expect(second.entries.map((entry) => entry.rank)).toEqual([26, 27, 28, 29, 30]);
    const silly = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/levels?page=-4`, cookies })).json();
    expect(silly.page).toBe(1);

    store.createCase({ guildId: GUILD_ID, action: CaseAction.NOTE, userId: "300000000000000100", moderatorId: USER_ID });
    const history = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/members/300000000000000100`, cookies })).json();
    expect(history.level).toEqual({ level: 1, current: 0, needed: 155, xp: 100, messages: 0, rank: 30 });
    store.createCase({ guildId: GUILD_ID, action: CaseAction.NOTE, userId: "300000000000000999", moderatorId: USER_ID });
    const none = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/members/300000000000000999`, cookies })).json();
    expect(none.level).toBeNull();
  });

  it("saves the community settings and shows the default messages", async () => {
    await guildSettings.set(GUILD_ID, Setting.LOGS_CHANNEL, LOGS_ID);
    const cookies = await login();
    const guild = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}`, cookies });
    expect(guild.json().communityDefaults.welcomeMessage).toContain("{user}");
    // The Feeds page shows these as each message box's placeholder.
    expect(guild.json().communityDefaults.feedMessages.twitch).toContain("Twitch");
    expect(guild.json().communityDefaults.feedMessages.youtube).toContain("{title}");
    expect(guild.json().guild.community).toBe(false);

    const saved = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, {
      welcomeChannelId: TEXT_ID,
      welcomeMessage: "  Hi {user}\r\nWelcome!  ",
      welcomeDm: "   ",
      autoroleIds: [ROLE_ID],
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().settings).toMatchObject({ welcomeChannelId: TEXT_ID, welcomeMessage: "Hi {user}\nWelcome!", autoroleIds: [ROLE_ID] });
    expect(guildSettings.get(GUILD_ID, Setting.WELCOME_DM)).toBeUndefined();
    const [, logged] = discord.postMessage.mock.calls.at(-1);
    expect(logged.embeds[0].fields).toContainEqual({ name: "Welcome message", value: '*none* → "Hi {user} Welcome!"' });

    const tooLong = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { leaveMessage: "x".repeat(1001) });
    expect(tooLong.json()).toMatchObject({ error: "invalid-setting", setting: "leaveMessage" });
    const voice = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { leaveChannelId: VOICE_ID });
    expect(voice.statusCode).toBe(400);

    // Embeds: saved without empty parts, logged in short, refused with bad variables or links.
    expect(guild.json().communityDefaults.embedColor).toBe(0x7c5cff);
    const embed = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, {
      welcomeEmbed: { title: "Welcome {username}", description: "", memberAvatar: true, image: { url: "" } },
      welcomeDmEmbed: { description: "Rules are in {server}", color: 0xff0000 },
    });
    expect(embed.statusCode).toBe(200);
    expect(embed.json().settings).toMatchObject({
      welcomeEmbed: { title: "Welcome {username}", memberAvatar: true },
      welcomeDmEmbed: { description: "Rules are in {server}", color: 0xff0000 },
    });
    expect(JSON.stringify(discord.postMessage.mock.calls.at(-1)[1].embeds[0].fields)).toContain("**Member avatar:** none → on");
    const badVariable = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { leaveEmbed: { title: "Level {level}" } });
    expect(badVariable.json()).toMatchObject({ error: "invalid-setting", setting: "leaveEmbed" });
    const badLink = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { leaveEmbed: { title: "x", image: { url: "ftp://x" } } });
    expect(badLink.json()).toMatchObject({ error: "invalid-setting", setting: "leaveEmbed" });
    const off = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { welcomeEmbed: null });
    expect(off.statusCode).toBe(200);
    expect(guildSettings.get(GUILD_ID, Setting.WELCOME_EMBED)).toBeUndefined();

    const ADMIN_ROLE = "700000000000000002";
    const BOT_ROLE = "700000000000000003";
    discord.guild.mockImplementation(async (id) => ({
      id,
      name: "Rumbleverse Revival",
      roles: [
        { id: ADMIN_ROLE, name: "Admins", position: 5, managed: false, permissions: String(1 << 3) },
        { id: BOT_ROLE, name: "Some bot", position: 4, managed: true, permissions: "0" },
      ],
    }));
    for (const roleId of [ADMIN_ROLE, BOT_ROLE]) {
      const refused = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { autoroleIds: [roleId] });
      expect(refused.json()).toMatchObject({ error: "invalid-setting", setting: "autoroleIds" });
    }
  });

  it("saves custom commands, cleaned and sorted, and refuses bad ones", async () => {
    const cookies = await login();
    const saved = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, {
      tags: [
        { name: "Rules", content: " Be nice\r\nNo spam " },
        { name: "download", content: "https://example.com" },
      ],
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().settings.tags).toEqual([
      { name: "download", content: "https://example.com" },
      { name: "rules", content: "Be nice\nNo spam" },
    ]);
    for (const tags of [
      [{ name: "a:b", content: "x" }],
      [{ name: "faq", content: "  " }],
      [{ name: "faq", content: "x" }, { name: "FAQ", content: "y" }],
      [{ name: "faq", content: "x".repeat(2001) }],
    ]) {
      const refused = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { tags });
      expect(refused.json()).toMatchObject({ error: "invalid-setting", setting: "tags" });
    }
    const cleared = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { tags: [] });
    expect(cleared.json().settings.tags).toBeUndefined();
  });

  it("saves auto-responders and refuses ones limited to a voice channel", async () => {
    const cookies = await login();
    const saved = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, {
      autoResponders: [{ trigger: " Server IP ", match: "word", reply: "play.example.com", channelId: TEXT_ID }],
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().settings.autoResponders).toEqual([{ trigger: "server ip", match: "word", reply: "play.example.com", channelId: TEXT_ID }]);
    const refused = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, {
      autoResponders: [{ trigger: "ip", reply: "x", channelId: VOICE_ID }],
    });
    expect(refused.json()).toMatchObject({ error: "invalid-setting", setting: "autoResponders" });
  });

  it("schedules, lists and deletes messages", async () => {
    const cookies = await login();
    const at = Date.now() + 60 * 60 * 1000;
    const added = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/scheduled`, {
      channelId: TEXT_ID,
      content: " Weekly news\r\n ",
      at,
      intervalMs: 7 * 24 * 60 * 60 * 1000,
    });
    expect(added.statusCode).toBe(200);
    // Without Mention Everyone, mentions won't ping.
    expect(added.json().message).toMatchObject({ channelId: TEXT_ID, content: "Weekly news", nextAt: at, allowMentions: false });
    const id = added.json().message.id;

    const list = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/scheduled`, cookies });
    expect(list.json()).toMatchObject({ max: 5, messages: [{ id, content: "Weekly news" }] });

    for (const body of [
      { channelId: VOICE_ID, content: "x", at, intervalMs: null },
      { channelId: TEXT_ID, content: " ", at, intervalMs: null },
      { channelId: TEXT_ID, content: "x", at: Date.now() - 1000, intervalMs: null },
      { channelId: TEXT_ID, content: "x", at, intervalMs: 60_000 },
    ]) {
      const refused = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/scheduled`, body);
      expect(refused.statusCode).toBe(400);
    }

    const deleted = await write(cookies, "DELETE", `/api/guilds/${GUILD_ID}/scheduled/${id}`);
    expect(deleted.json()).toEqual({ ok: true });
    const again = await write(cookies, "DELETE", `/api/guilds/${GUILD_ID}/scheduled/${id}`);
    expect(again.statusCode).toBe(404);
  });

  it("records every dashboard change on the Activity page, even without a logs channel", async () => {
    const cookies = await login();
    await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { modRoleIds: [ROLE_ID] });
    const at = Date.now() + 60 * 60 * 1000;
    const added = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/scheduled`, { channelId: TEXT_ID, content: "Hi", at, intervalMs: null });
    expect(discord.postMessage).not.toHaveBeenCalled();

    const page = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/activity`, cookies });
    expect(page.statusCode).toBe(200);
    const { entries, next } = page.json();
    expect(next).toBeNull();
    expect(entries.map((entry) => entry.summary)).toEqual([
      `**Scheduled message #${added.json().message.id} added** for <#${TEXT_ID}>`,
      "**Settings changed**",
    ]);
    expect(entries[1]).toMatchObject({ userId: USER_ID, userName: "Moe" });
    expect(entries[1].lines.join("\n")).toContain(ROLE_ID);

    const older = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/activity?before=${entries[1].id}`, cookies });
    expect(older.json()).toEqual({ entries: [], next: null, capped: false, shown: 500 });
  });

  it("filters the Activity page and undoes a settings change unless it changed again", async () => {
    const cookies = await login();
    await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { modRoleIds: [ROLE_ID], logsChannelId: LOGS_ID });
    const first = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/activity`, cookies })).json();
    expect(first.people).toEqual([{ userId: USER_ID, userName: "Moe" }]);
    expect(first.entries[0]).toMatchObject({ canUndo: true, undoneAt: null });
    const matching = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/activity?q=MOD%20ROLE`, cookies })).json();
    expect(matching.entries).toHaveLength(1);
    const none = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/activity?q=starboard`, cookies })).json();
    expect(none.entries).toHaveLength(0);
    const nobody = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/activity?user=300000000000000999`, cookies })).json();
    expect(nobody.entries).toHaveLength(0);
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/activity?user=nope`, cookies })).statusCode).toBe(400);

    // The logs channel changes again, so only the mod role is put back.
    await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { logsChannelId: TEXT_ID });
    const undone = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/activity/${first.entries[0].id}/undo`, {});
    expect(undone.statusCode).toBe(200);
    expect(undone.json().skipped).toEqual(["Logs channel"]);
    expect(guildSettings.get(GUILD_ID, Setting.MOD_ROLES)).toBeUndefined();
    expect(guildSettings.get(GUILD_ID, Setting.LOGS_CHANNEL)).toBe(TEXT_ID);
    const again = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/activity/${first.entries[0].id}/undo`, {});
    expect(again.statusCode).toBe(404);

    const after = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/activity`, cookies })).json();
    expect(after.entries[0].summary).toBe("**Undid a change** by Moe");
    expect(after.entries.find((entry) => entry.id === first.entries[0].id)).toMatchObject({ canUndo: false });
    expect(after.entries.find((entry) => entry.id === first.entries[0].id).undoneAt).toEqual(expect.any(Number));

    // The undo itself can be undone, which brings the mod role back.
    const redo = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/activity/${after.entries[0].id}/undo`, {});
    expect(redo.statusCode).toBe(200);
    expect(guildSettings.get(GUILD_ID, Setting.MOD_ROLES)).toEqual([ROLE_ID]);

    // Changed again since: nothing left to undo.
    await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { modRoleIds: null });
    const latest = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/activity`, cookies })).json();
    const redoEntry = latest.entries.find((entry) => entry.summary.startsWith("**Undid"));
    expect((await write(cookies, "POST", `/api/guilds/${GUILD_ID}/activity/${redoEntry.id}/undo`, {})).statusCode).toBe(409);
  });

  it("answers a crash with a reference code that matches the log line", async () => {
    const logger = fakeLogger();
    const crashing = await buildDashboard({ config, db, discord, guildSettings, store, logger });
    const cookies = await login();
    discord.guild.mockRejectedValueOnce(new Error("boom"));
    const response = await crashing.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}`, cookies });
    expect(response.statusCode).toBe(500);
    const { ref } = response.json();
    expect(ref).toMatch(/^E-[0-9A-F]{6}$/);
    expect(logger.error).toHaveBeenCalledWith("Dashboard request failed", expect.objectContaining({ ref }));
    await crashing.close();
  });

  it("adds the server checkup and top commands to the Overview stats", async () => {
    const cookies = await login();
    const BOT_ROLE = "700000000000000050";
    const HIGH_ROLE = "700000000000000051";
    discord.guild.mockImplementation(async (id) => ({
      id,
      name: "Rumbleverse Revival",
      owner_id: "1",
      roles: [
        { id, name: "@everyone", position: 0, managed: false, permissions: String(1 << 10) },
        { id: BOT_ROLE, name: "Rabble", position: 2, managed: true, permissions: String(1 << 11) },
        { id: HIGH_ROLE, name: "VIP", position: 5, managed: false, permissions: "0" },
      ],
    }));
    discord.botMember.mockResolvedValue({ roles: [BOT_ROLE] });
    await guildSettings.set(GUILD_ID, Setting.AUTOROLES, [HIGH_ROLE]);
    await guildSettings.set(GUILD_ID, Setting.WELCOME_CHANNEL, "200000000000000999");
    const usage = new CommandUsageStore(db);
    usage.count(GUILD_ID, "/warn");
    usage.count(GUILD_ID, "/warn");
    usage.count(GUILD_ID, "Report message");
    usage.count(OTHER_GUILD_ID, "/ban");

    const stats = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/stats`, cookies })).json();
    expect(stats.commandUsage).toEqual({ total: 3, top: [{ command: "/warn", uses: 2 }, { command: "Report message", uses: 1 }] });
    expect(stats.checkup.checked).toBe(true);
    expect(stats.checkup.missingPermissions).toContain("ManageRoles");
    expect(stats.checkup.missingPermissions).not.toContain("ViewChannel");
    expect(stats.checkup.missingPermissions).not.toContain("SendMessages");
    expect(stats.checkup.rolesTooHigh).toEqual([{ roleId: HIGH_ROLE, name: "VIP", use: "autorole", page: "roles" }]);
    expect(stats.checkup.missingChannels).toEqual([{ setting: Setting.WELCOME_CHANNEL, label: "Welcome channel", page: "welcome" }]);

    // Dashboard roles only see cases: no checkup.
    const viewer = (await app.inject({ method: "GET", url: `/api/guilds/${OTHER_GUILD_ID}/stats`, cookies })).json();
    expect(viewer.checkup).toBeUndefined();
  });

  it("saves birthday settings and refuses bad time zones and moderator roles", async () => {
    const cookies = await login();
    const saved = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, {
      birthdays: { channelId: TEXT_ID, roleId: null, message: " 🎂 {user}! ", timezone: "Europe/London" },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().settings.birthdays).toEqual({ channelId: TEXT_ID, roleId: null, message: "🎂 {user}!", timezone: "Europe/London" });
    for (const birthdays of [
      { channelId: TEXT_ID, timezone: "Nowhere/City" },
      { channelId: VOICE_ID, timezone: "UTC" },
      { roleId: GUILD_ID, timezone: "UTC" },
    ]) {
      const refused = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { birthdays });
      expect(refused.json()).toMatchObject({ error: "invalid-setting", setting: "birthdays" });
    }
    const off = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { birthdays: { channelId: null, roleId: null } });
    expect(off.json().settings.birthdays).toBeUndefined();
  });

  it("never saves role panels from the dashboard", async () => {
    const cookies = await login();
    const response = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { rolePanels: [] });
    expect(response.statusCode).toBe(400);
  });

  it("filters cases by moderator, actions, dates and text", async () => {
    const cookies = await login();
    const moderator = "300000000000000009";
    const add = (action, fields) =>
      store.createCase({ guildId: GUILD_ID, action, userId: USER_ID, moderatorId: "2", ...fields });
    add(CaseAction.WARN, { reason: "spam links", createdAt: 1_000 });
    add(CaseAction.BAN, { moderatorId: moderator, reason: "raid", createdAt: 2_000 });
    add(CaseAction.KICK, { userTag: "spammer#1", createdAt: 3_000 });
    add(CaseAction.NOTE, { reason: "100% sure", createdAt: 4_000 });

    const search = async (query) =>
      (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/cases?${query}`, cookies })).json();
    expect((await search(`moderator=${moderator}`)).cases.map((entry) => entry.number)).toEqual([2]);
    expect((await search("action=ban,kick")).cases.map((entry) => entry.number)).toEqual([3, 2]);
    expect((await search("from=2000&to=4000")).cases.map((entry) => entry.number)).toEqual([3, 2]);
    expect((await search("q=SPAM")).cases.map((entry) => entry.number)).toEqual([3, 1]);
    expect((await search("q=100%25")).cases.map((entry) => entry.number)).toEqual([4]);
    expect((await search("q=%25")).cases.map((entry) => entry.number)).toEqual([4]);
    expect((await search("action=warn")).total).toBe(1);

    for (const bad of ["action=ban,everything", "from=yesterday", "moderator=me", `q=${"x".repeat(101)}`]) {
      const response = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/cases?${bad}`, cookies });
      expect(response.statusCode, bad).toBe(400);
    }
  });

  it("exports cases as CSV that spreadsheets won't run", async () => {
    const cookies = await login();
    store.createCase({ guildId: GUILD_ID, action: CaseAction.WARN, userId: USER_ID, moderatorId: "2", reason: '=HYPERLINK("x")' });
    store.createCase({ guildId: GUILD_ID, action: CaseAction.BAN, userId: USER_ID, moderatorId: "2", reason: "line\nbreak, comma", durationMs: 3_600_000 });
    const response = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/cases/export?action=warn,ban`, cookies });
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("text/csv");
    expect(response.headers["content-disposition"]).toBe(`attachment; filename="cases-${GUILD_ID}.csv"`);
    const lines = response.body.replace(/^\uFEFF/, "").split("\r\n");
    expect(lines[0]).toMatch(/^Case,Action,Member ID/);
    expect(lines[1]).toContain('"line\nbreak, comma",60,');
    expect(lines[2]).toContain(`'=HYPERLINK(""x"")`);
  });

  it("counts cases per day in the viewer's time zone", async () => {
    const cookies = await login();
    const now = Date.now();
    store.createCase({ guildId: GUILD_ID, action: CaseAction.BAN, userId: USER_ID, moderatorId: "2", moderatorTag: "mod", createdAt: now });
    store.createCase({ guildId: GUILD_ID, action: CaseAction.WARN, userId: USER_ID, moderatorId: "2", createdAt: now - 40 * 86_400_000 });
    const stats = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/stats?tz=240`, cookies })).json();
    expect(stats.days).toBe(30);
    expect(stats.dayStarts).toHaveLength(30);
    expect(stats.perDay).toEqual([{ day: 29, action: "ban", total: 1 }]);
    expect(stats.dayStarts[29]).toBeLessThanOrEqual(now);
    expect(stats.dayStarts[29] + 86_400_000).toBeGreaterThan(now);
    expect(stats.topModerators).toEqual([{ id: "2", tag: "mod", total: 1 }]);
    expect(stats.caseCounts).toEqual({ ban: 1, warn: 1 });
    expect(stats.recent.map((entry) => entry.number)).toEqual([2, 1]);
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/stats?tz=9999`, cookies })).statusCode).toBe(400);
  });

  it("pages through cases", async () => {
    const cookies = await login();
    for (let index = 0; index < 55; index += 1) {
      store.createCase({ guildId: GUILD_ID, action: CaseAction.NOTE, userId: USER_ID, moderatorId: "2" });
    }
    const first = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/cases`, cookies })).json();
    expect(first.cases).toHaveLength(50);
    expect(first.nextBefore).toBe(6);
    const second = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/cases?before=6`, cookies })).json();
    expect(second.cases.map((entry) => entry.number)).toEqual([5, 4, 3, 2, 1]);
    expect(second.nextBefore).toBeNull();
  });

  it("finds members by name, or anyone by user ID", async () => {
    const cookies = await login();
    const MEMBER_ID = "300000000000000009";
    discord.searchMembers.mockResolvedValue([
      { nick: "Champ", user: { id: MEMBER_ID, username: "rumbler", global_name: "Rumbler", avatar: null } },
    ]);
    const byName = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/members?q=rum`, cookies });
    expect(byName.json().members).toEqual([
      { id: MEMBER_ID, username: "rumbler", displayName: "Champ", avatar: null, bot: false, inServer: true },
    ]);
    expect(discord.searchMembers).toHaveBeenCalledWith(GUILD_ID, "rum");

    discord.user.mockResolvedValue({ id: MEMBER_ID, username: "rumbler", global_name: null, avatar: "abc" });
    const byId = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/members?q=${MEMBER_ID}`, cookies });
    expect(byId.json().members).toEqual([
      { id: MEMBER_ID, username: "rumbler", displayName: "rumbler", avatar: "abc", bot: false, inServer: false },
    ]);

    const empty = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/members?q=`, cookies });
    expect(empty.statusCode).toBe(400);
    const tooLong = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/members?q=${"a".repeat(33)}`, cookies });
    expect(tooLong.statusCode).toBe(400);
  });

  it("lists members with filters, sorting and pages, and people who left", async () => {
    const cookies = await login();
    const IN_ID = "300000000000000011";
    const BOT_ID = "300000000000000012";
    const GONE_ID = "300000000000000013";
    discord.memberList.mockResolvedValue({
      complete: true,
      loadedAt: Date.now(),
      members: [
        { id: IN_ID, username: "rumbler", displayName: "Rumbler", avatar: null, bot: false, joinedAt: Date.now() - 1000, roles: [ROLE_ID, "700000000000000099"], timedOutUntil: null, boostingSince: null, pending: false },
        { id: BOT_ID, username: "helper", displayName: "Helper", avatar: null, bot: true, joinedAt: Date.now() - 5000, roles: [], timedOutUntil: null, boostingSince: null, pending: false },
      ],
    });
    store.createCase({ guildId: GUILD_ID, action: CaseAction.WARN, userId: IN_ID, moderatorId: USER_ID });
    new MemberEventStore(db).record(GUILD_ID, GONE_ID, MemberEvent.LEAVE, 5000);

    const all = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/member-list`, cookies })).json();
    expect(all).toMatchObject({ available: true, complete: true, total: 2, page: 1, pages: 1 });
    expect(all.summary).toMatchObject({ members: 2, people: 1, bots: 1, withCases: 1, left: 1 });
    expect(all.roles).toEqual([{ id: ROLE_ID, name: "Mods", color: 0 }]);
    expect(all.entries[0]).toMatchObject({
      id: IN_ID,
      displayName: "Rumbler",
      // Roles the server no longer has are left out.
      roles: [{ id: ROLE_ID, name: "Mods", color: 0 }],
      roleCount: 1,
      cases: 1,
      warns: 1,
    });

    const filtered = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/member-list?show=bots`, cookies })).json();
    expect(filtered.entries.map((entry) => entry.id)).toEqual([BOT_ID]);
    const warned = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/member-list?flags=warnings`, cookies })).json();
    expect(warned.entries.map((entry) => entry.id)).toEqual([IN_ID]);

    // Time in voice channels: on each row, sortable, and hidden once the server switches counting off.
    new VoiceTimeStore(db).add({ guildId: GUILD_ID, userId: BOT_ID, ms: 1 });
    new VoiceTimeStore(db).add({ guildId: GUILD_ID, userId: IN_ID, ms: 90 * 60_000 });
    const byVoice = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/member-list?sort=voice-asc`, cookies })).json();
    expect(byVoice.voiceTime).toEqual({ on: true, members: 2, totalMs: 90 * 60_000 + 1 });
    expect(byVoice.entries.map((entry) => [entry.id, entry.voiceMs])).toEqual([[BOT_ID, 1], [IN_ID, 90 * 60_000]]);
    const profile = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/members/${IN_ID}`, cookies })).json();
    expect(profile.voiceTime).toEqual({ totalMs: 90 * 60_000, rank: 1 });
    expect((await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { voiceTime: false })).statusCode).toBe(200);
    expect(guildSettings.get(GUILD_ID, Setting.VOICE_TIME)).toBe(false);
    const voiceOff = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/member-list?sort=voice-desc`, cookies })).json();
    expect(voiceOff.voiceTime).toEqual({ on: false, members: 0, totalMs: 0 });
    expect(voiceOff.entries.every((entry) => entry.voiceMs === 0)).toBe(true);
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/members/${IN_ID}`, cookies })).json().voiceTime).toBeNull();
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/voice-time`, cookies })).json()).toMatchObject({ on: false, members: 0, entries: [], you: null });
    // Switching it back on saves no value, and what was counted is still there.
    await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { voiceTime: true });
    expect(guildSettings.get(GUILD_ID, Setting.VOICE_TIME)).toBeUndefined();

    // The Voice time page: totals, the board a page at a time, and where the viewer stands.
    new VoiceTimeStore(db).add({ guildId: GUILD_ID, userId: USER_ID, ms: 30 * 60_000 });
    const board = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/voice-time`, cookies })).json();
    expect(board).toMatchObject({ on: true, members: 3, totalMs: 120 * 60_000 + 1, longestMs: 90 * 60_000, page: 1, pages: 1, you: { totalMs: 30 * 60_000, rank: 2 } });
    expect(board.entries.map((entry) => [entry.rank, entry.userId, entry.totalMs])).toEqual([[1, IN_ID, 90 * 60_000], [2, USER_ID, 30 * 60_000], [3, BOT_ID, 1]]);
    // A page past the end shows the last one.
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/voice-time?page=99`, cookies })).json().page).toBe(1);
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/voice-time` })).statusCode).toBe(401);

    discord.user.mockResolvedValue({ id: GONE_ID, username: "gone", global_name: "Gone", avatar: null });
    const left = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/member-list?show=left`, cookies })).json();
    expect(left.entries).toEqual([
      { id: GONE_ID, username: "gone", displayName: "Gone", avatar: null, bot: false, createdAt: idCreatedAt(GONE_ID), leftAt: 5000, cases: 0, warns: 0, voiceMs: 0 },
    ]);

    // Without the Server Members intent the page still works, with a note.
    discord.memberList.mockRejectedValue(Object.assign(new Error("Missing Access"), { status: 403 }));
    const blocked = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/member-list`, cookies })).json();
    expect(blocked).toMatchObject({ available: false, total: 0, entries: [] });
  });

  it("shows a member's history: cases, roles, joins and leaves", async () => {
    const cookies = await login();
    const MEMBER_ID = "300000000000000009";
    const events = new MemberEventStore(db);
    events.record(GUILD_ID, MEMBER_ID, MemberEvent.JOIN, 1000);
    events.record(GUILD_ID, MEMBER_ID, MemberEvent.LEAVE, 2000);
    events.record(GUILD_ID, MEMBER_ID, MemberEvent.JOIN, 3000);
    store.createCase({ guildId: GUILD_ID, action: CaseAction.WARN, userId: MEMBER_ID, userTag: "rumbler", moderatorId: USER_ID, reason: "Spam" });
    store.createCase({ guildId: GUILD_ID, action: CaseAction.NOTE, userId: MEMBER_ID, moderatorId: USER_ID, reason: "Alt?" });
    const timeoutEnd = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    discord.member.mockImplementation(async (guildId, userId) =>
      userId === MEMBER_ID
        ? {
            nick: null,
            joined_at: "2026-01-02T00:00:00.000Z",
            communication_disabled_until: timeoutEnd,
            roles: [ROLE_ID, "700000000000000099"],
            user: { id: MEMBER_ID, username: "rumbler", global_name: "Rumbler", avatar: null },
          }
        : null,
    );

    const response = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/members/${MEMBER_ID}`, cookies });
    expect(response.statusCode).toBe(200);
    const history = response.json();
    expect(history.user).toMatchObject({ id: MEMBER_ID, username: "rumbler", displayName: "Rumbler", createdAt: idCreatedAt(MEMBER_ID) });
    expect(history.member).toEqual({
      joinedAt: Date.parse("2026-01-02T00:00:00.000Z"),
      timedOutUntil: Date.parse(timeoutEnd),
      // Roles the server no longer has are left out.
      roles: [{ id: ROLE_ID, name: "Mods", color: 0 }],
    });
    expect(history.caseCounts).toEqual({ warn: 1, note: 1 });
    expect(history.cases.map((entry) => entry.action)).toEqual(["note", "warn"]);
    expect(history.events).toEqual([
      { kind: "join", at: 3000 },
      { kind: "leave", at: 2000 },
      { kind: "join", at: 1000 },
    ]);
    expect(history.joins).toBe(2);
    expect(history.tickets).toEqual([]);
    expect(history.banned).toBeNull();
    expect(history.quarantine).toBeNull();
    expect(discord.ban).not.toHaveBeenCalled();

    new SavedRoleStore(db).save({ guildId: GUILD_ID, userId: MEMBER_ID, kind: SavedRoles.QUARANTINE, roleIds: [ROLE_ID], reason: "alt", moderatorId: USER_ID, savedAt: 9_000 });
    const quarantined = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/members/${MEMBER_ID}`, cookies });
    expect(quarantined.json().quarantine).toEqual({ since: 9_000, reason: "alt", moderatorId: USER_ID, roleIds: [ROLE_ID] });
  });

  it("shows someone who left and was banned, from their cases alone if Discord doesn't know them", async () => {
    const cookies = await login();
    const GONE_ID = "300000000000000008";
    store.createCase({
      guildId: GUILD_ID,
      action: CaseAction.BAN,
      userId: GONE_ID,
      userTag: "spammer",
      moderatorId: USER_ID,
      durationMs: 60 * 60 * 1000,
      expiresAt: Date.now() + 60 * 60 * 1000,
      pendingUnban: true,
    });
    discord.ban.mockResolvedValue({ reason: "Scam links" });
    const response = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/members/${GONE_ID}`, cookies });
    const history = response.json();
    expect(history.member).toBeNull();
    expect(history.user).toMatchObject({ id: GONE_ID, username: "spammer", displayName: "spammer" });
    expect(history.banned).toEqual({ reason: "Scam links" });
    expect(history.tempBanEndsAt).toBeGreaterThan(Date.now());

    // Nobody Discord knows and no cases: not found.
    const unknown = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/members/300000000000000007`, cookies });
    expect(unknown.statusCode).toBe(404);
    // A failed ban lookup (no Ban Members permission) doesn't break the page.
    discord.ban.mockRejectedValue(Object.assign(new Error("Missing Permissions"), { status: 403 }));
    const noPermission = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/members/${GONE_ID}`, cookies });
    expect(noPermission.json().banned).toBeNull();
  });

  it("lets members with a dashboard role see member history", async () => {
    await guildSettings.set(OTHER_GUILD_ID, Setting.DASHBOARD_ROLES, [ROLE_ID]);
    discord.member.mockImplementation(async (guildId, userId) => (userId === USER_ID ? { roles: [ROLE_ID] } : null));
    const cookies = await login();
    store.createCase({ guildId: OTHER_GUILD_ID, action: CaseAction.WARN, userId: "300000000000000009", moderatorId: USER_ID });
    const response = await app.inject({ method: "GET", url: `/api/guilds/${OTHER_GUILD_ID}/members/300000000000000009`, cookies });
    expect(response.statusCode).toBe(200);
  });

  it("shows a ticket's transcript as a page behind the login", async () => {
    const ticketStore = new TicketStore(db);
    const ticket = ticketStore.open({ guildId: GUILD_ID, userId: USER_ID, subject: "Help <b>me</b>", createdAt: 1_700_000_000_000 });
    ticketStore.close(ticket.id, { closedBy: USER_ID, closedAt: 1_700_000_100_000, reason: "Done" });
    ticketStore.setTranscript(ticket.id, "Ticket #1\nhello", 1, {
      version: 1,
      guild: { id: GUILD_ID, name: "Rumbleverse", icon: null },
      channel: null,
      messages: [{ id: "1", authorId: USER_ID, createdAt: 1_700_000_000_000, editedAt: null, content: "**hi** <script>x</script>", embeds: [], attachments: [], stickers: [], replyTo: null, system: false }],
      users: { [USER_ID]: { name: "Moe", username: "moe", avatar: null, bot: false, color: "#ff00aa" } },
      channels: {},
      roles: {},
      truncated: false,
    });
    const old = ticketStore.open({ guildId: GUILD_ID, userId: USER_ID, subject: "Old", createdAt: 1 });
    ticketStore.close(old.id, { closedBy: USER_ID, closedAt: 2, reason: null });
    ticketStore.setTranscript(old.id, "[2026] moe: plain <i>text</i>", 1);

    // Logged out: off to log in, and back here afterwards.
    const anonymous = await app.inject({ method: "GET", url: `/transcripts/${GUILD_ID}/1` });
    expect(anonymous.statusCode).toBe(302);
    expect(anonymous.headers.location).toBe(`/auth/login?next=${encodeURIComponent(`/transcripts/${GUILD_ID}/1`)}`);
    const start = await app.inject({ method: "GET", url: `/auth/login?next=${encodeURIComponent(`/transcripts/${GUILD_ID}/1`)}` });
    const cookie = (name) => start.cookies.find((entry) => entry.name === name).value;
    const state = new URL(start.headers.location).searchParams.get("state");
    const back = await app.inject({ method: "GET", url: `/auth/callback?code=abc&state=${state}`, cookies: { rabble_oauth_state: cookie("rabble_oauth_state"), rabble_next: cookie("rabble_next") } });
    expect(back.headers.location).toBe(`/transcripts/${GUILD_ID}/1`);
    // Only transcript pages can be the way back.
    const sneaky = await app.inject({ method: "GET", url: `/auth/login?next=${encodeURIComponent("https://evil.example.com")}` });
    expect(sneaky.cookies.find((entry) => entry.name === "rabble_next")).toBeUndefined();

    const cookies = await login();
    const page = await app.inject({ method: "GET", url: `/transcripts/${GUILD_ID}/1`, cookies });
    expect(page.statusCode).toBe(200);
    expect(page.headers["content-type"]).toContain("text/html");
    expect(page.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(page.headers["content-security-policy"]).toContain("frame-ancestors 'self'");
    expect(page.headers["x-frame-options"]).toBe("SAMEORIGIN");
    expect(page.body).toContain("<strong>hi</strong>");
    expect(page.body).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(page.body).not.toContain("<script>");
    expect(page.body).toContain("Help &lt;b&gt;me&lt;/b&gt;");
    expect(page.body).toContain(`href="/g/${GUILD_ID}/tickets?ticket=1"`);
    const framed = await app.inject({ method: "GET", url: `/transcripts/${GUILD_ID}/1?embed=1`, cookies });
    expect(framed.body).toContain('class="embedded"');
    expect(framed.body).not.toContain("Back to the dashboard");
    const download = await app.inject({ method: "GET", url: `/transcripts/${GUILD_ID}/1?download=1`, cookies });
    expect(download.headers["content-disposition"]).toBe('attachment; filename="ticket-0001.html"');

    // Closed before transcripts were saved as data: the text, in the same look.
    const plain = await app.inject({ method: "GET", url: `/transcripts/${GUILD_ID}/2`, cookies });
    expect(plain.statusCode).toBe(200);
    expect(plain.body).toContain("plain &lt;i&gt;text&lt;/i&gt;");
    const api = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/tickets/1`, cookies })).json();
    expect(api.transcriptPage).toBe(`/transcripts/${GUILD_ID}/1?k=${transcriptKey(SECRET, GUILD_ID, 1)}`);

    const missing = await app.inject({ method: "GET", url: `/transcripts/${GUILD_ID}/99`, cookies });
    expect(missing.statusCode).toBe(404);
    expect(missing.body).toContain("Not found");
    const forbidden = await app.inject({ method: "GET", url: `/transcripts/${OTHER_GUILD_ID}/1`, cookies });
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.headers["content-type"]).toContain("text/html");
  });

  it("gives chat apps' link readers a preview of a transcript instead of the login", async () => {
    const ticketStore = new TicketStore(db);
    const ticket = ticketStore.open({ guildId: GUILD_ID, userId: USER_ID, subject: "Rank role missing", createdAt: Date.UTC(2026, 10, 14) });
    ticketStore.close(ticket.id, { closedBy: USER_ID, closedAt: Date.UTC(2026, 10, 16), reason: "Fixed" });
    ticketStore.setTranscript(ticket.id, "Ticket #1\nsecret words here", 3);
    discord.member.mockImplementation(async () => ({ nick: "Moe" }));
    const bot = { "user-agent": "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)" };
    const key = transcriptKey(SECRET, GUILD_ID, 1);

    const keyed = await app.inject({ method: "GET", url: `/transcripts/${GUILD_ID}/1?k=${key}`, headers: bot });
    expect(keyed.statusCode).toBe(200);
    expect(keyed.headers["x-robots-tag"]).toContain("noindex");
    expect(keyed.body).toContain('<meta property="og:title" content="Ticket #1 transcript · Rumbleverse Revival" />');
    expect(keyed.body).toContain("Rank role missing");
    expect(keyed.body).toContain("Opened by Moe · 14 Nov 2026");
    expect(keyed.body).toContain("Closed by Moe · 16 Nov 2026 · Reason: Fixed");
    expect(keyed.body).toContain("3 messages");
    expect(keyed.body).not.toContain("secret words");
    expect(keyed.body).toContain(`href="/auth/login?next=${encodeURIComponent(`/transcripts/${GUILD_ID}/1?k=${key}`)}"`);

    // No key, a wrong key or another ticket's key: only what the page is.
    for (const url of [`/transcripts/${GUILD_ID}/1`, `/transcripts/${GUILD_ID}/1?k=${"A".repeat(22)}`, `/transcripts/${GUILD_ID}/1?k=${transcriptKey(SECRET, GUILD_ID, 2)}`]) {
      const plain = await app.inject({ method: "GET", url, headers: bot });
      expect(plain.statusCode).toBe(200);
      expect(plain.body).toContain('<meta property="og:title" content="Ticket #1 transcript" />');
      expect(plain.body).not.toContain("Rank role");
      expect(plain.body).not.toContain("Rumbleverse");
    }

    // A browser still goes to log in, keeping the key for the way back.
    const browser = await app.inject({ method: "GET", url: `/transcripts/${GUILD_ID}/1?k=${key}` });
    expect(browser.statusCode).toBe(302);
    expect(browser.headers.location).toBe(`/auth/login?next=${encodeURIComponent(`/transcripts/${GUILD_ID}/1?k=${key}`)}`);
    const start = await app.inject({ method: "GET", url: browser.headers.location });
    expect(start.cookies.find((entry) => entry.name === "rabble_next")).toBeDefined();

    // Logged in, even with a link reader's user agent: the transcript, and the dashboard's link carries the key.
    const cookies = await login();
    const page = await app.inject({ method: "GET", url: `/transcripts/${GUILD_ID}/1?k=${key}`, headers: bot, cookies });
    expect(page.body).toContain("secret words");
    const api = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/tickets/1`, cookies })).json();
    expect(api.transcriptPage).toBe(`/transcripts/${GUILD_ID}/1?k=${key}`);
  });

  it("shows staff statistics over a time range: cases, tickets, names and the activity chart", async () => {
    const STAFF_ID = "300000000000000009";
    const DAY = 24 * 60 * 60 * 1000;
    const ticketStore = new TicketStore(db);
    // Staff statistics come with Pro: refused on a free server that doesn't keep them from before.
    const locked = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/staff-stats`, cookies: await login() });
    expect(locked.statusCode).toBe(403);
    expect(locked.json()).toMatchObject({ error: "pro-feature", key: "api_proFeature" });
    db.prepare("INSERT INTO kept_features (guild_id, feature, at) VALUES (?, 'staffStats', 1)").run(GUILD_ID);
    const now = Date.now();
    const recent = ticketStore.open({ guildId: GUILD_ID, userId: "300000000000000201", subject: "New", createdAt: now - 60_000 });
    ticketStore.claim(recent.id, STAFF_ID, now - 30_000);
    ticketStore.addEvent(recent, { event: "claimed", actorId: STAFF_ID, createdAt: now - 30_000 });
    ticketStore.close(recent.id, { closedBy: STAFF_ID, closedAt: now - 10_000 });
    store.createCase({ guildId: GUILD_ID, action: "warn", userId: "300000000000000202", moderatorId: USER_ID, moderatorTag: "moe", createdAt: now - 100 * DAY });
    store.createCase({ guildId: GUILD_ID, action: "warn", userId: "300000000000000202", moderatorId: "0", moderatorTag: "AutoMod", createdAt: now - 1000 });
    discord.member.mockImplementation(async (guildId, userId) =>
      userId === STAFF_ID ? { nick: "Helper", roles: [], user: { id: STAFF_ID, username: "helper" } } : null,
    );
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/staff-stats` })).statusCode).toBe(401);
    const cookies = await login();

    const month = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/staff-stats?days=30&tz=300`, cookies })).json();
    expect(month).toMatchObject({ days: 30, total: 1, totals: { cases: 0, claimed: 1, closed: 1, staff: 1, averageClaimMs: 30_000 } });
    expect(month.staff).toEqual([
      expect.objectContaining({ userId: STAFF_ID, userName: "Helper", total: 2, tickets: { claimed: 1, closed: 1, averageClaimMs: 30_000, averageRating: null, ratings: 0 } }),
    ]);
    expect(month.timeline.starts).toHaveLength(30);
    expect(month.timeline.series.claimed.at(-1)).toBe(1);
    for (const days of [7, 14, 90, 180, 365]) {
      expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/staff-stats?days=${days}`, cookies })).json().total).toBe(days >= 100 ? 2 : 1);
    }
    // All time: the moderator's name comes from their cases when Discord doesn't know them.
    const all = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/staff-stats?days=0`, cookies })).json();
    expect(all.staff.map((entry) => [entry.userId, entry.userName])).toEqual([
      [STAFF_ID, "Helper"],
      [USER_ID, "moe"],
    ]);
    expect(all.totals.cases).toBe(1);
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/staff-stats?days=12`, cookies })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/staff-stats?tz=9999`, cookies })).statusCode).toBe(400);
  });

  it("lists past months of the leaderboard only with the feature", async () => {
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/levels/archive` })).statusCode).toBe(401);
    const cookies = await login();
    const locked = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/levels/archive`, cookies });
    expect(locked.statusCode).toBe(403);
    expect(locked.json()).toMatchObject({ error: "pro-feature", key: "api_proFeature" });
    db.prepare("INSERT INTO kept_features (guild_id, feature, at) VALUES (?, 'boardArchive', 1)").run(GUILD_ID);
    db.prepare("INSERT INTO board_archives (guild_id, month, place, user_id, user_tag, xp) VALUES (?, ?, 1, ?, 'moe', 420)").run(GUILD_ID, 2026 * 12 + 10, USER_ID);
    const open = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/levels/archive`, cookies });
    expect(open.json()).toEqual({ months: [{ month: 2026 * 12 + 10, label: "2026-11", top: [{ place: 1, userId: USER_ID, userTag: "moe", xp: 420 }] }] });
  });

  it("lists tickets with names, filters them, and shows and downloads a transcript", async () => {
    const MEMBER_ID = "300000000000000009";
    const ticketStore = new TicketStore(db);
    for (let index = 0; index < 30; index += 1) {
      const ticket = ticketStore.open({ guildId: GUILD_ID, userId: index === 29 ? MEMBER_ID : `3000000000000002${String(index).padStart(2, "0")}`, subject: `Ticket ${index}`, createdAt: index });
      if (index < 28) {
        ticketStore.close(ticket.id, { closedBy: USER_ID, closedAt: 100 + index, reason: "Done" });
      }
    }
    ticketStore.setTranscript(ticketStore.byNumber(GUILD_ID, 1).id, "Ticket #1 · Rumbleverse Revival\nhello", 2);
    const firstTicket = ticketStore.byNumber(GUILD_ID, 1);
    ticketStore.addEvent(firstTicket, { event: "opened", actorId: firstTicket.userId, createdAt: 0 });
    ticketStore.addEvent(firstTicket, { event: "memberAdded", actorId: USER_ID, userIds: [MEMBER_ID], createdAt: 50 });
    ticketStore.addEvent(firstTicket, { event: "closed", actorId: USER_ID, detail: "Done", createdAt: 100 });
    discord.member.mockImplementation(async (guildId, userId) =>
      userId === MEMBER_ID ? { nick: "Champ", roles: [], user: { id: MEMBER_ID, username: "rumbler" } } : null,
    );
    const cookies = await login();

    const first = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/tickets`, cookies })).json();
    expect(first.tickets).toHaveLength(25);
    // The list never waits for Discord: names it doesn't know yet are left
    // for /people, and are remembered from then on.
    expect(first.tickets[0]).toMatchObject({ number: 30, userId: MEMBER_ID, userName: null, closedAt: null, hasTranscript: false });
    expect(discord.member).not.toHaveBeenCalledWith(GUILD_ID, MEMBER_ID);
    expect(first.unnamed).toContain(MEMBER_ID);
    expect(first).toMatchObject({ next: 6, status: "all", total: 30, openCount: 2, counts: { open: 2, closed: 28, all: 30 }, panel: false, stats: { opened: 0, closed: 0, averageRating: null } });
    const people = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/people?ids=${first.unnamed.join(",")}`, cookies })).json();
    expect(people.names[MEMBER_ID]).toBe("Champ");
    const lookups = discord.member.mock.calls.length;
    const again = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/tickets`, cookies })).json();
    expect(again.tickets[0].userName).toBe("Champ");
    expect(again.unnamed).toEqual([]);
    await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/people?ids=${MEMBER_ID}`, cookies });
    expect(discord.member.mock.calls.length).toBe(lookups);
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/people?ids=nope`, cookies })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/people`, cookies })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/people?ids=${MEMBER_ID}` })).statusCode).toBe(401);
    // "auto" shows the open tickets while there are any.
    const auto = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/tickets?status=auto`, cookies })).json();
    expect(auto).toMatchObject({ status: "open", total: 2 });
    expect(auto.tickets.map((ticket) => ticket.number)).toEqual([30, 29]);
    ticketStore.claim(ticketStore.byNumber(GUILD_ID, 30).id, MEMBER_ID);
    const claimed = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/tickets?status=open`, cookies })).json();
    expect(claimed.tickets[0]).toMatchObject({ claimedBy: MEMBER_ID, claimedByName: "Champ", rating: null });

    const saved = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { ticketSupport: { autoCloseHours: 48, ratings: true } });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().settings.ticketSupport).toEqual({ autoCloseHours: 48, ratings: true });
    const refused = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { ticketSupport: { autoCloseHours: -1, ratings: true } });
    expect(refused.statusCode).toBe(400);
    await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { ticketSupport: { autoCloseHours: 0, ratings: false } });
    expect(guildSettings.get(GUILD_ID, Setting.TICKET_SUPPORT)).toBeUndefined();

    const thresholds = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, {
      warnThresholds: [
        { count: 5, days: 30, action: "ban" },
        { count: 3, days: 7, action: "timeout", minutes: 60 },
      ],
    });
    expect(thresholds.statusCode).toBe(200);
    expect(thresholds.json().settings.warnThresholds).toEqual([
      { count: 3, days: 7, action: "timeout", minutes: 60 },
      { count: 5, days: 30, action: "ban" },
    ]);
    const badThreshold = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { warnThresholds: [{ count: 3, days: 7, action: "timeout" }] });
    expect(badThreshold.statusCode).toBe(400);
    await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { warnThresholds: null });
    expect(guildSettings.get(GUILD_ID, Setting.WARN_THRESHOLDS)).toBeUndefined();

    const weekly = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { weeklyBoardRoleId: ROLE_ID });
    expect(weekly.statusCode).toBe(200);
    expect(guildSettings.get(GUILD_ID, Setting.WEEKLY_BOARD_ROLE)).toBe(ROLE_ID);
    const everyone = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { weeklyBoardRoleId: GUILD_ID });
    expect(everyone.statusCode).toBe(400);
    const rest = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/tickets?before=6`, cookies })).json();
    expect(rest.tickets.map((ticket) => ticket.number)).toEqual([5, 4, 3, 2, 1]);
    expect(rest.next).toBeNull();
    // Later pages carry only the tickets: the figures don't change between them.
    expect(rest.stats).toBeUndefined();
    expect(rest.counts).toBeUndefined();
    const open = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/tickets?status=open`, cookies })).json();
    expect(open.tickets.map((ticket) => ticket.number)).toEqual([30, 29]);
    const mine = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/tickets?user=${MEMBER_ID}`, cookies })).json();
    expect(mine.tickets.map((ticket) => ticket.number)).toEqual([30]);
    const bad = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/tickets?user=nope`, cookies });
    expect(bad.statusCode).toBe(400);

    const one = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/tickets/1`, cookies })).json();
    expect(one.ticket).toMatchObject({ number: 1, closeReason: "Done", hasTranscript: true, messageCount: 2 });
    expect(one.transcript).toContain("hello");
    expect(one.events.map((event) => event.event)).toEqual(["opened", "memberAdded", "closed"]);
    expect(one.events[1]).toMatchObject({ actorId: USER_ID, people: [{ id: MEMBER_ID, name: "Champ" }], detail: null, at: 50 });
    expect(one.events[2]).toMatchObject({ detail: "Done" });
    const file = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/tickets/1?download=1`, cookies });
    expect(file.headers["content-disposition"]).toBe('attachment; filename="ticket-0001.txt"');
    expect(file.body).toContain("hello");
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/tickets/2?download=1`, cookies })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/tickets/99`, cookies })).statusCode).toBe(404);
  });

  it("saves raid protection and refuses bad values", async () => {
    await guildSettings.set(GUILD_ID, Setting.LOGS_CHANNEL, LOGS_ID);
    const cookies = await login();
    const saved = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { joinGate: { minAgeDays: 7, action: "kick", alertJoins: 10 } });
    expect(saved.statusCode).toBe(200);
    expect(guildSettings.get(GUILD_ID, Setting.JOIN_GATE)).toMatchObject({ minAgeDays: 7, action: "kick", alertJoins: 10, windowSeconds: 60, noAvatar: false });
    const [, logged] = discord.postMessage.mock.calls.at(-1);
    expect(logged.embeds[0].fields[0].name).toBe("Raid protection");
    expect(logged.embeds[0].fields[0].value).toContain("**Min age days:** none → 7");
    for (const joinGate of [{ minAgeDays: 0, action: "kick", alertJoins: null }, { minAgeDays: 5, action: "nuke", alertJoins: null }, { minAgeDays: null, action: "kick", alertJoins: 1 }, { minAgeDays: null, action: "kick", alertJoins: 5, windowSeconds: 1 }]) {
      const bad = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { joinGate });
      expect(bad.json()).toMatchObject({ error: "invalid-setting", setting: "joinGate" });
    }
    // The lockdown itself can't be written from the dashboard.
    const lockdown = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { lockdown: { channels: [] } });
    expect(lockdown.statusCode).toBe(400);
    await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { joinGate: null });
    expect(guildSettings.get(GUILD_ID, Setting.JOIN_GATE)).toBeUndefined();
  });

  it("shows raid protection's status, joins and history, and takes lockdown and invite requests", async () => {
    const { RaidStore } = await import("../src/raid/raidStore.js");
    const raidStore = new RaidStore(db);
    const now = Date.now();
    const members = new MemberEventStore(db);
    members.record(GUILD_ID, "300000000000000099", MemberEvent.JOIN, now - 10 * 60_000);
    members.record(GUILD_ID, "300000000000000098", MemberEvent.JOIN, now - 3 * 60 * 60_000 - 60_000);
    raidStore.record(GUILD_ID, "spike", { detail: { joins: 12, seconds: 60, actions: [] }, at: now - 60_000 });
    await guildSettings.set(GUILD_ID, Setting.JOIN_GATE, { minAgeDays: 7, action: "kick", alertJoins: 10 });
    discord.guild.mockImplementation(async (id) => ({
      id,
      name: "Rumbleverse Revival",
      roles: [{ id, name: "@everyone", position: 0, permissions: "0" }],
      verification_level: 1,
      mfa_level: 1,
      features: [],
      incidents_data: { invites_disabled_until: new Date(now + 3_600_000).toISOString() },
    }));
    discord.setIncidentActions = vi.fn(async () => ({}));
    const cookies = await login();
    const raid = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/raid`, cookies })).json();
    expect(raid.gate).toMatchObject({ minAgeDays: 7, alertJoins: 10, windowSeconds: 60 });
    expect(raid.joins.perHour).toHaveLength(24);
    expect(raid.joins).toMatchObject({ lastHour: 1, lastDay: 2 });
    expect(raid.recentJoins.map((join) => join.userId)).toEqual(["300000000000000099", "300000000000000098"]);
    expect(raid.events[0]).toMatchObject({ kind: "spike", detail: { joins: 12 } });
    expect(raid.native).toMatchObject({ verificationLevel: 1, mfaLevel: 1, community: false });
    expect(raid.native.invitesPausedUntil).toBeGreaterThan(now);
    expect(raid.counts.spikes30d).toBe(1);

    // A lockdown is a request for the bot; one at a time.
    const asked = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/raid/lockdown`, { reason: "Raid", minutes: 30 });
    expect(asked.json().request).toMatchObject({ action: "lockdown", doneAt: null });
    expect((await write(cookies, "POST", `/api/guilds/${GUILD_ID}/raid/lockdown`, {})).json()).toEqual({ error: "request-pending" });
    expect((await write(cookies, "POST", `/api/guilds/${GUILD_ID}/raid/lockdown`, { minutes: 2 })).statusCode).toBe(400);
    expect((await write(cookies, "POST", `/api/guilds/${GUILD_ID}/raid/end`, {})).json()).toEqual({ error: "not-locked" });
    expect(raidStore.pendingFor(GUILD_ID)).toMatchObject({ action: "lockdown", userId: USER_ID, reason: "Raid", minutes: 30 });

    const paused = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/raid/invites`, { hours: 2 });
    expect(paused.statusCode).toBe(200);
    expect(discord.setIncidentActions).toHaveBeenCalledWith(GUILD_ID, { invitesDisabledUntil: expect.any(String), dmsDisabledUntil: null });
    expect((await write(cookies, "POST", `/api/guilds/${GUILD_ID}/raid/invites`, { hours: 25 })).statusCode).toBe(400);
    discord.setIncidentActions.mockRejectedValueOnce(Object.assign(new Error("Missing Permissions"), { status: 403 }));
    expect((await write(cookies, "POST", `/api/guilds/${GUILD_ID}/raid/invites`, { hours: 0 })).json()).toEqual({ error: "bot-needs-manage-guild" });
  });

  it("lets only the server owner change anti-nuke", async () => {
    const MOD_ID = "300000000000000077";
    const cookies = await login();
    const antiNuke = {
      enabled: true,
      punishment: "strip",
      limits: { channelDelete: 3, channelCreate: 6, roleDelete: 3, ban: 8, kick: 8, webhookCreate: 3 },
      trustedUserIds: [MOD_ID],
    };
    const refused = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { antiNuke });
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ error: "owner-only", setting: "antiNuke" });
    // Sending it back unchanged (the page saves every field) is fine.
    const unchanged = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, {
      antiNuke: { ...antiNuke, enabled: false, trustedUserIds: [] },
    });
    expect(unchanged.statusCode).toBe(200);

    const base = discord.guild.getMockImplementation();
    discord.guild.mockImplementation(async (id) => ({ ...(await base(id)), owner_id: USER_ID }));
    const saved = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { antiNuke });
    expect(saved.statusCode).toBe(200);
    expect(guildSettings.get(GUILD_ID, Setting.ANTI_NUKE)).toEqual(antiNuke);
    const page = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}`, cookies });
    expect(page.json()).toMatchObject({ isOwner: true, settings: { antiNuke }, people: { [MOD_ID]: null } });
  });

  it("lets only the owner or whoever added the bot change command permissions", async () => {
    const cookies = await login();
    const rules = { ban: { roleIds: [ROLE_ID] } };
    const refused = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { commandRules: rules });
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ error: "permissions-only", setting: "commandRules" });
    expect((await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { nativePermissions: false })).statusCode).toBe(403);
    const preview = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/permissions/preset`, { preset: "oneTeam", roles: { moderator: ROLE_ID } });
    expect(preview.statusCode).toBe(403);

    // Whoever added the bot, from the audit log, is remembered.
    discord.botInviter = vi.fn(async () => USER_ID);
    const page = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}`, cookies });
    expect(page.json()).toMatchObject({ canManagePermissions: true, botInviterId: USER_ID });
    expect(page.json().commands).toContainEqual({ name: "ban", permission: "4", roleMode: "grant" });
    expect(guildSettings.get(GUILD_ID, Setting.BOT_INVITER)).toBe(USER_ID);

    const saved = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { commandRules: rules });
    expect(saved.statusCode).toBe(200);
    expect(guildSettings.get(GUILD_ID, Setting.COMMAND_RULES)).toEqual({
      ban: { disabled: false, roleIds: [ROLE_ID], blockedRoleIds: [], channelIds: [] },
    });
    expect((await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { commandRules: { nope: { disabled: true } } })).statusCode).toBe(400);

    // Whether Discord permissions count: on is the default and saved as nothing.
    expect((await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { nativePermissions: "no" })).statusCode).toBe(400);
    await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { nativePermissions: false });
    expect(guildSettings.get(GUILD_ID, Setting.NATIVE_PERMISSIONS)).toBe(false);
    await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { nativePermissions: true });
    expect(guildSettings.get(GUILD_ID, Setting.NATIVE_PERMISSIONS)).toBeUndefined();
  });

  it("previews and applies a premade permission setup", async () => {
    const base = discord.guild.getMockImplementation();
    discord.guild.mockImplementation(async (id) => ({ ...(await base(id)), owner_id: USER_ID }));
    const cookies = await login();
    const url = `/api/guilds/${GUILD_ID}/permissions/preset`;
    expect((await write(cookies, "POST", url, { preset: "oneTeam", roles: {} })).statusCode).toBe(400);

    const preview = await write(cookies, "POST", url, { preset: "oneTeam", roles: { moderator: ROLE_ID } });
    expect(preview.statusCode).toBe(200);
    expect(preview.json()).toMatchObject({ dryRun: true });
    expect(preview.json().changes.map((change) => change.setting).sort()).toEqual(
      [Setting.DASHBOARD_ROLES, Setting.MOD_ROLES, Setting.PERMISSION_PRESET, Setting.STAFF_ROLES].sort(),
    );
    expect(guildSettings.get(GUILD_ID, Setting.MOD_ROLES)).toBeUndefined();

    const applied = await write(cookies, "POST", url, { preset: "oneTeam", roles: { moderator: ROLE_ID }, dryRun: false });
    expect(applied.statusCode).toBe(200);
    expect(guildSettings.get(GUILD_ID, Setting.MOD_ROLES)).toEqual([ROLE_ID]);
    expect(guildSettings.get(GUILD_ID, Setting.DASHBOARD_ROLES)).toEqual([ROLE_ID]);
    expect(guildSettings.get(GUILD_ID, Setting.PERMISSION_PRESET)).toBe("oneTeam");

    // Changing the command rules by hand afterwards makes the setup custom.
    await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { commandRules: { kick: { disabled: true } } });
    expect(guildSettings.get(GUILD_ID, Setting.PERMISSION_PRESET)).toBe("custom");
  });

  it("posts dashboard changes in their own log channel when one is set", async () => {
    const cookies = await login();
    await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { logsChannelId: LOGS_ID, logRoutes: { dashboard: TEXT_ID } });
    discord.postMessage.mockClear();
    await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { welcomeMessage: "Hi {user}" });
    expect(discord.postMessage).toHaveBeenCalledWith(TEXT_ID, expect.anything());
    expect((await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { logRoutes: { cases: VOICE_ID } })).statusCode).toBe(400);
  });

  it("takes a ban appeal from a banned member and lets staff decide it", async () => {
    discord.unban = vi.fn(async () => {});
    discord.dm = vi.fn(async () => ({}));
    const cookies = await login();
    const appealUrl = `/api/appeals/${GUILD_ID}`;

    // Appeals are off until staff turn them on.
    expect((await app.inject({ method: "GET", url: appealUrl, cookies })).json()).toMatchObject({ state: "closed" });
    expect((await app.inject({ method: "GET", url: `/api/appeals/${NO_BOT_GUILD_ID}`, cookies })).statusCode).toBe(404);
    const appeals = { enabled: true, channelId: TEXT_ID, questions: ["Why were you banned?"], cooldownDays: 7 };
    expect((await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { appeals })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: appealUrl, cookies })).json()).toMatchObject({ state: "not-banned" });

    discord.ban.mockImplementation(async () => ({ reason: "spam", user: { id: USER_ID } }));
    const form = (await app.inject({ method: "GET", url: appealUrl, cookies })).json();
    expect(form).toMatchObject({ state: "can-appeal", banReason: "spam", questions: ["Why were you banned?"], guild: { id: GUILD_ID } });
    expect((await write(cookies, "POST", appealUrl, { answers: [] })).statusCode).toBe(400);
    discord.postMessage.mockImplementationOnce(async () => ({ id: "610000000000000009" }));
    const sent = await write(cookies, "POST", appealUrl, { answers: [" I spammed, sorry. "] });
    expect(sent.statusCode).toBe(200);
    expect(sent.json().appeal).toMatchObject({ number: 1, status: "open" });
    expect(discord.postMessage).toHaveBeenCalledWith(TEXT_ID, expect.objectContaining({ embeds: [expect.objectContaining({ title: "Ban appeal #1" })] }));
    expect(JSON.stringify(discord.postMessage.mock.calls.at(-1)[1])).toContain(`${URL_ORIGIN}/g/${GUILD_ID}/appeals?appeal=1`);
    // Staff can decide with buttons in Discord too (appeals/appealButtons.js).
    const buttons = discord.postMessage.mock.calls.at(-1)[1].components[0].components;
    expect(buttons.map((button) => button.custom_id ?? button.url)).toEqual(["appeal:1:accept", "appeal:1:deny", `${URL_ORIGIN}/g/${GUILD_ID}/appeals?appeal=1`]);
    // One open appeal at a time.
    expect((await write(cookies, "POST", appealUrl, { answers: ["again"] })).statusCode).toBe(409);
    expect((await app.inject({ method: "GET", url: appealUrl, cookies })).json()).toMatchObject({ state: "pending" });

    const list = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/appeals?status=open`, cookies })).json();
    expect(list).toMatchObject({ openCount: 1, more: false, appeals: [{ number: 1, banReason: "spam", answers: [{ question: "Why were you banned?", answer: "I spammed, sorry." }] }] });
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/appeals/1`, cookies })).json().appeal.number).toBe(1);
    expect((await write(cookies, "POST", `/api/guilds/${GUILD_ID}/appeals/1`, { decision: "maybe" })).statusCode).toBe(400);

    const accepted = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/appeals/1`, { decision: "accept", reason: "Second chance" });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().appeal).toMatchObject({ status: "accepted", decidedBy: USER_ID, decisionReason: "Second chance" });
    expect(discord.unban).toHaveBeenCalledWith(GUILD_ID, USER_ID, expect.stringContaining("Appeal #1 accepted"));
    expect(store.listCases(GUILD_ID, USER_ID).find((entry) => entry.action === CaseAction.UNBAN)).toMatchObject({ userId: USER_ID, moderatorId: USER_ID });
    expect(discord.dm).toHaveBeenCalledWith(USER_ID, { content: "Your ban appeal for **Rumbleverse Revival** was accepted. You can join again.\nReason: Second chance" });
    // The staff message shows the decision and loses its buttons.
    const edited = discord.editMessage.mock.calls.find(([channelId, messageId]) => channelId === TEXT_ID && messageId === "610000000000000009");
    expect(edited[2].embeds[0].fields.at(-1).value).toContain(`Accepted by <@${USER_ID}>`);
    expect(edited[2].components[0].components).toHaveLength(1);
    expect((await write(cookies, "POST", `/api/guilds/${GUILD_ID}/appeals/1`, { decision: "deny" })).statusCode).toBe(409);
  });

  it("makes someone wait after a denied appeal", async () => {
    discord.dm = vi.fn(async () => ({}));
    const cookies = await login();
    await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { appeals: { enabled: true, channelId: null, questions: [], cooldownDays: 7 } });
    discord.ban.mockImplementation(async () => ({ reason: null }));
    const form = (await app.inject({ method: "GET", url: `/api/appeals/${GUILD_ID}`, cookies })).json();
    expect(form.questions).toEqual([null]);
    await write(cookies, "POST", `/api/appeals/${GUILD_ID}`, { answers: ["please"] });
    const denied = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/appeals/1`, { decision: "deny" });
    expect(denied.json().appeal.status).toBe("denied");
    expect(discord.dm.mock.calls[0][1].content).toBe("Your ban appeal for **Rumbleverse Revival** was denied.");
    const after = (await app.inject({ method: "GET", url: `/api/appeals/${GUILD_ID}`, cookies })).json();
    expect(after.state).toBe("cooldown");
    expect(after.cooldownEndsAt).toBeGreaterThan(Date.now() + 6 * 24 * 60 * 60 * 1000);
    expect((await write(cookies, "POST", `/api/appeals/${GUILD_ID}`, { answers: ["again"] })).statusCode).toBe(409);
  });

  it("takes only one appeal when two are sent at the same moment", async () => {
    const cookies = await login();
    await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { appeals: { enabled: true, channelId: null, questions: [], cooldownDays: 7 } });
    discord.ban.mockImplementation(async () => ({ reason: null }));
    const sent = await Promise.all([1, 2, 3].map((n) => write(cookies, "POST", `/api/appeals/${GUILD_ID}`, { answers: [`please ${n}`] })));
    expect(sent.map((response) => response.statusCode).sort()).toEqual([200, 409, 409]);
    const list = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/appeals`, cookies })).json();
    expect(list.appeals).toHaveLength(1);
  });

  it("changes the bot's look in one server and keeps the colour", async () => {
    const cookies = await login();
    const before = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/branding`, cookies })).json();
    expect(before).toMatchObject({
      color: null,
      nickname: null,
      avatarUrl: null,
      defaults: { name: "Rabble", avatarUrl: `https://cdn.discordapp.com/avatars/${config.clientId}/abc.png?size=512` },
    });

    const png = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]).toString("base64")}`;
    const saved = await write(cookies, "PATCH", `/api/guilds/${GUILD_ID}/branding`, { nickname: "Butterfly", avatar: png, color: 0x7c5cff });
    expect(saved.statusCode).toBe(200);
    expect(discord.editBotProfile).toHaveBeenCalledWith(GUILD_ID, { nick: "Butterfly", avatar: png }, "Branding changed on the dashboard by Moe");
    expect(saved.json()).toMatchObject({
      nickname: "Butterfly",
      color: 0x7c5cff,
      avatarUrl: `https://cdn.discordapp.com/guilds/${GUILD_ID}/users/${config.clientId}/avatars/a_new.gif?size=512`,
    });
    expect(guildSettings.get(GUILD_ID, Setting.BRANDING)).toEqual({ color: 0x7c5cff });
    const activity = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/activity`, cookies })).json();
    expect(activity.entries[0]).toMatchObject({ summary: "**Bot branding changed**" });

    // Only the colour: Discord isn't asked, and resetting clears the setting.
    discord.editBotProfile.mockClear();
    await write(cookies, "PATCH", `/api/guilds/${GUILD_ID}/branding`, { color: null });
    expect(discord.editBotProfile).not.toHaveBeenCalled();
    expect(guildSettings.get(GUILD_ID, Setting.BRANDING)).toBeUndefined();
  });

  it("refuses bad branding and explains Discord's refusals", async () => {
    const cookies = await login();
    const url = `/api/guilds/${GUILD_ID}/branding`;
    expect((await write(cookies, "PATCH", url, { avatar: "data:image/svg+xml;base64,PHN2Zz4=" })).statusCode).toBe(400);
    expect((await write(cookies, "PATCH", url, { nickname: "x".repeat(40) })).json().message).toMatch(/at most 32/);
    expect((await write(cookies, "PATCH", `/api/guilds/${OTHER_GUILD_ID}/branding`, { nickname: "Nope" })).statusCode).toBe(403);
    expect(discord.editBotProfile).not.toHaveBeenCalled();

    discord.editBotProfile.mockRejectedValueOnce(Object.assign(new Error("Missing Permissions"), { status: 403 }));
    const forbidden = await write(cookies, "PATCH", url, { nickname: "Butterfly" });
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json().message).toMatch(/Change Nickname/);

    const limited = Object.assign(new Error("Rate limited"), { retryAfter: 12_300 });
    Object.defineProperty(limited, "name", { value: "RateLimitError[/guilds/:id/members/@me]" });
    discord.editBotProfile.mockRejectedValueOnce(limited);
    const tooFast = await write(cookies, "PATCH", url, { nickname: "Butterfly" });
    expect(tooFast.statusCode).toBe(429);
    expect(tooFast.json().message).toMatch(/13 seconds/);
    expect(guildSettings.get(GUILD_ID, Setting.BRANDING)).toBeUndefined();
  });

  it("shows the country guide's built-in text and fixed buttons", async () => {
    const cookies = await login();
    const { countryGuide } = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}`, cookies })).json();
    expect(countryGuide.defaults.countries).toMatchObject({ title: "Get your country role", stepsTitle: "How to get it", color: 0x5865f2 });
    expect(countryGuide.defaults.regions).toMatchObject({ title: "Get your region role", color: 0x5865f2 });
    expect(countryGuide.labels).toMatchObject({ type: "Type my country", remove: { countries: "Remove my country", regions: "Remove my region" } });
    expect(countryGuide.continents.map((continent) => continent.id)).toContain("europe");
    expect(countryGuide.places.countries).toContainEqual({ code: "DE", name: "Germany", continent: "europe" });
    expect(countryGuide.places.regions).toContainEqual({ code: "north-america", name: "North America" });
    expect(countryGuide.post).toBeNull();
  });

  it("saves what members pick and redraws the posted guide's buttons", async () => {
    const cookies = await login();
    discord.postMessage = vi.fn(async () => ({ id: "610000000000000002" }));
    await write(cookies, "POST", `/api/guilds/${GUILD_ID}/country-guide`, { channelId: TEXT_ID });

    const saved = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, {
      countryRoles: { mode: "regions", hidden: ["oceania"], memberRemove: true },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().settings.countryRoles).toEqual({ mode: "regions", hidden: ["oceania"], memberRemove: true });
    const [, , edit] = discord.editMessage.mock.calls.at(-1);
    expect(edit.embeds[0].title).toBe("Get your region role");
    const ids = edit.components.flatMap((row) => row.components.map((button) => button.custom_id));
    expect(ids).toContain("country-picker:continent:europe");
    expect(ids).not.toContain("country-picker:continent:oceania");
    expect(ids).not.toContain("country-picker:open");
    expect(ids).toContain("country-picker:remove");

    // Defaults are saved as nothing; unknown places and empty lists are refused.
    const reset = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { countryRoles: { mode: "countries", hidden: [], memberRemove: false } });
    expect(reset.json().settings.countryRoles).toBeUndefined();
    expect((await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { countryRoles: { hidden: ["XX"] } })).statusCode).toBe(400);
    const everyRegion = ["africa", "asia", "europe", "north-america", "south-america", "oceania"];
    expect((await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { countryRoles: { mode: "regions", hidden: everyRegion } })).statusCode).toBe(400);
  });

  it("posts the country guide and updates it when its wording is saved", async () => {
    const cookies = await login();
    discord.postMessage = vi.fn(async () => ({ id: "610000000000000001" }));
    expect((await write(cookies, "POST", `/api/guilds/${GUILD_ID}/country-guide`, { channelId: VOICE_ID })).statusCode).toBe(400);

    const posted = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/country-guide`, { channelId: TEXT_ID });
    expect(posted.json().post).toEqual({ channelId: TEXT_ID, messageId: "610000000000000001" });
    const [channelId, payload] = discord.postMessage.mock.calls.find(([id]) => id === TEXT_ID);
    expect(channelId).toBe(TEXT_ID);
    expect(payload.embeds[0].title).toBe("Get your country role");
    expect(payload.components.flatMap((row) => row.components.map((button) => button.custom_id))).toContain("country-guide:translate");

    const saved = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { countryGuide: { title: "Pick your flag", color: 0xeb459e } });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().settings.countryGuide).toEqual({ title: "Pick your flag", color: 0xeb459e });
    const [editChannel, editId, edit] = discord.editMessage.mock.calls.at(-1);
    expect([editChannel, editId]).toEqual([TEXT_ID, "610000000000000001"]);
    expect(edit.embeds[0]).toMatchObject({ title: "Pick your flag", color: 0xeb459e });

    // The buttons can't be changed.
    const buttons = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { countryGuide: { buttons: [] } });
    expect(buttons.statusCode).toBe(400);
  });

  it("forgets a posted country guide that was deleted", async () => {
    const cookies = await login();
    await guildSettings.set(GUILD_ID, Setting.COUNTRY_GUIDE_POST, { channelId: TEXT_ID, messageId: "610000000000000001" });
    discord.editMessage = vi.fn(async () => {
      throw new DiscordApiError(404, "Unknown Message");
    });
    const saved = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { countryGuide: { title: "Pick your flag" } });
    expect(saved.statusCode).toBe(200);
    expect(guildSettings.get(GUILD_ID, Setting.COUNTRY_GUIDE_POST)).toBeUndefined();
  });

  it("saves ticket types and redraws the posted panel", async () => {
    const cookies = await login();
    const ticketCategories = [{ id: "bugs", label: "Bug report", emoji: "🐞", description: null, staffRoleId: ROLE_ID, questions: ["What happened?"] }];
    // No panel yet: just saved.
    expect((await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { ticketCategories })).statusCode).toBe(200);
    expect(discord.editMessage).not.toHaveBeenCalled();

    await guildSettings.set(GUILD_ID, Setting.TICKETS, { channelId: TEXT_ID, messageId: "600000000000000001", staffRoleId: null, title: "Help desk", message: null });
    const both = [...ticketCategories, { id: "other", label: "Other", emoji: null, description: "Anything else", staffRoleId: null, questions: [] }];
    expect((await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { ticketCategories: both })).statusCode).toBe(200);
    const [channelId, messageId, payload] = discord.editMessage.mock.calls[0];
    expect([channelId, messageId]).toEqual([TEXT_ID, "600000000000000001"]);
    expect(payload.embeds[0]).toMatchObject({ title: "Help desk", fields: [{ name: "Other", value: "Anything else" }] });
    expect(payload.components[0].components.map((button) => button.custom_id)).toEqual(["tk:open:bugs", "tk:open:other"]);

    // A panel from before titles were saved keeps its text: only the buttons change.
    await guildSettings.set(GUILD_ID, Setting.TICKETS, { channelId: TEXT_ID, messageId: "600000000000000001", staffRoleId: null });
    await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { ticketCategories: null });
    expect(discord.editMessage.mock.calls[1][2]).toEqual({ components: [expect.objectContaining({ components: [expect.objectContaining({ custom_id: "tk:open" })] })] });

    const bad = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { ticketCategories: [{ ...ticketCategories[0], emoji: "nope" }] });
    expect(bad.statusCode).toBe(400);
  });

  it("saves the ticket panel's look with its types and redraws the posted panel once", async () => {
    const cookies = await login();
    // A panel set up before the look had its own setting: its title shows in the editor.
    await guildSettings.set(GUILD_ID, Setting.TICKETS, { channelId: TEXT_ID, messageId: "600000000000000001", staffRoleId: null, title: "Help desk", message: null });
    const before = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}`, cookies })).json();
    expect(before.settings.ticketPanel).toMatchObject({ title: "Help desk", layout: "buttons", pingStaff: true });
    expect(before.ticketDefaults).toMatchObject({ buttonLabel: "Open a ticket", nameFormat: "🎫 {number} · {user}", posted: true });

    const ticketPanel = { ...before.settings.ticketPanel, layout: "menu", imageUrl: "https://example.com/banner.png", footer: "Replies within a day", pingStaff: false };
    const ticketCategories = [
      { id: "bugs", label: "Bug report", emoji: "🐞", description: "Broken things", staffRoleId: ROLE_ID, style: "danger", intro: "Hi {user}", nameFormat: "bug-{number}", pingStaff: true, questions: [{ label: "Platform", style: "short", required: false }] },
    ];
    const saved = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { ticketPanel, ticketCategories });
    expect(saved.statusCode).toBe(200);
    expect(discord.editMessage).toHaveBeenCalledTimes(1);
    const payload = discord.editMessage.mock.calls[0][2];
    expect(payload.embeds[0]).toMatchObject({ title: "Help desk", image: { url: "https://example.com/banner.png" }, footer: { text: "Replies within a day" } });
    expect(payload.components[0].components[0]).toMatchObject({ custom_id: "tk:menu", options: [expect.objectContaining({ value: "bugs" })] });
    expect(guildSettings.get(GUILD_ID, Setting.TICKET_CATEGORIES)[0]).toMatchObject({ style: "danger", pingStaff: true, questions: [{ label: "Platform", style: "short", required: false }] });

    const bad = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/settings`, { ticketPanel: { imageUrl: "not a link" } });
    expect(bad.statusCode).toBe(400);
  });

  it("posts and edits the bot's messages from the embed builder", async () => {
    const posted = new Map();
    discord.postMessage = vi.fn(async (channelId, body) => {
      const id = "810000000000000001";
      posted.set(id, { id, author: { id: config.clientId }, ...body });
      return { id };
    });
    discord.editMessage = vi.fn(async (channelId, id, body) => posted.set(id, { ...posted.get(id), ...body }));
    discord.message = vi.fn(async (channelId, id) => posted.get(id) ?? null);
    const cookies = await login();
    const message = { content: "Hello", embed: { title: "Patch notes", description: "Big changes", color: 0x5865f2, fields: [] } };

    expect((await write(cookies, "POST", `/api/guilds/${GUILD_ID}/messages`, { channelId: VOICE_ID, message })).statusCode).toBe(400);
    expect((await write(cookies, "POST", `/api/guilds/${GUILD_ID}/messages`, { channelId: TEXT_ID, message: { content: "" } })).statusCode).toBe(400);
    const sent = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/messages`, { channelId: TEXT_ID, message });
    expect(sent.statusCode).toBe(200);
    expect(discord.postMessage).toHaveBeenCalledWith(TEXT_ID, { content: "Hello", embeds: [{ title: "Patch notes", description: "Big changes", color: 0x5865f2 }] });
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/messages`, cookies })).json().messages).toMatchObject([{ summary: "Patch notes", channelId: TEXT_ID, sentBy: USER_ID }]);

    const link = `https://discord.com/channels/${GUILD_ID}/${TEXT_ID}/810000000000000001`;
    const found = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/messages/lookup?link=${encodeURIComponent(link)}`, cookies });
    expect(found.json()).toMatchObject({ channelId: TEXT_ID, messageId: "810000000000000001", message: { content: "Hello", embeds: [{ title: "Patch notes" }] } });
    const otherServer = `https://discord.com/channels/${OTHER_GUILD_ID}/${TEXT_ID}/810000000000000001`;
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/messages/lookup?link=${encodeURIComponent(otherServer)}`, cookies })).statusCode).toBe(400);

    const edited = await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/messages/${TEXT_ID}/810000000000000001`, { message: { content: "", embed: { title: "Patch notes v2" } } });
    expect(edited.statusCode).toBe(200);
    expect(discord.editMessage).toHaveBeenCalledWith(TEXT_ID, "810000000000000001", { content: "", embeds: [{ title: "Patch notes v2" }] });
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/messages`, cookies })).json().messages[0]).toMatchObject({ summary: "Patch notes v2", editedBy: USER_ID });

    // Several embeds in one message: saved in order and loaded back.
    const several = { content: "Rules", embeds: [{ title: "Garden" }, { title: "Voice", color: 0 }] };
    expect((await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/messages/${TEXT_ID}/810000000000000001`, { message: several })).statusCode).toBe(200);
    expect(discord.editMessage).toHaveBeenLastCalledWith(TEXT_ID, "810000000000000001", several);
    const again = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/messages/lookup?link=${encodeURIComponent(link)}`, cookies });
    expect(again.json().message.embeds.map((embed) => embed.title)).toEqual(["Garden", "Voice"]);
    const wrong = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/messages`, { channelId: TEXT_ID, message: { embeds: [{ title: "ok" }, { url: "https://example.com", description: "no title" }] } });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().message).toMatch(/^Embed 2: /);

    // Someone else's message can't be edited.
    posted.set("810000000000000002", { id: "810000000000000002", author: { id: USER_ID }, content: "mine" });
    expect((await write(cookies, "PUT", `/api/guilds/${GUILD_ID}/messages/${TEXT_ID}/810000000000000002`, { message: { content: "x" } })).statusCode).toBe(400);
  });

  it("follows and unfollows feeds", async () => {
    await app.close();
    const rss = `<rss><channel><title>Patch News</title><item><title>One</title><guid>1</guid></item></channel></rss>`;
    const feedFetchOptions = {
      fetchImpl: vi.fn(async (url) => (String(url) === "https://example.com/rss" ? new Response(rss) : new Response("", { status: 404 }))),
      lookup: vi.fn(async () => [{ address: "93.184.216.34" }]),
    };
    app = await buildDashboard({ config, db, discord, guildSettings, store, logger: fakeLogger(), feedFetchOptions });
    const cookies = await login();
    const add = (body) => write(cookies, "POST", `/api/guilds/${GUILD_ID}/feeds`, { kind: "rss", source: "https://example.com/rss", channelId: TEXT_ID, ...body });

    expect((await add({ kind: "tiktok" })).statusCode).toBe(400);
    expect((await add({ channelId: VOICE_ID })).statusCode).toBe(400);
    // @everyone only for people who may ping it.
    expect((await add({ roleId: GUILD_ID })).json()).toMatchObject({ error: "no-everyone" });
    expect((await add({ roleId: "700000000000000099" })).statusCode).toBe(400);
    expect((await add({ message: "x".repeat(501) })).statusCode).toBe(400);
    expect((await add({ source: "http://127.0.0.1/" })).json()).toMatchObject({ error: "blocked" });
    const added = await add({ roleId: ROLE_ID, message: "New: {title}" });
    expect(added.statusCode).toBe(200);
    expect(added.json().feed).toMatchObject({ id: 1, name: "Patch News", roleId: ROLE_ID, message: "New: {title}" });
    expect((await add({})).statusCode).toBe(409);

    const list = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/feeds`, cookies });
    expect(list.json()).toMatchObject({ max: 10, live: { twitch: false, kick: false }, feeds: [{ id: 1, kind: "rss", channelId: TEXT_ID }] });

    const edit = (id, body) => write(cookies, "PATCH", `/api/guilds/${GUILD_ID}/feeds/${id}`, body);
    expect((await edit(2, { channelId: LOGS_ID })).statusCode).toBe(404);
    expect((await edit(1, { channelId: VOICE_ID })).statusCode).toBe(400);
    expect((await edit(1, { message: "y".repeat(501) })).statusCode).toBe(400);
    expect((await edit(1, { roleId: GUILD_ID })).statusCode).toBe(403);
    const edited = await edit(1, { channelId: LOGS_ID, roleId: null, message: "  " });
    expect(edited.statusCode).toBe(200);
    expect(edited.json().feed).toMatchObject({ id: 1, name: "Patch News", channelId: LOGS_ID, roleId: null, message: null });

    // The owner may ping @everyone; another manager may still edit that feed after.
    const base = discord.guild.getMockImplementation();
    discord.guild.mockImplementation(async (id) => ({ ...(await base(id)), owner_id: USER_ID }));
    expect((await edit(1, { roleId: GUILD_ID })).json().feed.roleId).toBe(GUILD_ID);
    discord.guild.mockImplementation(base);
    expect((await edit(1, { message: "Live: {title}" })).json().feed).toMatchObject({ roleId: GUILD_ID, message: "Live: {title}" });
    // Several roles: a manager who can't ping @everyone may keep it and add another, not add it anew.
    expect((await edit(1, { roleIds: [GUILD_ID, ROLE_ID] })).json().feed).toMatchObject({ roleIds: [ROLE_ID, GUILD_ID], roleId: ROLE_ID });
    expect((await edit(1, { roleIds: [ROLE_ID] })).json().feed.roleIds).toEqual([ROLE_ID]);
    expect((await edit(1, { roleIds: [ROLE_ID, GUILD_ID] })).statusCode).toBe(403);
    expect((await edit(1, { roleIds: ROLE_ID })).statusCode).toBe(400);

    // Moving it next to the same feed in another channel is refused.
    expect((await add({})).statusCode).toBe(200);
    expect((await edit(1, { channelId: TEXT_ID })).statusCode).toBe(409);
    expect((await write(cookies, "DELETE", `/api/guilds/${GUILD_ID}/feeds/3`)).statusCode).toBe(404);
    expect((await write(cookies, "DELETE", `/api/guilds/${GUILD_ID}/feeds/2`)).statusCode).toBe(200);
    expect((await write(cookies, "DELETE", `/api/guilds/${GUILD_ID}/feeds/1`)).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/feeds`, cookies })).json().feeds).toEqual([]);
  });

  it("adds a YouTube channel's videos, Shorts and live streams in one go", async () => {
    await app.close();
    const channel = "UC" + "b".repeat(22);
    const rest = channel.slice(2);
    const atom = (title, ids) => `<feed xmlns="http://www.w3.org/2005/Atom"><title>${title}</title>${ids.map((id) => `<entry><id>yt:video:${id}</id><title>${id}</title></entry>`).join("")}</feed>`;
    const pages = {
      [`https://www.youtube.com/feeds/videos.xml?playlist_id=UULF${rest}`]: atom("Videos", ["v1"]),
      [`https://www.youtube.com/feeds/videos.xml?playlist_id=UUSH${rest}`]: atom("Shorts", ["s1"]),
      [`https://www.youtube.com/feeds/videos.xml?channel_id=${channel}`]: atom("Rabble", ["v1", "s1"]),
      [`https://www.youtube.com/channel/${channel}/live`]: "<html>not live</html>",
    };
    const feedFetchOptions = {
      fetchImpl: vi.fn(async (url) => (pages[String(url)] === undefined ? new Response("", { status: 404 }) : new Response(pages[String(url)]))),
      lookup: vi.fn(async () => [{ address: "93.184.216.34" }]),
    };
    app = await buildDashboard({ config, db, discord, guildSettings, store, logger: fakeLogger(), feedFetchOptions });
    const cookies = await login();
    const add = (body) => write(cookies, "POST", `/api/guilds/${GUILD_ID}/feeds`, { kind: "youtube", source: channel, channelId: TEXT_ID, ...body });

    expect((await add({ types: [] })).json()).toMatchObject({ error: "no-types" });
    expect((await add({ types: ["videos", "tiktok"] })).statusCode).toBe(400);
    expect((await add({ types: ["videos"], messages: { videos: "x".repeat(501) } })).statusCode).toBe(400);
    const added = await add({ types: ["videos", "shorts"], messages: { shorts: "Short: {title}" } });
    expect(added.statusCode).toBe(200);
    expect(added.json().feeds.map((feed) => [feed.kind, feed.message, feed.youtubeChannel])).toEqual([
      ["youtube", null, channel],
      ["youtube_shorts", "Short: {title}", channel],
    ]);
    // Ticking live later adds just that type.
    expect((await add({ types: ["live"] })).json().feeds).toMatchObject([{ kind: "youtube_live", name: "Rabble" }]);
    expect((await add({ types: ["live"] })).statusCode).toBe(409);

    const list = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/feeds`, cookies })).json();
    expect(list.feeds).toHaveLength(3);
    expect(list.count).toBe(1);
    for (const feed of list.feeds) {
      expect((await write(cookies, "DELETE", `/api/guilds/${GUILD_ID}/feeds/${feed.id}`)).statusCode).toBe(200);
    }
  });

  it("adds, renames and removes server stats counters", async () => {
    discord.deleteChannel = vi.fn(async () => {});
    const cookies = await login();
    const base = `/api/guilds/${GUILD_ID}/counters`;
    expect((await write(cookies, "POST", base, { template: "no number" })).statusCode).toBe(400);
    expect((await write(cookies, "POST", base, { template: "{members}", categoryId: TEXT_ID })).statusCode).toBe(400);
    const added = await write(cookies, "POST", base, { template: "👥 Members: {members}" });
    expect(added.statusCode).toBe(200);
    const { id } = added.json().counter;
    expect(guildSettings.get(GUILD_ID, Setting.STATS_COUNTERS)).toEqual([{ id, template: "👥 Members: {members}", channelId: null, categoryId: null, error: null }]);

    expect((await write(cookies, "PATCH", `${base}/${id}`, { template: "Members {members}" })).json().counter.template).toBe("Members {members}");
    expect((await write(cookies, "PATCH", `${base}/ffffffff`, { template: "{members}" })).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url: base, cookies })).json()).toMatchObject({ max: 2, counters: [{ id, template: "Members {members}" }], presets: { members: expect.any(String) } });

    await guildSettings.set(GUILD_ID, Setting.STATS_COUNTERS, [{ id, template: "{members}", channelId: VOICE_ID }]);
    expect((await write(cookies, "DELETE", `${base}/${id}`)).json()).toEqual({ ok: true, channelDeleted: true });
    expect(discord.deleteChannel).toHaveBeenCalledWith(GUILD_ID, VOICE_ID, expect.any(String));
    expect(guildSettings.get(GUILD_ID, Setting.STATS_COUNTERS)).toEqual([]);
  });

  it("posts, changes, moves and deletes role panels with the same checks as /rolepanel", async () => {
    const PICK_ID = "700000000000000002";
    const STAFF_ID = "700000000000000003";
    const BOT_ROLE_ID = "700000000000000004";
    const HIGH_ID = "700000000000000005";
    let ownerId = "300000000000000099";
    discord.guild = vi.fn(async (id) => ({
      id,
      name: "Rumbleverse Revival",
      icon: null,
      owner_id: ownerId,
      roles: [
        { id, name: "@everyone", color: 0, position: 0, managed: false, permissions: "0" },
        { id: PICK_ID, name: "PC", color: 0, position: 1, managed: false, permissions: "0" },
        { id: ROLE_ID, name: "Mods", color: 0, position: 2, managed: false, permissions: "0" },
        { id: STAFF_ID, name: "Staff", color: 0, position: 3, managed: false, permissions: String(1n << 2n) },
        { id: BOT_ROLE_ID, name: "Rabble", color: 0, position: 4, managed: true, permissions: "0" },
        { id: HIGH_ID, name: "Owner", color: 0, position: 6, managed: false, permissions: "0" },
      ],
    }));
    discord.botMember = vi.fn(async () => ({ roles: [BOT_ROLE_ID] }));
    discord.member = vi.fn(async () => ({ roles: [ROLE_ID], nick: null }));
    let next = 0;
    discord.postMessage = vi.fn(async () => ({ id: `82000000000000000${next++}` }));
    discord.deleteMessage = vi.fn(async () => {});
    const cookies = await login();
    const base = `/api/guilds/${GUILD_ID}/role-panels`;
    const panel = (roles, extra = {}) => ({ channelId: TEXT_ID, title: "Pick your platform", description: "Click a button", mode: "toggle", roles, ...extra });

    // Refused: a voice channel, moderator roles, roles above the bot or the admin, bad emojis, unknown fields.
    expect((await write(cookies, "POST", base, panel([], { channelId: VOICE_ID }))).statusCode).toBe(400);
    expect((await write(cookies, "POST", base, panel([{ roleId: STAFF_ID }]))).json().message).toContain("moderator permissions");
    expect((await write(cookies, "POST", base, panel([{ roleId: HIGH_ID }]))).json().message).toContain("above the bot");
    expect((await write(cookies, "POST", base, panel([{ roleId: ROLE_ID }]))).json().message).toContain("above your highest role");
    expect((await write(cookies, "POST", base, panel([{ roleId: PICK_ID, emoji: "hello" }]))).json().message).toContain("emoji");
    expect((await write(cookies, "POST", base, { ...panel([]), messageId: "1" })).statusCode).toBe(400);
    expect((await write(cookies, "POST", base, panel([], { layout: "grid" }))).json().message).toContain("buttons or a dropdown");
    expect(discord.postMessage).not.toHaveBeenCalled();

    const created = await write(cookies, "POST", base, panel([{ roleId: PICK_ID, emoji: "🖥️", label: " PC players " }]));
    expect(created.statusCode).toBe(200);
    expect(created.json().panel).toEqual({
      id: 1,
      channelId: TEXT_ID,
      title: "Pick your platform",
      description: "Click a button",
      mode: "toggle",
      layout: "buttons",
      roles: [{ roleId: PICK_ID, emoji: "🖥️", label: "PC players" }],
      messageId: "820000000000000000",
    });
    const [postedIn, payload] = discord.postMessage.mock.calls.find(([id]) => id === TEXT_ID);
    expect(postedIn).toBe(TEXT_ID);
    expect(payload.embeds[0]).toMatchObject({ title: "Pick your platform", description: "Click a button" });
    expect(payload.components[0].components[0]).toMatchObject({ custom_id: `rp:1:${PICK_ID}`, label: "PC players", emoji: { name: "🖥️" } });
    expect(guildSettings.get(GUILD_ID, Setting.ROLE_PANELS)).toHaveLength(1);
    expect(created.json().settings.rolePanels).toHaveLength(1);

    // Editing changes the posted message in place.
    discord.postMessage.mockClear();
    const edited = await write(cookies, "PUT", `${base}/1`, panel([{ roleId: PICK_ID }], { title: "Platforms", mode: "unique" }));
    expect(edited.json().panel).toMatchObject({ id: 1, title: "Platforms", mode: "unique", messageId: "820000000000000000", roles: [{ roleId: PICK_ID, emoji: null, label: null }] });
    expect(discord.editMessage).toHaveBeenCalledWith(TEXT_ID, "820000000000000000", expect.objectContaining({ embeds: [expect.objectContaining({ title: "Platforms" })] }));
    expect(discord.postMessage.mock.calls.filter(([id]) => id === TEXT_ID)).toHaveLength(0);

    // Shown as a dropdown: one menu with a choice per role. A page opened before
    // dropdowns existed doesn't say how the panel is shown, and leaves that alone.
    const asMenu = await write(cookies, "PUT", `${base}/1`, panel([{ roleId: PICK_ID, emoji: "🖥️" }], { mode: "unique", layout: "menu" }));
    expect(asMenu.json().panel).toMatchObject({ layout: "menu" });
    const menuPayload = discord.editMessage.mock.calls.at(-1)[2];
    expect(menuPayload.components).toHaveLength(1);
    expect(menuPayload.components[0].components[0]).toMatchObject({
      type: 3,
      custom_id: "rpm:1",
      placeholder: "Pick a role",
      min_values: 1,
      max_values: 1,
      options: [{ label: "PC", value: PICK_ID, emoji: { name: "🖥️" } }],
    });
    expect((await write(cookies, "PUT", `${base}/1`, panel([{ roleId: PICK_ID }], { mode: "unique" }))).json().panel.layout).toBe("menu");
    expect(discord.editMessage.mock.calls.at(-1)[2].components[0].components[0].type).toBe(3);
    expect((await write(cookies, "PUT", `${base}/1`, panel([{ roleId: PICK_ID }], { mode: "unique", layout: "buttons" }))).json().panel.layout).toBe("buttons");

    // A deleted message is posted again; moving posts in the new channel and removes the old message.
    discord.editMessage = vi.fn(async () => {
      throw Object.assign(new Error("Unknown Message"), { status: 404 });
    });
    expect((await write(cookies, "PUT", `${base}/1`, panel([{ roleId: PICK_ID }]))).json().panel.messageId).toBe("820000000000000001");
    const moved = await write(cookies, "PUT", `${base}/1`, panel([{ roleId: PICK_ID }], { channelId: LOGS_ID }));
    expect(moved.json().panel).toMatchObject({ channelId: LOGS_ID, messageId: "820000000000000002" });
    expect(discord.deleteMessage).toHaveBeenCalledWith(TEXT_ID, "820000000000000001");

    // The owner may add roles above their own.
    ownerId = USER_ID;
    expect((await write(cookies, "PUT", `${base}/1`, panel([{ roleId: ROLE_ID }], { channelId: LOGS_ID }))).statusCode).toBe(200);
    expect((await write(cookies, "PUT", `${base}/7`, panel([]))).statusCode).toBe(404);

    expect((await write(cookies, "DELETE", `${base}/1`)).json().settings.rolePanels).toBeUndefined();
    expect(discord.deleteMessage).toHaveBeenLastCalledWith(LOGS_ID, "820000000000000003");
    expect(guildSettings.get(GUILD_ID, Setting.ROLE_PANELS)).toBeUndefined();
    expect((await write(cookies, "DELETE", `${base}/1`)).statusCode).toBe(404);
  });

  it("adds, changes, moves and deletes ticket panels, each with its own roles, look and types", async () => {
    let next = 0;
    discord.postMessage = vi.fn(async () => ({ id: `83000000000000000${next++}` }));
    discord.deleteMessage = vi.fn(async () => {});
    const cookies = await login();
    const base = `/api/guilds/${GUILD_ID}/ticket-panels`;
    const panel = (extra = {}) => ({
      channelId: LOGS_ID,
      staffRoleIds: [ROLE_ID],
      openRoleIds: [],
      look: { title: "Apply" },
      categories: [{ id: "mod", label: "Moderator", staffRoleIds: [ROLE_ID], openRoleIds: [ROLE_ID], questions: ["Why you?"] }],
      ...extra,
    });

    // Refused: no channel, a voice channel, @everyone, an unknown role, a broken look.
    expect((await write(cookies, "POST", base, panel({ channelId: null }))).json().message).toContain("channel");
    expect((await write(cookies, "POST", base, panel({ channelId: VOICE_ID }))).statusCode).toBe(400);
    expect((await write(cookies, "POST", base, panel({ staffRoleIds: [GUILD_ID] }))).json().message).toContain("Staff roles");
    expect((await write(cookies, "POST", base, panel({ openRoleIds: ["700000000000000077"] }))).json().message).toContain("Who can open");
    expect((await write(cookies, "POST", base, panel({ look: { imageUrl: "nope" } }))).statusCode).toBe(400);
    expect(discord.postMessage).not.toHaveBeenCalled();

    const created = await write(cookies, "POST", base, panel());
    expect(created.statusCode).toBe(200);
    const { id } = created.json().panel;
    expect(id).toMatch(/^[a-z0-9]{6}$/);
    expect(created.json().panel).toMatchObject({ channelId: LOGS_ID, messageId: "830000000000000000", staffRoleIds: [ROLE_ID], categories: [{ id: "mod", openRoleIds: [ROLE_ID] }] });
    const [, payload] = discord.postMessage.mock.calls[0];
    expect(payload.embeds[0].title).toBe("Apply");
    expect(payload.components[0].components[0].custom_id).toBe(`tk:p:${id}:open:mod`);
    expect(created.json().settings.ticketPanels).toHaveLength(1);

    // Editing changes the message in place; moving posts it in the new channel.
    await write(cookies, "PUT", `${base}/${id}`, panel({ look: { title: "Applications" } }));
    expect(discord.editMessage).toHaveBeenCalledWith(LOGS_ID, "830000000000000000", expect.objectContaining({ embeds: [expect.objectContaining({ title: "Applications" })] }));
    const moved = await write(cookies, "PUT", `${base}/${id}`, panel({ channelId: TEXT_ID }));
    expect(moved.json().panel).toMatchObject({ channelId: TEXT_ID, messageId: "830000000000000001" });
    expect(discord.deleteMessage).toHaveBeenCalledWith(LOGS_ID, "830000000000000000");

    // The main panel is posted from the page too, and its look goes through the usual settings.
    const main = await write(cookies, "PUT", `${base}/main`, panel({ channelId: LOGS_ID, look: { title: "Support" }, categories: [], openRoleIds: [ROLE_ID] }));
    expect(main.statusCode).toBe(200);
    expect(guildSettings.get(GUILD_ID, Setting.TICKETS)).toMatchObject({ channelId: LOGS_ID, messageId: "830000000000000002", staffRoleIds: [ROLE_ID], openRoleIds: [ROLE_ID], title: "Support" });
    expect(guildSettings.get(GUILD_ID, Setting.TICKET_PANEL)).toMatchObject({ title: "Support" });
    expect(main.json().settings.tickets).toEqual({ channelId: LOGS_ID, messageId: "830000000000000002", staffRoleIds: [ROLE_ID], openRoleIds: [ROLE_ID] });
    expect(discord.postMessage.mock.calls[2][1].components[0].components[0].custom_id).toBe("tk:open");
    // The main panel can wait unposted; another panel can't.
    expect((await write(cookies, "PUT", `${base}/main`, panel({ channelId: null }))).statusCode).toBe(200);
    expect(discord.deleteMessage).toHaveBeenLastCalledWith(LOGS_ID, "830000000000000002");
    expect(guildSettings.get(GUILD_ID, Setting.TICKETS)).toMatchObject({ channelId: null });
    expect(guildSettings.get(GUILD_ID, Setting.TICKET_PANEL)).toMatchObject({ title: "Apply" });

    expect((await write(cookies, "PUT", `${base}/nope99`, panel())).statusCode).toBe(404);
    expect((await write(cookies, "DELETE", `${base}/${id}`)).json().settings.ticketPanels).toEqual([]);
    expect(discord.deleteMessage).toHaveBeenLastCalledWith(TEXT_ID, "830000000000000001");
    expect((await write(cookies, "DELETE", `${base}/${id}`)).statusCode).toBe(404);
  });

  it("saves where a panel's tickets go and what happens when they close", async () => {
    const CATEGORY_ID = "810000000000000001";
    const OTHER_CATEGORY_ID = "810000000000000002";
    discord.channels = vi.fn(async () => [
      { id: TEXT_ID, name: "general", type: ChannelType.GuildText, position: 1 },
      { id: CATEGORY_ID, name: "Tickets", type: ChannelType.GuildCategory, position: 2 },
      { id: OTHER_CATEGORY_ID, name: "Closed", type: ChannelType.GuildCategory, position: 3 },
    ]);
    discord.postMessage = vi.fn(async () => ({ id: "830000000000000009" }));
    const cookies = await login();
    const base = `/api/guilds/${GUILD_ID}/ticket-panels`;
    const save = (look) => write(cookies, "PUT", `${base}/main`, { channelId: TEXT_ID, look, categories: [] });

    expect((await save({ mode: "rooms" })).statusCode).toBe(400);
    expect((await save({ onClose: "shred" })).statusCode).toBe(400);
    expect((await save({ mode: "channel", categoryId: TEXT_ID })).json().message).toContain("category for ticket channels");
    expect((await save({ mode: "channel", onClose: "keep", closedCategoryId: TEXT_ID })).json().message).toContain("category for closed tickets");
    expect((await save({ mode: "channel", categoryId: CATEGORY_ID, closedCategoryId: CATEGORY_ID })).json().message).toContain("different category");

    const saved = await save({ mode: "channel", categoryId: CATEGORY_ID, onClose: "keep", closedCategoryId: OTHER_CATEGORY_ID });
    expect(saved.statusCode).toBe(200);
    expect(guildSettings.get(GUILD_ID, Setting.TICKET_PANEL)).toMatchObject({ mode: "channel", categoryId: CATEGORY_ID, onClose: "keep", closedCategoryId: OTHER_CATEGORY_ID });
    // Back to the defaults (threads, deleted when closed): nothing to save.
    await save({});
    expect(guildSettings.get(GUILD_ID, Setting.TICKET_PANEL)).toBeUndefined();
  });

  it("deletes closed tickets' leftover threads and channels, keeping their transcripts", async () => {
    const tickets = new TicketStore(db);
    const make = (userId, threadId, transcript = true) => {
      const ticket = tickets.open({ guildId: GUILD_ID, userId, subject: "x" });
      tickets.setThread(ticket.id, threadId);
      tickets.close(ticket.id);
      if (transcript) {
        tickets.setTranscript(ticket.id, "text", 1);
      }
      return ticket;
    };
    make("300000000000000011", "840000000000000001");
    make("300000000000000012", "840000000000000002");
    make("300000000000000013", "840000000000000003", false);
    const open = tickets.open({ guildId: GUILD_ID, userId: "300000000000000014", subject: "still open" });
    tickets.setThread(open.id, "840000000000000004");
    discord.deleteChannel = vi.fn(async (_guild, channelId) => {
      if (channelId === "840000000000000002") {
        throw Object.assign(new Error("Unknown Channel"), { status: 404, code: 10003 });
      }
    });
    const cookies = await login();
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/tickets`, cookies })).json().leftOver).toBe(2);

    const result = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/tickets/cleanup`, {});
    expect(result.json()).toEqual({ deleted: 1, failed: 0, remaining: 0, leftOver: 0 });
    expect(discord.deleteChannel.mock.calls.map(([, channelId]) => channelId)).toEqual(["840000000000000001", "840000000000000002"]);
    expect(tickets.byNumber(GUILD_ID, 1)).toMatchObject({ placeGone: true, hasTranscript: true });

    // A refusal puts that one back for next time.
    make("300000000000000015", "840000000000000005");
    discord.deleteChannel = vi.fn(async () => {
      throw Object.assign(new Error("Missing Permissions"), { status: 403, code: 50013 });
    });
    expect((await write(cookies, "POST", `/api/guilds/${GUILD_ID}/tickets/cleanup`, {})).json()).toEqual({ deleted: 0, failed: 1, remaining: 0, leftOver: 1 });
  });

  it("refuses a new ticket panel once the server has the most", async () => {
    await guildSettings.set(
      GUILD_ID,
      Setting.TICKET_PANELS,
      Array.from({ length: 9 }, (_, index) => ({ id: `p${index}`, channelId: TEXT_ID, messageId: null })),
    );
    const cookies = await login();
    const refused = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/ticket-panels`, { channelId: TEXT_ID, look: {}, categories: [] });
    expect(refused.statusCode).toBe(409);
  });

  it("refuses a new role panel once the server has the most", async () => {
    await guildSettings.set(
      GUILD_ID,
      Setting.ROLE_PANELS,
      Array.from({ length: 10 }, (_, index) => ({ id: index + 1, channelId: TEXT_ID, messageId: null, title: `P${index}`, description: "", mode: "toggle", roles: [] })),
    );
    const cookies = await login();
    const refused = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/role-panels`, { channelId: TEXT_ID, title: "One more" });
    expect(refused.statusCode).toBe(409);
  });

  it("posts, replaces and removes sticky messages", async () => {
    let next = 0;
    discord.postMessage = vi.fn(async () => ({ id: `81000000000000010${next++}` }));
    discord.deleteMessage = vi.fn(async () => {});
    const cookies = await login();
    const url = `/api/guilds/${GUILD_ID}/stickies`;
    expect((await write(cookies, "PUT", `${url}/${VOICE_ID}`, { content: "Hi" })).statusCode).toBe(400);
    expect((await write(cookies, "PUT", `${url}/${TEXT_ID}`, { content: "  " })).statusCode).toBe(400);
    expect((await write(cookies, "PUT", `${url}/${TEXT_ID}`, { content: "Read the rules" })).json().sticky).toMatchObject({ channelId: TEXT_ID, content: "Read the rules", posted: true });
    expect(discord.postMessage).toHaveBeenCalledWith(TEXT_ID, { content: "Read the rules" });
    await write(cookies, "PUT", `${url}/${TEXT_ID}`, { content: "Read the rules, please" });
    expect(discord.deleteMessage).toHaveBeenCalledWith(TEXT_ID, "810000000000000100");
    expect((await app.inject({ method: "GET", url, cookies })).json()).toMatchObject({ max: 10, stickies: [{ channelId: TEXT_ID, content: "Read the rules, please" }] });
    expect((await write(cookies, "DELETE", `${url}/${TEXT_ID}`)).statusCode).toBe(200);
    expect(discord.deleteMessage).toHaveBeenLastCalledWith(TEXT_ID, "810000000000000101");
    expect((await write(cookies, "DELETE", `${url}/${TEXT_ID}`)).statusCode).toBe(404);
  });

  it("saves event calendars and adds, changes and deletes their events", async () => {
    const cookies = await login();
    const calendar = { id: "0a1b2c3d", name: "Community", channelId: TEXT_ID, reminderChannelId: null, timeZone: "Europe/Berlin", look: { theme: "midnight", accent: null, title: null, weekStart: "monday", clock: "24" } };
    const settingsUrl = `/api/guilds/${GUILD_ID}/settings`;
    // Pro looks, a voice channel and a second calendar are refused on the free plan.
    expect((await write(cookies, "PUT", settingsUrl, { eventCalendars: { managerRoleIds: [], calendars: [{ ...calendar, look: { ...calendar.look, theme: "neon" } }] } })).statusCode).toBe(400);
    expect((await write(cookies, "PUT", settingsUrl, { eventCalendars: { managerRoleIds: [], calendars: [{ ...calendar, look: { ...calendar.look, accent: "#ff0000" } }] } })).statusCode).toBe(400);
    expect((await write(cookies, "PUT", settingsUrl, { eventCalendars: { managerRoleIds: [], calendars: [{ ...calendar, channelId: VOICE_ID }] } })).statusCode).toBe(400);
    expect((await write(cookies, "PUT", settingsUrl, { eventCalendars: { managerRoleIds: [], calendars: [calendar, { ...calendar, id: "0a1b2c3e" }] } })).statusCode).toBe(400);
    const saved = await write(cookies, "PUT", settingsUrl, { eventCalendars: { managerRoleIds: [ROLE_ID], calendars: [calendar] } });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().settings.eventCalendars).toEqual({ managerRoleIds: [ROLE_ID], calendars: [calendar] });

    const url = `/api/guilds/${GUILD_ID}/events`;
    const date = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const typed = { calendarId: calendar.id, title: " Game  night ", date, time: "20:00", durationMinutes: 90, description: "Bring snacks", remindMinutes: 30, pingRoleIds: [ROLE_ID] };
    expect((await write(cookies, "POST", url, { ...typed, calendarId: "ffffffff" })).statusCode).toBe(400);
    expect((await write(cookies, "POST", url, { ...typed, title: "" })).json()).toMatchObject({ error: "invalid-event", key: "api_eventBad_title" });
    expect((await write(cookies, "POST", url, { ...typed, date: "2020-01-01" })).json()).toMatchObject({ key: "api_eventBad_past" });
    expect((await write(cookies, "POST", url, { ...typed, pingRoleIds: [GUILD_ID] })).json()).toMatchObject({ key: "api_eventBad_roles" });
    // Repeats, limited spots and Discord events are Pro extras.
    for (const extra of [{ repeat: "weekly" }, { capacity: 10 }, { discordSync: true }]) {
      expect((await write(cookies, "POST", url, { ...typed, ...extra })).statusCode, JSON.stringify(extra)).toBe(403);
    }
    const added = await write(cookies, "POST", url, typed);
    expect(added.statusCode).toBe(200);
    const { event } = added.json();
    expect(event).toMatchObject({ calendarId: calendar.id, title: "Game night", date, time: "20:00", durationMinutes: 90, description: "Bring snacks", remindMinutes: 30, pingRoleIds: [ROLE_ID], repeat: "none", capacity: null, discordSync: false });
    expect(event.counts).toEqual({ going: 0, maybe: 0, no: 0, waitlist: 0 });
    // The bot is asked to draw the calendar again.
    expect(db.prepare("SELECT refresh_at FROM calendar_posts WHERE guild_id = ? AND calendar_id = ?").get(GUILD_ID, calendar.id).refresh_at).toBeGreaterThan(0);

    const changed = await write(cookies, "PATCH", `${url}/${event.id}`, { time: "21:30", remindMinutes: null, location: "Voice 1" });
    expect(changed.json().event).toMatchObject({ title: "Game night", date, time: "21:30", remindMinutes: null, location: "Voice 1", description: "Bring snacks" });
    expect((await write(cookies, "PATCH", `${url}/${event.id}`, { repeat: "daily" })).statusCode).toBe(403);
    expect((await write(cookies, "PATCH", `${url}/999`, { title: "Nope" })).statusCode).toBe(404);

    const listed = (await app.inject({ method: "GET", url, cookies })).json();
    expect(listed).toMatchObject({ upcoming: 1, max: 15, maxCalendars: 1, pro: false });
    expect(listed.events.map((entry) => entry.id)).toEqual([event.id]);

    const picture = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/calendars/${calendar.id}/preview.png?theme=sakura&title=Hello`, cookies });
    expect(picture.statusCode).toBe(200);
    expect(picture.headers["content-type"]).toBe("image/png");
    expect(picture.rawPayload.subarray(1, 4).toString()).toBe("PNG");
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/calendars/new/preview.png`, cookies })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/calendars/ffffffff/preview.png`, cookies })).statusCode).toBe(404);
    expect((await write(cookies, "POST", `/api/guilds/${GUILD_ID}/calendars/refresh`)).json()).toEqual({ ok: true, calendars: 1 });

    expect((await write(cookies, "DELETE", `${url}/${event.id}`)).statusCode).toBe(200);
    expect((await write(cookies, "DELETE", `${url}/${event.id}`)).statusCode).toBe(404);
    expect((await app.inject({ method: "GET", url, cookies })).json().events).toEqual([]);
    // Signed out, nothing is shown.
    expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
  });

  it("downloads a settings backup and restores it after a preview", async () => {
    await guildSettings.set(GUILD_ID, Setting.LOGS_CHANNEL, LOGS_ID);
    await guildSettings.set(GUILD_ID, Setting.STAFF_ROLES, [ROLE_ID]);
    const cookies = await login();
    const download = await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/backup`, cookies });
    expect(download.statusCode).toBe(200);
    expect(download.headers["content-disposition"]).toMatch(new RegExp(`attachment; filename="settings-${GUILD_ID}-\\d{4}-\\d{2}-\\d{2}\\.json"`));
    const backup = download.json();
    expect(backup.settings).toEqual({ [Setting.LOGS_CHANNEL]: LOGS_ID, [Setting.STAFF_ROLES]: [ROLE_ID] });

    await guildSettings.set(GUILD_ID, Setting.LOGS_CHANNEL, TEXT_ID);
    const url = `/api/guilds/${GUILD_ID}/backup/restore`;
    // An edited file is refused: the checksum no longer matches.
    const edited = { ...backup, settings: { ...backup.settings, [Setting.MOD_LOG_CHANNEL]: VOICE_ID } };
    const tampered = await write(cookies, "POST", url, { file: JSON.stringify(edited), fileName: "settings.json", dryRun: true });
    expect(tampered.statusCode).toBe(400);
    expect(tampered.json().message).toMatch(/changed or damaged/);

    // The file is sent as uploaded, not as an object the browser parsed.
    const upload = { file: download.body, fileName: "settings.json" };
    expect((await write(cookies, "POST", url, { backup, dryRun: true })).statusCode).toBe(400);
    expect((await write(cookies, "POST", url, { ...upload, fileName: "settings.exe" })).statusCode).toBe(400);
    expect((await write(cookies, "POST", url, { ...upload, dryRun: "no" })).statusCode).toBe(400);

    await guildSettings.set(GUILD_ID, Setting.MOD_LOG_CHANNEL, LOGS_ID);
    const preview = (await write(cookies, "POST", url, { ...upload, dryRun: true })).json();
    expect(preview).toMatchObject({
      dryRun: true,
      changes: [{ setting: Setting.LOGS_CHANNEL, label: "Logs channel" }],
      skipped: [],
      unchanged: 1,
    });
    expect(guildSettings.get(GUILD_ID, Setting.LOGS_CHANNEL)).toBe(TEXT_ID);

    expect((await write(cookies, "POST", url, { ...upload, dryRun: false })).json()).toMatchObject({ dryRun: false, changes: [{ setting: Setting.LOGS_CHANNEL }] });
    expect(guildSettings.get(GUILD_ID, Setting.LOGS_CHANNEL)).toBe(LOGS_ID);
    // Settings missing from the file stay as they are.
    expect(guildSettings.get(GUILD_ID, Setting.MOD_LOG_CHANNEL)).toBe(LOGS_ID);

    const refused = await write(cookies, "POST", url, { file: JSON.stringify({ format: "nope" }), fileName: "x.json" });
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({ error: "invalid-backup" });
  });

  it("shows the leaderboard for the last 7 days", async () => {
    const levels = new LevelStore(db);
    levels.setXp(GUILD_ID, USER_ID, 5000, "moe");
    levels.addXp({ guildId: GUILD_ID, userId: "300000000000000002", userTag: "kaz", amount: 30 });
    const cookies = await login();
    const week = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/levels?period=week`, cookies })).json();
    expect(week).toMatchObject({ period: "week", total: 1, entries: [{ rank: 1, userTag: "kaz", gained: 30, xp: 30 }] });
    const all = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}/levels?period=bogus`, cookies })).json();
    expect(all).toMatchObject({ period: "all", total: 2, entries: [{ userTag: "moe", gained: null }, { userTag: "kaz" }] });
  });

  it("saves media-only channels", async () => {
    const cookies = await login();
    const url = `/api/guilds/${GUILD_ID}/settings`;
    expect((await write(cookies, "PUT", url, { mediaOnly: { channelIds: [VOICE_ID], allowLinks: true } })).statusCode).toBe(400);
    expect((await write(cookies, "PUT", url, { mediaOnly: { channelIds: [TEXT_ID], allowLinks: false } })).statusCode).toBe(200);
    expect(guildSettings.get(GUILD_ID, Setting.MEDIA_ONLY)).toEqual({ channelIds: [TEXT_ID], allowLinks: false });
    const settings = (await app.inject({ method: "GET", url: `/api/guilds/${GUILD_ID}`, cookies })).json().settings;
    expect(settings.mediaOnly).toEqual({ channelIds: [TEXT_ID], allowLinks: false });
  });

  it("logs out and forgets the session", async () => {
    const cookies = await login();
    expect((await write(cookies, "POST", "/auth/logout")).statusCode).toBe(200);
    expect(discord.revokeToken).toHaveBeenCalledWith("user-access-token");
    expect((await app.inject({ method: "GET", url: "/api/me", cookies })).statusCode).toBe(401);
  });

  it("sends labelled test messages where the real ones go, and says why one can't be sent", async () => {
    discord.dm = vi.fn(async () => ({}));
    const cookies = await login();
    const test = (body) => write(cookies, "POST", `/api/guilds/${GUILD_ID}/test`, body);

    const unavailable = await test({ kind: "welcome" });
    expect(unavailable.statusCode).toBe(400);
    expect(unavailable.json()).toEqual({ error: "test-unavailable", reason: "noChannel" });
    expect((await test({ kind: "nope" })).statusCode).toBe(400);

    await guildSettings.set(GUILD_ID, Setting.WELCOME_CHANNEL, TEXT_ID);
    await guildSettings.set(GUILD_ID, Setting.WELCOME_MESSAGE, "Hi {user}, welcome to {server}!");
    // A test that couldn't be sent doesn't count toward the cooldown.
    const sent = await test({ kind: "welcome" });
    expect(sent.statusCode).toBe(200);
    expect(sent.json()).toEqual({ sent: [{ channelId: TEXT_ID }], failures: [] });
    const [channelId, payload] = discord.postMessage.mock.calls.at(-1);
    expect(channelId).toBe(TEXT_ID);
    expect(payload.content).toBe(`-# 🧪 Test sent by <@${USER_ID}>. The real message won't have this line.\nHi <@${USER_ID}>, welcome to Rumbleverse Revival!`);
    expect(payload).not.toHaveProperty("allowedMentions");
    // The member is pinged, as by the real welcome message.
    expect(discord.postMessage.mock.calls.at(-1)[3]).toEqual({ pingRoles: [], pingUsers: [USER_ID] });

    // One test every few seconds per person.
    const again = await test({ kind: "welcome" });
    expect(again.statusCode).toBe(429);
    expect(again.json()).toMatchObject({ error: "test-cooldown" });
  });

  it("tests the log channels and checks text against automod without posting", async () => {
    const cookies = await login();
    await guildSettings.set(GUILD_ID, Setting.LOGS_CHANNEL, LOGS_ID);
    await guildSettings.set(GUILD_ID, Setting.LOG_ROUTES, { caseBan: TEXT_ID });
    discord.postMessage.mockRejectedValueOnce(Object.assign(new Error("Missing Permissions"), { code: 50013 }));
    const logs = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/test`, { kind: "logs" });
    expect(logs.statusCode).toBe(200);
    const body = logs.json();
    expect(body.sent.length + body.failures.length).toBe(2);
    expect(body.failures).toEqual([{ channelId: LOGS_ID, reason: "cannotPost" }]);
    expect(body.sent).toEqual([{ channelId: TEXT_ID }]);
    // Server log events have no channel yet.
    expect(body.nowhere).toContain("Edited messages");
    const banPost = discord.postMessage.mock.calls.find(([id]) => id === TEXT_ID)[1];
    expect(banPost.embeds[0].description).toContain("Bans and temporary bans");

    const posts = discord.postMessage.mock.calls.length;
    const check = await write(cookies, "POST", `/api/guilds/${GUILD_ID}/automod/test`, {
      text: "join discord.gg/abcdef",
      config: { enabled: true, rules: { invites: { enabled: true, action: "warn" } } },
    });
    expect(check.statusCode).toBe(200);
    expect(check.json()).toMatchObject({ enabled: true, acted: "invites", hits: [{ rule: "invites", detail: "abcdef", action: "warn", on: true }] });
    expect(discord.postMessage.mock.calls.length).toBe(posts);
    expect((await write(cookies, "POST", `/api/guilds/${GUILD_ID}/automod/test`, { text: "" })).statusCode).toBe(400);
  });
});

describe("dashboard sessions", () => {
  it("stores only a hash of the token and an encrypted access token", () => {
    const db = openDatabase();
    const sessions = new SessionStore(db, { secret: SECRET });
    const token = sessions.create({ userId: USER_ID, username: "Moe", accessToken: "secret-access-token" });
    const row = db.prepare("SELECT * FROM dashboard_sessions").get();
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row.access_token).not.toContain("secret-access-token");
    expect(sessions.get(token).accessToken).toBe("secret-access-token");

    // Another secret can't read it.
    expect(new SessionStore(db, { secret: "y".repeat(40) }).get(token)).toBeUndefined();
    closeDatabase(db);
  });

  it("expires sessions", () => {
    const db = openDatabase();
    let now = 1_000_000;
    const sessions = new SessionStore(db, { secret: SECRET, now: () => now });
    const token = sessions.create({ userId: USER_ID, username: "Moe", accessToken: "t", expiresInSeconds: 60 });
    now += 61_000;
    expect(sessions.get(token)).toBeUndefined();
    expect(sessions.deleteExpired()).toBe(1);
    closeDatabase(db);
  });
});

describe("dashboard helpers", () => {
  it("reads when an account was made from its ID", () => {
    expect(idCreatedAt("175928847299117063")).toBe(Date.parse("2016-04-30T11:18:25.796Z"));
  });


  it("knows who can manage a server", () => {
    expect(canManage({ owner: true, permissions: "0" })).toBe(true);
    expect(canManage({ permissions: String(1 << 5) })).toBe(true);
    expect(canManage({ permissions: String(1 << 3) })).toBe(true);
    expect(canManage({ permissions: String(1 << 4) })).toBe(false);
  });

  it("cleans up list settings", () => {
    const server = { guildId: GUILD_ID, roles: [], channels: [{ id: TEXT_ID, type: ChannelType.GuildText }] };
    expect(checkSettingChanges({ disabledLogEvents: ["memberJoin", "messageEdit", "memberJoin"] }, server)).toEqual({
      disabledLogEvents: ["messageEdit", "memberJoin"],
    });
    expect(checkSettingChanges({ logIgnoredChannels: [] }, server)).toEqual({ logIgnoredChannels: null });
    expect(checkSettingChanges({ disabledTicketLogEvents: ["renamed", "opened"], ticketLogChannelId: TEXT_ID }, server)).toEqual({
      disabledTicketLogEvents: ["opened", "renamed"],
      ticketLogChannelId: TEXT_ID,
    });
    expect(() => checkSettingChanges({ disabledTicketLogEvents: ["memberJoin"] }, server)).toThrow(InvalidSetting);
    expect(() => checkSettingChanges([], server)).toThrow(InvalidSetting);
  });

  it("saves role pick confirmations as off or nothing (on is the default)", () => {
    const server = { guildId: GUILD_ID, roles: [], channels: [] };
    expect(checkSettingChanges({ roleConfirmations: false }, server)).toEqual({ roleConfirmations: false });
    expect(checkSettingChanges({ roleConfirmations: true }, server)).toEqual({ roleConfirmations: null });
    expect(checkSettingChanges({ roleConfirmations: null }, server)).toEqual({ roleConfirmations: null });
    expect(() => checkSettingChanges({ roleConfirmations: "off" }, server)).toThrow(InvalidSetting);
  });

  it("checks the starboard settings", () => {
    const server = { guildId: GUILD_ID, roles: [], channels: [{ id: TEXT_ID, type: ChannelType.GuildText }] };
    expect(checkSettingChanges({ starboard: { channelId: TEXT_ID, threshold: 5, emoji: " ⭐ ", extra: 1 } }, server)).toEqual({
      starboard: { channelId: TEXT_ID, threshold: 5, emoji: "⭐" },
    });
    expect(checkSettingChanges({ starboard: null }, server)).toEqual({ starboard: null });
    expect(() => checkSettingChanges({ starboard: { channelId: "1", threshold: 3, emoji: "⭐" } }, server)).toThrow(InvalidSetting);
    expect(() => checkSettingChanges({ starboard: { channelId: TEXT_ID, threshold: 0, emoji: "⭐" } }, server)).toThrow(InvalidSetting);
    expect(() => checkSettingChanges({ starboard: { channelId: TEXT_ID, threshold: 3, emoji: "star" } }, server)).toThrow(InvalidSetting);
  });

  it("reads the dashboard settings from the environment", () => {
    const env = {
      DISCORD_TOKEN: config.token,
      DISCORD_CLIENT_ID: config.clientId,
      DISCORD_CLIENT_SECRET: "s",
      DASHBOARD_URL: "https://rabble.example.com/",
      DASHBOARD_SESSION_SECRET: SECRET,
    };
    expect(loadDashboardConfig(env)).toMatchObject({ url: "https://rabble.example.com", port: 3080 });
    expect(loadDashboardConfig(env).legalContact).toBe("support@cedartechsolutions.ca");
    expect(loadDashboardConfig({ ...env, LEGAL_CONTACT: "  team@example.com " }).legalContact).toBe("team@example.com");
    expect(() => loadDashboardConfig({ ...env, DASHBOARD_URL: "http://rabble.example.com" })).toThrow(/https/);
    expect(() => loadDashboardConfig({ ...env, DASHBOARD_SESSION_SECRET: "short" })).toThrow(/32/);
    expect(loadDashboardConfig(env).supportInvite).toBeNull();
    expect(loadDashboardConfig({ ...env, SUPPORT_INVITE_URL: " https://discord.gg/abc123/ " }).supportInvite).toBe("https://discord.gg/abc123");
    expect(loadDashboardConfig({ ...env, SUPPORT_INVITE_URL: "https://discord.com/invite/abc-123" }).supportInvite).toBe("https://discord.com/invite/abc-123");
    for (const wrong of ["http://discord.gg/abc", "https://evil.example/discord.gg/abc", "https://discord.gg.evil.example/abc", "https://discord.gg/abc?x=1", "discord.gg/abc"]) {
      expect(() => loadDashboardConfig({ ...env, SUPPORT_INVITE_URL: wrong }), wrong).toThrow(/SUPPORT_INVITE_URL/);
    }
  });
});

describe("settings shared between the bot and the dashboard", () => {
  it("picks up changes another process saved", async () => {
    const folder = await mkdtemp(join(tmpdir(), "rabble-shared-"));
    const file = join(folder, "bot.db");
    const botDb = openDatabase(file);
    const dashboardDb = openDatabase(file);
    const bot = new GuildSettings(botDb);
    const dashboard = new GuildSettings(dashboardDb);

    expect(bot.reloadIfChanged()).toBe(false);
    await dashboard.set(GUILD_ID, Setting.MOD_ROLES, [ROLE_ID]);
    expect(bot.get(GUILD_ID, Setting.MOD_ROLES)).toBeUndefined();
    expect(bot.reloadIfChanged()).toBe(true);
    expect(bot.get(GUILD_ID, Setting.MOD_ROLES)).toEqual([ROLE_ID]);

    await dashboard.clear(GUILD_ID, Setting.MOD_ROLES);
    bot.reloadIfChanged();
    expect(bot.get(GUILD_ID, Setting.MOD_ROLES)).toBeUndefined();

    closeDatabase(botDb);
    closeDatabase(dashboardDb);
    await rm(folder, { recursive: true, force: true });
  });
});
