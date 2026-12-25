// Features that come with Pro (public/proFeatures.js), and what servers keep
// from before they moved there (migration 88).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { checkSettingChanges, InvalidSetting } from "../src/dashboard/settingsRules.js";
import { FEATURE_SETTINGS, PRO_FEATURES, ProFeature } from "../src/dashboard/public/proFeatures.js";
import { hasFeature, Plan, PlanStore, usePlanStore } from "../src/plans/plans.js";
import { closeDatabase, openDatabase } from "../src/storage/database.js";

const guild = (n) => `30000000000000${String(n).padStart(4, "0")}`;
let dir;
afterEach(() => {
  usePlanStore(null);
  if (dir) {
    rmSync(dir, { recursive: true, force: true });
    dir = null;
  }
});

// A database as it was just before migration 88, filled by `fill`, then upgraded.
function upgraded(fill) {
  dir = mkdtempSync(join(tmpdir(), "rabble-kept-"));
  const file = join(dir, "bot.db");
  closeDatabase(openDatabase(file));
  const raw = new DatabaseSync(file);
  raw.exec("DROP TABLE kept_features; PRAGMA user_version = 87;");
  fill(raw);
  raw.close();
  return openDatabase(file);
}

describe("Pro features", () => {
  it("keeps for good what a server already used when it moved to Pro", () => {
    const db = upgraded((raw) => {
      const setting = raw.prepare("INSERT INTO guild_settings (guild_id, key, value) VALUES (?, ?, ?)");
      setting.run(guild(1), "music", JSON.stringify({ stay247: true }));
      setting.run(guild(2), "music", JSON.stringify({ stay247: false }));
      setting.run(guild(1), "leveling", JSON.stringify({ enabled: true, levelFormula: "100 * level" }));
      setting.run(guild(2), "leveling", JSON.stringify({ enabled: true, levelFormula: null }));
      setting.run(guild(3), "leveling", JSON.stringify({ enabled: true, levelFormula: "  " }));
      raw.prepare("INSERT INTO bot_guilds (guild_id, name, updated_at) VALUES (?, 'Here', 1)").run(guild(2));
      setting.run(guild(1), "weeklyReportChannelId", JSON.stringify("800000000000000001"));
      setting.run(guild(2), "weeklyReportChannelId", "null");
    });
    const rows = db.prepare("SELECT guild_id, feature FROM kept_features ORDER BY guild_id, feature").all();
    expect(rows.map((row) => [row.guild_id, row.feature])).toEqual([
      [guild(1), "levelCurve"],
      [guild(1), "music247"],
      [guild(1), "weeklyReport"],
      [guild(2), "lyrics"],
      [guild(2), "musicFilters"],
      [guild(2), "quoteGif"],
      [guild(2), "staffStats"],
    ]);
    const plans = new PlanStore(db);
    usePlanStore(plans);
    expect(plans.keptFeatures(guild(1))).toEqual(["levelCurve", "music247", "weeklyReport"]);
    expect(hasFeature(guild(1), ProFeature.MUSIC_247)).toBe(true);
    expect(hasFeature(guild(1), ProFeature.LYRICS)).toBe(false);
    expect(hasFeature(guild(2), ProFeature.MUSIC_247)).toBe(false);
    // Pro has every feature; when it ends, only the kept ones stay.
    plans.grant(guild(2), Plan.PRO);
    expect(PRO_FEATURES.every((feature) => hasFeature(guild(2), feature))).toBe(true);
    plans.grant(guild(2), Plan.FREE);
    expect(PRO_FEATURES.filter((feature) => hasFeature(guild(2), feature))).toEqual(["musicFilters", "lyrics", "staffStats", "quoteGif"]);
    closeDatabase(db);
  });

  it("refuses to turn a Pro setting on without the feature, and lets what's on be saved and turned off", () => {
    const isOn = Object.fromEntries(Object.entries(FEATURE_SETTINGS).map(([setting, list]) => [setting, list[0][1]]));
    expect(isOn.music({ stay247: true })).toBe(true);
    expect(isOn.music({})).toBe(false);
    expect(isOn.leveling({ levelFormula: "100 * level" })).toBe(true);
    expect(isOn.leveling({ levelFormula: " " })).toBe(false);
    expect(isOn.weeklyReportChannelId("800000000000000001")).toBe(true);
    expect(isOn.weeklyReportChannelId(null)).toBe(false);

    const server = (features, saved = null) => ({ guildId: guild(1), channels: [], roles: [], features: () => features, saved: () => saved });
    const turnOn = { music: { stay247: true } };
    expect(() => checkSettingChanges(turnOn, server(false))).toThrow(InvalidSetting);
    try {
      checkSettingChanges(turnOn, server(false));
    } catch (error) {
      expect(error).toMatchObject({ setting: "music", key: "api_proFeature", values: { feature: "music247" } });
    }
    expect(checkSettingChanges(turnOn, server(true)).music.stay247).toBe(true);
    // Already on (from when the server had Pro): saving again and turning it off both work.
    expect(checkSettingChanges(turnOn, server(false, { stay247: true })).music.stay247).toBe(true);
    expect(checkSettingChanges({ music: { stay247: false } }, server(false, { stay247: true })).music?.stay247 ?? false).toBe(false);
    // Nothing is refused where no plan is known.
    expect(checkSettingChanges(turnOn, { guildId: guild(1), channels: [], roles: [] }).music.stay247).toBe(true);
  });
});
