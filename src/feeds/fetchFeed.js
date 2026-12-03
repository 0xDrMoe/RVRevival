// Fetches feeds safely. Server managers type the addresses, and the bot runs
// on a VPS, so nothing on the VPS's own network may be reached: every address
// (and every redirect) must resolve to a public IP, checked again on the
// connection itself (publicLookup). Responses are capped in size and time.

import { lookup as nodeLookup } from "node:dns";
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";
import { parseFeed } from "./parseFeed.js";

export const FeedKind = Object.freeze({
  YOUTUBE: "youtube",
  YOUTUBE_SHORTS: "youtube_shorts",
  YOUTUBE_LIVE: "youtube_live",
  TWITCH: "twitch",
  KICK: "kick",
  BLUESKY: "bluesky",
  MASTODON: "mastodon",
  REDDIT: "reddit",
  GITHUB: "github",
  RSS: "rss",
});
export const FEED_KINDS = Object.values(FeedKind);
// Kinds checked through a platform's API (feeds/livePoller.js), not read as a feed.
export const LIVE_KINDS = Object.freeze([FeedKind.TWITCH, FeedKind.KICK]);

const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 3;
const USER_AGENT = "RabbleBot/1.0 (Discord bot feed reader)";

export class FeedError extends Error {
  name = "FeedError";
  // `reason` is one of: bad-source, blocked, unreachable, not-a-feed,
  // no-account (Twitch or Kick has no such channel), not-configured (no keys
  // for that platform)
  constructor(reason, message) {
    super(message);
    this.reason = reason;
  }
}

// IPv6 text → its eight 16-bit groups, or null. Handles "::" and a dotted
// IPv4 tail (::ffff:1.2.3.4).
function ipv6Groups(address) {
  let text = address.toLowerCase().replace(/%.*$/, "");
  const tail = text.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    const [a, b, c, d] = tail[1].split(".").map(Number);
    text = `${text.slice(0, -tail[1].length)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) {
    return null;
  }
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) {
    return null;
  }
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...rest].map((group) => Number.parseInt(group, 16));
  return groups.length === 8 && groups.every((group) => Number.isInteger(group) && group >= 0 && group <= 0xffff) ? groups : null;
}

const ipv4From = (high, low) => `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;

// Loopback, private, link-local, carrier-grade NAT, multicast, documentation
// and other addresses that aren't on the public internet. IPv6 forms that
// carry an IPv4 address inside (mapped, NAT64 64:ff9b::/96, 6to4 2002::/16)
// are judged by that IPv4 address.
export function isPrivateAddress(address) {
  const version = isIP(address);
  if (version === 4) {
    const [a, b, c] = address.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 192 && b === 88 && c === 99) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    );
  }
  if (version === 6) {
    const groups = ipv6Groups(address);
    if (!groups) {
      return true;
    }
    const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;
    const zeroTo = (end) => groups.slice(0, end).every((group) => group === 0);
    // ::ffff:a.b.c.d (mapped) and ::a.b.c.d (the old "compatible" form, which
    // also covers :: and ::1).
    if (zeroTo(5) && (g5 === 0xffff || g5 === 0)) {
      return g5 === 0 && g6 === 0 ? true : isPrivateAddress(ipv4From(g6, g7));
    }
    // NAT64 (64:ff9b::/96, and the local-use 64:ff9b:1::/48).
    if (g0 === 0x64 && g1 === 0xff9b) {
      return g2 !== 0 || g3 !== 0 || g4 !== 0 || g5 !== 0 ? true : isPrivateAddress(ipv4From(g6, g7));
    }
    // 6to4: 2002:AABB:CCDD::/48 carries a.b.c.d.
    if (g0 === 0x2002) {
      return isPrivateAddress(ipv4From(g1, g2));
    }
    return (
      (g0 & 0xfe00) === 0xfc00 || // unique local fc00::/7
      (g0 & 0xffc0) === 0xfe80 || // link-local fe80::/10
      (g0 & 0xffc0) === 0xfec0 || // old site-local fec0::/10
      (g0 & 0xff00) === 0xff00 || // multicast
      (g0 === 0x2001 && g1 === 0x0db8) || // documentation
      (g0 === 0x2001 && g1 === 0) || // Teredo, which tunnels to any IPv4
      (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) // discard
    );
  }
  return true;
}

