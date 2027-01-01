// @effect-diagnostics nodeBuiltinImport:off - Stands in for an Electron debugger.
import { describe, expect, it } from "@effect/vitest";
import { DesktopBrowserEvent } from "@control/contracts";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as NodeEvents from "node:events";

import * as LoginVault from "../logins/LoginVault.ts";
import * as DesktopBrowserHost from "./DesktopBrowserHost.ts";

const decodeEvent = Schema.decodeUnknownSync(Schema.fromJsonString(DesktopBrowserEvent));
const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));
const decodeCdpReply = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ id: Schema.Number })),
);
const key = { threadId: "thread-1", tabId: "tab-1" };
const SAVED = { username: "owner@example.com", password: "s3cret-pass" };
/** A vault holding one login, for https://login.example.com. */
const vault = LoginVault.LoginVault.of({
  list: Effect.succeed([]),
  save: () => Effect.succeed("https://login.example.com"),
  remove: () => Effect.void,
  credentials: (origin) =>
    Effect.succeed(origin === "https://login.example.com" ? Option.some(SAVED) : Option.none()),
  compare: () => Effect.succeedNone,
  markRefused: () => Effect.void,
});
const makeHost = DesktopBrowserHost.make.pipe(Effect.provideService(LoginVault.LoginVault, vault));
/** Sends a page command whose id the fake debugger records as it receives it. */
const command = (
  host: DesktopBrowserHost.DesktopBrowserHost["Service"],
  id: number,
  method: string,
) =>
  host.handleCommandLine(
    encodeJson({
      type: "cdp",
      ...key,
      message: encodeJson({ id, method, params: { id }, sessionId: "control-preview-page" }),
    }),
  );

/** A tab's webContents and debugger, with the debugger's commands left pending until released. */
const makeDebuggee = () => {
  const emitter = new NodeEvents.EventEmitter();
  const pending: Array<() => void> = [];
  const sent: Array<unknown> = [];
  const sendWaiters: Array<() => void> = [];
  const debuggee = Object.assign(emitter, {
    sendCommand: (method: string, params?: { id?: number }) =>
      new Promise((resolve) => {
        if (method === "Target.getTargetInfo") {
          resolve({ targetInfo: { targetId: "GUEST" } });
          return;
        }
        sent.push(params?.id);
        pending.push(() => resolve({ method }));
        sendWaiters.shift()?.();
      }),
  });
  const webContents = Object.assign(new NodeEvents.EventEmitter(), {
    getURL: () => "http://localhost/",
    getTitle: () => "Page",
    getUserAgent: () => "Electron",
  });
  let resets = 0;
  return {
    tab: {
      webContents: webContents as unknown as Electron.WebContents,
      debugger: debuggee as unknown as Electron.Debugger,
      reset: () => {
        resets += 1;
      },
    },
    resets: () => resets,
    emit: (method: string, params: unknown) => emitter.emit("message", {}, method, params, ""),
    navigate: () => webContents.emit("did-navigate"),
    /** Ids of the commands the debugger received, in order. */
    sent,
    nextSend: () => new Promise<void>((resolve) => sendWaiters.push(resolve)),
    release: () => pending.splice(0).forEach((resolve) => resolve()),
    releaseFirst: () => pending.shift()?.(),
  };
};

/** Reads `count` events from one backend's subscription. */
const takeEvents = (host: DesktopBrowserHost.DesktopBrowserHost["Service"], count: number) =>
  host.events.pipe(
    Stream.take(count),
    Stream.runCollect,
    Effect.map((lines) => lines.map((line) => decodeEvent(new TextDecoder().decode(line)))),
  );

/**
 * Ids of the replies the host sends, in order. A screenshot's reply leaves after its turn
 * has passed on, so by then the next waiting screenshot, if any, has been sent. Subscribe
 * before sending commands: a new subscriber releases the tab's relay.
 */
const watchReplies = (host: DesktopBrowserHost.DesktopBrowserHost["Service"]) =>
  Effect.gen(function* () {
    const replies = yield* Queue.unbounded<number>();
    yield* host.events.pipe(
      Stream.map((line) => decodeEvent(new TextDecoder().decode(line))),
      Stream.runForEach((event) =>
        event.type === "cdp" ? Queue.offer(replies, decodeCdpReply(event.message).id) : Effect.void,
      ),
      Effect.forkScoped,
    );
    yield* Effect.yieldNow;
    return replies;
  });

