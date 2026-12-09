// Rabble's little extras: the butterfly loader shown while a page loads, and a
// handful of harmless easter eggs. Everything here is decoration:
//   - hidden from screen readers (aria-hidden), apart from the short messages a
//     person triggers on purpose and the "still loading" notice,
//   - never catches clicks meant for the page (pointer-events: none),
//   - never touches saved settings or forms (found secrets are saved with the
//     Discord account that is logged in, see "Found secrets" below),
//   - stays still when the person asked for less motion (the device setting or
//     Appearance > Motion).
//
// Used by app.js (landing page, guide, dashboard) and funPage.js (Terms,
// Privacy and the 404 page).
//
// The secrets, and how to find them:
//   konami     ↑ ↑ ↓ ↓ ← → ← → B A anywhere: a swarm of butterflies.
//   logo       Click the Rabble logo 5 times quickly: unlocks the Monarch style.
//   flutter    Type "flutter" (not in a text box): a butterfly follows the pointer.
//   search     Search for "butterfly" in any search box: one lands on it.
//   season     On special days a badge sits on the logo; click it.
//   game       The 404 page: catch 5 butterflies in one round.
//   fineprint  Triple-click "Last updated" on the Terms or Privacy page.
//   loader     Click the loading butterfly 10 times while a page loads.
//   night      Between midnight and 5 AM a moon sits on the logo; click it.
//   rainbow    Type "rabble" (not in a text box): the logo goes rainbow.
//   indecisive Switch between light and dark 6 times within 10 seconds.
//   polyglot   Try all 7 languages in one visit.
//   pulse      Double-click the bot's Online/Offline badge (landing or Status page).
//   historian  Scroll to the very end of the changelog.
//   bookworm   Read 10 different Guide pages in one visit.
//   explorer   Open 15 different pages of one server's dashboard in one visit.
//   sleepy     Leave the page alone for 90 seconds; a butterfly naps in the
//              corner. Click it.

const SVG = "http://www.w3.org/2000/svg";
// Found here and not saved to an account yet: a list of secret ids.
const STORE = "rabble-secrets";
// The account logged in on this browser and what it has found: { id, found }.
const ACCOUNT_STORE = "rabble-secrets-account";
const SECRETS_API = "/api/me/secrets";

export const SECRETS = [
  "konami",
  "logo",
  "flutter",
  "search",
  "season",
  "game",
  "fineprint",
  "loader",
  "night",
  "rainbow",
  "indecisive",
  "polyglot",
  "pulse",
  "historian",
  "bookworm",
  "explorer",
  "sleepy",
];

// Styles only listed in Appearance once their secret is found.
export const SECRET_STYLES = { monarch: "logo" };

const PALETTE = ["#7c5cff", "#d9469f", "#ffd166", "#ff8fcf", "#a78bfa", "#f472b6", "#60a5fa"];
const SNOW = ["#ffffff", "#e0f2fe", "#c7d2fe", "#fbcfe8"];

const KONAMI = ["arrowup", "arrowup", "arrowdown", "arrowdown", "arrowleft", "arrowright", "arrowleft", "arrowright", "b", "a"];
const FLUTTER = [..."flutter"];
const RABBLE = [..."rabble"];
const SEARCH_WORDS = new Set(["butterfly", "butterflies", "rabble", "papillon", "mariposa", "schmetterling", "farfalla", "borboleta", "فراشة"]);

