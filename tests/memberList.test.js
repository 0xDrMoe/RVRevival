import { describe, expect, it } from "vitest";
import { listMembers, memberSummary, parseListQuery } from "../src/dashboard/memberList.js";
import { slimMember } from "../src/dashboard/discordApi.js";
import { openDatabase, closeDatabase } from "../src/storage/database.js";
import { CaseAction, CaseStore } from "../src/moderation/caseStore.js";
import { MemberEvent, MemberEventStore } from "../src/members/memberEventStore.js";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-01T00:00:00Z");
const ROLE = "700000000000000001";
// IDs made in 2020, so nobody counts as a new account unless asked.
const OLD = (n) => String(((BigInt(Date.parse("2020-01-01")) - 1420070400000n) << 22n) + BigInt(n));
const NEW_ID = String((BigInt(NOW - DAY - 1420070400000) << 22n) + 5n);

const member = (overrides) => ({
  username: "user",
  displayName: "User",
  avatar: null,
  bot: false,
  joinedAt: NOW - 100 * DAY,
  roles: [],
  timedOutUntil: null,
  boostingSince: null,
  pending: false,
  ...overrides,
});

const MEMBERS = [
  member({ id: OLD(1), username: "alice", displayName: "Alice", joinedAt: NOW - 2 * DAY, roles: [ROLE] }),
  member({ id: OLD(2), username: "bob", displayName: "bob", joinedAt: NOW - 400 * DAY, boostingSince: NOW - DAY }),
  member({ id: OLD(3), username: "helper", displayName: "Helper Bot", bot: true, joinedAt: NOW - 30 * DAY, roles: [ROLE] }),
  member({ id: NEW_ID, username: "zed", displayName: "Zed", joinedAt: NOW - 3600_000, timedOutUntil: NOW + DAY, pending: true }),
];
const CASES = new Map([[OLD(2), { total: 3, warns: 2 }], [NEW_ID, { total: 1, warns: 0 }]]);

const run = (query, extra = {}) =>
  listMembers({ members: MEMBERS, caseCounts: CASES, options: parseListQuery(query), now: NOW, ...extra });
const ids = (result) => result.entries.map((entry) => entry.id);

describe("member list options", () => {
  it("falls back to the defaults for anything unknown", () => {
    expect(parseListQuery({ show: "nope", sort: "x", size: "7", page: "-2", flags: "cases,bogus,cases", role: "abc", joined: "2d" })).toEqual({
      show: "all",
      q: "",
      role: null,
      joined: null,
      flags: ["cases"],
      sort: "joined-desc",
      size: 25,
      page: 1,
    });
  });

  it("drops filters that don't apply to people who left", () => {
    const options = parseListQuery({ show: "left", role: ROLE, joined: "7d", flags: "boosting,warnings", sort: "name-asc" });
    expect(options).toMatchObject({ role: null, joined: null, flags: ["warnings"], sort: "left-desc" });
  });

  it("cuts long searches", () => {
    expect(parseListQuery({ q: ` ${"a".repeat(50)} ` }).q).toHaveLength(32);
  });
});

