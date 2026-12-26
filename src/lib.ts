// Library entry for @diagramzu/mcp — the reusable, transport-agnostic surface
// consumed by the standalone remote MCP service (services/mcp-svc) and any other
// in-process host. The stdio CLI lives in ./index.ts (bin), which imports from
// here; importing this module has NO side effects (no env reads, no process.exit,
// no transport connect). CARD 247 added the ONE read it does make: ./version.ts
// reads this package's own `package.json` at import, which is a local file this
// package always ships beside its code — not env, not network, not state.
export { buildServer } from "./buildServer.js";
export { DiagramzuApiError, DiagramzuClient } from "./client.js";
export type {
  DiagramzuConfig,
  Actor,
  Diagram,
  DiagramSummary,
  FolderRow,
  DeckSummary,
  DeckSlideRef,
  DeckDetail,
  CreateDeckInput,
  UpdateDeckInput,
  Page,
  PageSummary,
  PageVersionRef,
  TokenSpace,
} from "./client.js";
export { registerTools } from "./tools.js";
// The single tools/list projection, so mcp-svc's static server card serves the
// same shape — title and hints included — as a live tools/list.
export { toolDescriptor } from "./registry.js";
export type { ToolHandler, ToolHints, ToolRegistry, ToolSpec } from "./registry.js";
export { applyPageEdits, normalizePageText, pageOutline, pageSection } from "./pageText.js";
export type { EditResult, PageEdit, PageHeading, SectionResult } from "./pageText.js";
export { SERVER_INSTRUCTIONS } from "./instructions.js";
// CARD 247 — the version `buildServer()` reports, exported so that mcp-svc's
// static server card serves the SAME number instead of its own literal.
export { SERVER_VERSION } from "./version.js";
export { resolveSpace, describeSpaces } from "./spaceResolver.js";
export type { SpaceResolution } from "./spaceResolver.js";
