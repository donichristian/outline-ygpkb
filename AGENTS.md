# PROJECT KNOWLEDGE BASE

**Generated:** 2026-12-21T01:55:35Z
**Commit:** 4b0be15a9d
**Branch:** development

## OVERVIEW

Fork of [Outline](https://github.com/outline/outline) with local Windows-native
development tooling. React 19 SPA + Koa/Sequelize/Bull server + shared
ProseMirror editor. Fork features include AI chat, MCP tools, Hermes/KB
integrations, and Telegram commands.

## STRUCTURE

```
outline-ygpkb/
├── app/          React SPA (MobX, react-router v5, styled-components) → "~"
├── server/       Koa + Sequelize + Bull backend (RPC API, services, queues)
├── shared/       Cross-runtime editor, types, utils → "@shared"
├── plugins/      24 integrations + translations-only enterprise dir
├── scripts/      Windows launchers + copy-i18n.mjs
├── docs/         17 fork guides + upstream docs
├── .oxlint/      10 custom lint plugins
├── .claude/      verify-outline skill only
├── .github/      13 workflows + templates
├── build/        GENERATED — never edit or commit
├── server/migrations/  plain JS migrations
└── __mocks__/    shared test mocks
```

## WHERE TO LOOK

| Task | Location | Notes |
|------|----------|-------|
| Frontend feature/bug | `app/` | Load `app/AGENTS.md`; feature docs in `app/editor/`, `app/components/Sidebar/`, `app/scenes/Document/`, `app/utils/`, `app/hooks/`, `app/components/AIChat/`. |
| API endpoint | `server/routes/api/` | RPC `POST /api/<resource>.<action>`; see `server/routes/api/AGENTS.md`, `server/routes/api/ai/`, `server/routes/api/documents/`. |
| Middleware / presenter | `server/middlewares/`, `server/presenters/` | Koa factories and response shapers. |
| DB model / soft delete | `server/models/` | Sequelize; see `server/models/AGENTS.md` and `server/models/helpers/AGENTS.md`. |
| Multi-step write | `server/commands/` | Cross-model create/move/import/delete orchestration. |
| Authorization | `server/policies/` | Cancan-style abilities; authorize before data access. |
| Background jobs | `server/queues/` | Bull tasks + processors; see `server/queues/tasks/` and `server/queues/processors/`. |
| Logging / storage | `server/logging/`, `server/storage/` | Logger/StatsD/Sentry; Sequelize/Redis/file storage. |
| MCP tools | `server/mcp/` | Scope-gated MCP server/tools/skills. |
| Shared editor | `shared/editor/` | ProseMirror; child docs in `shared/editor/lib/`, `shared/editor/nodes/`, `shared/editor/queries/`, `shared/editor/commands/`. |
| Shared utils/types/styles | `shared/utils/`, `shared/types/`, `shared/styles/` | Cross-runtime helpers, type barrel, design tokens. |
| Third-party integration | `plugins/` | 24 integrations with server and client halves; see `plugins/AGENTS.md`. |
| AI chat (fork) | `server/routes/api/ai/`, `app/components/AIChat/` | AG-UI SSE chat; `docs/AI-CHAT.md`. |

Docs: `docs/TECHNICAL-GUIDE.md`, `docs/ARCHITECTURE.md`, `docs/NON-TECHNICAL-GUIDE.md`, `docs/AI-CHAT.md`, `docs/KB-INTEGRATION-CONTRACT.md`, `docs/HERMES-INTEGRATION.md`, `docs/HERMES-OUTLINE-ARCHITECTURE.md`, `docs/FOUNDATION-ARCHITECTURE.md`, `docs/SERVICES.md`, `docs/DEPLOYMENT.md`, `docs/TELEGRAM-COMMANDS.md`, `docs/FRONTMATTER-PLAN.md`, `docs/SECURITY.md`.

## CODE MAP

| Symbol | Type | Location | Refs | Role |
|--------|------|----------|------|------|
| `AIChatPanel` | component | `app/components/AIChat/AIChatPanel.tsx` | — | 1659 LOC; fork chat panel. |
| `Editor` | component | `app/editor/index.tsx` | — | 1354 LOC; ProseMirror shell; builds schema from `shared/editor/nodes/index.ts`. |
| `useDocumentSave` | hook | `app/scenes/Document/hooks/useDocumentSave.ts` | — | 407 LOC; draft/save lifecycle and auto-delete rules. |
| `AIChatContext` | context | `app/components/AIChat/` | — | Panel state and pending prompts. |
| `aiChat` | protocol | `app/utils/aiChat.ts` | — | 581 LOC; AG-UI wire protocol helpers. |
| `aiChatSession` | presenter | `server/presenters/aiChatSession.ts` | — | AI chat session response shape. |

## CONVENTIONS

- TypeScript strict; no `any`, prefer `interface`, named exports, JSDoc on exported functions/classes, curly braces, early returns; preserve smart quotes.
- React: function components + hooks, `handle*` handlers, styled-components, ARIA/semantic HTML. Persistent layout/sidebar/command bar: use `useLocationSelector` or `history.location`, not `useLocation`. Stable props for memoized/`observer` rows; no new arrays/objects/JSX per render. Do not read `ref.current` in render; use callback ref state. Lazy `useState` initializer for observables.
- MobX: stores in `app/stores/`, business logic in stores; `computed` over render math; `useComputed` for narrow values; `observable.map` for key membership; row lookups must not scan `orderedData`; root context values stable, expose changing values as getters.
- Sequelize: transactions for multi-table writes; replace arrays/JSON attributes instead of mutating; reload in tests; schedule transaction-dependent background work from `afterCommit` non-fatally.
- API routes thin; validate with `validate` + zod; shape via presenters. No `apiContext` middleware; `validate()` sets `ctx.input`, `transaction()` sets `ctx.transaction`.
- Auth policies before data access; JWTs authenticate, `AuthenticationType` records method; account email/passkey routes require `AuthenticationType.APP`; API keys cannot change login credentials/authenticators.
- Real-time: Y.js over WebSocket; bulk deletes load models in transaction and delete with request context; do not persist viewer-specific unfurls in shared mentions.
- Errors: custom classes in `server/errors.ts`; no sensitive leaks; sanitize URLs in ProseMirror `toDOM`; CSRF/rateLimiter on sensitive endpoints; never plaintext secrets.
- Dependencies: `yarn`; scoped `resolutions` (`pkg@npm:^range`); account linking exact case-insensitive email within workspace.
- Redis: `Redis.ephemeralClient` for request-path caches, rate limits, locks. Performance: React.memo, pagination, indexes, caching, lazy routes/components.

## ANTI-PATTERNS (THIS PROJECT)

- Never create new documentation markdown files; only `AGENTS.md` knowledge-base files are exception.
- Never hand-edit `shared/i18n/locales/`; extract with `yarn build:i18n`.
- Never edit or commit `build/`.
- Never import `addRowBefore`/`addColumnAfter` directly from `prosemirror-tables`; use `shared/editor/commands/table.ts` wrappers.
- Never use `lodash`; use `es-toolkit`.
- Never use `any`; avoid `unknown` unless necessary.
- Never static-import `@tanstack/*` under CJS server build; use lazy dynamic imports.
- Never add secrets to `server/presenters/env.ts` (stringified into client HTML).
- Never use `useLocation` in components that stay mounted across navigation.
- Never run bare `yarn format`; format only touched files.
- Do not create new test directories; tests are colocated.
- Do not assume pre-commit hook ran; it does not run in this checkout.

## UNIQUE STYLES

- Branch hierarchy: `main` → `development` → feature branches (`fix/*`, `feat/*`); PRs target `development`; `main` mirrors upstream/release.
- Windows-native dev: no Docker/WSL/POSIX shell; use `yarn`, not Makefile. App at http://localhost:3050, Vite at 3051. Start with `.\scripts\dev-start.ps1` or `yarn dev:watch`; verify with `.\scripts\dev-check.ps1`; stop/reset with `yarn dev:stop` / `yarn dev:reset`; set `NODE_ENV=development` for `yarn db:migrate`.
- `enableScripts: false`: pre-commit hook and `postinstall` do not run; run `yarn lint`, `yarn format:check`, `yarn build:i18n` manually; run `yarn patch-package` after fresh install.
- Path aliases `~/*`, `@server/*`, `@shared/*`; duplicated in `tsconfig.json`, `vitest.config.mts`, `vite.config.mts` (`~` and `@shared` only), `.swcrc`; keep in sync.
- Legacy types file removed; import `@shared/types` (directory `shared/types/`). `shared/styles/breakpoint.ts` singular. `shared/schema.ts` is zod import schemas, not editor schema. `EDITOR_VERSION` 17.1.0.
- ProseMirror schema built at runtime in `app/editor/index.tsx` from `shared/editor/nodes/index.ts` (`basicExtensions`).
- Plugins: 25 dirs; 24 have a plugin manifest; `plugins/enterprise/` translations-only. Server hooks `ImportSchema`, `IntegrationSettings`, `InstanceUrl`; client hooks `Settings`, `Imports`, `Icon`.
- AI chat: `server/routes/api/ai/` + `app/components/AIChat/`; AG-UI SSE, grounding fail-closed, prompt fencing, tool allowlist/budget, persistence middleware, lazy TanStack imports; app models `AIChatSession`/`AIChatMessage`, root stores `aiChatSessions`/`aiChatMessages`, `AIChatContext` panel/pending prompts; wire protocol `app/utils/aiChat.ts`; contract `docs/AI-CHAT.md`.
- API is RPC-style `POST /api/<resource>.<action>`, not REST. Middleware chain in `server/routes/api/index.ts`: `requestContext` → `koa-body` → `cleanupMultipartFiles` → `coalesceBody` (`server/middlewares/coaleseBody.ts`) → `userAgent` → `requestTracer` → `apiResponse` → `apiErrorHandler` → `editor` → `verifyCSRFToken` → plugin `Hook.API` routers → built-in domain routers → catch-all `{/*path}` `NotFoundError("Endpoint not found")`. `installation` mounts only when `!env.isCloudHosted`; `developer` only when `env.isDevelopment`.
- Presenters: barrel `server/presenters/index.ts` exports 40 names; `server/presenters/env.ts`, `server/presenters/notification.ts`, `server/presenters/oauthAuthentication.ts`, `server/presenters/unfurl.ts` direct-path only; `server/presenters/env.ts` stringified into client HTML; heavy presenters traced with `spanName: "presenters"` (`server/presenters/document.ts`, `server/presenters/policy.ts`, `server/presenters/revision.ts`).
- Queues: four entry queues `globalEvents`, `processorEvents`, `websockets`, `tasks`; 72 job classes, 30 concrete processors; registry via `Hook.Task`/`Hook.Processor`. Logging: ~159 Logger importers; lazy dd-trace; Sentry/requestErrorHandler; sanitize.

## COMMANDS

```bash
yarn lint                # oxlint --type-aware over app server shared plugins
yarn lint:changed        # POSIX grep/xargs; fails on Windows
yarn format              # oxfmt write; never run bare for baseline noise
yarn format:check
yarn tsc --incremental false
yarn test path/to/x.test.ts
yarn test:app
yarn test:server
yarn test:shared
yarn build:server
yarn build:i18n
yarn db:migrate          # NODE_ENV=development required
yarn db:rollback
yarn db:reset
yarn db:create-migration --name my-migration
```

## NOTES

- Verify order: `yarn lint` → `yarn tsc --incremental false` → `yarn test <file>`. CI runs lint, tsc, app/shared tests, server migrate + sharded tests, actionlint, audit, bundle-size.
- Format/lint baseline has many pre-existing unformatted files and warnings; format/lint only touched files. `.oxlintrc.json` loads 10 custom plugins in `.oxlint/`; errors include `no-explicit-any`, `eqeqeq`, `curly`, `no-console`, `react-hooks/exhaustive-deps`, `typescript/no-floating-promises`, `typescript/consistent-type-imports`; ignored paths `build/**`, `node_modules/**`, `public/**`, `server/migrations/**`, `server/scripts/**`, `patches/**`, `*.d.ts`.
- Tests: Vitest projects `app`, `shared-node`, `shared-jsdom`, `server`, `server-shared`; server tests share module registry per worker; `// @vitest-isolate true` first line when using `vi.mock`/`vi.resetModules`; server tests need PostgreSQL + Redis (`outline-test`, `.env.test`); unhandled rejections do not fail tests; mocks in `__mocks__`; tests colocated.
- Windows shell: shell tool prepends CMD-style `set VAR=value && ...`, which PowerShell 5.1 cannot parse; invoke git via a Node shim that spawns `git` with args, not bare `git` in that shell; `gh` works directly.
- Windows dev: app http://localhost:3050, Vite 3051; start `.\scripts\dev-start.ps1` or `yarn dev:watch`; first compile ~2 min; verify `.\scripts\dev-check.ps1`; stop/reset `yarn dev:stop` / `yarn dev:reset`; use `yarn`, not Makefile (Docker assumptions).
- Pre-commit hook does not run (`enableScripts: false`, no installed husky shims, `core.hooksPath` unset); run lint/format/i18n manually; `postinstall` skipped, run `yarn patch-package` after fresh install.
- `docs/` holds 17 fork-specific guides; `.claude/` contains only `.claude/skills/verify-outline/SKILL.md`; `scripts/` = `scripts/dev-start.ps1`, `scripts/dev-check.ps1`, `scripts/dev-stop.ps1`, `scripts/dev-reset.ps1`, `scripts/dev.js`, `scripts/copy-i18n.mjs`.
- `server/queues/tasks/`: 124 files (73 src); `server/queues/processors/`: 47 files (33 src); `server/logging/`: ~159 Logger importers.
