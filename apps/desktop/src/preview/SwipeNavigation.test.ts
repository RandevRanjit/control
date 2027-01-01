import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  createSwipeNavigation,
  SWIPE_DISTANCE_PX,
  SWIPE_GAP_MS,
  type SwipeDirection,
} from "./SwipeNavigation.ts";

const setup = (options: { back?: boolean; forward?: boolean; pageTakes?: SwipeDirection } = {}) => {
  const host = {
    available: vi.fn(async () => ({
      back: options.back ?? true,
      forward: options.forward ?? true,
    })),
    navigate: vi.fn(),
    pageTakes: (_event: WheelEvent, direction: SwipeDirection) => direction === options.pageTakes,
    show: vi.fn(),
    hide: vi.fn(),
  };
  const { wheel } = createSwipeNavigation(host);
  /** One frame of two fingers moving; the page's answer to the desktop lands in between. */
  const move = async (deltaX: number, deltaY = 0, extra: Partial<WheelEvent> = {}) => {
    wheel({ isTrusted: true, deltaX, deltaY, ...extra } as WheelEvent);
    await vi.advanceTimersByTimeAsync(8);
  };
  const swipe = async (distance: number, deltaY = 0) => {
    for (let i = 0; i < 10; i++) await move(distance / 10, deltaY / 10);
  };
  return { host, move, swipe };
};

const FAR = SWIPE_DISTANCE_PX + 40;

describe("swipe back and forward", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("goes back on a swipe right and forward on a swipe left", async () => {
    const { host, swipe } = setup();
    await swipe(-FAR);
    expect(host.navigate.mock.calls).toEqual([["back"]]);
    await vi.advanceTimersByTimeAsync(SWIPE_GAP_MS);
    await swipe(FAR);
    expect(host.navigate.mock.calls).toEqual([["back"], ["forward"]]);
  });

  it("goes one page however far the fingers glide", async () => {
    const { host, swipe } = setup();
    await swipe(-FAR);
    await swipe(-FAR * 3);
    expect(host.navigate).toHaveBeenCalledOnce();
  });

  it("shows how far there is to go, and puts the arrow away when the fingers stop short", async () => {
    const { host, swipe } = setup();
    await swipe(-SWIPE_DISTANCE_PX / 2);
    expect(host.show).toHaveBeenLastCalledWith("back", 0.5);
    await vi.advanceTimersByTimeAsync(SWIPE_GAP_MS);
    expect(host.hide).toHaveBeenCalledOnce();
    // A second short one starts from nothing.
    await swipe(-SWIPE_DISTANCE_PX / 2);
    expect(host.navigate).not.toHaveBeenCalled();
  });

  it.each([
    ["the page is scrolled up or down", {}, [-FAR, FAR]],
    ["the page scrolls sideways that way", { pageTakes: "back" as const }, [-FAR, 0]],
    ["there is nowhere to go back to", { back: false }, [-FAR, 0]],
  ])("stays put when %s", async (_name, options, [x, y]) => {
    const { host, swipe } = setup(options);
    await swipe(x!, y);
    expect(host.navigate).not.toHaveBeenCalled();
    expect(host.show).not.toHaveBeenCalled();
  });

  it("leaves pinches, sideways mouse wheels and a page's own gestures alone", async () => {
    for (const extra of [{ ctrlKey: true }, { shiftKey: true }, { defaultPrevented: true }]) {
      const { host, move } = setup();
      for (let i = 0; i < 20; i++) await move(-20, 0, extra);
      expect(host.navigate).not.toHaveBeenCalled();
    }
  });
});
