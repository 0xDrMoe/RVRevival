// The bot's status under its name in Discord: a line that changes every
// minute, mixing live numbers (servers, members, commands run, uptime) with
// butterfly lines and a few for the time of year.
//
// Only totals for the whole bot are shown, rounded down, the same ones the
// site's landing page shows. Nothing about one server or one person. The text
// is English, like the changelog: a status is the same for everyone.
//
// BOT_STATUS=off in .env turns it off (the bot then shows no status). A custom
// bot never rotates: it isn't Rabble and these aren't its numbers.

// Discord allows 5 status changes in 20 seconds; one a minute is far below it.
export const ROTATE_EVERY_MS = 60_000;
// Discord's limit for a custom status.
export const MAX_STATUS_LENGTH = 128;

const DAY_MS = 24 * 60 * 60 * 1000;

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1, roundingMode: "floor" });

// 950 → "950", 12 480 → "12.4K": rounded down, so a status never claims more.
export function shortNumber(value) {
  return compact.format(Math.floor(value));
}

// Whether the status rotates (BOT_STATUS in .env; on unless it says off).
export function statusRotationOn(env = process.env) {
  return !["off", "false", "0", "no"].includes((env.BOT_STATUS ?? "").trim().toLowerCase());
}

// A number worth showing: a real one, and at least `least`.
const atLeast = (value, least) => Number.isFinite(value) && value >= least;

// Lines built from the bot's numbers. Each returns its text, or null when the
// number is missing or too small to be worth a line.
const STAT_LINES = [
  ({ servers }) => (atLeast(servers, 2) ? `🦋 Fluttering through ${shortNumber(servers)} servers` : null),
  ({ members }) => (atLeast(members, 2) ? `👀 Watching over ${shortNumber(members)} members` : null),
  ({ commandsRun }) => (atLeast(commandsRun, 10) ? `⚡ ${shortNumber(commandsRun)} commands run and counting` : null),
  ({ cases }) => (atLeast(cases, 2) ? `🛡️ ${shortNumber(cases)} moderation cases filed, zero paper cuts` : null),
  ({ tickets }) => (atLeast(tickets, 2) ? `🎫 ${shortNumber(tickets)} tickets opened and looked after` : null),
  ({ uptimePercent }) => (atLeast(uptimePercent, 99) ? `📈 ${uptimePercent}% uptime over the last 30 days` : null),
  ({ ping }) => (atLeast(ping, 1) && ping <= 150 ? `🏓 ${Math.round(ping)} ms ping. Blink and you miss it` : null),
  ({ musicPlayers }) => (atLeast(musicPlayers, 2) ? `🎶 Playing music in ${shortNumber(musicPlayers)} servers right now` : null),
  ({ upSince, now }) => {
    const days = Number.isFinite(upSince) ? Math.floor((now - upSince) / DAY_MS) : 0;
    return days >= 2 ? `☀️ Awake for ${days} days straight` : null;
  },
  ({ servers, members }) => (atLeast(servers, 2) && atLeast(members, 2) ? `🌍 ${shortNumber(members)} members across ${shortNumber(servers)} servers` : null),
  ({ version }) => (version ? `🆕 Running v${version} · /botinfo for what's new` : null),
];

// Lines that need no numbers.
const FUN_LINES = [
  () => "🦋 A rabble is a group of butterflies",
  ({ site }) => (site ? `💜 /help · ${site}` : "💜 /help to get started"),
  () => "🦋 Catching butterflies, not feelings",
  () => "🧹 Sweeping spam under the rug",
  () => "💬 Try /quote on a message worth framing",
  () => "🐛 Was a caterpillar once. Look at me now",
  () => "🌸 Powered by nectar and slash commands",
  () => "🎨 /color to wear your favorite shade",
];

// Lines for a few days of the year (UTC), shown along with the rest.
// 8 November is the day the bot was named Rabble.
export function seasonalLines(date) {
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  if ((month === 12 && day === 31) || (month === 1 && day === 1)) {
    return ["🎆 Happy New Year from the whole rabble"];
  }
  if (month === 12) {
    return ["❄️ Happy holidays from the whole rabble", "🎁 Wrapping presents with tiny wings"];
  }
  if (month === 10 && day === 31) {
    return ["🎃 Boo! Moths are just spooky butterflies"];
  }
  if (month === 11 && day === 8) {
    return ["🎂 It's Rabble's birthday today"];
  }
  return [];
}

// Every line that can be shown for these numbers right now. `stats` has
// servers, members, commandsRun, cases, tickets, uptimePercent, ping,
// musicPlayers, upSince, version and site; any of them may be missing.
export function statusLines(stats = {}, now = Date.now()) {
  const input = { ...stats, now };
  return [...STAT_LINES, ...FUN_LINES]
    .map((line) => line(input))
    .concat(seasonalLines(new Date(now)))
    .filter((text) => typeof text === "string" && text.length > 0 && text.length <= MAX_STATUS_LENGTH);
}

// Fisher-Yates, on a copy.
function shuffled(items, random) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

// Shows one line at a time, each line once before any comes back, in a new
// order every round, with fresh numbers each time.
//
//   read()      the bot's numbers right now (see statusLines)
//   show(text)  puts the text up as the bot's status
//
// Options: everyMs, random and now (tests).
export function createStatusRotation({ read, show, logger, everyMs = ROTATE_EVERY_MS, random = Math.random, now = Date.now }) {
  let timer = null;
  // Lines already shown this round, and the one showing now.
  let seen = new Set();
  let current = null;

  // The next line: one not shown this round, and never the same twice in a row.
  function pick(lines) {
    let fresh = lines.filter((text) => !seen.has(text));
    if (fresh.length === 0) {
      seen = new Set();
      fresh = lines.length > 1 ? lines.filter((text) => text !== current) : lines;
    }
    return shuffled(fresh, random)[0] ?? null;
  }

  // Shows the next line. Returns it, or null when nothing could be shown.
  function next() {
    try {
      const text = pick(statusLines(read(), now()));
      if (text === null) {
        return null;
      }
      show(text);
      seen.add(text);
      current = text;
      return text;
    } catch (error) {
      // Not connected for a moment, or a number couldn't be read: the next turn tries again.
      logger?.warn("Couldn't change the bot's status", { error });
      return null;
    }
  }

  return {
    next,

    get current() {
      return current;
    },

    // Shows a line now and a new one every `everyMs`. Starting twice restarts it.
    start() {
      this.stop();
      next();
      timer = setInterval(next, everyMs);
      timer.unref?.();
    },

    stop() {
      clearInterval(timer);
      timer = null;
    },
  };
}
