import * as NodeEvents from "node:events";

import { passwordShownCode, typedLoginCode, type TypedLogin } from "@control/shared/loginForm";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as TestClock from "effect/testing/TestClock";
import type * as Electron from "electron";

import * as ElectronWindow from "../electron/ElectronWindow.ts";
import * as LoginOffers from "./LoginOffers.ts";
import * as LoginVault from "./LoginVault.ts";

const ORIGIN = "https://login.example.com";
const ada: TypedLogin = { origin: ORIGIN, username: "ada", password: "Sw0rdfish!" };

const settle = Effect.gen(function* () {
  for (let turn = 0; turn < 30; turn += 1) yield* Effect.promise(() => Promise.resolve());
});
const seconds = (count: number) =>
  Effect.gen(function* () {
    for (let second = 0; second < count; second += 1) {
      yield* TestClock.adjust("1 second");
      yield* settle;
    }
  });

/** A tab someone types in. `asks` is whether its page shows a password field. */
class FakeTab extends NodeEvents.EventEmitter {
  asks = true;
  destroyed = false;
  private send: ((login: TypedLogin) => void) | null = null;
  readonly session: { readonly isPersistent: () => boolean };

  constructor(persistent = true) {
    super();
    this.session = { isPersistent: () => persistent };
  }

  readonly isDestroyed = () => this.destroyed;
  readonly executeJavaScriptInIsolatedWorld = (
    _world: number,
    [script]: ReadonlyArray<{ readonly code: string }>,
  ) => {
    if (script!.code === passwordShownCode) return Promise.resolve(this.asks);
    assert.equal(script!.code, typedLoginCode);
    return new Promise<TypedLogin>((resolve) => {
      this.send = resolve;
    });
  };

  readonly load = () =>
    Effect.suspend(() => {
      this.emit("dom-ready");
      return settle;
    });
  readonly type = (login: TypedLogin) =>
    Effect.suspend(() => {
      this.send?.(login);
      return settle;
    });
}

const asContents = (tab: FakeTab) => tab as unknown as Electron.WebContents;

const setup = (saved: { username: string; password: string } | null = null) => {
  const offers: unknown[] = [];
  const saves: unknown[] = [];
  const layer = LoginOffers.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        Layer.mock(LoginVault.LoginVault)({
          compare: ({ password }) =>
            Effect.succeed(
              saved === null
                ? Option.none()
                : Option.some({
                    username: saved.username,
                    samePassword: saved.password === password,
                  }),
            ),
          save: (input) =>
            Effect.sync(() => {
              saves.push(input);
              return ORIGIN;
            }),
        }),
        Layer.mock(ElectronWindow.ElectronWindow)({
          sendAll: (_channel, offer) => Effect.sync(() => void offers.push(offer)),
        }),
      ),
    ),
  );
  const run = <A, E>(body: (service: LoginOffers.LoginOffers["Service"]) => Effect.Effect<A, E>) =>
    Effect.flatMap(LoginOffers.LoginOffers, body).pipe(Effect.provide(layer));
  return { offers, saves, run };
};

