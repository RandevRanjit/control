import {
  DEFAULT_CLIENT_SETTINGS,
  EnvironmentId,
  FILL_PREVIEW_VIEWPORT,
  PREVIEW_RESTORE_SRC,
  ThreadId,
  type ClientSettings,
  type DesktopPreviewBridge,
} from "@control/contracts";
import { act } from "react";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  getClientSettings: vi.fn<() => Promise<ClientSettings | null>>(),
  setClientSettings: vi.fn<(settings: ClientSettings) => Promise<void>>(),
  createTab: vi.fn<DesktopPreviewBridge["createTab"]>(),
  closeTab: vi.fn<DesktopPreviewBridge["closeTab"]>(),
  registerWebview: vi.fn<DesktopPreviewBridge["registerWebview"]>(),
  getPreviewConfig: vi.fn<DesktopPreviewBridge["getPreviewConfig"]>(),
  setShown: vi.fn<NonNullable<DesktopPreviewBridge["setShown"]>>(),
  activeRecordings: new Set<string>(),
}));

vi.mock("~/localApi", () => ({
  ensureLocalApi: () => ({ persistence: mocks }),
}));

vi.mock("~/components/preview/previewBridge", () => ({
  previewBridge: {
    createTab: mocks.createTab,
    closeTab: mocks.closeTab,
    registerWebview: mocks.registerWebview,
    getPreviewConfig: mocks.getPreviewConfig,
  },
}));

vi.mock("~/components/preview/usePreviewBridge", () => ({
  usePreviewBridge: () => undefined,
}));

vi.mock("./browserRecording", () => ({
  useActiveBrowserRecordingTabIds: () => mocks.activeRecordings,
  stopBrowserRecording: async () => null,
}));

import {
  __resetClientSettingsPersistenceForTests,
  ensureClientSettingsHydrated,
} from "~/hooks/useSettings";
import { acquireBrowserSurface, useBrowserSurfaceStore } from "./browserSurfaceStore";
import * as desktopTabLifetime from "./desktopTabLifetime";
import { HostedBrowserWebview } from "./HostedBrowserWebview";

let renderer: ReactTestRenderer | undefined;

