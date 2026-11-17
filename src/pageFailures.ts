// Everything the four page tools need that is not a tool: the refusal/error
// split card 164 defined, the wrapper every page handler runs inside, and the
// argument validation for `update_page`'s `edits` mode. Moved out of tools.ts
// by card 235, unchanged.
//
// THE NAME UNDERSELLS THREE MEMBERS, deliberately. `pageOpenLines`,
// `pageActorLine` and `PAGE_LIST_CAP` are not failure mapping; they are page
// helpers with exactly one consumer. They are here rather than in a second page
// module because a `pageHelpers.ts` holding three short functions would add a
// file without adding a boundary, and here rather than private to
// tools/pages.ts because that file is already the largest of the six. The card
// named this file; the stretch is recorded rather than renamed away.
import type { DiagramzuClient, Page } from "./client.js";
import { DiagramzuApiError } from "./client.js";
import { applyPageEdits, type PageEdit } from "./pageText.js";
import { agentTokenName } from "./actor.js";
import { withSpaceFooter } from "./spaceScope.js";

// ── card 164: the page refusals ───────────────────────────────────────────────
//
// Card 162 defined stable error tokens precisely so this mapper exists
// (pages_write.go: "The MCP error mapper (slice 3) … will MATCH these strings").
// Each one becomes a sentence an agent can act on, and every one of them says
// NOTHING WAS WRITTEN — an agent that is unsure whether its write landed either
// retries (a second write) or tells a human the work is saved when it is not.
//
// TWO SHAPES, and the split is a judgement call worth stating:
//
//   `refusal` — the WORKSPACE or the DEPLOYMENT said no: a cap, a review
//   workspace, the kill switch, a rate limit. Returned as TEXT with the
//   workspace footer, exactly as `createRefusal` does for the diagram cap
//   (card 136). Retrying differently cannot help; the agent needs a sentence to
//   relay to a person who can act.
//
//   `error` — the CALL was wrong, or the page moved under it: an invalid `lang`,
//   a stale `baseRevision`, a conflict that survived the one retry. THROWN, so
//   the client sees a tool error rather than prose it might read as a success.
//   D1(b)5 asks for exactly that on the second 409.
//
// Anything else returns null and the caller rethrows: a mapper that swallows
// every failure is how a 500 becomes a confident lie.
type PageFailure = { refusal: string } | { error: string } | null;

