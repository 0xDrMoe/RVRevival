// "Edit layout": lets the person logged in arrange a page's cards their own
// way. They can drag a card to another place, drag its edges to make it wider
// or taller, hide it, and go back to the page's own layout. Every change also
// has a button and keys, so it works without a mouse and on touch screens.
// The rules of a layout are in layoutModel.js; this file is the page side.
//
// A page that isn't customised is left exactly as it was built: the board only
// takes over its container (as a 12-column grid) while the person is editing
// or has a layout of their own. On narrow screens the cards are one column and
// only their order and visibility apply.
//
// The layout is kept per person and page on the server (/api/me/layouts), so
// it follows them to other browsers, and in this browser's storage, which is
// what's applied first and what holds a change the server couldn't be told.

import {
  clampHeight,
  GRID_COLUMNS,
  HEIGHT_STEP,
  hideItem,
  isDefaultLayout,
  MIN_SPAN,
  moveItem,
  pickLayoutCopy,
  resizeItem,
  resolveLayout,
  savedLayout,
  setItemHeight,
} from "./layoutModel.js";
import { h, icon } from "./ui.js";

// Under these widths (of the board, not the window) cards go to one column,
// and to at most two in a row.
const NARROW_WIDTH = 640;
const MEDIUM_WIDTH = 1000;
const DRAG_START = 5;
const SCROLL_EDGE = 72;
const SCROLL_SPEED = 14;

