/**
 * The backstop behind stand-ins: blanks any vault value that still reaches a tool's output, for
 * example from a file an agent read, before the model or the chat sees it.
 *
 * @module redact
 */

/** Shorter values would blank ordinary text; tokens are far longer. */
const MIN_LENGTH = 8;

/** The forms a value takes in text: as typed, URL-encoded and base64. */
const formsOf = (value: string) => [
  ...new Set([value, encodeURIComponent(value), Buffer.from(value).toString("base64")]),
];

/** Returns a function that blanks these secrets in any JSON-like value, saying whether it did. */
export const makeRedactor = (
  secrets: ReadonlyArray<{ readonly name: string; readonly value: string }>,
) => {
  const forms = secrets
    .filter((secret) => secret.value.length >= MIN_LENGTH)
    .flatMap((secret) =>
      formsOf(secret.value).map((form) => [form, `‹secret:${secret.name}›`] as const),
    );
  return <A>(value: A): { readonly changed: boolean; readonly value: A } => {
    let changed = false;
    const walk = (node: unknown): unknown => {
      if (typeof node === "string") {
        let text = node;
        for (const [form, label] of forms) {
          if (text.includes(form)) {
            text = text.replaceAll(form, label);
            changed = true;
          }
        }
        return text;
      }
      if (Array.isArray(node)) return node.map(walk);
      if (node !== null && typeof node === "object") {
        return Object.fromEntries(Object.entries(node).map(([key, child]) => [key, walk(child)]));
      }
      return node;
    };
    const redacted = forms.length === 0 ? value : (walk(value) as A);
    return { changed, value: changed ? redacted : value };
  };
};
