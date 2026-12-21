# app/editor/ — ProseMirror editor shell

App-side mounting of the shared ProseMirror editor. Schema, commands and most
node views live in `shared/editor/` (`shared/editor/AGENTS.md`); this folder
owns the React shell, the app-only extensions and the app node menus.

## Structure

- `index.tsx` (1354) — `Editor extends React.PureComponent` (mounted shell)
  plus `export default LazyLoadedEditor`. Import only from `~/components/Editor`
  elsewhere; a `~/editor` import outside this folder is an anti-pattern.
- `components/` (34 files, no barrel, no tests) — React chrome:
  `SuggestionsMenu.tsx` (1348), `FindAndReplace.tsx` (620),
  `TableFilterMenu.tsx` (562), `FloatingToolbar.tsx`, `BlockMenu.tsx`,
  `LinkEditor.tsx`, `MentionHoverMenu.tsx`, `SelectionToolbar.tsx`,
  `EditorContext.tsx`, `WithTheme.tsx`.
- `extensions/` (22 files) — app extensions appended by `withUIExtensions(nodes)`
  in `extensions/index.ts`: `PasteHandler.tsx` (737), `FindAndReplace.tsx` (727),
  `DragHandle.ts` (503), `CommentGutter.tsx`, `SmartText.ts`, `Multiplayer.ts`
  + `MultiplayerUndo.ts` (Y.js binding), `Keys.ts`.
- `menus/` (13 files) — per-node menu configs (`block`, `code`, `formatting`
  (507), `image`, `mention`, `notice`, `readOnly`, `table`, `tableCol`,
  `tableRow`, `video`, `attachment`) mapped by `menus/mapMenuItems.ts`.
- `plugins/` — `DragTarget.ts` (pointer drag target).

## Where to look

| Task | Location |
|------|----------|
| Mount/unmount, props, theme wiring | `index.tsx` |
| Add an app extension | `extensions/index.ts` (`withUIExtensions`) |
| Node menu items | `menus/<node>.tsx` + `menus/mapMenuItems.ts` |
| Shared schema and commands | `shared/editor/` |
| Y.js provider setup | `app/scenes/Document/components/MultiplayerEditor.tsx` |

## Conventions

- Extensions are ProseMirror plugins built from the shared helpers; keys and
  plugin ids come from `shared/editor`.
- `toDOM` writes raw DOM: wrap any user-controlled `href`/`src` in
  `sanitizeUrl()`.
- Table commands use the wrappers in `shared/editor/commands/table` — direct
  `addRow*`/`addColumn*` imports from `prosemirror-tables` are lint-banned.
- Tests colocated (`extensions/deburrWithMap.test.ts`); none in `components/`.

## Anti-patterns

- Do not define new schema nodes here — change `shared/editor/schema`.
- Do not inline menu items in components; extend `menus/*`.
- Do not import `~/editor` from scenes or components; use `~/components/Editor`.
