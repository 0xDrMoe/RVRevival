import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizeColorOptions } from "../src/colors/options.js";
import { createSaveState, normalized } from "../src/dashboard/public/saveState.js";
import { normalizeCardLook } from "../src/images/cardLook.js";

// A "form" here is a plain object, and each field reads one of its keys.
const fieldsFor = (...keys) => Object.fromEntries(keys.map((key) => [key, (form) => form[key]]));

describe("normalized", () => {
  it("treats empty lists as not set and ignores list and key order", () => {
    expect(normalized([])).toBe(normalized(null));
    expect(normalized(undefined)).toBe(normalized(null));
    expect(normalized(["b", "a"])).toBe(normalized(["a", "b"]));
    expect(normalized({ a: 1, b: [] })).toBe(normalized({ b: null, a: 1 }));
    expect(normalized("a")).not.toBe(normalized("b"));
  });
});

describe("what a settings page has left to save", () => {
  it("has nothing to save when the page opens, and names only what was edited", () => {
    const form = { prefix: "!", roles: ["1", "2"] };
    const state = createSaveState(fieldsFor("prefix", "roles"), { prefix: "!", roles: ["2", "1"] });
    state.settle(form)();
    expect(state.changes(form)).toEqual({});
    form.prefix = "?";
    expect(state.changes(form)).toEqual({ prefix: "?" });
    form.prefix = "!";
    expect(state.changes(form)).toEqual({});
  });

  // The Welcome, Leveling and Color roles pages read "all defaults" as null
  // while the server sends every default filled in.
  it.each([
    ["card styles", normalizeCardLook(undefined)],
    ["color role options", normalizeColorOptions(undefined)],
  ])("doesn't count %s the form words differently as a change", (name, fromServer) => {
    const form = { look: null, message: "" };
    const state = createSaveState(fieldsFor("look", "message"), { look: fromServer, message: null });
    state.settle(form)();
    expect(state.changes(form)).toEqual({});

    form.message = "Welcome!";
    expect(state.changes(form)).toEqual({ message: "Welcome!" });
    state.settle(form)({ look: fromServer, message: "Welcome!" });
    expect(state.changes(form)).toEqual({});
  });

  it("has nothing left after a save the server tidied up", () => {
    const form = { message: "  hello  ", limit: 500 };
    const state = createSaveState(fieldsFor("message", "limit"), { message: null, limit: 10 });
    state.settle({ message: "", limit: 10 })();
    expect(state.changes(form)).toEqual({ message: "  hello  ", limit: 500 });
    state.settle(form)({ message: "hello", limit: 100 });
    expect(state.changes(form)).toEqual({});
    // Typing the saved value, or anything else, is compared with what's saved now.
    form.limit = 100;
    expect(state.changes(form)).toEqual({});
    form.limit = 10;
    expect(state.changes(form)).toEqual({ limit: 10 });
  });

  it("still counts what was typed while a save was on its way", () => {
    const form = { message: "one" };
    const state = createSaveState(fieldsFor("message"), { message: null });
    state.settle({ message: "" })();
    const settle = state.settle(form);
    form.message = "two";
    settle({ message: "one" });
    expect(state.changes(form)).toEqual({ message: "two" });
  });

  it("keeps the changes when a save fails", () => {
    const form = { message: "one" };
    const state = createSaveState(fieldsFor("message"), { message: null });
    state.settle({ message: "" })();
    state.settle(form); // sent, never confirmed
    expect(state.changes(form)).toEqual({ message: "one" });
  });

  it("sees a setting that only the server changed", () => {
    const form = { channel: "" };
    const state = createSaveState(fieldsFor("channel"), { channel: null });
    state.settle(form)();
    form.channel = "5";
    state.settle(form)({ channel: "5" });
    form.channel = "";
    expect(state.changes(form)).toEqual({ channel: "" });
  });
});

describe("the settings pages", () => {
  const page = readFileSync(new URL("../src/dashboard/public/dashboard.js", import.meta.url), "utf8");

  it("track changes through saveState.js, at page open and around every save", () => {
    expect(page).toContain('import { createSaveState } from "./saveState.js";');
    expect(page).toContain("saveState.settle(form)();");
    expect(page).toMatch(/const settle = saveState\.settle\(form\);\s+try \{\s+const result = await api\(`\/api\/guilds\/\$\{guildId\}\/settings`, \{ method: "PUT", body: pending \}\);\s+settle\(result\.settings\);/);
  });
});
