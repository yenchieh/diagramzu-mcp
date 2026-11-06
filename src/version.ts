/**
 * CARD 247 — THE ONE STATEMENT OF THIS PACKAGE'S VERSION.
 *
 * Two places publish `serverInfo.version` to MCP clients, and before this card
 * each carried its own `"0.0.1"` literal while `package.json` said `0.1.1`:
 *   - `buildServer()` (./buildServer.ts), which is what a live `initialize`
 *     returns, over stdio and through services/mcp-svc alike;
 *   - mcp-svc's static server card (`/.well-known/mcp/server-card.json`),
 *     which reads this constant through this package's `exports`.
 * Neither holds a version literal any more, so the card cannot drift from
 * `initialize`, and `pnpm version` is the only way either number moves.
 *
 * WHY `createRequire` AND NOT A JSON IMPORT. Three runtimes have to agree:
 * vitest on this TS source, the `tsc` output mcp-svc's image runs, and the
 * published npm tarball.
 *   - `import pkg from "../package.json" with { type: "json" }` does not build:
 *     this package's tsconfig sets `rootDir: "src"`, and a file outside it in
 *     the program is TS6059; its `moduleResolution: "Node"` does not take
 *     import attributes either.
 *   - `require.resolve("@diagramzu/mcp/package.json")` — self-reference by
 *     name — is ERR_PACKAGE_PATH_NOT_EXPORTED: the `exports` map publishes `.`
 *     only, and widening it to expose the manifest is a published API change
 *     for an internal read.
 *   - A build-time step (writing a generated version.ts) adds a generator that
 *     the vitest lane, which never builds, would then have to run too.
 * `../package.json` is the same file in all three because `src/` and `dist/`
 * are siblings exactly one level under the package root, and the tarball keeps
 * `package/package.json` beside `package/dist/` (npm always packs the
 * manifest; `files` carries `dist`). Under mcp-svc's workspace symlink Node
 * resolves the realpath, and `../` from the real `dist/` is the real package
 * root — the same path a registry install takes.
 *
 * The read is VALIDATED rather than defaulted: a fallback literal would be the
 * second source of truth this card exists to remove, and `undefined` reaching
 * `serverInfo.version` is exactly the silent wrong answer that is worse than a
 * loud failure at import.
 */
import { createRequire } from "node:module";

const manifest = createRequire(import.meta.url)("../package.json") as {
  version?: unknown;
};

if (typeof manifest.version !== "string" || manifest.version.length === 0) {
  throw new Error(
    "@diagramzu/mcp: package.json carries no `version` string, so serverInfo.version has nothing to report.",
  );
}

/** `@diagramzu/mcp`'s own version, read from its `package.json` at import. */
export const SERVER_VERSION: string = manifest.version;
