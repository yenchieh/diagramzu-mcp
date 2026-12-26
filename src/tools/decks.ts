// The deck tools: list_decks, get_deck, create_deck, update_deck. Moved out of
// tools.ts by card 235, byte-identical.
import type { DiagramzuClient } from "../client.js";
import type { ToolRegistry } from "../registry.js";
import { scoped, withSpace, withSpaceFooter } from "../spaceScope.js";

export function register(server: ToolRegistry, client: DiagramzuClient): void {
  server.registerTool(
    "list_decks",
    {
      title: "List decks",
      annotations: { readOnlyHint: true },
      description:
        "List presentation decks in the configured Space, newest-edited first. A deck is an ordered set of existing diagrams shown as a slideshow. Returns each deck's id, title, and slide count.",
      inputSchema: { type: "object", properties: withSpace({}), additionalProperties: false },
    },
    async (args) => {
      const c = await scoped(client, args);
      const { decks } = await c.listDecks();
      if (decks.length === 0) {
        return { content: [{ type: "text", text: withSpaceFooter("(no decks yet)", c) }] };
      }
      const lines = decks.map(
        (d) => `${d.id}  ${d.title}  (${d.slideCount} slide${d.slideCount === 1 ? "" : "s"})`,
      );
      return { content: [{ type: "text", text: withSpaceFooter(lines.join("\n"), c) }] };
    },
  );

  server.registerTool(
    "get_deck",
    {
      title: "Get deck",
      annotations: { readOnlyHint: true },
      description:
        "Fetch one deck by id. Returns its title, description, and the ordered list of slides (each slide is a diagram id + title in presentation order).",
      inputSchema: {
        type: "object",
        properties: withSpace({ id: { type: "string", description: "Deck UUID" } }),
        required: ["id"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const c = await scoped(client, args);
      const id = String(args.id ?? "");
      if (!id) throw new Error("id is required");
      const { deck, slides } = await c.getDeck(id);
      const sections = [`# ${deck.title}`];
      if (deck.description) sections.push(`> ${deck.description}`);
      const slideLines = slides.length
        ? slides.map((s, i) => `${i + 1}. ${s.diagramId}  ${s.title}`).join("\n")
        : "(no slides yet)";
      sections.push(
        slideLines,
        `---\nPresent (space members only): ${c.deckUrl(deck.id)}\nTo share outside the Space, open the deck and use its Share button to mint a public link.`,
      );
      return { content: [{ type: "text", text: withSpaceFooter(sections.join("\n\n"), c) }] };
    },
  );

  server.registerTool(
    "create_deck",
    {
      title: "Create deck",
      annotations: { readOnlyHint: false, destructiveHint: false },
      description:
        "Create a presentation deck from existing diagrams. Pass `slides` as the complete ordered list of diagram ids — the deck plays them as a slideshow in that order. Typical flow: create_diagram for each slide, collect the returned ids, then create_deck with those ids in presentation order. Returns the deck id and the present URL, which only members of this Space can open — it is NOT a shareable link. To share the deck outside the Space, someone in the Space opens it in DiagramZu and uses its Share button, which mints a public read-only presentation link. Diagram ids must already exist in this Space (use list_diagrams to find them).",
      inputSchema: {
        type: "object",
        properties: withSpace({
          title: { type: "string", description: "Deck title shown in the deck list and above the presentation (≤200 chars)." },
          description: {
            type: "string",
            description: "Optional one-line summary of what the deck covers (≤1000 chars).",
          },
          slides: {
            type: "array",
            items: { type: "string" },
            description:
              "Ordered list of existing diagram UUIDs. The deck plays them in this exact order. A diagram may appear at most once. Omit or pass [] to create an empty deck.",
          },
        }),
        additionalProperties: false,
      },
    },
    async (args) => {
      const c = await scoped(client, args);
      const body: { title?: string; description?: string | null; slides?: string[] } = {};
      if (typeof args.title === "string") body.title = args.title;
      if (typeof args.description === "string") body.description = args.description;
      if (Array.isArray(args.slides)) {
        body.slides = args.slides.filter((s): s is string => typeof s === "string");
      }
      const { deck } = await c.createDeck(body);
      return {
        content: [{ type: "text", text: withSpaceFooter([
          `Created deck: ${deck.id}`,
          // LABEL the URL in the OUTPUT, not only in the description. The
          // description is read once when the tool list loads; this line is what
          // gets pasted to a human, and an unlabelled /app/present URL is exactly
          // the link that bounces them to sign-in (card 130).
          `Present (space members only): ${c.deckUrl(deck.id)}`,
          "To share it outside the Space, open the deck in DiagramZu and use its Share button — that mints a public read-only link.",
        ].join("\n"), c) }],
      };
    },
  );

  server.registerTool(
    "update_deck",
    {
      title: "Update deck",
      annotations: { readOnlyHint: false, destructiveHint: true },
      description:
        "Update a deck's title, description, and/or slide order. `slides` is DECLARATIVE: pass the complete desired ordered list of diagram ids — reorder, add, and remove are all expressed by sending the new full list (any id omitted is removed from the deck; new ids are appended in the order given). Returns the deck id and the present URL, which only members of this Space can open — it is NOT a shareable link. To share the deck outside the Space, someone in the Space opens it in DiagramZu and uses its Share button, which mints a public read-only link.",
      inputSchema: {
        type: "object",
        properties: withSpace({
          id: { type: "string", description: "Deck UUID" },
          title: { type: "string", description: "Deck title shown in the deck list and above the presentation (≤200 chars)." },
          description: { type: "string", description: "One-line summary of what the deck covers (≤1000 chars)." },
          slides: {
            type: "array",
            items: { type: "string" },
            description:
              "Complete ordered list of diagram UUIDs that should be in the deck after this update. Omit to leave the slides unchanged; pass [] to clear all slides.",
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
      const body: { title?: string; description?: string | null; slides?: string[] } = {};
      if (typeof args.title === "string") body.title = args.title;
      if (typeof args.description === "string") body.description = args.description;
      if (Array.isArray(args.slides)) {
        body.slides = args.slides.filter((s): s is string => typeof s === "string");
      }
      if (body.title === undefined && body.description === undefined && body.slides === undefined) {
        throw new Error("Provide at least one of title, description, or slides.");
      }
      const { deck } = await c.updateDeck(id, body);
      return {
        content: [{ type: "text", text: withSpaceFooter([
          `Updated deck: ${deck.id}`,
          `Present (space members only): ${c.deckUrl(deck.id)}`,
        ].join("\n"), c) }],
      };
    },
  );
}
