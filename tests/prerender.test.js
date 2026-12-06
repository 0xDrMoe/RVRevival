import { describe, expect, it } from "vitest";
import { GUIDE } from "../src/dashboard/public/guide.js";
import { CHANGELOG } from "../src/dashboard/public/changelog.js";
import { pageMeta, publicPaths } from "../src/dashboard/public/pageMeta.js";
import { PRO_PRICES } from "../src/dashboard/public/planLimits.js";
import { inline, money, pageBody, yearlySaving } from "../src/dashboard/prerender.js";
import { pageRenderer, publicRobots } from "../src/dashboard/seo.js";

const BASE = "https://dash.example.com";
const bodyOf = (path) => {
  const url = new URL(path, BASE);
  return pageBody(pageMeta(url.pathname, url.search), url.search);
};

describe("page text for readers without scripts", () => {
  it("gives every public page a heading and words of its own", () => {
    const seen = new Set();
    for (const path of publicPaths().filter((entry) => !["/terms", "/privacy"].includes(entry))) {
      const body = bodyOf(path);
      expect(body, path).toMatch(/^<div class="prerender"><(?:h1|p)>/);
      expect(body.match(/<h1>/g), path).toHaveLength(1);
      expect(body.replace(/<[^>]+>/g, "").length, path).toBeGreaterThan(80);
      expect(seen.has(body), `${path} has the same text as another page`).toBe(false);
      seen.add(body);
    }
  });

  it("writes nothing for pages behind a login", () => {
    for (const path of ["/servers", "/dev", "/g/900000000000000001", "/g/900000000000000001/cases", "/appeal/900000000000000001"]) {
      expect(bodyOf(path), path).toBe("");
    }
  });

  it("shows the home page's features, prices and questions", () => {
    const body = bodyOf("/");
    expect(body).toContain('<a href="/guide?topic=moderation">Moderation and cases</a>');
    expect(body).toContain(money(PRO_PRICES.month));
    expect(body).toContain(money(PRO_PRICES.year));
    expect(body).toContain("Does it replace Discord&#39;s own tools?");
    expect(body).toContain('<a href="/pro">');
  });

  it("shows the Pro page's prices and every plan limit", () => {
    const body = bodyOf("/pro");
    expect(body).toContain(`${money(PRO_PRICES.month)} / month`);
    expect(body).toContain(`save ${yearlySaving()}%`);
    expect(body).toContain("<td>Feeds</td><td>10</td><td>20</td>");
    expect(body).toContain("Is there a free trial?");
  });

  it("writes guide topics, parts and the changelog in full", () => {
    expect(bodyOf("/guide?topic=cmdwarn")).toContain("<h1>/warn</h1>");
    expect(bodyOf("/guide?topic=cmdwarn")).toContain("<code>/warn member reason</code>");
    expect(bodyOf(`/guide?part=${GUIDE[0].id}`)).toContain(`<h1>${GUIDE[0].part}</h1>`);
    expect(bodyOf("/guide")).toContain('<a href="/guide?topic=cmdwarn">/warn</a>');
    expect(bodyOf("/changelog")).toContain(`id="v${CHANGELOG[0].version}"`);
  });

  it("never lets text become a tag", () => {
    expect(inline('<img src=x onerror="alert(1)"> **bold** `code` *soft*')).toBe(
      "&#60;img src=x onerror=&#34;alert(1)&#34;&#62; <strong>bold</strong> <code>code</code> <em>soft</em>",
    );
    for (const path of publicPaths()) {
      expect(bodyOf(path), path).not.toMatch(/<script|on\w+="/i);
    }
  });

  it("puts the text inside <main> and the price data in the head", () => {
    const render = pageRenderer('<head><!--%META%--></head><main id="main"><!--%BODY%--></main>', BASE);
    const pro = render("/pro");
    expect(pro).toMatch(/<main id="main"><div class="prerender"><h1>Rabble Pro<\/h1>/);
    expect(pro).toContain('"@type":"FAQPage"');
    expect(pro).toContain(`"price":"${(PRO_PRICES.month.amount / 100).toFixed(2)}"`);
    expect(pro).not.toContain('name="robots"');
    expect(render("/")).toContain('"@type":"FAQPage"');
    expect(render("/servers")).toContain('<main id="main"></main>');
  });

  it("lets search engines read the Pro page", () => {
    expect(publicRobots(BASE)).not.toContain("Disallow: /pro");
  });
});
