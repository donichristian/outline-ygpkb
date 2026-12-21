# shared/editor/lib/ — editor infrastructure

The machinery behind every editor extension: the `Extension` base class,
`ExtensionManager`, markdown parse/serialize, table/file/embed helpers, and the
Yjs multiplayer bridge. 66 files; no barrel — import the file directly.

## Structure

- `Extension.ts` — base class and `ExtensionType` (`node`/`mark`/`extension`)
- `ExtensionManager.ts` — builds schema, plugins, keymaps, input rules, menus
- `markdown/` — `rules.ts` (parse), `serializer.ts` (serialize), `normalize.ts`,
  `tableCell.ts`
- `table.ts` — table geometry/selection helpers
- `embeds.ts`, `DiagramsNetClient.ts` — embed registry and Diagrams.net client
- `FileHelper.ts`, `uploadPlaceholder.tsx` — uploads and placeholder nodes
- `ChangesetHelper.ts`, `changedDescendants.ts`, `chainTransactions.ts`,
  `closeHistory.ts` — history and transaction utilities
- `multiplayer.ts` — Yjs/WebSocket collaboration bridge
- `prosemirror-recreate-transform/` — rebasing transforms for remote changes
- `InputRule.ts`, `inputRules.ts`, `listInputRule.ts`, `markInputRule.ts`
- `Lightbox.ts`, `focusEditor.ts`, `headingToSlug.ts`, `trailingNode.ts`

## Where to look

| Task | Location |
|------|----------|
| Add an extension API | `Extension.ts` |
| Schema/plugin assembly | `ExtensionManager.ts` |
| Markdown round-trip | `markdown/rules.ts`, `markdown/serializer.ts` |
| Table helpers | `table.ts` |
| Embeds | `embeds.ts`, `DiagramsNetClient.ts` |
| File uploads | `FileHelper.ts`, `uploadPlaceholder.tsx` |
| Multiplayer/rebase | `multiplayer.ts`, `prosemirror-recreate-transform/` |
| History/transactions | `closeHistory.ts`, `chainTransactions.ts` |

## Conventions

- Extensions declare `schema`, `plugins`, `keys`, `inputRules`, `commands`,
  `toMarkdown`, `parseMarkdown`, `widget`, and `selectionToolbarMenus()`.
- `ExtensionManager` strips marks/nodes absent from the active schema; never
  assume an optional mark exists.
- Widgets are wrapped in MobX `observer` by `ExtensionManager`.
- Keep parsing and serialization symmetric; update both markdown files together.
- Add a colocated `*.test.ts` for transform/parse helpers.

## Anti-patterns

- Do not build a schema or plugin list outside `ExtensionManager`.
- Do not import `prosemirror-tables` row/column commands directly; use
  `editor/commands/table.ts`.
- Do not bypass `closeHistory` when a command should be undoable as one step.
- Do not assume browser globals on the server; guard DOM access.
