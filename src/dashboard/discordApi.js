// Everything the dashboard asks Discord. Two kinds of calls:
//
//   - as the person logged in (OAuth2): who they are and which servers they're in;
//   - as the bot (its token): the servers it's in, their channels and roles, a
//     member's roles (for role-based dashboard access and member history),
//     member search, bans (and lifting them for accepted appeals), posting in or
//     editing messages of the log channels, and DMing appeal decisions.
//
// Bot calls go through discord.js's REST client, which waits and retries when
// Discord rate-limits us. Server details are cached for a short while, since
// every page load needs them.

import { AuditLogEvent, REST, Routes } from "discord.js";

const API = "https://discord.com/api/v10";
// What we ask the person to share when they log in: their name and avatar, and
// their server list (with their permissions in each).
const SCOPES = ["identify", "guilds"];
const CACHE_MS = 30_000;
// How long a kept server, channel list or name may still be shown while a
// fresh one is fetched behind it (see cached()).
const STALE_MS = 10 * 60 * 1000;
// Logins and server lists go straight to Discord; give up on a hung request.
const OAUTH_TIMEOUT_MS = 15_000;
// Expired cache entries are cleared out once a cache holds this many.
const CACHE_SWEEP_SIZE = 1000;
const MEMBER_SEARCH_LIMIT = 10;
// The Members page lists everyone, read 1000 at a time (Discord's maximum) and
// kept for a couple of minutes. Very large servers stop at MEMBER_LIST_MAX and
// the page says the list isn't complete. Only a few servers' lists are kept.
const MEMBER_PAGE = 1000;
export const MEMBER_LIST_MAX = 50_000;
const MEMBER_LIST_MS = 2 * 60_000;
const MEMBER_LISTS_KEPT = 20;
// Discord's error for editing a message someone else (here, a webhook) posted.
const CANNOT_EDIT_OTHERS_MESSAGE = 50005;

const MANAGE_GUILD = 1n << 5n;
const ADMINISTRATOR = 1n << 3n;

// Whether someone with this entry of their server list can manage the server.
export function canManage(guild) {
  if (guild.owner) {
    return true;
  }
  const permissions = BigInt(guild.permissions ?? 0);
  return (permissions & (MANAGE_GUILD | ADMINISTRATOR)) !== 0n;
}

// The parts of a guild member object the Members page needs, so a big
// server's list stays small in memory.
export function slimMember(member) {
  const { user } = member;
  return {
    id: user.id,
    username: user.username,
    displayName: member.nick ?? user.global_name ?? user.username,
    avatar: user.avatar ?? null,
    bot: user.bot ?? false,
    joinedAt: member.joined_at ? Date.parse(member.joined_at) : null,
    roles: member.roles ?? [],
    timedOutUntil: member.communication_disabled_until ? Date.parse(member.communication_disabled_until) : null,
    boostingSince: member.premium_since ? Date.parse(member.premium_since) : null,
    pending: member.pending ?? false,
  };
}

