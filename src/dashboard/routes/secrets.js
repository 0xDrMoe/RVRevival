// The "my secrets" routes: which of the site's secrets (easter eggs,
// public/fun.js) the person logged in has found (secretStore.js). They belong
// to the person's Discord account, not to a server or a browser.
//
//   GET  /api/me/secrets   { userId, secrets }; a visitor gets { userId: null, secrets: [] }
//   POST /api/me/secrets   note { secrets: [id] } as found; answers like GET
//
// Registered by buildDashboard (../app.js).

import { SECRETS } from "../public/fun.js";

// A person can find each secret once, and a few may wait in a browser.
const limit = { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } };

// Options: secrets (SecretStore), requireSession and currentSession (the
// session of a request, or undefined) from buildDashboard.
export function registerSecretRoutes(app, { secrets, requireSession, currentSession }) {
  // Every public page asks this on each visit, so a visitor gets a plain 200
  // instead of a 401, which browsers log as an error.
  app.get("/api/me/secrets", limit, async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const session = currentSession(request);
    return session ? { userId: session.userId, secrets: secrets.list(session.userId) } : { userId: null, secrets: [] };
  });

  app.post("/api/me/secrets", limit, async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) {
      return reply;
    }
    const ids = request.body?.secrets;
    if (!Array.isArray(ids) || ids.length > SECRETS.length || ids.some((id) => typeof id !== "string")) {
      return reply.code(400).send({ error: "bad-secrets" });
    }
    reply.header("Cache-Control", "no-store");
    return { userId: session.userId, secrets: secrets.add(session.userId, ids) };
  });
}
