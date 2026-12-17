import type { ProviderInteractionMode } from "@control/contracts";

/**
 * Control's routing table: which Control tool does which job. The MCP server sends it as its
 * instructions (`McpHttpServer.layerMcpTransport`), so every agent holding Control's tools reads
 * it, subagents included; a system prompt reaches the main session only. One line per job. How a
 * tool works belongs in that tool's description, not here.
 */
export const CONTROL_ORCHESTRATION_INSTRUCTIONS = `Control's tools by job. Ordinary coding needs none. \`loose_end_*\` and \`output_add\` are loaded; get any other with one ToolSearch \`select:\` listing every tool the job needs. Each description has the details.

- Left for the user (only they can do it, or you end the turn waiting on their answer): \`loose_end_add\`; \`loose_end_close\` once you see it done. Not your own todo list.
- Made for the user to read or look at, not code (figure, PDF, report, build): \`output_add\`, and leave it out of your reply. A chart, table or mockup that says more than prose: \`html_preview\`, then \`html_render\`.
- Web pages: Control's browser, \`preview_*\`. The user watches it and signs in there. \`preview_status\`, then \`preview_open\`. Another browser only if the user asks or two preview calls fail on one step.
- Subagent: your own Agent tool. \`delegate_task\` only for a model Agent lacks, or a child that must be its own thread (own worktree, outlives your session, the user can open it).
- New top-level thread, only when the user asks: \`thread_launch\`. Message a thread: \`thread_send\`. Link one: \`[title](control-thread://v1/<threadId>)\`.
- Work on a clock, an interval or a webhook, with no turn active: \`schedule_task\`.
- Pull requests: \`gh pr create\` links its PR; link any other you work on with \`link_pull_request\`. Asked to watch one: \`watch_pull_request\`, then end your turn.
- Secrets: \`request_secret\`, never in chat. Vault tokens are in your env: \`secret_list\`.
- Private files that must not reach you: \`local_model_run\`.
- \`open\`, \`screencapture\` and computer use take the user's screen, and may wait for their approval, however long. Prefer the browser or a tool that works in the background.`;

const CONTROL_BROWSER_TOOL_INSTRUCTIONS = `

## Control browser

When browser work was asked, \`preview_*\` is the browser you share with the user: \`preview_status\` first, then \`preview_open\` if no tab can be automated. Prefer snapshot locators over coordinates. Switch browsers only if the tools are absent or \`preview_open\` says unsupported, the user asks, or two preview calls fail on one step. Then quote the error and switch.
`;

const CONTROL_ACP_DEFAULT_MODE_INSTRUCTIONS = `## Control interaction mode: Default

Prefer making reasonable assumptions and carrying out the user's request. Ask a concise question only when a missing user decision would materially change the result. Treat this mode as active until Control supplies a different interaction-mode instruction.`;

const CONTROL_ACP_PLAN_MODE_INSTRUCTIONS = `## Control interaction mode: Plan

Investigate with read-only actions and do not edit files or otherwise execute the implementation. Resolve discoverable facts before asking questions. When the requirements are decision complete, return a concrete implementation plan and do not start implementing it. Treat this mode as active until Control supplies a different interaction-mode instruction.`;

export interface ControlAcpInstructionState {
  readonly interactionMode: ProviderInteractionMode;
  readonly hasControlMcp: boolean;
}

/**
 * ACP has no system/developer prompt field, so send Control-owned context in the
 * first user prompt and whenever the available tools or interaction mode change.
 */
export function controlAcpPromptWithInstructions(input: {
  readonly prompt: string;
  readonly state: ControlAcpInstructionState;
  readonly previousState?: ControlAcpInstructionState;
}): string {
  // Native slash commands must remain at the start of the prompt.
  if (input.prompt.trimStart().startsWith("/")) return input.prompt;
  if (
    input.previousState?.interactionMode === input.state.interactionMode &&
    input.previousState.hasControlMcp === input.state.hasControlMcp
  ) {
    return input.prompt;
  }
  const instructions = [
    input.state.interactionMode === "plan"
      ? CONTROL_ACP_PLAN_MODE_INSTRUCTIONS
      : CONTROL_ACP_DEFAULT_MODE_INSTRUCTIONS,
    ...(input.state.hasControlMcp
      ? [CONTROL_BROWSER_TOOL_INSTRUCTIONS.trim(), CONTROL_ORCHESTRATION_INSTRUCTIONS.trim()]
      : []),
  ];
  return `<control_instructions>\n${instructions.join("\n\n")}\n</control_instructions>\n\n<user_request>\n${input.prompt}\n</user_request>`;
}

/**
 * Providers without a system/developer-instruction channel receive this
 * context in the first prompt. Keep the wrapper explicit so it cannot be
 * mistaken for text authored by the user.
 */
function prependControlOrchestrationInstructions(prompt: string): string {
  return `<control_orchestration_instructions>${CONTROL_ORCHESTRATION_INSTRUCTIONS.trim()}</control_orchestration_instructions>\n\n<user_request>\n${prompt}\n</user_request>`;
}

export function controlOrchestrationPromptForFirstRun(input: {
  readonly prompt: string;
  readonly runOrdinal: number;
  readonly hasControlMcp: boolean;
}): string {
  return input.runOrdinal === 1 && input.hasControlMcp
    ? prependControlOrchestrationInstructions(input.prompt)
    : input.prompt;
}

export function controlOrchestrationSystemPrompt(hasControlMcp: boolean): string | undefined {
  return hasControlMcp ? CONTROL_ORCHESTRATION_INSTRUCTIONS : undefined;
}
