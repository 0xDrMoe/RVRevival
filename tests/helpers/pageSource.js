// The source of the site's two scripts as one text, for tests that check
// what the page's code says: app.js (the frame and the public pages) and
// dashboard.js (the signed-in pages). A test that cares which file something
// is in reads that file itself.
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL(`../../src/dashboard/public/${name}`, import.meta.url), "utf8");

export const shellSource = () => read("app.js");
export const dashboardSource = () => read("dashboard.js");
export const pageSource = () => `${shellSource()}\n${dashboardSource()}`;
