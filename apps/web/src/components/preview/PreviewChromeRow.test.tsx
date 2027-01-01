// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { PreviewChromeRow } from "./PreviewChromeRow";

let root: Root;
let container: HTMLDivElement;
const onRefresh = vi.fn();
const onStop = vi.fn();
const noop = () => undefined;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  onRefresh.mockClear();
  onStop.mockClear();
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const render = (loading: boolean, stoppable = loading) =>
  act(() =>
    root.render(
      <PreviewChromeRow
        url="https://a.test/"
        loading={loading}
        canGoBack={false}
        canGoForward={false}
        refreshDisabled={false}
        onBack={noop}
        onForward={noop}
        onRefresh={onRefresh}
        onStop={stoppable ? onStop : undefined}
        onSubmit={noop}
      />,
    ),
  );
const press = (label: string, detail = 1) =>
  act(() => {
    container
      .querySelector(`[aria-label="${label}"]`)!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, detail }));
  });

it("the reload button stops a page while it loads, and reloads it once it has", async () => {
  await render(false);
  await press("Refresh");
  expect(onRefresh).toHaveBeenCalledOnce();
  await render(true);
  expect(container.querySelector('[aria-label="Refresh"]')).toBeNull();
  await press("Stop");
  expect(onStop).toHaveBeenCalledOnce();
  expect(onRefresh).toHaveBeenCalledOnce();
});

it("the second click of a double-click on Refresh doesn't stop the reload", async () => {
  await render(false);
  await press("Refresh", 1);
  await render(true);
  await press("Stop", 2);
  expect(onStop).not.toHaveBeenCalled();
});

it("offers no Stop while only waiting for a stream's first picture", async () => {
  await render(true, false);
  await press("Refresh");
  expect(onRefresh).toHaveBeenCalledOnce();
});
