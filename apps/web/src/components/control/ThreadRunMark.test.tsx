// @vitest-environment jsdom

import { act, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { cardBloom } from "./bloom";
import { ThreadRunMark } from "./ThreadRunMark";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(async () => {
  await act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function mark(props: Partial<ComponentProps<typeof ThreadRunMark>>) {
  await act(() =>
    root.render(
      <ThreadRunMark threadKey="a" working={false} needsYou={false} completed {...props} />,
    ),
  );
  return container.dataset.threadRun;
}

it("says working, needs, then done for one scene", async () => {
  expect(await mark({ working: true })).toBe("working");
  expect(await mark({ working: true, needsYou: true })).toBe("needs");
  expect(await mark({ working: true })).toBe("working");
  expect(await mark({})).toBe("done");
  await act(() => vi.advanceTimersByTime(900));
  expect(container.dataset.threadRun).toBe("idle");
});

it("does not call a stopped turn, or another thread's, done", async () => {
  await mark({ working: true });
  expect(await mark({ completed: false })).toBe("idle");
  await mark({ working: true });
  expect(await mark({ threadKey: "b" })).toBe("idle");
});

it("goes straight back to working when a turn follows at once", async () => {
  await mark({ working: true });
  await mark({});
  expect(await mark({ working: true })).toBe("working");
  await act(() => vi.advanceTimersByTime(900));
  expect(container.dataset.threadRun).toBe("working");
});

it("blooms a card when its chat finishes or needs you, and not when it is merely read", () => {
  expect(cardBloom("working", "done")).toBe("done");
  expect(cardBloom("working", "idle")).toBe("done");
  expect(cardBloom("working", "failed")).toBe("failed");
  expect(cardBloom("working", "needs")).toBe("needs");
  expect(cardBloom("idle", "needs")).toBe("needs");
  expect(cardBloom("done", "idle")).toBeNull();
  expect(cardBloom("needs", "working")).toBeNull();
  expect(cardBloom("idle", "working")).toBeNull();
});