export class DiscordApiError extends Error {
  name = "DiscordApiError";
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// A value kept for CACHE_MS, then fetched again. A page asks for several
// things at once, so requests for a key already being fetched share that one
// request instead of each asking Discord (and using up the rate limit).
//
// With `staleMs`, a value older than CACHE_MS but younger than staleMs is
// still handed out at once, while a fresh one is fetched behind it for the
// next request. A page then never waits on Discord for something it was
// shown minutes ago, and a change made in Discord shows one page load later.
// Only for what pages display (names, channels, roles): what decides whether
// someone may do something is asked for again once CACHE_MS has passed.
function cached(load, { staleMs = 0 } = {}) {
  const entries = new Map();
  const loading = new Map();
  const fetchFresh = (key) => {
    if (loading.has(key)) {
      return loading.get(key);
    }
    const request = Promise.resolve()
      .then(() => load(key))
      .then((value) => {
        // forget() during the request means the answer may already be out of date.
        if (loading.get(key) === request) {
          if (entries.size >= CACHE_SWEEP_SIZE) {
            const now = Date.now();
            entries.forEach((old, oldKey) => old.staleAt <= now && entries.delete(oldKey));
          }
          const now = Date.now();
          entries.set(key, { value, expiresAt: now + CACHE_MS, staleAt: now + Math.max(CACHE_MS, staleMs) });
        }
        return value;
      })
      .finally(() => {
        if (loading.get(key) === request) {
          loading.delete(key);
        }
      });
    loading.set(key, request);
    return request;
  };
  return {
    async get(key) {
      const entry = entries.get(key);
      const now = Date.now();
      if (entry && entry.expiresAt > now) {
        return entry.value;
      }
      if (entry && entry.staleAt > now) {
        // If Discord can't be reached, the kept value stays until it is too old.
        fetchFresh(key).catch(() => {});
        return entry.value;
      }
      return fetchFresh(key);
    },
    // The value as Discord has it now, give or take a few seconds: for a
    // request that changes something, which must not act on a stale answer.
    async current(key) {
      const entry = entries.get(key);
      return entry && entry.expiresAt - Date.now() > CACHE_MS / 2 ? entry.value : fetchFresh(key);
    },
    forget: (key) => {
      loading.delete(key);
      entries.delete(key);
    },
  };
}

// The answer, or null when Discord says there's no such thing (404).
async function orNull(request) {
  try {
    return await request;
  } catch (error) {
    if (error.status === 404) {
      return null;
    }
    throw error;
  }
}

// Options:
//   config   from loadDashboardConfig (token, clientId, clientSecret, url)
//   fetch    replaceable in tests
//   rest     a discord.js REST client (made from the token when left out)
const isProfileChange = (limit) => limit.method.toUpperCase() === "PATCH" && /\/members\/@me$/.test(limit.route);

export function createDiscordApi({ config, fetch = globalThis.fetch, rest }) {
  // Changing the bot's profile has a tight limit. Waiting it out would leave
  // the Branding page hanging, so that request fails at once instead.
  // Discord's 50 requests a second are shared with the bot process, which keeps 40 (index.js).
  const bot = rest ?? new REST({ version: "10", rejectOnRateLimit: isProfileChange, globalRequestsPerSecond: 10 }).setToken(config.token);
  const redirectUri = `${config.url}/auth/callback`;

  async function oauthRequest(path, init) {
    const response = await fetch(`${API}${path}`, { signal: AbortSignal.timeout(OAUTH_TIMEOUT_MS), ...init });
    if (!response.ok) {
      throw new DiscordApiError(response.status, `Discord answered ${response.status} to ${path}`);
    }
    return response.json();
  }

  const asUser = (accessToken, path) => oauthRequest(path, { headers: { Authorization: `Bearer ${accessToken}` } });

  // The bot's server IDs, and the members across them (Discord's rough counts).
  // Paged by 200, Discord's maximum.
  const botGuilds = cached(async () => {
    const ids = new Set();
    const list = [];
    let members = 0;
    let after;
    for (;;) {
      const query = new URLSearchParams({ limit: "200", with_counts: "true", ...(after ? { after } : {}) });
      const page = await bot.get(Routes.userGuilds(), { query });
      for (const guild of page) {
        ids.add(guild.id);
        members += guild.approximate_member_count ?? 0;
        list.push({
          id: guild.id,
          name: guild.name,
          icon: guild.icon ?? null,
          memberCount: guild.approximate_member_count ?? null,
          onlineCount: guild.approximate_presence_count ?? null,
          features: guild.features ?? [],
        });
      }
      if (page.length < 200) {
        return { ids, members, list };
      }
      after = page.at(-1).id;
    }
  }, { staleMs: STALE_MS });

  // A server's name, icon, roles and rough member counts (GET /guilds/:id
  // includes the roles).
  const guilds = cached((guildId) => bot.get(Routes.guild(guildId), { query: new URLSearchParams({ with_counts: "true" }) }), { staleMs: STALE_MS });
  // A member's roles in a server, or null if they aren't in it. Keyed "guild:user".
  const members = cached(async (key) => {
    const [guildId, userId] = key.split(":");
    try {
      return await bot.get(Routes.guildMember(guildId, userId));
    } catch (error) {
      if (error.status === 404) {
        return null;
      }
      throw error;
    }
  });
  const channels = cached((guildId) => bot.get(Routes.guildChannels(guildId)), { staleMs: STALE_MS });
  // The bot's own member in a server (its roles there).
  const botMembers = cached((guildId) => bot.get(Routes.guildMember(guildId, config.clientId)), { staleMs: STALE_MS });

  // Everyone in a server, trimmed to what the Members page uses: { members, complete, loadedAt }.
  // Needs the Server Members intent (Discord answers 403 without it).
  const memberLists = new Map();
  const memberListLoads = new Map();
  async function loadMemberList(guildId) {
    const list = [];
    let after = "0";
    for (;;) {
      const page = await bot.get(Routes.guildMembers(guildId), {
        query: new URLSearchParams({ limit: String(MEMBER_PAGE), after }),
      });
      for (const member of page) {
        list.push(slimMember(member));
      }
      if (page.length < MEMBER_PAGE) {
        return { members: list, complete: true, loadedAt: Date.now() };
      }
      if (list.length >= MEMBER_LIST_MAX) {
        return { members: list.slice(0, MEMBER_LIST_MAX), complete: false, loadedAt: Date.now() };
      }
      after = page.at(-1).user.id;
    }
  }
  function memberList(guildId) {
    const kept = memberLists.get(guildId);
    if (kept && Date.now() - kept.loadedAt < MEMBER_LIST_MS) {
      return Promise.resolve(kept);
    }
    if (!memberListLoads.has(guildId)) {
      const load = loadMemberList(guildId)
        .then((value) => {
          memberLists.delete(guildId);
          memberLists.set(guildId, value);
          // Forget the lists read longest ago (Maps keep insertion order).
          while (memberLists.size > MEMBER_LISTS_KEPT) {
            memberLists.delete(memberLists.keys().next().value);
          }
          return value;
        })
        .finally(() => memberListLoads.delete(guildId));
      memberListLoads.set(guildId, load);
    }
    return memberListLoads.get(guildId);
  }
  // Any Discord user (also people who left), or null if there's no such user.
  const users = cached((userId) => orNull(bot.get(Routes.user(userId))), { staleMs: STALE_MS });
  // A ban { reason, user }, or null if they aren't banned. Keyed "guild:user".
  const bans = cached((key) => orNull(bot.get(Routes.guildBan(...key.split(":")))));

  return {
    // Where the "Log in with Discord" button sends people.
    authorizeUrl(state) {
      const query = new URLSearchParams({
        client_id: config.clientId,
        response_type: "code",
        redirect_uri: redirectUri,
        scope: SCOPES.join(" "),
        state,
        prompt: "none",
      });
      return `https://discord.com/oauth2/authorize?${query}`;
    },

    // Where the site's "Add to Discord" button sends people: adds the bot and
    // logs them in at once, so Discord returns them to /auth/callback (with
    // the server they picked) instead of leaving them on Discord. `guildId`
    // preselects a server.
    inviteUrl(state, permissions, guildId) {
      const query = new URLSearchParams({
        client_id: config.clientId,
        response_type: "code",
        redirect_uri: redirectUri,
        scope: ["bot", "applications.commands", ...SCOPES].join(" "),
        permissions,
        state,
      });
      if (guildId) {
        query.set("guild_id", guildId);
      }
      return `https://discord.com/oauth2/authorize?${query}`;
    },

    // The bot was just added somewhere: read its server list again.
    forgetBotGuilds: () => botGuilds.forget("all"),

    // Swaps the code Discord sent back for an access token.
    async exchangeCode(code) {
      const body = new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        client_id: config.clientId,
        client_secret: config.clientSecret,
      });
      const token = await oauthRequest("/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
      return { accessToken: token.access_token, expiresInSeconds: token.expires_in };
    },

    // Tells Discord to forget the access token (on log out).
    async revokeToken(accessToken) {
      const body = new URLSearchParams({
        token: accessToken,
        token_type_hint: "access_token",
        client_id: config.clientId,
        client_secret: config.clientSecret,
      });
      await fetch(`${API}/oauth2/token/revoke`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      }).catch(() => {});
    },

