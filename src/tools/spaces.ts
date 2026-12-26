// The Space tool. Moved out of tools.ts by card 235; the registration and its
// handler are byte-identical, and tools.ts still calls this first.
import type { DiagramzuClient } from "../client.js";
import type { ToolRegistry } from "../registry.js";
import { describeSpaces } from "../spaceResolver.js";

export function register(server: ToolRegistry, client: DiagramzuClient): void {
  server.registerTool(
    "list_spaces",
    {
      title: "List workspaces",
      annotations: { readOnlyHint: true },
      description:
        "List every workspace this connection can act in. Returns each workspace's id, slug, name, your role, " +
        "and which one is the default (the workspace used when a tool is called without `space`). " +
        "Call this FIRST when the user mentions a workspace by name, or when you are not sure which workspace " +
        "the work belongs in — then pass the id as `space` on the tool you actually want. " +
        "A connection scoped to a single workspace returns just that one.",
      // No `space` property: this is the tool that spans workspaces, so there
      // is nothing for it to be scoped to.
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    async () => {
      const spaces = await client.listSpaces();
      // An empty list cannot happen through go-api (zero reachable workspaces
      // is a 401, so the request never reaches a tool), but a hand-rolled host
      // could produce one and "(none)" beats an empty response.
      const body = describeSpaces(spaces);
      const scopeLine =
        client.scope === "account"
          ? "This connection is scoped to ALL your workspaces, so `space` may name any of the above."
          : "This connection is scoped to ONE workspace. `space` can only name that workspace.";
      const defaultLine = client.defaultReachable
        ? ""
        : "\nNOTE: the default workspace is no longer reachable — pass `space` on every call.";
      return {
        content: [{ type: "text", text: `${body}\n\n${scopeLine}${defaultLine}` }],
      };
    },
  );
}
