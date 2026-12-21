# server/ — Koa + Sequelize + Bull

Backend for the Outline fork. RPC-style API, soft-delete by default, audit
events on every write, Y.js collaboration, Bull queues.

## Entry points & boot

- `index.ts` — `ClusterManager` supervisor; `primary()` checks pending migrations + prints env, heavy graph loads lazily via `import("./main")`.
- `main.ts` — `start(id, disconnect)`: load plugins, Koa + http/https, `helmet`/`onerror`/rate limiter/`/_health`, then init each service in `env.SERVICES`.
- `services/` (lazily imported per mode): `web`, `worker`, `cron`, `collaboration` (`/collaboration`), `websockets` (`/realtime`), `admin`.
- `env.ts` — class-validator-validated config, single source of truth.

## Structure

```
server/
├── routes/       api/ (RPC), auth/, oauth/, mcp/, discovery/, app.ts → routes/api/AGENTS.md
├── models/       Sequelize models + base/ → models/AGENTS.md; helpers/ → models/helpers/AGENTS.md
├── commands/     Cross-model write workflows → commands/AGENTS.md
├── policies/     cancan-style abilities, one file per model → policies/AGENTS.md
├── presenters/   Serialize model → API shape; policy.ts serializes abilities
├── middlewares/  authentication, validate, transaction, rateLimiter, csrf, csp…
├── queues/       Bull tasks + processors → queues/AGENTS.md
├── services/     Bootable modes (web/worker/cron/collaboration/websockets/admin)
├── collaboration/ Hocuspocus Y.js extensions
├── storage/      database.ts (Sequelize + Umzug), redis.ts, files/ → storage/AGENTS.md
├── migrations/   66 incremental .js + baseline/ (270 old migrations squashed)
├── emails/       Templates + mailer.tsx → emails/AGENTS.md
├── utils/        54 source helpers, no barrel
├── mcp/, editor/ MCP tools/skills; server ProseMirror → mcp/, editor/ AGENTS.md
├── logging/      Logger, Metrics, Sentry, dd-trace tracer, sanitize → logging/AGENTS.md
├── scripts/      bootstrap, checkMigrations, one-off backfills (run from build/)
├── test/         Factories, fixtures, TestServer → test/AGENTS.md
└── converters/   Import/export formats (Docx, PDF, CSV, TextPack)
```

## Request flow (example: documents.create)

`routes/api/index.ts`: requestContext → koa-body → cleanupMultipartFiles →
coalesceBody → userAgent → requestTracer → **apiResponse** → **apiErrorHandler** →
editor → verifyCSRFToken → plugin `Hook.API` → domain routers. There is no
`apiContext` middleware; `validate(zodSchema)` sets `ctx.input`.
Per-route: `auth()` → `rateLimiter()` → `validate(zodSchema)` → `transaction()` →
handler → authorize → `commands/` fn → `present<Model>` + `presentPolicies`.

## Conventions

- **RPC, not REST**: `POST /api/<resource>.<action>`. Trust `routes/api/`.
- **Writes must thread a context**: use `model.saveWithCtx(ctx, …)` /
  `createWithCtx` / `destroyWithCtx` — raw `.save()/.create()` skips the audit
  `Event` row. Events need `ctx.state.transaction` and `ctx.ip`.
- **Authorize before data access** (`server/policies/`). Routes stay thin;
  logic goes in model methods or `commands/`.
- **Validate** with `validate(schema)` middleware; zod schemas in
  `routes/api/<resource>/schema.ts`. Shape responses with `presenters/`.
- **Soft delete everywhere** (`deletedAt`/`deletedById`); hard purge only via
  specific commands/tasks.
- Errors: custom classes in `errors.ts`; never leak sensitive detail.

## Gotchas

- `build/` is generated — never edit/commit; `yarn build:server` compiles
  `server/`, `shared/`, `plugins/`. Migrations are plain `.js` (no build step).
- `db:migrate` requires `NODE_ENV=development`; tests share a module registry
  per worker — `vi.mock`/`vi.resetModules` tests start with `// @vitest-isolate true`.
- `.oxlintrc.json` bans `fetch-with-proxy`, `node-fetch`, `passport`, `lodash`,
  `date-fns/*` subpaths; models may not use class-validator decorators outside
  `models/validators`.

## Hot files

`routes/api/documents/documents.ts` · `models/Document.ts` (1949) ·
`models/Collection.ts` (1666) · `models/helpers/ProsemirrorHelper.tsx` ·
`models/helpers/DocumentHelper.tsx` · `env.ts` (1160) · `types.ts` (712)

## Commands

`yarn test:server` (TZ=UTC; needs Postgres+Redis on 127.0.0.1, DB `outline-test`, `.env.test`) ·
`yarn lint` (oxlint --type-aware) · `yarn build:server` · `yarn db:migrate` (NODE_ENV=development)
