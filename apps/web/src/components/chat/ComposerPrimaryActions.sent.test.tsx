// @vitest-environment jsdom

import { act, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

vi.mock("~/hooks/useSettings", () => ({ useEnvironmentIdentificationMode: () => "none" }));
vi.mock("../SidebarStageBackdrop", () => ({
  StageBackdropButtonArt: () => null,
  useSidebarStageBackdropVariant: () => null,
}));

import { ComposerPrimaryActions } from "./ComposerPrimaryActions";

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

const noop = () => undefined;
const show = (props: Partial<ComponentProps<typeof ComposerPrimaryActions>>) =>
  act(() =>
    root.render(
      <ComposerPrimaryActions
        compact
        canOperateThread
        pendingAction={null}
        isRunning={false}
        canInterrupt={false}
        showPlanFollowUpPrompt={false}
        promptHasText
        isSendBusy={false}
        sendDisabledReason={null}
        isConnecting={false}
        isEnvironmentUnavailable={false}
        isPreparingWorktree={false}
        hasSendableContent
        onPreviousPendingQuestion={noop}
        onInterrupt={noop}
        onImplementPlanInNewThread={noop}
        {...props}
      />,
    ),
  );

it("the arrow leaves once per send, whichever button the turn puts in its place", async () => {
  await show({});
  expect(container.querySelector(".fx-sent")).toBeNull();
  await show({ isSendBusy: true });
  expect(container.querySelectorAll(".t3-send > .fx-sent")).toHaveLength(1);
  await act(() => vi.advanceTimersByTime(100));
  // The turn starts before the arrow has gone: the stop button takes over the rest of it.
  await show({
    isRunning: true,
    canInterrupt: true,
    promptHasText: false,
    hasSendableContent: false,
  });
  expect(container.querySelector('[aria-label="Stop generation"] > .fx-sent')).not.toBeNull();
  await act(() => vi.advanceTimersByTime(440));
  expect(container.querySelector(".fx-sent")).toBeNull();
});
