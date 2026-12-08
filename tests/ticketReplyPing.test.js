import { describe, expect, it, vi } from "vitest";
import { createReplyPinger, replyPingTarget } from "../src/tickets/replyPing.js";

const MEMBER = "100000000000000001";
const STAFF = "100000000000000002";
const OTHER_STAFF = "100000000000000003";
const ROLE = "200000000000000001";
const QUIET_ROLE = "200000000000000002";

const logger = { debug: vi.fn() };
const ticket = (claimedBy = null) => ({ id: 7, number: 7, guildId: "300000000000000001", userId: MEMBER, claimedBy });

function fakeMessage(authorId, { users = [], roles = [], canPingAll = false, send } = {}) {
  const sent = [];
  return {
    sent,
    author: { id: authorId },
    mentions: { users: new Map(users.map((id) => [id, {}])), roles: new Map(roles.map((id) => [id, {}])) },
    guild: {
      members: { me: { permissions: { has: () => canPingAll } } },
      roles: {
        cache: new Map([
          [ROLE, { id: ROLE, mentionable: true }],
          [QUIET_ROLE, { id: QUIET_ROLE, mentionable: false }],
        ]),
      },
    },
    channel: {
      send:
        send ??
        vi.fn(async (payload) => {
          const post = { payload, delete: vi.fn(async () => {}) };
          sent.push(post);
          return post;
        }),
    },
  };
}

describe("replyPingTarget", () => {
  it("tells the member when anyone else writes", () => {
    expect(replyPingTarget({ message: fakeMessage(STAFF), ticket: ticket(STAFF) })).toEqual({ side: "member", users: [MEMBER], roles: [] });
    expect(replyPingTarget({ message: fakeMessage(STAFF, { users: [MEMBER] }), ticket: ticket() })).toBeNull();
  });

  it("tells whoever claimed the ticket when the member writes", () => {
    expect(replyPingTarget({ message: fakeMessage(MEMBER), ticket: ticket(STAFF), staffRoleIds: [ROLE] })).toEqual({ side: "staff", users: [STAFF], roles: [] });
    expect(replyPingTarget({ message: fakeMessage(MEMBER, { users: [STAFF] }), ticket: ticket(STAFF) })).toBeNull();
    // A staff member's own ticket, claimed by themselves.
    expect(replyPingTarget({ message: fakeMessage(MEMBER), ticket: ticket(MEMBER) })).toBeNull();
  });

  it("tells the staff roles the bot may ping while nobody has claimed it", () => {
    const roles = [ROLE, QUIET_ROLE, ROLE, "200000000000000009"];
    expect(replyPingTarget({ message: fakeMessage(MEMBER), ticket: ticket(), staffRoleIds: roles })).toEqual({ side: "staff", users: [], roles: [ROLE] });
    expect(replyPingTarget({ message: fakeMessage(MEMBER, { canPingAll: true }), ticket: ticket(), staffRoleIds: roles }).roles).toEqual([ROLE, QUIET_ROLE]);
    expect(replyPingTarget({ message: fakeMessage(MEMBER, { roles: [ROLE] }), ticket: ticket(), staffRoleIds: [ROLE] })).toBeNull();
    expect(replyPingTarget({ message: fakeMessage(MEMBER), ticket: ticket(), staffRoleIds: [QUIET_ROLE] })).toBeNull();
    expect(replyPingTarget({ message: fakeMessage(MEMBER), ticket: ticket(), staffRoleIds: [] })).toBeNull();
  });
});

describe("createReplyPinger", () => {
  it("posts a mention and deletes it straight away", async () => {
    const pinger = createReplyPinger({ logger });
    const message = fakeMessage(MEMBER);
    expect(await pinger.ping({ message, ticket: ticket(STAFF), staffRoleIds: [ROLE] })).toBe(true);
    expect(message.sent).toHaveLength(1);
    expect(message.sent[0].payload).toEqual({ content: `<@${STAFF}>`, allowedMentions: { users: [STAFF], roles: [] } });
    expect(message.sent[0].delete).toHaveBeenCalledOnce();
  });

  it("pings each side once, and again only after the other side has answered", async () => {
    const pinger = createReplyPinger({ logger });
    const open = ticket(STAFF);
    const fromMember = () => pinger.ping({ message: fakeMessage(MEMBER), ticket: open });
    const fromStaff = (id = STAFF) => pinger.ping({ message: fakeMessage(id), ticket: open });
    expect(await Promise.all([fromMember(), fromMember(), fromMember()])).toEqual([true, false, false]);
    expect(await fromMember()).toBe(false);
    // Staff answer, however many of them and however often: one ping for the member.
    expect(await fromStaff()).toBe(true);
    expect(await fromStaff(OTHER_STAFF)).toBe(false);
    expect(await fromStaff()).toBe(false);
    // The member answers: a new turn.
    expect(await fromMember()).toBe(true);
    expect(await fromMember()).toBe(false);
    // Each ticket on its own.
    expect(await pinger.ping({ message: fakeMessage(MEMBER), ticket: { ...open, id: 8 } })).toBe(true);
  });

  it("counts a message that already mentions the other side as that turn's ping", async () => {
    const pinger = createReplyPinger({ logger });
    expect(await pinger.ping({ message: fakeMessage(MEMBER, { users: [STAFF] }), ticket: ticket(STAFF) })).toBe(false);
    expect(await pinger.ping({ message: fakeMessage(MEMBER), ticket: ticket(STAFF) })).toBe(false);
  });

  it("never throws, and tries again after a ping that couldn't be sent", async () => {
    const pinger = createReplyPinger({ logger });
    const broken = () => fakeMessage(MEMBER, { send: vi.fn(async () => Promise.reject(new Error("Missing Access"))) });
    expect(await pinger.ping({ message: broken(), ticket: ticket(STAFF) })).toBe(false);
    expect(await pinger.ping({ message: fakeMessage(MEMBER), ticket: ticket(STAFF) })).toBe(true);
    expect(await pinger.ping({ message: fakeMessage(STAFF), ticket: ticket(STAFF) })).toBe(true);
    expect(await pinger.ping({ message: broken(), ticket: ticket(STAFF) })).toBe(false);
    expect(await pinger.ping({ message: fakeMessage(MEMBER), ticket: ticket(STAFF) })).toBe(true);
    // The mention stays when it can't be deleted; the ping still counted.
    const stuck = fakeMessage(OTHER_STAFF, { send: vi.fn(async () => ({ delete: async () => Promise.reject(new Error("Unknown Message")) })) });
    expect(await pinger.ping({ message: stuck, ticket: ticket(STAFF) })).toBe(true);
  });
});
