import type { ThreadStructureVisibleTurnItem } from "@control/client-runtime/state/models";
import type { TerminalSummary } from "@control/contracts";
import { resolveControlMcpToolId } from "@control/shared/controlMcpToolPresentation";
import { filedOutputsFromToolItem } from "@control/shared/toolOutput";
import * as DateTime from "effect/DateTime";
import { useEffect, useMemo, useRef } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "../../lib/storage";
import type { PanelTab } from "../../rightPanelStore";

/** What is behind a panel tab: something running there now, or a result the owner has not opened. */
export type PanelLamp = "working" | "new" | "failed";
export type PanelLamps = Partial<Record<PanelTab, PanelLamp>>;

interface PanelResult {
  readonly at: number;
  readonly failed?: boolean;
}
export type PanelResults = Partial<Record<PanelTab, PanelResult>>;

type ThreadItem = ThreadStructureVisibleTurnItem["item"];

/** The tab a finished or running call belongs to; most calls belong to none. */
function tabOfItem(item: ThreadItem): PanelTab | null {
  if (item.type === "file_change") return "git";
  if (item.type !== "dynamic_tool") return null;
  const tool = resolveControlMcpToolId(item.toolName);
  if (tool?.startsWith("preview_")) return "browser";
  if (tool === "output_add") return "outputs";
  return null;
}

const isLive = (item: ThreadItem) =>
  item.status === "pending" || item.status === "running" || item.status === "waiting";

/**
 * What a thread's own items say about its tabs. The agent holds the browser from its first
 * preview call until it calls something else or the turn ends, so the lamp does not blink
 * between two clicks.
 */
export function panelActivity(
  items: ReadonlyArray<Pick<ThreadStructureVisibleTurnItem, "item">>,
  turnRunning: boolean,
): { readonly browserWorking: boolean; readonly results: PanelResults } {
  const results: PanelResults = {};
  let lastCall: PanelTab | null | undefined;
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const { item } = items[index]!;
    const tab = tabOfItem(item);
    if (lastCall === undefined && item.type !== "assistant_message" && item.type !== "reasoning") {
      lastCall = tab;
    }
    if (tab === null || results[tab] !== undefined || isLive(item)) continue;
    if (item.status !== "completed" || item.completedAt === null) continue;
    if (tab === "outputs" && item.type === "dynamic_tool") {
      if ((filedOutputsFromToolItem(item) ?? []).length === 0) continue;
    }
    results[tab] = { at: DateTime.toEpochMillis(item.completedAt) };
    if (results.git && results.browser && results.outputs) break;
  }
  return { browserWorking: turnRunning && lastCall === "browser", results };
}

/** A tab's lamp: working wins; a result shows until its tab is opened, and never on the open one. */
export function panelLamps(input: {
  readonly working: ReadonlySet<PanelTab>;
  readonly results: PanelResults;
  /** When each tab was last looked at, and where a thread never looked at starts from. */
  readonly seen: Partial<Record<PanelTab, number>>;
  readonly since: number;
  readonly open: PanelTab | null;
}): PanelLamps {
  const lamps: PanelLamps = {};
  for (const tab of ["outputs", "folder", "browser", "git", "terminal"] as const) {
    const result = input.results[tab];
    if (input.working.has(tab)) lamps[tab] = "working";
    else if (tab !== input.open && result && result.at > (input.seen[tab] ?? input.since)) {
      lamps[tab] = result.failed === true ? "failed" : "new";
    }
  }
  return lamps;
}

const MAX_THREADS = 200;

interface PanelLampState {
  /** Results from before this app first showed lamps are not news. */
  readonly since: number;
  readonly seenByThread: Record<string, Partial<Record<PanelTab, number>>>;
  /** Commands that ended in a thread's terminals while this window watched; not kept. */
  readonly terminalByThread: Record<string, PanelResult>;
  readonly see: (threadKey: string, tab: PanelTab, at: number) => void;
  readonly endTerminal: (threadKey: string, result: PanelResult) => void;
}

