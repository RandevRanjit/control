import type { DesktopLoginOffer } from "@control/contracts";
import { passwordShownCode, typedLoginCode, type TypedLogin } from "@control/shared/loginForm";
import { loginOrigin } from "@control/shared/preview";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as Electron from "electron";

import * as ElectronWindow from "../electron/ElectronWindow.ts";
import { LOGINS_OFFER_CHANNEL } from "../ipc/channels.ts";
import * as LoginVault from "./LoginVault.ts";

const OFFER_WORLD_ID = 1004;
const LOOK_EVERY = Duration.seconds(1);
/** How often in a row the page must show no password field before the sign-in counts as taken. */
const LOOKS_WITHOUT_PASSWORD = 2;
/** A sign-in still asking after this many looks didn't go through. */
const MAX_LOOKS = 60;
/** How long a username given on one page belongs to a password given on the next. */
const USERNAME_WINDOW_MS = 5 * 60_000;

const decodeTypedLogin = Schema.decodeUnknownOption(
  Schema.Struct({
    origin: Schema.String,
    username: Schema.String,
    password: Schema.String,
  }),
);

/**
 * Offers to save a login someone typed in a browser tab, once the page has stopped asking for it.
 * Top-level https pages only, never Incognito, and never a login that is saved already. The
 * password waits here, in memory, and the window is told only the site and the username.
 */
export class LoginOffers extends Context.Service<
  LoginOffers,
  {
    /** Follows a tab, and any popup it opens, until it closes. */
    readonly watch: (contents: Electron.WebContents) => void;
    /** Saves the site's offered login, or drops it and stays quiet about it until a restart. */
    readonly answer: (
      origin: string,
      save: boolean,
    ) => Effect.Effect<void, LoginVault.LoginVaultError | LoginVault.LoginSiteError>;
  }
>()("@control/desktop/logins/LoginOffers") {}

/** @public Service construction is part of the canonical Effect module API. */
export const make = Effect.gen(function* () {
  const vault = yield* LoginVault.LoginVault;
  const electronWindow = yield* ElectronWindow.ElectronWindow;
  const runFork = Effect.runForkWith(yield* Effect.context<never>());
  const watched = new WeakSet<Electron.WebContents>();
  const offered = new Map<string, TypedLogin>();
  const declined = new Set<string>();
  const nameOf = (login: TypedLogin) => JSON.stringify([login.origin, login.username]);

  const offer = Effect.fn("LoginOffers.offer")(function* (login: TypedLogin) {
    if (declined.has(nameOf(login))) return;
    const saved = Option.getOrNull(yield* vault.compare({ ...login, site: login.origin }));
    if (saved?.samePassword && saved.username === login.username) return;
    offered.set(login.origin, login);
    yield* electronWindow.sendAll(LOGINS_OFFER_CHANNEL, {
      origin: login.origin,
      username: login.username,
      replaces: saved?.username ?? null,
    } satisfies DesktopLoginOffer);
  });

  const run = (contents: Electron.WebContents, code: string) =>
    Effect.tryPromise(() =>
      contents.executeJavaScriptInIsolatedWorld(OFFER_WORLD_ID, [{ code }]),
    ).pipe(Effect.option);

  /** Waits for the page to move on from asking, then offers. */
  const settle = Effect.fn("LoginOffers.settle")(function* (
    contents: Electron.WebContents,
    isPopup: boolean,
    login: TypedLogin,
  ) {
    let without = 0;
    for (let looks = 0; looks < MAX_LOOKS && without < LOOKS_WITHOUT_PASSWORD; looks += 1) {
      yield* Effect.sleep(LOOK_EVERY);
      if (contents.isDestroyed()) {
        // A sign-in popup closes itself when it is done; a closed tab says nothing.
        if (!isPopup) return;
        without = LOOKS_WITHOUT_PASSWORD;
        break;
      }
      // A page on its way to the next one doesn't answer.
      const shown = Option.flatten(
        yield* run(contents, passwordShownCode).pipe(Effect.timeoutOption(LOOK_EVERY)),
      );
      if (Option.isSome(shown)) without = shown.value === false ? without + 1 : 0;
    }
    if (without === LOOKS_WITHOUT_PASSWORD) yield* offer(login);
  });

  const follow = (contents: Electron.WebContents, isPopup: boolean) => {
    if (watched.has(contents) || !contents.session.isPersistent()) return;
    watched.add(contents);
    let listening: Fiber.Fiber<void> | null = null;
    let settling: Fiber.Fiber<void> | null = null;
    let named: { readonly username: string; readonly at: number } | null = null;

    const quietly = <E>(effect: Effect.Effect<void, E>) =>
      effect.pipe(
        Effect.catchCause((cause) => Effect.logWarning("A typed login was not offered.", cause)),
      );

    const listen = Effect.gen(function* () {
      while (true) {
        const login = Option.flatMap(yield* run(contents, typedLoginCode), decodeTypedLogin);
        if (Option.isNone(login)) return;
        const { origin, password } = login.value;
        if (loginOrigin(origin) !== origin) return;
        const now = yield* Clock.currentTimeMillis;
        const recent = named !== null && now - named.at < USERNAME_WINDOW_MS ? named.username : "";
        const username = login.value.username || recent;
        if (login.value.username !== "") named = { username, at: now };
        if (password === "" || username === "") continue;
        if (settling) yield* Fiber.interrupt(settling);
        settling = runFork(quietly(settle(contents, isPopup, { origin, username, password })));
      }
    });

    contents.on("dom-ready", () => {
      // The last page's script never settles once its page is gone.
      if (listening) runFork(Fiber.interrupt(listening));
      listening = runFork(quietly(listen));
    });
    contents.on("did-create-window", (window) => follow(window.webContents, true));
  };

  return LoginOffers.of({
    watch: (contents) => follow(contents, false),
    answer: Effect.fn("LoginOffers.answer")(function* (origin, save) {
      const login = offered.get(origin);
      if (login === undefined) return;
      if (save) yield* vault.save({ ...login, site: login.origin });
      else declined.add(nameOf(login));
      offered.delete(origin);
    }),
  });
});

export const layer = Layer.effect(LoginOffers, make);
