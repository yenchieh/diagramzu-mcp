// The MCP tool surface: one call per resource, IN REGISTRATION ORDER.
//
// Card 235 split the 1,763-line original into ./tools/*.ts (the 19 tools, six
// modules) plus ./spaceScope.ts, ./refusals.ts, ./pageFailures.ts, ./actor.ts
// and ./registry.ts (the helpers they share). Nothing was renamed, reworded or
// re-shaped: the surface dump through a fake registry — every name,
// description, inputSchema and the server card — is byte-identical to the one
// taken on base e7ba61f2 (.conductor/evidence-235/).
//
// THE ORDER OF THE SIX CALLS BELOW IS LOAD-BEARING. `tools/list` returns the
// tools in registration order and every MCP client shows them that way, so
// moving one line here is a user-visible change, not a tidy-up.
import type { DiagramzuClient } from "./client.js";
import type { ToolRegistry } from "./registry.js";
import { register as registerComments } from "./tools/comments.js";
import { register as registerDecks } from "./tools/decks.js";
import { register as registerDiagrams } from "./tools/diagrams.js";
import { register as registerPages } from "./tools/pages.js";
import { register as registerSpaces } from "./tools/spaces.js";
import { register as registerVersions } from "./tools/versions.js";

export function registerTools(server: ToolRegistry, client: DiagramzuClient): void {
  registerSpaces(server, client);
  registerDiagrams(server, client);
  registerVersions(server, client);
  registerComments(server, client);
  registerDecks(server, client);
  registerPages(server, client);
}
