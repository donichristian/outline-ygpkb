# server/routes/api/documents/ — document lifecycle API

Largest API resource: 29 `POST /api/documents.*` endpoints in `documents.ts`,
with schemas and deprecated-parameter shims in `schema.ts`. Index re-exports
the router (`export { default } from "./documents"`).

## WHERE TO LOOK

| Area | Endpoints / files |
|------|-------------------|
| Listing & filters | `documents.list`, `archived`, `deleted`, `viewed`, `drafts`, `search`, `search_titles`, `insights`; filter helpers in `schema.ts` + `@server/models/helpers/Filters` |
| Content lifecycle | `create`, `info`, `update`, `move`, `duplicate`, `templatize`, `archive`, `delete`, `restore`, `unpublish`, `import`, `export`, `empty_trash` |
| Membership | `add_user`, `remove_user`, `add_group`, `remove_group`, `memberships`, `group_memberships`, `users`, `documents` |
| Commands | writes delegate to `server/commands/document{Creator,Updater,Mover,Duplicator,Restorer,PermanentDeleter,Loader}` |
| Helpers | `DocumentHelper`, `ProsemirrorHelper`, `TextBundleHelper`, `SearchProviderManager` |
| Tests | `documents.test.ts` + `__snapshots__/` (very large; use targeted `-t` runs) |

## CONVENTIONS

- `filters` uses an ISO 8601 duration (e.g. `"P7D"`) per filter field. Legacy
  top-level params (`userId`, `collectionId`, `parentDocumentId`, `statusFilter`,
  `dateFilter`, `documentId`, `editMode`/`append`, `apiVersion`) are
  deprecated; `schema.ts` rejects combining `filters` with them and transforms
  `append` into `editMode` for backward compatibility.
- `expandDocumentIdInFilter` resolves `documentId` leaves, authorizing each
  referenced document before expanding children into an `id in [...]` filter.
  Never bypass that authorization when adding a new filterable field.
- Search and list handlers authorize the collection/user scope before querying;
  `authorize(user, "readDocument", collection)` gates collection-scoped reads.
- `documents.export` streams a zip via `streamZipResponse` and honors
  `getClientAbortSignal(ctx)`; `documents.import` consumes multipart uploads
  (size limits set in `api/index.ts`).
- Responses go through `presentDocument` / `presentDocuments` +
  `presentPolicies`. `asData` (and thus `data` vs legacy fields) depends on
  `x-api-version >= 3` in `ctx`.
- Soft delete uses `archive`/`delete`; `empty_trash` is permanent removal via
  `documentPermanentDeleter`.

## ANTI-PATTERNS

- Do not add new top-level query params to schemas; add fields to `filters` and
  the filter helper instead.
- Do not read `ctx.request.body` directly — every handler uses `validate()`.
- Do not skip `authorize` for document ids derived from filters or parent ids.
- Do not change an existing endpoint key (`documents.info`, etc.); `ApiClient`
  and the app depend on exact names.
- Do not weaken schema deprecation checks or remove legacy transforms without a
  migration of client callers.
