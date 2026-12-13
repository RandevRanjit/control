/**
 * SecretVault - tokens agents use without seeing them.
 *
 * Every secret lives in one AES-256-GCM blob in the server's secret store. The key comes from
 * the desktop app, which keeps it encrypted with the Keychain, so the files alone are
 * ciphertext. A server running on its own keeps its key beside the blob instead.
 *
 * @module SecretVault
 */
import {
  type ProjectId,
  VaultError,
  VaultSecret,
  type VaultSecretSaveInput,
} from "@control/contracts";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- Effect's Crypto has no ciphers.
import * as NodeCrypto from "node:crypto";

import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";

const STORE_NAME = "vault";
const KEY_NAME = "vault-key";
/** Variables Claude Code and Control read themselves; a stand-in there would break the session. */
const RESERVED_ENV_PREFIXES = ["ANTHROPIC_", "CLAUDE_", "CONTROL_"];
/** A use is stamped at most this often, so a busy agent doesn't rewrite the vault per request. */
const USE_STAMP_MS = 60_000;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const FORMAT_VERSION = 1;

const StoredSecret = Schema.Struct({ ...VaultSecret.fields, value: Schema.String });
type StoredSecret = typeof StoredSecret.Type;
const StoredVault = Schema.fromJsonString(Schema.Struct({ secrets: Schema.Array(StoredSecret) }));
const encodeVault = Schema.encodeSync(StoredVault);
const decodeVault = Schema.decodeUnknownSync(StoredVault);

/** Version byte, IV, GCM tag, then the ciphertext. */
const seal = (key: Uint8Array, plaintext: string): Uint8Array => {
  const iv = NodeCrypto.randomBytes(IV_BYTES);
  const cipher = NodeCrypto.createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return Buffer.concat([Buffer.of(FORMAT_VERSION), iv, cipher.getAuthTag(), body]);
};

const open = (key: Uint8Array, sealed: Uint8Array): string => {
  const bytes = Buffer.from(sealed);
  if (bytes[0] !== FORMAT_VERSION) throw new Error("Unknown vault format.");
  const iv = bytes.subarray(1, 1 + IV_BYTES);
  const tag = bytes.subarray(1 + IV_BYTES, 1 + IV_BYTES + TAG_BYTES);
  const decipher = NodeCrypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([
    decipher.update(bytes.subarray(1 + IV_BYTES + TAG_BYTES)),
    decipher.final(),
  ]).toString("utf8");
};

const withoutValue = ({ value: _value, ...secret }: StoredSecret): VaultSecret => secret;

export class SecretVault extends Context.Service<
  SecretVault,
  {
    /** Every secret, without values. */
    readonly list: Effect.Effect<ReadonlyArray<VaultSecret>, VaultError>;
    /** Adds a secret, or changes one; a change without a value keeps the old one. */
    readonly save: (input: VaultSecretSaveInput) => Effect.Effect<VaultSecret, VaultError>;
    readonly remove: (name: string) => Effect.Effect<void, VaultError>;
    /** Every value, for blanking them out of tool output. Never sent to a client or agent. */
    readonly values: Effect.Effect<
      ReadonlyArray<{ readonly name: string; readonly value: string }>,
      VaultError
    >;
    /**
     * A secret's value for a thread in `projectId`, stamping the use. None when there is no
     * such secret or it isn't for that project.
     */
    readonly use: (input: {
      readonly name: string;
      readonly projectId: ProjectId;
    }) => Effect.Effect<Option.Option<{ secret: VaultSecret; value: string }>, VaultError>;
  }
