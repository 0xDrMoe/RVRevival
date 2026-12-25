// Reads settings from environment variables. `npm start` and `npm run register`
// load them from the .env file.

import { AI_TIERS, AI_TOPUPS } from "./dashboard/public/aiCredits.js";
import { parseVaultKey, VaultError } from "./customBots/vault.js";
import { SUPPORTED_LANGUAGES } from "./i18n/i18n.js";

export class ConfigError extends Error {
  name = "ConfigError";
}

function required(env, name) {
  const value = env[name]?.trim();
  if (!value) {
    throw new ConfigError(`${name} is missing. Copy .env.example to .env and fill it in.`);
  }
  return value;
}

function discordId(env, name) {
  const value = required(env, name);
  if (!/^\d{17,20}$/.test(value)) {
    throw new ConfigError(`${name} should be a Discord ID: 17 to 20 digits.`);
  }
  return value;
}

function botToken(env) {
  const token = required(env, "DISCORD_TOKEN");
  const looksLikeToken = !token.startsWith("Bot ") && !/\s/.test(token) && token.split(".").length === 3;
  if (!looksLikeToken) {
    // Never repeat the value back: it might be a real token with a typo.
    throw new ConfigError('DISCORD_TOKEN doesn\'t look like a bot token. Paste it without quotes or a "Bot " prefix.');
  }
  return token;
}

// Optional: CUSTOM_BOT_KEY, 32 bytes (64 hex characters or base64). Without
// it the Custom bot page says custom bots aren't set up.
export function customBotKey(env) {
  try {
    return parseVaultKey(env.CUSTOM_BOT_KEY);
  } catch (error) {
    if (error instanceof VaultError) {
      throw new ConfigError(error.message);
    }
    throw error;
  }
}

function botLanguage(env) {
  const language = env.BOT_LANGUAGE?.trim().toLowerCase();
  if (!language) {
    return undefined;
  }
  if (!SUPPORTED_LANGUAGES.includes(language)) {
    throw new ConfigError(`BOT_LANGUAGE must be one of: ${SUPPORTED_LANGUAGES.join(", ")}.`);
  }
  return language;
}

// Optional: app keys for Twitch or Kick live notifications (/feed), from
// <PREFIX>_CLIENT_ID and <PREFIX>_CLIENT_SECRET. Both or neither.
function appCredentials(env, prefix, platform) {
  const clientId = env[`${prefix}_CLIENT_ID`]?.trim();
  const clientSecret = env[`${prefix}_CLIENT_SECRET`]?.trim();
  if (!clientId && !clientSecret) {
    return undefined;
  }
  if (!clientId || !clientSecret) {
    throw new ConfigError(`Set both ${prefix}_CLIENT_ID and ${prefix}_CLIENT_SECRET for ${platform} notifications, or leave both empty.`);
  }
  return { clientId, clientSecret };
}

// Optional: the AI ticket assistant (ai/ticketAssistant.js). Shown as
// "Coming soon" everywhere, and off for every server, until AI_ASSISTANT=on
// (aiReady). Then it still needs ANTHROPIC_API_KEY. AI_MODEL picks the model;
// AI_MONTHLY_LIMIT is the most AI requests any one server may make a month
// (each server can set less).
export const DEFAULT_AI_MONTHLY_LIMIT = 20_000;
export const aiReady = (env = process.env) => /^(on|true|1|yes)$/i.test(env.AI_ASSISTANT?.trim() ?? "");
function aiSettings(env) {
  const apiKey = env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey || !aiReady(env)) {
    return undefined;
  }
  const limitText = env.AI_MONTHLY_LIMIT?.trim();
  const monthlyLimit = limitText ? Number(limitText) : DEFAULT_AI_MONTHLY_LIMIT;
  if (!Number.isInteger(monthlyLimit) || monthlyLimit < 0) {
    throw new ConfigError("AI_MONTHLY_LIMIT should be a whole number of AI requests per server per month, like 20000 (0 turns the assistant off).");
  }
  const model = env.AI_MODEL?.trim() || undefined;
  if (model && !/^[\w.:-]{1,100}$/.test(model)) {
    throw new ConfigError("AI_MODEL should be a model ID, like claude-haiku-5-5.");
  }
  return { apiKey, model, monthlyLimit };
}

