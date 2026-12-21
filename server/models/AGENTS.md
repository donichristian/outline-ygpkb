# server/models/ — Sequelize models

Sequelize via `sequelize-typescript`. Models carry schema, row-level domain
logic, scopes, lifecycle hooks, and audit-event emission.

## Base hierarchy (`base/`)

- `Model.ts` (659) — extends `sequelize-typescript` `Model`. Adds
  `saveWithCtx/updateWithCtx/destroyWithCtx/restoreWithCtx/createWithCtx/
  findOrCreateWithCtx`, `findAllInBatches`, and a `changeset` getter. Its
  `@AfterCreate/@AfterUpdate/@AfterDestroy` hooks call `insertEvent` → writes an
  `Event` row (needs `context.transaction` + `context.ip`).
- `IdModel.ts` — UUID v4 PK `id` + `createdAt`/`updatedAt`.
- `ParanoidModel.ts` — adds `deletedAt` + `deletedById` (soft delete is the norm).
- `ArchivableModel.ts` — adds `archivedAt` + `isArchived`.

## Registration

`models/index.ts` re-exports 40 concrete models (NOT `base/`).
`storage/database.ts` does `import * as models` and passes `Object.values(models)`
to `new Sequelize({...})`, so `sequelize-typescript` registers them; access via
`sequelize.models.document` inside hooks. `sequelizeReadOnly` (read replica) is
skipped in tests.

## Structure

```
models/
├── base/         Model / IdModel / ParanoidModel / ArchivableModel
├── helpers/      Domain logic (DocumentHelper, ProsemirrorHelper, Filters…) → helpers/AGENTS.md
├── decorators/   @Changeset (@SkipChangeset), @CounterCache, @Encrypted, @Deprecated
├── validators/   class-validator decorators — the only place they are allowed
├── oauth/        OAuthClient / OAuthAuthentication (ParanoidModel),
│                 OAuthAuthorizationCode (IdModel); prefixes ol_sk_/ol_at_/ol_rt_
└── <Model>.ts    One file per model (Document, Collection, User, Team, …)
```

## Membership models

`UserMembership` (legacy `user_permissions` table) and `GroupMembership` carry
`permission`, `sourceId` and optional `collectionId`/`documentId`. Hooks create
and destroy *sourced* memberships and run `checkLastAdminBeforeUpdate` /
`checkLastAdminBeforeDestroy`. Use `findOneForUpdate` inside a transaction;
`GroupMembership.findRootMembershipsForDocument` for document inheritance.
`@Changeset` records the diff (skip a field with `@SkipChangeset`), `@CounterCache`
maintains denormalized counters, and `@Encrypted` encrypts the column.

## Conventions

- **Always use the `*WithCtx` helpers for writes** — raw `.save()/.create()`
  skips the audit `Event` row. Set `ctx.state.transaction` (via `transaction()`
  middleware) and `ctx.ip`.
- **Soft delete** via `deletedAt`/`deletedById`; permanent purge only in
  dedicated commands/tasks.
- Multi-table writes need a Sequelize transaction threaded through every call.
- Model rows are shaped for the API by `../presenters/`, not in the model.

## Hot files

`Document.ts` (1949) · `helpers/ProsemirrorHelper.tsx` (1773) ·
`helpers/DocumentHelper.tsx` (1446) · `Collection.ts` (1666) · `User.ts` (965) ·
`helpers/Filters.ts` (626)

## Tests

Colocated `*.test.ts`. Server tests share a module registry — add
`// @vitest-isolate true` as the first line if the test uses `vi.mock` /
`vi.resetModules`.