// English; app.js swaps in the person's language with setFunText().
const text = {
  loading: "Loading…",
  loadingStill: "Still loading…",
  loadingSlow: "This is taking longer than usual. Discord or your connection may be slow, so we'll keep trying.",
  tips: [
    "Herding butterflies…",
    "Counting wing flaps…",
    "Asking Discord very politely…",
    "Sorting roles by rainbow…",
    "Still faster than a caterpillar.",
    "Tip: press Ctrl+K (⌘K) to search every page.",
    "Tip: press ? to see every keyboard shortcut.",
    "Tip: Ctrl+S (⌘S) saves a settings page.",
    "Psst: the butterfly likes being clicked.",
  ],
  secretFound: "Secret found ({found} of {total}).",
  secret_konami: "The old code still works. Here comes the rabble!",
  secret_logo: "You unlocked the Monarch style. It's waiting in Appearance.",
  secret_flutter: "A butterfly will follow you around for a bit.",
  secret_search: "You searched for a butterfly, and one landed.",
  secret_game: "You caught enough butterflies to impress the whole rabble.",
  secret_fineprint: "Clause 0: Rabble's butterflies can't be held liable for flutters, swoops or sudden joy.",
  secret_loader: "Okay, okay! Flapping as fast as I can.",
  secret_night: "Up this late? So are the moths. Night owl badge earned.",
  secret_rainbow: "Rabble rouser! The whole rabble is in technicolor for a bit.",
  secret_indecisive: "Light? Dark? Light? A butterfly can't decide either.",
  secret_polyglot: "Seven languages, one rabble. Polyglot!",
  secret_pulse: "Ba-dum. Still alive and fluttering.",
  secret_historian: "You read every update, all the way back. Rabble's historian!",
  secret_bookworm: "Ten guide pages in one go. Certified bookworm.",
  secret_explorer: "Fifteen dashboard pages visited. You've seen the whole garden.",
  secret_sleepy: "Oh! You woke the napping butterfly.",
  season_birthday: "It's Rabble's birthday! Thanks for being part of the rabble.",
  season_spooky: "Happy Halloween! The butterflies dressed up as moths.",
  season_winter: "Happy holidays from the whole rabble!",
  season_newyear: "Happy New Year! Here's to another year of fluttering.",
};

export function setFunText(changes) {
  for (const [key, value] of Object.entries(changes)) {
    if (key === "tips" ? Array.isArray(value) && value.length : typeof value === "string" && value) {
      text[key] = value;
    }
  }
}

const fill = (template, values) => template.replace(/\{(\w+)\}/g, (match, name) => (name in values ? String(values[name]) : match));

export function reducedMotion() {
  return document.documentElement.dataset.motion === "reduce" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

// --- Found secrets -----------------------------------------------------------------
//
// Found secrets belong to the Discord account that is logged in, not to the
// browser or the tab: the server keeps them (/api/me/secrets), so they are the
// same wherever the person logs in, and logging out puts them away.
//
// This browser keeps two things in localStorage:
//   rabble-secrets          secrets found here that no account has yet: found
//                           while logged out, or not sent yet. They go to the
//                           account at the next chance (so does anything found
//                           before secrets were tied to accounts) and are then
//                           taken off this list.
//   rabble-secrets-account  the account logged in here and what it has found,
//                           so pages don't wait for the server to know.

// Private windows may refuse storage: then it's remembered until the page closes.
const unsaved = new Map();

function readStore(key) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return unsaved.get(key) ?? null;
  }
}

function writeStore(key, value) {
  try {
    if (value === null) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(value));
    }
  } catch {
    unsaved.set(key, value);
  }
}

const onlySecrets = (list) => (Array.isArray(list) ? SECRETS.filter((id) => list.includes(id)) : []);
const waitingSecrets = () => onlySecrets(readStore(STORE));

function knownAccount() {
  const saved = readStore(ACCOUNT_STORE);
  return saved && typeof saved.id === "string" ? { id: saved.id, found: onlySecrets(saved.found) } : null;
}

// The secrets of the account logged in, plus any found here still on their way
// to it. Logged out: only the ones found here since.
export function foundSecrets() {
  const account = knownAccount();
  const waiting = waitingSecrets();
  return account ? SECRETS.filter((id) => account.found.includes(id) || waiting.includes(id)) : waiting;
}

export const hasSecret = (id) => foundSecrets().includes(id);

// Asks the server for the account's secrets, or with `secrets` notes those as
// found first. { userId, secrets }; userId is null when nobody is logged in.
async function askServer(secrets) {
  const response = await fetch(SECRETS_API, {
    method: secrets ? "POST" : "GET",
    headers: secrets ? { "Content-Type": "application/json" } : {},
    body: secrets ? JSON.stringify({ secrets }) : undefined,
    credentials: "same-origin",
    cache: "no-store",
  });
  if (response.status === 401) {
    return { userId: null, secrets: [] };
  }
  if (!response.ok) {
    throw new Error(`secrets: ${response.status}`);
  }
  return response.json();
}

