// Votes from a bot list.
//
//   POST /hooks/topgg   top.gg's webhook (signed, no login)
//
// top.gg sends "vote.create" when someone votes for the bot and
// "webhook.test" from its dashboard's test button. Each request is signed:
// the x-topgg-signature header is "t=<time>,v1=<hex>", where v1 is
// HMAC-SHA256 of "<time>.<body>" with the webhook's secret
// (TOPGG_WEBHOOK_SECRET). That is the same scheme Stripe uses, so the same
// check reads it. Without the secret the address is a 404.
//
//
//   POST /hooks/dbl     discordbotlist.com's upvote webhook (secret, no login)
//
// discordbotlist.com sends the voter ({ id, username, avatar, admin }) each
// time someone votes. It doesn't sign the request: it sends the listing's
// "Webhook Secret" back in the Authorization header, which must equal
// DBL_WEBHOOK_SECRET. Without the secret the address is a 404. Its votes
// carry no ID, so one person's second vote within 11 hours is taken as the
// first one again (the list allows a vote every 12).
//
// A vote is saved (stats/votes.js) and thanked with a badge on the voter's
// rank card. Nothing is sent to the voter.

import { createHash, timingSafeEqual } from "node:crypto";
import { verifyStripeSignature } from "../../plans/stripe.js";
import { DBL_SAME_VOTE_MS, DBL_VOTE_ID, readDblVote, readTopggEvent } from "../../stats/votes.js";

export const TOPGG_HOOK_PATH = "/hooks/topgg";
export const DBL_HOOK_PATH = "/hooks/dbl";
// Compared as hashes: the same time whatever the guess, and its length too.
const digest = (value) => createHash("sha256").update(value).digest();
const sameSecret = (given, secret) => typeof given === "string" && timingSafeEqual(digest(given), digest(secret));
// A vote is well under 2 KB; anything far bigger isn't from top.gg.
const BODY_LIMIT = 32 * 1024;

// Options: config (clientId, topggWebhookSecret, dblWebhookSecret), votes (VoteStore), logger
export function registerVoteRoutes(app, { config, votes, logger }) {
  const secret = config.topggWebhookSecret ?? null;
  const dblSecret = config.dblWebhookSecret ?? null;
  // The secret is checked before the body is read; fewer tries a minute than
  // top.gg's, as each one is a guess at the secret itself.
  const checkDblSecret = async (request, reply) => {
    if (!dblSecret) {
      return reply.code(404).send({ error: "not-found" });
    }
    if (!sameSecret(request.headers.authorization, dblSecret)) {
      logger.warn("Refused a bot list webhook with a bad secret", { list: "discordbotlist.com" });
      return reply.code(401).send({ error: "bad-secret" });
    }
  };
  app.post(DBL_HOOK_PATH, { bodyLimit: BODY_LIMIT, onRequest: checkDblSecret, config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (request) => {
    const read = readDblVote(request.body);
    // Who voted stays out of the log: only that a vote came.
    if (read && votes.record({ userId: read.userId, voteId: DBL_VOTE_ID, sameWithin: DBL_SAME_VOTE_MS })) {
      logger.info("A vote for the bot was counted", { list: "discordbotlist.com" });
    }
    // A body this bot can't read is accepted too, so it isn't retried.
    return { received: true };
  });
  // top.gg signs the exact bytes it sent, so this route keeps the body raw.
  app.register(async (hooks) => {
    hooks.addContentTypeParser("application/json", { parseAs: "buffer", bodyLimit: BODY_LIMIT }, (_request, body, done) => done(null, body));
    hooks.post(TOPGG_HOOK_PATH, { bodyLimit: BODY_LIMIT, config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (request, reply) => {
      if (!secret) {
        return reply.code(404).send({ error: "not-found" });
      }
      const raw = Buffer.isBuffer(request.body) ? request.body : null;
      if (!raw || !verifyStripeSignature(request.headers["x-topgg-signature"], raw, secret)) {
        logger.warn("Refused a bot list webhook with a bad signature", { list: "top.gg" });
        return reply.code(401).send({ error: "bad-signature" });
      }
      let event;
      try {
        event = JSON.parse(raw.toString("utf8"));
      } catch {
        return reply.code(400).send({ error: "bad-json" });
      }
      const read = readTopggEvent(event, { clientId: config.clientId });
      if (read?.kind === "test") {
        logger.info("A bot list's test webhook arrived: votes will be counted", { list: "top.gg" });
      } else if (read?.kind === "vote") {
        // Who voted stays out of the log: only that a vote came.
        if (votes.record({ userId: read.userId, voteId: read.voteId, at: read.at ?? undefined })) {
          logger.info("A vote for the bot was counted", { list: "top.gg", weight: read.weight });
        }
      }
      // Anything else (an event this bot doesn't use) is accepted so it isn't retried.
      return { received: true };
    });
  });
}
