// Builds the Rabble support server: roles, categories, channels, permissions,
// Community, Onboarding and the first messages (see tools/supportServerLayout.js).
// Run it on the VPS, where .env has the bot token:
//
//   npm run setup:server -- <server id> --dry-run   (shows what it would do)
//   npm run setup:server -- <server id>
//
// Re-running edits the welcome, rules and FAQ messages Rabble posted before,
// so they follow the layout and DASHBOARD_URL.
// Options: --dry-run, --no-community (skip Community and Onboarding).
// Rabble needs Administrator in that server while this runs. It's safe to run
// again: it never deletes anything and only changes what differs.

import { REST } from "discord.js";
import * as layout from "./supportServerLayout.js";
import { SetupError, setupServer } from "./serverSetup.js";

const args = process.argv.slice(2);
const guildId = args.find((arg) => !arg.startsWith("--"));
const dryRun = args.includes("--dry-run");
const community = !args.includes("--no-community");

if (!process.env.DISCORD_TOKEN) {
  console.error("DISCORD_TOKEN isn't set. Run this from the bot's folder, where .env is.");
  process.exit(1);
}

const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);
const api = {
  get: (path) => rest.get(path),
  post: (path, body) => rest.post(path, { body }),
  patch: (path, body) => rest.patch(path, { body }),
  put: (path, body) => rest.put(path, { body }),
};

try {
  const summary = await setupServer({ api, guildId, layout, community, dryRun, dashboardUrl: process.env.DASHBOARD_URL || undefined });
  console.log(`\nDone: ${summary.created} created, ${summary.updated} changed${dryRun ? " (dry run: nothing was changed)" : ""}.`);
  if (summary.warnings.length) console.log(`${summary.warnings.length} warning(s) above, marked with !`);
  if (!dryRun && summary.supporterRoleId) {
    console.log(`\nAdd these to .env so Rabble gives Pro members their role, then pm2 restart rabble-bot:\nSUPPORT_GUILD_ID=${guildId}\nSUPPORTER_ROLE_ID=${summary.supporterRoleId}`);
  }
} catch (error) {
  console.error(`\n${error instanceof SetupError ? error.message : `Setup stopped: ${error.message}`}`);
  process.exitCode = 1;
}
