// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { TimelineScrollbar } from "./TimelineScrollbar";

let root: Root;
let viewport: HTMLElement;
let host: HTMLElement;
let resized: () => void;

/** A 500 px pane over `content` px of thread; jsdom lays nothing out. */
function layout(content: number, scrollTop = 0) {
  Object.defineProperties(viewport, {
    clientHeight: { configurable: true, value: 500 },
    scrollHeight: { configurable: true, value: content },
  });
  viewport.scrollTop = scrollTop;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "setTimeout"] });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  Element.prototype.setPointerCapture = vi.fn();
  viewport = document.createElement("div");
  viewport.append(document.createElement("div"));
  host = document.createElement("div");
  document.body.append(viewport, host);
  layout(2_000);
  root = createRoot(host);
  await act(async () => root.render(<TimelineScrollbar viewport={viewport} />));
  const box = (top: number, height: number) => () => new DOMRect(0, top, 12, height);
  bar().getBoundingClientRect = box(0, 500);
  thumb().getBoundingClientRect = () =>
    box(Number.parseFloat(thumb().style.translate.split(" ")[1]!), 125)();
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const bar = () => host.firstElementChild as HTMLElement;
const thumb = () => bar().firstElementChild as HTMLElement;
const press = (type: string, clientY: number) =>
  act(async () => {
    bar().dispatchEvent(
      new PointerEvent(type, { bubbles: true, button: 0, clientY, pointerId: 1 }),
    );
  });

it("shows how much of the thread is in view, and where", () => {
  expect(thumb().style.height).toBe("125px");
  expect(thumb().style.translate).toBe("0 0px");
  viewport.scrollTop = 1_500;
  viewport.dispatchEvent(new Event("scroll"));
  vi.advanceTimersByTime(20);
  expect(thumb().style.translate).toBe("0 375px");
});

it("goes while the whole thread is in view, and comes back as it grows", () => {
  layout(500);
  resized();
  vi.advanceTimersByTime(20);
  expect(bar().hidden).toBe(true);
  layout(1_000);
  resized();
  vi.advanceTimersByTime(20);
  expect(bar().hidden).toBe(false);
  expect(thumb().style.height).toBe("250px");
});

it("scrolls the thread with the thumb, from where it was taken hold of", async () => {
  await press("pointerdown", 40);
  expect(viewport.scrollTop).toBe(0);
  await press("pointermove", 40 + 75);
  expect(viewport.scrollTop).toBe(300);
  await press("lostpointercapture", 115);
  await press("pointermove", 400);
  expect(viewport.scrollTop).toBe(300);
});

it("brings the thread to a press below the thumb", async () => {
  await press("pointerdown", 437.5);
  expect(viewport.scrollTop).toBe(1_500);
});

it("is a press on the thread's own scroller, which stops it following its end", async () => {
  const onPointerDown = vi.fn((event: Event) => event.target);
  viewport.addEventListener("pointerdown", onPointerDown);
  await press("pointerdown", 40);
  expect(onPointerDown).toHaveReturnedWith(viewport);
});
