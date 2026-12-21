# shared/editor/commands/ — ProseMirror command factories

Commands and command middleware used by keymaps, menus, and toolbar buttons.
26 files; each exports a curried command that returns `false` when it cannot run.

## Structure

- `table.ts` — table row/column/cell commands and wrappers over
  `prosemirror-tables`; the only sanctioned table-command entry point
- `toggleBlock.ts`, `toggleBlockType.ts`, `toggleList.ts`, `toggleMark.ts`,
  `toggleWrap.ts`, `toggleCheckboxItems.ts`
- `codeFence.ts` — enter/backspace/indent/arrow handling inside fences
- `link.ts`, `addMark.ts`, `comment.ts` — mark/comment commands
- `insertFiles.ts` — upload + insert attachments/images
- `pasteIntoListItem.ts`, `backspaceToParagraph.ts`, `clearNodes.ts`,
  `deleteEmptyFirstParagraph.ts`
- `collapseSelection.ts`, `selectAll.ts`, `selectBlockLikeVertically.ts`,
  `toggleAspectRatioLock.ts`
- `README.md` — command conventions and examples

## Where to look

| Task | Location |
|------|----------|
| Table operations | `table.ts` |
| Toggle block/list/mark | `toggleBlock.ts`, `toggleList.ts`, `toggleMark.ts` |
| Code fence behavior | `codeFence.ts` |
| Link/comment marks | `link.ts`, `comment.ts` |
| File insertion | `insertFiles.ts` |
| Paste into list | `pasteIntoListItem.ts` |
| Selection helpers | `collapseSelection.ts`, `selectAll.ts` |

## Conventions

- Signature: `(state, dispatch?, view?) => boolean`; return `false` and do not
  dispatch when the command is not applicable.
- Use `chainTransactions` and `closeHistory` from `editor/lib` so one user
  action is one undo step.
- Table commands must go through `table.ts` wrappers, never direct
  `addRowBefore`/`addColumnAfter` imports.
- Keep commands UI-free; menus/keymaps decide when to call them.
- Add a colocated `*.test.ts` for selection-sensitive behavior.

## Anti-patterns

- Do not mutate `state` or `state.doc` directly.
- Do not import `prosemirror-tables` row/column commands in features; the lint
  rule bans it outside `table.ts`.
- Do not dispatch twice for one logical action.
- Do not read the DOM or app stores from a command.