// Takes the server's answer as the truth about who is logged in and what they
// found. Secrets the account now has stop waiting here.
function keepAnswer(answer) {
  const before = foundSecrets().join();
  if (typeof answer?.userId === "string") {
    const found = onlySecrets(answer.secrets);
    writeStore(ACCOUNT_STORE, { id: answer.userId, found });
    const waiting = waitingSecrets().filter((id) => !found.includes(id));
    writeStore(STORE, waiting.length ? waiting : null);
  } else {
    writeStore(ACCOUNT_STORE, null);
  }
  if (foundSecrets().join() !== before && typeof document !== "undefined") {
    // app.js looks again at what the found secrets unlock.
    document.dispatchEvent(new CustomEvent("rabble:secrets"));
  }
}

// Brings this browser and the account in line: reads who is logged in and what
// they found, and hands the account anything found here that it doesn't have.
// Runs on every page load and after logging out; offline, it tries again on
// the next page. Resolves with the found secrets.
let syncing = null;
export function syncSecrets() {
  syncing ??= (async () => {
    try {
      const answer = await askServer();
      keepAnswer(answer);
      if (typeof answer?.userId === "string" && waitingSecrets().length) {
        keepAnswer(await askServer(waitingSecrets()));
      }
    } catch {
      // Not reachable: what's waiting here stays until the next page.
    } finally {
      syncing = null;
    }
    return foundSecrets();
  })();
  return syncing;
}

// Notes a secret as found: here right away, and on the account when someone is
// logged in. True when it wasn't found before.
export function noteSecret(id) {
  if (!SECRETS.includes(id) || hasSecret(id)) {
    return false;
  }
  writeStore(STORE, [...waitingSecrets(), id]);
  if (knownAccount()) {
    askServer(waitingSecrets()).then(keepAnswer, () => {});
  }
  return true;
}

// Notes a secret as found and says so. `message` replaces the secret's own text.
export function discover(id, message = text[`secret_${id}`]) {
  const isNew = noteSecret(id);
  const found = foundSecrets().length;
  const note = isNew ? ` ${fill(text.secretFound, { found, total: SECRETS.length })}` : "";
  funToast(`${message ?? ""}${note}`.trim());
  if (isNew) {
    document.dispatchEvent(new CustomEvent("rabble:secret", { detail: { id, found } }));
  }
  return isNew;
}

// For secrets that are earned along the way instead of by a gesture (pages
// visited, languages tried): announced once, the first time, and never again.
function discoverOnce(id) {
  return hasSecret(id) ? false : discover(id);
}

// A short message at the bottom of the page, read out politely. Separate from
// the dashboard's own toast so a save message is never replaced by a secret.
let toastTimer;
export function funToast(message) {
  let element = document.querySelector(".fun-toast");
  if (!element) {
    element = document.createElement("div");
    element.className = "fun-toast";
    element.setAttribute("role", "status");
    element.hidden = true;
    document.body.append(element);
  }
  const mark = butterfly("fun-toast-fly");
  const words = document.createElement("span");
  words.textContent = message;
  element.replaceChildren(mark, words);
  element.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (element.hidden = true), 5500);
}

// --- The butterfly -----------------------------------------------------------------

// Half of the logo's butterfly (favicon.svg), from the body out to the left.
const WING = "M0 -1C-3 -9 -13 -13 -16 -8-18.5 -4-14 1-5 1.5-12 3-13 9-9 11-5.5 12.8-1.5 7 0 2z";

function svgElement(name, attributes = {}) {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, value);
  }
  return element;
}

