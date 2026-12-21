# app/components/ — shared component library

Reusable, feature-agnostic UI used across scenes. Feature-specific components
live inside their scene (`app/scenes/<X>/components/`), not here.

## Structure

Flat `.tsx`/`.ts` files for primitives (`Button.tsx`, `Input*.ts*`, `Flex.tsx`,
`Text.ts`, `Table.tsx`, `Modal.tsx`, `Tooltip.tsx`, `Toasts.tsx`, `Lightbox.tsx`,
`Theme.tsx`, `WebsocketProvider.tsx`) plus feature folders:

`Avatar/` · `AIChat/` · `Collection/` · `CommandBar/` · `DocumentExplorer/` ·
`DragAndDrop/` · `EmojiDialog/` · `Export/` · `HoverPreview/` · `IconPicker/` ·
`Icons/` · `List/` · `LoadingIndicator/` · `Menu/` · `Notifications/` ·
`OAuthClient/` · `primitives/` · `Reactions/` · `Sharing/` · `Sidebar/` ·
`SplitView/` · `Tabs/` · `Template/` · `TemplatizeDialog/`

Only some folders carry a barrel: `Sidebar/index.ts` re-exports `./App`; `Menu/`
and `Avatar/` have none, and `Avatar/index.ts` omits `AvatarWithHoverCard` /
`Initials` — import those by file path.

## Conventions

- Function components + hooks; event handlers named `handle*`.
- styled-components only, co-located in the `.tsx`. Import from `primitives/`
  for base controls.
- Wrap in `observer()` (mobx-react) when reading stores.
- Import React only when used directly (react-jsx runtime).
- `Sidebar/` is the largest subfolder (57 files, 8664 LOC) — the app's primary
  nav; drag logic in `Sidebar/hooks/useDragAndDrop.tsx` (678).
- Shared drag primitives (`useDragRef`, `useDropRef`) live in `DragAndDrop/`;
  feature code composes them instead of calling HTML5 DnD directly.

## Hot files (edit carefully)

`Lightbox.tsx` (1347) · `AIChat/AIChatPanel.tsx` (1659) · `Table.tsx` (1068) ·
`WebsocketProvider.tsx` (996) · `Sidebar/hooks/useDragAndDrop.tsx` (678) ·
`Sidebar/components/StarredLink.tsx` (551) · `Sidebar/App.tsx` (530) ·
`Sidebar/components/DocumentLink.tsx` (412)
