// Features that come with Pro. Shared by the bot and the dashboard, like
// planLimits.js.
//
// The basics and every safety feature are free. These are extras on top. A
// server that already used one when it moved to Pro keeps it for good
// (kept_features, migration 88; plans.js hasFeature), so nothing a server
// relied on was taken away.

export const ProFeature = Object.freeze({
  MUSIC_247: "music247", // the bot stays in the voice channel when the queue is done
  MUSIC_FILTERS: "musicFilters", // /music filter
  LYRICS: "lyrics", // /music lyrics
  LEVEL_CURVE: "levelCurve", // a level formula of the server's own
  FORM_FEEDS: "formFeeds", // Google Forms answers posted in a channel
  STAFF_STATS: "staffStats", // the Staff statistics page
  QUOTE_GIF: "quoteGif", // To GIF on a quote card
  WEEKLY_REPORT: "weeklyReport", // the weekly server report for staff
  BOARD_ARCHIVE: "boardArchive", // each month's top members, kept for good
});
export const PRO_FEATURES = Object.freeze(Object.values(ProFeature));

// Settings that turn a Pro feature on: { setting: [[feature, isOn(value)]] }.
// Turning one on needs the feature; a value that already has it on can always
// be saved again, and turned off.
export const FEATURE_SETTINGS = Object.freeze({
  music: [[ProFeature.MUSIC_247, (value) => value?.stay247 === true]],
  weeklyReportChannelId: [[ProFeature.WEEKLY_REPORT, (value) => typeof value === "string" && value !== ""]],
  leveling: [[ProFeature.LEVEL_CURVE, (value) => typeof value?.levelFormula === "string" && value.levelFormula.trim() !== ""]],
});
