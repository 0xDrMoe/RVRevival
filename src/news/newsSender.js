// Sends Rabble news (newsStore.js) by DM, only to people who turned it on
// for their account (members/accountPrefs.js).
//
// Every minute the bot looks for a post the developers queued on the
// dashboard and sends it to each person in turn, slowly (one DM per
// NEWS_PACE_MS): Discord watches bots that DM many people quickly. Someone
// whose DMs are closed, or whom the bot can't reach, is counted as not
// reached and skipped. Each DM carries a button that turns the news off.
//
// Who asked is checked again per person at the moment of sending, so turning
// it off takes effect at once, even part-way through a post.
//
// Only the main bot runs this: news is about Rabble, not one server's custom bot.

import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from "discord.js";
import { BRAND_COLOR } from "../guilds/guildJoin.js";
import { translate } from "../i18n/i18n.js";
import { sendDm } from "../utils/dms.js";
import { newsButton } from "./newsButtons.js";

export const NEWS_CHECK_EVERY_MS = 60 * 1000;
export const NEWS_PACE_MS = 1000;
const PAGE = 50;

// The DM for a post.
export function newsMessage(post, { language = "en" } = {}) {
  const embed = new EmbedBuilder()
    .setColor(BRAND_COLOR)
    .setTitle(post.title)
    .setDescription(post.body)
    .setFooter({ text: translate(language, "newsFooter") });
  const row = new ActionRowBuilder();
  if (post.link) {
    row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(post.link).setLabel(translate(language, "newsOpen")).setEmoji("🦋"));
  }
  row.addComponents(newsButton(false, language));
  return { embeds: [embed], components: [row], allowedMentions: { parse: [] } };
}

// Options: client, store (NewsStore), prefs (AccountPrefStore), logger,
// forcedLanguage; send, wait, paceMs (tests)
export function createNewsSender({
  client,
  store,
  prefs,
  logger,
  forcedLanguage,
  send = sendDm,
  paceMs = NEWS_PACE_MS,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  const language = forcedLanguage ?? "en";
  let running = false;

  // True when the DM went out.
  async function deliver(post, userId) {
    try {
      const user = await client.users.fetch(userId);
      await send(user, newsMessage(post, { language }));
      return true;
    } catch (error) {
      // Closed DMs, or someone the bot shares nothing with any more.
      logger.debug?.("Couldn't send the news to someone", { postId: post.id, error });
      return false;
    }
  }

  async function sendPost(post) {
    store.start(post.id);
    // A test goes to the developer who asked for it, whatever their own choice.
    if (post.onlyUser) {
      const reached = await deliver(post, post.onlyUser);
      store.progress(post.id, { cursor: post.onlyUser, sent: reached ? 1 : 0, failed: reached ? 0 : 1 });
      store.finish(post.id);
      return;
    }
    let cursor = post.cursor;
    for (;;) {
      const page = prefs.newsPage(cursor, PAGE);
      if (page.length === 0) {
        break;
      }
      for (const userId of page) {
        cursor = userId;
        // They may have turned it off since the page was read.
        const reached = prefs.newsOn(userId) ? await deliver(post, userId) : null;
        const going = store.progress(post.id, { cursor, sent: reached === true ? 1 : 0, failed: reached === false ? 1 : 0 });
        if (!going) {
          logger.info("News cancelled part-way", { postId: post.id });
          return;
        }
        if (reached !== null) {
          await wait(paceMs);
        }
      }
    }
    store.finish(post.id);
    const done = store.get(post.id);
    logger.info("News sent", { postId: post.id, sent: done?.sent, failed: done?.failed });
  }

  // One pass: every post that is waiting. Returns how many were worked on.
  async function sweep() {
    if (running) {
      return 0;
    }
    running = true;
    let posts = 0;
    try {
      for (let post = store.next(); post; post = store.next()) {
        await sendPost(post);
        posts += 1;
      }
    } finally {
      running = false;
    }
    return posts;
  }

  let timer = null;
  const check = () => sweep().catch((error) => logger.error("Couldn't send the news", { error }));
  return {
    sweep,
    start() {
      clearInterval(timer);
      timer = setInterval(check, NEWS_CHECK_EVERY_MS);
      timer.unref();
      check();
    },
    stop: () => clearInterval(timer),
  };
}
