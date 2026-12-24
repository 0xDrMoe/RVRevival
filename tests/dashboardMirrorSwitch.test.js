import { describe, expect, it, vi } from "vitest";
import { mirrorSwitch } from "../src/dashboard/public/ui.js";
import { dashboardSource } from "./helpers/pageSource.js";

// Stand-ins for a switch inside a form, with the two things a browser does
// that matter here: an event travels from an element up through its parents
// until a listener stops it, and flipping a switch fires "input" and then
// "change".
function element(parent = null) {
  const listeners = {};
  const self = {
    checked: false,
    parent,
    addEventListener(type, listener) {
      (listeners[type] ??= []).push(listener);
    },
    listenersFor: (type) => listeners[type] ?? [],
    dispatchEvent(event) {
      let stopped = false;
      const told = { type: event.type, target: self, stopPropagation: () => (stopped = true) };
      for (let at = self; at && !stopped; at = at.parent) {
        at.listenersFor(event.type).forEach((listener) => listener(told));
      }
    },
    // What a click, a tap or the space bar does to a switch.
    flip() {
      self.checked = !self.checked;
      self.dispatchEvent({ type: "input" });
      self.dispatchEvent({ type: "change" });
    },
  };
  return self;
}

// A page like Automod's: a Basic switch standing for the real ones, in a form
// that redraws the Basic switch from the real ones whenever it hears "input"
// or "change", as the page does to stay in step with edits made under Advanced.
function page(real = [false]) {
  const form = element();
  const box = element(form);
  const targets = real.map((checked) => Object.assign(element(form), { checked }));
  const heard = [];
  const redraw = (event) => {
    heard.push(event.type);
    box.checked = targets.some((target) => target.checked);
  };
  form.addEventListener("input", redraw);
  form.addEventListener("change", redraw);
  redraw({ type: "open" });
  heard.length = 0;
  const tellPage = () => form.dispatchEvent({ type: "change" });
  return { form, box, targets, heard, tellPage };
}

describe("a Basic view switch that stands for the saved ones", () => {
  // The bug this guards against: every rule switch in Automod's Basic view
  // stayed where it was, because the form's redraw on "input" put the switch
  // back before the copy on "change" ran.
  it("(the trap) never moves when its state is only copied across on change", () => {
    const { box, targets, tellPage } = page();
    box.addEventListener("change", (event) => {
      event.stopPropagation();
      targets[0].checked = box.checked;
      tellPage();
    });
    box.flip();
    expect(targets[0].checked).toBe(false);
    expect(box.checked).toBe(false);
  });

  it("turns the real switch on, and off again", () => {
    const { box, targets, tellPage } = page();
    expect(mirrorSwitch(box, () => targets, tellPage)).toBe(box);

    box.flip();
    expect(targets[0].checked).toBe(true);
    expect(box.checked).toBe(true);

    box.flip();
    expect(targets[0].checked).toBe(false);
    expect(box.checked).toBe(false);
  });

  it("tells the page once per flip, and keeps the switch's own events from it", () => {
    const { box, targets, heard, tellPage } = page();
    const changed = vi.fn(tellPage);
    mirrorSwitch(box, () => targets, changed);

    box.flip();
    expect(changed).toHaveBeenCalledTimes(1);
    // Only the notice reached the form: neither the "input" nor the "change" of the flip did.
    expect(heard).toEqual(["change"]);
  });

  it("still copies where only change fires", () => {
    const { box, targets, tellPage } = page();
    const changed = vi.fn(tellPage);
    mirrorSwitch(box, () => targets, changed);

    box.checked = true;
    box.dispatchEvent({ type: "change" });
    expect(targets[0].checked).toBe(true);
    expect(box.checked).toBe(true);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("leaves the page alone when there is nothing to copy", () => {
    const { box, targets, tellPage } = page([true]);
    const changed = vi.fn(tellPage);
    mirrorSwitch(box, () => targets, changed);

    // The switch already shows what the real one holds.
    box.dispatchEvent({ type: "input" });
    box.dispatchEvent({ type: "change" });
    expect(changed).not.toHaveBeenCalled();
    expect(targets[0].checked).toBe(true);
  });

  it("moves every switch a group switch stands for, from half on too", () => {
    // The Logging page: one Basic switch for a group of events, some of them off.
    const { box, targets, tellPage } = page([true, true, false]);
    mirrorSwitch(box, () => targets, tellPage);
    expect(box.checked).toBe(true);

    box.flip();
    expect(targets.map((target) => target.checked)).toEqual([false, false, false]);
    expect(box.checked).toBe(false);

    box.flip();
    expect(targets.map((target) => target.checked)).toEqual([true, true, true]);
    expect(box.checked).toBe(true);
  });

  it("reads the real switches when flipped, not when set up", () => {
    // Pages build the Basic switches before the form that holds the real ones exists.
    const { box, tellPage } = page();
    let targets = [];
    mirrorSwitch(box, () => targets, tellPage);
    const late = Object.assign(element(), { checked: false });
    targets = [late];

    box.checked = true;
    box.dispatchEvent({ type: "input" });
    expect(late.checked).toBe(true);
  });
});

describe("the dashboard's Basic switches", () => {
  const source = dashboardSource();

  it("are built with mirrorSwitch on the Automod and Logging pages", () => {
    const body = (name) => {
      const start = source.indexOf(`export async function ${name}(`);
      return source.slice(start, source.indexOf("\nexport async function ", start + 1));
    };
    expect(body("showAutomod")).toMatch(/const quickSwitches = AUTOMOD_RULES\.map\(\(rule\) => \{\s*const box = mirrorSwitch\(/);
    expect(body("showLogging")).toMatch(/const box = mirrorSwitch\(/);
  });

  it("never copy a switch across by hand on change", () => {
    expect(source).not.toMatch(/onchange: \(event\) => \{\s*event\.stopPropagation\(\);/);
  });
});
