// Runs every custom bot (Pro): one bot process (src/index.js with
// CUSTOM_BOT_GUILD_ID) per enabled custom bot whose server has Pro. Started
// as its own pm2 app (`npm run custom`, pm2 name rabble-custom) next to rabble-bot.
//
// Every RECHECK_MS it starts bots that were added or turned on, and stops
// bots that were removed, turned off, or whose server no longer has Pro. A
// bot that crashes is started again after a growing pause (up to 10 minutes);
// a bad token stops it until the owner saves a new one.

import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PlanStore, Plan } from "../plans/plans.js";
import { closeDatabase, DEFAULT_DATABASE_FILE, openDatabase } from "../storage/database.js";
import { logger } from "../utils/logger.js";
import { CustomBotStore } from "./customBotStore.js";
import { parseVaultKey } from "./vault.js";

export const RECHECK_MS = 60 * 1000;
const BOT_ENTRY = fileURLToPath(new URL("../index.js", import.meta.url));
const MIN_RESTART_MS = 15 * 1000;
const MAX_RESTART_MS = 10 * 60 * 1000;
// A reason the bot wrote itself that's worth keeping over "stopped".
const TOKEN_REFUSED = /token/i;

// Which custom bots should run now: enabled, and their server may run one
// (`allowed(guildId, bot)`: custom branding, or a bot kept from when it came
// with Pro). A function that answers with a plan still works: Pro runs it.
export function wantedBots(store, allowed, limit = Infinity) {
  const runs = (bot) => {
    const answer = allowed(bot.guildId, bot);
    return answer === true || answer === Plan.PRO;
  };
  return store
    .all()
    .filter((bot) => bot.enabled && runs(bot))
    .slice(0, limit);
}

// `spawn(guildId)` → a child process (tests pass a stand-in).
export function createRunner({ store, planOf, spawn, log = logger, limit = Infinity, now = Date.now }) {
  const running = new Map();
  // guildId → { failures, retryAt }
  const backoff = new Map();

  function start(bot) {
    const child = spawn(bot.guildId);
    const startedAt = now();
    running.set(bot.guildId, child);
    log.info("Custom bot started", { guildId: bot.guildId, bot: bot.name });
    child.once("exit", (code, signal) => {
      running.delete(bot.guildId);
      if (child.stopping) {
        return;
      }
      // A bot that ran a good while starts its count again.
      const before = now() - startedAt > MAX_RESTART_MS ? 0 : (backoff.get(bot.guildId)?.failures ?? 0);
      const failures = before + 1;
      const wait = Math.min(MAX_RESTART_MS, MIN_RESTART_MS * 2 ** (failures - 1));
      backoff.set(bot.guildId, { failures, retryAt: now() + wait, tokenAt: bot.updatedAt });
      const reason = `Stopped (${signal ?? `exit code ${code}`}); trying again in ${Math.round(wait / 1000)} s.`;
      log.warn("Custom bot stopped", { guildId: bot.guildId, code, signal, retryInMs: wait });
      try {
        // Keep a more useful reason the bot wrote itself.
        const saved = store.get(bot.guildId);
        store.stopped(bot.guildId, saved?.lastError && TOKEN_REFUSED.test(saved.lastError) ? saved.lastError : reason);
      } catch {
        // The row may be gone (removed on the dashboard).
      }
    });
  }

  function stop(guildId) {
    const child = running.get(guildId);
    if (child) {
      child.stopping = true;
      child.kill("SIGTERM");
      running.delete(guildId);
      log.info("Custom bot stopped on purpose", { guildId });
    }
  }

  function check() {
    let wanted;
    try {
      wanted = wantedBots(store, planOf, limit);
    } catch (error) {
      log.error("Couldn't read the custom bots", { error });
      return;
    }
    const ids = new Set(wanted.map((bot) => bot.guildId));
    for (const guildId of [...running.keys()]) {
      if (!ids.has(guildId)) {
        stop(guildId);
        try {
          store.stopped(guildId);
        } catch {
          // Removed already.
        }
      }
    }
    for (const bot of wanted) {
      const wait = backoff.get(bot.guildId);
      // Waiting after a crash, unless a new token was saved since.
      if (running.has(bot.guildId) || (wait && wait.retryAt > now() && bot.updatedAt === wait.tokenAt)) {
        continue;
      }
      start(bot);
    }
  }

  return {
    check,
    running: () => new Set(running.keys()),
    stopAll() {
      for (const guildId of [...running.keys()]) {
        stop(guildId);
      }
    },
  };
}

async function main() {
  const key = parseVaultKey(process.env.CUSTOM_BOT_KEY);
  if (!key) {
    logger.error("CUSTOM_BOT_KEY isn't set, so custom bots can't run. Make one with: openssl rand -hex 32");
    process.exit(1);
  }
  const db = openDatabase(DEFAULT_DATABASE_FILE);
  const store = new CustomBotStore(db, { key });
  const plans = new PlanStore(db);
  const limit = Number.parseInt(process.env.CUSTOM_BOTS_MAX ?? "", 10) || 25;
  const runner = createRunner({
    store,
    planOf: (guildId, bot) => plans.branding(guildId) || (bot?.kept === true && plans.plan(guildId) === Plan.PRO),
    limit,
    spawn: (guildId) => fork(BOT_ENTRY, [], { env: { ...process.env, CUSTOM_BOT_GUILD_ID: guildId }, stdio: "inherit" }),
  });
  runner.check();
  const timer = setInterval(runner.check, RECHECK_MS);
  logger.info("Custom bot runner started", { bots: runner.running().size, limit });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => {
      clearInterval(timer);
      runner.stopAll();
      closeDatabase(db);
      // Give the bots a moment to say goodbye to Discord.
      setTimeout(() => process.exit(0), 3_000).unref();
    });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    logger.error("The custom bot runner couldn't start", { error });
    process.exit(1);
  });
}
