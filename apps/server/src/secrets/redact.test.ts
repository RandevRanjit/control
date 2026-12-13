import { assert, it } from "@effect/vitest";

import { makeRedactor } from "./redact.ts";

const TOKEN = "ghp_realValue1234567890";

it("blanks a vault value as typed, URL-encoded and base64, anywhere in a tool's output", () => {
  const redact = makeRedactor([{ name: "github", value: TOKEN }]);
  const output = {
    stdout: `token=${TOKEN}\n`,
    nested: [{ text: `Basic ${Buffer.from(TOKEN).toString("base64")}` }],
    url: `https://x/?t=${encodeURIComponent(`${TOKEN}/`).slice(0, -3)}`,
    count: 3,
  };
  assert.deepEqual(redact(output), {
    changed: true,
    value: {
      stdout: "token=‹secret:github›\n",
      nested: [{ text: "Basic ‹secret:github›" }],
      url: "https://x/?t=‹secret:github›",
      count: 3,
    },
  });
});

it("leaves output without a vault value as it was", () => {
  const redact = makeRedactor([{ name: "github", value: TOKEN }]);
  const output = { stdout: "nothing to see" };
  assert.deepEqual(redact(output), { changed: false, value: output });
});

it("ignores values too short to tell apart from ordinary text", () => {
  const redact = makeRedactor([{ name: "pin", value: "1234" }]);
  assert.isFalse(redact("call 1234").changed);
});
