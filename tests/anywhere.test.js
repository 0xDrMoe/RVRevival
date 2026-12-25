// Which commands people who added Rabble to their own account (a "user
// install") are offered, and that everything else stays with servers.
import { ApplicationIntegrationType, InteractionContextType } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { ANYWHERE_CONTEXTS, ANYWHERE_INSTALLS, inRabbleServer, isAnywhereCommand } from "../src/commands/anywhere.js";
import { registrationPayload } from "../src/commands/registration.js";
import { registeredCommandData, serverOnlyCommandData } from "../src/permissions/commandRules.js";

const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const SERVER_ONLY = [ApplicationIntegrationType.GuildInstall];
const ANYWHERE = [
  "8ball",
  "avatar",
  "botinfo",
  "choose",
  "coinflip",
  "colorpreview",
  "guide",
  "help",
  "Make it a quote",
  "mydata",
  "ping",
  "remind",
  "roll",
  "time",
  "timestamp",
  "userinfo",
  "whois",
];

describe("commands that work anywhere", () => {
  const payload = registrationPayload(logger);

  it("offers a fixed, short list to people who added Rabble to their account", () => {
    const names = payload.filter(isAnywhereCommand).map((command) => command.name);
    expect(names.sort((a, b) => a.localeCompare(b))).toEqual([...ANYWHERE].sort((a, b) => a.localeCompare(b)));
  });

  it("lets those commands be used in servers, DMs and group chats, from either kind of install", () => {
    for (const command of payload.filter(isAnywhereCommand)) {
      expect(command.contexts, command.name).toEqual([...ANYWHERE_CONTEXTS]);
      expect(command.integration_types, command.name).toEqual([...ANYWHERE_INSTALLS]);
    }
  });

  it("keeps every other command to servers that have Rabble", () => {
    const rest = payload.filter((command) => !isAnywhereCommand(command));
    expect(rest.length).toBeGreaterThan(50);
    for (const command of rest) {
      expect(command.integration_types, command.name).toEqual(SERVER_ONLY);
      expect(command.contexts, command.name).toEqual([InteractionContextType.Guild]);
    }
  });

  it("says a command is for servers only when the command doesn't say where it can be installed", () => {
    expect(registeredCommandData({ name: "rank" }).integration_types).toEqual(SERVER_ONLY);
    const anywhere = { name: "ping", integration_types: [...ANYWHERE_INSTALLS], contexts: [...ANYWHERE_CONTEXTS] };
    expect(registeredCommandData(anywhere)).toMatchObject({ integration_types: [...ANYWHERE_INSTALLS], contexts: [...ANYWHERE_CONTEXTS] });
  });

  it("gives a server's own bot server commands only", () => {
    for (const command of payload.map(serverOnlyCommandData)) {
      expect(command.integration_types, command.name).toEqual(SERVER_ONLY);
      expect(command.contexts, command.name).toEqual([InteractionContextType.Guild]);
    }
  });

  it("knows a server with Rabble from a DM or a server without it", () => {
    expect(inRabbleServer({ inCachedGuild: () => true })).toBe(true);
    expect(inRabbleServer({ inCachedGuild: () => false })).toBe(false);
    expect(inRabbleServer({})).toBe(false);
  });
});