export const usePanelLampStore = create<PanelLampState>()(
  persist(
    (set) => ({
      since: Date.now(),
      seenByThread: {},
      terminalByThread: {},
      see: (threadKey, tab, at) =>
        set((state) => {
          const { [threadKey]: seen, ...others } = state.seenByThread;
          if ((seen?.[tab] ?? 0) >= at) return state;
          // The thread just looked at goes last, so the oldest ones fall off.
          const kept = Object.entries(others).slice(-(MAX_THREADS - 1));
          return {
            seenByThread: { ...Object.fromEntries(kept), [threadKey]: { ...seen, [tab]: at } },
          };
        }),
      endTerminal: (threadKey, result) =>
        set((state) => ({
          terminalByThread: { ...state.terminalByThread, [threadKey]: result },
        })),
    }),
    {
      name: "control:panel-lamps:v1",
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      partialize: ({ since, seenByThread }) => ({ since, seenByThread }),
    },
  ),
);

// Keeps `since` from the first run on, so what finishes while the app is shut still shows as new.
usePanelLampStore.setState({});

type TerminalState = Pick<
  TerminalSummary,
  "terminalId" | "status" | "exitCode" | "hasRunningSubprocess"
>;

export interface PanelActivity {
  readonly threadKey: string | null;
  /** Tabs something runs behind now. */
  readonly working: ReadonlySet<PanelTab>;
  readonly results: PanelResults;
}

const NOTHING_SEEN: Partial<Record<PanelTab, number>> = {};

/** The lamps for `activity`. Looking at a tab clears its results, those still arriving included. */
export function usePanelLamps(activity: PanelActivity, open: PanelTab | null): PanelLamps {
  const { threadKey, working } = activity;
  const since = usePanelLampStore((state) => state.since);
  const seen = usePanelLampStore((state) =>
    threadKey === null ? NOTHING_SEEN : (state.seenByThread[threadKey] ?? NOTHING_SEEN),
  );
  const terminal = usePanelLampStore((state) =>
    threadKey === null ? undefined : state.terminalByThread[threadKey],
  );
  const results = useMemo(
    () => (terminal === undefined ? activity.results : { ...activity.results, terminal }),
    [activity.results, terminal],
  );
  const openResultAt = open === null ? undefined : results[open]?.at;
  useEffect(() => {
    if (threadKey === null || open === null || openResultAt === undefined) return;
    usePanelLampStore.getState().see(threadKey, open, openResultAt);
  }, [open, openResultAt, threadKey]);
  return useMemo(
    () => panelLamps({ working, results, seen, since, open }),
    [open, results, seen, since, working],
  );
}

const exitedBadly = (terminal: TerminalState) =>
  terminal.status === "error" ||
  (terminal.status === "exited" && terminal.exitCode !== null && terminal.exitCode !== 0);

/** Notes when a command ends in one of the open thread's terminals, panel open or not. */
export function TerminalLampTracker(props: {
  readonly threadKey: string | null;
  readonly terminals: ReadonlyArray<TerminalState>;
}) {
  const { threadKey, terminals } = props;
  const before = useRef<{ threadKey: string | null; running: ReadonlySet<string> }>({
    threadKey: null,
    running: new Set(),
  });
  useEffect(() => {
    const previous = before.current;
    const running = new Set(
      terminals
        .filter((terminal) => terminal.hasRunningSubprocess)
        .map((terminal) => terminal.terminalId),
    );
    before.current = { threadKey, running };
    if (threadKey === null || previous.threadKey !== threadKey) return;
    const ended = terminals.filter(
      (terminal) => previous.running.has(terminal.terminalId) && !running.has(terminal.terminalId),
    );
    if (ended.length === 0) return;
    usePanelLampStore
      .getState()
      .endTerminal(threadKey, { at: Date.now(), failed: ended.some(exitedBadly) });
  }, [terminals, threadKey]);
  return null;
}
