// The create-path refusals: a 402 diagram cap or a 429 turned into a sentence
// an agent can act on. Moved out of tools.ts by card 235, unchanged.
// `create_diagram` is the only caller; it is a module rather than a private
// helper of tools/diagrams.ts because the page tools have their own mapper
// (pageFailures.ts) and the two belong at the same level to stay comparable.
// The client normalizes a non-2xx to `diagramzu API <status>: <body>`, and the
// 402 body emitted by go-api's CreateDiagram (services/go-api/internal/handlers/
// diagrams_write.go) carries the stable `diagram_limit` token + a `plan` field —
// so a substring match turns the diagram-cap 402 into an agent-legible refusal.
const DIAGRAM_LIMIT_ERROR = "diagram_limit";
const RATE_LIMIT_ERROR = "API 429";
// createRefusal turns the two create-path guards (Task 41) into agent-legible
// refusals, matched by substring on the normalized error string
// `diagramzu API <status>: <body>` produced by the client:
//   - 429                            → transient rate limit, retry
//   - 402 diagram_limit, plan:"pro"  → fair-use ceiling, no upgrade (already Pro)
//   - 402 diagram_limit, plan:"free" → upgrade CTA
// Returns null for anything else so the caller rethrows.
export function createRefusal(err: unknown, upgradeUrl: string): string | null {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes(RATE_LIMIT_ERROR)) {
    return (
      `This workspace is creating diagrams faster than allowed (a brief rate limit ` +
      `that protects shared rendering). Wait a few seconds and try again.`
    );
  }
  if (msg.includes(DIAGRAM_LIMIT_ERROR)) {
    if (msg.includes('"plan":"pro"')) {
      return (
        `This workspace has reached its fair-use ceiling of 10,000 diagrams. Existing ` +
        `diagrams are unaffected. Delete some you no longer need, or contact support if ` +
        `your team genuinely needs a higher ceiling, then try again.`
      );
    }
    return (
      `This workspace has reached its 50-diagram limit on the Free plan. Existing diagrams ` +
      `are unaffected. The space owner can lift the limit by upgrading at ${upgradeUrl}, ` +
      `then try again.`
    );
  }
  return null;
}
