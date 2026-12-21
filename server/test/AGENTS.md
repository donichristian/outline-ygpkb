# server/test/ — test infrastructure

Shared harness for server integration tests: factories, fixtures and boot
helpers. Import from `@server/test/...` or relative paths.

## Where to look

| File | Role |
|---|---|
| `factories.ts` | 41 `build*` factories persisting real Sequelize rows (`buildUser`, `buildAdmin`, `buildTeam`, `buildCollection`, `buildDocument`, `buildDraftDocument`, `buildComment`, `buildAttachment`, …). |
| `TestServer.ts` | Default `TestServer` (`listen`, `fetch(path, user?, opts?)`, `close`); caches session tokens per user in a `WeakMap`; boots the real Koa app on port 0. |
| `support.ts` | `getTestServer`, `getTestProxy`, `setSelfHosted`/`setCloudHosted`, `mockTaskSchedule`, `withContext`, zip/form helpers, `buildMockContext`. |
| `McpHelper.ts` | OAuth MCP bootstrapping, request headers and response parsing helpers. |
| `setup.ts` / `setupMocks.ts` | Vitest setup; mocks ioredis, Bull, dd-trace, AWS/S3, `franc`, msw; pre-populates `requireDirectory`. |
| `msw.ts` / `globalTeardown.ts` / `stub-openai-sse.mjs` | Network mock server, global teardown, OpenAI SSE stub. |
| `fixtures/` | Sample documents, archives, bundles and generated DB fixtures. |

## Conventions

- Factories create real DB rows; tests should build only what they assert.
- `withContext(user, fn)` supplies request context for model writes; use
  `createContext({ ip })` when building a bare context.
- `getTestServer()` registers `afterAll(close)` — call once per test file that
  needs the HTTP surface.
- `McpHelper` bootstraps OAuth users/scopes and parses MCP responses for tool
  tests.
- `TestServer.ts` and `McpHelper.ts` disable `no-restricted-imports` locally
  for `node-fetch`; keep exceptions local.

## Anti-patterns

- Do not hard-code ports or production URLs; use `TestServer` and
  `getTestProxy`.
- Do not bypass factories with raw model writes in shared fixtures.
- Do not rely on unhandled rejections failing a test — the suite ignores them
  (`dangerouslyIgnoreUnhandledErrors: true`); assert awaited promises directly.