// Optional: ways to buy Pro (plans/). DISCORD_PRO_SKU_ID is the app
// subscription SKU sold in Discord. STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET
// and STRIPE_PRICE_ID (the monthly price) together turn on paying by card on
// the dashboard; STRIPE_PRICE_ID_YEARLY adds a yearly choice;
// STRIPE_MANAGED_PAYMENTS=on makes Stripe the merchant of record (stripe.js);
// STRIPE_CARD_TRIAL=on starts a person's first card subscription with a free trial.
export function proSkuId(env = process.env) {
  const value = env.DISCORD_PRO_SKU_ID?.trim();
  if (!value) {
    return undefined;
  }
  if (!/^\d{17,20}$/.test(value)) {
    throw new ConfigError("DISCORD_PRO_SKU_ID should be the subscription SKU's ID (17 to 20 digits), from Developer Portal > Monetization > Manage SKUs.");
  }
  return value;
}

export function stripeSettings(env = process.env) {
  const secretKey = env.STRIPE_SECRET_KEY?.trim();
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET?.trim();
  const priceId = env.STRIPE_PRICE_ID?.trim();
  if (!secretKey && !webhookSecret && !priceId) {
    return undefined;
  }
  if (!secretKey || !webhookSecret || !priceId) {
    throw new ConfigError("Paying by card needs all three of STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and STRIPE_PRICE_ID (or none of them).");
  }
  if (!/^(sk|rk)_(test|live)_\w+$/.test(secretKey)) {
    throw new ConfigError("STRIPE_SECRET_KEY should be a secret or restricted key, starting with rk_live_ (restricted, recommended) or sk_live_ (rk_test_ or sk_test_ for testing).");
  }
  if (!/^whsec_\w+$/.test(webhookSecret)) {
    throw new ConfigError("STRIPE_WEBHOOK_SECRET should be the webhook's signing secret, starting with whsec_.");
  }
  if (!/^price_\w+$/.test(priceId)) {
    throw new ConfigError("STRIPE_PRICE_ID should be the Pro price's ID, starting with price_.");
  }
  const yearlyPriceId = env.STRIPE_PRICE_ID_YEARLY?.trim() || null;
  if (yearlyPriceId !== null && !/^price_\w+$/.test(yearlyPriceId)) {
    throw new ConfigError("STRIPE_PRICE_ID_YEARLY should be the yearly Pro price's ID, starting with price_ (or empty for monthly only).");
  }
  if (yearlyPriceId === priceId) {
    throw new ConfigError("STRIPE_PRICE_ID_YEARLY should be a different price from STRIPE_PRICE_ID.");
  }
  // Managed Payments: Stripe is the merchant of record (turned on in the Stripe Dashboard too).
  const managedPayments = /^(on|true|1|yes)$/i.test(env.STRIPE_MANAGED_PAYMENTS?.trim() ?? "");
  // Gifts: one-time prices for a month and a year of Pro (optional, each on its own).
  const giftPrice = (name, label) => {
    const value = env[name]?.trim() || null;
    if (value !== null && !/^price_\w+$/.test(value)) {
      throw new ConfigError(`${name} should be the one-time ${label} gift price's ID, starting with price_ (or empty for no ${label} gifts).`);
    }
    return value;
  };
  const giftPriceIds = { month: giftPrice("STRIPE_GIFT_PRICE_ID_MONTH", "1-month"), year: giftPrice("STRIPE_GIFT_PRICE_ID_YEAR", "12-month") };
  // The launch offer: a coupon for a first monthly subscription, until LAUNCH_OFFER_ENDS.
  const launchCoupon = env.STRIPE_LAUNCH_COUPON?.trim() || null;
  if (launchCoupon !== null && !/^[\w-]{1,64}$/.test(launchCoupon)) {
    throw new ConfigError("STRIPE_LAUNCH_COUPON should be a Stripe coupon ID (letters, numbers, - and _).");
  }
  // STRIPE_CARD_TRIAL=on: a first card subscription starts with a free trial
  // (TRIAL_DAYS long), card taken up front and charged when it ends. Off by
  // default; the free trial without a card on each server stays either way.
  const cardTrial = /^(on|true|1|yes)$/i.test(env.STRIPE_CARD_TRIAL?.trim() ?? "");
  // The custom branding tier (monthly, yearly) and the lifetime plans (paid
  // once), each optional: a plan without a price isn't offered.
  const taken = new Set([priceId, yearlyPriceId, ...Object.values(giftPriceIds)].filter(Boolean));
  const extraPrice = (name, label) => {
    const value = env[name]?.trim() || null;
    if (value !== null && !/^price_\w+$/.test(value)) {
      throw new ConfigError(`${name} should be the ${label} price's ID, starting with price_ (or empty to not offer it).`);
    }
    if (value !== null && taken.has(value)) {
      throw new ConfigError(`${name} should be its own price: another STRIPE_ price setting already uses that ID.`);
    }
    if (value !== null) {
      taken.add(value);
    }
    return value;
  };
  const brandingPriceId = extraPrice("STRIPE_BRANDING_PRICE_ID", "monthly custom branding");
  const brandingYearlyPriceId = extraPrice("STRIPE_BRANDING_PRICE_ID_YEARLY", "yearly custom branding");
  const lifetimePriceId = extraPrice("STRIPE_LIFETIME_PRICE_ID", "one-time lifetime Pro");
  const brandingLifetimePriceId = extraPrice("STRIPE_BRANDING_LIFETIME_PRICE_ID", "one-time lifetime custom branding");
  // AI credits (dashboard/public/aiCredits.js): a monthly price per AI plan
  // and a one-time price per top-up, each optional.
  const aiPriceIds = {
    tiers: Object.fromEntries(AI_TIERS.map((tier) => [tier.id, extraPrice(`STRIPE_AI_PRICE_${tier.id.toUpperCase()}`, `monthly AI ${tier.id} plan`)])),
    topups: Object.fromEntries(AI_TOPUPS.map((pack) => [pack.id, extraPrice(`STRIPE_AI_TOPUP_PRICE_${pack.id.toUpperCase()}`, `one-time ${pack.id} AI top-up`)])),
  };
  return {
    secretKey,
    webhookSecret,
    priceId,
    yearlyPriceId,
    managedPayments,
    giftPriceIds,
    launchCoupon,
    cardTrial,
    brandingPriceId,
    brandingYearlyPriceId,
    lifetimePriceId,
    brandingLifetimePriceId,
    aiPriceIds,
  };
}

