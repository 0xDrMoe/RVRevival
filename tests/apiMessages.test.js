import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { apiMessage } from "../src/dashboard/apiMessages.js";

const LANGUAGES = ["en", "es", "de", "fr", "pt", "it", "ar"];
const strings = Object.fromEntries(
  LANGUAGES.map((language) => [language, JSON.parse(readFileSync(new URL(`../src/dashboard/public/locales/${language}.json`, import.meta.url), "utf8"))]),
);
// The API: app.js and the route groups split out of it (src/dashboard/routes/).
const routes = new URL("../src/dashboard/routes/", import.meta.url);
const server = [
  readFileSync(new URL("../src/dashboard/app.js", import.meta.url), "utf8"),
  ...readdirSync(routes).filter((file) => file.endsWith(".js")).map((file) => readFileSync(new URL(file, routes), "utf8")),
].join("\n");
const page = readFileSync(new URL("../src/dashboard/public/app.js", import.meta.url), "utf8");
const used = [...new Set([...server.matchAll(/apiMessage\("(\w+)"/g)].map((match) => match[1]))];
const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

describe("API error messages", () => {
  it("sends the English text with its key and values", () => {
    expect(apiMessage("ownerOnly")).toEqual({ message: "Only the server owner can change this.", key: "api_ownerOnly" });
    expect(apiMessage("planLimitPro", { limit: 15 })).toEqual({ message: "This is the most a server can have (15).", key: "api_planLimitPro", values: { limit: 15 } });
    expect(() => apiMessage("noSuchMessage")).toThrow(/api_noSuchMessage/);
  });

  it("has every message the API sends in every language, with the same placeholders", () => {
    expect(used.length).toBeGreaterThan(50);
    for (const name of used) {
      const english = strings.en[`api_${name}`];
      expect(typeof english, name).toBe("string");
      for (const language of LANGUAGES) {
        expect(typeof strings[language][`api_${name}`], `${language} api_${name}`).toBe("string");
        expect(placeholders(strings[language][`api_${name}`]), `${language} api_${name}`).toEqual(placeholders(english));
      }
    }
  });

  it("no longer writes plain English messages in the API", () => {
    expect(server).not.toMatch(/message: "[A-Z][^"]*\."/);
    expect(server).not.toMatch(/refuse\(["`][A-Z]/);
  });

  it("is shown in the reader's language by the page", () => {
    expect(page).toContain("translateApiMessage(data)");
    expect(page).toMatch(/Object\.hasOwn\(state\.strings, data\.key\)/);
  });
});
