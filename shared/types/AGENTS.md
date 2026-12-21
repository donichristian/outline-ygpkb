# shared/types/ — cross-runtime contracts

Shared enums, interfaces, and public API shapes used by `app/`, `server/`,
`shared/`, and `plugins/`. Import from the barrel: `@shared/types`.

## Structure

`index.ts` re-exports 15 modules. Grouped by concern:

- `auth.ts` — `UserRole`, `Scope`, `AuthenticationType`, `Client`
- `permissions.ts` — collection/document/group permission levels
- `plans.ts` — `Plan`, `PlanFeature`
- `user.ts` — preferences, sidebar sections, notification badge
- `team.ts` — team preferences, theme, TOC/email/comment settings
- `filters.ts` — search, sort, status, and date filters
- `notifications.ts` — subscription and notification event/channel types
- `integrations.ts` — integration types/services and settings shapes
- `unfurl.ts` — mention/unfurl resource and display types
- `prosemirror.ts` — JSON document/mark data and `TextEditMode`
- `attachments.ts`, `fileOperations.ts` — upload presets, import/export states
- `emoji.ts`, `navigation.ts`, `utility.ts` — emoji, sidebar tree, utility types

## Where to look

| Task | Location |
|------|----------|
| Auth roles/scopes | `auth.ts` |
| Document access checks | `permissions.ts` |
| Billing feature gates | `plans.ts` |
| User/team preferences | `user.ts`, `team.ts` |
| Search filters | `filters.ts` |
| Integration settings | `integrations.ts` |
| Link unfurls/mentions | `unfurl.ts` |
| Stored editor JSON | `prosemirror.ts` |
| Import/export state machines | `fileOperations.ts` |

## Conventions

- Types here are dependency-free: no imports from `app/`, `server/`, or plugins.
- Enums are runtime values; do not replace them with string unions when code
  persists or compares the value.
- Add a new module to `index.ts`; consumers import `@shared/types`, not files.
- Public shapes (`PublicTeam`, `PublicEnv`) define what may cross the API boundary.
- `ImportableIntegrationService` / `UserCreatableIntegrationService` are derived
  from `IntegrationService`; keep the const and type in sync.

## Anti-patterns

- Do not import server models or app stores to “reuse” a type here.
- Do not duplicate enum literals in app/server code; import the shared enum.
- Do not add runtime side effects beyond enum/const declarations.
- Do not deep-import a module when the barrel export exists.
