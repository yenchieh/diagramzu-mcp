// The shape `registerTools` and every per-resource module registers against.
//
// It lives in its OWN file, which the card did not ask for, because the six
// tool modules and tools.ts all need it: leaving it in tools.ts would make
// every module import a type from the file that imports them back. The cycle
// is type-only and TypeScript erases it, so it would have compiled and run —
// which is exactly why it is worth not writing. Nothing else changed: both
// interfaces are byte-identical to the ones tools.ts declared, now exported.
export interface ToolHandler {
  (args: Record<string, unknown>): Promise<{ content: { type: "text"; text: string }[] }>;
}

export interface ToolRegistry {
  registerTool: (
    name: string,
    spec: { description: string; inputSchema: Record<string, unknown> },
    handler: ToolHandler,
  ) => void;
}
