// Music players: one per server that's playing, each with its voice
// connection, queue and "Now playing" message. Nothing is saved: a restart
// ends every session.
//
// Voice uses @discordjs/voice, which speaks Discord's end-to-end encrypted
// voice (DAVE, required since March 2026). See music/stream.js for the audio.
//
// The bot leaves when the queue is done or nobody is listening, after the
// server's leaveAfterMinutes (music/config.js). While nobody is listening the
// song pauses, and carries on if someone comes back first.
//
// MUSIC_MAX_PLAYERS caps how many servers can play at once (25 by default),
// so a small VPS isn't overrun.

import {
  AudioPlayerStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnectionStatus,
} from "@discordjs/voice";
import { ChannelType, GatewayRequestChannelInfoField } from "discord.js";
import { pickLanguage, translate } from "../i18n/i18n.js";
import { markOwnVoiceStatus } from "../logs/recentIds.js";
import { ProFeature } from "../dashboard/public/proFeatures.js";
import { hasFeature, limitOf } from "../plans/plans.js";
import { derivedSetting, Setting } from "../settings/guildSettings.js";
import { sendCard } from "../messages/cards.js";
import { canPost, deleteMessage } from "../utils/rateLimits.js";
import { canSetStatus, statusLine } from "./channelStatus.js";
import { normalizeMusic } from "./config.js";
import { filterSpeed } from "./filters.js";
import { MusicError } from "./net.js";
import { nowPlayingMessage } from "./nowPlaying.js";
import { createRadio } from "./radio.js";
import { createResolver } from "./sources.js";
import { voiceBitrate } from "./quality.js";
import { openAudio as defaultOpenAudio } from "./stream.js";

const JOIN_TIMEOUT_MS = 20_000;
const RECONNECT_MS = 5_000;
// A song that ends this soon after starting failed (a broken link, say).
const FAILED_WITHIN_MS = 1_500;
// Songs that can't play are skipped; the music stops only after this many in
// a row (a long Spotify playlist can have several with no free copy).
const MAX_FAILURES_IN_A_ROW = 12;
// Songs that can be looked for in another library when their audio won't load.
const LIBRARY_SOURCES = new Set(["soundcloud", "audius", "bandcamp", "jamendo"]);
// Skipped songs within this long are listed in one message, not one each.
const SKIP_NOTE_MS = 2 * 60_000;
const SKIP_NOTE_LINES = 10;
// Songs kept for /music back.
const MAX_HISTORY = 20;
// How long to wait for Discord to say which voice channels have a status.
const CHANNEL_INFO_MS = 5_000;
export const DEFAULT_MAX_PLAYERS = 25;

// The voice functions, swappable in tests.
export const discordVoice = { joinVoiceChannel, createAudioPlayer, createAudioResource, entersState };

const humansIn = (channel) => (channel?.members ? [...channel.members.values()].filter((member) => !member.user?.bot).length : 0);

