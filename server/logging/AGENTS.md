# server/logging/ — logs, metrics, errors, tracing

Six source modules shared across server: Winston logger, StatsD metrics, Sentry
reporting, sanitization, lazy dd-trace wrapper and tracing decorators.
Earned its own file: Logger alone has ~159 server importers.

## Where to look

| File | Role |
|---|---|
| `Logger.ts` | Default singleton wrapping Winston. `info/debug/silly(label: LogCategory, message, extra?)`; `warn(message, extra?)`; `error(message, error, extra?, request?)`; `fatal(...)`; increments error/warning metrics and reports errors to Sentry. |
| `Metrics.ts` | Default singleton StatsD (`prefix: "outline."`): `gauge`, `gaugePerInstance`, `increment`, `flush`; StatsD errors intentionally ignored. |
| `sentry.ts` | Default configured Sentry client plus `requestErrorHandler(error, ctx)` for request errors. |
| `sanitize.ts` | `sanitize(input, level=0)` recursive scrubber for sensitive keys/values before logging. |
| `tracer.ts` | Lazy dd-trace init; exports default tracer, `queryStringObfuscation`, `applyForwardedHost`, `addTags`, `getRootSpanFromRequestContext`, `setResource`, `setError`. No-op tracer when APM disabled. |
| `tracing.ts` | `trace(config?)` class/method decorator and `traceFunction(config)` wrapper creating dd-trace spans with resource/tags. |

## Conventions

- Pass a `LogCategory` label (`lifecycle`, `ai-chat`, `authentication`,
  `multiplayer`, `http`, `commands`, `worker`, `task`, `processor`, `email`,
  `queue`, `websockets`, `database`, `utils`, `mcp`, `plugins`) to info/debug/silly.
- Put structured context in `extra`; Logger sanitizes it before output.
- Instrument paths with `traceFunction`/`trace`; read spans with
  `getRootSpanFromRequestContext` and tag failures with `setError`.
- In tests tracing is disabled/no-op (`env.ENVIRONMENT === "test"`).
- APM-disabled mode returns a no-op tracer so callers never branch on dd-trace.
- `Logger.ts` is the only file with `no-console` disabled; don't add console.

## Anti-patterns

- Do not eagerly import `dd-trace` outside `tracer.ts`; it patches Node
  internals on load.
- Do not log secrets, tokens, document content, prompts, or raw request bodies;
  sanitize covers only known sensitive fields.
- Do not create another Winston/StatsD client; reuse default singletons.
- Do not swallow errors callers need; use `Logger.error`/`requestErrorHandler`
  and let the boundary respond.