function deferred<A>() {
  let resolve!: (value: A) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<A>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  __resetClientSettingsPersistenceForTests();
  useBrowserSurfaceStore.setState({ activityByTabId: {}, byTabId: {} });
  mocks.getClientSettings.mockReset();
  mocks.setClientSettings.mockReset().mockResolvedValue(undefined);
  mocks.createTab.mockReset().mockResolvedValue(undefined);
  mocks.closeTab.mockReset().mockResolvedValue(undefined);
  mocks.registerWebview.mockReset().mockResolvedValue(undefined);
  mocks.getPreviewConfig.mockReset().mockResolvedValue({
    partition: "persist:control-preview-work",
    webPreferences: "contextIsolation=yes",
    preloadUrl: null,
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
  vi.stubGlobal("navigator", { platform: "Linux" });
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn(() => 0),
  );
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.useFakeTimers();
  await act(() => renderer?.unmount());
  renderer = undefined;
  await vi.advanceTimersByTimeAsync(0);
  vi.useRealTimers();
  __resetClientSettingsPersistenceForTests();
  useBrowserSurfaceStore.setState({ activityByTabId: {}, byTabId: {} });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("HostedBrowserWebview settings hydration", () => {
  it("starts a retained background tab only after a settings read succeeds on retry", async () => {
    const firstRead = deferred<ClientSettings | null>();
    const retryRead = deferred<ClientSettings | null>();
    const tabCreation = deferred<void>();
    mocks.getClientSettings
      .mockReturnValueOnce(firstRead.promise)
      .mockReturnValueOnce(retryRead.promise);
    mocks.createTab.mockReturnValueOnce(tabCreation.promise);
    const acquire = vi.spyOn(desktopTabLifetime, "acquireDesktopTab");
    const createGuest = vi.fn((_attributes: unknown) =>
      Object.assign(new EventTarget(), { getWebContentsId: () => 41 }),
    );
    const threadRef = {
      environmentId: EnvironmentId.make("host-settings-retry"),
      threadId: ThreadId.make("thread-settings-retry"),
    };
    const runtimeTabId = "retained-background-tab";
    useBrowserSurfaceStore.getState().acquireActivity(runtimeTabId);

    await act(() => {
      renderer = create(
        <HostedBrowserWebview
          threadRef={threadRef}
          tabId="server-tab"
          runtimeTabId={runtimeTabId}
          initialUrl="https://example.com"
          viewport={FILL_PREVIEW_VIEWPORT}
          pictureInPicture={false}
          profileId="work"
          zoomFactor={1.25}
        />,
        {
          createNodeMock: (element) =>
            element.type === "webview"
              ? createGuest(element.props)
              : { scrollLeft: 0, scrollTop: 0, scrollTo: () => undefined },
        },
      );
    });

    expect(mocks.getClientSettings).toHaveBeenCalledOnce();
    expect(acquire).not.toHaveBeenCalled();
    expect(createGuest).not.toHaveBeenCalled();
    expect(mocks.createTab).not.toHaveBeenCalled();

    const failure = new Error("Saved settings are unavailable");
    await act(async () => {
      const hydration = ensureClientSettingsHydrated();
      firstRead.reject(failure);
      await expect(hydration).rejects.toBe(failure);
    });
    expect(acquire).not.toHaveBeenCalled();
    expect(createGuest).not.toHaveBeenCalled();
    expect(mocks.createTab).not.toHaveBeenCalled();

    let retry!: Promise<void>;
    await act(() => {
      retry = ensureClientSettingsHydrated();
    });
    expect(mocks.getClientSettings).toHaveBeenCalledTimes(2);
    expect(acquire).not.toHaveBeenCalled();
    expect(createGuest).not.toHaveBeenCalled();
    expect(mocks.createTab).not.toHaveBeenCalled();

    await act(async () => {
      retryRead.resolve({
        ...DEFAULT_CLIENT_SETTINGS,
        browserDefaultZoomFactor: 1.25,
        browserDefaultAppearance: "dark",
        browserProfiles: [{ id: "work", name: "Work", kind: "persistent" }],
        browserDefaultProfileId: "work",
      });
      await retry;
    });

    expect(acquire).toHaveBeenCalledExactlyOnceWith(runtimeTabId, undefined, undefined);
    expect(mocks.getPreviewConfig).toHaveBeenCalledExactlyOnceWith(threadRef.environmentId, "work");
    expect(createGuest).toHaveBeenCalledOnce();
    expect(createGuest).toHaveBeenCalledWith(
      expect.objectContaining({
        partition: "persist:control-preview-work",
        src: "https://example.com",
      }),
    );
    expect(mocks.createTab).toHaveBeenCalledExactlyOnceWith(runtimeTabId, {
      zoomFactor: 1.25,
      colorScheme: "dark",
    });
    expect(mocks.registerWebview).not.toHaveBeenCalled();

    await act(async () => {
      tabCreation.resolve();
      await tabCreation.promise;
    });
    expect(mocks.registerWebview).toHaveBeenCalledExactlyOnceWith(runtimeTabId, 41);
    expect(mocks.closeTab).not.toHaveBeenCalled();
    expect(mocks.setClientSettings).not.toHaveBeenCalled();
  });
});

describe("HostedBrowserWebview history", () => {
  const mount = async (history?: { entries: { url: string; title: string }[]; index: number }) => {
    mocks.getClientSettings.mockResolvedValue(DEFAULT_CLIENT_SETTINGS);
    await ensureClientSettingsHydrated();
    const guests: Array<{ src: string; node: EventTarget }> = [];
    await act(async () => {
      renderer = create(
        <HostedBrowserWebview
          threadRef={{ environmentId: EnvironmentId.make("env"), threadId: ThreadId.make("t") }}
          tabId="server-tab"
          runtimeTabId="history-tab"
          initialUrl="https://a.test/two"
          history={history}
          viewport={FILL_PREVIEW_VIEWPORT}
          pictureInPicture={false}
          profileId={undefined}
          zoomFactor={1}
        />,
        {
          createNodeMock: (element) => {
            if (element.type !== "webview")
              return { scrollLeft: 0, scrollTop: 0, scrollTo: () => undefined };
            const node = Object.assign(new EventTarget(), { getWebContentsId: () => 41 });
            guests.push({ src: (element.props as { src: string }).src, node });
            return node;
          },
        },
      );
    });
    return guests;
  };

  it("leaves a tab with a history for the desktop to fill, instead of loading its address", async () => {
    const history = {
      entries: ["one", "two"].map((title) => ({ url: `https://a.test/${title}`, title })),
      index: 1,
    };
    const guests = await mount(history);
    expect(guests.map((guest) => guest.src)).toEqual([PREVIEW_RESTORE_SRC]);
    expect(mocks.createTab).toHaveBeenCalledExactlyOnceWith(
      "history-tab",
      expect.objectContaining({ history }),
    );
  });

  it("registers a page whose element could not name it yet when it attached", async () => {
    const guests = await mount({ entries: [{ url: "https://a.test/", title: "" }], index: 0 });
    mocks.registerWebview.mockClear();
    vi.useFakeTimers();
    const node = guests[0]!.node as EventTarget & { getWebContentsId: () => number };
    node.getWebContentsId = () => {
      throw new Error("The WebView must be attached to the DOM");
    };
    await act(async () => {
      node.dispatchEvent(new Event("did-attach"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(mocks.registerWebview).not.toHaveBeenCalled();
    node.getWebContentsId = () => 41;
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(mocks.registerWebview).toHaveBeenCalledExactlyOnceWith("history-tab", 41);
  });

  it("does the same for the page that replaces a crashed one", async () => {
    const guests = await mount();
    expect(guests.map((guest) => guest.src)).toEqual(["https://a.test/two"]);
    vi.useFakeTimers();
    await act(async () => {
      guests[0]!.node.dispatchEvent(new Event("render-process-gone"));
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(guests.map((guest) => guest.src)).toEqual(["https://a.test/two", PREVIEW_RESTORE_SRC]);
  });
});

describe("HostedBrowserWebview shown state", () => {
  it("tells the desktop while the owner can see a server tab's pane", async () => {
    mocks.getClientSettings.mockResolvedValue(DEFAULT_CLIENT_SETTINGS);
    mocks.setShown.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal("desktopBridge", { preview: { setShown: mocks.setShown } });
    const runtimeTabId = "shown-server-tab";
    await act(async () => {
      renderer = create(
        <HostedBrowserWebview
          threadRef={{
            environmentId: EnvironmentId.make("host-shown"),
            threadId: ThreadId.make("thread-shown"),
          }}
          tabId="server-tab"
          runtimeTabId={runtimeTabId}
          initialUrl="https://example.com"
          viewport={FILL_PREVIEW_VIEWPORT}
          pictureInPicture={false}
          profileId="work"
          zoomFactor={1}
          serverDriven
        />,
        {
          createNodeMock: (element) =>
            element.type === "webview"
              ? Object.assign(new EventTarget(), { getWebContentsId: () => 41 })
              : { scrollLeft: 0, scrollTop: 0, scrollTo: () => undefined },
        },
      );
      await ensureClientSettingsHydrated();
    });
    const lastShown = () => mocks.setShown.mock.calls.at(-1);
    // Mounted, but no pane shows it.
    expect(lastShown()).toEqual([runtimeTabId, false]);

    const surface = acquireBrowserSurface(runtimeTabId);
    const rect = { x: 0, y: 0, width: 800, height: 600 };
    await act(async () => {
      surface.present(rect, true);
    });
    expect(lastShown()).toEqual([runtimeTabId, true]);

    // The window is hidden: the owner no longer sees it.
    await act(async () => {
      Object.assign(document, { visibilityState: "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(lastShown()).toEqual([runtimeTabId, false]);
    await act(async () => {
      Object.assign(document, { visibilityState: "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(lastShown()).toEqual([runtimeTabId, true]);

    // The pane closed.
    await act(async () => {
      surface.present(rect, false);
    });
    expect(lastShown()).toEqual([runtimeTabId, false]);
  });
});
