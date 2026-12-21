# server/editor/ — server-side ProseMirror integration

Server-side mirror of `shared/editor/` needed to parse, render and serialize
documents without the SPA. Six files; imported via `@server/editor` across
models, helpers and commands.

## Where to look

| File | Role |
|---|---|
| `index.ts` | Builds `extensionManager` from shared rich extensions + comments, then `schema`, `parser`, `serializer`, `plugins`; also exports `basicExtensionManager`, `basicSchema`, `commentExtensionManager`, `commentSchema`, `commentParser`. |
| `rules/mentions.ts` | Default `mentions(md)` markdown-it plugin appended to parser rules. |
| `nodeViews.tsx` | `createNodeViews(sheet)` maps custom nodes to React NodeViews. |
| `ComponentView.tsx` | React NodeView bridge rendered with jsdom/`flushSync` for server output. |

## Behavior

- `index.ts` builds extensions against a `stubEditor` cast
  (`as unknown as Editor`) so shared extensions bind without a browser editor
  instance; do not replace it with a real Editor.
- `extensionManager` is built with comments enabled; `parser` combines
  `extensionManager.rulePlugins` with `mentionRules`, and `serializer` comes
  from the same manager.
- Emoji data from `@emoji-mart/data` is populated at module load.
- Exports are named only; import `{ parser, serializer, schema }` from
  `@server/editor`.
- `index.test.ts` covers parsing/serialization; do not cache editor state
  across documents.

## Anti-patterns

- Do not add browser-only editor code here; this tree runs in Node.
- Do not fork shared editor behavior for the server without updating
  `shared/editor` — this builds on those extensions.
- Do not import `ComponentView`/`nodeViews` from request paths that only need
  `parser`/`serializer`.
