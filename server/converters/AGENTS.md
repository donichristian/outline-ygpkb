# server/converters/ — import format converters

Turns uploaded files (Markdown, DOCX, PDF, CSV, MIME archives, TextPack) into
Outline document markdown + ProseMirror doc. 10 files, ~2.7k LOC. Earned its
own file: distinct parsing pipeline with a single external entry point.

## Where to look

| File | Role |
|---|---|
| `DocumentConverter.ts` | Pipeline entry: `static convert(content, fileName, mimeType, { extractTitle? })` -> `ConvertResult { text, doc, title, icon? }`; also `htmlToProsemirror(content)`; lazy loaders for each format. |
| `BaseConverter.ts` | Abstract base: protected `bufferToString`, `parseFrontmatter`, `stripFrontmatter`. |
| `DocxConverter.ts` / `PdfConverter.ts` | Binary document extraction. |
| `CsvConverter.ts` | CSV to markdown table. |
| `MimeArchiveConverter.ts` | `.eml`/`.mbox`/archive extraction. |
| `TextPackConverter.ts` | TextPack bundle reader (371 lines, largest converter). |
| `HtmlPreprocessor.ts` | Standalone HTML normalization before ProseMirror parsing. |

## Conventions

- `DocumentConverter.convert` is the only entry used outside this directory —
  callers are `server/commands/documentImporter.ts`,
  `server/queues/tasks/MarkdownAPIImportTask.ts` and export tests.
- Format converters are loaded lazily inside `DocumentConverter` (`docx()`,
  `pdf()`, `csv()`, `textPack()`, `mimeArchive()`); keep heavy parser deps out
  of top-level imports.
- `convert` lifts a leading H1 into `title` and an emoji into `icon` unless
  `extractTitle: false` (filename is authoritative for some sources).
- Invalid input throws `FileImportError`; do not return partial results.
- Serialization uses `schema`/`serializer` from `@server/editor`, never a
  second ProseMirror schema.
- Colocated `*.test.ts` per converter; `DocumentConverter.test.ts` covers the
  shared pipeline and format routing.

## Anti-patterns

- Do not import a format converter directly from routes/commands/queues; go
  through `DocumentConverter`.
- Do not add a new format by branching inside callers; add a converter class,
  a lazy loader, and a route in `convert`.
- Do not duplicate frontmatter parsing; use `BaseConverter` helpers.
- Do not change `@trace()`/pipeline ordering without updating the shared
  pipeline tests.
