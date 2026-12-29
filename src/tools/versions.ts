// The version tools: list_versions, get_version.
import type { DiagramzuClient } from "../client.js";
import type { ToolRegistry } from "../registry.js";
import { agentTokenName } from "../actor.js";
import { scoped, withSpace, withSpaceFooter } from "../spaceScope.js";

export function register(server: ToolRegistry, client: DiagramzuClient): void {
  server.registerTool(
    "list_versions",
    {
      title: "List versions",
      annotations: { readOnlyHint: true },
      description:
        "List manual snapshots of a diagram, newest first. Returns id, label, title, createdAt, and createdBy for each.",
      inputSchema: {
        type: "object",
        properties: withSpace({
          diagramId: { type: "string", description: "Diagram UUID" },
          limit: { type: "number", description: "Max items to return (default 100, max 200)" },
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
      const params: { limit?: number; offset?: number } = {};
      if (typeof args.limit === "number") params.limit = args.limit;
      if (typeof args.offset === "number") params.offset = args.offset;
      const { items, total } = await c.listVersions(diagramId, params);
      const lines = items.map((v) => {
        const row = `${v.id}  ${v.label ?? "(no label)"}  ${v.title}  (${v.createdAt})`;
        const agent = agentTokenName(v.actor);
        return agent ? `${row}  (agent: ${agent})` : row;
      });
      const summary = `${items.length} of ${total} version${total === 1 ? "" : "s"}`;
      return {
        content: [{ type: "text", text: withSpaceFooter([summary, ...lines].join("\n"), c) }],
      };
    },
  );

  server.registerTool(
    "get_version",
    {
      title: "Get version",
      annotations: { readOnlyHint: true },
      description:
        "Fetch one snapshot by id. Returns its title, the reasons recorded at that time, mermaid source code, and metadata. Read-only — restore is human-only in the UI.",
      inputSchema: {
        type: "object",
        properties: withSpace({
          diagramId: { type: "string", description: "Diagram UUID" },
          versionId: { type: "string", description: "Version UUID" },
        }),
        required: ["diagramId", "versionId"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const c = await scoped(client, args);
      const diagramId = String(args.diagramId ?? "");
      const versionId = String(args.versionId ?? "");
      if (!diagramId || !versionId) throw new Error("diagramId and versionId are required");
      const { version } = await c.getVersion(diagramId, versionId);
      const header = `# ${version.title}` +
        (version.label ? ` (${version.label})` : "") +
        `\n_Created ${version.createdAt} by ${version.createdBy}_`;
      const sections = [header];
      if (version.reasons) sections.push(`## Why\n\n${version.reasons}`);
      sections.push(version.code);
      return {
        content: [{ type: "text", text: withSpaceFooter(sections.join("\n\n"), c) }],
      };
    },
  );
}
