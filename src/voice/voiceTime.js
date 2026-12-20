// Counts how long each member spends in voice channels, per server, whether
// or not leveling is on. On unless a server switches it off (Setting.VOICE_TIME).
//
// What counts: being connected to a voice or stage channel, alone or not,
// muted or not. What doesn't: the server's AFK channel, and bots.
//
// A member's stay is kept in memory from the moment they join; the time is
// written to the database when they leave or move, and once a minute for
// everyone still connected, so a crash loses a minute at most. The same
// minute check picks up people who were already connected when the bot
// started, and servers that switched tracking on.

import { Setting } from "../settings/guildSettings.js";
import { servedGuilds } from "../guilds/guildScope.js";

export const VOICE_TIME_TICK_MS = 60 * 1000;
// Members the bot doesn't know yet (connected before it started) are looked
// up a few at a time, so a big server can't cause a burst of requests.
const LOOKUPS_PER_CHECK = 20;

export const voiceTimeOn = (guildSettings, guildId) => guildSettings.get(guildId, Setting.VOICE_TIME) !== false;

// "3d 4h 12m": days, hours and minutes, leaving out what's zero. Under a
// minute it's "0m", so a total never looks more exact than it is.
export function formatVoiceTime(ms) {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  const parts = [
    [Math.floor(minutes / 1440), "d"],
    [Math.floor((minutes % 1440) / 60), "h"],
    [minutes % 60, "m"],
  ].filter(([amount]) => amount > 0);
  return parts.map(([amount, unit]) => `${amount}${unit}`).join(" ") || "0m";
}

// Options: guildSettings, store (VoiceTimeStore), logger, now
export function createVoiceTime({ guildSettings, store, logger, now = Date.now }) {
  const enabled = (guildId) => voiceTimeOn(guildSettings, guildId);
  // "<server>:<member>" -> { guildId, userId, userTag, since }: since when their
  // stay hasn't been saved yet.
  const stays = new Map();
  const keyOf = (guildId, userId) => `${guildId}:${userId}`;

  // Whether the voice state is somewhere that counts. `undefined` when the
  // bot can't tell yet because it doesn't know the member (is it a bot?).
  function counts(state) {
    const guild = state?.guild;
    if (!guild || !state.channelId || state.channelId === guild.afkChannelId) {
      return false;
    }
    const user = state.member?.user ?? guild.client?.users?.cache?.get(state.id);
    return user ? !user.bot : undefined;
  }

  // Saves what a stay has gathered so far and starts counting again from now.
  function save(stay, time) {
    const ms = time - stay.since;
    stay.since = time;
    if (ms > 0) {
      store.add({ guildId: stay.guildId, userId: stay.userId, userTag: stay.userTag, ms, now: time });
    }
  }

  function close(key, time) {
    const stay = stays.get(key);
    if (stay) {
      stays.delete(key);
      save(stay, time);
    }
  }

  function open(state, time) {
    const key = keyOf(state.guild.id, state.id);
    if (!stays.has(key)) {
      const user = state.member?.user ?? state.guild.client?.users?.cache?.get(state.id);
      stays.set(key, { guildId: state.guild.id, userId: state.id, userTag: user?.username ?? null, since: time });
    }
  }

  // A member joined, left or moved between voice channels (or muted, which
  // changes nothing here).
  function voiceStateUpdate(before, after) {
    const guild = after?.guild ?? before?.guild;
    const userId = after?.id ?? before?.id;
    if (!guild || !userId) {
      return;
    }
    const key = keyOf(guild.id, userId);
    const time = now();
    if (!enabled(guild.id) || counts(after) !== true) {
      close(key, time);
      return;
    }
    open(after, time);
  }

  // One server's minute check: saves everyone's time so far, drops stays that
  // ended without an event, and starts counting people the events missed.
  async function check(guild) {
    const time = now();
    const on = enabled(guild.id);
    const here = new Set();
    let lookups = 0;
    if (on) {
      for (const state of guild.voiceStates?.cache?.values?.() ?? []) {
        let counted = counts(state);
        if (counted === undefined && lookups < LOOKUPS_PER_CHECK) {
          lookups += 1;
          const member = await guild.members.fetch(state.id).catch(() => null);
          // They may have left the channel while the bot was asking.
          counted = member && guild.voiceStates.cache.get(state.id)?.channelId === state.channelId ? !member.user?.bot : false;
        }
        if (counted === true) {
          here.add(keyOf(guild.id, state.id));
          open(state, now());
        }
      }
    }
    for (const [key, stay] of stays) {
      if (stay.guildId !== guild.id) {
        continue;
      }
      if (here.has(key)) {
        save(stay, Math.max(time, stay.since));
      } else if (on) {
        // Gone without an event (a missed one, or the member was removed).
        close(key, time);
      } else {
        // Switched off: what wasn't saved yet isn't.
        stays.delete(key);
      }
    }
  }

  // Saves every open stay up to now. Stays remain open.
  function flush() {
    const time = now();
    for (const stay of stays.values()) {
      save(stay, time);
    }
  }

  let timer;
  let running = false;

  async function checkAll(client) {
    if (running) {
      return;
    }
    running = true;
    try {
      const served = new Set();
      for (const guild of servedGuilds(client)) {
        served.add(guild.id);
        await check(guild).catch((error) => logger.error("Counting voice time crashed", { guildId: guild.id, error }));
      }
      // Servers the bot left, or that another bot process took over.
      const time = now();
      for (const [key, stay] of stays) {
        if (!served.has(stay.guildId)) {
          close(key, time);
        }
      }
    } finally {
      running = false;
    }
  }

  function start(client) {
    clearInterval(timer);
    // Right away for the people already connected, then every minute.
    void checkAll(client);
    timer = setInterval(() => void checkAll(client), VOICE_TIME_TICK_MS);
    timer.unref?.();
  }

  // On shutdown: saves what's open and forgets it.
  function stop() {
    clearInterval(timer);
    timer = undefined;
    flush();
    stays.clear();
  }

  // The member's total right now: what's saved plus their stay in progress.
  function totalFor(guildId, userId) {
    const stay = stays.get(keyOf(guildId, userId));
    return store.totalFor(guildId, userId) + (stay ? Math.max(0, now() - stay.since) : 0);
  }

  return { voiceStateUpdate, check, checkAll, flush, start, stop, totalFor, isOn: (guildId) => enabled(guildId) };
}
