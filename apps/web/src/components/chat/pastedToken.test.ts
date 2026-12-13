import { describe, expect, it } from "vite-plus/test";

import { guessPastedToken } from "./pastedToken";

describe("guessPastedToken", () => {
  it("recognises the tokens agents use, with where they go", () => {
    expect(guessPastedToken(" ghp_abcdefghijklmnopqrstuvwxyz0123456789 \n")).toEqual({
      name: "github",
      hosts: "api.github.com, github.com",
      envVar: "GH_TOKEN",
    });
    expect(guessPastedToken("github_pat_11ABCDEFG0123456789_abcdefghijklmnop")?.name).toBe(
      "github",
    );
    expect(guessPastedToken("hf_abcdefghijklmnopqrstuvwxyzABCD")?.envVar).toBe("HF_TOKEN");
    expect(guessPastedToken("sk-proj-abcdefghijklmnopqrstuvwxyz012345")?.name).toBe("openai");
  });

  it("leaves ordinary text, and text around a token, alone", () => {
    expect(guessPastedToken("ghp_ is GitHub's prefix")).toBeNull();
    expect(guessPastedToken("my token is ghp_abcdefghijklmnopqrstuvwxyz0123456789")).toBeNull();
    expect(guessPastedToken("hf_short")).toBeNull();
  });
});
