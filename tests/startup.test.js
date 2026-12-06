import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Starts the real bot (src/index.js) with a made-up token in an empty folder.
// It can't log in, so it stops at Discord's door; what matters is that all the
// wiring before that runs without a code error (a variable used before it's
// set, a missing import, a bad migration).
const INDEX = fileURLToPath(new URL("../src/index.js", import.meta.url));
const TOKEN = ["A".repeat(24), "b".repeat(6), "c".repeat(27)].join(".");

function runBot(cwd, forMs) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [INDEX], {
      cwd,
      env: { PATH: process.env.PATH, HOME: cwd, DISCORD_TOKEN: TOKEN, DISCORD_CLIENT_ID: "100000000000000001", HTTPS_PROXY: "http://127.0.0.1:9", HTTP_PROXY: "http://127.0.0.1:9" },
    });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    const timer = setTimeout(() => child.kill("SIGKILL"), forMs);
    child.on("close", () => {
      clearTimeout(timer);
      resolve(output);
    });
  });
}

describe("starting the bot", () => {
  it("wires everything up without a code error before logging in", async () => {
    const folder = await mkdtemp(join(tmpdir(), "rabble-startup-"));
    try {
      const output = await runBot(folder, 20_000);
      expect(output).not.toMatch(/ReferenceError|SyntaxError|ERR_MODULE_NOT_FOUND|before initialization|is not defined|is not a function|Cannot read properties|SQLITE_ERROR|no such (table|column)/);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }, 40_000);
});
