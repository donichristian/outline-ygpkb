# Security Policy

## Reporting a Vulnerability

The Outline team takes security bugs seriously. We appreciate your efforts to responsibly disclose your findings, and will make every effort to acknowledge your contributions.

If you discover a security vulnerability in outline, please disclose it via [GitHub](https://github.com/outline/outline/security/advisories/new). The Outline maintainers will send a response indicating the next steps in handling your report. After the initial reply to your report you will be kept informed of the progress towards a fix and full announcement.

Report security bugs in third-party dependencies to the person or team maintaining the module.

## Authorization cache

`Ability.can` memoises its answers for the duration of one top-level permission
evaluation. The cache lives in an `AsyncLocalStorage` scope
(`server/policies/cancan.ts:229`), is keyed by performer, target, and action
(`server/policies/cancan.ts:253-275`), and is opened by the outermost call
(`server/policies/cancan.ts:115-123`). Nested checks reuse the stored answer
instead of re-evaluating conditions that recurse into one another.

Three properties follow:

- A check that carries options bypasses the cache, because its answer then
  depends on those options (`server/policies/cancan.ts:259-261`).
- The cache lives in the async context, not on the ability instance, so it
  cannot outlive the evaluation that opened it or be seen by a concurrent one
  (`server/policies/cancan.ts:226-229`).
- A permission revoked in the database is observed by the next request, which
  starts with an empty cache. A revocation never takes effect mid-evaluation.

`Ability.serialize` opens the same scope when it is called on its own, so the
per-action policy sent to clients reuses one evaluation's answers
(`server/policies/cancan.ts:140-146`).