// LAUNCH_OFFER_ENDS (YYYY-MM-DD, the offer's last day, UTC) as the time it
// ends, or null. Also when the early-supporter badge stops being given out.
export function launchOfferEnds(env = process.env) {
  const text = env.LAUNCH_OFFER_ENDS?.trim();
  if (!text) {
    return null;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const end = match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1) : NaN;
  if (!Number.isFinite(end) || new Date(end - 1).toISOString().slice(0, 10) !== text) {
    throw new ConfigError("LAUNCH_OFFER_ENDS should be the offer's last day, like 2027-01-31.");
  }
  return end;
}

// SUPPORT_GUILD_ID and SUPPORTER_ROLE_ID: the Rabble support server and the
// role everyone with Pro gets there. Both or neither.
export function supporterRoleSettings(env = process.env) {
  const guildId = env.SUPPORT_GUILD_ID?.trim() || null;
  const roleId = env.SUPPORTER_ROLE_ID?.trim() || null;
  if (!guildId && !roleId) {
    return null;
  }
  if (!guildId || !roleId || !/^\d{17,20}$/.test(guildId) || !/^\d{17,20}$/.test(roleId)) {
    throw new ConfigError("SUPPORT_GUILD_ID and SUPPORTER_ROLE_ID should both be Discord IDs (or both empty).");
  }
  return { guildId, roleId };
}