describe("LoginOffers", () => {
  it.effect("offers a login once the page has moved on, and saves it on a yes", () => {
    const { offers, saves, run } = setup();
    return run((service) =>
      Effect.gen(function* () {
        const tab = new FakeTab();
        service.watch(asContents(tab));
        yield* tab.load();
        yield* tab.type(ada);
        yield* seconds(5);
        assert.deepEqual(offers, [], "still asking");
        tab.asks = false;
        yield* tab.load();
        yield* seconds(2);
        assert.deepEqual(offers, [{ origin: ORIGIN, username: "ada", replaces: null }]);

        yield* service.answer(ORIGIN, true);
        assert.deepEqual(saves, [{ ...ada, site: ORIGIN }]);
        yield* service.answer(ORIGIN, true);
        assert.equal(saves.length, 1, "an offer is answered once");
      }),
    );
  });

  it.effect("never offers a login the site turned down, and then offers the right one", () => {
    const { offers, run } = setup();
    return run((service) =>
      Effect.gen(function* () {
        const tab = new FakeTab();
        service.watch(asContents(tab));
        yield* tab.load();
        yield* tab.type({ ...ada, password: "wrong" });
        yield* tab.load();
        yield* seconds(90);
        tab.asks = false;
        yield* seconds(5);
        assert.deepEqual(offers, []);

        tab.asks = true;
        yield* tab.load();
        yield* tab.type({ ...ada, password: "wrong again" });
        yield* tab.type(ada);
        tab.asks = false;
        yield* tab.load();
        yield* seconds(5);
        assert.equal(offers.length, 1);
      }),
    );
  });

  it.effect("stays quiet about a login that is saved, and says what a different one replaces", () =>
    Effect.gen(function* () {
      for (const [username, password, expected] of [
        ["ada", "Sw0rdfish!", []],
        ["ada", "older", ["ada"]],
        ["grace", "Sw0rdfish!", ["grace"]],
      ] as const) {
        const { offers, run } = setup({ username, password });
        yield* run((service) =>
          Effect.gen(function* () {
            const tab = new FakeTab();
            service.watch(asContents(tab));
            yield* tab.load();
            yield* tab.type(ada);
            tab.asks = false;
            yield* seconds(3);
            assert.deepEqual(
              offers,
              expected.map((replaces) => ({ origin: ORIGIN, username: "ada", replaces })),
            );
          }),
        );
      }
    }),
  );

  it.effect("doesn't ask again about a login that was dismissed", () => {
    const { offers, saves, run } = setup();
    return run((service) =>
      Effect.gen(function* () {
        const tab = new FakeTab();
        service.watch(asContents(tab));
        for (const password of ["Sw0rdfish!", "changed"]) {
          tab.asks = true;
          yield* tab.load();
          yield* tab.type({ ...ada, password });
          tab.asks = false;
          yield* tab.load();
          yield* seconds(3);
          yield* service.answer(ORIGIN, false);
        }
        assert.equal(offers.length, 1);
        assert.deepEqual(saves, []);
      }),
    );
  });

  it.effect("joins a name and a password given on two pages", () => {
    const { offers, run } = setup();
    return run((service) =>
      Effect.gen(function* () {
        const tab = new FakeTab();
        service.watch(asContents(tab));
        yield* tab.load();
        yield* tab.type({ ...ada, password: "" });
        yield* tab.load();
        yield* tab.type({ ...ada, username: "" });
        tab.asks = false;
        yield* seconds(3);
        assert.deepEqual(offers, [{ origin: ORIGIN, username: "ada", replaces: null }]);
      }),
    );
  });

  it.effect("follows a sign-in popup that closes itself, but not a tab that is closed", () => {
    const { offers, run } = setup();
    return run((service) =>
      Effect.gen(function* () {
        const tab = new FakeTab();
        const popup = new FakeTab();
        service.watch(asContents(tab));
        tab.emit("did-create-window", { webContents: asContents(popup) });
        for (const [contents, expected] of [
          [tab, 0],
          [popup, 1],
        ] as const) {
          yield* contents.load();
          yield* contents.type(ada);
          contents.destroyed = true;
          yield* seconds(3);
          assert.equal(offers.length, expected);
        }
      }),
    );
  });

  it.effect("takes nothing from Incognito or a page that isn't https", () => {
    const { offers, run } = setup();
    return run((service) =>
      Effect.gen(function* () {
        const incognito = new FakeTab(false);
        const plain = new FakeTab();
        for (const tab of [incognito, plain]) {
          service.watch(asContents(tab));
          yield* tab.load();
          yield* tab.type({ ...ada, origin: "http://login.example.com" });
          tab.asks = false;
        }
        yield* seconds(5);
        assert.deepEqual(offers, []);
        assert.equal(incognito.listenerCount("dom-ready"), 0);
      }),
    );
  });
});
