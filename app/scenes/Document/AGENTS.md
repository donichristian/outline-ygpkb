# app/scenes/Document/ — document view

47 files (9206 LOC): route entry, page chrome, editor mount, history/revision
view and the debounced save hook. Parent conventions: `app/scenes/AGENTS.md`.

## Structure

- `index.tsx` — route entry; gates on load (`components/DataLoader.tsx`),
  then renders `components/Container.tsx` + `components/Document.tsx` (633).
- `components/` (flat, no subfolders) — chrome: `DocumentTitle.tsx` (353),
  `Header.tsx` (343, exports `HEADER_HEIGHT`), `DocumentMeta.tsx`, `Contents.tsx`,
  `Footer.tsx`, `Notices.tsx` (draft/deprecated notices), `SidebarLayout.tsx`,
  `ObservingBanner.tsx`, `ConnectionStatus.tsx`, `MarkAsViewed.ts`.
- Editors: `components/Editor.tsx` (312), `components/MultiplayerEditor.tsx`
  (506), `components/AsyncMultiplayerEditor.ts`, `components/PresentationMode.tsx`
  (530), `components/RevisionViewer.tsx`, `components/History.tsx`.
- References: `components/References.tsx`, `components/ReferenceListItem.tsx`.
- Hooks: `hooks/useDocumentSave.ts` (407) — `useDocumentSave`,
  `shouldAutoDeleteDraftOnUnmount`; `hooks/useDocumentSidebar.tsx`.

## Conventions

- Drafts: `shouldAutoDeleteDraftOnUnmount` decides deletion; never delete a
  never-persisted draft on unmount.
- Multiplayer: create the Y.js provider in `useLayoutEffect` so the editor binds
  to it on mount.
- Use `HEADER_HEIGHT` from `components/Header.tsx` — never duplicate the value.
- All writes go through stores; `useDocumentSave` debounces persisting edits.

## Anti-patterns

- Do not call `client.post("documents.*")` from a component.
- Do not mount the editor before the document loads.
- Do not store draft/edit text in component state outside the save hook's model.
