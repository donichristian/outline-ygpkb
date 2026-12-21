# shared/utils/ — cross-runtime helpers

94 files of framework-agnostic helpers shared by `app/` and `server/`. There is
no barrel; import the specific file (`@shared/utils/urls`).

## Structure

Grouped by concern, not folders:

- URLs/text: `urls.ts`, `UrlHelper.ts`, `string.ts`, `markdown.ts`, `rtl.ts`
- Dates/time: `date.ts`, `time.ts`, `parseNaturalLanguageDate.ts`, `timers.ts`
- Slugs/parsing: `parseDocumentSlug.ts`, `parseCollectionSlug.ts`,
  `parseMentionUrl.ts`, `parseTitle.ts`, `naturalSort.ts`
- Documents: `ProsemirrorHelper.ts`, `ProsemirrorDataHelper.ts`,
  `RevisionHelper.ts`, `LineDiffHelper.ts`, `tree.ts`
- Permissions/plans: `GroupPermissionHelper.ts`, `UserRoleHelper.ts`,
  `PlanHelper.ts`
- Files/data: `files.ts`, `Storage.ts`, `csv.ts`, `rfc6902/`
- UI/runtime: `browser.ts`, `keyboard.ts`, `IconLibrary.tsx`, `IconNames.ts`,
  `emoji.ts`, `lazyWithRetry.tsx`

## Where to look

| Task | Location |
|------|----------|
| Sanitize user URLs | `urls.ts` — `sanitizeUrl`, `sanitizeImageSrc`, `urlRegex` |
| Slugs and mention URLs | `parseDocumentSlug.ts`, `parseCollectionSlug.ts`, `parseMentionUrl.ts` |
| Markdown escaping/links | `markdown.ts` |
| Editor JSON / revisions | `ProsemirrorHelper.ts`, `RevisionHelper.ts` |
| Diffing documents | `LineDiffHelper.ts`, `rfc6902/` |
| Permission checks | `GroupPermissionHelper.ts`, `UserRoleHelper.ts` |
| Date parsing/formatting | `date.ts`, `parseNaturalLanguageDate.ts`, `time.ts` |
| File names/upload data | `files.ts`, `Storage.ts` |
| Platform/keyboard | `browser.ts`, `keyboard.ts` |
| Icons/emoji | `IconLibrary.tsx`, `IconNames.ts`, `emoji.ts` |

## Conventions

- Keep helpers runtime-agnostic; browser-only code lives in `.tsx` files or
  guards on `isBrowser`.
- Add a colocated `*.test.ts` beside non-trivial helpers.
- URL handling belongs in `urls.ts`; reuse the sanitizers instead of writing
  another scheme check.
- Adding a language updates `date.ts` plus `shared/i18n/index.ts`.

## Anti-patterns

- Do not add an `index.ts` barrel; direct imports keep server bundles small.
- Do not import React or app stores into non-`.tsx` helpers.
- Do not edit `rfc6902/` as if it were local code without checking its README.
- Do not create a second slug/URL parser for a new route.