/** "268435456" → "256 MiB", for a sentence a human will read. */
function mib(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MiB`;
}

function numberFrom(payload: Record<string, unknown> | undefined, key: string): number | null {
  const v = payload?.[key];
  return typeof v === "number" ? v : null;
}

/**
 * The CURRENT row a 409 carries (card 162's `writeRevisionConflict`), when it
 * carries one. This is what lets the `edits` retry re-apply against the new
 * body WITHOUT a second GET: the body and the revision come from the same
 * snapshot — the very state that refused the write — so there is no window
 * between reading the text and naming the revision it belongs to.
 */
export function conflictCurrent(err: unknown): { body: string; revision: number } | null {
  if (!(err instanceof DiagramzuApiError) || err.status !== 409) return null;
  const cur = err.payload?.current;
  if (!cur || typeof cur !== "object") return null;
  const { body, revision } = cur as { body?: unknown; revision?: unknown };
  if (typeof body !== "string" || typeof revision !== "number") return null;
  return { body, revision };
}

/** The revision a 409 reports as current, for the error sentence. */
function conflictRevision(err: unknown): number | null {
  return conflictCurrent(err)?.revision ?? null;
}

const CONFLICT_ADVICE =
  "Call get_page to read the current text and the new revision, then re-apply your change.";

/**
 * How many times `update_page`'s `edits` mode may PATCH: the first write plus
 * ONE retry (D1(b)5). Named so the budget is a single token rather than a shape
 * of control flow, and so a change to it is visible in a diff.
 */
export const PAGE_EDIT_ATTEMPTS = 2;

/**
 * The number of rows go-api's page list can return — `pageListLimit` in
 * services/go-api/internal/handlers/pages.go, which is a fixed `LIMIT 200` with
 * no cursor and no offset.
 *
 * Mirrored here ONLY to tell the agent when the list it is holding is full, so
 * "N pages" is never read as "the whole workspace". If the two ever drift, the
 * failure is a missing warning, never a wrong list — this number decides no
 * request and truncates nothing.
 */
export const PAGE_LIST_CAP = 200;

function explainPageFailure(err: unknown): PageFailure {
  if (!(err instanceof DiagramzuApiError)) return null;
  const token = err.token;

  if (err.status === 503 && token === "pages_disabled") {
    return {
      refusal:
        "Pages are switched off in this DiagramZu deployment right now, so nothing was written. " +
        "Reading existing pages still works. Ask whoever runs this deployment to turn Pages back on.",
    };
  }
  if (err.status === 402 && token === "page_limit") {
    const limit = numberFrom(err.payload, "limit");
    return {
      refusal:
        `This workspace has reached its ceiling of ${(limit ?? 10000).toLocaleString("en-US")} pages, ` +
        "so no page was created. Existing pages are unaffected. Delete pages the team no longer needs, " +
        "then try again. (Paying does not raise this ceiling — it is the same on every plan.)",
    };
  }
  if (err.status === 402 && token === "page_storage_limit") {
    const limit = numberFrom(err.payload, "limit");
    const used = numberFrom(err.payload, "used");
    return {
      refusal:
        `This workspace has used its page storage budget of ${limit === null ? "256 MiB" : mib(limit)}` +
        `${used === null ? "" : ` (about ${mib(used)} in use)`}, so nothing was written. ` +
        "The budget counts page bodies AND every stored version of them, so a workspace at the cap " +
        "cannot be edited at all — not even to make a page shorter — until something is deleted. " +
        "Deleting a page frees its history too.",
    };
  }
  if (err.status === 403 && token === "page_review_unsupported") {
    return {
      refusal:
        "This workspace reviews agent changes, and a page edit cannot be proposed for review yet, " +
        "so nothing was written. Create a new page with your draft instead, or ask a workspace " +
        "member to apply the change.",
    };
  }
  if (err.status === 409 && token === "named_version_limit") {
    const limit = numberFrom(err.payload, "limit");
    return {
      refusal:
        `This page already has the maximum of ${limit ?? 50} named snapshots, so nothing was written — ` +
        "the snapshot you asked for could not be taken, and the edit was not applied without it. " +
        "Delete a snapshot in DiagramZu, or call update_page again without createVersion.",
    };
  }
  if (err.status === 429) {
    // NEUTRAL wording. This mapper serves the reads as well, and a
    // write-specific "so nothing was written" on a rate-limited get_page tells
    // an agent its READ had failed to write something.
    return {
      refusal:
        "DiagramZu is rate-limiting page requests from this workspace for a moment, so this call " +
        "did nothing — nothing was read, and nothing was changed. Wait a few seconds and try again.",
    };
  }
  if (err.status === 409 && token === "revision_conflict") {
    const rev = conflictRevision(err);
    return {
      error:
        "Someone else changed this page" +
        (rev === null ? "" : ` (it is now revision ${rev})`) +
        `, so nothing was written. ${CONFLICT_ADVICE}`,
    };
  }
  if (err.status === 400 && /base_revision_required/.test(err.body)) {
    return {
      error:
        "A page's body write must say which revision it is based on, so nothing was written. " +
        "Call get_page and pass the revision it reports as `baseRevision`.",
    };
  }
  // Matched on go-api's exact token, not on the word appearing anywhere in a
  // 400. `decodePageWriteBody` answers literally "invalid lang"
  // (card 162); a different 400 that merely MENTIONS the field — an unknown-field
  // rejection, say — used to be explained as a malformed tag, which sends the
  // agent to fix something that is not wrong.
  if (err.status === 400 && /invalid lang/i.test(err.body)) {
    return {
      error:
        "`lang` must be a short language tag made of letters and hyphens — en, ja, zh-TW, pt-BR. " +
        "Nothing was written.",
    };
  }
  return null;
}

/**
 * The ONE wrapper every page tool's body runs inside.
 *
 * It does two things that must not be left to four copies: it appends the
 * workspace footer to EVERY outcome, success and refusal alike (card 160's
 * promise in SERVER_INSTRUCTIONS step 6, which `analyze_diagram` once broke),
 * and it applies the refusal/error split above. A validation error the handler
 * raises itself is not a `DiagramzuApiError`, so it passes straight through
 * with its own wording.
 */
export async function pageResult(
  c: DiagramzuClient,
  run: () => Promise<string>,
  /**
   * What a failure must ALSO say, decided when the failure happens rather
   * than up front.
   *
   * `update_page`'s `createVersion` takes a named snapshot BEFORE the write it
   * protects, so a refusal after that point is not "nothing happened": a row
   * was written and it spent one of the page's fifty named versions. Every
   * refusal said "nothing was written" regardless, so an agent reading it
   * would retry the identical call and burn another. The note comes from a
   * callback because only the handler knows whether the POST actually went out.
   */
  footnote?: () => string | null,
): Promise<{ content: { type: "text"; text: string }[] }> {
  const annotate = (msg: string): string => {
    const extra = footnote?.();
    return extra ? `${msg}\n\n${extra}` : msg;
  };
  try {
    return { content: [{ type: "text", text: withSpaceFooter(await run(), c) }] };
  } catch (e) {
    const explained = explainPageFailure(e);
    if (explained && "refusal" in explained) {
      return { content: [{ type: "text", text: withSpaceFooter(annotate(explained.refusal), c) }] };
    }
    if (explained && "error" in explained) throw new Error(annotate(explained.error), { cause: e });
    // A validation error the handler raised itself — an unmatched edit, a bad
    // argument — is rethrown with its own wording, but it still has to carry
    // the snapshot note: the RETRY refusal is precisely the path that leaves a
    // snapshot behind.
    const extra = footnote?.();
    if (extra && e instanceof Error) throw new Error(annotate(e.message), { cause: e });
    throw e;
  }
}

/** `Open (space members only): …` — the only URL a page tool prints. */
export function pageOpenLines(c: DiagramzuClient, id: string): string[] {
  return ["---", `Open (space members only): ${c.pageUrl(id)}`];
}

/** The one-line attribution a page's last write earns, or nothing. */
export function pageActorLine(page: Pick<Page, "updatedActor">): string | null {
  const name = agentTokenName(page.updatedActor);
  return name ? `Last updated by agent token \`${name}\`` : null;
}