// An <svg> butterfly whose wings flap (CSS: .fly .wing). Colors come from
// --fly-a and --fly-b, the accent colors by default.
export function butterfly(className = "") {
  const svg = svgElement("svg", { viewBox: "-20 -16 40 32", class: `fly ${className}`.trim(), "aria-hidden": "true", focusable: "false" });
  for (const side of ["left", "right"]) {
    const flip = side === "right" ? "scale(-1 1)" : "";
    const wing = svgElement("g", { class: `wing wing-${side}` });
    wing.append(
      svgElement("path", { d: WING, transform: flip, class: "wing-outer" }),
      svgElement("path", { d: WING, transform: `${flip} translate(-2.4 0.6) scale(0.55)`.trim(), class: "wing-inner" }),
    );
    svg.append(wing);
  }
  svg.append(
    svgElement("path", { d: "M-0.4 -2Q-2 -7-5 -9.5M0.4 -2Q2 -7 5 -9.5", class: "fly-antennae" }),
    svgElement("ellipse", { cx: "0", cy: "1", rx: "1.3", ry: "5.6", class: "fly-body" }),
  );
  return svg;
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

function paint(element, palette = PALETTE) {
  const first = pick(palette);
  element.style.setProperty("--fly-a", first);
  element.style.setProperty("--fly-b", pick(palette.filter((color) => color !== first)) ?? first);
}

// --- Loading -----------------------------------------------------------------------

const STILL_AFTER = 3000;
const TIP_EVERY = 3500;
const SLOW_AFTER = 12000;
const PETS_FOR_SECRET = 10;

// What shows while a page loads: a flapping butterfly with two friends. After
// 3 seconds playful lines and tips rotate under it, and after 12 a note says
// it is slow. Only "Still loading" and the slow note are read out; the tips are
// decoration. Timers stop once the loader leaves the page.
export function loader({ label = text.loading } = {}) {
  const root = document.createElement("div");
  root.className = "flutter-loader";
  root.setAttribute("aria-busy", "true");

  const stage = document.createElement("div");
  stage.className = "flutter-stage";
  stage.setAttribute("aria-hidden", "true");
  const pet = document.createElement("span");
  pet.className = "flutter-main";
  pet.append(butterfly());
  const orbit = document.createElement("span");
  orbit.className = "flutter-orbit";
  for (const name of ["one", "two"]) {
    const friend = document.createElement("span");
    friend.className = `flutter-friend flutter-friend-${name}`;
    friend.append(butterfly());
    paint(friend);
    orbit.append(friend);
  }
  const trail = document.createElement("span");
  trail.className = "flutter-trail";
  stage.append(trail, orbit, pet);

  const status = document.createElement("p");
  status.className = "flutter-status";
  status.setAttribute("aria-live", "polite");
  status.textContent = label;
  const tip = document.createElement("p");
  tip.className = "flutter-tip";
  tip.setAttribute("aria-hidden", "true");
  const slow = document.createElement("p");
  slow.className = "flutter-slow";
  slow.hidden = true;

  root.append(stage, status, tip, slow);

  let pets = 0;
  pet.addEventListener("click", () => {
    pets += 1;
    pet.classList.remove("boop");
    void pet.offsetWidth;
    pet.classList.add("boop");
    if (pets === PETS_FOR_SECRET) {
      root.classList.add("zoomies");
      discover("loader");
    }
  });

  const tips = [...text.tips].sort(() => Math.random() - 0.5);
  let next = 0;
  const showTip = () => {
    tip.classList.remove("swap");
    void tip.offsetWidth;
    tip.textContent = tips[next % tips.length];
    tip.classList.add("swap");
    next += 1;
  };

  const started = Date.now();
  let seen = false;
  let lastTip = 0;
  const timer = setInterval(() => {
    const elapsed = Date.now() - started;
    if (!root.isConnected) {
      // Never shown, or replaced by the page: stop.
      if (seen || elapsed > SLOW_AFTER) {
        clearInterval(timer);
      }
      return;
    }
    seen = true;
    if (elapsed >= STILL_AFTER && !root.classList.contains("is-slow")) {
      root.classList.add("is-slow");
      status.textContent = text.loadingStill;
      showTip();
      lastTip = elapsed;
    } else if (elapsed >= STILL_AFTER && elapsed - lastTip >= TIP_EVERY) {
      showTip();
      lastTip = elapsed;
    }
    if (elapsed >= SLOW_AFTER && slow.hidden) {
      slow.textContent = text.loadingSlow;
      slow.hidden = false;
      slow.setAttribute("role", "status");
    }
  }, 250);

  return root;
}

// --- Swarms ------------------------------------------------------------------------

// Butterflies flying across the screen, from the bottom left to the top right
// with some wobble. Does nothing (returns false) for less motion.
export function swarm({ count = 26, palette = PALETTE, from = null } = {}) {
  if (reducedMotion()) {
    return false;
  }
  const width = window.innerWidth;
  const height = window.innerHeight;
  const layer = document.createElement("div");
  layer.className = "fly-swarm";
  layer.setAttribute("aria-hidden", "true");
  let longest = 0;
  for (let i = 0; i < count; i += 1) {
    const one = document.createElement("span");
    one.className = "fly-swarm-one";
    one.append(butterfly());
    paint(one, palette);
    const start = from ?? { x: -60 + Math.random() * width * 0.5, y: height + 40 + Math.random() * 60 };
    const end = { x: width * (0.4 + Math.random() * 0.8), y: -80 - Math.random() * 80 };
    const middle = { x: (start.x + end.x) / 2 + (Math.random() - 0.5) * width * 0.4, y: (start.y + end.y) / 2 + (Math.random() - 0.5) * height * 0.3 };
    const duration = 3.2 + Math.random() * 2.6;
    const delay = Math.random() * (from ? 0.25 : 1.4);
    longest = Math.max(longest, duration + delay);
    const set = (name, value) => one.style.setProperty(name, value);
    set("--x0", `${start.x}px`);
    set("--y0", `${start.y}px`);
    set("--xm", `${middle.x}px`);
    set("--ym", `${middle.y}px`);
    set("--x1", `${end.x}px`);
    set("--y1", `${end.y}px`);
    set("--d", `${duration}s`);
    set("--delay", `${delay}s`);
    set("--s", String(0.55 + Math.random() * 0.8));
    set("--flap", `${0.18 + Math.random() * 0.16}s`);
    layer.append(one);
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), (longest + 0.5) * 1000);
  return true;
}

