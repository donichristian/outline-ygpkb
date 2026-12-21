# server/storage/ — database, Redis, files

Infrastructure singletons around Sequelize, ioredis, file backends and
request-scoped state. No `index.ts` barrel; import each module directly.

## Where to look

| File | Role |
|---|---|
| `database.ts` | `sequelize`, `sequelizeReadOnly`, `createDatabaseInstance`, `createMigrationRunner`, `migrations`, `checkConnection`, `optionalWrite`, `retryOnUniqueConstraintError`, error guards. |
| `redis.ts` | Default `RedisAdapter` singleton. |
| `transaction.ts` | `afterCommit(transaction, callback)`; walks to the root transaction, runs immediately when there is no transaction. |
| `LockHelper.ts` | `acquire`/`tryAcquire` advisory locks held for a transaction; skips when no transaction. |
| `files/index.ts` | Default `FileStorage`; instantiates only the configured backend (`LocalStorage` or `S3Storage`). |
| `files/LocalStorage.ts` / `S3Storage.ts` | Local filesystem and S3 storage backends. |
| `requestContext.ts` | `AsyncLocalStorage` request context. |
| `QueryHelper.ts` | `escapeLike`, `likeContains`, `whereToSql`. |
| `utils.ts` | `getConnectionName` — process/service-aware connection labels for Postgres and Redis. |

## Conventions

- Read queries use `sequelizeReadOnly` where acceptable; it falls back to the
  primary when no read URL is configured and in tests.
- Schedule post-commit side effects with `afterCommit`; nested transactions are
  savepoints, so it registers on the root transaction. Callback errors
  propagate to `commit()` callers.
- `LockHelper` requires a transaction; use `utils/MutexLock` for
  non-transaction or external-service serialization.
- `files/index.ts` chooses one backend at import time from `env.FILE_STORAGE`.
- `S3Storage` lazily requires `@aws-sdk/*` so local deployments never load its
  native CRT binding.
- Database tests use the shared `outline-test` DB and may call
  `monkeyPatchSequelizeErrorsForTests`.

## Anti-patterns

- Do not import `sequelize` from a barrel or create a second Sequelize
  instance; use `database.ts` exports.
- Do not register post-commit hooks without `afterCommit`; the raw
  `transaction.afterCommit` suppression lives only in `transaction.ts`.
- Do not expect `LockHelper` to serialize work outside a transaction.
- Do not eagerly import `@aws-sdk/*` from shared storage paths.
