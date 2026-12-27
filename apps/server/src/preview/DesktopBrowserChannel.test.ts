// @effect-diagnostics nodeBuiltinImport:off - The channel reads real file descriptors.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as ServerConfig from "../config.ts";
import * as DesktopBrowserChannel from "./DesktopBrowserChannel.ts";

const key = { threadId: "thread-1", tabId: "tab-1" };

const openHeldPipe = (directory: string) =>
  Effect.sync(() => {
    const path = NodePath.join(directory, "events.pipe");
    NodeChildProcess.execFileSync("mkfifo", [path]);
    // Read and write, so it stays open with nothing more to read, as the desktop's does.
    return NodeFS.openSync(path, "r+");
  });

/** The channel over the pipe the desktop holds open, and a file its commands go to. */
const channelOver = (
  events: ReadonlyArray<Record<string, unknown>>,
  onPipes?: (pipes: { readonly inbound: number; readonly commandsPath: string }) => void,
) =>
  Effect.gen(function* () {
    const directory = yield* Effect.acquireRelease(
      Effect.sync(() =>
        NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "control-desktop-browser-channel-")),
      ),
      (directory) => Effect.sync(() => NodeFS.rmSync(directory, { recursive: true, force: true })),
    );
    const inbound = yield* openHeldPipe(directory);
    NodeFS.writeSync(inbound, events.map((event) => `${JSON.stringify(event)}\n`).join(""));
    const commandsPath = NodePath.join(directory, "commands.ndjson");
    const control = yield* Effect.acquireRelease(
      Effect.sync(() => NodeFS.openSync(commandsPath, "w")),
      (fd) => Effect.sync(() => NodeFS.closeSync(fd)),
    );
    onPipes?.({ inbound, commandsPath });
    const base = yield* ServerConfig.ServerConfig.pipe(
      Effect.provide(ServerConfig.layerTest(process.cwd(), { prefix: "control-desktop-browser-" })),
    );
    const config = Layer.succeed(ServerConfig.ServerConfig, {
      ...base,
      desktopBrowserFd: inbound,
      desktopBrowserControlFd: control,
    });
    // Built in the caller's scope, so the channel outlives this setup.
    const context = yield* Layer.build(DesktopBrowserChannel.layer.pipe(Layer.provide(config)));
    return Context.get(context, DesktopBrowserChannel.DesktopBrowserChannel);
  });

const other = { threadId: "thread-1", tabId: "tab-2" };

/** Reads until `other` attaches, the last line of each event list below. */
const readAll = (channel: DesktopBrowserChannel.DesktopBrowserChannel["Service"]) =>
  Effect.gen(function* () {
    while (!(yield* channel.isAttached(other))) yield* Effect.yieldNow;
  });

/** The first command the channel wrote for the desktop, once it has. */
const firstCommand = (commandsPath: string) =>
  Effect.gen(function* () {
    let text = "";
    while (text === "") {
      yield* Effect.yieldNow;
      text = NodeFS.readFileSync(commandsPath, "utf8");
    }
    return JSON.parse(text.split("\n")[0]!) as { type: string; requestId: string; origin: string };
  });

const SAVED = { username: "owner@example.com", password: "s3cret-pass" };

it.layer(NodeServices.layer)("DesktopBrowserChannel", (it) => {
  it.effect("asks the desktop for a saved login and reads its answer", () =>
    Effect.gen(function* () {
      let pipes = { inbound: -1, commandsPath: "" };
      const channel = yield* channelOver([], (opened) => (pipes = opened));
      const answer = yield* channel.savedLogin("https://login.example.com").pipe(Effect.forkScoped);
      const request = yield* firstCommand(pipes.commandsPath);
      expect(request).toMatchObject({ type: "login", origin: "https://login.example.com" });
      NodeFS.writeSync(
        pipes.inbound,
        `${JSON.stringify({ type: "login", requestId: request.requestId, login: SAVED })}\n`,
      );
      expect(yield* Fiber.join(answer)).toEqual(Option.some(SAVED));
    }).pipe(Effect.scoped),
  );

  it.effect("has no login when the desktop doesn't answer", () =>
    Effect.gen(function* () {
      let pipes = { inbound: -1, commandsPath: "" };
      const channel = yield* channelOver([], (opened) => (pipes = opened));
      const answer = yield* channel.savedLogin("https://login.example.com").pipe(Effect.forkScoped);
      yield* firstCommand(pipes.commandsPath);
      yield* TestClock.adjust("5 seconds");
      expect(yield* Fiber.join(answer)).toEqual(Option.none());
    }).pipe(Effect.scoped),
  );

  it.effect("knows a tab is shown until the desktop says otherwise or detaches it", () =>
    Effect.gen(function* () {
      const shown = yield* channelOver([
        { type: "attached", ...key },
        { type: "shown", ...key, shown: true },
        { type: "attached", ...other },
      ]);
      yield* readAll(shown);
      expect(yield* shown.isShown(key)).toBe(true);
      const hidden = yield* channelOver([
        { type: "attached", ...key },
        { type: "shown", ...key, shown: true },
        { type: "shown", ...key, shown: false },
        { type: "attached", ...other },
      ]);
      yield* readAll(hidden);
      expect(yield* hidden.isShown(key)).toBe(false);
      const detached = yield* channelOver([
        { type: "attached", ...key },
        { type: "shown", ...key, shown: true },
        { type: "detached", ...key },
        { type: "attached", ...other },
      ]);
      yield* readAll(detached);
      expect(yield* detached.isShown(key)).toBe(false);
    }).pipe(Effect.scoped),
  );

  it.effect("passes on what the desktop's tabs show", () =>
    Effect.gen(function* () {
      let pipes = { inbound: -1, commandsPath: "" };
      const channel = yield* channelOver([], (opened) => (pipes = opened));
      const status = {
        navStatus: { _tag: "Success", url: "https://example.com/", title: "Example" },
        canGoBack: true,
        canGoForward: false,
      };
      const first = yield* channel.statuses.pipe(
        Stream.runHead,
        Effect.forkScoped({ startImmediately: true }),
      );
      NodeFS.writeSync(pipes.inbound, `${JSON.stringify({ type: "status", ...key, ...status })}\n`);
      expect(yield* Fiber.join(first)).toEqual(Option.some({ key, ...status }));
    }).pipe(Effect.scoped),
  );

  it.effect("refuses an endpoint for a tab that is no longer attached", () =>
    Effect.gen(function* () {
      const channel = yield* channelOver([
        { type: "attached", ...key },
        { type: "detached", ...key },
      ]);
      // Whether or not the reader has reached these lines yet, the tab is not attached.
      const exit = yield* Effect.exit(Effect.scoped(channel.endpoint(key)));
      expect(Exit.isFailure(exit)).toBe(true);
    }).pipe(Effect.scoped),
  );
});
