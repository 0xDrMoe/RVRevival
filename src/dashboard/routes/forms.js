// The dashboard's Form feeds routes, and the address form scripts send
// responses to (forms/).
//
//   /api/guilds/:id/forms...   managing a server's form feeds (Manage Server)
//   POST /hooks/forms/:formId  a response from the form's script, which proves
//                              itself with "Authorization: Bearer <secret>"
//
// Responses are posted straight to Discord and never stored; the feed only
// keeps a count, when the last one came in and the last problem.
//
// Registered by buildDashboard (../app.js).

import { createHash, timingSafeEqual } from "node:crypto";
import { appsScript, formHookUrl } from "../../forms/appsScript.js";
import { MAX_FORM_NAME_LENGTH } from "../../forms/formFeedStore.js";
import { hasFeature, limitOf, limitPlanOf, planOf } from "../../plans/plans.js";
import { ProFeature } from "../public/proFeatures.js";
import { buildFormPost, FORM_BODY_LIMIT, parseSubmission, sampleSubmission } from "../../forms/formPost.js";
import { describePing, inServerOrder, MAX_PING_ROLES, requestedPingRoles, samePingRoles } from "../../utils/pingRoles.js";
import { createRateLimiter } from "../../utils/rateLimits.js";
import { apiMessage, planLimitMessage } from "../apiMessages.js";

export const FORM_HOOK_PREFIX = "/hooks/forms/";
// Per feed: a burst of responses is fine, a flood isn't.
export const FORM_POSTS_PER_MINUTE = 20;
export const FORM_POSTS_PER_DAY = 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
// What the form's script is told (it shows under Executions in Apps Script).
// English only: these never reach the dashboard page.
const HOOK_ANSWERS = {
  notFound: "No form feed with that address and secret. Copy the script from the Form feeds page again.",
  tooMany: "Too many responses for this form feed right now. Try again later.",
};

// Same length and contents, in constant time (hashing evens out the lengths).
const sameSecret = (a, b) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

const bearer = (header) => (typeof header === "string" && header.startsWith("Bearer ") ? header.slice(7).trim() : "");

// What went wrong posting, in words for the Form feeds page.
function postProblem(error) {
  if (error?.status === 403) {
    return "Rabble can't post in the channel: give it View Channel, Send Messages, Embed Links and Attach Files there.";
  }
  if (error?.status === 404) {
    return "The channel is gone. Pick another one.";
  }
  return "Discord refused the post. Try again in a minute.";
}

