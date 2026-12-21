# server/presenters/ — API response shapers

Plain functions that turn Sequelize models into client-facing JSON objects.
Presenters never authorize; permissions travel next to data via
`presentPolicies(user, models)` from `server/policies`.

## WHERE TO LOOK

| File | Role |
|------|------|
| `index.ts` | barrel exporting 40 presenters; default import `@server/presenters` |
| `document.ts` | `presentDocument(ctx, doc, options)` and `presentDocuments`; traced; large batch chunking |
| `policy.ts` | `presentPolicies` maps each model to `{ id, abilities: serialize(user, model) }`; traced |
| `revision.ts` | `presentRevision`; traced |
| `aiChatSession.ts` | `presentAIChatMessage`, `presentAIChatSession` |
| `user.ts`, `team.ts`, `group.ts`, `collection.ts`, `share.ts` | high-reference core shapes |
| `env.ts` | `presentEnv` — default export named `present`; stringified into HTML (see below) |
| `notification.ts`, `oauthAuthentication.ts`, `unfurl.ts` | intentionally NOT in the barrel; import by direct path |
| `__snapshots__/` | Jest/Vitest snapshots for `document`, `team`, `user`, `aiChatSession` tests |

## CONVENTIONS

- Default-export a function named `present<Model>`; tests import via
  `@server/presenters/<file>`. The name matters for stack traces and snapshots
  stack framing even though the barrel re-exports under its own alias.
- Signature: `(ctx: Context | undefined, model, options?)`. `ctx` may be
  `undefined` in secure-context/public paths; guard `ctx` before reading auth or
  `x-api-version`.
- Output is a plain object shaped for the API, including derived fields
  (permissions here are deliberately absent; abilities come from
  `presentPolicies`).
- Heavy presenters wrap with `traceFunction({ spanName: "presenters" })`
  (`document.ts`, `policy.ts`, `revision.ts`).
- `presentDocuments` processes in batches of `PRESENT_BATCH_SIZE = 10` and
  yields with `setImmediate` between batches to keep the event loop responsive.
- Export every new presenter from `index.ts` unless it is one of the four
  direct-import-only files above (those expose internal/env details not meant
  for broad use).
- `presentDocument` options: `isPublic`, `shareId`, `includeText`,
  `includeData`, `includeUpdatedAt`, `includeCommentCount`, `backlinkIds`.
  Enable `includeCommentCount` only when required — it is a Redis lookup per call.
  `asData` is true when `ctx` is absent or `x-api-version >= 3`.

## ANTI-PATTERNS

- Never put secrets or private config in `env.ts`: the entire returned object is
  stringified into the HTML exposed to the client.
- Do not serialize Models directly or return Sequelize instances; always go
  through a presenter, and never read `presenters/env.ts` expecting all env keys.
- Do not re-implement abilities inside presenters — call `presentPolicies`.
- Do not import presenters from models or policies; direction is models →
  presenters, never the reverse.
