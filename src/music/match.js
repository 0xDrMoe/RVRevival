// Finds the free copy of a song read from Spotify, Apple Music or Deezer
// (and another copy of a library song whose audio wouldn't load), and ranks
// word searches.
//
// A link names one exact recording, so a copy only counts when it is that
// recording:
//   - the same ISRC (the recording's code) wins outright, when both know it;
//   - otherwise the artist must be there (as the uploader, or in the title),
//     every word of the song's title must be there, and the length must be
//     within LENGTH_LIMIT_MS of the song's;
//   - covers, remixes, live, karaoke, sped-up, slowed, nightcore, instrumental
//     and other versions are refused unless the song itself is one, and so are
//     uploads by cover, karaoke or tribute accounts.
// When nothing passes, nothing plays: the member is told no exact copy was
// found, rather than hearing a different version.

// Scores go from 0 to 1 (1.2 for a matching ISRC); below this nothing is picked.
export const MIN_SCORE = 0.75;
// A different length than this means a different recording (or an edit).
export const LENGTH_LIMIT_MS = 8_000;
// With a matching ISRC, the lengths may still differ by this much (silence,
// fades): more means the ISRC was copied onto something else.
const ISRC_LENGTH_LIMIT_MS = 15_000;
const REJECTED = -1;

// Words (or phrases) that mark another version of a song. Each entry is the
// tag and the words that show it.
const VARIANTS = [
  ["cover", ["cover", "covers", "covered", "tribute", "in the style of", "originally performed", "made famous", "as made famous", "parody", "remake"]],
  ["remix", ["remix", "remixed", "rmx", "bootleg", "rework", "flip", "vip", "mashup", "mash up", "edit by", "refix", "dub mix", "club mix", "extended mix"]],
  ["live", ["live", "concert", "unplugged", "session", "sessions"]],
  ["karaoke", ["karaoke", "instrumental", "backing track", "minus one", "acapella", "a cappella", "acappella", "no vocals"]],
  ["speed", ["sped", "sped up", "speed up", "nightcore", "slowed", "reverb", "daycore", "chopped", "screwed", "8d", "bass boosted", "pitched", "lofi", "lo fi"]],
  ["acoustic", ["acoustic", "piano", "orchestral", "symphonic", "stripped", "demo", "reprise"]],
  ["loop", ["loop", "looped", "hour", "hours"]],
];

// Words a title may carry besides the song's own without being another song.
const NOISE = new Set(["official", "audio", "video", "music", "lyric", "lyrics", "visualizer", "visualiser", "hd", "hq", "4k", "mv", "explicit", "clean", "version", "original", "mix", "radio", "edit", "single", "album", "remaster", "remastered", "full", "song", "feat", "ft", "featuring", "prod", "by", "with", "x", "and", "the", "free", "download", "out", "now", "new"]);

