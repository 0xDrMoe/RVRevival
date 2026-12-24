// Ready-made automod setups for the Automod page's Simple view. A preset sets
// which rules are on, what they do, their numbers and the timeout length, and
// resets each rule's advanced extras. It never touches the banned words,
// allowed websites, exempt roles or channels, or the main switch. What happens
// after too many warnings is the Moderation page's warning steps.
//
// Plain data with no page code, so tests check every preset is a valid
// automod setting (tests/automodPresets.test.js).

export const AUTOMOD_PRESETS = ["light", "balanced", "strict"];
export const RECOMMENDED_PRESET = "balanced";
// Shown when the settings don't match any preset.
export const CUSTOM_PRESET = "custom";

const rule = (enabled, action, numbers = {}) => ({ enabled, action, ...numbers });

const PRESETS = {
  // Only the obvious: other servers' invites, ping floods and fast spam. Nothing is punished.
  light: {
    rules: {
      scamLinks: rule(true, "delete"),
      flaggedMedia: rule(false, "delete"),
      bannedWords: rule(true, "delete"),
      invites: rule(true, "delete"),
      links: rule(false, "delete"),
      mentions: rule(true, "delete", { limit: 8 }),
      spam: rule(true, "delete", { messages: 8, seconds: 5 }),
      duplicates: rule(false, "delete", { count: 4 }),
      caps: rule(false, "delete", { percent: 80, minLength: 20 }),
      emojis: rule(false, "delete", { limit: 15 }),
      lines: rule(false, "delete", { limit: 25 }),
      zalgo: rule(false, "delete"),
    },
    timeoutMinutes: 10,
  },
  // Most servers: warns for invites and banned words, short timeouts for floods.
  balanced: {
    rules: {
      scamLinks: rule(true, "timeout"),
      flaggedMedia: rule(true, "delete"),
      bannedWords: rule(true, "warn"),
      invites: rule(true, "warn"),
      links: rule(false, "delete"),
      mentions: rule(true, "timeout", { limit: 5 }),
      spam: rule(true, "timeout", { messages: 6, seconds: 5 }),
      duplicates: rule(true, "delete", { count: 3 }),
      caps: rule(false, "delete", { percent: 70, minLength: 15 }),
      emojis: rule(false, "delete", { limit: 10 }),
      lines: rule(false, "delete", { limit: 15 }),
      zalgo: rule(true, "delete"),
    },
    timeoutMinutes: 10,
  },
  // Big or public servers: every rule on, links only to allowed websites, longer timeouts.
  strict: {
    rules: {
      scamLinks: rule(true, "timeout"),
      flaggedMedia: rule(true, "delete"),
      bannedWords: rule(true, "warn"),
      invites: rule(true, "warn"),
      links: rule(true, "delete"),
      mentions: rule(true, "timeout", { limit: 4 }),
      spam: rule(true, "timeout", { messages: 5, seconds: 5 }),
      duplicates: rule(true, "warn", { count: 2 }),
      caps: rule(true, "delete", { percent: 70, minLength: 12 }),
      emojis: rule(true, "delete", { limit: 8 }),
      lines: rule(true, "delete", { limit: 12 }),
      zalgo: rule(true, "delete"),
    },
    timeoutMinutes: 30,
  },
};

// What a preset resets on every rule, so the result is exactly the preset.
const RULE_EXTRAS = { notify: true, timeoutMinutes: null, exemptRoleIds: [], exemptChannelIds: [] };

// Rules that joined the presets after servers had already picked one. A
// server set up before then has the rule switched off: it still counts as
// that preset, instead of every such server turning "custom" overnight.
// Picking the preset again switches the rule on.
const LATER_RULES = new Set(["flaggedMedia"]);

// A copy of `config` set up like `preset`.
export function applyPreset(config, preset) {
  const values = PRESETS[preset];
  if (!values) {
    throw new Error(`Unknown automod preset ${preset}`);
  }
  const next = structuredClone(config);
  for (const [name, settings] of Object.entries(values.rules)) {
    next.rules[name] = { ...next.rules[name], ...structuredClone(RULE_EXTRAS), ...settings };
  }
  next.timeoutMinutes = values.timeoutMinutes;
  return next;
}

const sameList = (list) => !Array.isArray(list) || list.length === 0;

// Which preset `config` is set up as, or CUSTOM_PRESET.
export function matchingPreset(config) {
  return (
    AUTOMOD_PRESETS.find((preset) => {
      const values = PRESETS[preset];
      const rulesMatch = Object.entries(values.rules).every(([name, settings]) => {
        const current = config.rules?.[name];
        const wanted = LATER_RULES.has(name) && current?.enabled === false ? { ...settings, enabled: false } : settings;
        return (
          current &&
          Object.entries(wanted).every(([key, value]) => current[key] === value) &&
          current.notify !== false &&
          (current.timeoutMinutes ?? null) === null &&
          sameList(current.exemptRoleIds) &&
          sameList(current.exemptChannelIds)
        );
      });
      return rulesMatch && config.timeoutMinutes === values.timeoutMinutes;
    }) ?? CUSTOM_PRESET
  );
}
