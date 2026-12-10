// The Welcome page's "Top inviters" list (GET /api/guilds/:id/invites/top).
import { afterEach, describe, expect, it } from "vitest";
import { GrowthStore } from "../src/members/growthStore.js";
import { G1, G2, proDashboard } from "./helpers/proDashboard.js";

const A = "700000000000000001";
const B = "700000000000000002";
const member = (n) => `7100000000000000${String(n).padStart(2, "0")}`;

describe("the top inviters list", () => {
  let app;
  afterEach(async () => {
    await app?.close();
  });

  it("ranks inviters by people still here, for those who manage the server", async () => {
    let db;
    let login;
    ({ app, db, login } = await proDashboard());
    const joins = new GrowthStore(db);
    joins.recordJoin(G1, member(1), { inviterId: A });
    joins.recordJoin(G1, member(2), { inviterId: A });
    joins.recordJoin(G1, member(3), { inviterId: A });
    joins.recordLeave(G1, member(2));
    joins.recordLeave(G1, member(3));
    joins.recordJoin(G1, member(4), { inviterId: B });
    joins.recordJoin(G1, member(5), { inviterId: B });
    // Joins with no known inviter, and other servers, are not on the list.
    joins.recordJoin(G1, member(6));
    joins.recordJoin(G2, member(7), { inviterId: A });
    const cookies = await login();
    const response = await app.inject({ method: "GET", url: `/api/guilds/${G1}/invites/top`, cookies });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.tracking).toBe(false);
    expect(body.inviters.map(({ userId, here, left, total }) => ({ userId, here, left, total }))).toEqual([
      { userId: B, here: 2, left: 0, total: 2 },
      { userId: A, here: 1, left: 2, total: 3 },
    ]);
    // Names not known yet are left for the page to ask /people about.
    for (const inviter of body.inviters) {
      expect(inviter.name === null).toBe(body.unnamed.includes(inviter.userId));
    }
    expect((await app.inject({ method: "GET", url: `/api/guilds/${G2}/invites/top`, cookies })).statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: `/api/guilds/${G1}/invites/top` })).statusCode).toBe(401);
  });

  it("is empty before anyone was invited", async () => {
    let login;
    ({ app, login } = await proDashboard());
    const body = (await app.inject({ method: "GET", url: `/api/guilds/${G1}/invites/top`, cookies: await login() })).json();
    expect(body).toEqual({ tracking: false, inviters: [], unnamed: [] });
  });
});
