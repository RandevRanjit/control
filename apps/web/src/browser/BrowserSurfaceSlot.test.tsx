// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { BrowserSurfaceSlot } from "./BrowserSurfaceSlot";
import { useBrowserSurfaceStore } from "./browserSurfaceStore";

let root: Root;
let panel: HTMLElement;
let slotX = 0;
let sliding = false;
let frames = new Map<number, FrameRequestCallback>();

const render = (visible: boolean) =>
  act(() => root.render(<BrowserSurfaceSlot tabId="tab-1" visible={visible} />));

/** One frame of the panel's slide, which carries the slot to `x`. */
const frame = (x: number, still = false) => {
  slotX = x;
  sliding = !still;
  const pending = [...frames.values()];
  frames = new Map();
  act(() => pending.forEach((callback) => callback(0)));
};

const page = () => {
  const { rect, visible } = useBrowserSurfaceStore.getState().byTabId["tab-1"]!;
  return { x: rect?.x, visible };
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  let lastFrame = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++lastFrame, callback);
    return lastFrame;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => void frames.delete(id));
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(slotX, 100, 540, 900),
  );
  panel = document.body.appendChild(document.createElement("div"));
  panel.dataset["previewPanelMode"] = "inline";
  panel.getAnimations = () => (sliding ? [{} as Animation] : []);
  root = createRoot(panel);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  frames = new Map();
  useBrowserSurfaceStore.setState({ activityByTabId: {}, byTabId: {} });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the page in a sliding panel", () => {
  it("comes in with the panel instead of appearing once it has stopped", () => {
    slotX = 1700;
    sliding = true;
    render(true);
    expect(page()).toEqual({ x: 1700, visible: true });

    frame(1400);
    expect(page()).toEqual({ x: 1400, visible: true });
    frame(1189, true);
    expect(page()).toEqual({ x: 1189, visible: true });
    expect(frames.size).toBe(0);
  });

  it("leaves with the panel instead of vanishing off it", () => {
    slotX = 1189;
    sliding = false;
    render(true);

    sliding = true;
    render(false);
    expect(page()).toEqual({ x: 1189, visible: true });
    frame(1500);
    expect(page()).toEqual({ x: 1500, visible: true });
    frame(1728, true);
    expect(page()).toEqual({ x: 1728, visible: false });
    expect(frames.size).toBe(0);
  });

  it("goes at once when the panel does not slide", () => {
    slotX = 1189;
    sliding = false;
    render(true);
    render(false);
    expect(page().visible).toBe(false);
  });
});
