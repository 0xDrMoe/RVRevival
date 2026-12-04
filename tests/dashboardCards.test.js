import { afterEach, describe, expect, it } from "vitest";
import { PlanStore, Plan } from "../src/plans/plans.js";
import { closeDatabase } from "../src/storage/database.js";
import { Setting } from "../src/settings/guildSettings.js";
import { G1, G2, proDashboard } from "./helpers/proDashboard.js";

const PNG = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString("base64")}`;

describe("the dashboard's card styles and backgrounds", () => {
  let dash;
  afterEach(async () => {
    await dash.app.close();
    closeDatabase(dash.db);
  });

  it("keeps backgrounds for Pro servers, and Pro styles for Pro", async () => {
    dash = await proDashboard();
    const cookies = await dash.login();
    const { send } = dash;
    expect((await send(cookies, "GET", `/api/guilds/${G1}/cards`)).json()).toEqual({
      look: { rank: { style: "classic" }, welcome: { style: "classic" } },
      backgrounds: { rank: null, welcome: null },
      pro: false,
    });
    const refused = await send(cookies, "PUT", `/api/guilds/${G1}/cards/rank/background`, { image: PNG });
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ error: "pro-only", key: "api_proOnly" });
    expect((await send(cookies, "PUT", `/api/guilds/${G1}/settings`, { [Setting.CARD_LOOK]: { rank: { style: "monarch" } } })).statusCode).toBe(400);
    expect((await send(cookies, "PUT", `/api/guilds/${G1}/settings`, { [Setting.CARD_LOOK]: { rank: { style: "aurora" } } })).statusCode).toBe(200);

    new PlanStore(dash.db).grant(G1, Plan.PRO);
    const saved = await send(cookies, "PUT", `/api/guilds/${G1}/cards/rank/background`, { image: PNG });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().backgrounds.rank).toEqual(expect.any(Number));
    expect((await send(cookies, "PUT", `/api/guilds/${G1}/cards/rank/background`, { image: "data:image/png;base64,AAAA" })).statusCode).toBe(400);
    expect((await send(cookies, "PUT", `/api/guilds/${G1}/cards/banner/background`, { image: PNG })).statusCode).toBe(404);
    expect((await send(cookies, "PUT", `/api/guilds/${G1}/settings`, { [Setting.CARD_LOOK]: { rank: { style: "monarch" } } })).statusCode).toBe(200);
    // Only servers they manage.
    expect((await send(cookies, "PUT", `/api/guilds/${G2}/cards/rank/background`, { image: PNG })).statusCode).toBe(403);

    const removed = await send(cookies, "DELETE", `/api/guilds/${G1}/cards/rank/background`);
    expect(removed.json().backgrounds.rank).toBeNull();
  });

  it("previews a style as a PNG", async () => {
    dash = await proDashboard();
    const cookies = await dash.login();
    const preview = await dash.send(cookies, "GET", `/api/guilds/${G1}/cards/welcome/preview?style=neon`);
    expect(preview.statusCode, preview.body).toBe(200);
    expect(preview.headers["content-type"]).toBe("image/png");
    expect(preview.rawPayload.subarray(1, 4).toString()).toBe("PNG");
  }, 20_000);
});
