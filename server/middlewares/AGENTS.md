# server/middlewares/ — Koa middleware factories

All request-path middleware. Most modules export a factory returning a Koa
middleware (`(ctx, next) => Promise<void>`), composed in `routes/api/index.ts`,
`routes/index.ts`, and the service apps under `server/services/`.

## WHERE TO LOOK

| Module | Role |
|--------|------|
| `authentication.ts` | default `auth(options)` (role / type / transports / optional / skip) sets `ctx.auth`; named `parseAuthentication` parses tokens/API keys |
| `rateLimiter.ts` | named `rateLimiter(RateLimiterStrategy.…)` per-route; default `defaultRateLimiter()` once per app in `main.ts` |
| `transaction.ts` | wraps the rest of the request in a Sequelize transaction on `ctx.transaction` |
| `validate.ts` | `validate(schema)` parses `ctx.request` with zod into `ctx.input`; ZodError → `ValidationError` (path: message) |
| `validateWebhook.ts` | verifies HMAC signature header via `safeEqual`; 401 otherwise |
| `csrf.ts` | `attachCSRFToken` (safe methods only, keeps a valid cookie) and `verifyCSRFToken` |
| `csp.ts` | `allowScriptSrc` / `allowStyleSrc` / `allowFraming` set `ctx.state` CSP fields; default `createCSPMiddleware` policy middleware |
| `feature.ts` | `feature(preference)` requires `ctx.auth.user.team.getPreference(preference)` else `ValidationError`; `commentingEnabled` also treats legacy `false`/`None` as disabled |
| `shareDomains.ts` | on custom cloud domain (or dev) loads published non-revoked Share for `ctx.hostname` into `ctx.state.rootShare` |
| `apexAuthRedirect.ts`, `apexRedirect.ts` | redirect apex/team domain requests to the team subdomain |
| `requestContext.ts`, `requestTracer.ts`, `userAgent.ts`, `appHeaders.ts` | request id/context, tracing, UA parsing, security/app headers |
| `multipart.ts`, `cleanupMultipartFiles.ts`, `coaleseBody.ts` | upload parsing/cleanup; `coalesceBody` merges parsed body (note typo in filename) |
| `timeout.ts` | `timeout(ms)` sets and restores socket timeout |
| `passport.ts` | `createMiddleware(providerName)` for OAuth/passport routes |

## CONVENTIONS

- Factories, not pre-built middleware: call once at mount time. `defaultRateLimiter()`
  belongs in `main.ts` only, once per process.
- `auth()` populates `ctx.auth` with the authenticated user plus service/type/scope;
  handler code gets `user` from `ctx.auth.user` (or `ctx.context`). With
  `optional: true`, only `Forbidden` degrades to anonymous; invalid credentials still throw.
- Route order is auth → rateLimiter → validate → transaction → handler.
  `transaction()` must wrap every write in that request; never open a second one.
- `validate(schema)` is the only place that reads `ctx.request`; handlers read
  `ctx.input`.
- Rate-limiter keys: JWT → user id; API key/OAuth token → `[ctx.ip, credential id]`;
  unauthenticated → `[ctx.ip]`. Out-of-order IP scoping is intentional.
  Redis outage logs and skips limiting — do not add a blocking fallback.
- CSRF is double-submit HMAC in a host-only, `httpOnly: false`, `sameSite: lax`
  cookie. `verifyCSRFToken` skips safe methods, non-cookie transports, and
  read-only API scopes.
- CSP: mutate policy only via the `allow*` helpers (they write `ctx.state` fields);
  the default middleware applies the header in `finally` only while
  `!ctx.res.headersSent`. Never add `connect-src`.

## ANTI-PATTERNS

- Do not call `defaultRateLimiter()` per route or per request.
- Do not rename `coaleseBody.ts` or branch on the import name — both `api/index.ts`
  and `routes/auth/index.ts` import `@server/middlewares/coaleseBody`.
- Do not bypass `verifyCSRFToken` ordering or set CSP headers directly after the
  response started.
- Do not trust request origin from `ctx.request.origin`; use the helpers here
  (lint enforces `koa/no-request-origin`).

## TESTS

Colocated `*.test.ts` per middleware (auth, rateLimiter, csrf, csp, timeout,
userAgent, shareDomains, cleanupMultipartFiles).
