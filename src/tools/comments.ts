// The comment tools: list_comments, add_comment.
import type { DiagramzuClient } from "../client.js";
import type { ToolRegistry } from "../registry.js";
import { scoped, withSpace, withSpaceFooter } from "../spaceScope.js";

// Claude Code takes 25,000 tokens from one tool result, and a Chinese character
// can cost more than one. One comment is at most 5,000 characters.
const MAX_LIST_CHARS = 15_000;

export function register(server: ToolRegistry, client: DiagramzuClient): void {
  server.registerTool(
    "list_comments",
    {
      title: "List comments",
      annotations: { readOnlyHint: true },
      description:
        "List the comments on a diagram with their full text, oldest first. Each one shows its id, the node it is pinned to or the comment it replies to, its author, and whether it is resolved. A long discussion comes in parts: the answer then ends with the offset to continue from. Use nodeId to fetch only the thread pinned to one node.",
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
      if (args.offset != null) {
        const offset = Number(args.offset);
        if (!Number.isInteger(offset) || offset < 0) throw new Error("offset must be a whole number");
        params.offset = offset;
      }
      const { items, total } = await c.listComments(diagramId, params);
      const lines: string[] = [];
      let size = 0;
      for (const item of items) {
        const kind = item.parentId ? `  ↳ reply to ${item.parentId}` : item.nodeId ? `  @${item.nodeId.replace(/\s+/g, " ")}` : "  (diagram)";
        const flag = item.resolvedAt ? " [resolved]" : "";
        // Indented, so a line inside a comment cannot pass for the next comment.
        const text = item.body ? item.body.replace(/\r\n?|[\n\u0085\u2028\u2029]/g, "\n    ") : "[deleted]";
        const line = `${item.id}${kind}${flag}  ${item.authorName ?? item.authorId}: ${text}`;
        if (lines.length > 0 && size + line.length > MAX_LIST_CHARS) break;
        lines.push(line);
        size += line.length;
      }
      const summary = `${lines.length} of ${total} comment${total === 1 ? "" : "s"}`;
      const next = (params.offset ?? 0) + lines.length;
      if (lines.length > 0 && next < total) {
        lines.push(`More comments follow: call list_comments again with the same arguments and offset: ${next}.`);
      }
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
