# server/mcp/ — MCP server tools and skills

Model Context Protocol surface for external clients. `createMcpServer` builds
a fresh server per request; `server/routes/mcp/` mounts the HTTP transport.
Tools are filtered by OAuth scopes.

## Where to look

| File | Role |
|---|---|
| `index.ts` | `createMcpServer(origin, scopes, guidance?)`: server metadata, capabilities, icons resource, instructions, tool registration, skills. |
| `tools/*.ts` | Registration modules: `attachmentTools`, `collectionTools`, `commentTools`, `documentTools`, `fetchTool`, `revisionTools`, `templateTools`, `userTools`. |
| `skills/index.ts` | `skillsExtensionId` (`io.modelcontextprotocol/skills`) and `skillResources`; four `SKILL.md` guides under `skills/`. |
| `util.ts` | `getActorFromContext`, `buildAPIContext`, presenters (`presentCollection`, `presentDocument`, `presentTemplate`), breadcrumbs/share URLs, `success`/`error`, `withTracing`. |

## Behavior

- Every tool checks `AuthenticationHelper.canAccess(permission, scopes)`
  before `registerTool`; unpermitted tools are not advertised.
- Results use `success()` / `error()` envelopes and `toolErrorCode`; reads use
  presenters and breadcrumb helpers to return stable IDs, paths and URLs.
- Capabilities are static: `listChanged: false`, `subscribe: false`, and
  `maxToolInputElements: 1000`.
- Default instructions tell clients not to start document markdown with an H1,
  to send HTML with media as `format: "html"` (never convert to markdown or
  upload HTML as an attachment), and to prefer `editMode: "patch"` for document
  updates (`replace` overwrites the whole document).
- Every tool module and utility has a colocated `*.test.ts`.

## Anti-patterns

- `withTracing` logs identifiers and timing only — never tool arguments,
  document content or prompt text.
- Do not bypass the scope gate or call a model write without a request context.
- Do not duplicate route permission checks in tool handlers; call the shared
  `authorize*` helpers and build API context via `getActorFromContext` /
  `buildAPIContext`.
- Do not inline skill bodies into TS; skills are disk-loaded Markdown files with
  YAML frontmatter.
