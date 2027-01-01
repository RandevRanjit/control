// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { Dialog, DialogPopup, DialogTitle } from "./dialog";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const show = (open: boolean) =>
  act(() =>
    root.render(
      <Dialog open={open}>
        <DialogPopup>
          <DialogTitle>Rename</DialogTitle>
        </DialogPopup>
      </Dialog>,
    ),
  );

it("the app stands back while a dialog is open, and steps forward as it closes", async () => {
  await show(false);
  expect(document.documentElement.dataset.over).toBeUndefined();
  await show(true);
  expect(document.documentElement.dataset.over).toBe("dialog");
  await show(false);
  expect(document.documentElement.dataset.over).toBeUndefined();
});

it("the app does not stay back when an open dialog is taken away with its page", async () => {
  await show(true);
  await act(() => root.render(null));
  expect(document.documentElement.dataset.over).toBeUndefined();
});
