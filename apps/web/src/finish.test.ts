// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { bloom, installFinish, layoutRect, standBehind } from "./finish";

let uninstall: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  document.documentElement.dataset.motion = "full";
  uninstall = installFinish();
});

afterEach(() => {
  uninstall();
  document.body.replaceChildren();
  vi.useRealTimers();
});

function mount(html: string) {
  document.body.innerHTML = html;
  return document.body.firstElementChild as HTMLElement;
}

const pointer = (type: string, target: Element, init: PointerEventInit = {}) =>
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, ...init }));
const key = (type: string, target: Element, name: string) =>
  target.dispatchEvent(new KeyboardEvent(type, { bubbles: true, key: name }));

describe("press", () => {
  it("shows on the control under the pointer until it is let go", () => {
    const button = mount("<button><svg></svg></button>");
    pointer("pointerdown", button.firstElementChild!);
    expect(button.hasAttribute("data-press")).toBe(true);
    vi.advanceTimersByTime(500);
    expect(button.hasAttribute("data-press")).toBe(true);
    pointer("pointerup", button);
    vi.advanceTimersByTime(0);
    expect(button.hasAttribute("data-press")).toBe(false);
  });

  it("holds a click shorter than a frame for 90 ms", () => {
    const button = mount("<button></button>");
    pointer("pointerdown", button);
    pointer("pointerup", button);
    vi.advanceTimersByTime(80);
    expect(button.hasAttribute("data-press")).toBe(true);
    vi.advanceTimersByTime(10);
    expect(button.hasAttribute("data-press")).toBe(false);
  });

  it("does not show on what cannot be pressed", () => {
    for (const html of ["<button disabled></button>", '<button aria-disabled="true"></button>']) {
      const button = mount(html);
      pointer("pointerdown", button);
      expect(button.hasAttribute("data-press")).toBe(false);
    }
    const button = mount("<button></button>");
    pointer("pointerdown", button, { button: 2 });
    expect(button.hasAttribute("data-press")).toBe(false);
  });

  it("shows for Enter and Space on the control itself, not in a field inside it", () => {
    const row = mount('<div role="button" tabindex="0"><input /></div>');
    key("keydown", row.querySelector("input")!, "Enter");
    expect(row.hasAttribute("data-press")).toBe(false);
    key("keydown", row, "Enter");
    expect(row.hasAttribute("data-press")).toBe(true);
    key("keyup", row, "Enter");
    vi.advanceTimersByTime(90);
    expect(row.hasAttribute("data-press")).toBe(false);
  });
});

describe("pointer light", () => {
  it("follows the pointer from one lit surface to the next", () => {
    mount('<div class="t3-card"><b></b></div>');
    document.body.insertAdjacentHTML("beforeend", '<div class="pill"></div><p></p>');
    const [card, pill, plain] = [...document.body.children] as HTMLElement[];
    pointer("pointermove", card!.firstElementChild!, { clientX: 30, clientY: 12 });
    vi.advanceTimersToNextFrame();
    expect(card!.hasAttribute("data-lit")).toBe(true);
    expect(card!.style.getPropertyValue("--lx")).toBe("30.0px");
    expect(card!.style.getPropertyValue("--ly")).toBe("12.0px");
    pointer("pointermove", pill!);
    expect([card, pill].map((element) => element!.hasAttribute("data-lit"))).toEqual([false, true]);
    pointer("pointermove", plain!);
    expect(document.querySelector("[data-lit]")).toBeNull();
  });

  it("is off for touch and under Reduce motion", () => {
    const card = mount('<div class="t3-card"></div>');
    pointer("pointermove", card, { pointerType: "touch" });
    expect(card.hasAttribute("data-lit")).toBe(false);
    document.documentElement.dataset.motion = "reduce";
    pointer("pointermove", card);
    expect(card.hasAttribute("data-lit")).toBe(false);
  });
});

describe("bloom", () => {
  it("adds one ring and one wash, and takes them away", () => {
    const card = mount("<div><span></span></div>");
    const lamp = card.firstElementChild!;
    bloom({ ring: lamp, wash: card, kind: "done" });
    expect(lamp.querySelectorAll(".fx-ring")).toHaveLength(1);
    expect(card.querySelectorAll(":scope > .fx-wash")).toHaveLength(1);
    vi.advanceTimersByTime(950);
    expect(card.querySelector(".fx-ring, .fx-wash")).toBeNull();
  });

  it("draws nothing under Reduce motion", () => {
    document.documentElement.dataset.motion = "reduce";
    const card = mount("<div></div>");
    bloom({ ring: card, wash: card, kind: "needs" });
    expect(card.childElementCount).toBe(0);
  });
});

describe("standing back", () => {
  it("lasts until the last thing over the app has gone", () => {
    const first = standBehind("dialog");
    const second = standBehind("dialog");
    const plate = standBehind("plate");
    expect(document.documentElement.dataset.over).toBe("dialog plate");
    first();
    plate();
    expect(document.documentElement.dataset.over).toBe("dialog");
    second();
    expect(document.documentElement.dataset.over).toBeUndefined();
  });

  it("measures in the app's own pixels while the app is scaled", () => {
    // The fake clock starts over each time, so the test before this one is still settling.
    vi.advanceTimersByTime(1_001);
    const app = mount("<div data-fx-behind><p></p></div>");
    const line = app.firstElementChild!;
    Object.defineProperties(app, {
      offsetWidth: { value: 1000 },
      offsetLeft: { value: 0 },
      offsetTop: { value: 0 },
    });
    app.getBoundingClientRect = () => new DOMRect(15, 10, 970, 776);
    line.getBoundingClientRect = () => new DOMRect(15 + 194, 10 + 97, 485, 19.4);
    expect(layoutRect(line).width).toBe(485);
    const forward = standBehind("dialog");
    const { x, y, width, height } = layoutRect(line);
    expect([x, y, width, height].map((value) => Number(value.toFixed(6)))).toEqual([
      200, 100, 500, 20,
    ]);
    forward();
    // Still on its way forward: the scale is undone until it has landed.
    expect(layoutRect(line).width).toBeCloseTo(500);
    vi.advanceTimersByTime(1_001);
    expect(layoutRect(line).width).toBe(485);
  });
});
