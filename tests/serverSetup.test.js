import { PermissionFlagsBits } from "discord.js";
import { describe, expect, it } from "vitest";
import { ChannelType, SetupError, bitsOf, setupServer } from "../tools/serverSetup.js";
import * as layout from "../tools/supportServerLayout.js";

const GUILD = "100000000000000001";
const BOT = "200000000000000001";
const BOT_ROLE = "300000000000000001";
const OWNER_ROLE = "300000000000000002";

// A small in-memory Discord server that answers the REST calls the setup makes.
function fakeDiscord({ admin = true, community = false, onboarding = null, failForums = false } = {}) {
  let next = 500000000000000000n;
  const id = () => String((next += 1n));
  const state = {
    guild: { id: GUILD, name: "Rabble", owner_id: "900000000000000001", features: community ? ["COMMUNITY"] : [], verification_level: 0, explicit_content_filter: 0, default_message_notifications: 0 },
    roles: [
      { id: GUILD, name: "@everyone", position: 0, permissions: String(PermissionFlagsBits.MentionEveryone | PermissionFlagsBits.SendMessages), color: 0, hoist: false, managed: false },
      { id: OWNER_ROLE, name: "Owner", position: 1, permissions: "0", color: 0, hoist: false, managed: false },
      { id: BOT_ROLE, name: "Rabble", position: 2, permissions: String(admin ? PermissionFlagsBits.Administrator : PermissionFlagsBits.ManageRoles), color: 0, hoist: false, managed: true },
    ],
    channels: [],
    messages: new Map(),
    onboarding,
    writes: [],
  };
  const textCat = { id: id(), name: "Text Channels", type: ChannelType.CATEGORY, position: 0, permission_overwrites: [] };
  const voiceCat = { id: id(), name: "Voice Channels", type: ChannelType.CATEGORY, position: 1, permission_overwrites: [] };
  const general = { id: id(), name: "general", type: ChannelType.TEXT, parent_id: textCat.id, position: 0, permission_overwrites: [] };
  state.channels.push(textCat, voiceCat, general, { id: id(), name: "General", type: ChannelType.VOICE, parent_id: voiceCat.id, position: 0, permission_overwrites: [] });
  state.messages.set(general.id, [{ id: "1" }]);

  const channel = (cid) => state.channels.find((c) => c.id === cid);
  const api = {
    async get(path) {
      if (path === "/users/@me") return { id: BOT, username: "Rabble" };
      if (path === `/guilds/${GUILD}`) return { ...state.guild, roles: structuredClone(state.roles) };
      if (path === `/guilds/${GUILD}/members/${BOT}`) return { roles: [BOT_ROLE] };
      if (path === `/guilds/${GUILD}/roles`) return structuredClone(state.roles);
      if (path === `/guilds/${GUILD}/channels`) return structuredClone(state.channels);
      if (path === `/guilds/${GUILD}/onboarding`) return structuredClone(state.onboarding ?? { enabled: false, prompts: [] });
      const messages = path.match(/^\/channels\/(\d+)\/messages/);
      if (messages) return state.messages.get(messages[1]) ?? [];
      throw new Error(`unexpected GET ${path}`);
    },
    async post(path, body) {
      state.writes.push(["POST", path]);
      if (path === `/guilds/${GUILD}/roles`) {
        state.roles.forEach((r) => { if (r.position >= 1 && r.id !== GUILD) r.position += 1; });
        const role = { id: id(), managed: false, position: 1, ...body };
        state.roles.push(role);
        return role;
      }
      if (path === `/guilds/${GUILD}/channels`) {
        if (failForums && body.type === ChannelType.FORUM) throw new Error("Invalid Form Body");
        if ([ChannelType.FORUM, ChannelType.ANNOUNCEMENT].includes(body.type) && !state.guild.features.includes("COMMUNITY")) throw new Error("needs Community");
        const created = { id: id(), position: state.channels.length, ...body };
        state.channels.push(created);
        return created;
      }
      const messages = path.match(/^\/channels\/(\d+)\/messages$/);
      if (messages) {
        const message = { id: id(), author: { id: BOT }, ...body };
        state.messages.set(messages[1], [message, ...(state.messages.get(messages[1]) ?? [])]);
        return message;
      }
      throw new Error(`unexpected POST ${path}`);
    },
    async patch(path, body) {
      state.writes.push(["PATCH", path]);
      if (path === `/guilds/${GUILD}`) return Object.assign(state.guild, body);
      if (path === `/guilds/${GUILD}/roles`) {
        for (const { id: rid, position } of body) state.roles.find((r) => r.id === rid).position = position;
        // The bot's role stays above everything it moved.
        state.roles.find((r) => r.id === BOT_ROLE).position = body.length + 1;
        return state.roles;
      }
      const role = path.match(/^\/guilds\/\d+\/roles\/(\d+)$/);
      if (role) return Object.assign(state.roles.find((r) => r.id === role[1]), body);
      if (path === `/guilds/${GUILD}/channels`) {
        for (const { id: cid, position } of body) channel(cid).position = position;
        return {};
      }
      const edit = path.match(/^\/channels\/(\d+)\/messages\/(\d+)$/);
      if (edit) return Object.assign(state.messages.get(edit[1]).find((m) => m.id === edit[2]), body);
      const ch = path.match(/^\/channels\/(\d+)$/);
      if (ch) return Object.assign(channel(ch[1]), structuredClone(body));
      throw new Error(`unexpected PATCH ${path}`);
    },
    async put(path, body) {
      state.writes.push(["PUT", path]);
      if (path === `/guilds/${GUILD}/onboarding`) return (state.onboarding = body);
      throw new Error(`unexpected PUT ${path}`);
    },
  };
  return { api, state, general };
}

