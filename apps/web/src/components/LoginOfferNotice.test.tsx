// @vitest-environment jsdom

import type { DesktopLoginOffer } from "@control/contracts";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

const desktop = vi.hoisted(() => {
  const desktop = {
    listener: null as ((offer: DesktopLoginOffer) => void) | null,
    answers: [] as Array<{ origin: string; save: boolean }>,
    failure: null as Error | null,
  };
  Object.assign(window, {
    desktopBridge: {
      logins: {
        onOffer: (listener: (offer: DesktopLoginOffer) => void) => {
          desktop.listener = listener;
          return () => {
            desktop.listener = null;
          };
        },
        answerOffer: async (answer: { origin: string; save: boolean }) => {
          if (desktop.failure) throw desktop.failure;
          desktop.answers.push(answer);
        },
      },
    },
  });
  return desktop;
});
vi.mock("@tanstack/react-router", () => ({ useParams: () => null }));

import { LoginOfferNotice } from "./LoginOfferNotice";
import { ToastProvider } from "./ui/toast";

const ORIGIN = "https://login.example.com";
let root: Root;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  Object.defineProperty(Element.prototype, "getAnimations", {
    configurable: true,
    value: () => [],
  });
  desktop.answers = [];
  desktop.failure = null;
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      <ToastProvider>
        <LoginOfferNotice />
      </ToastProvider>,
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const offer = (replaces: string | null = null) =>
  act(async () => desktop.listener!({ origin: ORIGIN, username: "ada", replaces }));
const click = (label: string) =>
  act(async () => {
    const button = [...document.querySelectorAll("button")].find(
      (element) => (element.getAttribute("aria-label") ?? element.textContent?.trim()) === label,
    );
    expect(button, label).toBeTruthy();
    button!.click();
  });

it("asks to save a typed login, and saves it on Save", async () => {
  await offer();
  expect(document.body.textContent).toContain("Save this login?");
  expect(document.body.textContent).toContain("ada on login.example.com");
  await click("Save");
  expect(desktop.answers).toEqual([{ origin: ORIGIN, save: true }]);
  expect(document.body.textContent).toContain("Login saved for login.example.com");
});

it("says what saving changes when the site has a login already", async () => {
  await offer("ada");
  expect(document.body.textContent).toContain("Update this login?");
  await offer("grace");
  expect(document.body.textContent).toContain("Replace the login for grace?");
});

it("drops the login on Dismiss, and on the corner close", async () => {
  for (const label of ["Dismiss", "Dismiss notification"]) {
    desktop.answers = [];
    await offer();
    await click(label);
    expect(desktop.answers).toEqual([{ origin: ORIGIN, save: false }]);
  }
});

it("says so when the login couldn't be saved", async () => {
  desktop.failure = new Error("keychain");
  await offer();
  await click("Save");
  expect(document.body.textContent).toContain("This login wasn't saved");
});