/** The `edits` argument, validated into PageEdits or refused. */
export function parseEdits(raw: unknown): PageEdit[] {
  if (!Array.isArray(raw)) throw new Error("`edits` must be an array of {oldText, newText}.");
  if (raw.length === 0) {
    throw new Error(
      "`edits` is empty, so there is nothing to apply and nothing was written. Pass at least one " +
        "{oldText, newText}, or use baseRevision + body to replace the whole page.",
    );
  }
  return raw.map((e, i) => {
    const edit = e as { oldText?: unknown; newText?: unknown };
    if (typeof edit?.oldText !== "string" || typeof edit?.newText !== "string") {
      throw new Error(
        `edits[${i}] must have string \`oldText\` and \`newText\`. Nothing was written.`,
      );
    }
    return { oldText: edit.oldText, newText: edit.newText };
  });
}

/**
 * Apply the edits or REFUSE, with the index and the count in the message.
 *
 * `where` distinguishes the first attempt from the retry, because the remedy
 * differs: on the first attempt the agent's `oldText` never matched the page it
 * just read, which is its own mistake to fix; on the RETRY the text matched a
 * moment ago and another writer has since changed that very span — the one case
 * where proceeding would destroy somebody else's edit.
 */
export function applyEditsOrRefuse(body: string, edits: PageEdit[], where: "first" | "retry"): string {
  const res = applyPageEdits(body, edits);
  if (res.ok) return res.text;
  const tail =
    where === "retry"
      ? `The page changed under you; nothing was written. ${CONFLICT_ADVICE}`
      : "Nothing was written. Call get_page, copy the exact text you mean to replace " +
        "(including its surrounding lines if it is not unique), and try again.";
  if (res.reason === "empty") {
    throw new Error(`edits[${res.index}] has an empty \`oldText\`, which would match anywhere. ${tail}`);
  }
  if (res.reason === "noop") {
    // REFUSED, not skipped: skipping it would let the other edits
    // through while the agent believed all of them applied, which is the quiet
    // half-write this mode exists to prevent.
    throw new Error(
      `edits[${res.index}]'s \`newText\` is identical to its \`oldText\`, so it changes nothing — ` +
        `but sending it would still write a new revision, move the page's last editor to you, and ` +
        `invalidate the baseRevision anybody else is holding. Drop that edit, or fix its newText. ` +
        `Nothing was written.`,
    );
  }
  throw new Error(
    `edits[${res.index}]'s \`oldText\` matched ${res.count} times in the page; it must match ` +
      `exactly once. ${tail}`,
  );
}