const reducedMotion = () => document.documentElement.dataset.motion === "reduce" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// `tools` are the page's own helpers: { t, api, toast, remember, recall,
// userId() }. Returns layoutBoard(options), which sets up one page's board.
export function createLayoutBoards({ t, api, toast, remember, recall, userId }) {
  // What the server holds, asked for once per visit: { page: { layout, updatedAt } }.
  let serverCopies = null;
  const loadServerCopies = () => {
    serverCopies ??= api("/api/me/layouts")
      .then((answer) => answer.layouts ?? {})
      .catch(() => null);
    return serverCopies;
  };
  const storageKey = (page) => `layout:${userId() ?? "me"}:${page}`;
  const localCopy = (page) => {
    const copy = recall(storageKey(page));
    return copy && typeof copy === "object" ? copy : null;
  };

  // Keeps the page's layout (null: the page's own) here and on the server.
  // Resolves to false when only this browser has it for now.
  async function keep(page, layout) {
    const key = storageKey(page);
    remember(key, { layout, at: Date.now(), pending: true });
    const copies = await loadServerCopies();
    try {
      if (layout) {
        const kept = await api(`/api/me/layouts/${page}`, { method: "PUT", body: { layout } });
        remember(key, { layout: kept.layout, at: kept.updatedAt });
        if (copies) {
          copies[page] = kept;
        }
      } else {
        await api(`/api/me/layouts/${page}`, { method: "DELETE" });
        remember(key, null);
        if (copies) {
          delete copies[page];
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  // options: `page` (what the layout is saved under), `container` (the element
  // whose cards are arranged) and `items`: [{ id, element, span, label }] in
  // the page's own order, where `span` is the card's usual width in columns.
  // Cards may sit deeper inside the container; they're lifted out while the
  // board is in charge and put back when it isn't.
  // Returns { control }: the "Edit layout" bar to place above the container.
  return function layoutBoard({ page, container, items: given }) {
    const items = given.filter((item) => item?.element);
    const defaults = items.map(({ id, span }) => ({ id, span }));
    const elementOf = new Map(items.map((item) => [item.id, item.element]));
    const labelOf = (id) => {
      const item = items.find((entry) => entry.id === id);
      return item.label ?? item.element.querySelector(".card-title")?.textContent.trim() ?? t("layoutCard", { number: items.indexOf(item) + 1 });
    };

    let arranged = resolveLayout(defaults, localCopy(page)?.layout);
    let mounted = false;
    let editing = false;
    // Set once the person edits, so a late answer from the server can't undo it.
    let touched = false;
    let before = arranged;
    let original = null;
    let mode = "wide";
    const shields = new Map();

    const live = h("span", { class: "visually-hidden", role: "status", "aria-live": "polite" });
    const announce = (text) => {
      live.textContent = text;
    };
    const control = h("div", { class: "layout-bar" });

    // --- Taking over the container, and giving it back ----------------------------

    function mount() {
      if (mounted) {
        return;
      }
      original = {
        children: [...container.childNodes],
        nested: new Map(),
      };
      for (const { element } of items) {
        const parent = element.parentNode;
        if (parent && parent !== container && !original.nested.has(parent)) {
          original.nested.set(parent, [...parent.childNodes]);
        }
      }
      container.replaceChildren(...items.map((item) => item.element));
      container.classList.add("layout-board");
      for (const { element } of items) {
        element.classList.add("layout-item");
      }
      mounted = true;
      watchWidth();
    }

    function unmount() {
      if (!mounted) {
        return;
      }
      for (const { element } of items) {
        element.classList.remove("layout-item", "layout-hidden", "layout-tall");
        element.style.removeProperty("--layout-height");
        delete element.dataset.span;
      }
      for (const [parent, children] of original.nested) {
        parent.replaceChildren(...children);
      }
      container.replaceChildren(...original.children);
      container.classList.remove("layout-board", "is-narrow", "is-medium", "is-editing");
      mounted = false;
      original = null;
    }

    // --- Showing the layout --------------------------------------------------------

    const moved = () => {
      if (reducedMotion()) {
        return () => {};
      }
      const was = new Map(items.map(({ element }) => [element, element.getBoundingClientRect()]));
      return () => {
        for (const [element, rect] of was) {
          const now = element.getBoundingClientRect();
          const dx = rect.left - now.left;
          const dy = rect.top - now.top;
          if ((dx || dy) && rect.width > 0 && now.width > 0) {
            element.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 180, easing: "ease-out" });
          }
        }
      };
    };

    function render({ animate = false } = {}) {
      const custom = !isDefaultLayout(defaults, arranged);
      if (!custom && !editing) {
        unmount();
        renderControl();
        return;
      }
      mount();
      const settle = animate ? moved() : () => {};
      // The card being dragged, or the one with the focus, stays where it is in
      // the page while the others move round it: moving it would end the drag
      // and drop the focus.
      const order = arranged.map((item) => elementOf.get(item.id));
      const held = order.find((element) => element.classList.contains("is-dragged")) ?? order.find((element) => element.contains(document.activeElement)) ?? order[0];
      const at = order.indexOf(held);
      for (let i = at - 1, next = held; i >= 0; next = order[i], i -= 1) {
        if (order[i].nextElementSibling !== next) {
          container.insertBefore(order[i], next);
        }
      }
      for (let i = at + 1, previous = held; i < order.length; previous = order[i], i += 1) {
        if (previous.nextElementSibling !== order[i]) {
          container.insertBefore(order[i], previous.nextElementSibling);
        }
      }
      for (const item of arranged) {
        const element = elementOf.get(item.id);
        element.dataset.span = String(item.span);
        element.classList.toggle("layout-hidden", item.hidden);
        element.classList.toggle("layout-tall", item.height !== null);
        if (item.height === null) {
          element.style.removeProperty("--layout-height");
        } else {
          element.style.setProperty("--layout-height", `${item.height}px`);
        }
      }
      container.classList.toggle("is-editing", editing);
      settle();
      for (const item of arranged) {
        shields.get(item.id)?.update(item);
      }
      renderControl();
    }

    // The board's own width decides how many cards fit in a row.
    let observer = null;
    function watchWidth() {
      const measure = () => {
        const width = container.clientWidth;
        const next = width < NARROW_WIDTH ? "narrow" : width < MEDIUM_WIDTH ? "medium" : "wide";
        container.classList.toggle("is-narrow", next === "narrow");
        container.classList.toggle("is-medium", next === "medium");
        if (next !== mode) {
          mode = next;
          for (const item of arranged) {
            shields.get(item.id)?.update(item);
          }
        }
      };
      measure();
      if (!observer && typeof ResizeObserver === "function") {
        observer = new ResizeObserver(() => mounted && measure());
        observer.observe(container);
      }
    }

    // --- Changes -------------------------------------------------------------------

    // In the two-per-row width a card is half or more of the row, in steps of two columns.
    const widthStep = () => (mode === "medium" ? 2 : 1);
    const minSpan = () => (mode === "medium" ? GRID_COLUMNS / 2 : MIN_SPAN);
    const itemOf = (id) => arranged.find((item) => item.id === id);
    // Cards the page itself isn't showing (another view's, say) are stepped over.
    const shown = (id) => elementOf.get(id).offsetParent !== null;

    function step(id, direction) {
      const index = arranged.findIndex((item) => item.id === id);
      let to = index + direction;
      while (to >= 0 && to < arranged.length && !shown(arranged[to].id)) {
        to += direction;
      }
      if (to < 0 || to >= arranged.length) {
        return;
      }
      place(id, to);
    }

    function place(id, to) {
      arranged = moveItem(arranged, id, to);
      render({ animate: true });
      const visible = arranged.filter((item) => shown(item.id));
      announce(t("layoutMoved", { name: labelOf(id), position: visible.findIndex((item) => item.id === id) + 1, total: visible.length }));
    }

    function widen(id, direction) {
      const size = widthStep();
      const span = itemOf(id).span;
      const next = direction > 0 ? Math.floor(span / size) * size + size : Math.ceil(span / size) * size - size;
      setSpan(id, next);
      announce(t("layoutResized", { name: labelOf(id), columns: itemOf(id).span, total: GRID_COLUMNS }));
    }

    function setSpan(id, span) {
      arranged = resizeItem(arranged, id, span, minSpan());
      render();
    }

    function heighten(id, direction) {
      const current = itemOf(id).height ?? clampHeight(elementOf.get(id).getBoundingClientRect().height);
      setHeight(id, current + direction * HEIGHT_STEP * 2);
    }

    function setHeight(id, height, { quiet = false } = {}) {
      arranged = setItemHeight(arranged, id, height);
      render();
      if (!quiet) {
        const set = itemOf(id).height;
        announce(set === null ? t("layoutHeightAuto", { name: labelOf(id) }) : t("layoutHeightSet", { name: labelOf(id), height: set }));
      }
    }

    function toggleHidden(id) {
      const hidden = !itemOf(id).hidden;
      arranged = hideItem(arranged, id, hidden);
      render();
      announce(t(hidden ? "layoutHid" : "layoutShown", { name: labelOf(id) }));
    }

    // --- Dragging ------------------------------------------------------------------

    // Follows a pointer from `event` until it's let go: onMove(event) while it
    // moves, onEnd(cancelled) at the end. Escape cancels. Near the top or bottom
    // of the window the page scrolls along.
    function track(event, target, { onMove, onEnd }) {
      target.setPointerCapture?.(event.pointerId);
      let last = event;
      let frame = 0;
      const scroll = () => {
        if (last.clientY < SCROLL_EDGE) {
          window.scrollBy(0, -SCROLL_SPEED);
          onMove(last);
        } else if (last.clientY > window.innerHeight - SCROLL_EDGE) {
          window.scrollBy(0, SCROLL_SPEED);
          onMove(last);
        }
        frame = requestAnimationFrame(scroll);
      };
      frame = requestAnimationFrame(scroll);
      const move = (moveEvent) => {
        if (moveEvent.pointerId === event.pointerId) {
          last = moveEvent;
          onMove(moveEvent);
        }
      };
      const finish = (cancelled) => {
        cancelAnimationFrame(frame);
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", cancel);
        window.removeEventListener("keydown", key, true);
        target.releasePointerCapture?.(event.pointerId);
        container.classList.remove("is-dragging");
        onEnd(cancelled);
      };
      const up = (upEvent) => upEvent.pointerId === event.pointerId && finish(false);
      const cancel = (cancelEvent) => cancelEvent.pointerId === event.pointerId && finish(true);
      const key = (keyEvent) => {
        if (keyEvent.key === "Escape") {
          keyEvent.preventDefault();
          keyEvent.stopPropagation();
          finish(true);
        }
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", cancel);
      window.addEventListener("keydown", key, true);
      container.classList.add("is-dragging");
    }

    // Dragging a card over another one takes that card's place.
    function dragMove(event, id, target) {
      const element = elementOf.get(id);
      const start = arranged;
      let began = false;
      // The card just swapped with, ignored until the pointer leaves it, so two
      // cards of different sizes don't swap back and forth.
      let lastOver = null;
      track(event, target, {
        onMove(moveEvent) {
          if (!began) {
            if (Math.hypot(moveEvent.clientX - event.clientX, moveEvent.clientY - event.clientY) < DRAG_START) {
              return;
            }
            began = true;
            element.classList.add("is-dragged");
          }
          const over = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY)?.closest(".layout-item");
          if (!over || over === element || over.parentNode !== container) {
            lastOver = over === element ? null : lastOver;
            return;
          }
          if (over === lastOver) {
            return;
          }
          lastOver = over;
          const overId = items.find((item) => item.element === over)?.id;
          if (overId) {
            arranged = moveItem(arranged, id, arranged.findIndex((item) => item.id === overId));
            render({ animate: true });
          }
        },
        onEnd(cancelled) {
          element.classList.remove("is-dragged");
          if (cancelled) {
            arranged = start;
            render({ animate: true });
          } else if (began && !same(start, arranged)) {
            const visible = arranged.filter((item) => shown(item.id));
            announce(t("layoutMoved", { name: labelOf(id), position: visible.findIndex((item) => item.id === id) + 1, total: visible.length }));
          }
        },
      });
    }

    // Dragging a card's edge: `sides` is "w" (width), "h" (height) or "wh".
    function dragResize(event, id, target, sides) {
      const element = elementOf.get(id);
      const start = arranged;
      const rtl = getComputedStyle(container).direction === "rtl";
      element.classList.add("is-resized");
      track(event, target, {
        onMove(moveEvent) {
          const rect = element.getBoundingClientRect();
          if (sides.includes("w")) {
            const gap = Number.parseFloat(getComputedStyle(container).columnGap) || 0;
            const column = (container.clientWidth - gap * (GRID_COLUMNS - 1)) / GRID_COLUMNS;
            const width = rtl ? rect.right - moveEvent.clientX : moveEvent.clientX - rect.left;
            const size = widthStep();
            const span = Math.round((width + gap) / (column + gap) / size) * size;
            if (span !== itemOf(id).span) {
              setSpan(id, span);
            }
          }
          if (sides.includes("h")) {
            const height = clampHeight(moveEvent.clientY - rect.top);
            if (height !== itemOf(id).height) {
              setHeight(id, height, { quiet: true });
            }
          }
        },
        onEnd(cancelled) {
          element.classList.remove("is-resized");
          if (cancelled) {
            arranged = start;
            render();
            return;
          }
          const item = itemOf(id);
          const parts = [];
          if (sides.includes("w")) {
            parts.push(t("layoutResized", { name: labelOf(id), columns: item.span, total: GRID_COLUMNS }));
          }
          if (sides.includes("h") && item.height !== null) {
            parts.push(t("layoutHeightSet", { name: labelOf(id), height: item.height }));
          }
          announce(parts.join(" "));
        },
      });
    }

    // --- A card's controls while editing --------------------------------------------

    const toolButton = (iconName, label, onclick, extra = "") => h("button", { type: "button", class: `layout-tool ${extra}`.trim(), title: label, "aria-label": label, onclick }, icon(iconName, "icon small"));

    function shieldFor(id) {
      const name = labelOf(id);
      const rtl = () => getComputedStyle(container).direction === "rtl";
      const grip = h(
        "button",
        {
          type: "button",
          class: "layout-tool layout-grip",
          title: t("layoutGripHelp"),
          "aria-label": t("layoutGrip", { name }),
          "aria-describedby": helpId,
          onpointerdown: (event) => {
            if (event.button === 0) {
              event.preventDefault();
              grip.focus({ preventScroll: true });
              dragMove(event, id, grip);
            }
          },
          onkeydown: (event) => {
            const forward = rtl() ? "ArrowLeft" : "ArrowRight";
            const back = rtl() ? "ArrowRight" : "ArrowLeft";
            const resizing = event.shiftKey && mode !== "narrow";
            const actions = resizing
              ? { [forward]: () => widen(id, 1), [back]: () => widen(id, -1), ArrowDown: () => heighten(id, 1), ArrowUp: () => heighten(id, -1) }
              : {
                  [forward]: () => step(id, 1),
                  [back]: () => step(id, -1),
                  ArrowDown: () => step(id, 1),
                  ArrowUp: () => step(id, -1),
                  Home: () => place(id, 0),
                  End: () => place(id, arranged.length - 1),
                };
            const action = !event.altKey && !event.ctrlKey && !event.metaKey ? actions[event.key] : null;
            if (action) {
              event.preventDefault();
              action();
            }
          },
        },
        icon("grip", "icon small"),
      );
      const earlier = toolButton("chevronLeft", t("layoutEarlier", { name }), () => step(id, -1), "layout-step");
      const later = toolButton("chevronRight", t("layoutLater", { name }), () => step(id, 1), "layout-step");
      const narrower = toolButton("minus", t("layoutNarrower", { name }), () => widen(id, -1));
      const wider = toolButton("plus", t("layoutWider", { name }), () => widen(id, 1));
      const widthValue = h("output", { class: "layout-value" });
      const shorter = toolButton("minus", t("layoutShorter", { name }), () => heighten(id, -1));
      const taller = toolButton("plus", t("layoutTaller", { name }), () => heighten(id, 1));
      const heightValue = h("button", { type: "button", class: "layout-value layout-auto", onclick: () => setHeight(id, null) });
      const hide = h("button", { type: "button", class: "layout-tool layout-hide", onclick: () => toggleHidden(id) });
      const sizes = h(
        "span",
        { class: "layout-sizes" },
        h("span", { class: "layout-size", role: "group", "aria-label": t("layoutWidth") }, h("span", { class: "layout-size-name", "aria-hidden": "true" }, t("layoutWidth")), narrower, widthValue, wider),
        h("span", { class: "layout-size", role: "group", "aria-label": t("layoutHeight") }, h("span", { class: "layout-size-name", "aria-hidden": "true" }, t("layoutHeight")), shorter, heightValue, taller),
      );
      const edge = (sides) =>
        h("span", {
          class: `layout-edge layout-edge-${sides}`,
          "aria-hidden": "true",
          onpointerdown: (event) => {
            if (event.button === 0) {
              event.preventDefault();
              event.stopPropagation();
              dragResize(event, id, event.currentTarget, sides);
            }
          },
          ondblclick: sides === "w" ? undefined : () => setHeight(id, null),
        });
      // The controls sit in the card, above what it shows; the shield covers the rest.
      const tools = h("div", { class: "layout-tools", role: "group", "aria-label": name }, grip, earlier, later, sizes, hide);
      const shield = h(
        "div",
        {
          class: "layout-shield",
          // With a mouse the whole card is the handle; a finger scrolls the page
          // unless it starts on the grip.
          onpointerdown: (event) => {
            if (event.button === 0 && event.pointerType === "mouse" && event.target === shield) {
              event.preventDefault();
              dragMove(event, id, shield);
            }
          },
        },
        h("span", { class: "layout-hidden-note" }, icon("eyeOff", "icon small"), t("layoutHiddenNote")),
        edge("w"),
        edge("h"),
        edge("wh"),
      );
      return {
        elements: [tools, shield],
        update(item) {
          const visible = arranged.filter((entry) => shown(entry.id));
          const index = visible.findIndex((entry) => entry.id === id);
          earlier.disabled = index <= 0;
          later.disabled = index === -1 || index === visible.length - 1;
          narrower.disabled = item.span <= minSpan();
          wider.disabled = item.span >= GRID_COLUMNS;
          widthValue.textContent = `${item.span}/${GRID_COLUMNS}`;
          heightValue.textContent = item.height === null ? t("layoutAuto") : `${item.height}px`;
          heightValue.title = item.height === null ? t("layoutAutoHelp") : t("layoutAutoSet");
          heightValue.setAttribute("aria-label", item.height === null ? t("layoutAutoHelp") : `${item.height}px. ${t("layoutAutoSet")}`);
          heightValue.disabled = item.height === null;
          const hideLabel = t(item.hidden ? "layoutShow" : "layoutHide", { name });
          hide.title = hideLabel;
          hide.setAttribute("aria-label", hideLabel);
          hide.setAttribute("aria-pressed", String(item.hidden));
          hide.replaceChildren(icon(item.hidden ? "eye" : "eyeOff", "icon small"));
          shield.classList.toggle("is-hidden", item.hidden);
          tools.classList.toggle("is-compact", elementOf.get(id).clientWidth < 460);
        },
      };
    }

    const helpId = `layout-help-${page}`;

    function startEditing() {
      touched = true;
      before = arranged;
      editing = true;
      mount();
      for (const { id, element } of items) {
        // What's in the card can't be used while it's being arranged.
        for (const child of element.children) {
          if (!child.inert) {
            child.inert = true;
            child.dataset.layoutInert = "";
          }
        }
        element.scrollTop = 0;
        const shield = shieldFor(id);
        shields.set(id, shield);
        element.prepend(shield.elements[0]);
        element.append(shield.elements[1]);
      }
      render();
      announce(t("layoutEditing"));
      control.querySelector(".layout-done")?.focus({ preventScroll: true });
    }

    function stopEditing() {
      editing = false;
      for (const { id, element } of items) {
        shields.get(id)?.elements.forEach((part) => part.remove());
        for (const child of element.querySelectorAll(":scope > [data-layout-inert]")) {
          child.inert = false;
          delete child.dataset.layoutInert;
        }
      }
      shields.clear();
    }

    async function finish() {
      stopEditing();
      const changed = !same(before, arranged);
      render();
      control.querySelector(".layout-edit")?.focus({ preventScroll: true });
      if (!changed) {
        return;
      }
      const custom = !isDefaultLayout(defaults, arranged);
      const synced = await keep(page, custom ? savedLayout(defaults, arranged) : null);
      toast(t(synced ? (custom ? "layoutSaved" : "layoutResetDone") : "layoutSavedHere"), synced ? "ok" : "error");
    }

    function cancel() {
      stopEditing();
      arranged = before;
      render();
      control.querySelector(".layout-edit")?.focus({ preventScroll: true });
    }

    function reset() {
      arranged = resolveLayout(defaults, null);
      render({ animate: true });
      announce(t("layoutResetReady"));
    }

    // --- The bar above the cards ---------------------------------------------------

    function renderControl() {
      control.classList.toggle("is-editing", editing);
      if (!editing) {
        const hidden = arranged.filter((item) => item.hidden).length;
        control.replaceChildren(
          h(
            "button",
            { type: "button", class: "ghost small layout-edit", onclick: startEditing },
            icon("layout", "icon small"),
            t("layoutEdit"),
            hidden > 0 ? h("span", { class: "layout-count" }, t("layoutHiddenCount", { count: hidden })) : null,
          ),
          live,
        );
        return;
      }
      const atDefault = isDefaultLayout(defaults, arranged);
      control.replaceChildren(
        h(
          "p",
          { class: "layout-help", id: helpId },
          icon("layout", "icon small"),
          h("span", {}, h("strong", {}, t("layoutEditingTitle")), " ", h("span", { class: "layout-help-wide" }, t("layoutHelp")), h("span", { class: "layout-help-narrow" }, t("layoutHelpNarrow"))),
        ),
        h(
          "div",
          { class: "layout-actions" },
          h("button", { type: "button", class: "ghost small", disabled: atDefault, onclick: reset }, icon("undo", "icon small"), t("layoutReset")),
          h("button", { type: "button", class: "ghost small", onclick: cancel }, t("cancel")),
          h("button", { type: "button", class: "primary small layout-done", onclick: finish }, icon("check", "icon small"), t("done")),
        ),
        live,
      );
    }

    // Escape leaves editing without keeping the changes (a drag takes it first).
    control.addEventListener("keydown", (event) => {
      if (editing && event.key === "Escape") {
        cancel();
      }
    });
    container.addEventListener("keydown", (event) => {
      if (editing && event.key === "Escape") {
        cancel();
      }
    });
    // A hidden card with a field that must be fixed before saving shows itself.
    container.addEventListener(
      "invalid",
      (event) => {
        const card = event.target.closest?.(".layout-hidden");
        if (card && !editing) {
          card.classList.remove("layout-hidden");
          requestAnimationFrame(() => event.target.reportValidity?.());
        }
      },
      true,
    );

    render();

    // The server's copy, once it's known: it replaces this browser's unless
    // this browser holds a change the server never got.
    loadServerCopies().then((copies) => {
      if (!copies || touched) {
        return;
      }
      const local = localCopy(page);
      const pick = pickLayoutCopy(copies[page], local);
      if (pick.push) {
        keep(page, local.layout);
        return;
      }
      const layout = pick.use === "server" ? copies[page].layout : null;
      if (layout || local) {
        remember(storageKey(page), layout ? { layout, at: copies[page].updatedAt } : null);
      }
      const next = resolveLayout(defaults, layout);
      if (!same(next, arranged)) {
        arranged = next;
        render();
      }
    });

    return { control };
  };
}
