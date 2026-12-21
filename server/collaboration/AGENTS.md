# server/collaboration/ — Y.js (Hocuspocus) extensions

Realtime collaboration layer for documents: Hocuspocus extensions registered by
the `collaboration` service (`/collaboration` websocket endpoint). 17 files,
~2.1k LOC. Earned its own file: multi-extension pipeline with no `index.ts`.

## Where to look

| File | Role |
|---|---|
| `AuthenticationExtension.ts` | Authenticates the connection token; exposes `AuthorizationScope`; sets the user on context. |
| `PersistenceExtension.ts` | Loads/stores Y.js state and drives document persistence side effects (e.g. `FlattenDocumentStateTask`). |
| `APIUpdateExtension.ts` | Applies programmatic updates as an API actor; also imported by `Document.ts` and flatteners. |
| `AwarenessIdentityExtension.ts` | Binds awareness (presence/cursor) identity to the authenticated user. |
| `ConnectionLimitExtension.ts` | Caps concurrent connections per document/user. |
| `SessionExtension.ts` + `sessions.ts` | Marks open sessions in Redis; `collaborationSessionKey`, `collaborationSessionExists`. |
| `EditorVersionExtension.ts` | Rejects or upgrades clients on editor schema version mismatch. |
| `ViewsExtension.ts` | Records document views from collaboration activity. |
| `LoggerExtension.ts` / `MetricsExtension.ts` | Collaboration logging and StatsD metrics. |
| `types.ts` | `withContext<T>` — document payload plus `{ user?, expiresAt? }` context. |
| `Procfile` | `web: yarn start --services=collaboration` (Heroku-style single-service boot). |

## Conventions

- Every extension is wired explicitly in `server/services/collaboration.ts`;
  there is no directory scan, so a new extension needs an explicit registration.
- Session presence is a Redis sorted set scored by expiry; each instance adds
  itself and refreshes its score.
- `collaborationSessionExists` fails **open** — a Redis read error is treated as
  "session open" so cleanup never races a live editor.
- Extensions that write documents must act through the same commands/model
  helpers as HTTP paths (context, transaction, audit events).
- Tests are colocated (`*.test.ts`) for extensions with branching behavior.

## Anti-patterns

- Do not read or write Y.js state outside the persistence extension; concurrent
  writers corrupt the document.
- Do not trust client-supplied user/scope data — only `AuthenticationExtension`
  establishes the actor.
- Do not import web service trees (routes, Koa middleware) from extensions; this
  runs in the collaboration process.
- Do not add a new extension without registering it and covering its auth or
  persistence branch with a test.
