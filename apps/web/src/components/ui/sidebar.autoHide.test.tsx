// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { Sidebar, SidebarProvider, SidebarRail, SidebarTrigger } from "./sidebar";

let root: Root | undefined;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
  // jsdom has no pointer capture; the rail's drag needs it.
  let captured: number | null = null;
  HTMLElement.prototype.setPointerCapture = (id: number) => void (captured = id);
  HTMLElement.prototype.hasPointerCapture = (id: number) => captured === id;
  HTMLElement.prototype.releasePointerCapture = () => void (captured = null);
  // Nor animations; the rail's release reads them.
  Element.prototype.getAnimations = () => [];
});

afterEach(async () => {
  await act(() => root?.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

async function renderSidebar(autoHide = true) {
  const onResize = vi.fn();
  const container = document.body.appendChild(document.createElement("div"));
  await act(() => {
    root = createRoot(container);
    root.render(
      <SidebarProvider autoHide={autoHide}>
        <Sidebar resizable={{ maxWidth: 600, onResize }}>
          <SidebarTrigger />
          <SidebarRail />
        </Sidebar>
      </SidebarProvider>,
    );
  });
  return { onResize };
}

const slot = (name: string) => document.querySelector<HTMLElement>(`[data-slot='${name}']`)!;

function pointer(type: string, clientX: number) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX });
  Object.defineProperty(event, "pointerId", { value: 1 });
  return event;
}

describe("auto-hidden sidebar rail", () => {
  it("resizes the revealed sidebar without pushing the content", async () => {
    const { onResize } = await renderSidebar();
    await act(() => slot("sidebar-trigger").click());
    expect(slot("sidebar-container").dataset.autoHide).toBe("revealed");

    const rail = slot("sidebar-rail");
    expect(rail.getAttribute("aria-label")).toBe("Resize Sidebar");
    await act(() => {
      rail.dispatchEvent(pointer("pointerdown", 256));
      rail.dispatchEvent(pointer("pointermove", 356));
    });
    // The gap is what pushes the content; an overlay sidebar keeps it at zero.
    expect(slot("sidebar-gap").style.width).toBe("");
    await act(() => rail.dispatchEvent(pointer("pointerup", 356)));

    expect(onResize).toHaveBeenLastCalledWith(356);
    expect(slot("sidebar-wrapper").style.getPropertyValue("--sidebar-width")).toBe("356px");
    expect(slot("sidebar-container").dataset.autoHide).toBe("revealed");
  });

  it("holds a pinned sidebar's width during a drag, shows where its edge will land, and applies on release", async () => {
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    const { onResize } = await renderSidebar(false);
    const rail = slot("sidebar-rail");
    await act(() => {
      rail.dispatchEvent(pointer("pointerdown", 256));
      rail.dispatchEvent(pointer("pointermove", 356));
    });
    // The chat beside the sidebar keeps its width, so its text does not reflow under the pointer.
    expect(slot("sidebar-gap").style.width).toBe("");
    expect(slot("sidebar-container").style.width).toBe("");
    expect(slot("sidebar-wrapper").style.getPropertyValue("--sidebar-width")).toBe("16rem");
    expect(rail.style.transform).toBe("translateX(100px)");

    await act(() => rail.dispatchEvent(pointer("pointerup", 356)));
    expect(onResize).toHaveBeenLastCalledWith(356);
    expect(slot("sidebar-wrapper").style.getPropertyValue("--sidebar-width")).toBe("356px");
    expect(rail.style.transform).toBe("");
  });

  it.each([
    [500, 500],
    [undefined, 2000],
  ])(
    "with autoHideDelayMs %s, hides %i ms after the pointer leaves",
    async (autoHideDelayMs, waits) => {
      vi.useFakeTimers();
      try {
        const container = document.body.appendChild(document.createElement("div"));
        await act(() => {
          root = createRoot(container);
          root.render(
            <SidebarProvider autoHide {...(autoHideDelayMs ? { autoHideDelayMs } : {})}>
              <Sidebar>
                <SidebarTrigger />
              </Sidebar>
            </SidebarProvider>,
          );
        });
        // React's pointerenter and pointerleave come from pointerover and pointerout.
        const cross = (type: string, target: Element, relatedTarget: Element) =>
          act(() => {
            target.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget }));
          });
        await cross("pointerover", slot("sidebar-edge"), document.body);
        expect(slot("sidebar-container").dataset.autoHide).toBe("revealed");
        await cross("pointerover", slot("sidebar-trigger"), document.body);
        await cross("pointerout", slot("sidebar-trigger"), document.body);

        await act(() => vi.advanceTimersByTime(waits - 1));
        expect(slot("sidebar-container").dataset.autoHide).toBe("revealed");
        await act(() => vi.advanceTimersByTime(1));
        expect(slot("sidebar-container").dataset.autoHide).toBe("hidden");
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("stays out while the pointer left the window over it, as when the Dock comes up", async () => {
    vi.useFakeTimers();
    try {
      await renderSidebar();
      vi.spyOn(slot("sidebar-container"), "getBoundingClientRect").mockReturnValue({
        left: 0,
        right: 256,
        top: 0,
        bottom: 800,
      } as DOMRect);
      const moveTo = (clientX: number) =>
        act(() => {
          document.body.dispatchEvent(
            new MouseEvent("pointermove", { bubbles: true, clientX, clientY: 400 }),
          );
        });
      // Pushed against the edge, the Dock comes up over the pointer, so no pointerenter reaches
      // the panel.
      await moveTo(2);
      await act(() => {
        slot("sidebar-edge").dispatchEvent(
          new MouseEvent("pointerover", { bubbles: true, relatedTarget: document.body }),
        );
      });
      await act(() => vi.advanceTimersByTime(6_000));
      expect(slot("sidebar-container").dataset.autoHide).toBe("revealed");

      await moveTo(600);
      await act(() => vi.advanceTimersByTime(2_000));
      expect(slot("sidebar-container").dataset.autoHide).toBe("hidden");
    } finally {
      vi.useRealTimers();
    }
  });

  it("is inert while the sidebar is hidden", async () => {
    await renderSidebar();
    expect(slot("sidebar-container").dataset.autoHide).toBe("hidden");
    expect(slot("sidebar-rail").getAttribute("aria-label")).toBe("Toggle Sidebar");
  });
});
