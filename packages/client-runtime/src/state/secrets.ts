import { WS_METHODS } from "@control/contracts";
import type { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { createEnvironmentRpcCommand, createEnvironmentRpcQueryAtomFamily } from "./runtime.ts";

/** The vault's tokens on one environment. Values only ever go in. */
export function createSecretsEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    list: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:secrets:list",
      tag: WS_METHODS.secretsList,
    }),
    save: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:secrets:save",
      tag: WS_METHODS.secretsSave,
    }),
    remove: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:secrets:remove",
      tag: WS_METHODS.secretsRemove,
    }),
  };
}
