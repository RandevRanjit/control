import { motionReduced } from "./lib/motion";

/**
 * The finish's JS (control/finish.css, owner 31 Dec): which thing is pressed, where the pointer's
 * light falls, the loops' shared phase, and what stands back behind a dialog or the lock's plate.
 * Nothing here runs per frame unless the pointer is moving over something lit.
 */

const PRESSABLE =
  'button, a[href], [role="button"], [role="tab"], [role^="menuitem"], [role="option"]';
const DISABLED = ':disabled, [aria-disabled="true"], [data-disabled]';
/** The surfaces finish.css and index.css (`lit`, `lit-fill`) draw the pointer's light in. */
const LIT =
  ".lit, .lit-fill, .t3-card, .t3-comp, .d-ld, .pill, .t3-send, .dp-o, .hy-upd, .panel.float";
/** A click shorter than a frame still shows as a press. */
const MIN_PRESS_MS = 90;
/** Everything that loops here; each period divides Bloom's 14 s, so one start keeps them in step. */
const LOOPS = new Set(["fx-breath", "fx-lamp", "fx-turn", "fx-fall"]);

/** Installs the listeners on `window` for the page's life. Returns the uninstall, for tests. */
export function installFinish(): () => void {
  const controller = new AbortController();
  const on = <Type extends keyof WindowEventMap>(
    type: Type,
    listener: (event: WindowEventMap[Type]) => void,
    options?: AddEventListenerOptions,
  ) => window.addEventListener(type, listener, { ...options, signal: controller.signal });

  let pressed: { readonly element: Element; readonly at: number } | null = null;
  const release = () => {
    if (pressed === null) return;
    const { element, at } = pressed;
    pressed = null;
    setTimeout(
      () => {
        if (pressed?.element !== element) element.removeAttribute("data-press");
      },
      Math.max(0, MIN_PRESS_MS - (performance.now() - at)),
    );
  };
  const press = (target: EventTarget | null) => {
    const element = target instanceof Element ? target.closest(PRESSABLE) : null;
    release();
    if (element === null || element.matches(DISABLED)) return;
    pressed = { element, at: performance.now() };
    element.setAttribute("data-press", "");
  };
  const isPressKey = (event: KeyboardEvent) => event.key === "Enter" || event.key === " ";
  on("pointerdown", (event) => event.button === 0 && press(event.target), { capture: true });
  on("pointerup", release, { capture: true });
  on("pointercancel", release, { capture: true });
  on("blur", release);
  on(
    "keydown",
    (event) => {
      // Only a control's own key presses it: Enter in a field inside a card is not a press.
      if (!event.repeat && isPressKey(event) && event.target instanceof Element) {
        if (event.target.matches(PRESSABLE)) press(event.target);
      }
    },
    { capture: true },
  );
  on("keyup", (event) => isPressKey(event) && release(), { capture: true });

  let lit: HTMLElement | null = null;
  let pointer = { x: 0, y: 0 };
  let frame = 0;
  const light = (element: HTMLElement | null) => {
    if (element === lit) return;
    lit?.removeAttribute("data-lit");
    lit = element;
    lit?.setAttribute("data-lit", "");
  };
  const place = () => {
    frame = 0;
    if (lit === null) return;
    const rect = lit.getBoundingClientRect();
    lit.style.setProperty("--lx", `${(pointer.x - rect.left).toFixed(1)}px`);
    lit.style.setProperty("--ly", `${(pointer.y - rect.top).toFixed(1)}px`);
  };
  on(
    "pointermove",
    (event) => {
      if (event.pointerType === "touch" || motionReduced()) return light(null);
      pointer = { x: event.clientX, y: event.clientY };
      light(event.target instanceof Element ? event.target.closest<HTMLElement>(LIT) : null);
      if (lit !== null) frame ||= requestAnimationFrame(place);
    },
    { passive: true },
  );
  document.addEventListener("pointerleave", () => light(null), { signal: controller.signal });

  on(
    "animationstart",
    (event) => {
      if (!LOOPS.has(event.animationName) || !(event.target instanceof Element)) return;
      for (const animation of event.target.getAnimations({ subtree: true })) {
        if ("animationName" in animation && LOOPS.has(String(animation.animationName))) {
          if (animation.startTime !== 0) animation.startTime = 0;
        }
      }
    },
    { capture: true },
  );

  return () => {
    controller.abort();
    cancelAnimationFrame(frame);
    light(null);
  };
}

export type BloomKind = "done" | "needs" | "failed" | "new";
const BLOOM_COLORS: Record<BloomKind, string> = {
  done: "var(--st-done)",
  new: "var(--st-done)",
  needs: "var(--arm)",
  failed: "var(--st-failed)",
};

/** Something finished or started to need the owner: one ring on its lamp, one wash across its card. */
export function bloom(input: { ring?: Element | null; wash?: Element | null; kind: BloomKind }) {
  if (motionReduced()) return;
  const add = (host: Element | null | undefined, className: string) => {
    if (!host) return;
    const node = document.createElement("i");
    node.className = className;
    node.style.setProperty("--fx-c", BLOOM_COLORS[input.kind]);
    if (className === "fx-wash") node.append(document.createElement("b"));
    host.append(node);
    setTimeout(() => node.remove(), 950);
  };
  add(input.ring, "fx-ring");
  add(input.wash, "fx-wash");
}

const over = { dialog: 0, plate: 0 };
const BEHIND_MS = 1000;
let settledAt = Number.NEGATIVE_INFINITY;

/** Sets the app back while a dialog or the lock's plate is over it. Returns the step forward. */
export function standBehind(kind: keyof typeof over): () => void {
  const root = document.documentElement;
  const sync = () => {
    const names = (["dialog", "plate"] as const).filter((name) => over[name] > 0);
    if (names.length > 0) root.dataset.over = names.join(" ");
    else delete root.dataset.over;
    settledAt = performance.now() + BEHIND_MS;
  };
  over[kind] += 1;
  sync();
  return () => {
    over[kind] -= 1;
    sync();
  };
}

/**
 * An element's box in the app's own pixels. While the app stands back, getBoundingClientRect
 * answers in scaled ones, which must never be kept as a layout size or position.
 */
export function layoutRect(element: Element): DOMRect {
  const rect = element.getBoundingClientRect();
  if (over.dialog + over.plate === 0 && performance.now() > settledAt) return rect;
  const app = element.closest<HTMLElement>("[data-fx-behind]");
  if (app === null || app.offsetWidth === 0) return rect;
  const box = app.getBoundingClientRect();
  const scale = box.width / app.offsetWidth;
  return new DOMRect(
    app.offsetLeft + (rect.x - box.x) / scale,
    app.offsetTop + (rect.y - box.y) / scale,
    rect.width / scale,
    rect.height / scale,
  );
}