const liveCredentials = (env) => ({ twitch: appCredentials(env, "TWITCH", "Twitch"), kick: appCredentials(env, "KICK", "Kick") });

// Settings for running the bot.
export function loadBotConfig(env = process.env) {
  return {
    token: botToken(env),
    forcedLanguage: botLanguage(env),
    // Optional for the bot: used for the ban-appeal link in ban DMs.
    dashboardUrl: optionalDashboardUrl(env),
    // Optional: signs transcript links so their link previews can say what the ticket was about.
    transcriptSecret: optionalSessionSecret(env),
    // Keys for Twitch and Kick live notifications; undefined when not set.
    live: liveCredentials(env),
    // The AI ticket assistant's key, model and monthly limit; undefined when off.
    ai: aiSettings(env),
    // false: the AI assistant is "Coming soon" (AI_ASSISTANT isn't on).
    aiReady: aiReady(env),
    // The Pro subscription SKU sold in Discord; undefined when not sold there.
    proSkuId: proSkuId(env),
    // The support server's supporter role (SUPPORT_GUILD_ID, SUPPORTER_ROLE_ID); null when not set.
    supporterRole: supporterRoleSettings(env),
    // The early-supporter badge's cut-off (LAUNCH_OFFER_ENDS), or null.
    launchEndsAt: launchOfferEnds(env),
    // Who may run the developer-only commands besides the owner and team (DEVELOPER_IDS).
    developerIds: developerIds(env),
    // Extra servers that get the developer-only commands (DEVELOPER_GUILD_IDS).
    developerGuildIds: developerGuildIds(env),
  };
}

function optionalSessionSecret(env) {
  const secret = env.DASHBOARD_SESSION_SECRET?.trim();
  return secret && secret.length >= 32 ? secret : undefined;
}

function optionalDashboardUrl(env) {
  if (!env.DASHBOARD_URL?.trim()) {
    return undefined;
  }
  try {
    return dashboardUrl(env);
  } catch {
    return undefined;
  }
}

// Settings for registering slash commands.
export function loadRegisterConfig(env = process.env, { needsGuildId }) {
  return {
    token: botToken(env),
    clientId: discordId(env, "DISCORD_CLIENT_ID"),
    guildId: needsGuildId ? discordId(env, "DISCORD_GUILD_ID") : undefined,
  };
}

function dashboardUrl(env) {
  const value = required(env, "DASHBOARD_URL");
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError("DASHBOARD_URL should be the dashboard's address, like https://rabble.example.com");
  }
  const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(isLocal && url.protocol === "http:")) {
    throw new ConfigError("DASHBOARD_URL must start with https:// (http:// is only allowed for localhost).");
  }
  return url.origin;
}

function dashboardPort(env) {
  const value = env.DASHBOARD_PORT?.trim() || "3080";
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ConfigError("DASHBOARD_PORT should be a port number, like 3080.");
  }
  return port;
}

function sessionSecret(env) {
  const secret = required(env, "DASHBOARD_SESSION_SECRET");
  if (secret.length < 32) {
    throw new ConfigError("DASHBOARD_SESSION_SECRET must be at least 32 characters. Generate one with: openssl rand -hex 32");
  }
  return secret;
}

// Shown on the Terms and Privacy pages unless LEGAL_CONTACT says otherwise.
export const DEFAULT_LEGAL_CONTACT = "support@cedartechsolutions.ca";