    fetchUser: (accessToken) => asUser(accessToken, "/users/@me"),
    fetchUserGuilds: (accessToken) => asUser(accessToken, "/users/@me/guilds"),

    botGuildIds: async () => (await botGuilds.get("all")).ids,
    // Every server the bot is in, as Discord lists them: [{ id, name, icon,
    // memberCount, onlineCount, features }]. For the Developer section.
    botGuildList: async () => (await botGuilds.get("all")).list,
    // How many servers the bot is in and how many members they have together.
    async botReach() {
      const { ids, members } = await botGuilds.get("all");
      return { servers: ids.size, members };
    },
    guild: (guildId) => guilds.get(guildId),
    // Before a change is made: waits until the server and its channels are as
    // Discord has them now, so the checks that follow (who owns the server,
    // which roles and channels exist) never run on what was true minutes ago.
    settleGuild: (guildId) => Promise.all([guilds.current(guildId), channels.current(guildId)]),
    channels: (guildId) => channels.get(guildId),
    member: (guildId, userId) => members.get(`${guildId}:${userId}`),
    user: (userId) => users.get(userId),
    ban: (guildId, userId) => bans.get(`${guildId}:${userId}`),
    // Members whose username or nickname starts with `query`.
    searchMembers: (guildId, query) =>
      bot.get(Routes.guildMembersSearch(guildId), {
        query: new URLSearchParams({ query, limit: String(MEMBER_SEARCH_LIMIT) }),
      }),

