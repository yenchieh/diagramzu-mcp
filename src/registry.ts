// The shape `registerTools` and every per-resource module registers against.
// It lives in its own file because the six tool modules and tools.ts all need
// it, and tools.ts imports those modules back.
export interface ToolHandler {
  (args: Record<string, unknown>): Promise<{ content: { type: "text"; text: string }[] }>;
}

/**
 * A tool's behaviour hints. No branch carries neither, so a writer added
 * without a `destructiveHint` does not compile.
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
 * The one `tools/list` projection of a registered tool, called by both
 * publishers. `title` is emitted twice: newer clients read the top-level one,
 * older clients `annotations.title`.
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