describe("DesktopBrowserHost", () => {
  it.effect("answers the server's login requests from the saved logins", () =>
    Effect.gen(function* () {
      const host = yield* makeHost;
      const reader = yield* takeEvents(host, 2).pipe(Effect.forkScoped);
      yield* Effect.yieldNow;
      const ask = (requestId: string, origin: string) =>
        host.handleCommandLine(encodeJson({ type: "login", requestId, origin }));
      yield* ask("request-1", "https://login.example.com");
      yield* ask("request-2", "https://other.example.com");
      expect(yield* Fiber.join(reader)).toEqual([
        { type: "login", requestId: "request-1", login: SAVED },
        { type: "login", requestId: "request-2" },
      ]);
    }).pipe(Effect.scoped),
  );

  it.effect("announces tabs already attached to a backend that starts later", () =>
    Effect.gen(function* () {
      const host = yield* makeHost;
      host.attach(key, makeDebuggee().tab);
      // A restarted backend subscribes after the attach and still hears it.
      expect(yield* takeEvents(host, 1)).toEqual([{ type: "attached", ...key }]);
      expect(yield* takeEvents(host, 1)).toEqual([{ type: "attached", ...key }]);
    }),
  );

  it.effect("tells each backend which attached tabs the owner can see", () =>
    Effect.gen(function* () {
      const host = yield* makeHost;
      const reader = yield* takeEvents(host, 3).pipe(Effect.forkScoped);
      // Wait until the reader has subscribed.
      yield* Effect.yieldNow;
      // Shown before its webview attached: the attach carries it.
      host.setShown(key, true);
      host.attach(key, makeDebuggee().tab);
      host.setShown(key, false);
      expect(yield* Fiber.join(reader)).toEqual([
        { type: "attached", ...key },
        { type: "shown", ...key, shown: true },
        { type: "shown", ...key, shown: false },
      ]);
      // A backend that starts later hears the tab and that it is shown.
      host.setShown(key, true);
      expect(yield* takeEvents(host, 2)).toEqual([
        { type: "attached", ...key },
        { type: "shown", ...key, shown: true },
      ]);
    }).pipe(Effect.scoped),
  );

  it.effect("clears the debugger of what the server turned on, once it lets go", () =>
    Effect.gen(function* () {
      const host = yield* makeHost;
      const debuggee = makeDebuggee();
      host.attach(key, debuggee.tab);
      const release = host.handleCommandLine(encodeJson({ type: "release", ...key }));
      // Never driven: nothing to clear.
      yield* release;
      expect(debuggee.resets()).toBe(0);
      yield* command(host, 1, "Network.enable");
      yield* release;
      expect(debuggee.resets()).toBe(1);
      // A backend that died never released its tabs; the next one starts them clean.
      yield* command(host, 2, "Network.enable");
      yield* takeEvents(host, 1);
      expect(debuggee.resets()).toBe(2);
    }),
  );

  it.effect("tells the server what a tab shows, once per change", () =>
    Effect.gen(function* () {
      const host = yield* makeHost;
      const reader = yield* takeEvents(host, 3).pipe(Effect.forkScoped);
      yield* Effect.yieldNow;
      const status = (title: string) =>
        ({
          navStatus: { _tag: "Success", url: "https://example.com/", title },
          canGoBack: false,
          canGoForward: false,
        }) as const;
      host.attach(key, makeDebuggee().tab);
      host.setStatus(key, status("One"));
      host.setStatus(key, status("One"));
      host.setStatus(key, { ...status("One"), canGoBack: true });
      expect(yield* Fiber.join(reader)).toEqual([
        { type: "attached", ...key },
        { type: "status", ...key, ...status("One") },
        { type: "status", ...key, ...status("One"), canGoBack: true },
      ]);
    }).pipe(Effect.scoped),
  );

  it.effect("drops replies from a relay the server released", () =>
    Effect.gen(function* () {
      const host = yield* makeHost;
      const debuggee = makeDebuggee();
      host.attach(key, debuggee.tab);
      const reader = yield* takeEvents(host, 2).pipe(Effect.forkScoped);
      // Wait until the reader has received the announcement.
      yield* Effect.yieldNow;
      const command = (id: number, method: string) =>
        host.handleCommandLine(
          encodeJson({
            type: "cdp",
            ...key,
            message: encodeJson({ id, method, sessionId: "control-preview-page" }),
          }),
        );
      yield* command(1, "Page.captureScreenshot");
      yield* host.handleCommandLine(encodeJson({ type: "release", ...key }));
      yield* command(2, "DOM.enable");
      debuggee.release();
      yield* Effect.promise(() => new Promise((resolve) => setImmediate(resolve)));
      const [, reply] = yield* Fiber.join(reader);
      // Only the new connection's reply arrives; the old one's id could collide.
      expect(reply).toMatchObject({ type: "cdp" });
      expect(decodeCdpReply((reply as { message: string }).message).id).toBe(2);
    }).pipe(Effect.scoped),
  );

  it.effect("sends a page one screenshot at a time", () =>
    Effect.gen(function* () {
      const host = yield* makeHost;
      const debuggee = makeDebuggee();
      host.attach(key, debuggee.tab);
      const replies = yield* watchReplies(host);

      yield* command(host, 1, "Page.captureScreenshot");
      yield* command(host, 2, "Page.captureScreenshot");
      yield* command(host, 3, "DOM.enable");
      expect(debuggee.sent).toEqual([1, 3]);

      debuggee.releaseFirst();
      expect(yield* Queue.take(replies)).toBe(1);
      expect(debuggee.sent).toEqual([1, 3, 2]);
    }).pipe(Effect.scoped),
  );

  it.effect("stops waiting on a screenshot the page navigated away from", () =>
    Effect.gen(function* () {
      const host = yield* makeHost;
      const debuggee = makeDebuggee();
      host.attach(key, debuggee.tab);
      const replies = yield* watchReplies(host);

      yield* command(host, 1, "Page.captureScreenshot");
      yield* command(host, 2, "Page.captureScreenshot");
      yield* command(host, 3, "Page.captureScreenshot");
      debuggee.navigate();
      expect(debuggee.sent).toEqual([1, 2]);

      // The superseded screenshot answering late must not start a third beside the second.
      debuggee.releaseFirst();
      expect(yield* Queue.take(replies)).toBe(1);
      expect(debuggee.sent).toEqual([1, 2]);

      debuggee.releaseFirst();
      expect(yield* Queue.take(replies)).toBe(2);
      expect(debuggee.sent).toEqual([1, 2, 3]);
    }).pipe(Effect.scoped),
  );

  it.effect("drops screenshots a released relay left waiting", () =>
    Effect.gen(function* () {
      const host = yield* makeHost;
      const debuggee = makeDebuggee();
      host.attach(key, debuggee.tab);

      yield* command(host, 1, "Page.captureScreenshot");
      yield* command(host, 2, "Page.captureScreenshot");
      yield* host.handleCommandLine(encodeJson({ type: "release", ...key }));
      yield* command(host, 3, "Page.captureScreenshot");
      expect(debuggee.sent).toEqual([1]);

      const sent = debuggee.nextSend();
      debuggee.release();
      yield* Effect.promise(() => sent);
      expect(debuggee.sent).toEqual([1, 3]);
    }),
  );

  it.effect("saves a server tab's download under its CDP guid where the server asked", () =>
    Effect.gen(function* () {
      const host = yield* makeHost;
      const debuggee = makeDebuggee();
      host.attach(key, debuggee.tab);
      const paths: Array<string> = [];
      const item = {
        setSavePath: (path: string) => void paths.push(path),
      } as unknown as Electron.DownloadItem;
      // Before the server sets a directory, Electron keeps its own handling.
      expect(host.placeDownload(debuggee.tab.webContents, item)).toBe(false);
      yield* host.handleCommandLine(
        encodeJson({
          type: "cdp",
          ...key,
          message: encodeJson({
            id: 1,
            method: "Browser.setDownloadBehavior",
            params: { behavior: "allowAndName", downloadPath: "/srv/downloads" },
          }),
        }),
      );
      debuggee.emit("Browser.downloadWillBegin", { guid: "guid-1", suggestedFilename: "r.csv" });
      expect(host.placeDownload(debuggee.tab.webContents, item)).toBe(true);
      expect(paths).toEqual(["/srv/downloads/guid-1"]);
    }),
  );
});