// dns.lookup for sockets, refusing private addresses. Checking a host
// before fetching isn't enough: the fetch looks the name up again, and a
// hostile DNS server can answer a public address the first time and a private
// one the second (DNS rebinding). With this lookup on the connection itself,
// the address that is checked is the address that is used.
// `lookupImpl` is for tests.
export function createPublicLookup(lookupImpl = nodeLookup) {
  return (hostname, options, callback) => publicLookupWith(lookupImpl, hostname, options, callback);
}

function publicLookupWith(lookupImpl, hostname, options, callback) {
  const done = typeof options === "function" ? options : callback;
  const settings = typeof options === "object" && options !== null ? options : {};
  lookupImpl(hostname, { ...settings, all: true }, (error, addresses) => {
    if (error) {
      done(error);
      return;
    }
    const list = Array.isArray(addresses) ? addresses : [];
    if (list.length === 0 || list.some(({ address }) => isPrivateAddress(address))) {
      const refused = new Error(`${hostname} points to a private network.`);
      refused.code = "EPRIVATEADDRESS";
      done(refused);
      return;
    }
    if (settings.all) {
      done(null, list);
    } else {
      done(null, list[0].address, list[0].family);
    }
  });
}

// One connection pool for every fetch of a link someone typed (feeds, music).
export const publicLookup = createPublicLookup();
const publicAgent = new Agent({ connect: { lookup: publicLookup } });

// fetch() that can only reach public addresses (see publicLookup).
export function publicFetch(url, init = {}) {
  return undiciFetch(url, { ...init, dispatcher: publicAgent });
}

async function checkHost(url, lookup) {
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new FeedError("bad-source", "Feed links start with https://.");
  }
  if (url.username || url.password) {
    throw new FeedError("bad-source", "Feed links can't contain a login.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (addresses.length === 0) {
    throw new FeedError("unreachable", `Couldn't find ${url.hostname}.`);
  }
  if (addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new FeedError("blocked", "That address points to a private network.");
  }
}

// GETs a public URL and returns its text. `headers` are added to the request;
// `maxBytes` raises the size cap (YouTube pages run over 1 MB); fetchImpl and
// lookup are for tests.
export async function safeFetchText(link, { fetchImpl = publicFetch, lookup = dnsLookup, headers = {}, maxBytes = MAX_BYTES } = {}) {
  let url;
  try {
    url = new URL(link);
  } catch {
    throw new FeedError("bad-source", "That isn't a link.");
  }
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    await checkHost(url, lookup);
    let response;
    try {
      response = await fetchImpl(url, {
        redirect: "manual",
        headers: { "User-Agent": USER_AGENT, Accept: "application/atom+xml, application/rss+xml, application/xml, text/xml, text/html;q=0.8, */*;q=0.5", ...headers },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new FeedError("unreachable", `${url.hostname} didn't answer.`);
    }
    if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
      url = new URL(response.headers.get("location"), url);
      continue;
    }
    if (!response.ok) {
      throw new FeedError("unreachable", `${url.hostname} answered ${response.status}.`);
    }
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > maxBytes) {
      throw new FeedError("not-a-feed", "That feed is too big.");
    }
    const reader = response.body?.getReader?.();
    if (!reader) {
      const text = await response.text();
      return text.slice(0, maxBytes);
    }
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new FeedError("not-a-feed", "That feed is too big.");
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
  }
  throw new FeedError("unreachable", "Too many redirects.");
}

const YOUTUBE_CHANNEL = /^UC[\w-]{22}$/;
const SUBREDDIT = /^[A-Za-z0-9_]{2,21}$/;
const DOMAIN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const TWITCH_LOGIN = /^[a-z0-9_]{3,25}$/;
const KICK_SLUG = /^[a-z0-9_-]{3,25}$/;
const GITHUB_OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const GITHUB_REPO = /^[A-Za-z0-9._-]{1,100}$/;

