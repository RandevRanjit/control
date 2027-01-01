import { describe, expect, it } from "vite-plus/test";

import { hoistHas } from "../vite/hoistHas";

describe("hoistHas", () => {
  it.each([
    [
      "a group's :has",
      String.raw`.group-has-\[x\]\/row\:p-0:is(:where(.group\/row):has([data-x="a) b"]) *){padding:0}`,
      String.raw`:where(.group\/row):has([data-x="a) b"]) .group-has-\[x\]\/row\:p-0{padding:0}`,
    ],
    [
      "what follows it in the same compound, and after",
      ".u:is(.g:not(:has(>i)) *):hover::before,.v>b{top:0}",
      ".g:not(:has(>i)) .u:hover::before,.v>b{top:0}",
    ],
    ["a child", ":is(.u:has(+a,+b)>*)[data-slot=x]{top:0}", ".u:has(+a,+b)>[data-slot=x]{top:0}"],
    [
      "one inside another",
      ":is(.u:is(.g:has(i) *) *)[data-y]{top:0}",
      ".g:has(i) .u [data-y]{top:0}",
    ],
    [
      "a rule in a media query",
      "@media (width>=40rem){.u:is(.g:has(i) *){top:0}}",
      "@media (width>=40rem){.g:has(i) .u{top:0}}",
    ],
  ])("moves out %s", (_, css, expected) => {
    expect(hoistHas(css)).toBe(expected);
  });

  it.each([
    // The two ancestors could stand in either order.
    "main .u:is(.g:has(i) *){top:0}",
    // Two selectors in one :is() share the higher one's specificity.
    ".u:is(.g:has(i) *,#h *){top:0}",
    ".u:is(.g:has(i)){top:0}",
    ".u:is(.g *){top:0}",
    "@supports selector(:is(:has(i) *)){.u{top:0}}",
    '.u::after{content:":is(.g:has(i) *){";background:url(data:image/svg+xml;x:has(i))}',
    "/* .u:is(.g:has(i) *) { */ .v:has(i){top:0}",
  ])("leaves %s", (css) => {
    expect(hoistHas(css)).toBe(css);
  });
});
