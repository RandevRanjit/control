"use client";

import { scopedThreadKey } from "@control/client-runtime/environment";
import type { ScopedThreadRef } from "@control/contracts";
import { type ComponentProps, useEffect, useMemo, useRef } from "react";

import { previewRuntimeTabId } from "~/browser/previewRuntimeTabId";
import {
  browserMiniPlayerSource,
  selectThreadPreviewMiniPlayer,
  usePreviewMiniPlayerStore,
} from "~/previewMiniPlayerStore";
import { useThreadPreviewState } from "~/previewStateStore";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";

import { RightPanelTabs } from "../RightPanelTabs";

// A page load publishes its state several times. These two follow it so that the
// chat view, the largest component in the app, doesn't redraw with every page.

/** The panel's tabs for a thread, with its browser tabs' titles, icons and sound. */
export function ThreadRightPanelTabs({
  threadRef,
  ...props
}: { readonly threadRef: ScopedThreadRef } & Omit<
  ComponentProps<typeof RightPanelTabs>,
  "previewSessions" | "desktopByTabId" | "previewRuntimeTabId" | "environmentId"
>) {
  const { sessions, desktopByTabId, serverEpoch } = useThreadPreviewState(threadRef);
  const resolveRuntimeTabId = useMemo(
    () => (tabId: string) => previewRuntimeTabId(threadRef, serverEpoch, tabId),
    [threadRef, serverEpoch],
  );
  return (
    <RightPanelTabs
      {...props}
      environmentId={threadRef.environmentId}
      previewSessions={sessions}
      desktopByTabId={desktopByTabId}
      previewRuntimeTabId={resolveRuntimeTabId}
    />
  );
}

/**
 * Keeps the panel and the floating preview in step with the thread's browser tabs: closed tabs
 * leave both, and a tab an agent asks to show floats. Stays mounted across chats, because it
 * remembers which tabs each one already had.
 */
export function PreviewSurfaceSync(props: {
  readonly threadRef: ScopedThreadRef | null;
  /** The environment hosts the tabs, so nothing is final before its first list arrives. */
  readonly serverBrowser: boolean;
  readonly autoShowFloatingPreview: boolean;
}) {
  const { threadRef, serverBrowser, autoShowFloatingPreview } = props;
  const { sessions, listLoaded } = useThreadPreviewState(threadRef);
  const miniPlayer = usePreviewMiniPlayerStore((state) =>
    selectThreadPreviewMiniPlayer(state.byThreadKey, threadRef),
  );
  const sessionsReady = !serverBrowser || listLoaded;

  // Runs before the panel takes a new tab, since a tab the panel has doesn't float. Loaded tabs
  // are the baseline, so a reload never reopens previews the user dismissed.
  const previousServerTabs = useRef(new Map<string, Map<string, string | undefined>>());
  useEffect(() => {
    if (!threadRef || !serverBrowser || !listLoaded) return;
    const threadKey = scopedThreadKey(threadRef);
    const serverSessions = Object.values(sessions).filter(
      (session) => session.runtime === "server",
    );
    const previous = previousServerTabs.current.get(threadKey);
    previousServerTabs.current.set(
      threadKey,
      new Map(serverSessions.map((session) => [session.tabId, session.revealRequest?.id])),
    );
    if (!previous) return;
    for (const session of serverSessions) {
      const requested = session.revealRequest;
      const fresh = requested
        ? previous.get(session.tabId) !== requested.id
        : !previous.has(session.tabId);
      if (!fresh || session.reveal !== true) continue;
      if (!autoShowFloatingPreview && requested?.force !== true) continue;
      const panel = useRightPanelStore.getState();
      const surface = selectThreadRightPanelState(panel.byThreadKey, threadRef).surfaces.find(
        (entry) => entry.kind === "preview" && entry.resourceId === session.tabId,
      );
      if (surface && requested?.force === true) {
        panel.activateSurface(threadRef, surface.id);
      } else if (!surface) {
        usePreviewMiniPlayerStore
          .getState()
          .open(threadRef, browserMiniPlayerSource(session.tabId));
      }
    }
  }, [autoShowFloatingPreview, listLoaded, serverBrowser, sessions, threadRef]);

  useEffect(() => {
    if (!threadRef || !sessionsReady) return;
    const hiddenTabIds = new Set(
      Object.values(sessions)
        .filter((session) => session.runtime === "server" && session.reveal === false)
        .map((session) => session.tabId),
    );
    useRightPanelStore
      .getState()
      .reconcileBrowserSurfaces(threadRef, Object.keys(sessions), hiddenTabIds);
  }, [sessions, sessionsReady, threadRef]);

  useEffect(() => {
    const source = miniPlayer?.source;
    if (threadRef && sessionsReady && source?.kind === "browser" && !sessions[source.tabId]) {
      usePreviewMiniPlayerStore.getState().close(threadRef);
    }
  }, [miniPlayer, sessions, sessionsReady, threadRef]);

  return null;
}
