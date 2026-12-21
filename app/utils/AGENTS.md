# app/utils/ — non-React helpers

55 files (sources + colocated tests) plus `multiplayer/` and `__mocks__/`.
No `index.ts` barrel — deep-import (`~/utils/routeHelpers`).

## Where to look

| Task | File |
|------|------|
| RPC transport, batching, dedupe, auth errors | `ApiClient.ts` (578) — `client.post` |
| AI chat wire protocol and error mapping | `aiChat.ts` (581) |
| Paths, slugs, route urls | `routeHelpers.ts`, `urls.ts` |
| Client error classes | `errors.ts` |
| History singleton | `history.ts` |
| Translations and language | `i18n.ts`, `language.ts` |
| Analytics, telemetry, logging | `Analytics.ts`, `sentry.ts`, `Logger.ts` |
| CSRF and hostenv guards | `csrf.ts`, `isCloudHosted.ts`, `isTextInput.ts`, `isKeyboardWidget.ts` |
| IndexedDB cache, plugin and tool registry | `indexedDB.ts`, `PluginManager.ts`, `ModelContext.ts` |
| Document helpers | `emoji.ts`, `mention.ts`, `files.ts`, `date.ts`, `ImageHelper.ts`, `download.ts`, `splitView.ts`, `suppressView.ts`, `viewTransition.ts` |
| OAuth helper | `oauth.ts` |
| Multiplayer subfolder | `multiplayer/` (Y.js presence helpers) |

## Conventions

- Tests colocated `.test.ts` (`routeHelpers.test.ts`, `ApiClient.test.ts`,
  `aiChat.test.ts`) — `yarn test app/utils/<file>`.
- Every network call goes through `client` in `ApiClient.ts`; server failures
  surface as typed classes in `errors.ts`, never raw status strings.
- `aiChat.ts` owns streaming request/abort and maps stream errors to messages;
  components must not parse the raw stream.
- Dates go through `date.ts`; build document/collection/search paths only via
  `routeHelpers.ts`.
- `__mocks__/` holds shared test doubles.

## Anti-patterns

- Do not call `fetch` directly.
- Do not hand-build `/doc/<slug>` strings — use `routeHelpers`.
- Do not branch on HTTP status codes; catch the typed error class.
- Do not add a barrel `index.ts` here.
- Do not read env/config in a util — runtime config lives in `app/env.ts`.
