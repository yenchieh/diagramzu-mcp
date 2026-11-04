// Actor attribution (card 84), moved out of tools.ts by card 235 unchanged.
//
// Its own file, which the card did not name, because its two helpers are the
// only ones the split could not place: `agentTokenLine` is read by
// tools/diagrams.ts, `agentTokenName` by tools/versions.ts, tools/pages.ts AND
// by pageFailures.ts's `pageActorLine`. Any of the three named modules would
// have had the other two importing attribution from a file about something
// else.
import type { Actor } from "./client.js";

// ── actor attribution (card 84) ───────────────────────────────────────────────
// The API returns an `actor` object per write ({kind, userId, tokenName}); an
// agent write carries a non-empty tokenName. Both helpers are defensive on
// purpose: this package is published to npm and can be pointed at a go-api
// older than card 84, which omits the field entirely. No actor, or a `user`
// actor, formats exactly as it did before the card.

/** The one extra `get_diagram` line, or null when the last write was a human's. */
export function agentTokenLine(actor: Actor | undefined): string | null {
  const name = agentTokenName(actor);
  return name ? `Last updated by agent token \`${name}\`` : null;
}

/** The token name when `actor` is an agent, else null. */
export function agentTokenName(actor: Actor | undefined): string | null {
  if (!actor || actor.kind !== "agent") return null;
  const name = actor.tokenName;
  return name ? name : null;
}
