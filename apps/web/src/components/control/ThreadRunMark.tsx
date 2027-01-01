import { useLayoutEffect, useRef } from "react";

/** The finished state shows for the length of one scene, then the thread is idle. */
const DONE_MS = 900;

/**
 * Writes the open thread's state on its parent as [data-thread-run]: working, needs, done or idle. The
 * composer's edge and the panel's seam draw it (finish.css). An attribute rather than state, so a
 * turn ending costs ChatView no extra render.
 */
export function ThreadRunMark(props: {
  readonly threadKey: string | null;
  readonly working: boolean;
  readonly needsYou: boolean;
  /** The latest turn ran to its end, rather than being stopped or failing. */
  readonly completed: boolean;
}) {
  const { threadKey, working, needsYou, completed } = props;
  const markRef = useRef<HTMLSpanElement>(null);
  const liveThread = useRef<string | null>(null);
  useLayoutEffect(() => {
    const element = markRef.current?.parentElement;
    if (!element) return;
    const ended = threadKey !== null && liveThread.current === threadKey;
    liveThread.current = working || needsYou ? threadKey : null;
    if (working || needsYou || !ended || !completed) {
      element.dataset.threadRun = needsYou ? "needs" : working ? "working" : "idle";
      return;
    }
    element.dataset.threadRun = "done";
    const timer = setTimeout(() => {
      element.dataset.threadRun = "idle";
    }, DONE_MS);
    return () => clearTimeout(timer);
  }, [completed, needsYou, threadKey, working]);
  return <span ref={markRef} hidden />;
}
