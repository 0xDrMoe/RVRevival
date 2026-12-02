// Links name one exact recording: the copy that plays must be that recording,
// never a cover, remix, live or sped-up version, and nothing rather than a
// guess. Search results below are shaped like SoundCloud's and Audius's.
import { describe, expect, it, vi } from "vitest";
import { createCatalogs } from "../src/music/catalogs.js";
import { artistNames, bestOf, LENGTH_LIMIT_MS, matchScore, MIN_SCORE, variantTags } from "../src/music/match.js";
import { createResolver } from "../src/music/sources.js";
import { makeTrack, Source, Via } from "../src/music/track.js";

const HLS = { url: "https://api-v2.soundcloud.com/media/soundcloud:tracks:1/a/stream/hls", format: { protocol: "hls", mime_type: "audio/mp4; codecs=\"mp4a.40.2\"" }, preset: "aac_160k", snipped: false };

// A SoundCloud API search result.
function sc(id, title, username, seconds, extra = {}) {
  return {
    kind: "track",
    id,
    title,
    user: { username },
    permalink_url: `https://soundcloud.com/${username.replace(/\W+/g, "").toLowerCase()}/${id}`,
    full_duration: Math.round(seconds * 1000),
    duration: Math.round(seconds * 1000),
    streamable: true,
    policy: "ALLOW",
    media: { transcodings: [HLS] },
    ...extra,
  };
}

const ok = (lookup, candidate) => expect(matchScore(lookup, candidate)).toBeGreaterThanOrEqual(MIN_SCORE);
const no = (lookup, candidate) => expect(matchScore(lookup, candidate)).toBeLessThan(MIN_SCORE);

const BLINDING = { title: "Blinding Lights", artist: "The Weeknd", durationMs: 200_040 };

