// The diagram tools, in their registered order: list_diagrams, list_folders,
// get_diagram, create_diagram, update_diagram, analyze_diagram.
//
// `list_folders` is here and not in a folders module of its own because it is
// registered BETWEEN list_diagrams and get_diagram, and tool order is what
// every client sees in `tools/list`. A module per noun would have moved it.
import type { DiagramzuClient } from "../client.js";
import type { ToolRegistry } from "../registry.js";
import { agentTokenLine } from "../actor.js";
import { createRefusal } from "../refusals.js";
import { scoped, withSpace, withSpaceFooter } from "../spaceScope.js";

// On the argument and not in SERVER_INSTRUCTIONS: not every client shows those,
// and Claude Code cuts them at 4,096 characters.
const SOURCE_GUIDE = `Pick the type from what the reader must SEE:
- steps, decisions, or which part depends on which → flowchart
- who sends what to whom, in order → sequenceDiagram
- the statuses one thing goes through → stateDiagram-v2
- entities with their fields and relationships → erDiagram
- what fills which slots, such as models on GPUs or servers in racks → block-beta, with \`columns 8\` and a width per block: \`a["Model A"]:4\`
- numbers to compare, in one unit per chart → xychart-beta; shares of a whole → pie
- a plan over dates → gantt, with \`axisFormat %m/%d\`; a few events in order → timeline
- a hierarchy without cross-links → mindmap
Leave out a title node: the title is shown beside the diagram. The drawing is scaled to fit a screen, so a long strip, wide or tall, cannot be read. Up to 5 steps in a row: flowchart LR. More: flowchart TB with one subgraph per stage, \`direction LR\` inside each, and the arrows between the subgraphs (\`prep --> write\`), not between their nodes. Leave styleOptions.layout out unless the user asks for one.

Labels are plain text, at most 4 short lines, with <br/> between lines. <b>, <i>, **bold** and HTML attributes show up as typed. %%{init}%% has no effect; use styleOptions.

Colour with these roles, which DiagramZu paints to match the style, so write no classDef for them: accent (what the diagram is about, under a fifth of the nodes), core (main logic), data (stores and queues), muted (external or old), edge (everything else, the default). Most nodes stay edge. In a flowchart, block or state diagram: \`class A,B core\`. In a classDiagram: \`class Order:::accent\`.

In a flowchart a node can be an icon: \`db@{ icon: "lucide:database", form: "rounded", label: "Orders" }\`. It helps where the nodes are machines, services or people; process steps read better as plain boxes. Keep the label short. The names come from Lucide, such as globe, cloud, server, database, hard-drive, cpu, container, network, router, shield, lock, key, user, users, smartphone, monitor, mail, bell, webhook, bot, credit-card, file-text.`;

