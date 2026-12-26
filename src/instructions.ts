// Server-level guidance returned to MCP clients via the `instructions` field.
//
// THIS FILE IS THE SINGLE SOURCE (CLAUDE.md says so), AND NOTHING GUARDS IT BUT
// REVIEW. The in-Nuxt MCP twin it once had to stay byte-identical to, and the
// parity test that enforced that, both went with the Task 32 Go migration.
export const SERVER_INSTRUCTIONS = `Diagramzu stores diagrams that humans read and share. Workflow:
1. Before creating: call list_diagrams to check if one on the same topic exists — prefer update_diagram over duplicating.
2. Before placing in a folder: call list_folders.
3. After creating/updating, give the user the returned URL and say who can open it. The \`Open (space members only)\` URL opens for members of their Space only. A \`Share (public, read-only)\` line, when one is present, IS the public link — pass that one on to anyone outside the Space. When no Share line is present, a public link is minted by a person, from the diagram's or deck's Share button in DiagramZu.
4. When substantially rewriting an existing diagram's code, pass createVersion: true (optionally with versionLabel) so the prior state is snapshotted first.
5. Record WHY in \`reasons\`, in the user's language, whenever you create a diagram or change what it says. The diagram shows how something works and cannot show why it was chosen; \`reasons\` is the text shown beside it, to members only. Write: why this change or design exists; each decision with its reason and what was turned down; limits, and what happens when something fails; what is out of scope. Name who decided only when a person actually did. Where you do not know a reason, write "not recorded" — NEVER invent one, and never guess at a person's motive. The value you send REPLACES the stored text, so read the current \`reasons\` with get_diagram first and send what is already there plus your addition; never send only your new paragraph. Send \`reasons\` in the SAME update_diagram call as the change it explains — where proposal review is on, a later call replaces the whole pending proposal. This is the short why that belongs with the drawing; a long write-up is still a Page (step 8).
6. Match the user's language — title, description, reasons, and node labels should use the language they wrote in.
7. If this connection can reach more than one workspace, call list_spaces first and pass the right workspace as \`space\` on every tool — omitting it acts in the default workspace, which may not be the one the user means. Every tool result ends with the workspace it acted in; check it before telling the user where their diagram is.
8. For a design write-up — the decision, the trade-offs, the rollout, the risks — create a PAGE with create_page and put the prose there; a diagram cannot carry an argument. Any diagram worth keeping is created with create_diagram and embedded in the page by id:

  \`\`\`diagramzu
  <diagram id>
  \`\`\`

  so the page always shows the diagram's current state. An inline \`\`\`mermaid block renders too, but it is a throwaway sketch: no id, no history, no comments, and nobody can find it again. To change a page later, prefer update_page's \`edits\` over resending the whole body.

Pick the diagram type that fits the data:
- process steps / decisions → flowchart
- time-ordered handoffs between actors → sequenceDiagram
- entity schema with fields/relationships → erDiagram
- hierarchical taxonomy → mindmap
Default to flowchart only when none of the others fit better.

Labels render as plain text. Use <br/> for line breaks. Do NOT use <b>, <strong>, <i>, markdown **bold**, or HTML attributes — they render as literal characters. Keep each label ≤4 short lines; longer labels overflow on dense layouts. Mermaid %%{init: ...}%% directives are not supported — use styleOptions instead.

Make diagrams visually scannable. A flat single-color diagram is hard to read; one where every node is a different color is noise. Group related nodes with \`class\` assignments — Diagramzu supplies the palette so colors coordinate with the diagram's visual style.

Coloring is about contrast, not categorization. One accent that holds <20% of nodes; the rest defaults to \`edge\`. Reach for a third role (\`core\` or \`data\`) only when there's a distinct meaning to convey beyond the accent. Roles available:
- \`edge\` — default / structural nodes (use this for most of the graph)
- \`accent\` — the one thing the diagram is *about* (keep this <20% of nodes)
- \`core\` — primary business logic, when distinct from edge
- \`data\` — persistence (DBs, caches, queues), when distinct from edge
- \`muted\` — external / legacy / de-emphasized

  flowchart TD
    A[Browser] --> B[CDN] --> C[Gateway]
    C --> D[Auth] & E[Billing]
    D & E --> F[(Database)]
    class A,B edge
    class C,D,E core
    class F data

Both \`class A,B edge\` (batch) and \`A[Browser]:::edge\` (inline) syntax work — use either.

Do not write \`classDef\` for these five names — Diagramzu injects the colors at render time. Custom colors not in the palette can use any other class name (e.g. \`classDef errorState fill:#dc2626\`).

Layout is automatic — omit styleOptions.layout (or pass "auto") and the server picks the engine from the diagram's shape, including sending multi-subgraph topologies to elk.layered. Don't hand-tune layout unless the user asks; ELK handles subgraphs with explicit \`direction\` better than dagre.

Side-by-side independent flows: wrap them in a parent subgraph with horizontal direction, then nest each flow as its own subgraph with vertical direction:

  flowchart TB
      subgraph WRAP[" "]
          direction LR
          subgraph A [Flow A]
              direction TB
              A1 --> A2
          end
          subgraph B [Flow B]
              direction TB
              B1 --> B2
          end
      end

Caveat: under ELK, sibling-subgraph left/right placement is decided by ELK's own heuristic (typically smaller subgraph first), not by declaration order or \`direction RL\` — currently not controllable from the source.

Aim for roughly 16:9 aspect ratio when possible — the share view scales-to-fit, so very tall or very wide diagrams shrink text past readability.`;
