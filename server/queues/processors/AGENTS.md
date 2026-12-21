# server/queues/processors/ — event-bus reactors

30 concrete processors + `BaseProcessor` + abstract `ImportsProcessor`, reacting
to audit/domain events emitted through `globalEventQueue`/`processorEventQueue`.
Earned its own file: 46 files / 33 source across the event reactor layer.

## Structure

```
processors/
├── index.ts             lazy registry; skips index + abstract ImportsProcessor
├── BaseProcessor.ts     applicableEvents, shouldQueue, perform
├── ImportsProcessor.ts  abstract import pipeline base; JSON/Markdown/OKF subclasses
├── *Processor.ts        domain reactors (Backlinks, DocumentState, Revisions, SearchIndex...)
└── *Notification*/Email* notification fan-out + email dispatch
```

## Where to look

| File | Role |
|---|---|
| `BaseProcessor.ts` | Static `applicableEvents` (event names or `"*"`), optional `shouldQueue(event)` prefilter, abstract `perform(event)`. |
| `index.ts` | `createLazyRegistry` + `requireDirectory`; registers module name -> default class plus `Hook.Processor` plugin hooks. |
| `ImportsProcessor.ts` | Abstract ~1266-line shared import processing; subclasses `JSONImportsProcessor`, `MarkdownImportsProcessor`, `OKFImportsProcessor` (extends Markdown). |
| `BacklinksProcessor.ts` | Recomputes document backlinks for select/publish/update/delete events. |
| `DocumentStateProcessor.ts` | Handles `documents.update.debounced` state updates. |
| `SearchIndexProcessor.ts` / `RevisionsProcessor.ts` | Search indexing and revision retention reactions. |
| `NotificationsProcessor.ts` / `EmailsProcessor.ts` / `User*Processor.ts` | Notification fan-out, email dispatch, user/account cleanup. |
| `WebsocketsProcessor.ts` | Largest concrete processor (~1196 lines); sends realtime payloads. |

## Conventions

- Declare only handled event names in `applicableEvents`; omit or use `"*"`
  only when the reactor genuinely needs every event.
- Use `shouldQueue` for cheap opt-outs before a job is created; `perform` runs
  once per matching queued job and is retried on failure.
- Keep default export / filename aligned with registry id; discovery skips
  `index` and abstract `ImportsProcessor`.
- Events come from `Model.insertEvent` audit hooks; writes using raw
  `.save()`/`.create()` skip events and thus processors.
- Worker-only process: do not import web/collaboration services here.
- Delegate shared logic to models/helpers/commands; colocated tests cover
  processors with meaningful branching.

## Anti-patterns

- Do not trigger side effects by importing a processor directly; emit the
  model event so queue routing applies.
- Do not widen `applicableEvents` to `"*"` as a convenience.
- Do not add a concrete processor without discovery-compatible default export
  and tests where behavior branches.
