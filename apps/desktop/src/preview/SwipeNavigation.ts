// @effect-diagnostics globalTimers:off - Runs in the page, without an Effect runtime.
/**
 * Two-finger sideways swipes that go back and forward, which Electron leaves to the app.
 *
 * A swipe belongs to the page while the page can use it: something under the pointer scrolls that
 * way, the page cancels the event, or it opted out with `overscroll-behavior`. The arrow fills as
 * the fingers move and the tab goes once it is full.
 */
export type SwipeDirection = "back" | "forward";

export const SWIPE_DISTANCE_PX = 160;
/** A trackpad sends an event a frame, glide included, so a pause this long starts a new swipe. */
export const SWIPE_GAP_MS = 120;
/** Movement before a gesture counts as sideways or not. */
const AXIS_PX = 12;

export interface SwipeHost {
  /** Where the tab can go right now. Nowhere while another swipe is still gliding. */
  readonly available: () => Promise<Readonly<Record<SwipeDirection, boolean>>>;
  readonly navigate: (direction: SwipeDirection) => void;
  /** Whether the page itself uses a swipe this way. */
  readonly pageTakes: (event: WheelEvent, direction: SwipeDirection) => boolean;
  /** `progress` runs from 0 to 1. */
  readonly show: (direction: SwipeDirection, progress: number) => void;
  readonly hide: () => void;
}

interface Swipe {
  x: number;
  y: number;
  /** Null until the gesture is known to be a swipe this tab can follow. */
  direction: SwipeDirection | null;
  /** The rest of the gesture belongs to the page, or already went somewhere. */
  ignored: boolean;
  asked: boolean;
  last: WheelEvent;
}

export const createSwipeNavigation = (host: SwipeHost) => {
  let swipe: Swipe | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const ignore = (current: Swipe) => {
    current.ignored = true;
    if (current.direction) host.hide();
  };

  const follow = (current: Swipe, direction: SwipeDirection) => {
    const distance = direction === "back" ? -current.x : current.x;
    if (Math.abs(current.y) > Math.abs(current.x)) return ignore(current);
    host.show(direction, Math.min(1, Math.max(0, distance / SWIPE_DISTANCE_PX)));
    if (distance < SWIPE_DISTANCE_PX) return;
    ignore(current);
    host.navigate(direction);
  };

  return {
    wheel: (event: WheelEvent) => {
      // Ctrl is a pinch, and Shift a mouse wheel turned sideways.
      if (!event.isTrusted || event.ctrlKey || event.shiftKey) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (swipe?.direction && !swipe.ignored) host.hide();
        swipe = null;
      }, SWIPE_GAP_MS);
      swipe ??= { x: 0, y: 0, direction: null, ignored: false, asked: false, last: event };
      const current = swipe;
      const { last } = current;
      current.last = event;
      if (current.ignored) return;
      // The page's own window listeners run after this one, so its answer shows an event later.
      if (event.defaultPrevented || last.defaultPrevented) return ignore(current);
      current.x += event.deltaX;
      current.y += event.deltaY;
      if (current.direction) return follow(current, current.direction);
      if (current.asked || Math.abs(current.x) + Math.abs(current.y) < AXIS_PX) return;
      const direction = current.x < 0 ? "back" : "forward";
      if (Math.abs(current.x) < 2 * Math.abs(current.y) || host.pageTakes(event, direction))
        return ignore(current);
      current.asked = true;
      void host.available().then(
        (available) => {
          if (swipe !== current || current.ignored) return;
          if (!available[direction] || current.last.defaultPrevented) return ignore(current);
          current.direction = direction;
          follow(current, direction);
        },
        () => ignore(current),
      );
    },
  };
};

/** Whether something under the pointer scrolls sideways that way, or the page opted out. */
export const pageTakesSwipe = (event: WheelEvent, direction: SwipeDirection): boolean => {
  for (const target of event.composedPath()) {
    if (!(target instanceof Element)) continue;
    const root = target === document.documentElement || target === document.body;
    const overflow = target.scrollWidth - target.clientWidth;
    if (overflow <= 1 && !root) continue;
    const style = getComputedStyle(target);
    if (root && style.overscrollBehaviorX !== "auto") return true;
    // The root scrolls unless it says otherwise; anything else only when it asks to.
    const scrolls = root
      ? target === document.scrollingElement && !/hidden|clip/.test(style.overflowX)
      : /auto|scroll/.test(style.overflowX);
    if (!scrolls || overflow <= 1) continue;
    const start = style.direction === "rtl" ? -overflow : 0;
    const scrolled = target.scrollLeft - start;
    if (direction === "back" ? scrolled > 1 : scrolled < overflow - 1) return true;
  }
  return false;
};

const ARROW_SIZE_PX = 44;

/** The arrow that slides in from the edge the page is leaving by. */
export const createSwipeArrow = () => {
  let arrow: HTMLElement | null = null;
  return {
    show: (direction: SwipeDirection, progress: number) => {
      if (!arrow) {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", direction === "back" ? "M14 6l-6 6 6 6" : "M10 6l6 6-6 6");
        for (const [name, value] of Object.entries({
          viewBox: "0 0 24 24",
          width: "24",
          height: "24",
          fill: "none",
          stroke: "currentColor",
          "stroke-width": "2.25",
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
        }))
          svg.setAttribute(name, value);
        svg.append(path);
        arrow = document.createElement("div");
        arrow.setAttribute("aria-hidden", "true");
        arrow.setAttribute("data-control-swipe", direction);
        Object.assign(arrow.style, {
          all: "initial",
          position: "fixed",
          top: "50%",
          [direction === "back" ? "left" : "right"]: "0",
          width: `${ARROW_SIZE_PX}px`,
          height: `${ARROW_SIZE_PX}px`,
          marginTop: `${-ARROW_SIZE_PX / 2}px`,
          borderRadius: "50%",
          display: "grid",
          placeItems: "center",
          pointerEvents: "none",
          zIndex: "2147483646",
          boxShadow: "0 2px 12px rgb(0 0 0 / .3), inset 0 0 0 1px rgb(255 255 255 / .14)",
        });
        arrow.append(svg);
        document.documentElement.append(arrow);
      }
      const travel =
        (progress * (ARROW_SIZE_PX + 14) - ARROW_SIZE_PX) * (direction === "back" ? 1 : -1);
      const full = progress === 1;
      arrow.style.transform = `translateX(${travel}px) scale(${full ? 1.08 : 1})`;
      arrow.style.background = full ? "rgb(245 245 247 / .96)" : "rgb(28 28 31 / .82)";
      arrow.style.color = full ? "#1c1c1f" : "#fff";
    },
    hide: () => {
      const leaving = arrow;
      arrow = null;
      if (!leaving) return;
      leaving.animate([{}, { opacity: 0 }], { duration: 160, fill: "forwards" }).onfinish = () =>
        leaving.remove();
    },
  };
};
