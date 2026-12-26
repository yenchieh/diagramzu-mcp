// The page tools: list_pages, get_page, create_page, update_page. Moved out of
// tools.ts by card 235, byte-identical — their helpers live in
// ../pageFailures.ts, which this is the only consumer of.
import type { DiagramzuClient, Page } from "../client.js";
import { DiagramzuApiError } from "../client.js";
import type { ToolRegistry } from "../registry.js";
import { pageOutline, pageSection } from "../pageText.js";
import { agentTokenName } from "../actor.js";
import {
  applyEditsOrRefuse,
  conflictCurrent,
  PAGE_EDIT_ATTEMPTS,
  PAGE_LIST_CAP,
  pageActorLine,
  pageOpenLines,
  pageResult,
  parseEdits,
} from "../pageFailures.js";
import { scoped, withSpace } from "../spaceScope.js";

export function register(server: ToolRegistry, client: DiagramzuClient): void {
  // ── card 164: Markdown pages ───────────────────────────────────────────────
  //
  // A page is where the PROSE of a decision lives — the trade-offs, the
  // rollout, the risks — with diagrams embedded in it by id. The four tools
  // below are deliberately shaped so an agent never has to hold a whole
  // document in context to change one paragraph: `get_page` can return an
  // outline or a single section, and `update_page`'s `edits` mode sends spans
  // rather than the document.

  server.registerTool(
    "list_pages",
    {
      title: "List pages",
      annotations: { readOnlyHint: true },
      description:
        "List the workspace's Markdown pages, most recently edited first. Returns each page's id, " +
        "title, revision, last-edit time, who edited it, and a short snippet — never the full body; " +
        "call get_page for that. Filter with `q`, a case-insensitive substring over title and body " +
        "that works in Chinese and Japanese too, and pass `sort: 'relevance'` with it so a title hit " +
        "ranks first. Call this BEFORE create_page to see whether a page on the topic already exists " +
        "— prefer update_page over writing a second one.",
      inputSchema: {
        type: "object",
        properties: withSpace({
          q: {
            type: "string",
            description:
              "Case-insensitive substring search over title and body. Works for CJK text; a query of one or two Chinese characters is slower because the trigram index cannot help it.",
          },
          folderId: {
            type: "string",
            description:
              "Optional UUID — narrow to pages in this folder. Use list_folders to look up folder ids. Omit to see every folder (the default).",
          },
          owner: {
            type: "string",
            description:
              "Filter to pages created by this user id. Rarely needed; omit unless the caller already has the id.",
          },
          sort: {
            type: "string",
            enum: ["created", "updated", "title", "relevance"],
            description:
              "Sort order. 'updated' (the default) = newest edit first; 'created' = newest page first; 'title' = alphabetical; 'relevance' = title hits before body hits, and only meaningful with `q`.",
          },
        }),
        additionalProperties: false,
      },
    },
    async (args) => {
      const c = await scoped(client, args);
      return pageResult(c, async () => {
        const params: {
          q?: string;
          folderId?: string;
          owner?: string;
          sort?: "created" | "updated" | "title" | "relevance";
        } = {};
        if (typeof args.q === "string") params.q = args.q;
        if (typeof args.folderId === "string") params.folderId = args.folderId;
        if (typeof args.owner === "string") params.owner = args.owner;
        if (
          args.sort === "created" ||
          args.sort === "updated" ||
          args.sort === "title" ||
          args.sort === "relevance"
        ) {
          params.sort = args.sort;
        }
        const { pages } = await c.listPages(params);
        if (!pages || pages.length === 0) {
          // "(no pages yet)" under a FILTER tells an agent the workspace is
          // empty when it has only failed to match. The next
          // move is opposite in the two cases: widen the search, or write the
          // first page. `all=true` is what the client sends when no folder is
          // named, so an unfiltered empty really is an empty workspace.
          const why: string[] = [];
          if (params.q !== undefined) why.push(`q "${params.q}"`);
          if (params.folderId !== undefined) why.push("that folder");
          if (params.owner !== undefined) why.push(`owner "${params.owner}"`);
          return why.length
            ? `No pages match ${why.join(" and ")}. (The workspace may still have pages — ` +
              `this is a filtered search, so widen or drop the filter before concluding it is empty.)`
            : "(no pages yet)";
        }
        const lines = pages.flatMap((p) => {
          const agent = agentTokenName(p.updatedActor);
          const head =
            `${p.id}  ${p.title}  (rev ${p.revision}, updated ${p.updatedAt})` +
            (agent ? `  (agent: ${agent})` : "");
          const snippet = p.snippet ? p.snippet.replace(/\s+/g, " ").trim() : "";
          return snippet ? [head, `    ${snippet}`] : [head];
        });
        const summary = `${pages.length} page${pages.length === 1 ? "" : "s"}`;
        // SAY SO WHEN THE LIST IS FULL. go-api's ListPages is a fixed
        // `LIMIT 200` with no cursor and no offset (pages.go#pageListLimit), so
        // a full page of results means "at least this many", not "this many" —
        // and this tool's own description tells an agent to call it BEFORE
        // create_page precisely to avoid a duplicate. An agent that read "200
        // pages" as the whole workspace and wrote a second copy of a page it
        // could not see would be acting correctly on a number we stated wrongly.
        const truncated = pages.length >= PAGE_LIST_CAP;
        return [
          truncated ? `${summary} (the most this list returns — there may be more)` : summary,
          ...lines,
          ...(truncated
            ? ["", "Narrow with `q` or `folderId` to see pages beyond this point."]
            : []),
        ].join("\n");
      });
    },
  );

  server.registerTool(
    "get_page",
    {
      title: "Get page",
      annotations: { readOnlyHint: true },
      description:
        "Fetch one Markdown page by id. Returns its body, its `revision` — pass that as " +
        "`baseRevision` when replacing the whole body — its language, who edited it last, and its " +
        "URL in the app, which only members of this workspace can open. To let somebody outside " +
        "the workspace read it, a person in the workspace opens the page in DiagramZu and uses " +
        "its Share button, which mints a public read-only link. For a long document prefer " +
        "`outline: true` (the heading tree, with an anchor per heading) and then " +
        "`section: '<heading text or anchor>'` for just the part you need.",
      inputSchema: {
        type: "object",
        properties: withSpace({
          id: { type: "string", description: "Page UUID" },
          outline: {
            type: "boolean",
            description:
              "Return only the heading tree — level, text and an anchor per heading — instead of the body. Use this first on a long page, then ask for one section.",
          },
          section: {
            type: "string",
            description:
              "Return only one section: a heading's exact text, or the anchor that `outline` printed for it. The section runs from that heading to the next heading of the same or a higher level, so sub-headings come with it. A heading text that fits more than one heading is refused — pass its anchor instead.",
          },
        }),
        required: ["id"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const c = await scoped(client, args);
      return pageResult(c, async () => {
        const id = String(args.id ?? "");
        if (!id) throw new Error("id is required");
        const wantOutline = args.outline === true;
        const wantSection = typeof args.section === "string" && args.section.trim() !== "";
        if (wantOutline && wantSection) {
          throw new Error(
            "Pass `outline: true` OR `section`, not both: the first asks what the page contains, " +
              "the second asks for one part of it.",
          );
        }
        const { page } = await c.getPage(id);
        const open = pageOpenLines(c, page.id);

        if (wantOutline) {
          const headings = pageOutline(page.body);
          const tree = headings.length
            ? headings
                .map(
                  (h) =>
                    `${"  ".repeat(h.level - 1)}${"#".repeat(h.level)} ${h.text}  (anchor: ${h.anchor})`,
                )
                .join("\n")
            : "(no headings)";
          return [
            `# ${page.title} — outline`,
            `Revision: ${page.revision}`,
            "",
            tree,
            "",
            ...open,
          ].join("\n");
        }

        if (wantSection) {
          const selector = String(args.section).trim();
          const res = pageSection(page.body, selector);
          if (!res.ok) {
            const list = res.headings
              .map((h) => `${"#".repeat(h.level)} ${h.text} (anchor: ${h.anchor})`)
              .join("; ");
            throw new Error(
              res.reason === "ambiguous"
                ? `More than one heading in this page is called "${selector}". Pass one of these ` +
                  `anchors instead: ${list}`
                : `This page has no section matching "${selector}". Its headings are: ` +
                  `${list || "(none)"}. Pass a heading's exact text or its anchor.`,
            );
          }
          return [
            `# ${page.title} › ${res.heading.text}`,
            `Revision: ${page.revision}`,
            "",
            res.text,
            ...open,
          ].join("\n");
        }

        const head = [
          `# ${page.title}`,
          `Revision: ${page.revision}`,
          `Language: ${page.lang}`,
          `Updated: ${page.updatedAt}`,
        ];
        const actor = pageActorLine(page);
        if (actor) head.push(actor);
        return [...head, "", page.body, "", ...open].join("\n");
      });
    },
  );

  server.registerTool(
    "create_page",
    {
      title: "Create page",
      annotations: { readOnlyHint: false, destructiveHint: false },
      description:
        "Create a Markdown page in the workspace — a design write-up, a decision record, a runbook, " +
        "the prose a diagram cannot carry. The title comes from the body (front-matter `title`, else " +
        "the first top-level `#` heading), so begin the body with a heading rather than passing " +
        "`title`. Embed a stored diagram by putting its id inside a fenced `diagramzu` block; an " +
        "inline `mermaid` block is for a throwaway sketch nobody will revisit. Returns the page's id, " +
        "its revision and its URL in the app, which only members of this workspace can open. To let " +
        "somebody outside the workspace read it, a person in the workspace opens the page in " +
        "DiagramZu and uses its Share button, which mints a public read-only link.",
      inputSchema: {
        type: "object",
        properties: withSpace({
          body: {
            type: "string",
            description:
              "The page's Markdown (≤100,000 chars, counted after line endings and Unicode are normalised — i.e. of the text you would read back).",
          },
          title: {
            type: "string",
            description:
              "Optional display name (≤200 chars). The BODY wins: front-matter `title` or a leading `#` heading overrides this, which is why writing the heading is the better habit.",
          },
          folderId: {
            type: "string",
            description:
              "Optional UUID of an existing folder to put the page in. Use list_folders to find one by name. Omit to place it at the workspace root.",
          },
          lang: {
            type: "string",
            description:
              "Optional language tag for the page's prose — en, ja, zh-TW, pt-BR. Letters and hyphens only. Omit to inherit front-matter `lang`, else your account's language.",
          },
        }),
        required: ["body"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const c = await scoped(client, args);
      return pageResult(c, async () => {
        if (typeof args.body !== "string" || args.body.trim() === "") {
          throw new Error(
            "`body` is required: a page is its Markdown. Start it with a `#` heading, which also " +
              "becomes the page's title.",
          );
        }
        const payload: { body: string; title?: string; folderId?: string; lang?: string } = {
          body: args.body,
        };
        if (typeof args.title === "string") payload.title = args.title;
        if (typeof args.folderId === "string") payload.folderId = args.folderId;
        if (typeof args.lang === "string") payload.lang = args.lang;
        const { page } = await c.createPage(payload);
        return [
          `Created page: ${page.id}`,
          `Title: ${page.title}`,
          `Revision: ${page.revision}`,
          ...pageOpenLines(c, page.id),
        ].join("\n");
      });
    },
  );

  server.registerTool(
    "update_page",
    {
      title: "Update page",
      annotations: { readOnlyHint: false, destructiveHint: true },
      description:
        "Update a Markdown page. EXACTLY ONE body mode, and `edits` is the one to reach for: each " +
        "edit replaces an `oldText` that must appear exactly once in the page, so a change to one " +
        "paragraph never sends — or silently reverts — the rest of the document. If somebody else " +
        "edits the page first, YOUR edits are re-applied on top of THEIR text, and the call is " +
        "refused outright if they changed the very span you are editing. The other " +
        "mode is `baseRevision` plus `body`, which replaces the whole document and needs the " +
        "revision get_page reported. Changing only metadata (title, folderId, lang) needs neither. " +
        "Returns the page's new revision and its URL in the app, which only members of this " +
        "workspace can open. To let somebody outside the workspace read it, a person in the " +
        "workspace opens the page in DiagramZu and uses its Share button, which mints a public " +
        "read-only link.",
      inputSchema: {
        type: "object",
        properties: withSpace({
          id: { type: "string", description: "Page UUID" },
          edits: {
            type: "array",
            description:
              "Targeted replacements, applied in order. Each `oldText` must match exactly once in the page as it then stands — zero or several matches refuses the whole call and writes nothing, naming the edit that failed. Do not pass `baseRevision` with this: the server's revision is read and re-read for you.",
            items: {
              type: "object",
              properties: {
                oldText: {
                  type: "string",
                  description:
                    "The exact text to replace, copied from get_page. Include enough surrounding text to make it unique in the page.",
                },
                newText: { type: "string", description: "What to put in its place. May be empty to delete the span." },
              },
              required: ["oldText", "newText"],
              additionalProperties: false,
            },
          },
          baseRevision: {
            type: "number",
            description:
              "The revision the replacement body is based on, from get_page. Required with `body`, forbidden with `edits`. If the page moved on since, the write is refused rather than applied on top.",
          },
          body: {
            type: "string",
            description:
              "A complete replacement body (≤100,000 chars). Needs `baseRevision`. Prefer `edits` unless you are genuinely rewriting the whole document.",
          },
          title: {
            type: "string",
            description:
              "Rename the page (≤200 chars). Ignored while the body carries front-matter `title` or a leading `#` heading — rename by editing the heading instead.",
          },
          folderId: {
            type: "string",
            description: "Move the page into this folder (UUID). Use list_folders to look one up.",
          },
          lang: {
            type: "string",
            description:
              "Change the page's language tag — en, ja, zh-TW, pt-BR. Letters and hyphens only.",
          },
          createVersion: {
            type: "boolean",
            description:
              "If true, take a named snapshot of the page as it is now BEFORE applying the change, so a human can get the previous text back. Use it when you are rewriting substantially.",
          },
          versionLabel: {
            type: "string",
            description: "Optional label for that snapshot (max 80 chars).",
          },
        }),
        required: ["id"],
        additionalProperties: false,
      },
    },
    async (args) => {
      const c = await scoped(client, args);
      // Declared in the HANDLER's scope, not inside run(): the failure
      // footnote below is a sibling of run(), and it has to be able to see
      // whether the snapshot POST actually went out.
      let snapshotId: string | undefined;
      return pageResult(c, async () => {
        const id = String(args.id ?? "");
        if (!id) throw new Error("id is required");

        const hasBody = typeof args.body === "string";
        const hasEdits = args.edits !== undefined && args.edits !== null;

        // A `baseRevision` an agent stringified ("3") falls through
        // `typeof === "number"` and would be reported as MISSING, which sends
        // it looking for the wrong bug. A whole-number string is
        // accepted; anything else that is present says what it must be.
        const baseRevisionGiven = args.baseRevision !== undefined && args.baseRevision !== null;
        let baseRevision: number | undefined;
        if (typeof args.baseRevision === "number") {
          baseRevision = args.baseRevision;
        } else if (typeof args.baseRevision === "string" && /^\d+$/.test(args.baseRevision.trim())) {
          baseRevision = Number(args.baseRevision.trim());
        } else if (baseRevisionGiven) {
          throw new Error(
            "`baseRevision` must be a number — the revision get_page reported, e.g. 3. Nothing was written.",
          );
        }
        const hasBase = baseRevision !== undefined;

        // THE MODE RULE, enforced here rather than in the schema: `buildServer`
        // hands `inputSchema` to the client untouched and never validates
        // `tools/call` arguments against it, so a `oneOf` would document the rule
        // to clients that happen to validate and enforce it on nobody. Both
        // field descriptions state it, and this is what makes it true.
        if (hasBody && hasEdits) {
          throw new Error(
            "Pass EXACTLY ONE body mode: `edits` for targeted replacements, or `baseRevision` plus " +
              "`body` to replace the whole page. Both were given, so nothing was written.",
          );
        }
        if (hasBody && !hasBase) {
          throw new Error(
            "Replacing the whole body needs `baseRevision`, the revision get_page reported, so that " +
              "a change somebody else made in the meantime is refused rather than overwritten. " +
              "Nothing was written.",
          );
        }
        if (hasEdits && hasBase) {
          throw new Error(
            "Do not pass `baseRevision` with `edits`: the edits mode reads the page's revision " +
              "itself, and re-reads it if another writer lands first. Nothing was written.",
          );
        }

        // Metadata rides along with either mode, or travels alone.
        const meta: { title?: string; folderId?: string; lang?: string } = {};
        if (typeof args.title === "string") meta.title = args.title;
        if (typeof args.folderId === "string") meta.folderId = args.folderId;
        if (typeof args.lang === "string") meta.lang = args.lang;

        if (!hasBody && !hasEdits && Object.keys(meta).length === 0) {
          throw new Error(
            "Nothing to update. Pass `edits`, or `baseRevision` + `body`, or at least one of " +
              "title, folderId or lang.",
          );
        }

        // `baseRevision` with NEITHER body mode would be accepted and then
        // dropped on the floor, so a metadata-only PATCH would look to the
        // agent like a guarded write and not be one: go-api neither checks nor
        // bumps `revision` for a title, folder or lang change (card 162). An
        // agent that believed otherwise would think it had been protected from
        // a concurrent edit it was never protected from.
        if (hasBase && !hasBody && !hasEdits) {
          throw new Error(
            "`baseRevision` only applies to a BODY write, and this call changes only metadata. " +
              "A title, folder or lang change never checks or bumps the page's revision, so there " +
              "is nothing for it to guard — drop it, or pass `body` with it. Nothing was written.",
          );
        }

        const label = typeof args.versionLabel === "string" ? args.versionLabel : undefined;
        const wantSnapshot = args.createVersion === true;

        // A `versionLabel` without `createVersion` would be accepted and
        // silently dropped, so an agent that asked for a LABELLED checkpoint
        // would get no checkpoint at all and be told the write succeeded.
        // REFUSED rather than implying `createVersion: true`: implying it would
        // write a snapshot row nobody asked for and spend one of the fifty.
        if (label !== undefined && !wantSnapshot) {
          throw new Error(
            "`versionLabel` labels the snapshot that `createVersion: true` takes, and " +
              "`createVersion` was not set — so no snapshot would be taken and the label would be " +
              "dropped. Pass `createVersion: true` as well, or drop the label. Nothing was written.",
          );
        }
        const notes: string[] = [];

        // The snapshot is a SEPARATE call that must precede the write, because
        // card 162's PATCH takes no snapshot flags (and decodes with
        // DisallowUnknownFields, so sending one is a 400). If it is refused the
        // whole call is refused: the agent asked for the previous text to be
        // kept, and writing without it loses exactly what it wanted kept.
        const snapshot = async () => {
          if (!wantSnapshot) return;
          const { version } = await c.createPageSnapshot(id, label);
          snapshotId = version.id;
        };

        let page: Page;
        let versionId: string | undefined;

        if (hasEdits) {
          const edits = parseEdits(args.edits);
          const got = await c.getPage(id);
          let body = applyEditsOrRefuse(got.page.body, edits, "first");
          let base = got.page.revision;
          await snapshot();
          // D1(b)4–5 — THE ONE RETRY, written as a BOUNDED loop whose budget is
          // named once (PAGE_EDIT_ATTEMPTS: the first write plus one retry). The
          // retry proceeds ONLY if every `oldText` still matches exactly once in
          // the NEW body — applyEditsOrRefuse("retry") is what refuses
          // otherwise, and a refusal writes nothing. A second retry is
          // deliberately unavailable: an unbounded loop here is a write race
          // nobody outside can see, and the honest answer to a page that keeps
          // moving is to hand it back to the agent.
          for (let attempt = 1; ; attempt++) {
            try {
              const res = await c.patchPage(id, { baseRevision: base, body, ...meta });
              page = res.page;
              versionId = res.versionId;
              break;
            } catch (e) {
              const isConflict =
                e instanceof DiagramzuApiError &&
                e.status === 409 &&
                e.token === "revision_conflict";
              if (!isConflict || attempt >= PAGE_EDIT_ATTEMPTS) throw e;
              // The 409's own `current` is the exact state that refused the
              // write — body and revision out of ONE snapshot, with no window
              // between reading the text and naming the revision it belongs to.
              // Card 162 sends it precisely so a client needs no second round
              // trip; a re-GET is the fallback for an API that did not.
              const fresh = conflictCurrent(e) ?? (await c.getPage(id)).page;
              body = applyEditsOrRefuse(fresh.body, edits, "retry");
              base = fresh.revision;
              notes.push(
                "Another writer changed the page first, so YOUR edits were re-applied on top of " +
                  "THEIR text. Their change is intact and yours is in; nothing was overwritten.",
              );
            }
          }
          notes.unshift(`Applied ${edits.length} edit${edits.length === 1 ? "" : "s"}.`);
        } else if (hasBody) {
          await snapshot();
          const res = await c.patchPage(id, {
            baseRevision: baseRevision as number,
            body: args.body as string,
            ...meta,
          });
          page = res.page;
          versionId = res.versionId;
        } else {
          await snapshot();
          const res = await c.patchPage(id, { ...meta });
          page = res.page;
          versionId = res.versionId;
        }

        const lines = [
          `Updated page: ${page.id}`,
          `Title: ${page.title}`,
          `Revision: ${page.revision}`,
          ...notes,
        ];
        // Either snapshot is worth naming: the one the agent asked for, and the
        // one go-api took by itself when the writer changed.
        if (snapshotId) lines.push(`Snapshot: ${snapshotId}`);
        if (versionId && versionId !== snapshotId) lines.push(`Snapshot: ${versionId}`);
        lines.push(...pageOpenLines(c, page.id));
        return lines.join("\n");
      },
      // Every refusal after the snapshot names it. `snapshotId` is
      // read when the failure is explained, so it is set only if the POST
      // really landed.
      () =>
        snapshotId
          ? `NOT quite nothing, though: the named snapshot \`${snapshotId}\` you asked for WAS ` +
            `taken before this attempt and is still there. The page's TEXT is unchanged; what was ` +
            `spent is one of its fifty named versions. Retry WITHOUT createVersion — you already ` +
            `have the checkpoint — or delete that snapshot in DiagramZu if you do not want it.`
          : null,
      );
    },
  );
}
