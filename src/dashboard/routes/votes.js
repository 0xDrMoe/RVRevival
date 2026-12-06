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
// A vote is saved (stats/votes.js) and thanked with a badge on the voter's
// rank card. Nothing is sent to the voter.

import { verifyStripeSignature } from "../../plans/stripe.js";
import { readTopggEvent } from "../../stats/votes.js";

export const TOPGG_HOOK_PATH = "/hooks/topgg";
// A vote is well under 2 KB; anything far bigger isn't from top.gg.
const BODY_LIMIT = 32 * 1024;

// Options: config (clientId, topggWebhookSecret), votes (VoteStore), logger
export function registerVoteRoutes(app, { config, votes, logger }) {
  const secret = config.topggWebhookSecret ?? null;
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
