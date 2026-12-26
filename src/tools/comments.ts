// The comment tools: list_comments, add_comment. Moved out of tools.ts by
// card 235, byte-identical.
import type { DiagramzuClient } from "../client.js";
import type { ToolRegistry } from "../registry.js";
import { scoped, withSpace, withSpaceFooter } from "../spaceScope.js";

export function register(server: ToolRegistry, client: DiagramzuClient): void {
  server.registerTool(
    "list_comments",
    {
      title: "List comments",
      annotations: { readOnlyHint: true },
      description:
        "List comments on a diagram, oldest first. Returns id, parentId (null for a top-level comment), nodeId (the pinned node, if any), author, resolved state, and a body snippet. Use nodeId to fetch only the thread pinned to one node.",
      inputSchema: {
        type: "object",
        properties: withSpace({
          diagramId: { type: "string", description: "Diagram UUID" },
          nodeId: { type: "string", description: "Only comments pinned to this node id" },
          includeResolved: { type: "boolean", description: "Include resolved threads (default true)" },
          limit: { type: "number", description: "Max items (default 500, max 500)" },
          offset: { type: "number", description: "Items to skip (default 0)" },
        }),
        required: ["diagramId"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const c = await scoped(client, args);
      const diagramId = String(args.diagramId ?? "");
      if (!diagramId) throw new Error("diagramId is required");
      const params: { nodeId?: string; includeResolved?: boolean; limit?: number; offset?: number } = {};
      if (typeof args.nodeId === "string") params.nodeId = args.nodeId;
      if (typeof args.includeResolved === "boolean") params.includeResolved = args.includeResolved;
      if (typeof args.limit === "number") params.limit = args.limit;
      if (typeof args.offset === "number") params.offset = args.offset;
      const { items, total } = await c.listComments(diagramId, params);
      const lines = items.map((c) => {
        const kind = c.parentId ? "  ↳ reply" : c.nodeId ? `  @${c.nodeId}` : "  (diagram)";
        const flag = c.resolvedAt ? " [resolved]" : "";
        const snippet = c.body ? (c.body.length > 60 ? `${c.body.slice(0, 60)}…` : c.body) : "[deleted]";
        return `${c.id}${kind}${flag}  ${c.authorName ?? c.authorId}: ${snippet}`;
      });
      const summary = `${items.length} of ${total} comment${total === 1 ? "" : "s"}`;
      return { content: [{ type: "text", text: withSpaceFooter([summary, ...lines].join("\n"), c) }] };
    },
  );

  server.registerTool(
    "add_comment",
    {
      title: "Add comment",
      annotations: { readOnlyHint: false, destructiveHint: false },
      description:
        "Post a comment on a diagram. Pass nodeId to pin it to a specific node, or parentId to reply to an existing top-level comment (threads are one level deep). The author is the API token's owner. Use this to leave structured review findings a human will see on the diagram.",
      inputSchema: {
        type: "object",
        properties: withSpace({
          diagramId: { type: "string", description: "Diagram UUID" },
          body: { type: "string", description: "Comment text (1–5000 chars)" },
          nodeId: { type: "string", description: "Pin to this node id (top-level comments only)" },
          parentId: { type: "string", description: "Reply to this top-level comment id" },
        }),
        required: ["diagramId", "body"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const c = await scoped(client, args);
      const diagramId = String(args.diagramId ?? "");
      const text = String(args.body ?? "");
      if (!diagramId || !text) throw new Error("diagramId and body are required");
      const payload: { body: string; nodeId?: string; parentId?: string } = { body: text };
      if (typeof args.nodeId === "string") payload.nodeId = args.nodeId;
      if (typeof args.parentId === "string") payload.parentId = args.parentId;
      const { comment } = await c.addComment(diagramId, payload);
      return {
        content: [{
          type: "text",
          text: withSpaceFooter(`Added: ${comment.id}\nOpen (space members only): ${c.diagramUrl(diagramId)}`, c),
        }],
      };
    },
  );
}
