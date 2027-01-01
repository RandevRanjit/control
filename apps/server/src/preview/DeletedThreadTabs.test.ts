import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { it } from "@effect/vitest";
import { type OrchestrationV2DomainEvent, ThreadId } from "@control/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import { expect } from "vite-plus/test";

import * as ServerConfig from "../config.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as DeletedThreadTabs from "./DeletedThreadTabs.ts";
import * as PreviewManager from "./Manager.ts";

it.effect("deleting a thread closes its browser tabs and no one else's", () =>
  Effect.gen(function* () {
    const events = yield* Queue.unbounded<OrchestrationV2DomainEvent>();
    yield* Effect.gen(function* () {
      const manager = yield* PreviewManager.PreviewManager;
      const [deleted, kept] = [ThreadId.make("deleted"), ThreadId.make("kept")];
      for (const threadId of [deleted, kept])
        yield* manager.open({ threadId, url: "https://a.test/", runtime: "server" });
      const count = (threadId: ThreadId) =>
        manager.list({ threadId }).pipe(Effect.map(({ sessions }) => sessions.length));
      yield* Queue.offer(events, {
        type: "thread.deleted",
        threadId: deleted,
      } as OrchestrationV2DomainEvent);
      while ((yield* count(deleted)) > 0) yield* Effect.yieldNow;
      expect(yield* count(kept)).toBe(1);
    }).pipe(
      Effect.provide(
        DeletedThreadTabs.layer.pipe(
          Layer.provideMerge(PreviewManager.layer),
          Layer.provide(
            Layer.mock(Orchestrator.OrchestratorV2)({
              streamDomainEvents: Stream.fromQueue(events),
            }),
          ),
          Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "control-deleted-tabs-" })),
          Layer.provide(NodeCrypto.layer),
          Layer.provide(NodeServices.layer),
        ),
      ),
    );
  }),
);
