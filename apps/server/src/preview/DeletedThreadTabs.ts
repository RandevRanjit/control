/** Closes a deleted thread's browser tabs, which would otherwise come back with every restart. */
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import { forkParked } from "../serverActivation.ts";
import * as PreviewManager from "./Manager.ts";

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const engine = yield* Orchestrator.OrchestratorV2;
    const manager = yield* PreviewManager.PreviewManager;
    yield* forkParked(
      engine.streamDomainEvents.pipe(
        Stream.runForEach((event) =>
          event.type === "thread.deleted"
            ? manager.close({ threadId: event.threadId }).pipe(Effect.ignore)
            : Effect.void,
        ),
        Effect.catchCause((cause) =>
          Effect.logWarning("closing deleted threads' browser tabs stopped", { cause }),
        ),
      ),
    );
  }),
);
