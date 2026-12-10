// The page's scripts are made smaller once, when the dashboard starts.
import { describe, expect, it, vi } from "vitest";
import { scriptMinifier } from "../src/dashboard/minify.js";
import { compressedAsset } from "../src/dashboard/staticAssets.js";

const fakeReply = () => {
  const reply = { headers: {}, type: (value) => ((reply.headers["content-type"] = value), reply), header: (name, value) => ((reply.headers[name.toLowerCase()] = value), reply), send: (body) => ((reply.body = body), reply) };
  return reply;
};
const SOURCE = `// A comment that goes.
import { helper } from "./ui.js?v=abc123abc123";

export function greet(personName) {
  const greeting = "Hello, " + personName;
  return helper(greeting);
}
`;

describe("shrinking the page's scripts", () => {
  it("keeps each file a module with the same imports and exports", async () => {
    const minify = scriptMinifier();
    const small = await minify(SOURCE, "/greet.js");
    expect(small.length).toBeLessThan(SOURCE.length);
    expect(small).toContain('"./ui.js?v=abc123abc123"');
    expect(small).toMatch(/export\s*\{[^}]*\bas greet\b|export function greet/);
    expect(small).not.toContain("A comment that goes");
  });

  it("sends a file as written when esbuild is missing or refuses it", async () => {
    const logger = { warn: vi.fn() };
    const missing = scriptMinifier({ logger, load: async () => Promise.reject(new Error("Cannot find package 'esbuild'")) });
    expect(await missing(SOURCE)).toBe(SOURCE);
    expect(await missing(SOURCE)).toBe(SOURCE);
    // Said once, not for every file.
    expect(logger.warn).toHaveBeenCalledTimes(1);
    const broken = scriptMinifier({ logger });
    expect(await broken("export const = ;", "/broken.js")).toBe("export const = ;");
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });

  it("serves the smaller text once it's ready, and the original if shrinking fails", async () => {
    const asset = compressedAsset(SOURCE, "text/javascript; charset=utf-8", { prepare: scriptMinifier() });
    const reply = await asset.send({ headers: {} }, fakeReply());
    expect(reply.body.length).toBeLessThan(Buffer.byteLength(SOURCE));
    expect(reply.body.toString("utf8")).toContain("./ui.js?v=abc123abc123");

    const failing = compressedAsset(SOURCE, "text/javascript; charset=utf-8", { prepare: async () => Promise.reject(new Error("no")) });
    expect((await failing.send({ headers: {} }, fakeReply())).body.toString("utf8")).toBe(SOURCE);
    const empty = compressedAsset(SOURCE, "text/javascript; charset=utf-8", { prepare: async () => "" });
    expect((await empty.send({ headers: {} }, fakeReply())).body.toString("utf8")).toBe(SOURCE);
  });
});