// --- One butterfly following the pointer ----------------------------------------------

let follower = null;
function startFollower() {
  if (follower) {
    follower.stop();
    return;
  }
  if (reducedMotion()) {
    return;
  }
  const element = document.createElement("span");
  element.className = "fly-follower";
  element.setAttribute("aria-hidden", "true");
  element.append(butterfly());
  document.body.append(element);
  const target = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  const at = { x: -40, y: window.innerHeight };
  const onMove = (event) => {
    target.x = event.clientX + 18;
    target.y = event.clientY - 22;
  };
  window.addEventListener("pointermove", onMove, { passive: true });
  let frame = 0;
  let running = true;
  const step = (now) => {
    if (!running) {
      return;
    }
    // Drift a little so it never sits perfectly still.
    const bob = Math.sin(now / 260) * 6;
    at.x += (target.x - at.x) * 0.06;
    at.y += (target.y + bob - at.y) * 0.06;
    const tilt = Math.max(-25, Math.min(25, (target.x - at.x) * 0.15));
    element.style.setProperty("transform", `translate(${at.x}px, ${at.y}px) rotate(${tilt}deg)`);
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  const stop = () => {
    running = false;
    cancelAnimationFrame(frame);
    window.removeEventListener("pointermove", onMove);
    element.classList.add("leaving");
    setTimeout(() => element.remove(), 700);
    follower = null;
  };
  const timeout = setTimeout(stop, 30000);
  follower = {
    stop: () => {
      clearTimeout(timeout);
      stop();
    },
  };
}

// --- Special days -------------------------------------------------------------------

// Rabble got its name on 8 November 2026.
const BIRTHDAY = { month: 11, day: 8 };
const SEASON_MARK = { birthday: "🎂", spooky: "🦇", winter: "❄", newyear: "✨", night: "🌙" };

// The logo's badge: a special day, or else a moon late at night.
export function badgeFor(date = new Date()) {
  return seasonFor(date) ?? (date.getHours() < 5 ? "night" : null);
}

export function seasonFor(date = new Date()) {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  if (month === BIRTHDAY.month && day === BIRTHDAY.day) {
    return "birthday";
  }
  if (month === 10 && day === 31) {
    return "spooky";
  }
  if ((month === 12 && day === 31) || (month === 1 && day === 1)) {
    return "newyear";
  }
  if (month === 12) {
    return "winter";
  }
  return null;
}

function celebrate(season) {
  if (season === "night") {
    discover("night");
    swarm({ count: 16, palette: ["#1e1b4b", "#312e81", "#fde68a", "#c7d2fe"] });
    return;
  }
  discover("season", text[`season_${season}`]);
  if (season === "winter") {
    swarm({ count: 22, palette: SNOW });
  } else if (season === "spooky") {
    swarm({ count: 18, palette: ["#1f1f2e", "#f97316", "#4c1d95"] });
  } else {
    swarm({ count: 30 });
  }
}

// Puts the day's badge on every Rabble logo. Logos drawn later (the landing
// page footer) get one through markLogos(), called again after each page.
export function markLogos(season = document.documentElement.dataset.season) {
  if (!season) {
    return;
  }
  for (const logo of document.querySelectorAll(".brand, .landing-footer-brand")) {
    if (!logo.querySelector(".season-badge")) {
      const badge = document.createElement("span");
      badge.className = "season-badge";
      badge.setAttribute("aria-hidden", "true");
      badge.title = season === "night" ? "🌙" : text[`season_${season}`];
      badge.textContent = SEASON_MARK[season];
      logo.append(badge);
    }
  }
}

// --- Wiring --------------------------------------------------------------------------

const keys = [];
let rainbowTimer;
const isTyping = (target) => target instanceof Element && (target.closest("input, textarea, select, [contenteditable='true'], [contenteditable='']") !== null);

function onKey(event) {
  if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) {
    keys.length = 0;
    return;
  }
  const key = (event.key ?? "").toLowerCase();
  if (!key || key === "shift") {
    return;
  }
  keys.push(key);
  if (keys.length > 12) {
    keys.shift();
  }
  const endsWith = (sequence) => sequence.every((wanted, i) => keys[keys.length - sequence.length + i] === wanted);
  if (endsWith(KONAMI)) {
    keys.length = 0;
    swarm({ count: 40 });
    discover("konami");
  } else if (endsWith(RABBLE)) {
    keys.length = 0;
    const root = document.documentElement;
    root.classList.add("fun-rainbow");
    clearTimeout(rainbowTimer);
    rainbowTimer = setTimeout(() => root.classList.remove("fun-rainbow"), 12000);
    discover("rainbow");
  } else if (endsWith(FLUTTER)) {
    keys.length = 0;
    const wasFollowing = follower !== null;
    startFollower();
    if (!wasFollowing) {
      discover("flutter");
    }
  }
}

