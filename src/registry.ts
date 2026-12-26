// The shape `registerTools` and every per-resource module registers against.
// It lives in its own file because the six tool modules and tools.ts all need
// it, and tools.ts imports those modules back.
export interface ToolHandler {
  (args: Record<string, unknown>): Promise<{ content: { type: "text"; text: string }[] }>;
}

/**
 * A tool's behaviour hints. The Claude Connectors Directory requires every tool
 * to carry `readOnlyHint` on a read or `destructiveHint` on a writer, so this
 * union has no branch that carries neither: a writer added without a
 * `destructiveHint` does not compile.
 */
export type ToolHints =
  | { readOnlyHint: true }
  | { readOnlyHint: false; destructiveHint: boolean };

export interface ToolSpec {
  /** Short human name for a client's tool list, e.g. "Update diagram". */
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: ToolHints;
}

export interface ToolRegistry {
  registerTool: (name: string, spec: ToolSpec, handler: ToolHandler) => void;
}

/**
 * The one `tools/list` projection of a registered tool.
 *
 * Both publishers call it — `buildServer()`'s ListTools handler and mcp-svc's
 * static server card — so the card cannot serve a tool shape the live list does
 * not. The title is emitted twice on purpose: `title` is where MCP 2025-06-18
 * and later read it, `annotations.title` is where older clients do.
 */
export function toolDescriptor(name: string, spec: ToolSpec) {
  return {
    name,
    title: spec.title,
    description: spec.description,
    inputSchema: spec.inputSchema,
    annotations: { title: spec.title, ...spec.annotations },
  };
}
