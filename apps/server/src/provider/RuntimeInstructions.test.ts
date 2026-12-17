import { describe, expect, it } from "vite-plus/test";
import { buildRuntimeInstructions } from "./RuntimeInstructions.ts";

describe("buildRuntimeInstructions", () => {
  it("leaves pull requests to Control's routing table, which only sessions with its tools read", () => {
    const instructions = buildRuntimeInstructions({ harness: "Claude Code" });
    expect(instructions).not.toContain("pull_request_linking");
    expect(instructions).not.toContain("link_pull_request");
  });

  it("tells the agent to let a background command print as it runs", () => {
    const instructions = buildRuntimeInstructions({ harness: "Claude Code" });
    expect(instructions).toContain("The user follows a background command through Show");
    expect(instructions).toContain("no `grep` without `--line-buffered`");
    expect(instructions.endsWith("</runtime_info>")).toBe(true);
  });

  it("costs every thread about a third of its former 1.6 KB", () => {
    expect(
      new TextEncoder().encode(buildRuntimeInstructions({ harness: "Claude Code" })).length,
    ).toBeLessThan(600);
  });

  it("tells the agent audio embeds like images and video", () => {
    expect(buildRuntimeInstructions({ harness: "Claude Code" })).toContain(
      "Embed images, video and audio as ![](absolute path).",
    );
  });

  it("asks for file paths the chat can open", () => {
    expect(buildRuntimeInstructions({ harness: "Claude Code" })).toContain(
      "write each file's absolute path, or its full path from your working folder",
    );
  });

  it("keeps known model and effort metadata on one line", () => {
    expect(
      buildRuntimeInstructions({
        harness: "Codex",
        model: "  custom\nmodel  ",
        reasoningEffort: " high\n",
      }),
    ).toContain("through the Codex harness, as custom model with high reasoning effort.");
  });

  it("names the model by display name and slug when they differ", () => {
    expect(
      buildRuntimeInstructions({ harness: "Codex", model: "gpt-5.4", modelName: "GPT-5.4" }),
    ).toContain("through the Codex harness, as GPT-5.4 (model slug: gpt-5.4).");
    expect(
      buildRuntimeInstructions({ harness: "Codex", model: "my-model", modelName: "my-model" }),
    ).toContain("through the Codex harness, as my-model.");
  });

  it.each([undefined, "", "auto", "default"])("omits unresolved model %s", (model) => {
    const instructions = buildRuntimeInstructions({ harness: "Cursor", model });
    expect(instructions).toContain("through the Cursor harness.");
    expect(instructions).not.toContain("reasoning effort");
  });
});
