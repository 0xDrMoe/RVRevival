import { describe, expect, it, vi } from "vitest";
import { addRoles, removeRoles } from "../src/utils/memberRoles.js";

// A member whose role cache, like discord.js's, isn't updated by its own
// requests: an array add or remove would send an out-of-date full list.
function fakeMember(held = []) {
  const onDiscord = new Set(held);
  const cache = new Map(held.map((id) => [id, {}]));
  return {
    onDiscord,
    roles: {
      cache,
      add: vi.fn(async (roleId) => {
        expect(typeof roleId).toBe("string");
        onDiscord.add(roleId);
      }),
      remove: vi.fn(async (roleId) => {
        expect(typeof roleId).toBe("string");
        onDiscord.delete(roleId);
      }),
    },
  };
}

describe("member roles", () => {
  it("adds each missing role on its own, so changes at the same time can't undo each other", async () => {
    const member = fakeMember(["1"]);
    await Promise.all([addRoles(member, ["1", "2", "2"], "Autorole"), addRoles(member, ["3"], "Role persistence")]);
    expect([...member.onDiscord].sort()).toEqual(["1", "2", "3"]);
    expect(member.roles.add).toHaveBeenCalledTimes(2);
    expect(member.roles.add).toHaveBeenCalledWith("2", "Autorole");
  });

  it("keeps a reward just given when the old one is taken right after", async () => {
    const member = fakeMember(["old"]);
    await addRoles(member, ["new"], "Level 10 reward");
    await removeRoles(member, ["old"], "Level 10 reward replaced");
    expect([...member.onDiscord]).toEqual(["new"]);
  });

  it("only removes roles the member has, and returns what changed", async () => {
    const member = fakeMember(["1", "2"]);
    expect(await removeRoles(member, ["2", "9"], "Color roles")).toEqual(["2"]);
    expect(member.roles.remove).toHaveBeenCalledTimes(1);
    expect(await addRoles(member, ["1"], "Autorole")).toEqual([]);
  });
});
