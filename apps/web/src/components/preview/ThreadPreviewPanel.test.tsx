// @vitest-environment jsdom

import { EnvironmentId, type PreviewSessionSnapshot, ThreadId } from "@control/contracts";
import { RegistryContext } from "@effect/atom-react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import {
  browserMiniPlayerSource,
  selectThreadPreviewMiniPlayer,
  usePreviewMiniPlayerStore,
} from "~/previewMiniPlayerStore";
import { reconcilePreviewServerSessions, resetPreviewStateForTests } from "~/previewStateStore";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";

import { PreviewSurfaceSync } from "./ThreadPreviewPanel";

vi.mock("../RightPanelTabs", () => ({ RightPanelTabs: () => null }));

const refA = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("sync-a") };
const refB = { environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("sync-b") };
let root: Root;
let revision = 0;

const tab = (tabId: string, extra: Partial<PreviewSessionSnapshot> = {}) =>
  ({
    threadId: "sync-a",
    tabId,
    navStatus: { _tag: "Idle" },
    canGoBack: false,
    canGoForward: false,
    runtime: "server",
    updatedAt: "2027-01-01T00:00:00.000Z",
    ...extra,
  }) as PreviewSessionSnapshot;
const list = (ref: typeof refA, sessions: ReadonlyArray<PreviewSessionSnapshot>) =>
  act(async () =>
    reconcilePreviewServerSessions(ref, { sessions, serverEpoch: "epoch", revision: ++revision }),
  );
const show = (ref: typeof refA | null, autoShow = true) =>
  act(() =>
    root.render(
      <RegistryContext.Provider value={appAtomRegistry}>
        <PreviewSurfaceSync threadRef={ref} serverBrowser autoShowFloatingPreview={autoShow} />
      </RegistryContext.Provider>,
    ),
  );
const panelTabs = (ref: typeof refA) =>
  selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref).surfaces.map(
    (surface) => surface.id,
  );
const floating = (ref: typeof refA) =>
  selectThreadPreviewMiniPlayer(usePreviewMiniPlayerStore.getState().byThreadKey, ref)?.source ??
  null;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.createElement("div"));
});
afterEach(async () => {
  await act(() => root.unmount());
  resetPreviewStateForTests();
  for (const ref of [refA, refB]) {
    useRightPanelStore.getState().removeThread(ref);
    usePreviewMiniPlayerStore.getState().removeThread(ref);
  }
  vi.unstubAllGlobals();
});

it("keeps the panel's remembered tabs until the first list says which are left", async () => {
  useRightPanelStore.getState().openBrowser(refA, "kept");
  useRightPanelStore.getState().openBrowser(refA, "gone");
  await show(refA);
  expect(panelTabs(refA)).toEqual(["browser:kept", "browser:gone"]);
  await list(refA, [tab("kept"), tab("hidden", { reveal: false })]);
  expect(panelTabs(refA)).toEqual(["browser:kept"]);
});

it("floats a tab an agent asks to show, but not the ones that were already there", async () => {
  await show(refA);
  await list(refA, [tab("old", { reveal: true })]);
  expect(floating(refA)).toBeNull();
  // Another chat in between doesn't make the first one forget.
  await show(refB);
  await list(refB, []);
  await show(refA);
  const shown = tab("new", { reveal: true });
  await list(refA, [tab("old", { reveal: true }), shown]);
  expect(floating(refA)).toEqual(browserMiniPlayerSource("new"));
});

it("leaves tabs in the panel when floating is off, unless the agent insists", async () => {
  await show(refA, false);
  await list(refA, [tab("one")]);
  const two = tab("two", { reveal: true });
  await list(refA, [tab("one"), two]);
  expect(floating(refA)).toBeNull();
  const active = () =>
    selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, refA).activeSurfaceId;
  expect(active()).toBe("browser:one");
  await list(refA, [tab("one"), { ...two, revealRequest: { id: "r1", force: true } }]);
  expect(active()).toBe("browser:two");
});

it("puts the floating preview away when its tab closes", async () => {
  await show(refA);
  await list(refA, [tab("one")]);
  await act(async () =>
    usePreviewMiniPlayerStore.getState().open(refA, browserMiniPlayerSource("one")),
  );
  await list(refA, [tab("one")]);
  expect(floating(refA)).toEqual(browserMiniPlayerSource("one"));
  await list(refA, []);
  expect(floating(refA)).toBeNull();
});