let logoClicks = 0;
let logoTimer;
function onClick(event) {
  const badge = event.target.closest?.(".season-badge");
  if (badge) {
    event.preventDefault();
    event.stopPropagation();
    celebrate(document.documentElement.dataset.season);
    return;
  }
  const logo = event.target.closest?.(".brand, .landing-footer-brand");
  if (logo) {
    logoClicks += 1;
    clearTimeout(logoTimer);
    logoTimer = setTimeout(() => (logoClicks = 0), 1600);
    // Quick clicks after the first stay on the page instead of loading it again.
    if (logoClicks > 1) {
      event.preventDefault();
    }
    const img = logo.querySelector("img");
    if (img && !reducedMotion()) {
      img.classList.remove("logo-hop");
      void img.getBoundingClientRect();
      img.classList.add(logoClicks >= 5 ? "logo-loop" : "logo-hop");
    }
    if (logoClicks === 5) {
      logoClicks = 0;
      const box = (img ?? logo).getBoundingClientRect();
      swarm({ count: 14, from: { x: box.left + box.width / 2, y: box.top + box.height / 2 } });
      discover("logo");
    }
  }
}

function onDoubleClick(event) {
  const badge = event.target.closest?.(".landing-status");
  if (badge) {
    if (!reducedMotion()) {
      badge.classList.remove("fun-pulse");
      void badge.offsetWidth;
      badge.classList.add("fun-pulse");
    }
    discover("pulse");
  }
}

function onTripleClick(event) {
  if (event.detail === 3 && event.target.closest?.(".legal-updated")) {
    discover("fineprint");
  }
}

let lastSearchHit = null;
function onInput(event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || input.type !== "search") {
    return;
  }
  const word = input.value.trim().toLowerCase();
  if (!SEARCH_WORDS.has(word)) {
    if (lastSearchHit === input) {
      lastSearchHit = null;
    }
    return;
  }
  if (lastSearchHit === input) {
    return;
  }
  lastSearchHit = input;
  const box = input.getBoundingClientRect();
  const landing = document.createElement("span");
  landing.className = "fly-landed";
  landing.setAttribute("aria-hidden", "true");
  landing.append(butterfly());
  paint(landing);
  landing.style.setProperty("left", `${Math.max(4, Math.min(window.innerWidth - 40, box.right - 42))}px`);
  landing.style.setProperty("top", `${Math.max(4, box.top - 22)}px`);
  document.body.append(landing);
  setTimeout(() => landing.remove(), 4200);
  discover("search");
}

