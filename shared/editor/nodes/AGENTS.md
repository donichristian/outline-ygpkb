# shared/editor/nodes/ — ProseMirror node extensions

42 node extension classes plus React node views. `index.ts` composes them into
the extension sets consumed by `ExtensionManager`; node order is load-bearing.

## Extension sets

- `inlineExtensions` — Doc, Paragraph, Text, Emoji, SimpleImage, marks
  (Link/Code/Bold/Italic/Underline/Strikethrough), History, TrailingNode,
  MaxLength, DateTime, HardBreak, DeleteNearAtom, ColorSwatchPreview
- `listExtensions` — CheckboxList/Item, BulletList, OrderedList, ListItem
- `tableExtensions` — TableCell, TableHeader, TableRow, then Table last
- `basicExtensions` — inline + list + HeadingPrefix (paste handling only)
- `richExtensions` — full node/mark set; containers and tables last
- `withComments(nodes)` — prepends Mention and Comment

## Structure

- `Node.ts` — base class for all node extensions
- `ReactNode.ts` — base for React-rendered node views
- `Doc.ts`, `Paragraph.ts`, `Text.ts`, `Heading.ts`, `Blockquote.ts`
- Lists: `BulletList.ts`, `OrderedList.ts`, `ListItem.ts`, `CheckboxList.ts`,
  `CheckboxItem.ts` (+ view files)
- Code: `CodeBlock.ts`, `CodeFence.ts` (+ `CodeFenceView.ts`)
- Media: `Image.tsx`, `SimpleImage.tsx`, `Video.tsx`, `Attachment.tsx`,
  `Embed.tsx`, `Math.ts`, `MathBlock.ts`
- Tables: `Table.ts`, `TableRow.ts`, `TableCell.ts`, `TableHeader.ts`,
  `TableView.ts`
- Inline/special: `Emoji.tsx`, `Mention.tsx`, `Notice.tsx`, `ToggleBlock.ts`
  (+ view), `HorizontalRule.tsx`, `HardBreak.ts`

## Where to look

| Task | Location |
|------|----------|
| New node extension | `Node.ts`, then add to `index.ts` |
| React node view | `ReactNode.ts`, `*View.ts(x)` |
| Code block/fence | `CodeFence.ts`, `CodeFenceView.ts` |
| Toggle/collapsible | `ToggleBlock.ts`, `ToggleBlockView.ts` |
| Tables | `Table.ts`, `TableView.ts`, cell/row/header files |
| Images/video/embeds | `Image.tsx`, `Video.tsx`, `Embed.tsx` |

## Conventions

- React-rendered nodes use `.tsx`; plain schema nodes use `.ts`.
- Add every node to the right set in `index.ts`; do not instantiate it ad hoc.
- Keep container/table nodes last so inner key handlers register first.
- Sanitize `href`/`src` in `toDOM`; `toDOM` writes raw DOM.
- Node views receive the editor view; dispatch transactions instead of mutating.

## Anti-patterns

- Do not reorder `tableExtensions`; Table must stay after cell/header.
- Do not add a node to `richExtensions` without adding it to the correct list.
- Do not use `dangerouslySetInnerHTML` for user content.
- Do not import app stores into node modules.
