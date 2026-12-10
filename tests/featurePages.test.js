// The feature pages: /features and /features/<slug> (public/features.js).
import { afterEach, describe, expect, it } from "vitest";
import { pageBody } from "../src/dashboard/prerender.js";
import { headTags } from "../src/dashboard/seo.js";
import { FEATURE_PAGES, featurePage, featurePath } from "../src/dashboard/public/features.js";
import { GUIDE } from "../src/dashboard/public/guide.js";
import { pageMeta, publicPaths, usePageContent } from "../src/dashboard/public/pageMeta.js";
import { ICONS } from "../src/dashboard/public/ui.js";
import { proDashboard } from "./helpers/proDashboard.js";

usePageContent({ guide: GUIDE });
const TOPICS = new Map(GUIDE.flatMap((part) => part.sections.map((section) => [section.id, section.title])));
const TONES = ["red", "amber", "purple", "cyan", "green", "pink", "blue", "accent"];
const BASE = "https://rabble.example.com";

describe("feature pages", () => {
  it("has a unique address for each page", () => {
    const slugs = FEATURE_PAGES.map((page) => page.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const slug of slugs) {
      expect(slug).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
      expect(featurePage(slug).slug).toBe(slug);
    }
    expect(featurePage("nope")).toBeUndefined();
  });

  it.each(FEATURE_PAGES.map((page) => [page.slug, page]))("%s is complete and fits a search result", (_slug, page) => {
    expect(ICONS[page.icon], `icon ${page.icon}`).toBeTruthy();
    expect(TONES).toContain(page.tone);
    expect(page.name.length).toBeGreaterThan(2);
    // "<title> · Rabble" stays under what search results show.
    expect(page.title.length).toBeLessThanOrEqual(62);
    expect(page.description.length).toBeGreaterThanOrEqual(90);
    expect(page.description.length).toBeLessThanOrEqual(160);
    expect(page.intro.length).toBeGreaterThan(60);
    expect(page.points.length).toBeGreaterThanOrEqual(4);
    expect(page.steps.length).toBe(3);
    expect(page.faq.length).toBeGreaterThanOrEqual(2);
    for (const [title, text] of [...page.points, ...page.faq]) {
      expect(title.trim().length).toBeGreaterThan(3);
      expect(text.trim().length).toBeGreaterThan(20);
    }
    // Every Guide link is a real topic, named as the Guide names it.
    expect(page.guide.length).toBeGreaterThanOrEqual(1);
    for (const [id, title] of page.guide) {
      expect(TOPICS.get(id), `guide topic ${id}`).toBe(title);
    }
  });

  it("never names another bot", () => {
    const words = JSON.stringify(FEATURE_PAGES).toLowerCase();
    for (const name of ["mee6", "dyno", "carl", "arcane", "probot", "ticket tool", "wick", "sapphire", "jockie", "yagpdb", "atlas"]) {
      expect(words).not.toContain(name);
    }
  });

  it("names each page for search results and link previews", () => {
    const [page] = FEATURE_PAGES;
    const meta = pageMeta(featurePath(page));
    expect(meta).toMatchObject({ title: `${page.title} · Rabble`, description: page.description, path: featurePath(page), index: true, feature: page.slug });
    expect(meta.crumbs.map((crumb) => crumb.path)).toEqual(["/features", featurePath(page)]);
    expect(pageMeta("/features")).toMatchObject({ path: "/features", index: true });
    expect(pageMeta("/features/")).toMatchObject({ path: "/features" });
    // An unknown feature is the list.
    expect(pageMeta("/features/nope").path).toBe("/features");
    const titles = FEATURE_PAGES.map((entry) => pageMeta(featurePath(entry)).title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it("lists every page in the sitemap", () => {
    const paths = publicPaths();
    expect(paths).toContain("/features");
    for (const page of FEATURE_PAGES) {
      expect(paths).toContain(featurePath(page));
    }
  });

  it("writes the page's words and questions into the HTML", () => {
    const page = featurePage("tickets");
    const meta = pageMeta(featurePath(page));
    const body = pageBody(meta);
    expect(body).toContain(`<h1>${page.title}</h1>`);
    expect(body).toContain("<h2>What you get</h2>");
    expect(body).toContain('<a href="/guide?topic=tickets">');
    expect(body).toContain('<a href="/features/moderation">Moderation</a>');
    expect(body).not.toContain("**");
    const head = headTags(meta, BASE);
    expect(head).toContain(`<link rel="canonical" href="${BASE}/features/tickets" />`);
    expect(head).toContain('"@type":"BreadcrumbList"');
    expect(head).toContain('"@type":"FAQPage"');
    expect(head).toContain(JSON.stringify(page.faq[0][0]));

    const list = pageBody(pageMeta("/features"));
    for (const entry of FEATURE_PAGES) {
      expect(list).toContain(`<a href="${featurePath(entry)}">`);
    }
    expect(pageBody(pageMeta("/"))).toContain('<a href="/features">');
  });
});

describe("serving the feature pages", () => {
  let app;
  afterEach(async () => {
    await app?.close();
  });

  it("answers each page with its own title, and 404s an unknown one", async () => {
    ({ app } = await proDashboard());
    const list = await app.inject({ method: "GET", url: "/features" });
    expect(list.statusCode).toBe(200);
    expect(list.body).toContain("<title>Features · Rabble</title>");
    for (const page of FEATURE_PAGES) {
      const response = await app.inject({ method: "GET", url: featurePath(page) });
      expect(response.statusCode, page.slug).toBe(200);
      expect(response.body).toContain(`<title>${page.title} · Rabble</title>`);
      expect(response.body).toContain(`<h1>${page.title}</h1>`);
    }
    expect((await app.inject({ method: "GET", url: "/features/nope" })).statusCode).toBe(404);
    const sitemap = await app.inject({ method: "GET", url: "/sitemap.xml" });
    expect(sitemap.body).toContain("/features/automod</loc>");
  });
});