// Lowercase words without accents, punctuation or "(feat. …)".
export function words(text) {
  return String(text ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[([](?:feat|ft|with|prod)\.?[^)\]]*[)\]]/g, " ")
    .replace(/\s-\s.*(?:remaster|version|edit|mix).*$/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

// Every word, nothing dropped (for spotting versions hidden after " - ").
const allWords = (text) =>
  String(text ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

// "Taylor Swift" and "taylorswiftofficial" → "taylorswift", "taylorswiftofficial".
const compact = (text) => allWords(text).replace(/\s+/g, "");

// The version tags ("cover", "live"…) a text shows.
export function variantTags(text) {
  const padded = ` ${allWords(text)} `;
  return new Set(VARIANTS.filter(([, marks]) => marks.some((mark) => padded.includes(` ${mark} `))).map(([tag]) => tag));
}

// "A, B & C feat. D" → ["A", "B", "C", "D"] (the whole name first, for "Simon & Garfunkel").
export function artistNames(artist) {
  const whole = String(artist ?? "").trim();
  const parts = whole.split(/\s*(?:,|&|\+|\/|;|\bx\b|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b|\band\b|\bvs\.?)\s*/i).map((part) => part.trim());
  return [...new Set([whole, ...parts])].filter((name) => compact(name).length > 0);
}

// Whether an artist's name is in a text: all its words, or (for names of 4
// letters or more) run together, as in usernames ("daftpunkofficial").
function nameIn(name, text) {
  const nameWords = allWords(name).split(" ").filter(Boolean);
  const textWords = new Set(allWords(text).split(" "));
  if (nameWords.length > 0 && nameWords.every((word) => textWords.has(word))) {
    return true;
  }
  const short = compact(name);
  return short.length >= 4 && compact(text).includes(short);
}

const normalizeIsrc = (value) => {
  const code = String(value ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(code) ? code : null;
};

// A candidate's fields, whatever library it came from: SoundCloud API tracks
// ({ title, user: { username }, publisher_metadata, full_duration }) or queue
// tracks ({ title, artist, durationMs, isrc }).
function fieldsOf(candidate) {
  return {
    title: String(candidate?.title ?? ""),
    uploader: [candidate?.publisher_metadata?.artist, candidate?.artist, candidate?.user?.username, candidate?.user?.full_name].filter(Boolean).join(" · "),
    durationMs: Number(candidate?.durationMs ?? candidate?.full_duration ?? candidate?.duration) || null,
    isrc: normalizeIsrc(candidate?.isrc ?? candidate?.publisher_metadata?.isrc),
  };
}

// How well a candidate is the exact song in `lookup` ({ title, artist,
// durationMs, isrc? }): 0 to 1 (1.2 for the same ISRC), or -1 when it is
// another song or another version.
export function matchScore(lookup, candidate) {
  const have = fieldsOf(candidate);
  const lookupIsrc = normalizeIsrc(lookup?.isrc);
  const off = lookup?.durationMs && have.durationMs ? Math.abs(lookup.durationMs - have.durationMs) : null;

  if (lookupIsrc && have.isrc === lookupIsrc && (off === null || off <= ISRC_LENGTH_LIMIT_MS)) {
    return 1.2;
  }

  const wanted = words(lookup?.title);
  if (wanted.length === 0) {
    return REJECTED;
  }

  // The artist: as the uploader (best), or named in the title (a re-upload).
  const names = artistNames(lookup?.artist);
  const byUploader = names.some((name) => nameIn(name, have.uploader));
  const inTitle = names.some((name) => nameIn(name, have.title));
  if (names.length > 0 && !byUploader && !inTitle) {
    return REJECTED;
  }
  const artistScore = names.length === 0 ? 0.5 : byUploader ? 1 : 0.8;

  // Another version nobody asked for, or an account that uploads them.
  const asked = new Set([...variantTags(lookup?.title), ...variantTags(lookup?.artist)]);
  const shown = [...variantTags(have.title), ...variantTags(have.uploader)];
  if (shown.some((tag) => !asked.has(tag))) {
    return REJECTED;
  }

  // Every word of the title (one may be missing from a long one).
  const titleWords = words(have.title);
  const titleSet = new Set(titleWords);
  const missing = wanted.filter((word) => !titleSet.has(word)).length;
  if (missing > (wanted.length >= 5 ? 1 : 0)) {
    return REJECTED;
  }
  const titleScore = 1 - missing / wanted.length;

  // Words the song's title doesn't have, besides the artists' names and tags
  // like "Official Audio": "Part 2", another song's name…
  const allowed = new Set([...wanted, ...allWords(lookup?.title).split(" "), ...NOISE, ...names.flatMap((name) => allWords(name).split(" "))]);
  const extras = titleWords.filter((word) => !allowed.has(word) && !nameIn(word, lookup?.artist ?? "")).length;

  // The length: a known one must be close. Unknown on either side, only an
  // upload by the artist counts.
  let lengthScore;
  if (off === null) {
    if (!byUploader) {
      return REJECTED;
    }
    lengthScore = 0.6;
  } else if (off > LENGTH_LIMIT_MS) {
    return REJECTED;
  } else {
    lengthScore = off <= 2_000 ? 1 : off <= 5_000 ? 0.85 : 0.5;
  }

  const isrcMismatch = lookupIsrc && have.isrc && have.isrc !== lookupIsrc ? 0.15 : 0;
  return 0.4 * titleScore + 0.3 * artistScore + 0.3 * lengthScore - Math.min(0.3, 0.1 * extras) - isrcMismatch;
}

// Tags at the end of what people type or paste from video titles, which no
// music library has: "official video", "lyrics", "HD"… Only at the end, so
// "Video Killed the Radio Star" keeps its words.
const TRAILING_NOISE = /(?:\s+(?:official|music|lyric|lyrics|audio|video|visuali[sz]er|hd|hq|4k|mv|m\/v|explicit|clean|remaster(?:ed)?|full\s+song))+\s*$/i;

// A typed search tidied for the libraries: tags like "(Official Video)" and
// "ft. Someone" dropped, quotes and symbols turned to spaces. Words in other
// scripts are kept.
export function cleanQuery(text) {
  const tidy = String(text ?? "")
    .normalize("NFKC")
    .replace(/[([{](?:[^)\]}]*?)(?:official|lyric|audio|video|visuali[sz]er|hd|hq|4k|mv|explicit|remaster)[^)\]}]*[)\]}]/gi, " ")
    .replace(/\s(?:feat|ft|featuring)\.?\s[^-([|]*/gi, " ")
    .replace(/["“”«»|•~*_#@!?]+/g, " ")
    .replace(TRAILING_NOISE, " ")
    .replace(/\s+-\s+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return tidy || String(text ?? "").trim();
}

// Words for a typed search (not a link): covers and the like lose points
// unless asked for.
const TYPED_VARIANTS = ["cover", "remix", "nightcore", "sped", "slowed", "reverb", "8d", "karaoke", "instrumental", "live", "acoustic", "mashup", "bootleg", "edit", "loop", "hour"];

// 0 to 1: how much of what was typed is in a track's title and artist, minus
// points for a cover, remix or sped-up version nobody asked for.
export function queryScore(query, track) {
  const wanted = [...new Set(words(cleanQuery(query)))];
  if (wanted.length === 0) {
    return 0;
  }
  const have = new Set([...words(track.title), ...words(track.artist ?? track.user?.username ?? "")]);
  const matched = wanted.filter((word) => have.has(word)).length / wanted.length;
  const titleWords = words(track.title);
  const variant = TYPED_VARIANTS.some((word) => titleWords.includes(word) && !wanted.includes(word));
  return matched - (variant ? 0.3 : 0);
}

// The search to run for a song.
export function matchQuery({ title, artist }) {
  const firstArtist = String(artist ?? "").split(/,|&| x | feat\.? /i)[0].trim();
  return `${firstArtist} ${words(title).join(" ")}`.trim();
}

// The best candidate for a song with its score ({ candidate, score }), or null.
export function bestOf(lookup, candidates) {
  let best = null;
  for (const candidate of candidates ?? []) {
    const score = matchScore(lookup, candidate);
    if (score >= MIN_SCORE && (!best || score > best.score)) {
      best = { candidate, score };
    }
  }
  return best;
}

// The best SoundCloud track for a song and its score ({ candidate, score },
// candidate being a SoundCloud API track), or null. `soundcloud` is
// createSoundCloud(). Tries the song's title without its tags too, when
// that's different.
export async function findScoredMatch(soundcloud, lookup) {
  const query = matchQuery(lookup);
  const found = bestOf(lookup, await soundcloud.search(query, { limit: 20 }));
  if (found) {
    return found;
  }
  const tidy = cleanQuery(query);
  return tidy !== query ? bestOf(lookup, await soundcloud.search(tidy, { limit: 20 })) : null;
}

// The best SoundCloud track for a song (a SoundCloud API track), or null.
export async function findMatch(soundcloud, lookup) {
  return (await findScoredMatch(soundcloud, lookup))?.candidate ?? null;
}

// The best copy in other libraries (each with search(query) → queue tracks),
// tried in order, with its score ({ candidate, score }), or null. Failures
// are skipped.
export async function findOtherScoredMatch(libraries, lookup) {
  for (const library of libraries) {
    const candidates = await library.search(matchQuery(lookup), { limit: 10 }).catch(() => []);
    const found = bestOf(lookup, candidates);
    if (found) {
      return found;
    }
  }
  return null;
}

// The best copy in other libraries, or null.
export async function findOtherMatch(libraries, lookup) {
  return (await findOtherScoredMatch(libraries, lookup))?.candidate ?? null;
}
