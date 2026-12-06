// The site's scripts: app.js (the frame and public pages, for every visitor)
// and dashboard.js (the signed-in pages, fetched when one is opened), search,
// and the Guide's one public address.
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { assetVersion, versionedScripts } from "../src/dashboard/app.js";
import { dashboardSource, shellSource } from "./helpers/pageSource.js";
import { G1, proDashboard } from "./helpers/proDashboard.js";

const shell = shellSource();
const dashboard = dashboardSource();
const imports = (source) => [...source.matchAll(/^import\s[^;]*?from\s+"\.\/([\w.-]+)\.js";/gms)].map((match) => match[1]);

describe("what a visitor downloads", () => {
  it("app.js never imports the dashboard up front, only when a signed-in page is opened", () => {
    expect(imports(shell)).not.toContain("dashboard");
    expect(shell.match(/import\("\.\/dashboard\.js"\)/g)).toHaveLength(1);
    // What only the dashboard's pages use stays out of the visitor's download.
    for (const name of ["automodPresets", "levelCurve", "variables", "customCommandTemplates", "emojiData", "embedImport"]) {
      expect(imports(shell), name).not.toContain(name);
      expect(shell).not.toContain(`"./${name}.js"`);
    }
  });

  it("the public pages are drawn by app.js itself", () => {
    for (const page of ["showLanding", "showPublicGuide", "showStatus", "showChangelog", "showPartners", "showProVisitor", "showPro"]) {
      expect(shell, page).toMatch(new RegExp(`^(?:async )?function ${page}\\(`, "m"));
      expect(dashboard, page).not.toMatch(new RegExp(`function ${page}\\(`));
    }
  });

  it("every page app.js hands to the dashboard is exported there", () => {
    const lazy = [...shell.matchAll(/^const (\w+) = dashboardPage\("(\w+)"\);$/gm)];
    expect(lazy.length).toBeGreaterThan(40);
    for (const [, local, name] of lazy) {
      expect(local).toBe(name);
      expect(dashboard, name).toMatch(new RegExp(`^export async function ${name}\\(`, "m"));
    }
    // And nothing in the dashboard is exported without being used that way.
    const exported = [...dashboard.matchAll(/^export (?:async )?function (\w+)\(/gm)].map((match) => match[1]);
    expect(exported.sort()).toEqual(lazy.map((match) => match[2]).sort());
  });

  it("everything dashboard.js takes from app.js is exported by it", () => {
    const taken = dashboard.match(/import \{([^}]*)\} from "\.\/app\.js";/)[1].split(",").map((name) => name.trim()).filter(Boolean);
    const given = new Set(shell.slice(shell.lastIndexOf("export {")).match(/\{([^}]*)\}/)[1].split(",").map((name) => name.trim()).filter(Boolean));
    expect(taken.length).toBeGreaterThan(50);
    expect(taken.filter((name) => !given.has(name))).toEqual([]);
    expect([...given].filter((name) => !taken.includes(name))).toEqual([]);
  });

  it("is much smaller than the dashboard", () => {
    expect(shell.length).toBeLessThan(220_000);
    expect(dashboard.length).toBeGreaterThan(shell.length * 2);
  });
});