describe("listing members", () => {
  it("shows everyone, newest member first, by default", () => {
    expect(ids(run({}))).toEqual([NEW_ID, OLD(1), OLD(3), OLD(2)]);
  });

  it("splits people and bots", () => {
    expect(ids(run({ show: "bots" }))).toEqual([OLD(3)]);
    expect(ids(run({ show: "people" }))).not.toContain(OLD(3));
  });

  it("matches part of a name, any case, or an exact ID", () => {
    expect(ids(run({ q: "LIC" }))).toEqual([OLD(1)]);
    expect(ids(run({ q: OLD(2) }))).toEqual([OLD(2)]);
  });

  it("filters by role, no roles, and when they joined", () => {
    expect(ids(run({ role: ROLE, sort: "name-asc" }))).toEqual([OLD(1), OLD(3)]);
    expect(ids(run({ role: "none", sort: "name-asc" }))).toEqual([OLD(2), NEW_ID]);
    expect(ids(run({ joined: "7d" }))).toEqual([NEW_ID, OLD(1)]);
    expect(ids(run({ joined: "1y+" }))).toEqual([OLD(2)]);
  });

  it("filters by flags, all of them at once", () => {
    expect(ids(run({ flags: "cases" }))).toEqual([NEW_ID, OLD(2)]);
    expect(ids(run({ flags: "cases,warnings" }))).toEqual([OLD(2)]);
    expect(ids(run({ flags: "timedout" }))).toEqual([NEW_ID]);
    expect(ids(run({ flags: "newaccount" }))).toEqual([NEW_ID]);
    expect(ids(run({ flags: "boosting" }))).toEqual([OLD(2)]);
    expect(ids(run({ flags: "pending" }))).toEqual([NEW_ID]);
  });

  it("sorts by name, account age and cases", () => {
    expect(ids(run({ sort: "name-asc" }))).toEqual([OLD(1), OLD(2), OLD(3), NEW_ID]);
    expect(ids(run({ sort: "name-desc" }))).toEqual([NEW_ID, OLD(3), OLD(2), OLD(1)]);
    expect(ids(run({ sort: "created-desc" }))[0]).toBe(NEW_ID);
    expect(ids(run({ sort: "cases-desc" })).slice(0, 2)).toEqual([OLD(2), NEW_ID]);
    expect(run({ sort: "cases-desc" }).entries[0]).toMatchObject({ cases: 3, warns: 2 });
  });

  it("sorts by fewest cases, for the Cases column's second click", () => {
    expect(ids(run({ sort: "cases-asc" })).slice(-2)).toEqual([NEW_ID, OLD(2)]);
    expect(parseListQuery({ show: "left", sort: "cases-asc" }).sort).toBe("cases-asc");
  });

  it("sorts by highest role, then by how many roles, with no roles as the lowest", () => {
    const [low, mid, high] = ["700000000000000011", "700000000000000012", "700000000000000013"];
    const rolePositions = new Map([[low, 1], [mid, 5], [high, 9]]);
    const members = [
      member({ id: OLD(1), displayName: "None" }),
      member({ id: OLD(2), displayName: "Mid", roles: [mid] }),
      member({ id: OLD(3), displayName: "Top", roles: [low, high] }),
      member({ id: OLD(4), displayName: "Mid plus", roles: [low, mid] }),
      member({ id: OLD(5), displayName: "Gone role", roles: ["700000000000000099"] }),
    ];
    expect(ids(run({ sort: "roles-desc" }, { members, rolePositions }))).toEqual([OLD(3), OLD(4), OLD(2), OLD(5), OLD(1)]);
    expect(ids(run({ sort: "roles-asc" }, { members, rolePositions }))).toEqual([OLD(1), OLD(5), OLD(2), OLD(4), OLD(3)]);
    // Roles make no sense for people who left.
    expect(parseListQuery({ show: "left", sort: "roles-desc" }).sort).toBe("left-desc");
  });

  it("pages, and clamps a page past the end to the last one", () => {
    const many = Array.from({ length: 60 }, (_, index) => member({ id: OLD(100 + index), joinedAt: NOW - index * DAY }));
    const first = run({}, { members: many });
    expect(first).toMatchObject({ total: 60, page: 1, pages: 3 });
    expect(first.entries).toHaveLength(25);
    const last = run({ page: "9" }, { members: many });
    expect(last).toMatchObject({ page: 3 });
    expect(ids(last)).toEqual(many.slice(50).map((entry) => entry.id));
    expect(run({ size: "100" }, { members: many }).entries).toHaveLength(60);
  });

  it("lists people who left, except anyone back in the server", () => {
    const left = [
      { userId: OLD(50), leftAt: NOW - DAY },
      { userId: OLD(1), leftAt: NOW - 3 * DAY },
      { userId: OLD(51), leftAt: NOW - 5 * DAY },
    ];
    const caseCounts = new Map([[OLD(51), { total: 1, warns: 1 }]]);
    const result = run({ show: "left" }, { left, caseCounts });
    expect(result.entries).toEqual([
      { id: OLD(50), leftAt: NOW - DAY, createdAt: expect.any(Number), cases: 0, warns: 0, voiceMs: 0 },
      { id: OLD(51), leftAt: NOW - 5 * DAY, createdAt: expect.any(Number), cases: 1, warns: 1, voiceMs: 0 },
    ]);
    // People who left keep their time in voice, and sort by it.
    const voiceTimes = new Map([[OLD(51), 90 * 60_000]]);
    expect(ids(run({ show: "left", sort: "voice-desc" }, { left, voiceTimes }))).toEqual([OLD(51), OLD(50)]);
    expect(ids(run({ show: "left", sort: "left-asc" }, { left }))).toEqual([OLD(51), OLD(50)]);
    expect(ids(run({ show: "left", flags: "warnings" }, { left, caseCounts }))).toEqual([OLD(51)]);
  });

  it("sums up the server", () => {
    const left = [{ userId: OLD(50), leftAt: NOW - DAY }, { userId: OLD(51), leftAt: NOW - 30 * DAY }, { userId: OLD(1), leftAt: NOW - DAY }];
    expect(memberSummary({ members: MEMBERS, left, caseCounts: CASES, now: NOW })).toEqual({
      members: 4,
      people: 3,
      bots: 1,
      joinedWeek: 2,
      withCases: 2,
      left: 2,
      leftWeek: 1,
    });
  });
});