    memberList,

    // Posts a message as the bot, with optional files ([{ name, data }]).
    // Mentions never ping, except the roles in `pingRoles` (form feeds, tests)
    // and the people in `pingUsers` (tests).
    postMessage: (channelId, payload, files, { pingRoles = [], pingUsers = [] } = {}) =>
      bot.post(Routes.channelMessages(channelId), {
        body: {
          ...payload,
          allowed_mentions: { parse: [], ...(pingRoles.length > 0 ? { roles: pingRoles } : {}), ...(pingUsers.length > 0 ? { users: pingUsers } : {}) },
        },
        ...(files?.length ? { files } : {}),
      }),
    // Log entries are posted by the bot's webhook, and only that webhook can
    // edit them (Discord answers 50005 to the bot), so those go through it.
    async editMessage(channelId, messageId, payload) {
      const body = { ...payload, allowed_mentions: { parse: [] } };
      try {
        return await bot.patch(Routes.channelMessage(channelId, messageId), { body });
      } catch (error) {
        if (error.code !== CANNOT_EDIT_OTHERS_MESSAGE) {
          throw error;
        }
        const message = await bot.get(Routes.channelMessage(channelId, messageId));
        const webhook = message.webhook_id && (await bot.get(Routes.webhook(message.webhook_id)));
        if (!webhook?.token) {
          throw error;
        }
        // A message in a thread is edited through its parent channel's webhook.
        const query = webhook.channel_id === channelId ? undefined : new URLSearchParams({ thread_id: channelId });
        return bot.patch(Routes.webhookMessage(webhook.id, webhook.token, messageId), { body, query, auth: false });
      }
    },
    deleteMessage: (channelId, messageId) => bot.delete(Routes.channelMessage(channelId, messageId)),
    // One message, or null if it's gone (or the bot can't see the channel).
    message: (channelId, messageId) => orNull(bot.get(Routes.channelMessage(channelId, messageId))),

    // Lifts a ban (an accepted appeal). `reason` goes in the audit log.
    async unban(guildId, userId, reason) {
      await bot.delete(Routes.guildBan(guildId, userId), { reason });
      bans.forget(`${guildId}:${userId}`);
    },

    // DMs someone as the bot. Fails if they don't share a server with it or
    // closed their DMs.
    async dm(userId, payload) {
      const channel = await bot.post(Routes.userChannels(), { body: { recipient_id: userId } });
      return bot.post(Routes.channelMessages(channel.id), { body: { ...payload, allowed_mentions: { parse: [] } } });
    },