// Options: discord, formFeeds (FormFeedStore), baseUrl (the dashboard's own
// address), and from buildDashboard requireGuild, logAction, POSTABLE (the
// channel types a message can go to), discordRefused (reply, error),
// testLimiter (the Test buttons' limits) and logger.
export function registerFormRoutes(app, { discord, formFeeds, baseUrl, requireGuild, logAction, POSTABLE, discordRefused, testLimiter, logger }) {
  const perMinute = createRateLimiter({ limit: FORM_POSTS_PER_MINUTE, windowMs: 60_000 });
  const perDay = createRateLimiter({ limit: FORM_POSTS_PER_DAY, windowMs: DAY_MS });

  // The secret and script only go to people who manage the server, never to
  // a developer looking at it read-only.
  const formJson = (feed, { devView = false } = {}) => ({
    id: feed.id,
    name: feed.name,
    channelId: feed.channelId,
    roleIds: feed.roleIds,
    // The first role, for pages made before lists.
    roleId: feed.roleIds[0] ?? null,
    color: feed.color,
    showEmail: feed.showEmail,
    formTitle: feed.formTitle,
    posts: feed.posts,
    lastPostAt: feed.lastPostAt,
    lastError: feed.lastError,
    createdAt: feed.createdAt,
    url: formHookUrl(baseUrl, feed.id),
    secret: devView ? null : feed.secret,
    script: devView ? null : appsScript({ baseUrl, feed }),
  });

  // Checks a feed's settings from the page. Returns them tidied up, or sends
  // a 400 and returns null. Roles come as `roleIds` (or one `roleId`); left
  // out, `current`'s stay.
  async function readSettings(reply, guildId, body, current = null) {
    const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
    if (!name || name.length > MAX_FORM_NAME_LENGTH) {
      reply.code(400).send({ error: "bad-name", ...apiMessage("formName", { max: MAX_FORM_NAME_LENGTH }) });
      return null;
    }
    const [guild, channels] = await Promise.all([discord.guild(guildId), discord.channels(guildId)]);
    const channelId = body.channelId;
    if (typeof channelId !== "string" || !channels.some((channel) => channel.id === channelId && POSTABLE.has(channel.type))) {
      reply.code(400).send({ error: "bad-channel", ...apiMessage("pickTextChannel") });
      return null;
    }
    const requested = requestedPingRoles(body);
    if (requested === null) {
      reply.code(400).send({ error: "bad-role", ...apiMessage("pickRoles", { max: MAX_PING_ROLES }) });
      return null;
    }
    const kept = requested === undefined;
    const roleIds = kept ? (current?.roleIds ?? []) : inServerOrder(requested, guild.roles);
    // Never @everyone (the role with the server's ID): anyone can fill a form.
    // Roles already saved may stay even if they've been deleted since.
    const allowed = (id) => id !== guildId && (guild.roles.some((role) => role.id === id) || (current?.roleIds ?? []).includes(id));
    if (!kept && !roleIds.every(allowed)) {
      reply.code(400).send({ error: "bad-role", ...apiMessage("pickRole") });
      return null;
    }
    const color = body.color ?? null;
    if (color !== null && !(Number.isInteger(color) && color >= 0 && color <= 0xffffff)) {
      reply.code(400).send({ error: "bad-color", ...apiMessage("formColor") });
      return null;
    }
    return { name, channelId, roleIds, color, showEmail: body.showEmail === true };
  }

  const feedOf = (guildId, param) => {
    const id = Number.parseInt(param, 10);
    const feed = Number.isSafeInteger(id) ? formFeeds.get(id) : undefined;
    return feed?.guildId === guildId ? feed : undefined;
  };

  const describe = (guildId, settings) =>
    [`Channel: <#${settings.channelId}>`, `Ping: ${describePing(settings.roleIds, guildId)}`, `Email shown: ${settings.showEmail ? "yes" : "no"}`];

  app.get("/api/guilds/:id/forms", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    return { forms: formFeeds.list(access.guildId).map((feed) => formJson(feed, access)), max: limitOf(access.guildId, "formFeeds") };
  });

  app.post("/api/guilds/:id/forms", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const { guildId, session } = access;
    const settings = await readSettings(reply, guildId, request.body ?? {});
    if (!settings) {
      return reply;
    }
    if (!hasFeature(guildId, ProFeature.FORM_FEEDS)) {
      return reply.code(403).send({ error: "pro-feature", ...apiMessage("proFeature") });
    }
    if (formFeeds.count(guildId) >= limitOf(guildId, "formFeeds")) {
      return reply.code(409).send({ error: "forms-full", ...planLimitMessage(limitPlanOf(guildId), "formFeeds") });
    }
    const feed = formFeeds.add({ guildId, ...settings, createdBy: session.userId });
    await logAction(guildId, session, `**Form feed added:** ${feed.name}`, describe(guildId, settings));
    return { form: formJson(feed) };
  });

  app.patch("/api/guilds/:id/forms/:formId", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const { guildId, session } = access;
    const feed = feedOf(guildId, request.params.formId);
    if (!feed) {
      return reply.code(404).send({ error: "not-found" });
    }
    const saved = { name: feed.name, channelId: feed.channelId, color: feed.color, showEmail: feed.showEmail };
    const settings = await readSettings(reply, guildId, { ...saved, ...(request.body ?? {}) }, feed);
    if (!settings) {
      return reply;
    }
    const updated = formFeeds.update(guildId, feed.id, settings);
    const changes = [
      settings.name !== feed.name ? `Name: ${feed.name} → ${settings.name}` : null,
      settings.channelId !== feed.channelId ? `Channel: <#${feed.channelId}> → <#${settings.channelId}>` : null,
      !samePingRoles(settings.roleIds, feed.roleIds) ? `Ping: ${describePing(feed.roleIds, guildId)} → ${describePing(settings.roleIds, guildId)}` : null,
      settings.color !== feed.color ? "Colour changed" : null,
      settings.showEmail !== feed.showEmail ? `Email shown: ${settings.showEmail ? "yes" : "no"}` : null,
    ].filter(Boolean);
    await logAction(guildId, session, `**Form feed edited:** ${updated.name}`, changes.length ? changes : ["No changes"]);
    return { form: formJson(updated) };
  });

  app.delete("/api/guilds/:id/forms/:formId", async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const feed = feedOf(access.guildId, request.params.formId);
    if (!feed) {
      return reply.code(404).send({ error: "not-found" });
    }
    formFeeds.delete(access.guildId, feed.id);
    await logAction(access.guildId, access.session, `**Form feed removed:** ${feed.name}`, []);
    return { ok: true };
  });

  // A new secret: the form's script stops working until the new one is pasted in.
  app.post("/api/guilds/:id/forms/:formId/secret", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const feed = feedOf(access.guildId, request.params.formId);
    if (!feed) {
      return reply.code(404).send({ error: "not-found" });
    }
    const updated = formFeeds.replaceSecret(access.guildId, feed.id);
    await logAction(access.guildId, access.session, `**Form feed secret replaced:** ${feed.name}`, ["The old script stops working until the new one is pasted in."]);
    return { form: formJson(updated) };
  });

  // Posts a made-up response, so the channel, colour and look can be checked.
  app.post("/api/guilds/:id/forms/:formId/test", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request, reply) => {
    const access = await requireGuild(request, reply, { manage: true });
    if (!access) {
      return reply;
    }
    const { guildId, session } = access;
    const feed = feedOf(guildId, request.params.formId);
    if (!feed) {
      return reply.code(404).send({ error: "not-found" });
    }
    const waitMs = testLimiter.take(guildId, session.userId);
    if (waitMs > 0) {
      return reply.code(429).send({ error: "test-cooldown", retryAfterMs: waitMs });
    }
    const { payload, files, allowedRoles } = buildFormPost(feed, sampleSubmission(feed), { number: feed.posts + 1, test: true });
    try {
      await discord.postMessage(feed.channelId, payload, files, { pingRoles: allowedRoles });
    } catch (error) {
      return discordRefused(reply, error);
    }
    return { ok: true };
  });

  // A response from the form's script. Unknown feeds and wrong secrets get the
  // same 404, so feed numbers can't be probed.
  app.post(
    `${FORM_HOOK_PREFIX}:formId`,
    { bodyLimit: FORM_BODY_LIMIT, config: { rateLimit: { max: 60, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const id = Number.parseInt(request.params.formId, 10);
      const feed = Number.isSafeInteger(id) && String(id) === request.params.formId ? formFeeds.get(id) : undefined;
      const secret = bearer(request.headers.authorization);
      if (!feed || !secret || !sameSecret(secret, feed.secret)) {
        return reply.code(404).send({ error: "not-found", message: HOOK_ANSWERS.notFound });
      }
      const { submission, error } = parseSubmission(request.body);
      if (error) {
        return reply.code(400).send({ error: "bad-response", message: error });
      }
      const key = String(feed.id);
      if (perMinute.waitTime(key) > 0 || perDay.waitTime(key) > 0) {
        return reply.code(429).send({ error: "too-many", message: HOOK_ANSWERS.tooMany });
      }
      perMinute.take(key);
      perDay.take(key);

      const number = feed.posts + 1;
      const { payload, files, allowedRoles } = buildFormPost(feed, submission, { number });
      try {
        await discord.postMessage(feed.channelId, payload, files, { pingRoles: allowedRoles });
      } catch (postError) {
        const problem = postProblem(postError);
        formFeeds.failed(feed.id, problem);
        if (![403, 404].includes(postError?.status)) {
          logger.warn("A form response couldn't be posted", { feedId: feed.id, guildId: feed.guildId, error: postError });
        }
        return reply.code(502).send({ error: "not-posted", message: problem });
      }
      formFeeds.posted(feed.id, { formTitle: submission.title });
      return { ok: true, number };
    },
  );
}