const run = (api, options = {}) => setupServer({ api, guildId: GUILD, layout, log: () => {}, ...options });
const named = (state, name, type) => state.channels.find((c) => c.name === name && (type === undefined || c.type === type));
const roleNamed = (state, name) => state.roles.find((r) => r.name === name);
const overwrite = (channel, targetId) => channel.permission_overwrites.find((o) => o.id === targetId);
const has = (bits, name) => (BigInt(bits) & PermissionFlagsBits[name]) !== 0n;

describe("support server setup", () => {
  it("builds every role, category and channel on a fresh server", async () => {
    const { api, state, general } = fakeDiscord();
    const summary = await run(api);

    for (const spec of layout.ROLES) expect(roleNamed(state, spec.name), spec.name).toBeTruthy();
    for (const category of layout.CATEGORIES) {
      expect(state.channels.filter((c) => c.name === category.name), category.name).toHaveLength(1);
      for (const spec of category.channels) expect(named(state, spec.name), spec.name).toBeTruthy();
    }
    expect(summary.supporterRoleId).toBe(roleNamed(state, "Pro Supporter").id);
    expect(summary.warnings).toEqual([]);

    // The default #general is reused and moved, not duplicated.
    expect(state.channels.filter((c) => c.name === "general")).toHaveLength(1);
    expect(named(state, "general").parent_id).toBe(named(state, "💬 COMMUNITY").id);
    expect(general.id).toBe(named(state, "general").id);
    // ...and so is the default General voice channel, as Lounge.
    expect(named(state, "General")).toBeUndefined();
    expect(named(state, "Lounge").parent_id).toBe(named(state, "🔊 VOICE").id);

    // @everyone can no longer ping everyone.
    expect(has(roleNamed(state, "@everyone").permissions, "MentionEveryone")).toBe(false);
    expect(BigInt(roleNamed(state, "@everyone").permissions)).toBe(bitsOf(layout.EVERYONE_PERMISSIONS));
  });

  it("turns on Community and uses announcement channels and forums", async () => {
    const { api, state } = fakeDiscord();
    await run(api);
    expect(state.guild.features).toContain("COMMUNITY");
    expect(state.guild.rules_channel_id).toBe(named(state, "rules").id);
    expect(state.guild.public_updates_channel_id).toBe(named(state, "mod-updates").id);
    expect(state.guild.verification_level).toBe(2);
    expect(state.guild.explicit_content_filter).toBe(2);
    expect(named(state, "announcements").type).toBe(ChannelType.ANNOUNCEMENT);
    expect(named(state, "help").type).toBe(ChannelType.FORUM);
    expect(named(state, "help").available_tags.map((t) => t.name)).toContain("Solved");
  });

  it("orders the roles under Rabble, top to bottom as in the layout", async () => {
    const { api, state } = fakeDiscord();
    await run(api);
    const order = state.roles.filter((r) => r.position < roleNamed(state, "Rabble").position && r.id !== GUILD).sort((a, b) => b.position - a.position).map((r) => r.name);
    expect(order).toEqual([...layout.ROLES.map((r) => r.name), "Owner"]);
    expect(has(roleNamed(state, "Founder").permissions, "Administrator")).toBe(true);
    expect(has(roleNamed(state, "Moderator").permissions, "BanMembers")).toBe(true);
    expect(has(roleNamed(state, "Moderator").permissions, "ManageRoles")).toBe(false);
    expect(roleNamed(state, "Pro Supporter").color).toBe(0xf5b942);
  });

  it("sets the permissions that keep private areas private", async () => {
    const { api, state } = fakeDiscord();
    await run(api);
    const staffChat = named(state, "staff-chat");
    expect(has(overwrite(staffChat, GUILD).deny, "ViewChannel")).toBe(true);
    expect(has(overwrite(staffChat, roleNamed(state, "Moderator").id).allow, "ViewChannel")).toBe(true);
    expect(has(overwrite(staffChat, BOT).allow, "ViewChannel")).toBe(true);
    expect(overwrite(staffChat, BOT).type).toBe(1);

    const proChat = named(state, "pro-chat");
    expect(has(overwrite(proChat, roleNamed(state, "Pro Supporter").id).allow, "ViewChannel")).toBe(true);
    expect(overwrite(proChat, roleNamed(state, "Beta Tester").id)).toBeUndefined();

    const devChat = named(state, "dev-chat");
    expect(overwrite(devChat, roleNamed(state, "Moderator").id)).toBeUndefined();

    const rules = named(state, "rules");
    expect(has(overwrite(rules, GUILD).deny, "SendMessages")).toBe(true);
    expect(has(overwrite(rules, roleNamed(state, "Admin").id).allow, "SendMessages")).toBe(true);

    // Channel overwrites win over the category's: staff can read logs but not post.
    const modLog = named(state, "mod-log");
    const mod = overwrite(modLog, roleNamed(state, "Moderator").id);
    expect(has(mod.allow, "ViewChannel")).toBe(true);
    expect(has(mod.deny, "SendMessages")).toBe(true);
  });

  it("switches on Onboarding with ping roles and public default channels", async () => {
    const { api, state } = fakeDiscord();
    await run(api);
    expect(state.onboarding.enabled).toBe(true);
    const option = state.onboarding.prompts[0].options.find((o) => o.title === "Updates");
    expect(option.role_ids).toEqual([roleNamed(state, "Updates Ping").id]);
    expect(state.onboarding.default_channel_ids).toContain(named(state, "help").id);
    expect(state.onboarding.default_channel_ids).not.toContain(named(state, "staff-chat").id);
    expect(state.onboarding.default_channel_ids).not.toContain(named(state, "pro-chat").id);
  });

  it("reuses Discord's own moderator-only channel as the updates channel", async () => {
    const { api, state } = fakeDiscord({ community: true });
    state.channels.push({ id: "600000000000000001", name: "moderator-only", type: ChannelType.TEXT, position: 5, permission_overwrites: [] });
    await run(api);
    expect(state.channels.find((c) => c.id === "600000000000000001").name).toBe("mod-updates");
    expect(state.guild.public_updates_channel_id).toBe("600000000000000001");
  });

  it("leaves Onboarding alone when it's already on", async () => {
    const onboarding = { enabled: true, prompts: [{ title: "Mine" }] };
    const { api, state } = fakeDiscord({ community: true, onboarding });
    await run(api);
    expect(state.onboarding).toBe(onboarding);
  });

  it("posts the first messages with channel links, only into empty channels", async () => {
    const { api, state } = fakeDiscord();
    await run(api);
    const welcome = state.messages.get(named(state, "welcome").id)[0];
    expect(welcome.content).toContain(`<#${named(state, "help").id}>`);
    expect(welcome.content).toContain("https://rabble.bot/guide");
    expect(welcome.content).not.toMatch(/\{[#\w]/);
    expect(welcome.allowed_mentions).toEqual({ parse: [] });
    expect(state.messages.get(named(state, "rules").id)).toHaveLength(1);
    expect(state.messages.get(named(state, "faq").id)).toHaveLength(1);
  });

  it("updates Rabble's own messages on a re-run, and nobody else's", async () => {
    const { api, state } = fakeDiscord();
    await run(api, { dashboardUrl: "https://old.example.com" });
    const welcome = state.messages.get(named(state, "welcome").id)[0];
    const welcomeId = welcome.id;
    expect(welcome.content).toContain("https://old.example.com/guide");
    // Someone else posted in #rules and #faq after Rabble, and #faq's own message is gone.
    const rules = state.messages.get(named(state, "rules").id);
    rules.unshift({ id: "800000000000000001", author: { id: "900000000000000001" }, content: "pinned note from Moe" });
    state.messages.set(named(state, "faq").id, [{ id: "800000000000000002", author: { id: "900000000000000001" }, content: "Moe's own FAQ" }]);

    state.writes.length = 0;
    const summary = await run(api);
    expect(welcome.id).toBe(welcomeId);
    expect(welcome.content).toContain("https://rabble.bot/guide");
    expect(welcome.content).not.toContain("old.example.com");
    expect(rules[1].content).toContain("https://discord.com/guidelines");
    expect(rules[0].content).toBe("pinned note from Moe");
    expect(state.messages.get(named(state, "faq").id)).toEqual([{ id: "800000000000000002", author: { id: "900000000000000001" }, content: "Moe's own FAQ" }]);
    expect(state.writes.filter(([method]) => method === "POST")).toEqual([]);
    expect(summary.updated).toBe(1); // only #welcome had a link that changed
  });

  it("warns when the dashboard address is still the old one", async () => {
    const { api } = fakeDiscord();
    const summary = await run(api, { dashboardUrl: "https://rabble.cedartechsolutions.ca" });
    expect(summary.warnings.some((w) => w.includes("DASHBOARD_URL"))).toBe(true);
  });

  it("changes nothing when run again", async () => {
    const { api, state } = fakeDiscord();
    await run(api);
    state.writes.length = 0;
    const summary = await run(api);
    expect(state.writes).toEqual([]);
    expect(summary.created + summary.updated).toBe(0);
  });

  it("keeps overwrites the layout doesn't manage", async () => {
    const { api, state } = fakeDiscord();
    await run(api);
    const general = named(state, "general");
    general.permission_overwrites.push({ id: "700000000000000001", type: 1, allow: "0", deny: String(PermissionFlagsBits.SendMessages) });
    general.topic = "changed by hand";
    await run(api);
    expect(overwrite(general, "700000000000000001")).toBeTruthy();
    expect(general.topic).toBe(layout.CATEGORIES[1].channels[0].topic);
  });

  it("writes nothing on a dry run", async () => {
    const { api, state } = fakeDiscord();
    const lines = [];
    const summary = await run(api, { dryRun: true, log: (line) => lines.push(line) });
    expect(state.writes).toEqual([]);
    expect(summary.created).toBeGreaterThan(30);
    expect(lines.join("\n")).toContain("would create role Pro Supporter");
    expect(lines.join("\n")).toContain("would turn on Community");
  });

  it("stops with a clear message when Rabble isn't an administrator", async () => {
    const { api, state } = fakeDiscord({ admin: false });
    await expect(run(api)).rejects.toThrow(SetupError);
    await expect(run(api)).rejects.toThrow(/Administrator/);
    expect(state.writes).toEqual([]);
  });

  it("refuses something that isn't a server ID", async () => {
    const { api } = fakeDiscord();
    await expect(setupServer({ api, guildId: "abc", layout, log: () => {} })).rejects.toThrow(/server ID/);
  });

  it("makes text channels when forums can't be created", async () => {
    const { api, state } = fakeDiscord({ failForums: true });
    const summary = await run(api);
    expect(named(state, "help").type).toBe(ChannelType.TEXT);
    expect(summary.warnings.some((w) => w.includes("#help"))).toBe(true);
  });

  it("uses text channels without Community", async () => {
    const { api, state } = fakeDiscord();
    await run(api, { community: false });
    expect(state.guild.features).not.toContain("COMMUNITY");
    expect(named(state, "announcements").type).toBe(ChannelType.TEXT);
    expect(named(state, "suggestions").type).toBe(ChannelType.TEXT);
    expect(state.onboarding).toBeNull();
  });

  it("keeps every first message under Discord's 2,000 characters", () => {
    for (const [key, text] of Object.entries(layout.MESSAGES)) expect(text.replaceAll("{dashboard}", "https://rabble.bot").length, key).toBeLessThan(1900);
  });
});
