# server/emails/ — email templates and mailer

Transactional and notification email rendering plus delivery. 47 files: React
email templates under `templates/`, shared layout/components, snippets and the
nodemailer wrapper.

## Where to look

| File | Role |
|---|---|
| `mailer.tsx` | `Mailer` class + default singleton; SMTP transport, local dev/test email service when SMTP is unset, HTML/text assembly, tags. |
| `templates/index.ts` | Default lazy registry of templates via `createLazyRegistry`; merges `Hook.EmailTemplate` plugins. |
| `templates/BaseEmail.tsx` | Abstract default `BaseEmail`, `EmailProps`, `EmailMessageCategory`; each template extends it. |
| `templates/*Email.tsx` | 27 concrete templates: 21 notification, 4 authentication, 2 invitation. |
| `snippets.ts` | `maxSnippetChars = 1000`, `mentionSnippet`, `leadingSnippet`, `diffSnippet`. |
| `templates/components/` | Shared React Email layout and components (e.g. `EmailLayout`). |

## Conventions

- Templates are default-exported classes extending `BaseEmail`; they define
  metadata and the rendered React tree rather than sending mail.
- New templates are auto-discovered by filename in `templates/index.ts`; only
  plugin templates need `Hook.EmailTemplate`.
- `Mailer` is a singleton; tests spy on `mailer.sendMail` /
  `transporter.sendMail` rather than hitting SMTP.
- Snippets are truncated to `maxSnippetChars` before rendering.
- A new template needs a colocated or template-specific test asserting subject
  and rendered body content.

## Anti-patterns

- Do not send email directly from routes/commands/models; construct a template
  and call `mailer`.
- Do not inline template bodies into TS strings or bypass `BaseEmail`.
- Do not test mail delivery through a real SMTP server.
