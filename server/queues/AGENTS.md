# server/queues/ — Bull queues (tasks + processors)

Two entry types share the Bull queue infrastructure:

- **tasks/** — async jobs (one class per job). `base/BaseTask.ts` and
  `base/CronTask.ts` are the base classes; each task `.ts` has a colocated test. → tasks/AGENTS.md
- **processors/** — event-bus reactors. `BaseProcessor.ts` is the base; each
  processor reacts to domain events emitted by model hooks. → processors/AGENTS.md

## Structure

```
queues/
├── index.ts        queue setup + lazy registries
├── queue.ts        Bull queue definitions
├── HealthMonitor.ts  queue health checks
├── tasks/          72 jobs + base/{BaseTask,CronTask}.ts → tasks/AGENTS.md
└── processors/     30 reactors + BaseProcessor.ts → processors/AGENTS.md
```

## How jobs run

`services/worker.ts` initializes the Bull processors:
`globalEventQueue`, `processorEventQueue`, `websocketQueue`, `taskQueue`.
`services/cron.ts` schedules `CronTask`s (Hour/Day intervals, ~5s warmup).
Worker-only processes run with a single throng worker.

## Conventions & gotchas

- New async job → `tasks/XxxTask.ts` class extending `BaseTask`; `tasks/index.ts`
  auto-discovers via `requireDirectory` plus `Hook.Task` plugins.
- New event reaction → `processors/XxxProcessor.ts` extending `BaseProcessor`;
  `processors/index.ts` auto-discovers via `requireDirectory` plus `Hook.Processor`
  plugins, skipping `index` and `ImportsProcessor`.
- Events originate from the audit hooks in `server/models/base/Model.ts`
  (`insertEvent`) — a write that skips `*WithCtx` helpers emits no event and
  therefore triggers no processor.
- Worker processes don't load the web/collaboration service trees (lazy service
  imports) — don't import web-only modules from a task.

## Hot files

`processors/WebsocketsProcessor.ts` (1196) · `processors/ImportsProcessor.ts` (1266) ·
`tasks/MarkdownAPIImportTask.ts` (877)