function hello() {
  const big = "font: 700 15px system-ui, sans-serif; color: #d9469f";
  const small = "font: 12px system-ui, sans-serif; color: #7c5cff";
  console.log(
    "%c  \\ /\n -( )-   Rabble\n  / \\   a rabble of butterflies\n%c\nCurious? Good. %d secrets are hidden around this site.\nHere's a free one: ↑ ↑ ↓ ↓ ← → ← → B A",
    big,
    small,
    SECRETS.length,
  );
}

// --- Things counted over one visit (this tab, sessionStorage) ---------------------------

function visitSet(key) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? "[]");
    return new Set(Array.isArray(saved) ? saved.filter((value) => typeof value === "string").slice(0, 100) : []);
  } catch {
    return new Set();
  }
}

// Adds `value` to this visit's list under `key` and returns how many there are
// now, or 0 when it was already on the list, so a count is reached only once.
function countInVisit(key, value) {
  const seen = visitSet(key);
  if (seen.has(value)) {
    return 0;
  }
  seen.add(value);
  try {
    sessionStorage.setItem(key, JSON.stringify([...seen]));
  } catch {
    // Counted for this page only.
  }
  return seen.size;
}

const GUIDE_PAGES = 10;
const DASHBOARD_PAGES = 15;

// Called by app.js after each page is drawn, with the address shown.
export function notePage(url = location) {
  const path = url.pathname;
  const search = new URLSearchParams(url.search);
  if (/^\/(?:guide|g\/\d{17,20}\/guide)\/?$/.test(path)) {
    const page = search.get("topic") ?? search.get("part");
    if (page && countInVisit("rabble-guide-pages", page) === GUIDE_PAGES) {
      discoverOnce("bookworm");
    }
  }
  const server = path.match(/^\/g\/(\d{17,20})\/(\w+)\/?$/);
  if (server && countInVisit(`rabble-pages-${server[1]}`, server[2]) === DASHBOARD_PAGES) {
    discoverOnce("explorer");
  }
}

// The very end of the changelog.
let scrollQueued = false;
function onScroll() {
  if (scrollQueued || location.pathname !== "/changelog") {
    return;
  }
  scrollQueued = true;
  requestAnimationFrame(() => {
    scrollQueued = false;
    const page = document.documentElement;
    const long = page.scrollHeight > window.innerHeight * 1.5;
    if (long && window.scrollY + window.innerHeight >= page.scrollHeight - 24) {
      discoverOnce("historian");
    }
  });
}

// Switching light and dark back and forth, and trying every language.
const THEME_FLIPS = 6;
const LANGUAGE_COUNT = 7;
function watchRoot() {
  const root = document.documentElement;
  const flips = [];
  countInVisit("rabble-languages", root.lang || "en");
  new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.attributeName === "data-theme") {
        const now = Date.now();
        flips.push(now);
        while (flips.length && now - flips[0] > 10000) {
          flips.shift();
        }
        if (flips.length >= THEME_FLIPS) {
          flips.length = 0;
          discover("indecisive");
        }
      } else if (change.attributeName === "lang" && root.lang && countInVisit("rabble-languages", root.lang) === LANGUAGE_COUNT) {
        discoverOnce("polyglot");
      }
    }
  }).observe(root, { attributes: true, attributeFilter: ["data-theme", "lang"] });
}

// After 90 quiet seconds a butterfly naps in the corner, once per page load.
const NAP_AFTER = 90000;
let napTimer;
let napped = false;
function resetNap() {
  if (napped) {
    return;
  }
  clearTimeout(napTimer);
  napTimer = setTimeout(nap, NAP_AFTER);
}

