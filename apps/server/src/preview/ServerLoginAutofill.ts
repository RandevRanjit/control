// @effect-diagnostics globalDate:off - Playwright callbacks run outside the Effect runtime.
import {
  loginFormCode,
  type LoginFormKind,
  type LoginFormRequest,
} from "@control/shared/loginForm";
import type { CDPSession, Page } from "playwright-core";

const FORM_WAIT_MS = 10_000;
const FILL_WAIT_MS = 2_000;
/** A page asking for the same thing again this soon turned the login down. */
const REFUSAL_WINDOW_MS = 30_000;
const LOGIN_WORLD = "control-login";

const FORM_KINDS: ReadonlyArray<unknown> = [
  "credentials",
  "password",
  "username",
] satisfies ReadonlyArray<LoginFormKind>;
const isFormKind = (value: unknown): value is LoginFormKind => FORM_KINDS.includes(value);

const httpsOrigin = (url: string) => {
  const parsed = URL.parse(url);
  return parsed?.protocol === "https:" ? parsed.origin : null;
};

export interface ServerLoginAutofill {
  /** Resolves once the sign-in under way, if any, has finished. */
  readonly settled: () => Promise<void>;
}

/**
 * Signs a headless tab in with the owner's saved logins, the way the desktop app signs in its
 * own tabs: the saved origin's own page over https, the main frame only, one try per page. A
 * site that asks for the same thing again within half a minute has turned the login down, and
 * the tab leaves it alone. The form code runs in an isolated world, out of the page's reach.
 */
export function watchServerLogins(input: {
  readonly page: Page;
  readonly cdp: CDPSession;
  /** The saved login for an origin, or null; asked only once a page shows a login form. */
  readonly savedLogin: (
    origin: string,
  ) => Promise<{ readonly username: string; readonly password: string } | null>;
}): ServerLoginAutofill {
  const { page, cdp, savedLogin } = input;
  let attempt: {
    readonly origin: string;
    readonly at: number;
    readonly kinds: ReadonlyArray<LoginFormKind>;
  } | null = null;
  let running: Promise<void> = Promise.resolve();

  // A page that navigates away destroys the world, which ends the wait here.
  const ask = async (request: LoginFormRequest): Promise<LoginFormKind | null> => {
    try {
      const { frameTree } = await cdp.send("Page.getFrameTree");
      const { executionContextId } = await cdp.send("Page.createIsolatedWorld", {
        frameId: frameTree.frame.id,
        worldName: LOGIN_WORLD,
      });
      const { result } = await cdp.send("Runtime.evaluate", {
        expression: loginFormCode(request),
        contextId: executionContextId,
        awaitPromise: true,
        returnByValue: true,
      });
      return isFormKind(result.value) ? result.value : null;
    } catch {
      return null;
    }
  };

  const signIn = async (): Promise<void> => {
    const origin = httpsOrigin(page.url());
    if (origin === null) return;
    const kind = await ask({ origin, waitMs: FORM_WAIT_MS });
    if (kind === null) return;
    const now = Date.now();
    const recent =
      attempt?.origin === origin && now - attempt.at < REFUSAL_WINDOW_MS ? attempt : null;
    if (recent?.kinds.includes(kind)) return;
    const login = await savedLogin(origin);
    if (login === null) return;
    attempt = { origin, at: now, kinds: [...(recent?.kinds ?? []), kind] };
    await ask({ origin, waitMs: FILL_WAIT_MS, fill: { kind, ...login } });
    // Some pages ask for the password in place, without loading another.
    if (kind === "username") await signIn();
  };

  page.on("domcontentloaded", () => {
    running = signIn().catch(() => undefined);
  });
  return { settled: () => running };
}
