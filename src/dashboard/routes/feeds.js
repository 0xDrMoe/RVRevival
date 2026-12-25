// The dashboard's Feeds routes: YouTube, Twitch, Kick, Reddit and RSS feeds that
// post new uploads, streams and posts in a channel (feeds/).
//
// Registered by buildDashboard (../app.js).

import { addFeed, addYoutubeFeeds, countFeeds, FeedDuplicate, FeedError, FeedLimit, MAX_FEED_MESSAGE_LENGTH, YOUTUBE_TYPES, youtubeChannelOf } from "../../feeds/feeds.js";
import { limitOf, limitPlanOf, planOf } from "../../plans/plans.js";
import { FEED_KINDS } from "../../feeds/fetchFeed.js";
import { apiMessage, planLimitMessage } from "../apiMessages.js";
import { variableError } from "../public/variables.js";
import { describePing, inServerOrder, MAX_PING_ROLES, requestedPingRoles, samePingRoles } from "../../utils/pingRoles.js";

// Options: discord, feeds (FeedStore), feedFetchOptions and live (the Twitch and
// Kick APIs) for checking a new feed, and from buildDashboard requireGuild,
// logAction, POSTABLE (the channel types a message can go to) and
// canMentionEveryone (guild, userId).
export function registerFeedRoutes(app, { discord, feeds, feedFetchOptions, live, requireGuild, logAction, POSTABLE, canMentionEveryone }) {
  const feedJson = (feed) => ({
    id: feed.id,
    kind: feed.kind,
    source: feed.source,
    name: feed.name,
    channelId: feed.channelId,
    roleIds: feed.roleIds,
    // The first role, for pages made before lists.
    roleId: feed.roleIds[0] ?? null,
    message: feed.message,
    createdAt: feed.createdAt,
    checkedAt: feed.checkedAt,
    postedAt: feed.postedAt,
    lastError: feed.lastError,
    // Feeds with the same YouTube channel and posting channel show as one.
    youtubeChannel: youtubeChannelOf(feed),
  });

  // The roles a request asks a feed to ping (`roleIds`, or one `roleId`), in
  // the server's order; `saved` when it names none. null after answering 400.
  async function readPingRoles(reply, guildId, body, saved = []) {
    const requested = requestedPingRoles(body);
    if (requested === undefined) {
      return saved;
    }
    if (requested === null) {
      reply.code(400).send({ error: "bad-role", ...apiMessage("pickRoles", { max: MAX_PING_ROLES }) });
      return null;
    }
    return inServerOrder(requested, (await discord.guild(guildId)).roles);
  }

  // Checks where a feed posts, who it pings and its message, and answers 400
  // when one is wrong. @everyone (the role with the server's ID) only for
  // people who may ping it themselves. Roles in `saved` (what the feed already
  // pings) may stay, even deleted ones or @everyone.
  async function refuseFeedSettings(reply, guildId, session, { channelId, roleIds, message, saved = [] }) {
    const [guild, channels] = await Promise.all([discord.guild(guildId), discord.channels(guildId)]);
    if (typeof channelId !== "string" || !channels.some((channel) => channel.id === channelId && POSTABLE.has(channel.type))) {
      reply.code(400).send({ error: "bad-channel", ...apiMessage("pickTextChannel") });
      return true;
    }
    const added = roleIds.filter((id) => !saved.includes(id));
    if (!added.every((id) => guild.roles.some((role) => role.id === id))) {
      reply.code(400).send({ error: "bad-role", ...apiMessage("pickRole") });
      return true;
    }
    if (added.includes(guildId) && !(await canMentionEveryone(guild, session.userId))) {
      reply.code(403).send({ error: "no-everyone", ...apiMessage("noEveryone") });
      return true;
    }
    if (message !== null && (typeof message !== "string" || message.length > MAX_FEED_MESSAGE_LENGTH)) {
      reply.code(400).send({ error: "bad-message", ...apiMessage("feedMessageTooLong", { max: MAX_FEED_MESSAGE_LENGTH }) });
      return true;
    }
    const variableProblem = message !== null && variableError(message, "feed");
    if (variableProblem) {
      reply.code(400).send({ error: "bad-message", message: variableProblem });
      return true;
    }
    return false;
  }

  app.get("/api/guilds/:id/feeds", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    return { feeds: feeds.list(access.guildId).map(feedJson), count: countFeeds(feeds, access.guildId), max: limitOf(access.guildId, "feeds"), live: { twitch: Boolean(live.twitch), kick: Boolean(live.kick) } };
  });

  // Adding reads the feed once, which can take a few seconds. YouTube takes
  // `types` (any of videos, shorts, live; all three when left out) and
  // `messages` (one per type, else `message`) and saves one feed per type,
  // answered as `feeds`; `feed` is the first of them.
  app.post("/api/guilds/:id/feeds", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const { guildId, session } = access;
    const body = request.body ?? {};
    const { kind, source, channelId, message = null, types = Object.keys(YOUTUBE_TYPES), messages = {} } = body;
    if (!FEED_KINDS.includes(kind) || typeof source !== "string") {
      return reply.code(400).send({ error: "bad-feed", ...apiMessage("pickFeed") });
    }
    const youtube = kind === "youtube";
    if (youtube && (!Array.isArray(types) || types.length === 0 || types.length > 3 || !types.every((type) => Object.hasOwn(YOUTUBE_TYPES, type)))) {
      return reply.code(400).send({ error: "no-types", ...apiMessage("pickFeedTypes") });
    }
    const typeMessages = youtube && messages && typeof messages === "object" && !Array.isArray(messages) ? Object.fromEntries(types.map((type) => [type, messages[type] ?? message])) : {};
    const roleIds = await readPingRoles(reply, guildId, body);
    if (roleIds === null || (await refuseFeedSettings(reply, guildId, session, { channelId, roleIds, message }))) {
      return reply;
    }
    for (const typeMessage of Object.values(typeMessages)) {
      if (await refuseFeedSettings(reply, guildId, session, { channelId, roleIds, message: typeMessage })) {
        return reply;
      }
    }
    let added;
    try {
      const options = { store: feeds, guildId, source, channelId, roleIds, message, createdBy: session.userId, fetchOptions: feedFetchOptions, live };
      added = youtube ? await addYoutubeFeeds({ ...options, types, messages: typeMessages }) : [await addFeed({ ...options, kind })];
    } catch (error) {
      if (error instanceof FeedLimit) {
        return reply.code(409).send({ error: "feed-refused", ...planLimitMessage(limitPlanOf(guildId), "feeds") });
      }
      if (error instanceof FeedDuplicate) {
        return reply.code(409).send({ error: "feed-refused", message: error.message });
      }
      if (error instanceof FeedError) {
        return reply.code(400).send({ error: error.reason, message: error.message });
      }
      throw error;
    }
    const [feed] = added;
    await logAction(
      guildId,
      session,
      `**Feed added:** ${feed.name} → <#${channelId}>`,
      added.map((item) => item.url),
    );
    return { feed: feedJson(feed), feeds: added.map(feedJson) };
  });

  // Changes where a feed posts, who it pings and its message. What it
  // follows can't change: remove it and add another.
  app.patch("/api/guilds/:id/feeds/:feedId", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const { guildId, session } = access;
    const id = Number.parseInt(request.params.feedId, 10);
    const feed = Number.isInteger(id) ? feeds.get(id) : undefined;
    if (!feed || feed.guildId !== guildId) {
      return reply.code(404).send({ error: "not-found" });
    }
    const body = request.body ?? {};
    const channelId = body.channelId ?? feed.channelId;
    const roleIds = await readPingRoles(reply, guildId, body, feed.roleIds);
    if (roleIds === null) {
      return reply;
    }
    const message = body.message === undefined ? feed.message : typeof body.message === "string" ? body.message.trim() || null : body.message;
    // Someone who can't ping @everyone may still edit a feed that already does.
    if (await refuseFeedSettings(reply, guildId, session, { channelId, roleIds, message, saved: feed.roleIds })) {
      return reply;
    }
    if (channelId !== feed.channelId && feeds.find(guildId, feed.url, channelId)) {
      return reply.code(409).send({ error: "feed-refused", ...apiMessage("feedExists") });
    }
    const updated = feeds.update(guildId, id, { channelId, roleIds, message });
    const changes = [
      channelId !== feed.channelId ? `Channel: <#${feed.channelId}> → <#${channelId}>` : null,
      !samePingRoles(roleIds, feed.roleIds) ? `Ping: ${describePing(feed.roleIds, guildId)} → ${describePing(roleIds, guildId)}` : null,
      message !== feed.message ? "Message changed" : null,
    ].filter(Boolean);
    await logAction(guildId, session, `**Feed edited:** ${feed.name}`, changes.length ? changes : ["No changes"]);
    return { feed: feedJson(updated) };
  });

  app.delete("/api/guilds/:id/feeds/:feedId", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const id = Number.parseInt(request.params.feedId, 10);
    const feed = Number.isInteger(id) ? feeds.get(id) : undefined;
    if (!feed || feed.guildId !== access.guildId) {
      return reply.code(404).send({ error: "not-found" });
    }
    feeds.delete(access.guildId, id);
    await logAction(access.guildId, access.session, `**Feed removed:** ${feed.name}`, []);
    return { ok: true };
  });
}