describe("exact-recording matching", () => {
  it("refuses covers, versions and other songs that a loose match would play", () => {
    no(BLINDING, sc(1, "Blinding Lights", "Lena Sings", 201)); // an untagged cover: right title and length, wrong artist
    no(BLINDING, sc(2, "Blinding Lights (Piano Cover)", "Pianella Piano", 199.5));
    no(BLINDING, sc(3, "The Weeknd - Blinding Lights (Sped Up)", "speedsongs", 160));
    no(BLINDING, sc(4, "The Weeknd - Blinding Lights (sped up + reverb)", "nightcorehub", 200)); // right length, still sped up
    no(BLINDING, sc(5, "Blinding Lights (Slowed + Reverb)", "The Weeknd", 200));
    no(BLINDING, sc(6, "Blinding Lights (Live from the Super Bowl)", "The Weeknd", 201));
    no(BLINDING, sc(7, "Blinding Lights - Acoustic Version", "The Weeknd", 199)); // version hidden after " - "
    no(BLINDING, sc(8, "Blinding Lights (Chromatics Remix)", "The Weeknd", 200));
    no(BLINDING, sc(9, "Blinding Lights [Karaoke Version]", "Sing King", 200));
    no(BLINDING, sc(10, "Blinding Lights", "Karaoke Hits Covers", 200)); // a cover account
    no(BLINDING, sc(11, "Blinding Lights", "The Weeknd", 260)); // a minute longer: another recording
    no(BLINDING, sc(12, "Blinding Lights", "The Weeknd", 200 + (LENGTH_LIMIT_MS + 1000) / 1000));
    no(BLINDING, sc(13, "Save Your Tears", "The Weeknd", 200));
    no(BLINDING, sc(14, "Blinding Lights 1 Hour Loop", "The Weeknd", 3600));
  });

  it("accepts the artist's own upload, label uploads naming the artist, and run-together usernames", () => {
    ok(BLINDING, sc(20, "Blinding Lights", "The Weeknd", 200.1));
    ok(BLINDING, sc(21, "Blinding Lights", "theweekndofficial", 201));
    ok(BLINDING, sc(22, "The Weeknd - Blinding Lights (Official Audio)", "XO Records", 202));
    ok(BLINDING, sc(23, "Blinding Lights", "Republic Records", 200, { publisher_metadata: { artist: "The Weeknd" } }));
    // The artist's upload beats a re-upload, which beats nothing.
    const picked = bestOf(BLINDING, [sc(22, "The Weeknd - Blinding Lights (Official Audio)", "XO Records", 203), sc(20, "Blinding Lights", "The Weeknd", 200.1), sc(1, "Blinding Lights", "Lena Sings", 200)]);
    expect(picked.candidate.id).toBe(20);
  });

  it("plays the version the link names when it is one", () => {
    const live = { title: "Blinding Lights - Live", artist: "The Weeknd", durationMs: 215_000 };
    ok(live, sc(30, "Blinding Lights (Live)", "The Weeknd", 214));
    const remix = { title: "Levitating (feat. DaBaby) - The Blessed Madonna Remix", artist: "Dua Lipa, DaBaby", durationMs: 303_000 };
    ok(remix, sc(31, "Levitating (The Blessed Madonna Remix)", "Dua Lipa", 303));
    // …and not the plain one.
    const plain = { title: "Levitating (feat. DaBaby)", artist: "Dua Lipa, DaBaby", durationMs: 203_000 };
    no(plain, sc(32, "Levitating (The Blessed Madonna Remix)", "Dua Lipa", 203));
    ok(plain, sc(33, "Levitating feat. DaBaby", "Dua Lipa", 203.5));
    // A song whose own title has a "version" word keeps it.
    ok({ title: "Live and Let Die", artist: "Wings", durationMs: 192_000 }, sc(34, "Live and Let Die", "Paul McCartney & Wings", 192));
    ok({ title: "Remix (I Like The)", artist: "New Kids on the Block", durationMs: 236_000 }, sc(35, "Remix (I Like The)", "New Kids On The Block", 236));
  });

  it("matches any credited artist and remasters of the same length", () => {
    const underPressure = { title: "Under Pressure - Remastered 2011", artist: "Queen, David Bowie", durationMs: 248_000 };
    ok(underPressure, sc(40, "Under Pressure", "David Bowie", 248.5));
    expect(artistNames("Queen, David Bowie")).toEqual(["Queen, David Bowie", "Queen", "David Bowie"]);
    expect(artistNames("Simon & Garfunkel")).toContain("Simon & Garfunkel");
    ok({ title: "The Boxer", artist: "Simon & Garfunkel", durationMs: 308_000 }, sc(41, "The Boxer", "simonandgarfunkel", 308));
  });

  it("needs a known length, or the artist as uploader", () => {
    const noLength = { title: "Blinding Lights", artist: "The Weeknd", durationMs: null };
    ok(noLength, sc(50, "Blinding Lights", "The Weeknd", 200));
    no(noLength, sc(51, "The Weeknd - Blinding Lights", "musicfan99", 200)); // a re-upload of unknown length could be anything
  });

  it("trusts a matching ISRC over the words, and prefers it", () => {
    const lookup = { ...BLINDING, isrc: "USUG11904206" };
    const labelCopy = sc(60, "Blinding Lights - Single", "Republic Records", 200, { publisher_metadata: { isrc: "USUG11904206" } });
    expect(matchScore(lookup, labelCopy)).toBeGreaterThan(1);
    const sameWords = sc(61, "Blinding Lights", "The Weeknd", 200, { publisher_metadata: { isrc: "USUG12000001" } });
    expect(matchScore(lookup, sameWords)).toBeLessThan(matchScore(BLINDING, sameWords));
    expect(bestOf(lookup, [sameWords, labelCopy]).candidate.id).toBe(60);
    // An ISRC copied onto a 10-minute mix is refused.
    no(lookup, sc(62, "Blinding Lights", "dj", 600, { publisher_metadata: { isrc: "USUG11904206" } }));
    // Audius tracks carry it too (queue tracks).
    expect(matchScore(lookup, makeTrack({ title: "BL", artist: "someone", durationMs: 200_000, isrc: "US-UG1-19-04206" }))).toBeGreaterThan(1);
  });

  it("names the version tags it sees", () => {
    expect([...variantTags("Song (Sped Up + Reverb)")]).toEqual(["speed"]);
    expect([...variantTags("Song - Live at Wembley")]).toEqual(["live"]);
    expect([...variantTags("Song (In the Style of Band) [Karaoke]")].sort()).toEqual(["cover", "karaoke"]);
    expect(variantTags("Official Audio").size).toBe(0);
  });
});

