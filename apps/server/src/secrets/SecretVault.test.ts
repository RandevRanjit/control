import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProjectId, type VaultSecretSaveInput } from "@control/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as SecretVault from "./SecretVault.ts";

const VALUE = "ghp_exampleTokenValue1234567890";
const github: VaultSecretSaveInput = {
  name: "github",
  value: VALUE,
  hosts: ["api.github.com", "github.com"],
  envVar: "GH_TOKEN",
  askEachTime: false,
};

/** An in-memory secret store, so a test can read exactly what the vault wrote. */
const memoryStore = (stored: Map<string, Uint8Array>) =>
  Layer.succeed(
    ServerSecretStore.ServerSecretStore,
    ServerSecretStore.ServerSecretStore.of({
      get: (name) => Effect.sync(() => Option.fromNullishOr(stored.get(name))),
      set: (name, value) => Effect.sync(() => void stored.set(name, value)),
      create: (name, value) => Effect.sync(() => void stored.set(name, value)),
      getOrCreateRandom: (name, bytes) =>
        Effect.sync(() => {
          const value = stored.get(name) ?? crypto.getRandomValues(new Uint8Array(bytes));
          stored.set(name, value);
          return value;
        }),
      remove: (name) => Effect.sync(() => void stored.delete(name)),
    }),
  );

/** Builds a vault over `stored`, with the desktop's key when one is given. */
const vaultOver = (stored: Map<string, Uint8Array>, vaultKey?: string) =>
  Effect.gen(function* () {
    const base = yield* ServerConfig.ServerConfig.pipe(
      Effect.provide(
        ServerConfig.layerTest(process.cwd(), { prefix: "control-vault-" }).pipe(
          Layer.provide(NodeServices.layer),
        ),
      ),
    );
    const config = Layer.succeed(ServerConfig.ServerConfig, {
      ...base,
      ...(vaultKey === undefined ? {} : { vaultKey: Redacted.make(vaultKey) }),
    });
    const context = yield* Layer.build(
      SecretVault.layer.pipe(Layer.provide(Layer.merge(config, memoryStore(stored)))),
    );
    return Context.get(context, SecretVault.SecretVault);
  });

const bytesContain = (bytes: Uint8Array | undefined, text: string) =>
  bytes !== undefined && Buffer.from(bytes).includes(Buffer.from(text));

it.effect("keeps a saved token encrypted and lists it without its value", () =>
  Effect.gen(function* () {
    const stored = new Map<string, Uint8Array>();
    const vault = yield* vaultOver(stored);
    yield* vault.save(github);

    const [listed] = yield* vault.list;
    assert.deepEqual(
      { name: listed?.name, hosts: listed?.hosts, envVar: listed?.envVar },
      { name: "github", hosts: ["api.github.com", "github.com"], envVar: "GH_TOKEN" },
    );
    assert.notInclude(JSON.stringify(listed), VALUE);
    for (const bytes of stored.values()) assert.isFalse(bytesContain(bytes, VALUE));

    // A server started again reads it back with the same key.
    const reopened = yield* vaultOver(stored);
    const used = yield* reopened.use({ name: "github", projectId: ProjectId.make("p") });
    assert.equal(Option.getOrNull(used)?.value, VALUE);
  }).pipe(Effect.scoped),
);

it.effect("uses the desktop's key, and keeps no key of its own when given one", () =>
  Effect.gen(function* () {
    const desktopKey = Buffer.alloc(32, 9).toString("base64");
    const stored = new Map<string, Uint8Array>();
    yield* (yield* vaultOver(stored, desktopKey)).save(github);
    assert.isFalse(stored.has("vault-key"));

    const sameKey = yield* vaultOver(stored, desktopKey);
    assert.lengthOf(yield* sameKey.list, 1);
    const otherKey = yield* vaultOver(stored, Buffer.alloc(32, 1).toString("base64"));
    assert.include((yield* Effect.flip(otherKey.list)).message, "can't be read");
  }).pipe(Effect.scoped),
);

it.effect("keeps the value when a secret changes without a new one", () =>
  Effect.gen(function* () {
    const vault = yield* vaultOver(new Map());
    yield* vault.save(github);
    const { value: _value, ...withoutValue } = github;
    yield* vault.save({ ...withoutValue, hosts: ["api.github.com"], askEachTime: true });

    const [listed] = yield* vault.list;
    assert.deepEqual(listed?.hosts, ["api.github.com"]);
    assert.isTrue(listed?.askEachTime);
    const used = yield* vault.use({ name: "github", projectId: ProjectId.make("p") });
    assert.equal(Option.getOrNull(used)?.value, VALUE);
  }).pipe(Effect.scoped),
);

it.effect("refuses a new secret with no value, a runtime variable, and a variable taken", () =>
  Effect.gen(function* () {
    const vault = yield* vaultOver(new Map());
    const { value: _value, ...withoutValue } = github;
    assert.include((yield* Effect.flip(vault.save(withoutValue))).message, "value");
    assert.include(
      (yield* Effect.flip(vault.save({ ...github, envVar: "ANTHROPIC_API_KEY" }))).message,
      "ANTHROPIC_API_KEY",
    );
    yield* vault.save(github);
    assert.include(
      (yield* Effect.flip(vault.save({ ...github, name: "github-two" }))).message,
      "GH_TOKEN",
    );
    assert.lengthOf(yield* vault.list, 1);
  }).pipe(Effect.scoped),
);

it.effect("hands a secret only to the projects it is for, and stamps its use", () =>
  Effect.gen(function* () {
    const vault = yield* vaultOver(new Map());
    yield* vault.save({ ...github, projectIds: [ProjectId.make("allowed")] });

    const refused = yield* vault.use({ name: "github", projectId: ProjectId.make("other") });
    assert.isTrue(Option.isNone(refused));
    assert.isUndefined((yield* vault.list)[0]?.lastUsedAt);

    const used = yield* vault.use({ name: "github", projectId: ProjectId.make("allowed") });
    assert.equal(Option.getOrNull(used)?.value, VALUE);
    assert.isDefined((yield* vault.list)[0]?.lastUsedAt);
  }).pipe(Effect.scoped),
);

it.effect("removes a secret", () =>
  Effect.gen(function* () {
    const vault = yield* vaultOver(new Map());
    yield* vault.save(github);
    yield* vault.remove("github");
    assert.lengthOf(yield* vault.list, 0);
    const used = yield* vault.use({ name: "github", projectId: ProjectId.make("p") });
    assert.isTrue(Option.isNone(used));
  }).pipe(Effect.scoped),
);