function nap() {
  if (napped || document.hidden) {
    resetNap();
    return;
  }
  napped = true;
  const sleeper = document.createElement("button");
  sleeper.type = "button";
  sleeper.className = "fly-sleeper";
  sleeper.tabIndex = -1;
  sleeper.setAttribute("aria-hidden", "true");
  sleeper.append(butterfly());
  const zzz = document.createElement("span");
  zzz.className = "fly-zzz";
  zzz.textContent = "z z z";
  sleeper.append(zzz);
  paint(sleeper);
  const gone = setTimeout(() => sleeper.remove(), 5 * 60000);
  sleeper.addEventListener("click", () => {
    clearTimeout(gone);
    sleeper.classList.add("waking");
    setTimeout(() => sleeper.remove(), 900);
    discover("sleepy");
  });
  document.body.append(sleeper);
}

let started = false;
// Turns on the easter eggs for this page. Safe to call more than once.
export function initFun({ date = new Date() } = {}) {
  if (started) {
    return;
  }
  started = true;
  syncSecrets();
  const season = badgeFor(date);
  if (season) {
    document.documentElement.dataset.season = season;
    markLogos(season);
  }
  document.addEventListener("keydown", onKey);
  document.addEventListener("click", onClick, true);
  document.addEventListener("click", onTripleClick);
  document.addEventListener("dblclick", onDoubleClick);
  window.addEventListener("scroll", onScroll, { passive: true });
  for (const name of ["pointermove", "pointerdown", "keydown", "scroll", "touchstart"]) {
    window.addEventListener(name, resetNap, { passive: true });
  }
  resetNap();
  watchRoot();
  document.addEventListener("input", onInput, true);
  hello();
}

// --- The 404 page's game --------------------------------------------------------------

const ROUND_SECONDS = 20;
const GAME_GOAL = 5;
const BEST_KEY = "rabble-best-catch";

function bestCatch() {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

// "Catch the butterflies": 20 seconds to click as many as you can. The
// butterflies are real buttons, so it works with a keyboard too.
export function initGame(container) {
  const field = container.querySelector(".catch-field");
  const start = container.querySelector(".catch-start");
  const score = container.querySelector(".catch-score");
  if (!field || !start || !score) {
    return;
  }
  const best = () => (bestCatch() ? ` Best: ${bestCatch()}.` : "");
  score.textContent = `Catch ${GAME_GOAL} butterflies in ${ROUND_SECONDS} seconds.${best()}`;
  let caught = 0;
  let timers = [];

  const place = (button) => {
    button.style.setProperty("left", `${4 + Math.random() * 84}%`);
    button.style.setProperty("top", `${6 + Math.random() * 76}%`);
  };

  const spawn = () => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "catch-fly";
    button.setAttribute("aria-label", "Butterfly");
    button.append(butterfly());
    paint(button);
    place(button);
    button.addEventListener("click", () => {
      caught += 1;
      score.textContent = `Caught ${caught}.`;
      button.classList.add("caught");
      button.disabled = true;
      setTimeout(() => {
        button.remove();
        if (field.dataset.playing === "true") {
          spawn();
        }
      }, 260);
    });
    field.append(button);
    // Off it goes, every so often.
    const every = reducedMotion() ? 2600 : 1100 + Math.random() * 700;
    const move = setInterval(() => (button.isConnected ? place(button) : clearInterval(move)), every);
    timers.push(move);
  };

  const finish = () => {
    field.dataset.playing = "false";
    timers.forEach(clearInterval);
    timers = [];
    field.replaceChildren();
    if (caught > bestCatch()) {
      try {
        localStorage.setItem(BEST_KEY, String(caught));
      } catch {
        // Not remembered.
      }
    }
    score.textContent = `Time! You caught ${caught} butterfl${caught === 1 ? "y" : "ies"}.${best()}`;
    start.textContent = "Play again";
    start.disabled = false;
    if (caught >= GAME_GOAL) {
      swarm({ count: 24 });
      discover("game");
    }
  };

  start.addEventListener("click", () => {
    caught = 0;
    field.dataset.playing = "true";
    field.replaceChildren();
    start.disabled = true;
    score.textContent = "Go!";
    for (let i = 0; i < 4; i += 1) {
      spawn();
    }
    field.querySelector(".catch-fly")?.focus();
    timers.push(setTimeout(finish, ROUND_SECONDS * 1000));
  });
}
