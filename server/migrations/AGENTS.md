# server/migrations/ — Sequelize migrations

66 plain-JS migrations plus the squashed baseline. Loaded by `umzug` through
`server/storage/database.ts` and by `sequelize-cli` (`.sequelizerc` points
here). Ignored by oxlint — files are executed as-is, no build step.

## Structure

```
migrations/
├── 20260104155140-baseline-schema.js   baseline schema (no-op marker)
├── 2026*.js                             incremental migrations, timestamped
└── baseline/
    ├── migrations.json                 270 squashed migration names
    └── schema.sql                      full baseline DDL (~2.5k lines)
```

## Conventions

- Each file is CommonJS: `module.exports = { up: async (queryInterface, Sequelize) => {...}, down: async (...) => {...} }`.
- Names are `YYYYMMDDHHMMSS-description.js`; timestamps sort lexically and must
  be newer than every existing file.
- Migrations run against Postgres via `queryInterface.sequelize.query` for raw
  DDL (indexes, triggers, tsvector limits) and `queryInterface.*` for schema
  helpers.
- Never edit a migration that has shipped; add a new incremental one instead.
- `baseline/` is a squash record of 270 pre-fork migrations — do not hand-edit
  `schema.sql` or `migrations.json`.
- Data migrations that touch encrypted data have a companion script under
  `server/scripts/` (`reset-encrypted-data.ts`), not a migration.

## Commands

```bash
NODE_ENV=development yarn db:migrate      # apply pending
yarn db:rollback                          # roll back last
yarn db:reset                             # drop + migrate
yarn db:create-migration --name my-migration
```

CI runs `yarn sequelize db:migrate` before server tests. `NODE_ENV=development`
is required or the env validator fails (it only reads `.env.development`).

## Anti-patterns

- Do not run migrations from tests or application code; boot only checks
  pending migrations (`server/scripts/checkMigrations.ts`).
- Do not put secrets, environment-specific values or user data in migrations.
- Do not delete the baseline marker file — fresh databases depend on the
  squashed baseline, existing ones on incremental history.
