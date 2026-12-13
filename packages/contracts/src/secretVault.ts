import * as Schema from "effect/Schema";

import { IsoDateTime, ProjectId, TrimmedNonEmptyString } from "./baseSchemas.ts";

/** A vault secret's name: short, lowercase, and safe inside a placeholder token. */
export const VaultSecretName = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,39}$/));

/** An environment variable an agent's tools already read, such as `GH_TOKEN`. */
export const VaultSecretEnvVar = Schema.String.check(Schema.isPattern(/^[A-Z_][A-Z0-9_]{0,63}$/));

/** A host a secret may be sent to, such as `api.github.com`. */
export const VaultSecretHost = Schema.String.check(
  Schema.isPattern(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/),
);

/**
 * A token kept in the server's vault. Clients and agents only ever see this: the value stays
 * on the server, which sends it to the listed hosts on an agent's behalf.
 */
export const VaultSecret = Schema.Struct({
  name: VaultSecretName,
  hosts: Schema.NonEmptyArray(VaultSecretHost),
  /** Agents' sessions get a stand-in for the value under this name. */
  envVar: Schema.optionalKey(VaultSecretEnvVar),
  /** Only threads in these projects may use it; every project when absent. */
  projectIds: Schema.optionalKey(Schema.Array(ProjectId)),
  /** Each use waits for the owner's yes in the thread. */
  askEachTime: Schema.Boolean,
  updatedAt: IsoDateTime,
  lastUsedAt: Schema.optionalKey(IsoDateTime),
});
export type VaultSecret = typeof VaultSecret.Type;

/** Adds a secret, or changes one; an existing secret keeps its value when none is given. */
export const VaultSecretSaveInput = Schema.Struct({
  name: VaultSecretName,
  value: Schema.optionalKey(TrimmedNonEmptyString),
  hosts: Schema.NonEmptyArray(VaultSecretHost),
  envVar: Schema.optionalKey(VaultSecretEnvVar),
  projectIds: Schema.optionalKey(Schema.Array(ProjectId)),
  askEachTime: Schema.Boolean,
});
export type VaultSecretSaveInput = typeof VaultSecretSaveInput.Type;

export const VaultSecretRemoveInput = Schema.Struct({ name: VaultSecretName });
export type VaultSecretRemoveInput = typeof VaultSecretRemoveInput.Type;

/** Reading or changing the vault failed; the message is shown to the owner. */
export class VaultError extends Schema.TaggedError<VaultError>()("VaultError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}