describe("slimMember", () => {
  it("keeps what the list needs from Discord's member object", () => {
    expect(
      slimMember({
        nick: null,
        avatar: "server-avatar",
        joined_at: "2026-01-02T00:00:00.000Z",
        premium_since: null,
        communication_disabled_until: null,
        pending: false,
        roles: [ROLE],
        user: { id: OLD(1), username: "alice", global_name: "Alice", avatar: "abc" },
      }),
    ).toEqual({
      id: OLD(1),
      username: "alice",
      displayName: "Alice",
      avatar: "abc",
      bot: false,
      joinedAt: Date.parse("2026-01-02T00:00:00.000Z"),
      roles: [ROLE],
      timedOutUntil: null,
      boostingSince: null,
      pending: false,
    });
  });
});

describe("member list stores", () => {
  it("counts cases and warnings per person, and finds who left last", () => {
    const db = openDatabase();
    const cases = new CaseStore(db);
    const events = new MemberEventStore(db);
    const GUILD = "100000000000000001";
    cases.createCase({ guildId: GUILD, action: CaseAction.WARN, userId: "1", moderatorId: "2" });
    cases.createCase({ guildId: GUILD, action: CaseAction.WARN, userId: "1", moderatorId: "2" });
    cases.createCase({ guildId: GUILD, action: CaseAction.KICK, userId: "1", moderatorId: "2" });
    cases.createCase({ guildId: GUILD, action: CaseAction.NOTE, userId: "3", moderatorId: "2" });
    cases.createCase({ guildId: "100000000000000002", action: CaseAction.WARN, userId: "3", moderatorId: "2" });
    expect(cases.countCasesByUser(GUILD)).toEqual(new Map([["1", { total: 3, warns: 2 }], ["3", { total: 1, warns: 0 }]]));

    events.record(GUILD, "1", MemberEvent.JOIN, 100);
    events.record(GUILD, "1", MemberEvent.LEAVE, 200);
    events.record(GUILD, "2", MemberEvent.LEAVE, 150);
    events.record(GUILD, "2", MemberEvent.JOIN, 300);
    events.record(GUILD, "3", MemberEvent.LEAVE, 400);
    events.record("100000000000000002", "4", MemberEvent.LEAVE, 500);
    expect(events.listLeft(GUILD)).toEqual([
      { userId: "3", leftAt: 400 },
      { userId: "1", leftAt: 200 },
    ]);
    closeDatabase(db);
  });
});
