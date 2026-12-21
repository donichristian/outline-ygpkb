# shared/editor/queries/ — editor state introspection

Read-only helpers that answer questions about an `EditorState`, selection, or
resolved position. 30 files; no transactions, no React, no DOM.

## Structure

- `findParentNode.ts` — `findParentNode`, `findParentNodeClosestToPos`
- `findChildren.ts`, `findNearestPos.ts`, `findBlockInsertPos.ts`,
  `findCutAfterHeading.ts`, `findNewlines.ts`
- `isNodeActive.ts`, `isMarkActive.ts`, `isListActive.ts`, `isInCode.ts`,
  `isInHeading.ts`, `isInList.ts`, `isInNotice.ts`
- `getMarkRange.ts`, `getMarksBetween.ts`, `getCurrentBlock.ts`,
  `getParentListItem.ts`, `getDocumentHighlightColors.ts`
- `table.ts` — table role/selection/geometry queries
- `isAspectRatioLocked.ts`, `isInlineTransaction.ts`, `isPDFAttachment.ts`,
  `toggleBlock.ts`

## Where to look

| Task | Location |
|------|----------|
| Find ancestor node | `findParentNode.ts` |
| Active node/mark/list | `isNodeActive.ts`, `isMarkActive.ts`, `isListActive.ts` |
| Mark range at cursor | `getMarkRange.ts`, `getMarksBetween.ts` |
| Table selection/rect | `table.ts` |
| Insert position for a block | `findBlockInsertPos.ts` |
| Current block/list item | `getCurrentBlock.ts`, `getParentListItem.ts` |
| Code/heading/notice checks | `isInCode.ts`, `isInHeading.ts`, `isInNotice.ts` |

## Conventions

- Functions take `EditorState`, `Selection`, or `ResolvedPos` and return a
  boolean, range, node, or position; they never dispatch.
- `isNodeActive` treats `container_toggle` specially: active only inside its head.
- `exact` and `inclusive` options narrow mark/node matching; pass them explicitly.
- Table helpers rely on `CellSelection`/`selectedRect` and the custom
  `ColumnSelection`/`RowSelection` classes.
- Colocate `*.test.ts` beside non-trivial queries.

## Anti-patterns

- Do not dispatch a transaction from a query.
- Do not reimplement parent traversal; use `findParentNode`.
- Do not assume every mark/node exists in the schema.
- Do not add React hooks or DOM reads here.