    // Color roles (colors/): make, change, delete and move roles. Each one
    // forgets the cached server, so the next page load shows the change.
    async createRole(guildId, body, reason) {
      const role = await bot.post(Routes.guildRoles(guildId), { body, reason });
      guilds.forget(guildId);
      return role;
    },
    async editRole(guildId, roleId, body, reason) {
      const role = await bot.patch(Routes.guildRole(guildId, roleId), { body, reason });
      guilds.forget(guildId);
      return role;
    },
    async deleteRole(guildId, roleId, reason) {
      await bot.delete(Routes.guildRole(guildId, roleId), { reason });
      guilds.forget(guildId);
    },
    // positions: [{ id, position }], only the roles that move.
    async setRolePositions(guildId, positions, reason) {
      await bot.patch(Routes.guildRoles(guildId), { body: positions, reason });
      guilds.forget(guildId);
    },

    // Makes a text channel only the bot (and the server's administrators) can
    // see, for logs (Quick setup). Needs Manage Channels. `reason` goes in the audit log.
    async createPrivateChannel(guildId, name, reason) {
      const VIEW = 1n << 10n;
      const POST = VIEW | (1n << 11n) | (1n << 14n) | (1n << 15n) | (1n << 16n);
      const channel = await bot.post(Routes.guildChannels(guildId), {
        body: {
          name,
          type: 0,
          permission_overwrites: [
            // Everyone: can't see it. The bot: can see it and post embeds and files.
            { id: guildId, type: 0, deny: String(VIEW) },
            { id: config.clientId, type: 1, allow: String(POST) },
          ],
        },
        reason,
      });
      channels.forget(guildId);
      return channel;
    },

    // Deletes a channel the bot made (a stats counter). `reason` goes in the audit log.
    async deleteChannel(guildId, channelId, reason) {
      await bot.delete(Routes.channel(channelId), { reason });
      channels.forget(guildId);
    },

    // Who added the bot to the server, from the audit log (kept 45 days), or
    // null if it isn't there or the bot can't read it (View Audit Log).
    // The bot's user ID is its application's ID.
    async botInviter(guildId) {
      try {
        const log = await bot.get(Routes.guildAuditLog(guildId), {
          query: new URLSearchParams({ action_type: String(AuditLogEvent.BotAdd), limit: "50" }),
        });
        return log.audit_log_entries?.find((entry) => entry.target_id === config.clientId)?.user_id ?? null;
      } catch {
        return null;
      }
    },

    // The bot's own Discord account (name and avatar everywhere).
    botUser: () => users.get(config.clientId),
    // The bot's member in a server: its nickname, avatar and banner there.
    // Not cached, so the Branding page always shows what Discord has now.
    botMember: (guildId) => bot.get(Routes.guildMember(guildId, config.clientId)),
    // The same, kept like a server's details: for the permission warnings every
    // settings page shows, which only need the bot's roles.
    botMemberKept: (guildId) => botMembers.get(guildId),
    // Changes the bot's own profile in one server: { nick, avatar, banner },
    // images as data: URLs and null for the bot's default. Returns the member.
    async editBotProfile(guildId, profile, reason) {
      const member = await bot.patch(Routes.guildMember(guildId, "@me"), { body: profile, reason });
      members.forget(`${guildId}:${config.clientId}`);
      return member;
    },

    // The bot's application: its owner, and its Developer Portal team if it
    // has one. Who counts as a developer (developer.js).
    application: () => bot.get(Routes.currentApplication()),
    // The app's entitlements (Pro bought in Discord), filtered by `query`
    // (URLSearchParams: sku_ids, user_id, after, limit...).
    entitlements: (query) => bot.get(Routes.entitlements(config.clientId), { query }),

    // Makes (or, with unique false, reuses) an invite to a channel. Needs
    // Create Invite there. `reason` goes in the audit log.
    createInvite: (channelId, body, reason) => bot.post(Routes.channelInvites(channelId), { body, reason }),

    // Pauses or opens invites and DMs with Discord's Security Actions
    // (incident actions). Times are ISO strings or null (open); Discord
    // takes at most 24 hours ahead. Needs Manage Server. Returns the new state.
    async setIncidentActions(guildId, { invitesDisabledUntil, dmsDisabledUntil }) {
      const data = await bot.put(Routes.guildIncidentActions(guildId), {
        body: { invites_disabled_until: invitesDisabledUntil, dms_disabled_until: dmsDisabledUntil },
      });
      guilds.forget(guildId);
      return data;
    },

    // The bot's own user ID, for the invite link.
    clientId: config.clientId,
  };
}
