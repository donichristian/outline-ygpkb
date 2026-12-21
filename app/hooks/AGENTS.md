# app/hooks/ — shared React hooks

92 files: 86 `use*/use*` hooks plus 4 colocated tests. No `index.ts` barrel —
deep-import by file (`~/hooks/useStores`).

## Structure

- Store selectors: `useStores.ts` (212), `useCurrentUser.ts` (76),
  `useCurrentTeam.ts`, `usePolicy.ts` (69), `useMobile.ts` (50),
  `useActiveSidebarContext.ts`, `useCollectionTrees.ts`.
- Action/menu glue: `useActionContext.tsx` (33), `useCommandBarActions.ts`,
  `useDocumentMenuAction.tsx`, `useCollectionMenuAction.tsx`,
  `useGroupMenuActions.tsx`, `useGroupUserMenuActions.tsx`,
  `useEmojiMenuActions.tsx`, `useApiKeyMenuActions.ts`.
- Editor/document: `useDocumentActiveModels.ts`, `useEditorClickHandlers.ts`,
  `useEditingFocus.ts`, `useFocusedComment.ts`, `useFocusedSplitLocation.ts`,
  `useEmbeds.ts`, `useImportDocument.ts`, `useClearSearchHighlight.ts`,
  `useClickIntent.ts`.
- React primitives: `useComputed.ts`, `useBoolean.ts`, `useDebouncedValue.ts`,
  `useEventListener.ts`, `useHover.ts`, `useIdle.ts`, `useInterval.ts`,
  `useConsumeQueryParam.ts`, `useAutoRefresh.ts`.
- Desktop shell: `useDesktopTitlebar.ts`, `useBuildTheme.ts`,
  `useEmailInboxLinks.ts`.

## Conventions

- File name = hook name, `use<Thing>.ts(x)`; tests colocated
  (`useLastVisitedPath.test.ts`, `useTextStats.test.ts`).
- `useComputed(() => …)` derives a narrow observable value so a component does
  not re-render for the whole store; prefer it to inline reads in render.
- `useStores()` subscribes the component to the root store — take the specific
  store(s) and field(s) you need.
- `react-hooks/exhaustive-deps` is enforced; a mount-only effect needs an
  explicit scoped disable with a reason comment.
- Hooks that stay mounted across navigation must not call `useLocation`; read
  `history.location` in effects/handlers or select a narrow value.

## Anti-patterns

- Do not put business logic in a hook — it belongs in a store action/computed.
- Do not create a barrel `hooks/index.ts`.
- Do not read an observable during render for a per-item check; derive with
  `useComputed`.
- Do not mirror store data into `useState` and sync it in an effect.