// name, twitch.tv/name or a full twitch.tv link → the login, lowercase.
export function twitchLogin(text) {
  const login = text.match(/^(?:(?:https?:\/\/)?(?:www\.|m\.)?twitch\.tv\/)?@?([A-Za-z0-9_]+)\/?$/i)?.[1]?.toLowerCase();
  return login && TWITCH_LOGIN.test(login) ? login : null;
}

// name, kick.com/name or a full kick.com link → the channel's slug, lowercase.
export function kickSlug(text) {
  const slug = text.match(/^(?:(?:https?:\/\/)?(?:www\.)?kick\.com\/)?@?([A-Za-z0-9_-]+)\/?$/i)?.[1]?.toLowerCase();
  return slug && KICK_SLUG.test(slug) ? slug : null;
}

// owner/repo or a github.com link to the repository (or its releases).
function githubRepository(text) {
  const match = text.match(/^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([^/\s]+)\/([^/\s]+?)(?:\.git)?(?:\/releases(?:\/.*)?)?\/?$/i);
  if (!match || !GITHUB_OWNER.test(match[1]) || !GITHUB_REPO.test(match[2]) || /^\.+$/.test(match[2])) {
    return null;
  }
  return `${match[1]}/${match[2]}`;
}

// @name.bsky.social, name.bsky.social, a bsky.app profile link or a did:plc ID.
function blueskyActor(text) {
  const actor = text.match(/^(?:https?:\/\/(?:www\.)?bsky\.app\/profile\/)?@?([^/\s]+)\/?$/i)?.[1];
  if (!actor) {
    return null;
  }
  if (/^did:plc:[a-z2-7]{24}$/.test(actor)) {
    return actor;
  }
  const handle = actor.toLowerCase();
  return DOMAIN.test(handle) ? handle : null;
}

// @name@server or https://server/@name → { user, server }.
function mastodonAccount(text) {
  const handle = text.match(/^@?([A-Za-z0-9_]{1,30})@([A-Za-z0-9.-]+)$/);
  const link = text.match(/^https?:\/\/([A-Za-z0-9.-]+)\/@([A-Za-z0-9_]{1,30})\/?$/);
  const [user, server] = handle ? [handle[1], handle[2]] : link ? [link[2], link[1]] : [];
  const host = server?.toLowerCase();
  return host && DOMAIN.test(host) ? { user, server: host } : null;
}

// YouTube keeps each channel's uploads in automatic playlists: UU… all of
// them, UULF… long videos, UUSH… Shorts, UULV… live streams. Videos and Shorts
// are read from those playlists' feeds; the channel feed (all uploads) is the
// fallback for videos and gives the name. Live is checked on the channel's
// /live page (feeds/youtubeLive.js), which shows a stream only while it's on.
function youtubeSource(kind, channelId) {
  const rest = channelId.slice(2);
  const channelFeed = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
  const playlist = (prefix) => `https://www.youtube.com/feeds/videos.xml?playlist_id=${prefix}${rest}`;
  if (kind === FeedKind.YOUTUBE_SHORTS) {
    return { url: playlist("UUSH"), name: null, channelFeed };
  }
  if (kind === FeedKind.YOUTUBE_LIVE) {
    return { url: `https://www.youtube.com/channel/${channelId}/live`, name: null, channelFeed };
  }
  return { url: playlist("UULF"), name: null, channelFeed, fallbackUrl: channelFeed };
}

