// The server-level text an MCP client gets with `initialize`. Claude Code cuts it
// at 4,096 characters, so a test holds it below that. How to write the Mermaid
// source is on the `code` argument (tools/diagrams.ts), which every client sees.
export const SERVER_INSTRUCTIONS = `DiagramZu stores diagrams that people read and share.

Decide what to draw before you write Mermaid:
- One diagram shows one view. When the reader needs two, such as the parts of a system and the statuses a record goes through, make two diagrams, and leave out of each what the other shows.
- Pick the type from what the reader must SEE, and do not default to a flowchart. The \`code\` argument of create_diagram lists the types and the writing rules.
- Measurements to compare, such as before and after, do not belong in boxes. Give them a chart of their own (xychart-beta), next to the diagram of the parts. A figure that fits no chart goes in a table on a page: leave none out.
- A field list, a matrix or an inventory is a TABLE, not a diagram. Put it on a page (create_page takes Markdown tables) and draw only the part that has relationships. If nothing is left to draw, the page is enough: say so.
- The prose of a design, its trade-offs, rollout and risks, belongs on a page too. Create any diagram worth keeping with create_diagram and embed it by id, so the page always shows its current state:

  \`\`\`diagramzu
  <diagram id>
  \`\`\`

  An inline \`\`\`mermaid block is a throwaway sketch: no id, no history, no comments. To change a page later, prefer update_page's \`edits\` over resending the whole body.

Workflow:
1. Before creating, call list_diagrams to check whether one on the same topic exists, and prefer update_diagram over a duplicate.
2. Before placing in a folder, call list_folders.
3. After creating or updating, give the user the returned URL and say who can open it. The \`Open (space members only)\` URL opens for members of their Space only. A \`Share (public, read-only)\` line, when one is present, IS the public link: pass that one on to anyone outside the Space. When there is none, a person mints it from the Share button in DiagramZu.
4. When the result has a \`Warnings:\` block, look at what it names, and fix it with update_diagram if it is right.
5. When you substantially rewrite an existing diagram, pass createVersion: true, so the state before it is kept.
6. Record WHY in \`reasons\` whenever you create a diagram or change what it says: the diagram shows how something works and cannot show why it was chosen. Write why it exists, each decision with its reason and what was turned down, the limits, what happens when something fails, and what is out of scope. Name who decided only when a person did. Where you do not know a reason, write "not recorded"; NEVER invent one, and never guess at a person's motive. What you send REPLACES the stored text, so read it with get_diagram first and send it back with your addition, in the SAME update_diagram call as the change it explains.
7. Write the title, description, reasons and labels in the user's language.
8. If this connection reaches more than one workspace, call list_spaces first and pass the right one as \`space\` on every tool; without it a tool acts in the default workspace. Every tool result ends with the workspace it acted in: check it before you tell the user where their diagram is.`;
