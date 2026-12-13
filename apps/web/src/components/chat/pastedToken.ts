/** Token prefixes worth catching on paste, and where each kind is used. */
const KINDS = [
  {
    pattern: /^(gh[pousr]_|github_pat_)/,
    name: "github",
    hosts: "api.github.com, github.com",
    envVar: "GH_TOKEN",
  },
  { pattern: /^hf_/, name: "huggingface", hosts: "huggingface.co", envVar: "HF_TOKEN" },
  { pattern: /^sk-(?!ant-)/, name: "openai", hosts: "api.openai.com", envVar: "OPENAI_API_KEY" },
  { pattern: /^xox[abposr]-/, name: "slack", hosts: "slack.com", envVar: "SLACK_TOKEN" },
] as const;

/**
 * The vault entry a pasted token most likely belongs to, so the composer can offer to keep it
 * there instead of in the chat. Null for anything that isn't a lone token.
 */
export function guessPastedToken(
  text: string,
): { readonly name: string; readonly hosts: string; readonly envVar: string } | null {
  const token = text.trim();
  if (token.length < 20 || /\s/.test(token)) return null;
  const kind = KINDS.find((candidate) => candidate.pattern.test(token));
  return kind === undefined ? null : { name: kind.name, hosts: kind.hosts, envVar: kind.envVar };
}
