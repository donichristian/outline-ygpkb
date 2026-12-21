# app/components/Sidebar/ — primary navigation

57 files (8664 LOC): the app's left navigation tree — collections, documents,
shared/starred/drafts/archive links, drag-and-drop reordering.

## Structure

- `Sidebar.tsx` (530) — mounted shell (Suspense/layout wrapper).
- `index.ts` — `export default Sidebar` from `./App` (the only barrel here).
- `App.tsx` (178) — tree contents; `Shared.tsx`, `Aside.tsx`, `Settings.tsx`.
- `components/` (47 files) — links and rows: `StarredLink.tsx` (551),
  `DocumentLink.tsx` (412), `SidebarLink.tsx` (399), `DocumentRow.tsx` (337),
  `SharedWithMeLink.tsx` (312), `DocumentTree.tsx` (307),
  `CollectionRow.tsx` (291), `NavLink.tsx` (283), `CollectionLink.tsx`,
  `DraggableCollectionLink.tsx`, `DraggableSection.tsx`, `DropCursor.tsx`,
  `DragActiveContext.tsx`, `SidebarActions.tsx`, `ResizeBorder.tsx`.
- `hooks/` — `useDragAndDrop.tsx` (678), `useCollectionDocuments.ts`,
  `useScrollMargin.ts`, `useSidebarLabelAndIcon.tsx`.
- Contexts: `SidebarContext.ts`, `SidebarDisclosureContext.ts`,
  `SidebarExpansionContext.ts`.

## Conventions

- Drag reordering composes the shared primitives from `~/components/DragAndDrop`
  (`useDragRef`, `useDropRef`, `DragAndDropProvider`); fractional indexing via
  the stores computes the new position.
- Expand/collapse state lives in the expansion/disclosure contexts, not in local
  row `useState`.
- Active/selected rows read narrow store fields (`useComputed`) so a drag does
  not re-render the whole tree.
- Link targets/classes come from `NavLink.tsx`; per-row actions live in
  `SidebarActions.tsx`.

## Anti-patterns

- Do not fetch documents per row — `useCollectionDocuments` supplies the store.
- Do not read `ref.current` during render; keep the node in state via a
  callback ref.
- Do not build new arrays/objects per render for memoized rows; share constants.
- Do not attach drag logic outside the shared DragAndDrop hooks.