// What the user typed → the feed's address and a display name.
// YouTube (videos, Shorts or live): a channel ID, a /channel/ link or an
// @handle (looked up on YouTube), with or without a tab like /shorts. Twitch and Kick: a channel name or link
// (checked on the platform when added, feeds.js). GitHub: owner/repo.
// Bluesky: a handle or profile link. Mastodon: @name@server or a profile link.
// Reddit: r/name, name or a subreddit link. RSS: any public link.
export async function resolveSource(kind, input, options = {}) {
  const text = typeof input === "string" ? input.trim() : "";
  if (!text || text.length > 500) {
    throw new FeedError("bad-source", "Type what to follow.");
  }
  if (kind === FeedKind.REDDIT) {
    const name = text.match(/^(?:https?:\/\/(?:www\.|old\.|new\.)?reddit\.com)?\/?(?:r\/)?([A-Za-z0-9_]+)\/?$/i)?.[1];
    if (!name || !SUBREDDIT.test(name)) {
      throw new FeedError("bad-source", "Type a subreddit, like r/gaming.");
    }
    return { url: `https://www.reddit.com/r/${name}/new/.rss`, name: `r/${name}` };
  }
  if (kind === FeedKind.YOUTUBE || kind === FeedKind.YOUTUBE_SHORTS || kind === FeedKind.YOUTUBE_LIVE) {
    let channelId = YOUTUBE_CHANNEL.test(text) ? text : text.match(/youtube\.com\/channel\/(UC[\w-]{22})/)?.[1];
    if (!channelId) {
      const handle = text.match(/^(?:(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\/)?(@[\w.-]{3,30})(?:\/(?:featured|videos|shorts|streams|live|about))?\/?(?:[?#].*)?$/)?.[1];
      if (!handle) {
        throw new FeedError("bad-source", "Type a YouTube channel link, like https://youtube.com/@name.");
      }
      const page = await safeFetchText(`https://www.youtube.com/${handle}`, options);
      channelId = page.match(/"(?:channelId|externalId)":"(UC[\w-]{22})"/)?.[1] ?? page.match(/youtube\.com\/channel\/(UC[\w-]{22})/)?.[1];
      if (!channelId) {
        throw new FeedError("not-a-feed", `Couldn't find the YouTube channel ${handle}.`);
      }
    }
    return youtubeSource(kind, channelId);
  }
  if (kind === FeedKind.KICK) {
    const login = kickSlug(text);
    if (!login) {
      throw new FeedError("bad-source", "Type a Kick channel, like kick.com/name.");
    }
    return { url: `https://kick.com/${login}`, name: null, login };
  }
  if (kind === FeedKind.GITHUB) {
    const repository = githubRepository(text);
    if (!repository) {
      throw new FeedError("bad-source", "Type a GitHub repository, like owner/name.");
    }
    return { url: `https://github.com/${repository}/releases.atom`, name: repository };
  }
  if (kind === FeedKind.TWITCH) {
    const login = twitchLogin(text);
    if (!login) {
      throw new FeedError("bad-source", "Type a Twitch channel, like twitch.tv/name.");
    }
    return { url: `https://www.twitch.tv/${login}`, name: null, login };
  }
  if (kind === FeedKind.BLUESKY) {
    const actor = blueskyActor(text);
    if (!actor) {
      throw new FeedError("bad-source", "Type a Bluesky handle, like name.bsky.social.");
    }
    return { url: `https://bsky.app/profile/${actor}/rss`, name: actor.startsWith("did:") ? null : `@${actor}` };
  }
  if (kind === FeedKind.MASTODON) {
    const account = mastodonAccount(text);
    if (!account) {
      throw new FeedError("bad-source", "Type a Mastodon account, like @name@mastodon.social.");
    }
    return { url: `https://${account.server}/@${account.user}.rss`, name: `@${account.user}@${account.server}` };
  }
  if (kind === FeedKind.RSS) {
    let url;
    try {
      url = new URL(text);
    } catch {
      throw new FeedError("bad-source", "Paste the feed's full link, starting with https://.");
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new FeedError("bad-source", "Paste the feed's full link, starting with https://.");
    }
    return { url: url.href, name: null };
  }
  throw new FeedError("bad-source", `Pick one of: ${FEED_KINDS.join(", ")}.`);
}

// Fetches and reads a feed. Throws FeedError when it isn't one.
export async function fetchFeed(url, options = {}) {
  const feed = parseFeed(await safeFetchText(url, options));
  if (feed.items.length === 0 && !feed.title) {
    throw new FeedError("not-a-feed", "That link isn't an RSS or Atom feed.");
  }
  return feed;
}
