# server/utils/ — shared backend utilities

Stateless helpers for auth, files, queues, plugins, networking and process
lifecycle. 55 source files; no `index.ts` barrel, import directly as
`@server/utils/<Name>`. Subdirs: `oauth/`, `decorators/`,
`requestFilteringAgent/`, `__mocks__/`.

## Where to look

| File | Role |
|---|---|
| `PluginManager.ts` | `PluginPriority`, `Hook`, `Plugin`, `pluginEntryPointGlob`, `PluginManager`; loads server plugins and hooks. |
| `lazyRegistry.ts` / `fs.ts` | `createLazyRegistry`; `requireDirectory` auto-load (used by queues) plus filename helpers. |
| `MutexLock.ts` | In-process/Redis mutex locks (`acquire`, `using`, `tryUsing`, retry settings); transaction counterpart is `storage/LockHelper`. |
| `CacheHelper.ts` | Redis-backed cache wrapper. |
| `ClusterManager.ts` / `ShutdownHelper.ts` | Worker supervision and ordered shutdown. |
| `ZipHelper.ts` / `RequestHelper.ts` / `koa.ts` | Zip walking, request/file/SSE helpers. |
| `crypto.ts` / `jwt.ts` / `csrf.ts` | Token hashing, JWT payloads, CSRF. |
| `oauth/` + OAuth helpers | OAuth client, metadata/interface helpers, signed state, proxy agents. |
| `RateLimiter.ts` / `SearchProviderManager.ts` | Redis rate limits and search provider selection. |
| `environment.ts` / `args.ts` / `ip.ts` | File secrets, CLI args, IP normalization. |
| `BaseSearchProvider.ts` / `BaseIssueProvider.ts` / `GroupSyncProvider.ts` | Extension base classes. |

## Conventions

- Export style is mixed: most modules use named exports, 12 non-test files use
  default exports (`RateLimiter`, `ZipHelper`, `SearchProviderManager`,
  `OAuthClient`, …).
- Heavy optional deps in `environment.ts`, `slugify.ts`, `fs.ts` and
  `PluginManager.ts` use lazy `require` with targeted oxlint suppressions; keep
  them lazy to avoid startup cost.
- Tests are colocated `*.test.ts`, with `server/utils/__mocks__/` for manual
  mocks (`MutexLock`).
- `PluginManager.ts` logs plugin loading only in the master process, not in
  forked workers.

## Anti-patterns

- Do not add an `index.ts` barrel; keep direct imports.
- Do not eagerly convert lazy `require` sites to top-level imports.
- Do not broaden existing lint suppressions (`no-require-imports`,
  `no-explicit-any` generic workarounds, upstream typing `@ts-expect-error`s).
