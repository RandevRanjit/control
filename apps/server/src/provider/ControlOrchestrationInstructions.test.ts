import { assert, describe, it } from "@effect/vitest";

import {
  CONTROL_ORCHESTRATION_INSTRUCTIONS,
  controlAcpPromptWithInstructions,
  controlOrchestrationPromptForFirstRun,
  controlOrchestrationSystemPrompt,
} from "./ControlOrchestrationInstructions.ts";
import { AttachmentToolkit } from "../mcp/toolkits/attachment/tools.ts";
import { DeviceToolkit } from "../mcp/toolkits/device/tools.ts";
import { EnvironmentToolkit } from "../mcp/toolkits/environment/tools.ts";
import { HtmlToolkit } from "../mcp/toolkits/html/tools.ts";
import { LocalModelsToolkit } from "../mcp/toolkits/localModels/tools.ts";
import { OrchestratorToolkit } from "../mcp/toolkits/orchestrator/tools.ts";
import { PreviewToolkit } from "../mcp/toolkits/preview/tools.ts";
import { PreviewControlsToolkit } from "../mcp/toolkits/previewControls/tools.ts";
import { ProjectToolkit } from "../mcp/toolkits/project/tools.ts";
import { PullRequestsToolkit } from "../mcp/toolkits/pullRequests/tools.ts";
import { ThreadToolkit } from "../mcp/toolkits/thread/tools.ts";
import { WorktreeToolkit } from "../mcp/toolkits/worktree/tools.ts";

describe("Control orchestration provider instructions", () => {
  it("names one tool for each job an agent brings to Control", () => {
    for (const tool of [
      "`loose_end_add`",
      "`loose_end_close`",
      "`output_add`",
      "`html_render`",
      "`preview_status`",
      "`delegate_task`",
      "`thread_launch`",
      "`thread_send`",
      "`schedule_task`",
      "`link_pull_request`",
      "`watch_pull_request`",
      "`request_secret`",
      "`secret_list`",
      "`local_model_run`",
    ]) {
      assert.include(CONTROL_ORCHESTRATION_INSTRUCTIONS, tool);
    }
    assert.include(CONTROL_ORCHESTRATION_INSTRUCTIONS, "control-thread://v1/<threadId>");
  });

  it("sends web pages to Control's browser and subagents to the native tool", () => {
    assert.include(CONTROL_ORCHESTRATION_INSTRUCTIONS, "Web pages: Control's browser, `preview_*`");
    assert.include(CONTROL_ORCHESTRATION_INSTRUCTIONS, "Subagent: your own Agent tool");
    assert.include(CONTROL_ORCHESTRATION_INSTRUCTIONS, "only when the user asks");
    assert.notInclude(CONTROL_ORCHESTRATION_INSTRUCTIONS, "another provider");
  });

  it("names only tools the server registers", () => {
    const registered = new Set(
      [
        OrchestratorToolkit,
        PreviewToolkit,
        PreviewControlsToolkit,
        WorktreeToolkit,
        ThreadToolkit,
        AttachmentToolkit,
        ProjectToolkit,
        EnvironmentToolkit,
        DeviceToolkit,
        PullRequestsToolkit,
        HtmlToolkit,
        LocalModelsToolkit,
      ].flatMap((toolkit) => Object.values(toolkit.tools).map((tool) => tool.name)),
    );
    const named = [...CONTROL_ORCHESTRATION_INSTRUCTIONS.matchAll(/`([a-z]+(?:_[a-z]+)+)(_\*)?`/g)];
    assert.isAbove(named.length, 12);
    for (const [, name = "", family] of named) {
      const known =
        family === undefined
          ? registered.has(name)
          : [...registered].some((tool) => tool.startsWith(`${name}_`));
      assert.isTrue(known, `${name}${family ?? ""} is not a Control tool`);
    }
  });

  it("stays a routing table: at most 2,000 characters, the detail left to tool descriptions", () => {
    assert.isAtMost(CONTROL_ORCHESTRATION_INSTRUCTIONS.length, 2_000);
    assert.notInclude(CONTROL_ORCHESTRATION_INSTRUCTIONS, "Workspaces for new threads");
    assert.notInclude(CONTROL_ORCHESTRATION_INSTRUCTIONS, "structured object, never as JSON text");
    // `gh pr create` links its own PR (PullRequestSyncReactor), so no rule to link every PR.
    assert.notInclude(CONTROL_ORCHESTRATION_INSTRUCTIONS, "do not link for you");
    assert.include(CONTROL_ORCHESTRATION_INSTRUCTIONS, "`gh pr create` links its PR");
  });

  it("injects prompt fallback only for an MCP-enabled first run", () => {
    const prompt = "Inspect the repository.";
    const injected = controlOrchestrationPromptForFirstRun({
      prompt,
      runOrdinal: 1,
      hasControlMcp: true,
    });

    assert.include(injected, "<control_orchestration_instructions>");
    assert.include(injected, `<user_request>\n${prompt}\n</user_request>`);
    assert.equal(
      controlOrchestrationPromptForFirstRun({ prompt, runOrdinal: 2, hasControlMcp: true }),
      prompt,
    );
    assert.equal(
      controlOrchestrationPromptForFirstRun({ prompt, runOrdinal: 1, hasControlMcp: false }),
      prompt,
    );
  });

  it("only exposes the system prompt when the Control MCP server is attached", () => {
    assert.equal(controlOrchestrationSystemPrompt(false), undefined);
    assert.equal(controlOrchestrationSystemPrompt(true), CONTROL_ORCHESTRATION_INSTRUCTIONS);
  });

  it("gives ACP sessions provider-neutral mode, browser, and orchestration guidance", () => {
    const injected = controlAcpPromptWithInstructions({
      prompt: "Inspect the repository.",
      state: { interactionMode: "default", hasControlMcp: true },
    });

    assert.include(injected, "Control interaction mode: Default");
    assert.include(injected, "Control browser");
    assert.include(injected, "Control's tools by job");
    assert.include(injected, "<user_request>\nInspect the repository.\n</user_request>");
  });

  it("reinjects ACP guidance only when mode or tool availability changes", () => {
    const prompt = "Continue.";
    const defaultState = { interactionMode: "default", hasControlMcp: true } as const;

    assert.equal(
      controlAcpPromptWithInstructions({
        prompt,
        state: defaultState,
        previousState: defaultState,
      }),
      prompt,
    );
    assert.include(
      controlAcpPromptWithInstructions({
        prompt,
        state: { ...defaultState, interactionMode: "plan" },
        previousState: defaultState,
      }),
      "Control interaction mode: Plan",
    );
    const withoutMcp = controlAcpPromptWithInstructions({
      prompt,
      state: { interactionMode: "default", hasControlMcp: false },
    });
    assert.include(withoutMcp, "Control interaction mode: Default");
    assert.notInclude(withoutMcp, "Control browser");
    assert.notInclude(withoutMcp, "Control's tools by job");
  });
});