// Options: guildSettings, logger, forcedLanguage; resolver, radio, voice,
// openAudio, maxPlayers and setTimer/clearTimer for tests.
export function createMusic({
  guildSettings,
  logger,
  forcedLanguage,
  resolver = null,
  radio = createRadio(),
  voice = discordVoice,
  openAudio = defaultOpenAudio,
  maxPlayers = Number(process.env.MUSIC_MAX_PLAYERS) || DEFAULT_MAX_PLAYERS,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  resolver ??= createResolver({ logger });
  const players = new Map();
  const settingsFor = (guildId) => derivedSetting(guildSettings, guildId, Setting.MUSIC, normalizeMusic);

  class GuildPlayer {
    queue = [];
    current = null;
    loop = "off";
    paused = false;
    // Songs already played, oldest first (for /music back and autoplay).
    history = [];
    // When the queue runs out, add a related SoundCloud song (/music autoplay).
    autoplay = false;
    // The audio filter (music/filters.js).
    filter = "off";
    // Who voted to skip the song playing.
    votes = new Set();
    // Paused because nobody was listening (resumes when someone comes back).
    autoPaused = false;
    failures = 0;
    #audio = null;
    #resource = null;
    #nowPlaying = null;
    #leaveTimer = null;
    #chain = Promise.resolve();
    #skipping = false;
    #destroyed = false;
    #startedAt = 0;
    // Where the song playing started (after a seek), in ms.
    #offsetMs = 0;
    // The next song chosen by back, seek or replay instead of the queue:
    // { track, startMs, backward, refresh }.
    #forced = null;
    // The last "Couldn't play" message, added to while songs keep failing.
    #skipNote = null;
    // The status the bot gave the voice channel (music/channelStatus.js), or
    // null. A status someone wrote themselves is never replaced or cleared.
    #status = null;
    // Discord refused a status: not tried again this session.
    #statusRefused = false;

    constructor({ guild, channel, textChannel }) {
      this.guild = guild;
      this.guildId = guild.id;
      this.channelId = channel.id;
      this.textChannel = textChannel ?? null;
      this.volume = settingsFor(guild.id).defaultVolume;
      this.audioPlayer = voice.createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
      this.audioPlayer.on("error", (error) => logger.warn("A song stopped with an error", { guildId: this.guildId, error: error?.message }));
      this.audioPlayer.on("stateChange", (before, after) => {
        if (before.status !== AudioPlayerStatus.Idle && after.status === AudioPlayerStatus.Idle) {
          this.#serial(() => this.#finished(before.resource));
        }
      });
    }

    get language() {
      return pickLanguage(this.guild.preferredLocale, forcedLanguage);
    }

    get settings() {
      return settingsFor(this.guildId);
    }

    get voiceChannel() {
      return this.guild.channels.cache.get(this.channelId) ?? null;
    }

    // Encodes at the voice channel's bitrate (music/quality.js voiceBitrate),
    // read again for each song so a changed channel bitrate is picked up.
    #applyBitrate() {
      try {
        this.#resource?.encoder?.setBitrate?.(voiceBitrate(this.voiceChannel?.bitrate));
      } catch (error) {
        logger?.warn?.("Couldn't set the music bitrate", { error: error?.message });
      }
    }

    get destroyed() {
      return this.#destroyed;
    }

    // What the commands and the "Now playing" message show.
    state() {
      return {
        guildId: this.guildId,
        channelId: this.channelId,
        current: this.current,
        queue: this.queue,
        loop: this.loop,
        paused: this.paused,
        volume: this.volume,
        positionMs: this.positionMs,
        history: this.history,
        autoplay: this.autoplay,
        filter: this.filter,
      };
    }

    // Where the song playing is, in ms of the song (a filter can play it faster).
    get positionMs() {
      return Math.round(this.#offsetMs + (this.#resource?.playbackDuration ?? 0) * filterSpeed(this.filter));
    }

    // People in the channel, not counting bots.
    get listeners() {
      return humansIn(this.voiceChannel);
    }

    // Runs player changes one at a time, so a skip and a song ending can't both start the next song.
    #serial(task) {
      this.#chain = this.#chain.then(task).catch((error) => logger.error("The music player crashed", { guildId: this.guildId, error }));
      return this.#chain;
    }

    async connect() {
      const channel = this.voiceChannel;
      this.connection = voice.joinVoiceChannel({ channelId: this.channelId, guildId: this.guildId, adapterCreator: this.guild.voiceAdapterCreator, selfDeaf: true });
      this.connection.on("stateChange", (before, after) => {
        if (after.status === VoiceConnectionStatus.Disconnected) {
          // Moved by someone (it reconnects on its own) or kicked from the channel.
          Promise.race([
            voice.entersState(this.connection, VoiceConnectionStatus.Signalling, RECONNECT_MS),
            voice.entersState(this.connection, VoiceConnectionStatus.Connecting, RECONNECT_MS),
          ]).catch(() => this.destroy());
        } else if (after.status === VoiceConnectionStatus.Destroyed) {
          this.destroy();
        }
      });
      this.connection.subscribe(this.audioPlayer);
      this.#learnStatuses();
      try {
        await voice.entersState(this.connection, VoiceConnectionStatus.Ready, JOIN_TIMEOUT_MS);
      } catch {
        this.destroy();
        throw new MusicError("cant-join", "Couldn't connect to the voice channel.");
      }
      // A Stage: the bot asks to speak (it becomes a speaker with Mute Members, else it requests to).
      if (channel?.type === ChannelType.GuildStageVoice) {
        await this.guild.members.me?.voice?.setSuppressed(false).catch(() => this.guild.members.me?.voice?.setRequestToSpeak?.(true).catch(() => {}));
      }
    }

    // Adds tracks (to the end, or next). Starts playing if nothing is.
    // Returns how many were added (the queue has a size limit).
    add(tracks, { next = false, requestedBy }) {
      // Never more than the server's plan allows, even if a bigger size is saved (Pro ended).
      const room = Math.max(0, Math.min(this.settings.maxQueue, limitOf(this.guildId, "musicQueue")) - this.queue.length);
      const added = tracks.slice(0, room).map((track) => ({ ...track, requestedBy }));
      if (next) {
        this.queue.unshift(...added);
      } else {
        this.queue.push(...added);
      }
      if (added.length > 0 && !this.current) {
        this.#cancelLeave();
        this.#serial(() => this.#playNext());
      } else if (added.length > 0) {
        this.#refreshNowPlaying();
      }
      return added.length;
    }

    async #playNext() {
      if (this.#destroyed) {
        return;
      }
      const previous = this.current;
      const forced = this.#forced;
      this.#forced = null;
      let next;
      if (forced) {
        next = forced.track;
      } else if (previous && this.loop === "track" && !this.#skipping) {
        next = previous;
      } else {
        if (previous && this.loop === "queue") {
          this.queue.push(previous);
        }
        next = this.queue.shift() ?? null;
      }
      if (previous && next !== previous && !forced?.backward) {
        this.#remember(previous);
      }
      if (!next && previous && this.autoplay) {
        next = await this.#related(previous);
      }
      this.#skipping = false;
      if (next !== previous || !forced) {
        this.votes.clear();
      }
      this.current = next;
      this.paused = false;
      this.#offsetMs = forced?.startMs ?? 0;
      if (!next) {
        this.#showStatus(null);
        await this.#clearNowPlaying();
        this.#scheduleLeave("done");
        return;
      }
      this.#cancelLeave();
      // A skip while a song was still loading: the old audio can't be left running.
      this.#audio?.stop();
      this.#audio = null;
      this.#resource = null;
      try {
        const ready = await resolver.ready(next);
        if (this.#destroyed || this.current !== next) {
          return;
        }
        this.current = { ...ready, id: next.id, requestedBy: next.requestedBy };
        this.#audio = await openAudio(this.current, { soundcloud: resolver.soundcloud, bandcamp: resolver.bandcamp, audius: resolver.audius, logger, startMs: this.#offsetMs, filter: this.filter });
        if (this.#destroyed) {
          this.#audio.stop();
          return;
        }
        this.#resource = voice.createAudioResource(this.#audio.stream, { inputType: StreamType.Raw, inlineVolume: true, metadata: this.current });
        this.#resource.volume?.setVolume(this.volume / 100);
        this.#applyBitrate();
        this.audioPlayer.play(this.#resource);
        this.#startedAt = Date.now();
        this.#showStatus(this.current);
        if (forced?.refresh && this.#nowPlaying) {
          this.#refreshNowPlaying();
        } else {
          await this.#announce();
        }
      } catch (error) {
        // The ready copy (with its source), so another copy can be looked for.
        await this.#failed(this.current?.id === next.id ? this.current : next, error);
      }
    }

    async #finished(resource) {
      if (this.#destroyed || resource !== this.#resource) {
        return;
      }
      const audio = this.#audio;
      this.#audio = null;
      this.#resource = null;
      audio?.stop();
      const playedMs = resource?.playbackDuration ?? 0;
      if (!this.#skipping && this.current && this.#offsetMs === 0 && playedMs < FAILED_WITHIN_MS && Date.now() - this.#startedAt < 30_000) {
        logger.warn("A song failed to play", { guildId: this.guildId, source: this.current.source, ffmpeg: audio?.errors?.join(" | ") });
        const failed = this.current;
        // Don't loop a song that can't play.
        if (this.loop === "track") {
          this.#skipping = true;
        }
        await this.#failed(failed, new MusicError("unreachable", "The audio stopped right away."), { alreadyCurrent: true });
        return;
      }
      this.failures = 0;
      await this.#playNext();
    }

    async #failed(track, error, { alreadyCurrent = false } = {}) {
      const reason = error instanceof MusicError ? error.reason : "unreachable";
      // The exact cause (like "api-v2.soundcloud.com answered 404.") goes in the log.
      logger.warn("Couldn't start a song", { guildId: this.guildId, source: track.source ?? track.via, reason, error: error instanceof MusicError ? error.message : error });
      const isCurrent = () => alreadyCurrent || this.current === track || this.current?.id === track.id;
      // A library song whose audio wouldn't load: play the same song from
      // another library instead (once), before skipping it.
      if (!track.fallback && reason !== "no-ffmpeg" && LIBRARY_SOURCES.has(track.source) && typeof resolver.alternative === "function" && isCurrent()) {
        const other = await resolver.alternative(track).catch(() => null);
        if (this.#destroyed) {
          return;
        }
        if (other && isCurrent()) {
          logger.info?.("Playing another copy of a song that wouldn't load", { guildId: this.guildId, from: track.source, to: other.source, url: other.url });
          this.queue.unshift({ ...other, requestedBy: track.requestedBy });
          this.#skipping = true;
          await this.#playNext();
          return;
        }
      }
      this.failures += 1;
      await this.#noteSkipped(translate(this.language, "musicSkippedBroken", { title: track.title, reason: translate(this.language, `musicError_${reason}`) }));
      if (this.failures >= MAX_FAILURES_IN_A_ROW) {
        await this.#say(translate(this.language, "musicTooManyFailures"));
        this.destroy();
        return;
      }
      if (alreadyCurrent || this.current === track || this.current?.id === track.id) {
        this.#skipping = true;
        await this.#playNext();
      }
    }

    // Lists a skipped song: in the last skip message while it's recent and
    // not too long, else in a new one, so a playlist with many songs that
    // can't play doesn't flood the channel.
    async #noteSkipped(line) {
      const note = this.#skipNote;
      if (note?.message && Date.now() - note.at < SKIP_NOTE_MS && note.lines.length < SKIP_NOTE_LINES) {
        note.lines.push(line);
        note.at = Date.now();
        await note.message.edit({ content: note.lines.join("\n").slice(0, 2000), allowedMentions: { parse: [] } }).catch(() => {
          this.#skipNote = null;
        });
        return;
      }
      const message = await this.#say(line);
      this.#skipNote = message ? { message, lines: [line], at: Date.now() } : null;
    }

    // Posts a note in the channel /play was used in (when the bot may).
    async #say(content) {
      if (!this.textChannel || !canPost(this.textChannel)) {
        return null;
      }
      return this.textChannel.send({ content, allowedMentions: { parse: [] } }).catch(() => null);
    }

    async #announce() {
      await this.#clearNowPlaying();
      if (!this.settings.announce || !this.textChannel || !canPost(this.textChannel, { embeds: true })) {
        return;
      }
      this.#nowPlaying = await sendCard((message) => this.textChannel.send(message), this.nowPlaying()).catch((error) => {
        logger.warn("Couldn't post the now playing message", { guildId: this.guildId, error: error?.message });
        return null;
      });
    }

    nowPlaying() {
      return nowPlayingMessage(this.state(), { language: this.language, guildSettings });
    }

    // Brings the "Now playing" message up to date (pause, loop, queue size).
    #refreshNowPlaying() {
      const shown = this.#nowPlaying;
      if (shown && this.current) {
        sendCard((message) => shown.edit(message), this.nowPlaying()).catch(() => {
          if (this.#nowPlaying === shown) {
            this.#nowPlaying = null;
          }
        });
      }
    }

    // Called when a button already updated the message itself.
    nowPlayingUpdated(message) {
      this.#nowPlaying = message ?? this.#nowPlaying;
    }

    async #clearNowPlaying() {
      const message = this.#nowPlaying;
      this.#nowPlaying = null;
      if (message) {
        await deleteMessage(message).catch(() => message.edit({ components: [] }).catch(() => {}));
      }
    }

    // Asks Discord which voice channels have a status already, so the first
    // song doesn't replace one a member wrote (discord.js only learns of a
    // status when it changes, or when asked).
    #learnStatuses() {
      if (!this.settings.channelStatus || typeof this.guild.requestChannelInfo !== "function") {
        return;
      }
      this.guild.requestChannelInfo({ fields: [GatewayRequestChannelInfoField.Status], time: CHANNEL_INFO_MS }).catch(() => {});
    }

    // Shows `track` as the voice channel's status, or (null) takes the bot's
    // status away again. Never throws, and nothing has to wait for it: the
    // promise it returns is only for a shutdown, which lets the request finish.
    #showStatus(track) {
      const channel = this.voiceChannel;
      const text = track && this.settings.channelStatus ? statusLine(track) : null;
      const mine = this.#status;
      // Nothing of the bot's to take away, or the same song again (loop).
      if (text === mine || this.#statusRefused || !canSetStatus(channel)) {
        return Promise.resolve();
      }
      // Someone wrote a status of their own: it stays.
      if (channel.status && channel.status !== mine) {
        this.#status = null;
        return Promise.resolve();
      }
      this.#status = text;
      markOwnVoiceStatus(channel.id, text);
      return channel.setStatus(text).catch((error) => {
        this.#status = null;
        this.#statusRefused = true;
        logger.warn("Couldn't set the voice channel's status", { guildId: this.guildId, error: error?.message });
      });
    }

    // The bot was moved to another voice channel: its status moves with it.
    moved(channelId) {
      if (channelId === this.channelId) {
        return;
      }
      this.#showStatus(null);
      // Whatever became of it there, the new channel has none of the bot's yet.
      this.#status = null;
      this.channelId = channelId;
      this.#showStatus(this.current);
    }

    #remember(track) {
      this.history.push(track);
      this.history.splice(0, Math.max(0, this.history.length - MAX_HISTORY));
    }

    // A SoundCloud song related to the last one, not played lately, or null.
    async #related(previous) {
      if (previous.source !== "soundcloud" || typeof resolver.related !== "function") {
        return null;
      }
      try {
        const key = (track) => track.url ?? `${track.artist}|${track.title}`;
        const played = new Set([...this.history, previous].map(key));
        const found = await resolver.related(previous.stream.id);
        const pick = found.find((track) => !played.has(key(track)));
        return pick ? { ...pick, requestedBy: null, autoplay: true } : null;
      } catch (error) {
        logger.warn("Couldn't find a song for autoplay", { guildId: this.guildId, error: error?.message });
        return null;
      }
    }

    // Starts `track` now (back, seek, replay), stopping the song playing.
    #jump(forced) {
      this.#forced = forced;
      this.#skipping = true;
      if (this.#resource) {
        this.audioPlayer.stop(true);
      } else {
        this.#serial(() => this.#playNext());
      }
    }

    // Plays the song before this one again. The one playing goes back to the
    // front of the queue. Returns the song, or null when there's none.
    back() {
      const previous = this.history.pop();
      if (!previous) {
        return null;
      }
      if (this.current) {
        this.queue.unshift(this.current);
      }
      this.#jump({ track: previous, backward: true });
      return previous;
    }

    // Jumps to a time in the song playing. Returns false for radio and live streams.
    seek(ms) {
      if (!Number.isFinite(ms)) {
        return false;
      }
      if (!this.current || this.current.live || !this.current.source) {
        return false;
      }
      const start = Math.max(0, Math.min(ms, Math.max(0, (this.current.durationMs ?? Infinity) - 5000)));
      this.#jump({ track: this.current, startMs: start, backward: true, refresh: true });
      return true;
    }

    // Skips to a queue position, dropping the songs before it. Returns the song, or null.
    skipTo(position) {
      if (position < 1 || position > this.queue.length) {
        return null;
      }
      const skipped = this.queue.splice(0, position - 1);
      if (this.loop === "queue") {
        this.queue.push(...skipped);
      }
      const target = this.queue[0];
      this.skip();
      return target;
    }

    // Removes songs added twice (same link, or same title without one). Returns how many.
    removeDuplicates() {
      const seen = new Set(this.current ? [this.current.url ?? this.current.title] : []);
      const before = this.queue.length;
      this.queue = this.queue.filter((track) => {
        const key = track.url ?? `${track.artist}|${track.title}`;
        if (seen.has(key)) {
          return false;
        }
        seen.add(key);
        return true;
      });
      this.#refreshNowPlaying();
      return before - this.queue.length;
    }

    // Removes songs added by people no longer in the voice channel. Returns how many.
    removeAbsent() {
      const here = new Set([...(this.voiceChannel?.members?.keys() ?? [])]);
      const before = this.queue.length;
      this.queue = this.queue.filter((track) => !track.requestedBy || here.has(track.requestedBy));
      this.#refreshNowPlaying();
      return before - this.queue.length;
    }

    // Moves `ms` forward (or back, when negative) in the song playing.
    // Returns where it went, or null for radio and live streams.
    forward(ms) {
      if (!this.current || this.current.live) {
        return null;
      }
      const target = Math.max(0, this.positionMs + ms);
      return this.seek(target) ? Math.min(target, Math.max(0, (this.current.durationMs ?? Infinity) - 5000)) : null;
    }

    // Changes the audio filter; the song playing carries on from where it was.
    setFilter(name) {
      if (name === this.filter) {
        return;
      }
      const at = this.current && !this.current.live ? this.positionMs : 0;
      this.filter = name;
      if (this.current) {
        this.#jump({ track: this.current, startMs: at, backward: true, refresh: true });
      }
    }

    // Counts a vote to skip the song playing. `needed` is how many votes
    // skip it (`percent` of the listeners). Returns { votes, needed, skipped }.
    voteSkip(userId, percent) {
      if (!this.current) {
        return { votes: 0, needed: 0, skipped: false };
      }
      this.votes.add(userId);
      const here = new Set([...(this.voiceChannel?.members?.keys() ?? [])]);
      for (const voter of this.votes) {
        if (here.size > 0 && !here.has(voter)) {
          this.votes.delete(voter);
        }
      }
      const needed = Math.max(1, Math.ceil((this.listeners * percent) / 100));
      const votes = this.votes.size;
      const skipped = votes >= needed && this.skip();
      return { votes, needed, skipped };
    }

    setAutoplay(on) {
      this.autoplay = on;
      this.#refreshNowPlaying();
    }

    skip() {
      if (!this.current) {
        return false;
      }
      this.#skipping = true;
      if (this.#resource) {
        this.audioPlayer.stop(true);
      } else {
        this.#serial(() => this.#playNext());
      }
      return true;
    }

    pause() {
      if (!this.current || this.paused) {
        return false;
      }
      this.paused = this.audioPlayer.pause(true);
      this.autoPaused = false;
      this.#refreshNowPlaying();
      return this.paused;
    }

    resume() {
      if (!this.current || !this.paused) {
        return false;
      }
      this.paused = !this.audioPlayer.unpause();
      this.autoPaused = false;
      this.#refreshNowPlaying();
      return !this.paused;
    }

    setLoop(mode) {
      this.loop = mode;
      this.#refreshNowPlaying();
    }

    setVolume(percent) {
      this.volume = percent;
      this.#resource?.volume?.setVolume(percent / 100);
      this.#refreshNowPlaying();
    }

    shuffle() {
      for (let index = this.queue.length - 1; index > 0; index -= 1) {
        const other = Math.floor(Math.random() * (index + 1));
        [this.queue[index], this.queue[other]] = [this.queue[other], this.queue[index]];
      }
      this.#refreshNowPlaying();
    }

    // Removes the song at a queue position (1 = next). Returns it, or null.
    remove(position) {
      const [removed] = position >= 1 && position <= this.queue.length ? this.queue.splice(position - 1, 1) : [];
      this.#refreshNowPlaying();
      return removed ?? null;
    }

    // Moves a song from one queue position to another. Returns it, or null.
    move(from, to) {
      if (from < 1 || from > this.queue.length || to < 1 || to > this.queue.length) {
        return null;
      }
      const [track] = this.queue.splice(from - 1, 1);
      this.queue.splice(to - 1, 0, track);
      return track;
    }

    clear() {
      const count = this.queue.length;
      this.queue = [];
      this.#refreshNowPlaying();
      return count;
    }

    // Someone joined or left the bot's channel.
    listenersChanged() {
      if (this.#destroyed) {
        return;
      }
      if (humansIn(this.voiceChannel) === 0) {
        if (this.current && !this.paused) {
          this.paused = this.audioPlayer.pause(true);
          this.autoPaused = this.paused;
          this.#refreshNowPlaying();
        }
        this.#scheduleLeave("empty");
      } else {
        if (this.autoPaused) {
          this.resume();
        }
        if (this.current) {
          this.#cancelLeave();
        }
      }
    }

    #scheduleLeave(reason) {
      this.#cancelLeave();
      // 24/7: the bot stays (it still pauses while nobody is listening).
      if (this.settings.stay247 && hasFeature(this.guildId, ProFeature.MUSIC_247)) {
        return;
      }
      const minutes = this.settings.leaveAfterMinutes;
      const leave = () => {
        if (this.settings.announce) {
          this.#say(translate(this.language, reason === "empty" ? "musicLeftEmpty" : "musicLeftDone", { channel: `<#${this.channelId}>` }));
        }
        this.destroy();
      };
      if (minutes === 0) {
        leave();
        return;
      }
      this.#leaveTimer = setTimer(leave, minutes * 60_000);
      this.#leaveTimer?.unref?.();
    }

    #cancelLeave() {
      if (this.#leaveTimer) {
        clearTimer(this.#leaveTimer);
        this.#leaveTimer = null;
      }
    }

    // Stops everything and leaves the channel. Returns a promise that
    // settles once the voice channel's status is cleared (for a shutdown;
    // nothing else needs to wait).
    destroy() {
      if (this.#destroyed) {
        return Promise.resolve();
      }
      this.#destroyed = true;
      this.#cancelLeave();
      // Before leaving: afterwards Discord wants Manage Channels for it too.
      const statusCleared = this.#showStatus(null);
      this.queue = [];
      this.current = null;
      this.#audio?.stop();
      this.#audio = null;
      this.audioPlayer.stop(true);
      if (this.connection && this.connection.state?.status !== VoiceConnectionStatus.Destroyed) {
        try {
          this.connection.destroy();
        } catch {
          // Already gone.
        }
      }
      this.#clearNowPlaying();
      if (players.get(this.guildId) === this) {
        players.delete(this.guildId);
      }
      return statusCleared;
    }
  }

  return {
    resolver,
    radio,

    get(guildId) {
      const player = players.get(guildId);
      return player && !player.destroyed ? player : null;
    },

    get count() {
      return players.size;
    },

    // The server's player, joining `channel` first if there's none.
    // Throws MusicError("busy") when too many servers are playing.
    async join({ guild, channel, textChannel }) {
      const existing = this.get(guild.id);
      if (existing) {
        if (textChannel) {
          existing.textChannel = textChannel;
        }
        return existing;
      }
      if (players.size >= maxPlayers) {
        throw new MusicError("busy", "Too many servers are playing music right now.");
      }
      const player = new GuildPlayer({ guild, channel, textChannel });
      players.set(guild.id, player);
      await player.connect();
      return player;
    },

    // Keeps players in step with their channel: the bot moved or kicked,
    // listeners coming and going.
    voiceStateUpdate(before, after) {
      const guildId = after?.guild?.id ?? before?.guild?.id;
      const player = guildId && this.get(guildId);
      if (!player) {
        return;
      }
      const botId = player.guild.members.me?.id ?? player.guild.client?.user?.id;
      if (after.id === botId) {
        if (!after.channelId) {
          player.destroy();
          return;
        }
        player.moved(after.channelId);
        player.listenersChanged();
        return;
      }
      if (before.channelId === player.channelId || after.channelId === player.channelId) {
        player.listenersChanged();
      }
    },

    // A server removed the bot.
    guildDeleted(guildId) {
      this.get(guildId)?.destroy();
    },

    // Ends every session (the bot is shutting down). The promise settles
    // once the voice channels' statuses are cleared.
    async stopAll() {
      await Promise.allSettled([...players.values()].map((player) => player.destroy()));
    },
  };
}
