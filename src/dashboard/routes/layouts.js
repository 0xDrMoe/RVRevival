// The dashboard's "my layout" routes: how the person logged in arranged the
// cards of each page (layoutStore.js). A layout belongs to the person, not to a
// server, so these only need a login.
//
//   GET    /api/me/layouts         every page they arranged
//   PUT    /api/me/layouts/:page   keep { layout } for a page
//   DELETE /api/me/layouts/:page   back to the page's own layout
//
// Registered by buildDashboard (../app.js).

import { apiMessage } from "../apiMessages.js";

// Options: layouts (LayoutStore) and requireSession from buildDashboard.
export function registerLayoutRoutes(app, { layouts, requireSession }) {
  app.get("/api/me/layouts", async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) {
      return reply;
    }
    return { layouts: layouts.list(session.userId) };
  });

  app.put("/api/me/layouts/:page", async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) {
      return reply;
    }
    const result = layouts.set(session.userId, request.params.page, request.body?.layout);
    if (result.error) {
      return reply.code(result.error === "too-many" ? 409 : 400).send({ error: result.error, ...apiMessage("layoutNotSaved") });
    }
    return result;
  });

  app.delete("/api/me/layouts/:page", async (request, reply) => {
    const session = requireSession(request, reply);
    if (!session) {
      return reply;
    }
    layouts.delete(session.userId, request.params.page);
    return { ok: true };
  });
}