>()("@control/server/secrets/SecretVault") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const store = yield* ServerSecretStore.ServerSecretStore;
  const key =
    config.vaultKey === undefined
      ? yield* store.getOrCreateRandom(KEY_NAME, 32).pipe(Effect.orDie)
      : Buffer.from(Redacted.value(config.vaultKey), "base64");
  // Every change reads, edits and writes the whole blob, one at a time.
  const lock = yield* Semaphore.make(1);

  const read = Effect.gen(function* () {
    const sealed = yield* store
      .get(STORE_NAME)
      .pipe(
        Effect.mapError((cause) => new VaultError({ message: "The vault can't be read.", cause })),
      );
    if (Option.isNone(sealed)) return [] as ReadonlyArray<StoredSecret>;
    return yield* Effect.try({
      try: () => decodeVault(open(key, sealed.value)).secrets,
      catch: (cause) =>
        new VaultError({
          message: "The vault can't be read with this server's key.",
          cause,
        }),
    });
  });

  const write = (secrets: ReadonlyArray<StoredSecret>) =>
    store
      .set(STORE_NAME, seal(key, encodeVault({ secrets })))
      .pipe(
        Effect.mapError((cause) => new VaultError({ message: "The vault can't be saved.", cause })),
      );

  const now = Effect.map(Clock.currentTimeMillis, (millis) =>
    DateTime.formatIso(DateTime.makeUnsafe(millis)),
  );

  const list: SecretVault["Service"]["list"] = read.pipe(
    Effect.map((secrets) => secrets.map(withoutValue)),
    Effect.withSpan("SecretVault.list"),
  );

  const save: SecretVault["Service"]["save"] = (input) =>
    Effect.gen(function* () {
      const secrets = yield* read;
      const existing = secrets.find((secret) => secret.name === input.name);
      const value = input.value ?? existing?.value;
      if (value === undefined) {
        return yield* new VaultError({ message: "A new secret needs its value." });
      }
      if (input.envVar !== undefined) {
        const envVar = input.envVar;
        if (RESERVED_ENV_PREFIXES.some((prefix) => envVar.startsWith(prefix))) {
          return yield* new VaultError({
            message: `${envVar} is read by Claude Code or Control itself, so a secret can't use it.`,
          });
        }
        const taken = secrets.find(
          (secret) => secret.name !== input.name && secret.envVar === envVar,
        );
        if (taken !== undefined) {
          return yield* new VaultError({
            message: `${envVar} already belongs to ${taken.name}.`,
          });
        }
      }
      const saved: StoredSecret = {
        name: input.name,
        value,
        hosts: input.hosts,
        ...(input.envVar === undefined ? {} : { envVar: input.envVar }),
        ...(input.projectIds === undefined ? {} : { projectIds: input.projectIds }),
        updatedAt: yield* now,
        ...(existing?.lastUsedAt === undefined ? {} : { lastUsedAt: existing.lastUsedAt }),
      };
      yield* write([...secrets.filter((secret) => secret.name !== input.name), saved]);
      return withoutValue(saved);
    }).pipe(lock.withPermits(1), Effect.withSpan("SecretVault.save"));

  const remove: SecretVault["Service"]["remove"] = (name) =>
    read.pipe(
      Effect.flatMap((secrets) => write(secrets.filter((secret) => secret.name !== name))),
      lock.withPermits(1),
      Effect.withSpan("SecretVault.remove"),
    );

  const use: SecretVault["Service"]["use"] = (input) =>
    Effect.gen(function* () {
      const secrets = yield* read;
      const secret = secrets.find((candidate) => candidate.name === input.name);
      if (
        secret === undefined ||
        (secret.projectIds !== undefined && !secret.projectIds.includes(input.projectId))
      ) {
        return Option.none();
      }
      const millis = yield* Clock.currentTimeMillis;
      const due =
        secret.lastUsedAt === undefined ||
        millis - DateTime.toEpochMillis(DateTime.makeUnsafe(secret.lastUsedAt)) >= USE_STAMP_MS;
      const stamped = due ? { ...secret, lastUsedAt: yield* now } : secret;
      if (due) {
        yield* write(secrets.map((candidate) => (candidate === secret ? stamped : candidate)));
      }
      return Option.some({ secret: withoutValue(stamped), value: secret.value });
    }).pipe(lock.withPermits(1), Effect.withSpan("SecretVault.use"));

  const values: SecretVault["Service"]["values"] = read.pipe(
    Effect.map((secrets) => secrets.map(({ name, value }) => ({ name, value }))),
  );

  return SecretVault.of({ list, save, remove, use, values });
});

export const layer = Layer.effect(SecretVault, make);
