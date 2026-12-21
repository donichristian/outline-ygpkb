# app/components/AIChat/ — AI chat panel (fork feature)

8 files (5916 LOC): 4 source + 4 colocated tests. Streaming assistant chat over
the fork's `server/routes/api/ai/` endpoints; full contract in `docs/AI-CHAT.md`.

## Files

| File | Role |
|------|------|
| `AIChatContext.tsx` (253) | `AIChatProvider`, `useAIChatPanel()`, `openAIChatPanel(prompt?)`, `registerAIChatOpenHandler`, pending-prompt handoff (`takePendingPrompt`, `setPendingPrompt`, `restorePendingPrompt`), types `AiChatPrefill`, `AIChatControls` |
| `AIChatPanel.tsx` (1659) | panel UI: transcript render, local/live turn merging over committed store rows, tool-call digest rendering, composer, error states |
| `AIChatHistory.tsx` (323) | conversation list; projects `aiChatSessions` store data into history rows |
| `AIChatTrigger.tsx` (49) | button that opens the panel |

Tests: `AIChatPanel.test.tsx` (2550), `AIChatHistory.test.tsx` (679),
`AIChatContext.test.tsx` (238), `AIChatTrigger.test.tsx`.

## Conventions

- Sessions and messages live in the root store (`aiChatSessions`,
  `aiChatMessages`); history and panel read them via `useStores()`. The
  context owns panel-open state and pending prompts only.
- `openAIChatPanel` can run before the provider mounts: the prompt is parked and
  `AIChatProvider` consumes it with `takePendingPrompt`.
- Wire protocol, streaming, abort and error mapping live in
  `app/utils/aiChat.ts`; components never parse the raw stream.
- A live turn is merged over committed rows and dropped once the store row
  lands, so the same turn never renders twice.
- Request shape follows the server route; server owns tool definitions.

## Anti-patterns

- Do not call `client.post` / `fetch` from panel components.
- Do not add a second transcript state outside the context + stores.
- Do not hard-code server prompt/tool text on the client.
- Do not move these files into `app/scenes/` — the panel opens from anywhere.
