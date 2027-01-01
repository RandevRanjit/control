// @vitest-environment jsdom

import { expect, it } from "vite-plus/test";

import { lastTextLine } from "./MessagesTimeline.logic";

const lineOf = (html: string) => {
  const markdown = document.createElement("div");
  markdown.innerHTML = html;
  const line = lastTextLine(markdown);
  return line === null ? null : `${line.tagName} ${line.textContent}`;
};

it.each([
  ["a paragraph", "<p>one</p><p>two <code>x</code></p>", "P two x"],
  ["a heading", "<p>one</p><h2>two</h2>", "H2 two"],
  ["a tight list's last item", "<ul><li>one</li><li>two <b>x</b></li></ul>", "LI two x"],
  ["a loose list's last paragraph", "<ol><li><p>one</p><p>two</p></li></ol>", "P two"],
  ["a list inside a list", "<ul><li>one<ul><li>two</li></ul></li></ul>", "LI two"],
  ["a quote", "<blockquote><p>one</p></blockquote>", "P one"],
])("the dot sits at the end of %s", (_, html, line) => {
  expect(lineOf(html)).toBe(line);
});

it.each([
  ["a code block", "<p>one</p><pre>code</pre>"],
  ["a code block in a list", "<ul><li>one<pre>code</pre></li></ul>"],
  ["a table", "<p>one</p><table></table>"],
  ["nothing yet", ""],
])("no dot after %s", (_, html) => {
  expect(lineOf(html)).toBeNull();
});
