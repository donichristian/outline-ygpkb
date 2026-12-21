# server/models/helpers/ — domain helpers

Row-level domain helpers shared by models, commands, routes and MCP tools.
Stateless classes with static methods or plain exported functions. No
`index.ts` barrel — import each helper directly.

## Where to look

| File | Role |
|---|---|
| `DocumentHelper.tsx` | HTML/ProseMirror/markdown/plain-text conversion, previews, mentions, doc IDs, diff and document sorting. |
| `ProsemirrorHelper.tsx` | Server-side ProseMirror/Yjs state, HTML rendering, mentions, attachment URL signing, comments. |
| `Filters.ts` | Shared filter AST → Sequelize `WhereOptions` (`Op.iLike`/`Op.like`); duration dates only on `*At`/`*Date` fields; escapes LIKE values with `escapeLike`. |
| `NotificationHelper.ts` | Comment/collection/document notification recipients and unsubscribe filtering. |
| `NotificationSettingsHelper.ts` | Notification defaults and unsubscribe URL/token helpers. |
| `AttachmentHelper.ts` | Upload buckets, key parsing, ACL/expiry/preset mapping, archive additions. |
| `TextHelper.ts` / `TextBundleHelper.ts` | Signed attachment image URLs and text-bundle file layout. |
| `OKFHelper.ts` | OKF bundle version, reserved names, frontmatter, root index. |
| `AuthenticationHelper.ts` | OAuth provider names, email matching, team providers. |
| `HTMLHelper.ts` / `ImageHelper.ts` | Inline image limits/CSS and image type detection. |
| `FamiliarityHelper.ts` | User familiarity scores and ordering. |
| `ShareSubscriptionHelper.ts` / `SubscriptionHelper.ts` | Confirm and unsubscribe URLs plus signed tokens. |
| `IntegrationHelper.ts` | Analytics script source. |
| `owners.ts` | Owner ID validation/resolution and changeset diff. |

## Conventions

- `DocumentHelper` and `ProsemirrorHelper` are `.tsx` only because they import
  server React rendering; they export no components.
- Export style is mixed: default classes for most helpers, named exports and
  functions for `DocumentHelper`, `ProsemirrorHelper`, `Filters`, `TextHelper`,
  `ImageHelper`, `FamiliarityHelper`, `owners`.
- `DocumentHelper` memoizes parsed nodes/comment marks in `WeakMap`s keyed by
  content/state; treat returned nodes as immutable.
- `ProsemirrorHelper` extends the shared helper and renders HTML through
  `renderToString` + `ServerStyleSheet` with an async publish queue
  (`htmlRenderQueue`/`runExclusive`).
- `Filters` builds the raw-SQL `ownerIds` fragment only after UUID validation
  and requires `teamId`.
- Tests are colocated `*.test.ts`; the three largest are `DocumentHelper`,
  `ProsemirrorHelper` and `Filters`.