describe("scripts are sent with versioned imports", () => {
  let app;
  afterEach(async () => {
    await app?.close();
  });

  it("rewrites every relative import, and nothing else", () => {
    const version = "0123456789ab";
    const scripts = versionedScripts(version);
    const files = readdirSync(new URL("../src/dashboard/public/", import.meta.url)).filter((name) => name.endsWith(".js"));
    expect(Object.keys(scripts).sort()).toEqual(files.map((name) => `/${name}`).sort());
    for (const name of files) {
      const original = readFileSync(new URL(`../src/dashboard/public/${name}`, import.meta.url), "utf8");
      const sent = scripts[`/${name}`];
      expect(sent.replaceAll(`?v=${version}`, ""), name).toBe(original);
      expect(sent, name).not.toMatch(/(?:from\s*|import\s*\(\s*)"\.\/[\w.-]+\.js"/);
    }
    expect(scripts["/app.js"]).toContain(`import("./dashboard.js?v=${version}")`);
    expect(scripts["/dashboard.js"]).toContain(`from "./app.js?v=${version}"`);
    expect(scripts["/app.js"]).toContain(`from "./ui.js?v=${version}"`);
  });

  it("serves them that way, cached for good under the versioned address", async () => {
    ({ app } = await proDashboard());
    const version = assetVersion();
    const page = (await app.inject({ method: "GET", url: "/" })).body;
    expect(page).toContain(`/app.js?v=${version}`);
    const script = await app.inject({ method: "GET", url: `/app.js?v=${version}` });
    expect(script.statusCode).toBe(200);
    expect(script.headers["content-type"]).toContain("text/javascript");
    expect(script.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect(script.body).toContain(`import("./dashboard.js?v=${version}")`);
    const lazy = await app.inject({ method: "GET", url: `/dashboard.js?v=${version}` });
    expect(lazy.statusCode).toBe(200);
    expect(lazy.body).toContain(`from "./app.js?v=${version}"`);
    // Without the version it is still served, but checked again each time.
    const bare = await app.inject({ method: "GET", url: "/app.js" });
    expect(bare.statusCode).toBe(200);
    expect(bare.headers["cache-control"]).toBe("public, max-age=0");
    // The page's first paint doesn't mention the dashboard's script at all.
    expect(page).not.toContain("dashboard.js");
  });
});

describe("search", () => {
  it("opens for visitors and shows on every page but the home page", () => {
    const open = shell.slice(shell.indexOf("function openSearch()"), shell.indexOf("function openShortcuts()"));
    expect(open).not.toContain("!state.me");
    expect(shell).toContain('document.getElementById("searchButton").hidden = landing;');
  });

  it("lists the site's pages and every Guide page wherever it is opened, loading the Guide first", () => {
    const items = shell.slice(shell.indexOf("function searchItems()"), shell.indexOf("function searchMatches("));
    // Guide parts and topics are added outside the "inside a server" block.
    const serverBlock = items.slice(items.indexOf("if (data) {"), items.indexOf("const sitePages"));
    expect(serverBlock).not.toContain("GUIDE");
    expect(items).toContain("for (const part of GUIDE)");
    expect(items).toContain("for (const topic of GUIDE_TOPICS)");
    for (const path of ["/guide", "/pro", "/status", "/changelog", "/partners"]) {
      expect(items, path).toContain(`["${path}",`);
    }
    const open = shell.slice(shell.indexOf("function openSearch()"), shell.indexOf("function openShortcuts()"));
    expect(open).toMatch(/if \(GUIDE\.length === 0\) \{\s+loadGuide\(\)/);
  });
});

describe("one Guide, at /guide", () => {
  let app;
  afterEach(async () => {
    await app?.close();
  });

  it("the page builds every Guide link without the server", () => {
    expect(shell).toContain('const guideRoot = () => "/guide";');
    expect(shell).not.toMatch(/\/g\/\$\{[^}]+\}\/guide/);
    expect(dashboard).not.toMatch(/\/g\/\$\{[^}]+\}\/guide/);
    expect(dashboard).not.toContain("showGuide");
  });

  it("the old address inside a server goes to the same part or topic", async () => {
    ({ app } = await proDashboard());
    for (const [from, to] of [
      [`/g/${G1}/guide`, "/guide"],
      [`/g/${G1}/guide?topic=cmdban`, "/guide?topic=cmdban"],
      [`/g/${G1}/guide?part=moderation`, "/guide?part=moderation"],
    ]) {
      const response = await app.inject({ method: "GET", url: from });
      expect(response.statusCode, from).toBe(302);
      expect(response.headers.location, from).toBe(to);
    }
    // Other pages of a server are still the dashboard's.
    expect((await app.inject({ method: "GET", url: `/g/${G1}/cases` })).statusCode).toBe(200);
  });
});

describe("HSTS", () => {
  let app;
  afterEach(async () => {
    await app?.close();
  });

  it("covers subdomains only when asked to", async () => {
    ({ app } = await proDashboard());
    expect((await app.inject({ method: "GET", url: "/" })).headers["strict-transport-security"]).toBe("max-age=31536000");
    await app.close();
    ({ app } = await proDashboard({ config: { hstsSubdomains: true } }));
    expect((await app.inject({ method: "GET", url: "/" })).headers["strict-transport-security"]).toBe("max-age=31536000; includeSubDomains");
  });
});
