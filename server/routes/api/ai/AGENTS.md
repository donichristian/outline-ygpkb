# server/routes/api/ai/ — streaming AI chat (fork feature)

AG-UI over SSE chat backed by TanStack AI. Two routers composed by
`ai/index.ts`: `ai.ts` (streaming `ai.chat`) and `aiSessions.ts`
(`ai.sessions.create|list|delete`, `ai.messages.list`). Client lives under
`app/`; see `docs/AI-CHAT.md`.

## WHERE TO LOOK

| File | Role |
|------|------|
| `ai.ts` | `ai.chat` route, stream setup, persistence, scope refusal (largest file) |
| `aiSessions.ts` | session CRUD + message listing; keyset pagination |
| `middleware.ts` | turn persistence, tool-call digest, stream validation, error codes |
| `schema.ts` | zod schemas + limits (`AiChatMaxMessages=50`, `AiChatMaxMessageLength=8000`, `AiChatMaxSessionTitleLength=200`, `AiChatMaxSessions=100`) |
| `enabled.ts` | `assertAiChatEnabled(user)`; `logAiChatGroundingState` once per boot |
| `scope.ts` | grounding/out-of-scope probe (`findUngroundedReason`, `OutOfScopeRefusal`) |
| `tools.ts` | server tool allowlist (`search_workspace`, `fetch_document`, `recommend_documents`), tool-call budget |
| `prompt.ts` | system prompts, retrieved-data fence sentinels (`RETRIEVED_DATA_START/END`) |
| `adapter.ts`, `tanstack.ts` | LLM adapter config; lazy dynamic TanStack imports |
| `messages.ts` | legacy message text extraction |

## CONVENTIONS

- Every handler calls `assertAiChatEnabled(user)` first (throws `NotFoundError`).
- Auth is explicit: `auth({ type: [AuthenticationType.APP] })`. Session routes
  add `validate(...)` and a `rateLimiter`, then `transaction()` for mutations.
  `ai.chat` has no transaction; persistence happens inside the persistence
  middleware after streaming.
- Body alias: `sessionId ?? threadId`. Session ownership is resolved before
  streaming via `findOwned`; a foreign or missing session returns a JSON
  `NotFoundError`, never a stream. `threadId` only looks up an owned session,
  never creates one. No session → stateless turn.
- Per-(user, session) in-flight lock uses a Redis token equal to the turn's
  `runId`; release only if the token still matches.
- `AiChatSchema` is `.passthrough()`; only `user`/`assistant` roles accepted;
  `reasoning` in the body is ignored.
- Grounding fails closed: `findUngroundedReason` returns `empty prompt` /
  `no matching document` / `no_grounded_docs` / `search failed` / undefined.
  `AI_CHAT_GROUNDING` env can disable the probe, not the security checks.
- `OutOfScopeRefusal` is stored as a constant for tests, but `ai.ts` must INLINE
  the literal in its `t()` call so i18next extraction sees it. Do not replace
  that literal with the constant.
- Tool calls: allowlist is defined server-side; a per-turn `ToolCallBudget` is
  clamped to `[1, 40]` (`DefaultMaxToolCalls = 12`, `MaxToolCalls = 40`);
  `loadServerTools()` is memoized and frozen; never merge client-provided tools.
- TanStack AI / provider SDKs are loaded lazily through `tanstack.ts`
  (memoized dynamic imports, string-built so `.swcrc` CJS rewrite does not
  force a static require). Provider wire bytes never enter persisted turns.
- Persistence middleware rebuilds user/assistant turns from events; incomplete
  streams use `IncompleteStreamCode` / `PersistenceFailedCode` /
  `UpstreamUnavailableCode`, `fenceThirdPartyText`, `validateAnswerCitations`.

## ANTI-PATTERNS

- Never `import "@tanstack/*"` statically anywhere under this directory (server
  build is CommonJS; see `tanstack.ts`).
- Never leak existence of another user's session; ownership failures are 404.
- Never use `append`/`editMode` or other legacy documents params here; this
  endpoint does not touch documents routes.
- Never bypass grounding (except the explicit env switch) or store raw provider
  frames / unsafe third-party text without fencing.

## TESTS

Colocated, large suites; first line must be `// @vitest-isolate true` in
mocked-module tests. Some tests inspect source literals (e.g. the inlined
refusal) — preserve the literal.
