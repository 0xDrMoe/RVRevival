// SoundCloud: links, search and streams through SoundCloud's web API
// (api-v2), the same one soundcloud.com uses. It needs a client ID: the one
// in SOUNDCLOUD_CLIENT_ID, or else the public one soundcloud.com's own
// scripts carry, found again when SoundCloud changes it.
//
// Only full, free streams play. Tracks SoundCloud keeps for Go+ subscribers
// come as 30-second previews ("snipped"); those are refused.

import { makeTrack, Source } from "./track.js";
import { fetchJson as defaultFetchJson, fetchText as defaultFetchText, MusicError } from "./net.js";
import { codecOf, equivalentKbps } from "./quality.js";

const API = "https://api-v2.soundcloud.com";
const PAGES = ["https://soundcloud.com/", "https://soundcloud.com/discover", "https://m.soundcloud.com/"];
const CLIENT_ID = /client_id\s*[:=]\s*["']?([A-Za-z0-9]{32})\b/;
const SCRIPT = /<script[^>]+src=["'](https:\/\/[a-z0-9-]+\.sndcdn\.com\/assets\/[^"']+\.js)["']/g;
const CLIENT_ID_HOURS = 6;
const IDS_PER_REQUEST = 50;
// How many results a search asks for (SoundCloud's most).
const SEARCH_SIZE = 50;
export const SOUNDCLOUD_HOSTS = ["soundcloud.com", "www.soundcloud.com", "m.soundcloud.com", "on.soundcloud.com"];

export const isSoundCloudUrl = (url) => SOUNDCLOUD_HOSTS.includes(url.hostname.toLowerCase());

// What a SoundCloud stream really carries, in kbps: its preset names it
// ("aac_160k") or its codec says it (MP3 128, AAC 160 or 256 for "hq", Opus 64).
export function transcodingKbps(item) {
  const named = String(item?.preset ?? "").match(/(\d{2,3})k\b/);
  if (named) {
    return Number(named[1]);
  }
  const codec = codecOf(item?.format?.mime_type);
  if (codec === "aac") {
    return item?.quality === "hq" ? 256 : 160;
  }
  return codec === "opus" ? 64 : 128;
}

// A stream's MP3-equivalent quality (music/quality.js).
const transcodingQuality = (item) => equivalentKbps(codecOf(item?.format?.mime_type) ?? "mp3", transcodingKbps(item));

// On equal quality: Opus, then AAC, then MP3 (Opus is what Discord plays).
const CODEC_ORDER = { opus: 0, aac: 1, mp3: 2 };

// Every full stream of a track, best first. HLS comes first, as
// soundcloud.com plays it; the older single-file MP3, which SoundCloud is
// retiring and often answers 404 for, comes last. Within each, the best
// sounding first (AAC 160k, then Opus 64k, then MP3 128k). If one won't
// load, streamFor tries the next. Each is { url, protocol, mime, kbps,
// quality } (the URL still needs the client ID); [] when only previews exist.
export function rankTranscodings(track) {
  const full = (track?.media?.transcodings ?? []).filter(
    (item) => !item.snipped && typeof item.url === "string" && item.url.startsWith(`${API}/`) && ["progressive", "hls"].includes(item.format?.protocol),
  );
  const ranked = full.map((item) => ({ item, quality: transcodingQuality(item), codec: CODEC_ORDER[codecOf(item.format?.mime_type)] ?? 3 }));
  ranked.sort(
    (a, b) =>
      (a.item.format.protocol === "hls" ? 0 : 1) - (b.item.format.protocol === "hls" ? 0 : 1) || b.quality - a.quality || a.codec - b.codec,
  );
  return ranked.map(({ item, quality }) => ({ url: item.url, protocol: item.format.protocol, mime: item.format.mime_type ?? "", kbps: transcodingKbps(item), quality }));
}

// The MP3-equivalent quality of a track's best free stream, or 0.
export const soundCloudQuality = (track) => rankTranscodings(track).reduce((best, item) => Math.max(best, item.quality), 0);

// The best stream ({ url, protocol }), or null when only previews exist.
export function pickTranscoding(track) {
  const [best] = rankTranscodings(track);
  return best ? { url: best.url, protocol: best.protocol } : null;
}

// Whether the whole track can be played for free.
export const isPlayable = (track) => track?.kind === "track" && track.streamable !== false && track.policy !== "BLOCK" && track.policy !== "SNIP" && pickTranscoding(track) !== null;

// A SoundCloud API track → a queue track.
export function toTrack(track) {
  const artwork = track.artwork_url ?? track.user?.avatar_url ?? null;
  return makeTrack({
    title: track.title,
    artist: track.publisher_metadata?.artist || track.user?.username || "",
    url: track.permalink_url,
    artworkUrl: typeof artwork === "string" ? artwork.replace("-large.", "-t500x500.") : null,
    durationMs: track.full_duration ?? track.duration,
    source: Source.SOUNDCLOUD,
    stream: { id: track.id },
    isrc: track.publisher_metadata?.isrc ?? null,
  });
}

// Options: clientId (SOUNDCLOUD_CLIENT_ID), fetchJson/fetchText and now (tests).
export function createSoundCloud({ clientId: fixedClientId = null, fetchJson = defaultFetchJson, fetchText = defaultFetchText, now = Date.now } = {}) {
  let found = null;
  let finding = null;

  // soundcloud.com's pages carry the public client ID in their scripts. If
  // the home page is refused (some servers' addresses are), other pages are tried.
  async function findClientId() {
    let home = null;
    let lastError = null;
    for (const page of PAGES) {
      home = await fetchText(page).catch((error) => {
        lastError = error;
        return null;
      });
      if (home && new RegExp(SCRIPT.source).test(home)) {
        break;
      }
    }
    if (!home) {
      throw new MusicError("unreachable", `soundcloud.com refused this server: ${lastError?.message ?? "no answer"}`);
    }
    const scripts = [...home.matchAll(SCRIPT)].map((match) => match[1]).reverse();
    for (const script of scripts.slice(0, 15)) {
      const id = (await fetchText(script, { maxBytes: 6 * 1024 * 1024 }).catch(() => ""))?.match(CLIENT_ID)?.[1];
      if (id) {
        return id;
      }
    }
    throw new MusicError("unreachable", "Couldn't find SoundCloud's client ID.");
  }

  async function clientId(refresh = false) {
    if (fixedClientId) {
      return fixedClientId;
    }
    if (!refresh && found && now() - found.at < CLIENT_ID_HOURS * 3_600_000) {
      return found.id;
    }
    finding ??= findClientId()
      .then((id) => {
        found = { id, at: now() };
        return id;
      })
      .finally(() => {
        finding = null;
      });
    return finding;
  }

  // GETs an API address with the client ID; a refused ID is looked up again
  // once. SoundCloud can answer 404 instead of 401 for a stale ID, so a 404
  // is retried with a fresh ID too, except for stream addresses
  // (`staleOn404: false`), where a 404 means that stream is gone.
  async function api(address, params = {}, { staleOn404 = true } = {}) {
    for (const refresh of [false, true]) {
      const url = new URL(address.startsWith("http") ? address : `${API}${address}`);
      for (const [key, value] of Object.entries(params)) {
        url.searchParams.set(key, String(value));
      }
      url.searchParams.set("client_id", await clientId(refresh));
      try {
        return await fetchJson(url.href);
      } catch (error) {
        const refused = error instanceof MusicError && (staleOn404 ? / answered (401|403|404)\.$/ : / answered (401|403)\.$/).test(error.message);
        if (!refused || refresh || fixedClientId) {
          throw error;
        }
      }
    }
    return null;
  }

  // Full track details for IDs from a playlist (SoundCloud sends only the
  // first few in full).
  async function fillIn(tracks) {
    const missing = tracks.filter((track) => !track.media).map((track) => track.id);
    const details = new Map();
    for (let index = 0; index < missing.length; index += IDS_PER_REQUEST) {
      const batch = await api("/tracks", { ids: missing.slice(index, index + IDS_PER_REQUEST).join(",") });
      for (const track of Array.isArray(batch) ? batch : []) {
        details.set(track.id, track);
      }
    }
    return tracks.map((track) => (track.media ? track : details.get(track.id))).filter(Boolean);
  }

  return {
    // A track or playlist link → { tracks, skipped, name }. `skipped` counts
    // tracks only Go+ subscribers can hear. Throws MusicError.
    async resolve(link, { limit = 100 } = {}) {
      const found = await api("/resolve", { url: link });
      if (found?.kind === "track") {
        if (!isPlayable(found)) {
          throw new MusicError("not-free", "That SoundCloud track is only a preview without Go+.");
        }
        return { tracks: [toTrack(found)], skipped: 0, name: null };
      }
      if (found?.kind === "playlist" || found?.kind === "system-playlist") {
        const all = await fillIn((found.tracks ?? []).slice(0, limit));
        const playable = all.filter(isPlayable);
        if (playable.length === 0) {
          throw new MusicError("not-free", "Nothing in that playlist is free to stream.");
        }
        return { tracks: playable.map(toTrack), skipped: all.length - playable.length, name: found.title ?? null };
      }
      if (found?.kind === "user") {
        throw new MusicError("unsupported", "That's a SoundCloud profile; link a track or playlist.");
      }
      throw new MusicError("not-found", "Nothing at that SoundCloud link.");
    },

    // Up to `limit` tracks that are free to play, best match first. Asks for
    // 50 whatever `limit` is: many top results are Go+ previews, so asking for
    // only a few often left nothing.
    async search(query, { limit = 10 } = {}) {
      return (await this.find(query, { limit })).tracks;
    },

    // Like search, also counting results that are only Go+ previews:
    // { tracks, previews }.
    async find(query, { limit = 10 } = {}) {
      const found = await api("/search/tracks", { q: query, limit: SEARCH_SIZE });
      const all = (found?.collection ?? []).filter((track) => track?.kind === "track");
      const tracks = all.filter(isPlayable);
      return { tracks: tracks.slice(0, limit), previews: all.length - tracks.length };
    },

    // Free tracks SoundCloud lists as related to a track ID (for autoplay).
    async related(id, { limit = 10 } = {}) {
      const found = await api(`/tracks/${encodeURIComponent(id)}/related`, { limit: Math.min(limit * 2, 50) });
      return (found?.collection ?? []).filter(isPlayable).slice(0, limit).map(toTrack);
    },

    // The audio for a track ID, fetched just before it plays (the addresses
    // expire): { url, protocol: "progressive" | "hls", checked }. Each stream
    // is tried in turn until one works; `check(stream)` (optional) opens it
    // and throws when it won't load, and what it returns comes back as
    // `checked`. Throws MusicError("no-stream") when none works.
    async streamFor(id, { check = null } = {}) {
      const track = await api(`/tracks/${encodeURIComponent(id)}`);
      const transcodings = isPlayable(track) ? rankTranscodings(track) : [];
      if (transcodings.length === 0) {
        throw new MusicError("not-free", "That SoundCloud track can't be streamed any more.");
      }
      const params = track.track_authorization ? { track_authorization: track.track_authorization } : {};
      const problems = [];
      for (const transcoding of transcodings) {
        try {
          const answer = await api(transcoding.url, params, { staleOn404: false });
          if (typeof answer?.url !== "string" || !answer.url.startsWith("https://")) {
            throw new MusicError("unreachable", "no stream address");
          }
          const stream = { url: answer.url, protocol: transcoding.protocol };
          return { ...stream, checked: check ? await check(stream) : null };
        } catch (error) {
          problems.push(`${transcoding.protocol} ${transcoding.mime || "?"}: ${error?.message ?? error}`);
        }
      }
      throw new MusicError("no-stream", `SoundCloud wouldn't stream it (${problems.join("; ")}).`);
    },

    // What each of a track's streams answers, for npm run music:check:
    // [{ protocol, mime, address | error }].
    async streamReport(id) {
      const track = await api(`/tracks/${encodeURIComponent(id)}`);
      const params = track.track_authorization ? { track_authorization: track.track_authorization } : {};
      const report = [];
      for (const transcoding of rankTranscodings(track)) {
        const answer = await api(transcoding.url, params, { staleOn404: false }).catch((error) => ({ error }));
        report.push({ protocol: transcoding.protocol, mime: transcoding.mime, kbps: transcoding.kbps, address: typeof answer?.url === "string" ? answer.url : null, error: answer?.error?.message ?? null });
      }
      return { policy: track.policy, transcodings: (track.media?.transcodings ?? []).length, report };
    },
  };
}