describe("playing Spotify, Apple Music and Deezer links", () => {
  const spotifyTrack = (lookup) => makeTrack({ title: lookup.title, artist: lookup.artist, via: Via.SPOTIFY, lookup });

  it("plays the exact song, not the first cover SoundCloud lists", async () => {
    const soundcloud = { search: vi.fn(async () => [sc(1, "Blinding Lights", "Lena Sings", 200), sc(2, "Blinding Lights (Piano Cover)", "Pianella Piano", 200), sc(20, "Blinding Lights", "The Weeknd", 200.2)]) };
    const ready = await createResolver({ soundcloud, audius: null, catalogs: { isrcFor: async () => null } }).ready(spotifyTrack(BLINDING));
    expect(ready).toMatchObject({ source: Source.SOUNDCLOUD, stream: { id: 20 }, title: "Blinding Lights", artist: "The Weeknd" });
  });

  it("says no exact copy was found instead of playing a different version", async () => {
    const soundcloud = { search: async () => [sc(1, "Blinding Lights", "Lena Sings", 200), sc(3, "The Weeknd - Blinding Lights (Sped Up)", "speedsongs", 160)] };
    const audius = { search: async () => [makeTrack({ title: "Blinding Lights (cover)", artist: "someone", durationMs: 200_000, source: Source.AUDIUS, stream: { id: "a" } })] };
    await expect(createResolver({ soundcloud, audius, catalogs: { isrcFor: async () => null } }).ready(spotifyTrack(BLINDING))).rejects.toMatchObject({ reason: "no-match" });
  });

  it("uses the song's ISRC from Deezer to pick the label's copy", async () => {
    const soundcloud = { search: async () => [sc(60, "Blinding Lights", "Republic Records", 200, { publisher_metadata: { isrc: "USUG11904206" } }), sc(1, "Blinding Lights", "Lena Sings", 200)] };
    const catalogs = { isrcFor: vi.fn(async () => "USUG11904206") };
    const ready = await createResolver({ soundcloud, audius: null, catalogs }).ready(spotifyTrack(BLINDING));
    expect(ready).toMatchObject({ stream: { id: 60 }, lookup: { isrc: "USUG11904206" } });
    expect(catalogs.isrcFor).toHaveBeenCalledWith(BLINDING);
  });

  it("doesn't wait long for Deezer", async () => {
    vi.useFakeTimers();
    try {
      const soundcloud = { search: async () => [sc(20, "Blinding Lights", "The Weeknd", 200)] };
      const pending = createResolver({ soundcloud, audius: null, catalogs: { isrcFor: () => new Promise(() => {}) } }).ready(spotifyTrack(BLINDING));
      await vi.advanceTimersByTimeAsync(4_100);
      expect(await pending).toMatchObject({ stream: { id: 20 } });
    } finally {
      vi.useRealTimers();
    }
  });

  it("won't swap a SoundCloud link that fails for someone else's cover", async () => {
    const audius = { search: async () => [makeTrack({ title: "Blinding Lights", artist: "Lena Sings", durationMs: 200_000, source: Source.AUDIUS, stream: { id: "c" }, url: "https://audius.co/lena/bl" })] };
    const resolver = createResolver({ soundcloud: { search: async () => [] }, audius, bandcamp: { search: async () => [] }, jamendo: null, catalogs: { isrcFor: async () => null } });
    const failed = makeTrack({ title: "Blinding Lights", artist: "The Weeknd", durationMs: 200_040, source: Source.SOUNDCLOUD, url: "https://soundcloud.com/theweeknd/blinding-lights", stream: { id: 1 } });
    expect(await resolver.alternative(failed)).toBeNull();

    const sameSong = { search: async () => [makeTrack({ title: "Blinding Lights", artist: "The Weeknd", durationMs: 200_500, source: Source.AUDIUS, stream: { id: "w" }, url: "https://audius.co/weeknd/bl" })] };
    expect(await createResolver({ soundcloud: { search: async () => [] }, audius: sameSong, bandcamp: { search: async () => [] }, jamendo: null }).alternative(failed)).toMatchObject({ source: Source.AUDIUS, fallback: true });
  });
});