// Where the /partners page's "Become a partner" button goes: PARTNER_APPLY_URL
// (an https address, like a form or the support server's invite), else an
// email to LEGAL_CONTACT when that is an email address, else nowhere (the
// button hides). Never anything but https: or mailto:.
export function partnerApplyUrl(env = process.env) {
  const url = env.PARTNER_APPLY_URL?.trim();
  if (url) {
    if (!/^https:\/\/[^\s"'<>]+$/.test(url)) {
      throw new ConfigError("PARTNER_APPLY_URL should be an https:// address (or empty).");
    }
    return url;
  }
  const contact = env.LEGAL_CONTACT?.trim() || DEFAULT_LEGAL_CONTACT;
  return /^[^\s@<>"'?&]+@[^\s@<>"'?&]+\.[^\s@<>"'?&]+$/.test(contact) ? `mailto:${contact}?subject=${encodeURIComponent("Rabble partnership")}` : null;
}

// Where <site>/discord sends people: SUPPORT_INVITE_URL, an invite to the
// Rabble support server. Only https:// Discord invite links (discord.gg/<code>
// or discord.com/invite/<code>), so the address can never send people to
// another site. Empty: null, and /discord is a 404.
const DISCORD_INVITE = /^https:\/\/(?:discord\.gg|(?:www\.)?discord(?:app)?\.com\/invite)\/[A-Za-z0-9-]{2,64}\/?$/;
export function supportInviteUrl(env = process.env) {
  const url = env.SUPPORT_INVITE_URL?.trim();
  if (!url) {
    return null;
  }
  if (!DISCORD_INVITE.test(url)) {
    throw new ConfigError("SUPPORT_INVITE_URL should be a Discord invite link like https://discord.gg/abc123 (or empty).");
  }
  return url.replace(/\/$/, "");
}

// TOPGG_WEBHOOK_SECRET: the secret of the listing's webhook on top.gg (starts
// with whs_). With it, top.gg's vote events at <site>/hooks/topgg are
// accepted and voters get a badge on their rank card. Empty: null, no votes.
export function topggWebhookSecret(env = process.env) {
  const secret = env.TOPGG_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return null;
  }
  if (!/^whs_[\w-]{8,}$/.test(secret)) {
    throw new ConfigError("TOPGG_WEBHOOK_SECRET should be the webhook's secret from top.gg (Integrations & API > Webhooks), starting with whs_ (or empty).");
  }
  return secret;
}

// DBL_WEBHOOK_SECRET: the "Webhook Secret" typed into the bot's listing on
// discordbotlist.com, which the list sends back with every vote. With it,
// votes at <site>/hooks/dbl are accepted and voters get a badge on their rank
// card. You choose it, so it must be long enough not to be guessed. Empty:
// null, no votes.
export function dblWebhookSecret(env = process.env) {
  const secret = env.DBL_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return null;
  }
  if (!/^[\x21-\x7e]{24,200}$/.test(secret)) {
    throw new ConfigError("DBL_WEBHOOK_SECRET should be 24 or more letters, digits or symbols without spaces, the same value as the listing's Webhook Secret on discordbotlist.com (or empty). `openssl rand -hex 32` makes one.");
  }
  return secret;
}

const VOTE_URL_KEYS = ["VOTE_URL", "DBL_VOTE_URL"];

