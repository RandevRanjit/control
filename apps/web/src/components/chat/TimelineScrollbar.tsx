import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";

const MIN_THUMB_PX = 24;
const SHOWN_AFTER_SCROLL_MS = 800;

/** Scrolls `viewport` to where the thumb's top would be at `clientY`. */
function scrollToThumb(viewport: HTMLElement, bar: Element, thumb: Element, clientY: number) {
  const track = bar.getBoundingClientRect();
  const travel = track.height - thumb.getBoundingClientRect().height;
  viewport.scrollTop =
    ((clientY - track.top) / travel) * (viewport.scrollHeight - viewport.clientHeight);
}

/**
 * The thread's scrollbar, drawn over its content. A native one in the app's style takes a lane of
 * its own, which a prompt's band cannot paint, so the band stopped short of the panel beside it.
 * Shows while the pointer is over the thread (`group/timeline`) or it scrolls. A finger keeps the
 * device's own.
 */
export function TimelineScrollbar({ viewport }: { viewport: HTMLElement | null }) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  /** Where on the thumb a drag holds it, in px from its top; null while nothing drags it. */
  const gripRef = useRef<number | null>(null);

  useEffect(() => {
    const bar = barRef.current;
    const thumb = thumbRef.current;
    if (viewport === null || bar === null || thumb === null) return;
    let frame = 0;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const place = () => {
      frame = 0;
      const { clientHeight, scrollHeight, scrollTop } = viewport;
      const range = scrollHeight - clientHeight;
      bar.hidden = range <= 1;
      if (bar.hidden) return;
      const size = Math.max(MIN_THUMB_PX, clientHeight ** 2 / scrollHeight);
      thumb.style.height = `${size}px`;
      thumb.style.translate = `0 ${(scrollTop / range) * (clientHeight - size)}px`;
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(place);
    };
    const onScroll = () => {
      bar.dataset.scrolling = "";
      clearTimeout(idle);
      idle = setTimeout(() => delete bar.dataset.scrolling, SHOWN_AFTER_SCROLL_MS);
      schedule();
    };
    viewport.addEventListener("scroll", onScroll, { passive: true });
    const observer = new ResizeObserver(schedule);
    for (const element of [viewport, ...viewport.children]) {
      observer.observe(element, { box: "border-box" });
    }
    place();
    return () => {
      viewport.removeEventListener("scroll", onScroll);
      observer.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(idle);
    };
  }, [viewport]);

  const drag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const thumb = thumbRef.current;
    if (viewport === null || thumb === null || gripRef.current === null) return;
    scrollToThumb(viewport, event.currentTarget, thumb, event.clientY - gripRef.current);
  };

  return (
    <div
      ref={barRef}
      aria-hidden="true"
      data-testid="timeline-scrollbar"
      className="group/scrollbar absolute inset-y-0 right-0 z-10 hidden w-3 opacity-0 transition-opacity delay-300 select-none group-hover/timeline:opacity-100 group-hover/timeline:delay-0 active:opacity-100 data-scrolling:opacity-100 data-scrolling:delay-0 pointer-fine:block"
      // Taking hold of it leaves the caret in the composer, as a native one does.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        const thumb = thumbRef.current?.getBoundingClientRect();
        if (viewport === null || thumb === undefined || event.button !== 0) return;
        // ChatView and MessagesTimeline take a press on the scroller itself as the scrollbar's.
        viewport.dispatchEvent(new PointerEvent("pointerdown"));
        event.currentTarget.setPointerCapture(event.pointerId);
        const onThumb = event.clientY >= thumb.top && event.clientY <= thumb.bottom;
        gripRef.current = onThumb ? event.clientY - thumb.top : thumb.height / 2;
        if (!onThumb) drag(event);
      }}
      onPointerMove={drag}
      onLostPointerCapture={() => {
        gripRef.current = null;
      }}
    >
      <div
        ref={thumbRef}
        className="absolute top-0 right-px w-(--app-scrollbar-width) rounded-full bg-(--app-scrollbar-thumb) transition-colors group-hover/scrollbar:bg-(--app-scrollbar-thumb-hover) group-active/scrollbar:bg-(--app-scrollbar-thumb-hover)"
      />
    </div>
  );
}