describe("ISRCs from Deezer", () => {
  it("reads a Deezer song's own ISRC, and looks one up for its album tracks", async () => {
    const fetchJson = vi.fn(async (url) => {
      if (url.endsWith("/track/3135556")) {
        return { id: 3135556, title: "Harder, Better, Faster, Stronger", isrc: "GBDUW0000059", duration: 224, artist: { name: "Daft Punk" }, link: "https://www.deezer.com/track/3135556" };
      }
      if (url.endsWith("/album/302127")) {
        return { title: "Discovery", tracks: { data: [{ id: 3135556, title: "Harder, Better, Faster, Stronger", duration: 224, artist: { name: "Daft Punk" } }] } };
      }
      return { error: { code: 800 } };
    });
    const catalogs = createCatalogs({ fetchJson });
    const single = (await catalogs.resolve({ via: Via.DEEZER, type: "track", id: "3135556" })).tracks[0];
    expect(single.lookup).toMatchObject({ isrc: "GBDUW0000059", deezerId: "3135556" });
    expect(await catalogs.isrcFor(single.lookup)).toBe("GBDUW0000059");

    const albumTrack = (await catalogs.resolve({ via: Via.DEEZER, type: "album", id: "302127" })).tracks[0];
    expect(albumTrack.lookup).toMatchObject({ isrc: null, deezerId: "3135556" });
    expect(await catalogs.isrcFor(albumTrack.lookup)).toBe("GBDUW0000059");
    await catalogs.isrcFor(albumTrack.lookup);
    expect(fetchJson.mock.calls.filter(([url]) => url.endsWith("/track/3135556"))).toHaveLength(2); // once for the song, once (cached) for the album track
  });

  it("finds a Spotify song's ISRC only from an exact Deezer match", async () => {
    const lookup = { title: "Blinding Lights", artist: "The Weeknd", durationMs: 200_040 };
    const search = (data) =>
      vi.fn(async (url) => (url.includes("/search?") ? { data } : url.endsWith("/track/908604612") ? { isrc: "USUG11904206" } : url.endsWith("/track/1") ? { isrc: "QZCOVER00001" } : null));
    const exact = search([
      { id: 1, title: "Blinding Lights", duration: 200, artist: { name: "Piano Covers Club" } },
      { id: 908604612, title: "Blinding Lights", duration: 200, artist: { name: "The Weeknd" } },
    ]);
    expect(await createCatalogs({ fetchJson: exact }).isrcFor(lookup)).toBe("USUG11904206");

    const onlyCovers = search([{ id: 1, title: "Blinding Lights", duration: 200, artist: { name: "Piano Covers Club" } }]);
    expect(await createCatalogs({ fetchJson: onlyCovers }).isrcFor(lookup)).toBeNull();

    const failing = vi.fn(async () => Promise.reject(new Error("down")));
    expect(await createCatalogs({ fetchJson: failing }).isrcFor(lookup)).toBeNull();
    expect(await createCatalogs({ fetchJson: failing }).isrcFor({ title: "x", artist: "y", durationMs: null })).toBeNull();
  });
});
