// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import * as DateTime from "effect/DateTime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { PanelTab } from "../../rightPanelStore";
import {
  panelActivity,
  panelLamps,
  TerminalLampTracker,
  usePanelLamps,
  usePanelLampStore,
  type PanelActivity,
  type PanelLamps,
} from "./panelLamps";

type Items = Parameters<typeof panelActivity>[0];
const items = (...list: ReadonlyArray<Record<string, unknown>>) =>
  list.map(({ at, ...item }) => ({
    item: { ...item, completedAt: at === undefined ? null : DateTime.makeUnsafe(at as number) },
  })) as unknown as Items;
const preview = (status: string, at?: number) => ({
  type: "dynamic_tool",
  toolName: "mcp__control__preview_act",
  status,
  at,
});
const filed = (paths: ReadonlyArray<string>, at: number) => ({
  type: "dynamic_tool",
  toolName: "mcp__control__output_add",
  status: "completed",
  output: { filedOutputs: paths },
  at,
});
const edit = (at: number) => ({ type: "file_change", status: "completed", at });
const reply = { type: "assistant_message", status: "completed", at: 1 };
const command = { type: "command_execution", status: "completed", at: 1 };

describe("panelActivity", () => {
  it("keeps the browser in use between the agent's calls to it, until it does something else", () => {
    expect(panelActivity(items(preview("running")), true).browserWorking).toBe(true);
    expect(panelActivity(items(preview("completed", 5), reply), true).browserWorking).toBe(true);
    expect(panelActivity(items(preview("completed", 5), command), true).browserWorking).toBe(false);
    expect(panelActivity(items(preview("completed", 5)), false).browserWorking).toBe(false);
  });

  it("dates each tab's newest result", () => {
    const { results } = panelActivity(
      items(edit(10), preview("completed", 20), filed(["report.pdf"], 30), edit(40)),
      false,
    );
    expect(results).toEqual({ git: { at: 40 }, browser: { at: 20 }, outputs: { at: 30 } });
  });

  it("does not count an output call that filed nothing, or a call that failed", () => {
    expect(
      panelActivity(
        items(filed([], 30), { ...edit(40), status: "failed" }, preview("running")),
        true,
      ).results,
    ).toEqual({});
  });
});

describe("panelLamps", () => {
  const base = { working: new Set<PanelTab>(), results: {}, seen: {}, since: 100, open: null };

  it("shows a result until its tab is opened", () => {
    const results = { outputs: { at: 200 }, terminal: { at: 200, failed: true } };
    expect(panelLamps({ ...base, results })).toEqual({ outputs: "new", terminal: "failed" });
    expect(panelLamps({ ...base, results, open: "outputs" })).toEqual({ terminal: "failed" });
    expect(panelLamps({ ...base, results, seen: { outputs: 200, terminal: 150 } })).toEqual({
      terminal: "failed",
    });
  });

  it("says nothing about results older than the lamps themselves", () => {
    expect(panelLamps({ ...base, results: { git: { at: 90 } } })).toEqual({});
  });

  it("puts what runs now first, on the open tab too", () => {
    const working = new Set<PanelTab>(["browser"]);
    expect(
      panelLamps({ ...base, working, results: { browser: { at: 200 } }, open: "browser" }),
    ).toEqual({ browser: "working" });
  });
});

describe("in a thread", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let lamps: PanelLamps;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    usePanelLampStore.setState({ since: 100, seenByThread: {}, terminalByThread: {} });
    container = document.createElement("div");
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(() => root.unmount());
    vi.unstubAllGlobals();
  });

  function Probe(props: { activity: PanelActivity; open: PanelTab | null }) {
    lamps = usePanelLamps(props.activity, props.open);
    return null;
  }
  const show = (activity: Partial<PanelActivity>, open: PanelTab | null) =>
    act(() =>
      root.render(
        <Probe
          activity={{ threadKey: "a", working: new Set(), results: {}, ...activity }}
          open={open}
        />,
      ),
    );

  it("clears a tab's lamp for good once it has been open, in that thread only", async () => {
    const results = { outputs: { at: 200 } };
    await show({ results }, "git");
    expect(lamps).toEqual({ outputs: "new" });
    await show({ results }, "outputs");
    await show({ results }, "git");
    expect(lamps).toEqual({});
    await show({ results: { outputs: { at: 300 } } }, "git");
    expect(lamps).toEqual({ outputs: "new" });
    await show({ threadKey: "b", results }, "git");
    expect(lamps).toEqual({ outputs: "new" });
  });

  const shell = (over: Partial<{ hasRunningSubprocess: boolean; exitCode: number }> = {}) =>
    ({
      terminalId: "t1",
      status: over.exitCode === undefined ? "running" : "exited",
      exitCode: null,
      hasRunningSubprocess: false,
      ...over,
    }) as Parameters<typeof TerminalLampTracker>[0]["terminals"][number];
  const track = (threadKey: string, terminal: ReturnType<typeof shell>) =>
    act(() => root.render(<TerminalLampTracker threadKey={threadKey} terminals={[terminal]} />));

  it("notes a command that ends in a terminal, and a shell that ends badly", async () => {
    await track("a", shell({ hasRunningSubprocess: true }));
    expect(usePanelLampStore.getState().terminalByThread).toEqual({});
    await track("a", shell());
    expect(usePanelLampStore.getState().terminalByThread.a?.failed).toBe(false);
    await track("a", shell({ hasRunningSubprocess: true }));
    await track("a", shell({ exitCode: 1 }));
    expect(usePanelLampStore.getState().terminalByThread.a?.failed).toBe(true);
  });

  it("does not take a switch of thread for a command ending", async () => {
    await track("a", shell({ hasRunningSubprocess: true }));
    await track("b", shell());
    expect(usePanelLampStore.getState().terminalByThread).toEqual({});
  });
});
