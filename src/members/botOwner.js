// Who owns the bot itself (not a server): the person /userinfo and the
// User info menu mark with a "Bot owner" section, in every server.
//
// BOT_OWNER_ID in .env picks someone else. Anything that isn't a Discord user
// ID (17 to 20 digits) is ignored, so a typo can't hide or move the section.

export const DEFAULT_BOT_OWNER_ID = "800552171048927243";

const USER_ID = /^\d{17,20}$/;

export function botOwnerId(env = process.env) {
  const value = env.BOT_OWNER_ID?.trim();
  return value && USER_ID.test(value) ? value : DEFAULT_BOT_OWNER_ID;
}

export function isBotOwner(userId, env = process.env) {
  return typeof userId === "string" && userId === botOwnerId(env);
}
