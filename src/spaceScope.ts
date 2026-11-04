// Space scoping for every tool: the `space` argument, the client a call acts
// through, and the footer that says where it acted. Moved out of tools.ts by
// card 235 — unchanged, and still the single definition all 19 tools share.
import type { DiagramzuClient } from "./client.js";
import { resolveSpace } from "./spaceResolver.js";

// ── card 160: the per-call `space` argument ──────────────────────────────────

/**
 * The `space` property, identical on every Space-scoped tool.
 *
 * ONE constant rather than fourteen copies: an agent reads these descriptions
 * once and acts on them for a whole session, so a tool whose wording had
 * drifted would be a tool whose rules it believes are different.
 *
 * NO NUMBERS in this text, deliberately — apps/web/tests/unit/
 * mcpStatedLimits.test.ts (card 127) requires every number stated in a schema
 * description to be accounted for against a Go constant, and there is no cap
 * here to account for.
 */
const SPACE_ARG = {
  type: "string",
  description:
    "Which workspace to act in: its id, its slug, or its exact name (case-insensitive). " +
    "Omit to use this token's default workspace. Call list_spaces to see what this token can reach. " +
    "A name that matches more than one workspace is refused — pass the id or slug instead.",
};

/** Adds the optional `space` property to a tool's property map. */
export function withSpace(props: Record<string, unknown>): Record<string, unknown> {
  return { ...props, space: SPACE_ARG };
}

/**
 * Pick the client a handler should use, from its `space` argument.
 *
 * CALL BUDGET (card 160). `whoami` is the ONE go-api call mcp-svc makes per
 * request, and it already carries the default workspace, its name and the
 * token's scope — so a call that OMITS `space` costs nothing extra here. Only
 * a call that actually names a workspace pays for `/api/token/spaces`, at most
 * once, and the result is never cached beyond that call: membership is live,
 * and a cached listing keeps offering a workspace the holder was removed from.
 *
 * A failure to resolve THROWS. Unlike a flaky share lookup (card 136, which
 * fails open because the question was incidental), an unresolvable `space`
 * means we do not know where the agent wanted to act — and guessing is how a
 * write lands in someone else's workspace.
 */
export async function scoped(
  client: DiagramzuClient,
  args: Record<string, unknown>,
): Promise<DiagramzuClient> {
  // Trimmed BEFORE the omitted check so "" and "   " read the same way. The
  // untrimmed version sent whitespace to the resolver, which paid for a
  // /api/token/spaces call to produce an error — same verdict, one wasted
  // round trip, and two spellings of "nothing".
  const raw = typeof args.space === "string" ? args.space.trim() : args.space;

  // THE D3 CELL: an account-scoped token whose DEFAULT workspace it has lost,
  // while others are still reachable. go-api deliberately keeps whoami at 200
  // there so the token stays usable — but a call that lands on the default has
  // nowhere to go, and saying so beats a bare 401 from the API.
  //
  // THIS CHECK COVERS BOTH WAYS OF LANDING ON THE DEFAULT: omitting `space`,
  // and naming the default's id EXPLICITLY. The short-circuit below must not
  // return the client before anything has looked at reachability — otherwise an
  // agent that spells out the id, which is exactly what SERVER_INSTRUCTIONS
  // step 6 asks of it, gets a bare 401 while an agent that omits the argument
  // gets the message. Same dead token, same remedy, two different experiences
  // depending on how explicit the agent was.
  //
  // `=== false`, not `!`: the flag is an EXCEPTION marker. A client that does
  // not carry it at all (an older go-api, or an in-process host that builds
  // its own) has told us nothing, and "nothing" must read as the ordinary
  // case — otherwise every such caller is refused on every call.
  const landsOnDefault =
    raw === undefined || raw === null || raw === "" || raw === client.spaceId;
  if (landsOnDefault && client.defaultReachable === false) {
    throw new Error(
      "This token's default workspace is no longer reachable (you may have been removed from it, " +
        "or it was deleted). Call list_spaces and pass `space` explicitly.",
    );
  }
  // CARD 161: the stdio server now starts even when its startup token check
  // failed, possibly with no default at all. Without this, the call below
  // would request `/api/spaces//…` and surface a bare 404.
  if (landsOnDefault && client.spaceId === "") {
    throw new Error(
      "This connection has no default workspace: the token check at startup failed (see the server log). " +
        "Fix DIAGRAMZU_BASE_URL / DIAGRAMZU_API_TOKEN and restart, set DIAGRAMZU_SPACE_ID, " +
        "or call list_spaces and pass `space` explicitly.",
    );
  }

  if (raw === undefined || raw === null || raw === "") {
    return client;
  }
  if (typeof raw !== "string") {
    throw new Error("`space` must be a string: a workspace id, slug, or exact name.");
  }
  // An agent that passes `space` on EVERY call (the behaviour
  // SERVER_INSTRUCTIONS step 6 asks for when several workspaces are reachable)
  // would otherwise pay for a /api/token/spaces round trip per tool call even
  // when it names the workspace we are already pointed at. Short-circuit that.
  //
  // THE ID ONLY, never the slug or the name. An id is unique by construction;
  // a NAME is not — two workspaces may both be called "Design", and skipping
  // the listing would resolve the ambiguous one silently instead of refusing
  // it, which is the single failure this resolver exists to prevent. The slug
  // is unique too, but the client is not told its own slug by whoami, so
  // there is nothing here to compare against.
  if (raw === client.spaceId) return client; // reachability settled above
  const spaces = await client.listSpaces();
  const res = resolveSpace(raw, spaces);
  if (!res.ok) throw new Error(res.error);
  return client.inSpace(res.space);
}

/**
 * Append the acting workspace to a tool result.
 *
 * Named `withSpaceFooter`, not `inSpace`. `client.inSpace(space)`
 * RETURNS A CLIENT pointed at another workspace; this formats a string. Two
 * things called `inSpace` in one file, one of them changing where a write
 * lands, is a confusion worth a longer name.
 *
 * Every result says where it happened, because with an account-scoped token
 * the answer is no longer a constant the agent can assume — and "Created: …"
 * with no workspace named is how a diagram ends up somewhere nobody looks.
 */
export function withSpaceFooter(text: string, c: DiagramzuClient): string {
  return `${text}\n\n(in space ${c.spaceLabel})`;
}
