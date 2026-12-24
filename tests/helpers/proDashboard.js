// A dashboard with a signed-in person who owns G1 (Administrator) and can
// only see G2, for the Pro extras' route tests.
import { ChannelType, PermissionFlagsBits } from "discord.js";
import { vi } from "vitest";
import { buildDashboard } from "../../src/dashboard/app.js";
import { CaseStore } from "../../src/moderation/caseStore.js";
import { GuildSettings } from "../../src/settings/guildSettings.js";
import { openDatabase } from "../../src/storage/database.js";
import { fakeLogger } from "./fakes.js";

export const USER = "300000000000000001";
export const OTHER = "300000000000000002";
export const G1 = "900000000000000001";
export const G2 = "900000000000000002";
export const ORIGIN = "https://dash.example.com";

export async function proDashboard({ config = {}, stripe = undefined, discordExtra = {}, developerIds = [], dashboardExtra = {} } = {}) {
  const db = openDatabase();
  const discord = {
    clientId: "100000000000000001",
    authorizeUrl: (state) => `https://discord.com/oauth2/authorize?state=${state}`,
    exchangeCode: vi.fn(async () => ({ accessToken: "token", expiresInSeconds: 604800 })),
    revokeToken: vi.fn(async () => {}),
    fetchUser: vi.fn(async () => ({ id: USER, username: "moe", avatar: null })),
    fetchUserGuilds: vi.fn(async () => [
      { id: G1, name: "One", icon: null, owner: true, permissions: String(PermissionFlagsBits.Administrator) },
      { id: G2, name: "Two", icon: null, owner: false, permissions: "0" },
    ]),
    botGuildIds: vi.fn(async () => new Set([G1, G2])),
    application: vi.fn(async () => ({ owner: { id: OTHER } })),
    guild: vi.fn(async (id) => ({ id, name: "A server", icon: null, owner_id: USER, roles: [{ id, name: "@everyone", permissions: "0", position: 0 }] })),
    channels: vi.fn(async () => [{ id: "800000000000000001", name: "general", type: ChannelType.GuildText, position: 0 }]),
    member: vi.fn(async () => null),
    botMember: vi.fn(async () => ({ roles: [] })),
    postMessage: vi.fn(async () => ({})),
    entitlements: vi.fn(async () => []),
    ...discordExtra,
  };
  const guildSettings = new GuildSettings(db);
  const app = await buildDashboard({
    config: {
      token: ["a".repeat(24), "b".repeat(6), "c".repeat(27)].join("."),
      clientId: "100000000000000001",
      clientSecret: "client-secret",
      url: ORIGIN,
      port: 3080,
      sessionSecret: "x".repeat(40),
      developerIds,
      ...config,
    },
    db,
    discord,
    guildSettings,
    store: new CaseStore(db),
    logger: fakeLogger(),
    stripe,
    ...dashboardExtra,
  });
  async function login() {
    const begin = await app.inject({ method: "GET", url: "/auth/login" });
    const stateCookie = begin.cookies.find((cookie) => cookie.name === "rabble_oauth_state");
    const state = new URL(begin.headers.location).searchParams.get("state");
    const callback = await app.inject({ method: "GET", url: `/auth/callback?code=abc&state=${state}`, cookies: { rabble_oauth_state: stateCookie.value } });
    return { rabble_session: callback.cookies.find((cookie) => cookie.name === "rabble_session").value };
  }
  const send = (cookies, method, url, payload) => app.inject({ method, url, cookies, payload, headers: { origin: ORIGIN } });
  return { db, app, discord, guildSettings, login, send };
}
