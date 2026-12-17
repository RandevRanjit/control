import { assert, describe, it } from "@effect/vitest";
import { Tool } from "effect/ai";

import {
  CreateThreadsTool,
  DelegateTaskTool,
  OrchestratorToolkit,
  ScheduleTaskTool,
  ThreadUpdateTool,
} from "./tools.ts";
import { ProjectToolkit } from "../project/tools.ts";

describe("orchestrator MCP tool guidance", () => {
  it("directs subagent requests to delegation instead of ordinary threads", () => {
    assert.include(DelegateTaskTool.description ?? "", "Start one child agent");
    // Claude is the only provider, so delegation is for a model or a thread the native tool lacks.
    assert.notInclude(DelegateTaskTool.description ?? "", "another provider");
    assert.include(DelegateTaskTool.description ?? "", "a model your native tool lacks");
    assert.include(CreateThreadsTool.description ?? "", "not delegation");
    assert.include(CreateThreadsTool.description ?? "", "use `delegate_task`");
    assert.include(DelegateTaskTool.description ?? "", "waitTimedOut");
    assert.include(DelegateTaskTool.description ?? "", "does not cancel the child");
    assert.include(DelegateTaskTool.description ?? "", "keep the `taskId`");
    assert.include(DelegateTaskTool.description ?? "", "Each review round is a new call");
    assert.include(DelegateTaskTool.description ?? "", "never `thread_send` to `childThreadId`");
    assert.include(
      OrchestratorToolkit.tools.thread_send.description ?? "",
      "Do not use a delegated task's childThreadId to start another review round",
    );
    assert.include(
      OrchestratorToolkit.tools.task_cancel.description ?? "",
      "including later runs in its child thread",
    );
  });

  it("carries the detail Control's routing table leaves out", () => {
    const launch = ProjectToolkit.tools.thread_launch.description ?? "";
    assert.include(launch, "stacks on the base's local commits; uncommitted edits are not copied");
    assert.include(launch, "`create_threads` is the batch form");
    assert.include(ScheduleTaskTool.description ?? "", "Not for waiting inside a turn");
  });

  it("says a child stopped on the user stays there until they answer", () => {
    const status = OrchestratorToolkit.tools.task_status.description ?? "";
    assert.include(status, "`waitingOnUser`");
    assert.include(status, "until the user answers");
  });

  it("publishes the loose-end line cap and where a close's id comes from", () => {
    const property = (tool: Tool.Any, key: string) =>
      (
        Tool.getJsonSchema(tool) as {
          readonly properties?: Readonly<Record<string, { readonly description?: unknown }>>;
        }
      ).properties?.[key]?.description;
    assert.include(
      String(property(OrchestratorToolkit.tools.loose_end_add, "line")),
      "200 characters at most",
    );
    assert.include(
      String(property(OrchestratorToolkit.tools.loose_end_close, "id")),
      "loose_end_add returned",
    );
  });

  it("documents wait timeout as a parent budget, not a child failure", () => {
    const schema = Tool.getJsonSchema(DelegateTaskTool) as {
      readonly properties?: Readonly<
        Record<
          string,
          {
            readonly description?: unknown;
            readonly anyOf?: ReadonlyArray<{ readonly description?: unknown }>;
          }
        >
      >;
    };
    const mode = schema.properties?.mode;
    const timeoutMs = schema.properties?.timeoutMs;
    const modeText = [mode?.description, ...(mode?.anyOf ?? []).map((entry) => entry.description)]
      .filter((value) => typeof value === "string")
      .join(" ");
    const timeoutText = [
      timeoutMs?.description,
      ...(timeoutMs?.anyOf ?? []).map((entry) => entry.description),
    ]
      .filter((value) => typeof value === "string")
      .join(" ");
    assert.include(modeText, "Defaults to async");
    assert.include(timeoutText, "does not cancel the child");
  });

  it("publishes an actionable schedule schema and compatibility string branch", () => {
    const schema = Tool.getJsonSchema(ScheduleTaskTool) as {
      readonly type?: unknown;
      readonly properties?: Readonly<
        Record<string, { readonly description?: unknown; readonly anyOf?: ReadonlyArray<unknown> }>
      >;
    };

    assert.equal(schema.type, "object");
    // `schedule` is optional since schedule_task also updates a task by `scheduledTaskId`.
    const schedule = JSON.stringify(schema.properties?.schedule);
    assert.include(schedule, "An object, not text");
    assert.include(schedule, '"contentMediaType":"application/json"');
    assert.include(ScheduleTaskTool.description ?? "", "is an object, not text");
    assert.include(ScheduleTaskTool.description ?? "", "nextRunAt");
  });

  it("publishes thread metadata actions from an object-root schema", () => {
    const schema = Tool.getJsonSchema(ThreadUpdateTool) as {
      readonly type?: unknown;
      readonly properties?: Readonly<Record<string, unknown>>;
    };

    assert.equal(schema.type, "object");
    assert.hasAllKeys(schema.properties ?? {}, ["threadId", "action", "title", "clientRequestId"]);
    assert.include(ThreadUpdateTool.description ?? "", "Workspace and branch changes are not");
  });
});
