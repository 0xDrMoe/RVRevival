import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FeedStore } from "../src/feeds/feedStore.js";
import { FormFeedStore } from "../src/forms/formFeedStore.js";
import { closeDatabase, openDatabase, SCHEMA_VERSION } from "../src/storage/database.js";
import { describePing, inServerOrder, MAX_PING_ROLES, parseRoleIds, pingMentions, pingRoleIds, requestedPingRoles, samePingRoles } from "../src/utils/pingRoles.js";

const GUILD_ID = "900000000000000001";
const LOW = "700000000000000001";
const HIGH = "700000000000000002";
const CHANNEL_ID = "800000000000000001";
const USER_ID = "600000000000000001";

describe("ping roles", () => {
  it("reads a list, or the one role saved before lists", () => {
    expect(pingRoleIds({ roleIds: [LOW, HIGH, LOW, "nope"] })).toEqual([LOW, HIGH]);
    expect(pingRoleIds({ roleId: LOW })).toEqual([LOW]);
    expect(pingRoleIds({ roleId: null })).toEqual([]);
    expect(pingRoleIds(null)).toEqual([]);
  });

  it("reads what a request asks for: a list, one role, nothing, or something broken", () => {
    expect(requestedPingRoles({ roleIds: [LOW, LOW, HIGH] })).toEqual([LOW, HIGH]);
    expect(requestedPingRoles({ roleIds: null })).toEqual([]);
    expect(requestedPingRoles({ roleId: LOW })).toEqual([LOW]);
    expect(requestedPingRoles({ roleId: null })).toEqual([]);
    expect(requestedPingRoles({})).toBeUndefined();
    expect(requestedPingRoles({ roleIds: LOW })).toBeNull();
    expect(requestedPingRoles({ roleIds: [42] })).toBeNull();
    expect(requestedPingRoles({ roleId: 42 })).toBeNull();
    const tooMany = Array.from({ length: MAX_PING_ROLES + 1 }, (_, index) => `70000000000000010${index}`);
    expect(requestedPingRoles({ roleIds: tooMany })).toBeNull();
    // The list wins over the older single role.
    expect(requestedPingRoles({ roleIds: [HIGH], roleId: LOW })).toEqual([HIGH]);
  });

  it("orders roles like the server does, deleted ones last", () => {
    const roles = [
      { id: LOW, position: 1 },
      { id: HIGH, position: 5 },
    ];
    expect(inServerOrder(["700000000000000099", LOW, HIGH], roles)).toEqual([HIGH, LOW, "700000000000000099"]);
  });

  it("builds mentions that ping exactly the chosen roles", () => {
    expect(pingMentions([LOW, HIGH], GUILD_ID)).toEqual({ text: `<@&${LOW}> <@&${HIGH}>`, allowedMentions: { parse: [], roles: [LOW, HIGH] } });
    expect(pingMentions([LOW, GUILD_ID], GUILD_ID)).toEqual({ text: `@everyone <@&${LOW}>`, allowedMentions: { parse: ["everyone"], roles: [LOW] } });
    expect(pingMentions([LOW, GUILD_ID], GUILD_ID, { everyone: false })).toEqual({ text: `<@&${LOW}>`, allowedMentions: { parse: [], roles: [LOW] } });
    expect(pingMentions([], GUILD_ID)).toEqual({ text: "", allowedMentions: { parse: [], roles: [] } });
  });

  it("describes and compares lists for the logs", () => {
    expect(describePing([], GUILD_ID)).toBe("nobody");
    expect(describePing([GUILD_ID, LOW], GUILD_ID)).toBe(`@everyone, <@&${LOW}>`);
    expect(samePingRoles([LOW, HIGH], [HIGH, LOW])).toBe(true);
    expect(samePingRoles([LOW], [LOW, HIGH])).toBe(false);
  });

  it("prefers role_id when an older bot changed it after the list was saved", () => {
    expect(parseRoleIds(JSON.stringify([LOW, HIGH]), LOW)).toEqual([LOW, HIGH]);
    expect(parseRoleIds(JSON.stringify([LOW, HIGH]), HIGH)).toEqual([HIGH]);
    expect(parseRoleIds(JSON.stringify([LOW]), null)).toEqual([]);
    expect(parseRoleIds(null, LOW)).toEqual([LOW]);
    expect(parseRoleIds("not json", LOW)).toEqual([LOW]);
  });

  it("moves each feed's and form feed's one role into its list when the database is upgraded", async () => {
    const folder = await mkdtemp(join(tmpdir(), "rabble-ping-roles-"));
    const file = join(folder, "bot.db");
    let db = openDatabase(file);
    // Back to how schema 53 stored them: one role_id, no role_ids.
    db.exec(`
      ALTER TABLE feeds DROP COLUMN role_ids;
      ALTER TABLE form_feeds DROP COLUMN role_ids;
      INSERT INTO feeds (guild_id, kind, source, url, name, channel_id, role_id, seen, created_by, created_at)
        VALUES ('${GUILD_ID}', 'rss', 'a', 'https://example.com/a', 'A', '${CHANNEL_ID}', '${LOW}', '[]', '${USER_ID}', 0),
               ('${GUILD_ID}', 'rss', 'b', 'https://example.com/b', 'B', '${CHANNEL_ID}', NULL, '[]', '${USER_ID}', 0);
      INSERT INTO form_feeds (guild_id, name, channel_id, role_id, secret, created_by, created_at)
        VALUES ('${GUILD_ID}', 'Apply', '${CHANNEL_ID}', '${HIGH}', 'secret', '${USER_ID}', 0);
      PRAGMA user_version = 53;
    `);
    closeDatabase(db);

    db = openDatabase(file);
    expect(db.prepare("PRAGMA user_version").get().user_version).toBe(SCHEMA_VERSION);
    expect(db.prepare("SELECT role_ids FROM feeds ORDER BY id").all().map((row) => row.role_ids)).toEqual([JSON.stringify([LOW]), null]);
    expect(new FeedStore(db).list(GUILD_ID).map((feed) => feed.roleIds)).toEqual([[LOW], []]);
    expect(new FormFeedStore(db).list(GUILD_ID)[0].roleIds).toEqual([HIGH]);
    // role_id keeps the first role, for an older bot.
    const store = new FeedStore(db);
    store.update(GUILD_ID, 1, { channelId: CHANNEL_ID, roleIds: [HIGH, LOW] });
    expect(db.prepare("SELECT role_id FROM feeds WHERE id = 1").get().role_id).toBe(HIGH);
    closeDatabase(db);
    await rm(folder, { recursive: true, force: true });
  });
});
