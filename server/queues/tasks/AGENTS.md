# server/queues/tasks/ — async Bull jobs

One default-export class per job (72 modules + registry `index.ts`), all
extending `base/BaseTask`; cron-scheduled jobs extend `base/CronTask`.
Earned its own file: 123 files / 75 source, distributed task pipeline.

## Structure

```
tasks/
├── index.ts               lazy registry (requireDirectory + Hook.Task plugins)
├── base/BaseTask.ts       schedule/scheduleOptional, perform, onFailed, jobId, TaskPriority
├── base/CronTask.ts       TaskInterval.Hour/Day, partitions, stagger windows
├── *ImportTask.ts         API/JSON/Markdown/OKF upload pipelines
├── Export*Task.ts         zip/json exports; ExportDocumentTreeTask is abstract export base
└── Cleanup*Task.ts        hourly/daily retention & orphan cleanup
```

## Where to look

| File | Role |
|---|---|
| `base/BaseTask.ts` | `schedule(props, options)` adds to `taskQueue`; `scheduleOptional` logs failures instead of throwing; abstract `perform`; `onFailed` hook; `TaskPriority`. |
| `base/CronTask.ts` | `cron` schedule contract (`TaskSchedule`), hourly/daily stagger windows, partition bounds/limits, `TaskInterval`. |
| `ExportDocumentTreeTask.ts` | Abstract tree/zip export base (485 lines); format tasks include `ExportHTMLZipTask`, `ExportMarkdownZipTask`, `ExportJSONTask`, `ExportOKFZipTask`, `ExportTextBundleZipTask`. |
| `DocumentImportTask.ts` | Upload-to-document import orchestration used by API import tasks. |
| `MarkdownAPIImportTask.ts` | Largest concrete job (~877 lines); Markdown/zip import entry. |
| `CleanupDeletedDocumentsTask.ts` | Hourly permanent deletion of documents past retention. |
| `CleanupOldImportsTask.ts` / `CleanupExpiredAttachmentsTask.ts` | Retention cleanup jobs. |

## Conventions

- Registry key is the module filename when `tasks/index.ts` runs
  `requireDirectory`; keep default export name matching filename. Plugin
  `Hook.Task` hooks can also register/replace entries.
- Job input is the generic `props` passed to `perform`; validate/parse inside
  the task class and keep idempotent where retries can replay (Bull retries).
- Use `scheduleOptional` when enqueue failure must not fail the caller's
  committed operation; use `schedule` when enqueue failure is fatal.
- Cron jobs implement `cron`; heavy cleanup splits by partition using `Props`
  (`limit`, `partition`) so runs don't saturate Postgres.
- Tasks run in worker processes — never import web-only / collaboration trees.
- Every job class has a colocated `*.test.ts`.

## Anti-patterns

- Do not add a task without a default-export class and test; don't edit the
  registry map manually (lazy discovery via `requireDirectory`).
- Do not schedule long jobs inline from request handlers; enqueue through the
  task queue.
- Do not call `taskQueue().add` directly with raw names; leverage `BaseTask`.
