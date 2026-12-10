// Starts the web dashboard (npm run dashboard). It runs next to the bot as its
// own process and shares data/bot.db with it. It only listens on this machine;
// Caddy (or nginx) puts it on the internet with HTTPS. See README > Dashboard.

import { ConfigError, loadDashboardConfig } from "../config.js";
import { CaseStore } from "../moderation/caseStore.js";
import { GuildSettings } from "../settings/guildSettings.js";
import { moveAutomodEscalation } from "../moderation/warnStepsMigration.js";
import { closeDatabase, DEFAULT_DATABASE_FILE, openDatabase } from "../storage/database.js";
import { createErrorAlerts, createErrorTracker, errorWebhookUrl, ErrorGroupStore } from "../logs/errorGroups.js";
import { logger, onProblem, redact, registerSecret } from "../utils/logger.js";
import { liveSecrets } from "../feeds/liveApis.js";
import { buildDashboard } from "./app.js";
import { createDiscordApi } from "./discordApi.js";

// How long a crash may spend saving error counts and telling the developers,
// and how long a normal shutdown may take, before the process ends anyway.
const CRASH_GRACE_MS = 3000;
const SHUTDOWN_GRACE_MS = 8000;

async function start() {
  const config = loadDashboardConfig();
  registerSecret(config.token);
  registerSecret(config.clientSecret);
  registerSecret(config.sessionSecret);
  for (const secret of liveSecrets(config.live)) {
    registerSecret(secret);
  }

  const db = openDatabase(DEFAULT_DATABASE_FILE);
  // Imports data/settings.json if the bot hasn't yet (see GuildSettings.load).
  const guildSettings = await GuildSettings.load(db);
  // Automod's old warning escalation now lives in the warning steps.
  await moveAutomodEscalation(guildSettings, logger);
  const store = new CaseStore(db);
  const discord = createDiscordApi({ config });
  // MINIFY_SCRIPTS=off sends the page's scripts as written (for debugging in the browser).
  const minifyScripts = !/^(off|false|0|no)$/i.test(process.env.MINIFY_SCRIPTS?.trim() ?? "");
  const app = await buildDashboard({ config, db, discord, guildSettings, store, logger, minifyScripts });

  // The dashboard's errors counted per message for the Developer page, and a
  // note to ERROR_WEBHOOK_URL for new ones and crashes (logs/errorGroups.js).
  let errorAlerts = null;
  try {
    const webhook = errorWebhookUrl();
    if (webhook) {
      registerSecret(webhook);
      errorAlerts = createErrorAlerts({ url: webhook });
    }
  } catch (error) {
    logger.warn(error.message);
  }
  const errorTracker = createErrorTracker({ store: new ErrorGroupStore(db), source: "dashboard", alert: (text) => errorAlerts?.send(text) });
  onProblem(errorTracker.record);
  errorTracker.start();
  const crashed = (what) => (error) => {
    logger.error(what, { error });
    const exit = () => process.exit(1);
    setTimeout(exit, CRASH_GRACE_MS).unref();
    errorTracker.flush();
    Promise.resolve(errorAlerts?.send(`The dashboard crashed and is restarting: ${redact(String(error?.message ?? error)).slice(0, 300)}`))
      .catch(() => {})
      .finally(exit);
  };
  process.on("uncaughtException", crashed("Unexpected crash, shutting down"));
  process.on("unhandledRejection", (error) => logger.error("Unhandled promise rejection", { error }));

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, async () => {
      logger.info("Dashboard shutting down");
      // Requests in flight get to finish; one that hangs doesn't hold the restart.
      setTimeout(() => process.exit(0), SHUTDOWN_GRACE_MS).unref();
      await app.close().catch(() => {});
      errorTracker.stop();
      closeDatabase(db);
      process.exit(0);
    });
  }

  await app.listen({ host: "127.0.0.1", port: config.port });
  logger.info("Dashboard is running", { url: config.url, listening: `http://127.0.0.1:${config.port}` });
}

start().catch((error) => {
  if (error instanceof ConfigError) {
    logger.error(error.message);
  } else {
    logger.error("The dashboard couldn't start", { error });
  }
  process.exit(1);
});
