# server/services/ — bootable service modes

Each file boots one process mode selected by `env.SERVICES`. Seven files;
`index.ts` is a lazy import map so a worker-only process never loads web or
collaboration dependency trees.

## Where to look

| File | Role |
|---|---|
| `index.ts` | Default `services` map: `websockets`, `collaboration`, `admin`, `web`, `worker`, `cron` -> dynamic `import("./<name>")`. |
| `web.ts` | `init(app = new Koa(), server?)` — mounts middleware chain, routes, plugins on the HTTP app. |
| `worker.ts` | `async init()` — registers Bull processors (`globalEventQueue`, `processorEventQueue`, `websocketQueue`, `taskQueue`), single throng worker. |
| `cron.ts` | `init()` — schedules `CronTask` jobs (Hour/Day intervals, warmup stagger). |
| `collaboration.ts` | `init(app, server, serviceNames)` — Hocuspocus server on `/collaboration`, registers the extensions in `server/collaboration/`. |
| `websockets.ts` | `init(app, server, serviceNames)` — websocket transport on `/realtime`. |
| `admin.ts` | `init(app)` — admin-mode HTTP app. |

## Conventions

- Every module default-exports `init(...)`; `main.ts` calls `services[name]()`
  then `init(...)` with the shared Koa app/server.
- Keep imports inside the service module lazy-loaded through `index.ts`; never
  add a static import of a service file from shared boot code.
- `worker.ts` must not import web or collaboration trees (web-only modules are
  off-limits from tasks/processors too).
- `cron.ts` only schedules; task logic lives in `server/queues/tasks/`.
- `collaboration.ts` and `websockets.ts` share the same HTTP server instance and
  only attach when listed in `env.SERVICES`.

## Anti-patterns

- Do not add a new service without an entry in `index.ts` and wiring in
  `server/main.ts` / `env.SERVICES`.
- Do not move service initialization into `main.ts` directly; keep modes
  isolated so process boot cost stays per-service.
- Do not construct a second Koa app or server in a service module; use the
  passed instances.
- Do not import `web.ts` from worker/cron/collaboration code.
