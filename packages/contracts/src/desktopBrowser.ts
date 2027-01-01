import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";
import { PreviewHistory, PreviewNavStatus } from "./preview.ts";

/**
 * The desktop app renders browser tabs for the server it launched, and the
 * server drives them with the same engine as its headless tabs. Messages
 * travel as newline-delimited JSON over two bootstrap file descriptors, so
 * only that one server can reach the desktop's pages; nothing listens on a port.
 *
 * Each tab carries one CDP connection, multiplexed by `tabId`. CDP frames pass
 * through untouched; the desktop answers them with `CdpRelay`.
 */

const TabKey = {
  threadId: TrimmedNonEmptyString,
  tabId: TrimmedNonEmptyString,
};

/** Desktop -> server. */
export const DesktopBrowserEvent = Schema.Union([
  /** A desktop `<webview>` for this server tab is attached and can be driven. */
  Schema.Struct({ type: Schema.Literal("attached"), ...TabKey }),
  /** Its `<webview>` went away: closed, crashed, swapped, or devtools took the debugger. */
  Schema.Struct({ type: Schema.Literal("detached"), ...TabKey }),
  /** The owner can see its pane, or no longer can (pane closed, other tab, window hidden). */
  Schema.Struct({ type: Schema.Literal("shown"), ...TabKey, shown: Schema.Boolean }),
  /** What its page shows changed. The server is not connected to a page only the owner uses. */
  Schema.Struct({
    type: Schema.Literal("status"),
    ...TabKey,
    navStatus: PreviewNavStatus,
    canGoBack: Schema.Boolean,
    canGoForward: Schema.Boolean,
    /** Sent once a page has settled, for the server to save. */
    history: Schema.optional(PreviewHistory),
  }),
  /** One CDP message from the tab's relay. */
  Schema.Struct({ type: Schema.Literal("cdp"), ...TabKey, message: Schema.String }),
  /** The answer to a `login` command; no `login` when none is saved or the site turned it down. */
  Schema.Struct({
    type: Schema.Literal("login"),
    requestId: TrimmedNonEmptyString,
    login: Schema.optional(Schema.Struct({ username: Schema.String, password: Schema.String })),
  }),
]);
export type DesktopBrowserEvent = typeof DesktopBrowserEvent.Type;

/** Server -> desktop. */
export const DesktopBrowserCommand = Schema.Union([
  /** One CDP message for the tab's relay. */
  Schema.Struct({ type: Schema.Literal("cdp"), ...TabKey, message: Schema.String }),
  /** The server stopped driving this tab, so the relay can drop its sessions. */
  Schema.Struct({ type: Schema.Literal("release"), ...TabKey }),
  /** Where an agent action is about to land, so the desktop draws its cursor there. */
  Schema.Struct({
    type: Schema.Literal("pointer"),
    ...TabKey,
    phase: Schema.Literals(["move", "click"]),
    x: Schema.Finite,
    y: Schema.Finite,
  }),
  /**
   * Asks for the saved login for an https origin, so the server's own headless tabs sign in
   * the way desktop tabs do. Answered by a `login` event with the same `requestId`.
   */
  Schema.Struct({
    type: Schema.Literal("login"),
    requestId: TrimmedNonEmptyString,
    origin: TrimmedNonEmptyString,
  }),
]);
export type DesktopBrowserCommand = typeof DesktopBrowserCommand.Type;