// The bot's voting pages on bot lists, in the order shown: VOTE_URL (the main
// one), then DBL_VOTE_URL (discordbotlist.com). Each is an https:// address;
// empty ones are left out and the same address isn't listed twice.
export function voteUrls(env = process.env) {
  const urls = [];
  for (const key of VOTE_URL_KEYS) {
    const url = env[key]?.trim();
    if (!url) {
      continue;
    }
    if (!/^https:\/\/[^\s"'<>]+$/.test(url)) {
      throw new ConfigError(`${key} should be an https:// address like ${key === "VOTE_URL" ? "https://top.gg/bot/<id>/vote" : "https://discordbotlist.com/bots/<name>/upvote"} (or empty).`);
    }
    if (!urls.includes(url)) {
      urls.push(url);
    }
  }
  return urls;
}

// Where <site>/vote sends people and what /botinfo's Vote button opens: the
// first of voteUrls(). None set: null, /vote is a 404 and no Vote link shows
// anywhere.
export function voteUrl(env = process.env) {
  return voteUrls(env)[0] ?? null;
}

// Settings for running the web dashboard (npm run dashboard).
// DEVELOPER_IDS: Discord user IDs, separated by commas or spaces, who may use
// the dashboard's Developer section besides the bot's owner and its Developer
// Portal team (dashboard/developer.js). Empty is fine.
export function developerIds(env = process.env) {
  const value = env.DEVELOPER_IDS?.trim();
  if (!value) {
    return [];
  }
  const ids = value.split(/[\s,]+/).filter(Boolean);
  const wrong = ids.find((id) => !/^\d{17,20}$/.test(id));
  if (wrong !== undefined) {
    throw new ConfigError("DEVELOPER_IDS should be Discord user IDs (17 to 20 digits), separated by commas.");
  }
  return [...new Set(ids)];
}

// DEVELOPER_GUILD_IDS: server IDs, separated by commas or spaces, that get the
// developer-only commands (/serveraudit) besides the servers a developer owns
// (commands/developerCommands.js). Empty is fine.
export function developerGuildIds(env = process.env) {
  const value = env.DEVELOPER_GUILD_IDS?.trim();
  if (!value) {
    return [];
  }
  const ids = value.split(/[\s,]+/).filter(Boolean);
  const wrong = ids.find((id) => !/^\d{17,20}$/.test(id));
  if (wrong !== undefined) {
    throw new ConfigError("DEVELOPER_GUILD_IDS should be Discord server IDs (17 to 20 digits), separated by commas.");
  }
  return [...new Set(ids)];
}

export function loadDashboardConfig(env = process.env) {
  return {
    token: botToken(env),
    clientId: discordId(env, "DISCORD_CLIENT_ID"),
    clientSecret: required(env, "DISCORD_CLIENT_SECRET"),
    url: dashboardUrl(env),
    port: dashboardPort(env),
    sessionSecret: sessionSecret(env),
    // The language of the default welcome and leave messages shown on the Community page.
    forcedLanguage: botLanguage(env),
    // How to reach the bot's team, shown on the Terms and Privacy pages.
    legalContact: env.LEGAL_CONTACT?.trim() || DEFAULT_LEGAL_CONTACT,
    // The /partners page's "Become a partner" link, or null.
    partnerApply: partnerApplyUrl(env),
    // Where /discord goes (the support server's invite), or null.
    supportInvite: supportInviteUrl(env),
    // Where /vote goes (the bot's page on a bot list), or null.
    voteUrl: voteUrl(env),
    // HSTS_SUBDOMAINS=on: browsers use HTTPS for every subdomain of the
    // site's address too. Only once each of them serves HTTPS.
    hstsSubdomains: /^(on|true|1|yes)$/i.test(env.HSTS_SUBDOMAINS?.trim() ?? ""),
    // Signs top.gg's vote webhooks (/hooks/topgg), or null for none.
    topggWebhookSecret: topggWebhookSecret(env),
    // Checks discordbotlist.com's vote webhooks (/hooks/dbl), or null for none.
    dblWebhookSecret: dblWebhookSecret(env),
    // Lets the Feeds page add Twitch and Kick channels.
    live: liveCredentials(env),
    // Whether the AI assistant is on for this bot, and its limit, for the AI assistant page.
    ai: aiSettings(env),
    // false: the AI assistant page says "Coming soon" and its routes refuse (AI_ASSISTANT isn't on).
    aiReady: aiReady(env),
    // Who besides the bot's owner and team may open the Developer section.
    developerIds: developerIds(env),
    // Ways to buy Pro: the Discord SKU, and Stripe's keys and price.
    proSkuId: proSkuId(env),
    stripe: stripeSettings(env),
    // The launch offer's end and the early-supporter badge's cut-off (or null).
    launchEndsAt: launchOfferEnds(env),
    // The key custom bot tokens are encrypted with (CUSTOM_BOT_KEY), or null: no custom bots.
    customBotKey: customBotKey(env),
  };
}