export function register(server: ToolRegistry, client: DiagramzuClient): void {
  server.registerTool(
    "list_diagrams",
    {
      title: "List diagrams",
      annotations: { readOnlyHint: true },
      description:
        "List diagrams in the configured Space (every folder, newest first by default). " +
        "Use this BEFORE create_diagram to check whether a diagram with the target purpose already exists — " +
        "if it does, prefer update_diagram over creating a duplicate. " +
        "Filter with `q` (case-insensitive substring on title, description, or code) when looking for a named diagram " +
        "(e.g. q: 'schema' or q: 'infra'). Sort with `sort: 'updated'` to find the most recently changed diagrams, " +
        "or `sort: 'relevance'` when `q` is set so a title hit ranks above a description or code hit.",
      inputSchema: {
        type: "object",
        properties: withSpace({
          q: {
            type: "string",
            description:
              "Case-insensitive substring search on title, description, or code. Use when looking for a named diagram (e.g. 'schema', 'infra').",
          },
          owner: {
            type: "string",
            description:
              "Filter to diagrams created by this user (Clerk user id, e.g. 'user_abc'). Rarely needed; omit unless the caller already has the user id.",
          },
          sort: {
            type: "string",
            enum: ["created", "updated", "title", "relevance"],
            description:
              "Sort order. 'created' (default) = newest-first by creation; 'updated' = newest-first by last edit (use this to find the most recently changed diagram); 'title' = alphabetical; 'relevance' = title hits first, then description, then code (only when `q` is set; otherwise same as 'updated').",
          },
          folderId: {
            type: "string",
            description:
              "Optional UUID — narrow to diagrams in this folder. Use list_folders to look up folder ids. Omit to see every folder (the default).",
          },
        }),
        additionalProperties: false,
      },
    },
    async (args) => {
      const c = await scoped(client, args);
      const params: { q?: string; owner?: string; sort?: "created" | "updated" | "title" | "relevance"; folderId?: string } = {};
      if (typeof args.q === "string") params.q = args.q;
      if (typeof args.owner === "string") params.owner = args.owner;
      // This tool documents `created` as its default (newest-first by creation).
      // Send it EXPLICITLY rather than relying on the REST default: card 82
      // changed the server's unspecified-sort default from created_at DESC to
      // updated_at DESC to match what the SPA labels its rows, and agent-facing
      // behaviour must not move with it.
      if (args.sort === "created" || args.sort === "updated" || args.sort === "title" || args.sort === "relevance") {
        params.sort = args.sort;
      } else {
        params.sort = "created";
      }
      if (typeof args.folderId === "string") params.folderId = args.folderId;
      const { diagrams } = await c.list(params);
      const lines = diagrams.map((d) => `${d.id}  ${d.title}  (updated ${d.updatedAt})`);
      return {
        content: [
          { type: "text", text: withSpaceFooter(lines.length ? lines.join("\n") : "(no diagrams yet)", c) },
        ],
      };
    },
  );

  server.registerTool(
    "list_folders",
    {
      title: "List folders",
      annotations: { readOnlyHint: true },
      description:
        "List every folder in the configured Space, ordered by name. Returns id and full path (e.g. 'Infra/AWS' for a nested folder). " +
        "Use this BEFORE create_diagram or update_diagram when you want to place a diagram in a meaningful folder — " +
        "agents should match by name (e.g. find a folder named 'Schemas' and pass its id as folderId). " +
        "Folders are at most two levels deep. Creating folders is currently human-only.",
      inputSchema: { type: "object", properties: withSpace({}), additionalProperties: false },
    },
    async (args) => {
      const c = await scoped(client, args);
      const { folders } = await c.listFolders();
      if (folders.length === 0) {
        return { content: [{ type: "text", text: withSpaceFooter("(no folders yet)", c) }] };
      }
      const byId = new Map(folders.map((f) => [f.id, f]));
      const lines = folders.map((f) => {
        if (f.parentId === null) return `${f.id}  ${f.name}`;
        const parent = byId.get(f.parentId);
        return parent ? `${f.id}  ${parent.name}/${f.name}` : `${f.id}  ${f.name}`;
      });
      return { content: [{ type: "text", text: withSpaceFooter(lines.join("\n"), c) }] };
    },
  );

  server.registerTool(
    "get_diagram",
    {
      title: "Get diagram",
      annotations: { readOnlyHint: true },
      description:
        "Fetch one diagram by id. Returns its title, description (the agent's brief), its recorded reasons (members only: why the diagram is the way it is and what has already been decided), mermaid source code, and its URL in the app — which only members of this Space can open. " +
        "If the diagram already has a public link, that link is reported separately on a `Share (public, read-only):` line; a public link is minted by a person, from the diagram's Share button. " +
        "Read the description before editing — it tells you what the diagram is for and when to update it.",
      inputSchema: {
        type: "object",
        properties: withSpace({ id: { type: "string", description: "Diagram UUID" } }),
        required: ["id"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const c = await scoped(client, args);
      const id = String(args.id ?? "");
      if (!id) throw new Error("id is required");
      const { diagram } = await c.get(id);
      const url = c.diagramUrl(diagram.id);
      const share = await c.lookupActiveShare(diagram.id);
      const sections = [`# ${diagram.title}`];
      if (diagram.description) sections.push(`> ${diagram.description}`);
      if (diagram.reasons) sections.push(`## Why\n\n${diagram.reasons}`);
      const agentLine = agentTokenLine(diagram.updatedActor);
      if (agentLine) sections.push(agentLine);
      // THREE states, not two. The negative sentence is printed ONLY when the
      // API actually said `link: null`. When the lookup FAILED we say so
      // instead of asserting the diagram is private: a lookup that 500s while a
      // live link exists must not print "No public link yet".
      const shareLine =
        share.state === "link"
          ? `Share (public, read-only): ${share.url}`
          : share.state === "none"
            ? "No public link yet — someone in the Space mints one from the diagram's Share button."
            : "Couldn't check for a public link just now — this says nothing about whether one exists.";
      const footer = `---\nOpen (space members only): ${url}\n${shareLine}`;
      sections.push(diagram.code, footer);
      return {
        content: [{ type: "text", text: withSpaceFooter(sections.join("\n\n"), c) }],
      };
    },
  );

  server.registerTool(
    "create_diagram",
    {
      title: "Create diagram",
      annotations: { readOnlyHint: false, destructiveHint: false },
      description:
        "Create a new diagram in the Space. Returns its id and its URL in the app, which only members of this Space can open — it is NOT a shareable link. " +
        "To show the diagram to anyone outside the Space, someone in the Space opens it in DiagramZu and uses its Share button, which mints a public read-only link.",
      inputSchema: {
        type: "object",
        properties: withSpace({
          title: { type: "string", description: "Display name (≤200 chars)" },
          code: { type: "string", description: `Mermaid source (≤50,000 bytes). Defaults to a tiny flowchart. ${SOURCE_GUIDE}` },
          style: {
            type: "string",
            enum: ["midnight", "paper", "forest", "ocean", "mono"],
            description:
              "Visual preset: midnight (default dark), paper, forest, ocean, mono. Omit to use the default.",
          },
          styleOptions: {
            type: "object",
            description:
              "Optional layout knobs, independent of the color preset. Each key is optional; omit any to keep its default. Pass layout: 'auto' to let the server pick a concrete layout based on the diagram's shape.",
            properties: {
              spacing: { type: "string", enum: ["compact", "cozy", "roomy"] },
              curve: { type: "string", enum: ["rounded", "straight", "stepped"] },
              line: { type: "string", enum: ["thin", "regular", "bold"] },
              arrow: { type: "string", enum: ["small", "regular", "large"] },
              layout: {
                type: "string",
                enum: [
                  "dagre",
                  "elk",
                  "elk.layered",
                  "elk.mrtree",
                  "elk.force",
                  "elk.stress",
                  "elk.sporeOverlap",
                  "auto",
                ],
              },
            },
            additionalProperties: false,
          },
          description: {
            type: "string",
            description:
              "Overall purpose of the diagram (≤1000 chars). Shown to share-link viewers and surfaced back to the agent as the diagram's brief — write this before generating the code.",
          },
          reasons: {
            type: "string",
            description:
              "Why this design or this change exists, in Markdown, up to 20,000 chars. Members only: it is never shown to share-link viewers and never exported. The field holds one whole text and the value sent here becomes that text, so whatever is left out of it is gone; get_diagram returns the text stored now. Where proposal review is on, a later update_diagram call replaces the whole pending proposal, so reasons sent in a call of their own do not join the change they explain.",
          },
          folderId: {
            type: "string",
            description:
              "Optional UUID of an existing folder to place the diagram in. Use list_folders first to find the right folder by name (e.g. 'Infra', 'Schemas'). Omit to place at the space root.",
          },
        }),
        additionalProperties: false,
      },
    },
    async (args) => {
      const c = await scoped(client, args);
      const body: {
        title?: string;
        code?: string;
        style?: string;
        styleOptions?: Record<string, unknown>;
        description?: string | null;
        reasons?: string | null;
        folderId?: string;
      } = {};
      if (typeof args.title === "string") body.title = args.title;
      if (typeof args.code === "string") body.code = args.code;
      if (typeof args.style === "string") body.style = args.style;
      if (args.styleOptions && typeof args.styleOptions === "object") {
        body.styleOptions = args.styleOptions as Record<string, unknown>;
      }
      if (typeof args.description === "string") body.description = args.description;
      // A blank string is dropped rather than sent. Where proposal review is
      // on, an empty `reasons` is still a content field, so it would upsert a
      // proposal that REPLACES whatever was pending.
      if (typeof args.reasons === "string" && args.reasons.trim() !== "") body.reasons = args.reasons;
      if (typeof args.folderId === "string") body.folderId = args.folderId;
      let created: Awaited<ReturnType<typeof c.create>>;
      try {
        created = await c.create(body);
      } catch (e) {
        const refusal = createRefusal(e, `${c.siteBaseUrl}/app/settings/plan`);
        if (refusal) return { content: [{ type: "text", text: withSpaceFooter(refusal, c) }] };
        throw e;
      }
      const { diagram, warnings } = created;
      // A brand-new diagram id can't have an active share link yet (POST
      // never mints one), so skip the lookup. update_diagram / get_diagram
      // still call it because the diagram may have been shared since.
      // LABEL THE URL IN THE OUTPUT, not only in the description (card 130). The
      // description is read once when the tool list loads; THIS line is what gets
      // pasted to a human, and an unlabelled /app/d URL is exactly the link that
      // bounces them to sign-in.
      const lines = [
        `Created: ${diagram.id}`,
        `Open (space members only): ${c.diagramUrl(diagram.id)}`,
      ];
      if (warnings && warnings.length) {
        lines.push("", "Warnings:", ...warnings.map((w) => `- ${w}`));
      }
      return {
        content: [{ type: "text", text: withSpaceFooter(lines.join("\n"), c) }],
      };
    },
  );

  server.registerTool(
    "update_diagram",
    {
      title: "Update diagram",
      annotations: { readOnlyHint: false, destructiveHint: true },
      description:
        "Update an existing diagram's title, description, mermaid source, visual style preset, and/or layout style options. " +
        "`class` assignments left out of the new source are lost, and with them the color-grouping." +
        " In a workspace with proposal review enabled, your change is recorded as a " +
        "proposal pending human approval rather than applied to the live diagram — " +
        "the result then says so and carries the review URL.",
      inputSchema: {
        type: "object",
        properties: withSpace({
          id: { type: "string", description: "Diagram UUID" },
          title: { type: "string", description: "Display name (≤200 chars)" },
          code: { type: "string", description: `Mermaid source (≤50,000 bytes). Replaces the diagram's current code. ${SOURCE_GUIDE}` },
          style: {
            type: "string",
            enum: ["midnight", "paper", "forest", "ocean", "mono"],
            description:
              "Visual preset: midnight (default dark), paper, forest, ocean, mono.",
          },
          styleOptions: {
            type: "object",
            description:
              "Optional layout knobs, independent of the color preset. Each key is optional; omit any to keep its default. Pass layout: 'auto' to let the server pick a concrete layout based on the diagram's shape.",
            properties: {
              spacing: { type: "string", enum: ["compact", "cozy", "roomy"] },
              curve: { type: "string", enum: ["rounded", "straight", "stepped"] },
              line: { type: "string", enum: ["thin", "regular", "bold"] },
              arrow: { type: "string", enum: ["small", "regular", "large"] },
              layout: {
                type: "string",
                enum: [
                  "dagre",
                  "elk",
                  "elk.layered",
                  "elk.mrtree",
                  "elk.force",
                  "elk.stress",
                  "elk.sporeOverlap",
                  "auto",
                ],
              },
            },
            additionalProperties: false,
          },
          description: {
            type: "string",
            description:
              "Overall purpose of the diagram (≤1000 chars). Shown to share-link viewers and surfaced back to the agent as the diagram's brief — write this before generating the code.",
          },
          createVersion: {
            type: "boolean",
            description:
              "If true, snapshot the pre-update diagram state as a version row before applying the update. Use this to create a checkpoint right before an agent overwrites the diagram.",
          },
          versionLabel: {
            type: "string",
            description:
              "Optional short label for the snapshot taken when createVersion is true (max 80 chars).",
          },
          reasons: {
            type: "string",
            description:
              "Why this design or this change exists, in Markdown, up to 20,000 chars. Members only: it is never shown to share-link viewers and never exported. The field holds one whole text and the value sent here becomes that text, so whatever is left out of it is gone; get_diagram returns the text stored now. Where proposal review is on, a later update_diagram call replaces the whole pending proposal, so reasons sent in a call of their own do not join the change they explain.",
          },
          folderId: {
            type: "string",
            description:
              "Optional UUID of an existing folder to move this diagram into. Use list_folders to look up folder ids. (Moving back to root is currently human-only.)",
          },
        }),
        required: ["id"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const c = await scoped(client, args);
      const id = String(args.id ?? "");
      if (!id) throw new Error("id is required");
      const body: {
        title?: string;
        code?: string;
        style?: string;
        styleOptions?: Record<string, unknown>;
        description?: string | null;
        reasons?: string | null;
        createVersion?: boolean;
        versionLabel?: string;
        folderId?: string;
      } = {};
      if (typeof args.title === "string") body.title = args.title;
      if (typeof args.code === "string") body.code = args.code;
      if (typeof args.style === "string") body.style = args.style;
      if (args.styleOptions && typeof args.styleOptions === "object") {
        body.styleOptions = args.styleOptions as Record<string, unknown>;
      }
      if (typeof args.description === "string") body.description = args.description;
      // Blank is dropped — see create_diagram.
      if (typeof args.reasons === "string" && args.reasons.trim() !== "") body.reasons = args.reasons;
      if (typeof args.createVersion === "boolean") body.createVersion = args.createVersion;
      if (typeof args.versionLabel === "string") body.versionLabel = args.versionLabel;
      if (typeof args.folderId === "string") body.folderId = args.folderId;
      if (
        body.title === undefined &&
        body.code === undefined &&
        body.style === undefined &&
        body.styleOptions === undefined &&
        body.description === undefined &&
        body.reasons === undefined &&
        body.folderId === undefined
      ) {
        throw new Error(
          "Provide at least one of title, code, style, styleOptions, description, reasons, or folderId.",
        );
      }
      const res = await c.update(id, body);
      if (res.status === "proposed") {
        const proposed = [
          "Change proposed — NOT applied yet. This workspace requires human " +
          "approval before an agent's diagram changes go live. A reviewer must " +
          "approve it here:",
          // Labelled like every other URL this server prints.
          `Open (space members only): ${c.diagramUrl(id)}`,
          `(Proposal id: ${res.proposalId ?? ""})`,
          "A later update_diagram call REPLACES this pending proposal in every " +
            "field, so send any follow-up — reasons included — as one call, not two.",
        ];
        // The applied path can read the stored reasons; this reply cannot, so
        // it is worded to be true whether or not the diagram has any.
        if (body.code !== undefined && body.reasons === undefined) {
          proposed.push(
            "This proposal changes the code and sends no reasons. If the diagram has recorded reasons, check they still describe the drawing — approving this does not update them.",
          );
        }
        // The label the SERVER stored, never the argument: a label sent
        // without createVersion is dropped there, and echoing the request
        // would promise a snapshot name the approval will not use.
        if (res.versionLabel) {
          proposed.push(`Approving keeps the current version as: ${res.versionLabel}`);
        }
        // Approving a proposal does not re-validate, so a warning dropped here
        // is lost: the reviewer would approve an unchecked diagram.
        if (res.warnings && res.warnings.length) {
          proposed.push("", "Warnings:", ...res.warnings.map((w) => `- ${w}`));
        }
        return {
          content: [{
            type: "text",
            text: withSpaceFooter(proposed.join("\n"), c),
          }],
        };
      }
      const diagramId = res.diagram?.id ?? id;
      const lines = [`Updated: ${diagramId}`];
      // A drawing that has moved past its reasons is a case we met for real.
      // Said only on the applied path: a proposal's reply carries no diagram.
      if (body.code !== undefined && body.reasons === undefined && res.diagram?.reasons) {
        lines.push(
          "This diagram has recorded reasons and this call did not change them — check they still describe the drawing.",
        );
      }
      if (res.versionId) lines.push(`Snapshot: ${res.versionId}`);
      lines.push(`Open (space members only): ${c.diagramUrl(diagramId)}`);
      // Same three-state lookup. This tool has never printed a NEGATIVE line, so
      // `none` and `unknown` both print nothing — it asserts only what it knows.
      const share = await c.lookupActiveShare(diagramId);
      if (share.state === "link") lines.push(`Share (public, read-only): ${share.url}`);
      if (res.warnings && res.warnings.length) {
        lines.push("", "Warnings:", ...res.warnings.map((w) => `- ${w}`));
      }
      return { content: [{ type: "text", text: withSpaceFooter(lines.join("\n"), c) }] };
    },
  );

  server.registerTool(
    "analyze_diagram",
    {
      title: "Analyze diagram structure",
      annotations: { readOnlyHint: true },
      description:
        "Analyze a stored flowchart diagram's structure (nodes, edges, subgraphs) and return actionable findings — orphan nodes, over-connected hubs, cycles, disconnected clusters, and grouping suggestions. Flowchart diagrams only. " +
        "The findings are returned to you and nothing is written to the diagram; to leave one on the diagram for a human, call add_comment.",
      inputSchema: {
        type: "object",
        properties: withSpace({
          id: { type: "string", description: "Diagram UUID" },
        }),
        required: ["id"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const c = await scoped(client, args);
      const id = String(args.id ?? "");
      if (!id) throw new Error("id is required");
      const { text } = await c.analyze(id);
      return { content: [{ type: "text", text: withSpaceFooter(text, c) }] };
    },
  );
}
