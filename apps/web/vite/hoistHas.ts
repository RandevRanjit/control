import type { Plugin } from "vite-plus";

/**
 * Tailwind writes `group-has-*`, `group-not-has-*` and `has-*:**:` as `.utility:is(A:has(B) *)`. With
 * `:has()` inside `:is()`, Chromium can't tell which elements an inserted node may affect, so
 * every insertion restyled the whole page: 8 to 20 ms for one line of a reply. `A:has(B) .utility`
 * matches the same elements at the same specificity, and restyles only the ones it could match.
 * It works on the built stylesheet, where nesting is already flattened; dev keeps Tailwind's form.
 */
export function hoistHasPlugin(): Plugin {
  return {
    name: "control:hoist-has",
    apply: "build",
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        for (const file of Object.values(bundle)) {
          if (file.type !== "asset" || !file.fileName.endsWith(".css")) continue;
          const css = typeof file.source === "string" ? file.source : file.source.toString();
          file.source = hoistHas(css);
        }
      },
    },
  };
}

/** Rewrites every rule's selectors in `css`; values, at-rules and other selectors stay as they are. */
export function hoistHas(css: string): string {
  let out = "";
  let start = 0;
  for (let index = 0; index < css.length; index = next(css, index)) {
    const char = css[index]!;
    if (char !== "{" && char !== "}" && char !== ";") continue;
    const text = css.slice(start, index);
    out += char === "{" && text.includes(":has(") ? hoistPrelude(text) : text;
    out += char;
    start = index + 1;
  }
  return out + css.slice(start);
}

function hoistPrelude(prelude: string): string {
  const selector = prelude.replace(/^(\s|\/\*[\s\S]*?\*\/)*/, "");
  if (selector.startsWith("@")) return prelude;
  const lead = prelude.slice(0, prelude.length - selector.length);
  return lead + splitList(selector).map(hoistSelector).join(",");
}

/** `X:is(A *) rest` to `A X rest`, for the first compound: past a combinator the two could differ. */
function hoistSelector(selector: string): string {
  const lead = /^\s*/.exec(selector)![0];
  let rest = selector.slice(lead.length);
  for (;;) {
    const group = leadingIsGroup(rest);
    if (group === null) return lead + rest;
    const compound = rest.slice(0, group.start) + rest.slice(group.end, group.compoundEnd);
    const ancestor = group.body.slice(0, -1);
    rest = `${ancestor}${compound || "*"}${rest.slice(group.compoundEnd)}`;
  }
}

/** The first compound's `:is(…:has(…) *)`, if it holds one complex selector ending in a bare `*`. */
function leadingIsGroup(selector: string) {
  let found: { readonly start: number; readonly end: number; readonly body: string } | null = null;
  let index = 0;
  while (index < selector.length && !/[\s>+~]/.test(selector[index]!)) {
    const end = next(selector, index);
    // `next` steps over a whole `(…)`, so `:is` is what stands just before it.
    if (found === null && selector[index] === "(" && selector.slice(0, index).endsWith(":is")) {
      const body = selector.slice(index + 1, end - 1).trim();
      if (body.includes(":has(") && /[\s>+~]\*$/.test(body) && splitList(body).length === 1) {
        found = { start: index - ":is".length, end, body };
      }
    }
    index = end;
  }
  return found === null ? null : { ...found, compoundEnd: index };
}

function splitList(list: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (let index = 0; index < list.length; index = next(list, index)) {
    if (list[index] !== ",") continue;
    parts.push(list.slice(start, index));
    start = index + 1;
  }
  return [...parts, list.slice(start)];
}

/** Where the token at `index` ends: an escape, a comment, a string or a bracketed run counts as one. */
function next(css: string, index: number): number {
  const char = css[index]!;
  if (char === "\\") return index + 2;
  if (char === "/" && css[index + 1] === "*") {
    const end = css.indexOf("*/", index + 2);
    return end === -1 ? css.length : end + 2;
  }
  if (char === '"' || char === "'") {
    let end = index + 1;
    while (end < css.length && css[end] !== char) end += css[end] === "\\" ? 2 : 1;
    return end + 1;
  }
  const close = char === "(" ? ")" : char === "[" ? "]" : null;
  if (close === null) return index + 1;
  let end = index + 1;
  while (end < css.length && css[end] !== close) end = next(css, end);
  return end + 1;
}
