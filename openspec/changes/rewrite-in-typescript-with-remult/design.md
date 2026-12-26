# Design

## Context

- The Go code covers the DocNet client (`pkg/integrations/docnet`, with UBQL in `internal/unitybase`), the store
  (`pkg/store`), the syncer (`pkg/syncer`) and a GraphQL server (`pkg/api`, `cmd/suplika`). The specs in
  `openspec/specs/` describe its behaviour and are the reference for the port; its tests are the checklist.
- What the earlier changes learned about DocNet still holds (see the archived `add-unitybase-docnet-client` and
  `add-docnet-appeal-sync` designs):
	- an unknown attribute gives a bare HTTP 500;
	- `whereList` conditions are always ANDed;
	- modification times have one-second precision;
	- the test server needs `DOCNET_INSECURE`;
	- files from 2024 return 404 on the test copy.
- The test account sees about 16,200 appeals. Scans have a median size of 106 KB and a largest of 33.4 MB, measured
  2026-12-22.
- Library code takes everything as parameters and reads no environment (AGENTS.md). Only the server's entry point and
  the tests read settings.

## Goals / Non-Goals

**Goals:**

- One Node.js project that runs the DocNet client, the import, the API and the screens in one server process.
- The DocNet client and the listing logic testable without Remult, a database or DocNet, as the Go versions were.

**Non-Goals:**

- A schedule or an automatic sync. Appeals come over only when staff import them.
- Concurrency inside a listing. Pages are requested one after another, as in Go.
- Server-side rendering. The front end is a single-page app.

## Decisions

### Stack and layout

One package at the repository root, laid out as in Remult's React tutorial, with the DocNet client kept apart:

```
src/
  docnet/      DocNet client: unitybase/ (UBQL, errors, file metadata, getDocument) and appeals.ts. No Remult imports.
  shared/      Remult entities and backend methods, imported by both server and client.
  server/      Express app, Remult API, listing for import, scans, scan route, entry point.
  client/      React app: routes, screens, components/ui (shadcn/ui), state names.
```

- Node.js 26, TypeScript in strict mode, npm.
- Vite for the front end. In development it proxies `/api` to the Express server; in production Express serves the
  built files, so it stays one process on one port.
- React Router for the two screens, and a modal dialog for importing; shadcn/ui on Tailwind CSS for tables, buttons, badges and toasts.
- Vitest for tests; ESLint with typescript-eslint and `tsc --noEmit` for checks.
- Alternative: a monorepo with workspaces for client, server and the DocNet client. Rejected for now: three packages
  and a build step between them for code one person changes together. `src/docnet` keeps the boundary without it.

### DocNet client

A direct port of the Go client, keeping its requirements in `unitybase-client` and `docnet-appeals`:

- `new DocnetClient({ baseUrl, user, fetch })`. The caller passes a `fetch` function. With `DOCNET_INSECURE`, the
  entry point binds it to an undici `Agent` that skips certificate checks, instead of setting
  `NODE_TLS_REJECT_UNAUTHORIZED` for the whole process.
- The query builder is immutable, `toUbql()` returns the request without sending it, and errors are classes
  (`DocnetError`, with `AccessDeniedError`, `NotFoundError` and `IntegrityError`) that callers check with `instanceof`.
- `listAppeals({ limit, order, modifiedAt, modifiedAfter, afterId })` returns plain objects with `id`, `regNumber`,
  `regDate`, `state`, `modifiedAt` and `file`. Dates are `Date`s parsed from RFC 3339.
- `appealDocument(id)` returns the response body. `Scans` reads it into a `Buffer` (33 MB at most), and
  `verifyFile` checks its size and MD5 with `node:crypto`.

### Data model

Remult entities over PostgreSQL through `createPostgresDataProvider`:

- `Appeal` (`appeals`):
	- `id`: a UUIDv7 generated in TypeScript when the appeal is first saved;
	- `docnetId`: a `bigint` column through a value converter that reads it back as a number. DocNet IDs exceed 2^32,
	  which Remult's integer fields store as `integer`, but stay far below 2^53;
	- `regNumber` and `regDate`: null until registration;
	- `state`, `modifiedAt` and `importedAt`;
	- `fileContentType`, `fileSize`, `fileMd5` and `fileRevision`: null without a document;
	- `appealType` (`applTypeID.name`), `executor` (`respExecutorEOSID.caption`, or else `respExecutorID.caption`)
	  and `executionTerm` (a `YYYY-MM-DD` day in Kyiv): null when DocNet has none. The executor is a staff member
	  or position, not the citizen. Of 40 recent appeals on the test server, 2026-12-24: 40 had a type, 32 an
	  executor and 5 a deadline.

  Read-only through the API: `allowApiCrud: false`, `allowApiRead: true`. Only the import writes, on the server.
- `StoredFile` (`files`): `md5` as its ID, `size`, `contentType`, `content` and `storedAt`. `content` is a `Buffer`
  stored as `bytea` through a value converter: `toDb` and `fromDb` pass the `Buffer` to and from `pg`, and `toJson` and
  `fromJson` use base64, because Remult otherwise turns the `Buffer` into its JSON form before `toDb` sees it. Checked
  with a 34 MB file: about 1 s to write and 0.4 s to read. The entity is server-only (`allowApiRead: false`, no CRUD), so scans
  never travel through Remult's JSON API; the scan route reads them on the server.
- The list shows whether a scan is stored. `Appeal` gets a server-computed field, `scanStored`, set with a
  `sqlExpression` of `exists (select 1 from files where md5 = file_md5)`, so the list query stays one SQL statement.
- Alternative: keep the UUIDv7 default in PostgreSQL, as in Go. Rejected: Remult needs the ID before the insert to
  upsert by `docnetId` and return the row. Generating it in TypeScript keeps the order by creation time.

### Schema from the entities

The entities are the only definition of the schema. Remult's `ensureSchema`, on by default, creates missing tables
and columns when the server starts and never drops or changes any, per «Schema created from the entities».

- No unique constraint on `docnet_id` and no index: `ensureSchema` creates neither. Importing matches appeals by DocNet ID,
  and the server runs one import at a time, queueing the next, so two cannot add the same appeal twice. A few thousand rows need no index.
- IDs are `varchar` columns, and scans lose the `storage external` setting. Neither matters for the prototype.
- A change that `ensureSchema` cannot make, such as a changed column type, means recreating the development database.
  Its content is a copy of DocNet and is imported again.
- The Go schema is not converted. The development database is recreated once (see Migration Plan).
- Alternative: Remult's migrations (`remult/migrations`) or node-pg-migrate, which would keep the constraint and the
  index. Rejected for now: a second definition of the schema to keep in step with the entities.

### Import

Staff list the appeals of a period, see which are new, imported or changed, and import the ones they select. Nothing
runs on its own, and nothing about listings or imports is recorded.

- **Listing:** `listForImport(source, { since, pageSize, signal })` in `src/server/importer.ts` takes a `Source` (the
  DocNet client), so unit tests use a fake, as `pkg/syncer` did. It reuses Go's `walk`: from `(since, 0)` it lists the
  appeals modified at exactly the current time with an ID above the last one until a page is short, then those
  modified after it, oldest first, so appeals sharing a modification time are neither skipped nor repeated. The result
  is reversed to show the newest first.
- **Periods:** `1d`, `7d`, `30d`, `90d` and `365d`; `since` is now minus the period. A month is 30 days and a year 365,
  with no calendar arithmetic. Any other value is refused before DocNet is asked.
- **Status:** the store reads the stored appeals with the listed DocNet IDs in one query. An appeal is `new` with no
  row, `imported` when registration number and date, state, modification time and document metadata are equal, and
  `changed` otherwise.
- **The latest listing** is kept in memory on the server, by DocNet ID. `ImportController.importSelected(ids)` takes
  the selected appeals from it and upserts them by `docnetId` in one transaction, keeping stored UUIDs. An ID that is
  not in it fails the whole import with «Список застарів, отримайте його знову», which also covers a restart. The
  screen sends DocNet IDs back only for this; they are DocNet's references to appeals that may not be Suplika's records
  yet, and the main screen and the API still address stored appeals by UUID only.
- **Methods:** `ImportController.list(period)` and `importSelected(ids)` are Remult `@BackendMethod`s, awaited by the
  screen. A listing of a year takes some dozens of requests; the screen shows it is running. Two listings at once are
  harmless: the later one replaces the kept listing. Remult routes a static `@BackendMethod` by its name alone, so each
  controller sets its own `apiPrefix` (`import`, `appeals`, `citizens`, `executors`); without it, controllers' methods
  of the same name, such as `list`, shared one route.
- Alternative: the screen sends the appeals' fields back for import. Rejected: the server would store whatever a
  request carries instead of what DocNet returned.
- Alternative: import by refetching each selected ID from DocNet. Rejected for now: the client has no query by a list
  of IDs, and the listing was just read.

### Scans on request

Importing stores metadata only. Downloading every scan would make it slow and fetch files nobody opens, so a scan
is downloaded when requested:

- `Scans` (`src/server/scans.ts`) takes the DocNet client and the store. `scan(appeal)` returns the stored file for
  the appeal's MD5, or downloads it by the appeal's DocNet ID, checks it with `verifyFile`, stores it and returns it.
- Downloads in progress are kept in a map by MD5, so simultaneous requests for one file share one download. A failed
  download is not stored and is logged with the appeal's UUID and the reason; the next request tries again.
- A download does not stop when the browser goes away: it is stored for the next opening. It is bounded by the
  DocNet client's timeout.
- Alternative: a button on the appeal screen that downloads the scan. Rejected: it is one more click for every
  appeal, and opening an appeal already says the scan is wanted.
- Alternative: download the scans of imported appeals in the background. Rejected: it fetches files nobody opens.
- Alternative: live queries for progress. Rejected for now: the status is not an entity, and polling one small method
  is simpler than exposing an entity for it.

### Citizens

Decided 2026-12-24: Suplika stores citizens' personal data, since in production it runs inside the regulator's
protected perimeter.

- `Citizen` (`citizens`) mirrors DocNet's register `cdn_person`: Suplika's UUID, the DocNet ID as a server-only
  reference, the name parts, `fullName` (`fullFIO`), `birthDate`, `gender` (`sexType`: F, M or ?), and the address and
  contacts. The address comes from `doc_addrdetails` (by `subjectID`; the latest by ID when there are several), with
  street and room types named from `ubm_enum`; the one-line address and further phones and emails from `cdn_contact`.
  On 2026-12-24: a structured address for 34,939 citizens and a one-line one for 33,056, but phones and emails for only
  a few hundred. Regions (`cdn_region`) are 28 oblasts and 127 raions. About 35,600 records on the test server; every
  appeal links one (`personID`), and the register has duplicates (1,025 names shared by 2,297 records).
- Suplika stores only the citizens it imports, as with appeals. Importing appeals first imports their citizens by ID.
  «Громадяни» has an import window that searches the register by name and gender (DocNet's `like` on `fullFIO`: it
  matches anywhere and ignores case, about 0.1 s), shows at most 200 with their import status, and imports the selected ones,
  then assigns them to stored appeals that had none. A period, as for appeals, would find almost nothing: on
  2026-12-24, 16 records had been modified in a year.
- `Appeal` keeps `docnetCitizenId` (DocNet's link) and `citizenId`. Reassigning a citizen in Suplika was removed with
  the read-only UI (see DECISIONS.md); an older reassignment, marked by `citizenAssignedAt`, is still left alone by
  imports.
- Later: the AI suggests the citizen for a new appeal from the scan, as candidates for a person to confirm, given the
  duplicates.

### Executors

An executor is a person on the staff (`org_employee`), not a position, so a person's appeals stay together across
positions. An appeal names the person in its fact executor (`respExecutorEOSID`), which DocNet fills only once someone
executes it; until then, its resolution names them: the executor responsible for an item (`doc_executor` with
`respForExecItem`), the one who performed it or else the one planned. Suplika takes the fact executor, else the
resolution's. On 2026-12-24, among the latest 1,000 appeals: 786 had a fact executor, and the resolution agreed in 780;
203 named only a position, and the resolution named a person in 190; 11 named nobody. DocNet answers HTTP 500 to an
`in` condition with a few hundred IDs, so lookups go a hundred at a time, and to `notIsNull` on a reference.

`Executor` (`executors`) keeps Suplika's UUID, the DocNet person and user IDs on the server only (the user ID is for
mapping Suplika's users later), the full and short name, and the positions with their units. Executors are imported
with the appeals they execute, or from «Виконавці», which lists everyone holding a position (219 on 2026-12-24).
`Appeal.executorId` links them; `Appeal.executor` keeps DocNet's caption, which also names a position without a
person. The appeals import window can list one executor's appeals: it reads all of the period's appeals and filters on
the executor they resolve to, since DocNet can filter on the fact executor only. Roles will later decide who sees
executors and their appeals.

### OCR

An appeal's text is read from its scan by an OCR engine behind the `Ocr` interface (`src/server/ocr.ts`): `model`
names it, and `recognize` returns a document's text. In development it is Gemini through Google's API
(`SUPLIKA_OCR_MODEL`, default `gemini-3.5-flash`, with the assistant's `GEMINI_API_KEY`), through `modelOcr`, which takes any AI SDK language model
that reads files. In production a model deployed inside the regulator's infrastructure replaces it: through `modelOcr`
when it is served behind an OpenAI-compatible API (vLLM, Ollama; `@ai-sdk/openai-compatible`), or as its own `Ocr`
implementation for an OCR engine that is not a language model.

The text is read once per file and model and stored in `ocr_texts` (server-only, keyed by the file's MD5 and the
model), so another model's reading does not replace it and a re-imported appeal with the same file is not read again.
`AppealTexts` downloads the scan first if needed; `GET /api/appeals/:id/text` serves the text, the appeal page shows it
beside the scan, and the assistant's `read_appeal_document` tool reads it. Without a key there is no OCR and the route
answers 503.

The text can be corrected on the appeal page. A correction is stored per file in `corrected_texts` (server-only),
whichever model read it, and shown, and given to the assistant, in place of the model's reading; the reading itself
stays in `ocr_texts`, so `PUT /api/appeals/:id/text { text: null }` restores it.

### Assistant

A chat panel on the right of every page (shadcn's Message Scroller, Message, Bubble and Input Group, driven by the AI
SDK's `useChat`), through which the user asks Suplika to do things. Pages listed in `withoutAssistant` (`App.tsx`) hide
it; none do yet, settings are meant to. The conversation lasts while the tab is open. The assistant's actions are to
come from a local MCP server, in JavaScript, that forwards them to Suplika's server; `src/client/assistant/tools.ts`
names the planned ones. The model is Google Gemini through the AI SDK (`@ai-sdk/google`): the server streams its
replies at `POST /api/assistant` when `GEMINI_API_KEY` is set (`SUPLIKA_ASSISTANT_MODEL`, default `gemini-3.5-flash`; `gemma-4-26b-a4b-it`, Google's open-weights model, is as fast but limited to 16,000 input tokens a minute on Tier 1, and `gemini-3.5-flash-lite` answers in about a second),
and `make dev` and `make serve` read the key from 1Password when the variable holds an `op://` reference. The model reads Suplika's database through read-only tools that run on the server
(`src/server/assistantTools.ts`): search and open appeals, citizens and executors, and appeal totals by state, type and
executor; at most 50 rows per call. Its one write, `create_resolution_in_docnet`, creates an unsigned draft resolution
in DocNet through `ResolutionWriter` (`src/docnet/resolutionWriter.ts`) and runs only after the person approves it in the
chat, and only when `SUPLIKA_DOCNET_WRITES=allow`; the appeal is then refreshed from DocNet. Imports and deleting stay
in the interface. Decided on 2026-12-24: Suplika's database holds test data during development, so it may be sent to Gemini.
If the DocNet test instance holds copies of real citizens' data, that decision needs revisiting before the tools are
used with it. Every message carries the open page (`src/client/assistant/pageContext.ts`: address, kind of page, the open appeal's,
citizen's or executor's ID, a list's search and filters), and the model's `get_current_page` tool returns it, so
«це звернення» resolves without the user naming it. Conversations are saved server-side in `assistant_chats`, and the panel opens the latest after a reload.
Without a key, `previewTransport` answers instead, showing which tool a
request would call without calling it.

### Settings

The server's entry point reads its settings, and nothing else does:

| Setting | Required | Meaning |
|---|---|---|
| `DOCNET_BASE_URL`, `DOCNET_USER` | yes | DocNet server and integration account |
| `DOCNET_INSECURE` | no | `1` accepts the test server's self-signed certificate |
| `SUPLIKA_DATABASE_URL` | yes | PostgreSQL, as `make db-start` provides it |
| `SUPLIKA_ADDR` | yes | address to listen on, `127.0.0.1:8080` in the Makefile |
| `SUPLIKA_PAGE_SIZE` | yes | appeals per DocNet request, 100 in the Makefile |

- The server logs the values it starts with. The listing and scan functions take every value as a parameter.

### Screens

- `/`: the appeal list, as a table paged 50 at a time with Remult's paginator, ordered by `modifiedAt` and then `id`
  descending. Unregistered appeals show «Не зареєстровано». Above the table is a button «Імпорт з DocNet» that opens
  the import window, a modal dialog over the list, with no route of its own. When an import ends the list reloads.
- **Import window:** a period select (1 день, 1 тиждень, 1 місяць, 90 днів, 1 рік; 1 місяць at first), a button «Отримати з
  DocNet», and the listed appeals in a table with a checkbox per row, a header checkbox for all, a button that selects
  the new and changed ones, and «Імпортувати вибрані (N)». Each row shows its status as a badge: «Новий»,
  «Імпортовано» or «Змінено в DocNet»; an imported row links to the appeal. After an import the listing is read again
  from the kept one, so the statuses update without asking DocNet.
- `/appeals/:id`: metadata on the left and the scan on the right in an `<iframe>` pointed at `/api/appeals/:id/scan`,
  where `:id` is the UUID.
- **Scan route:** looks up the appeal by UUID and gets its scan from `Scans`, then returns the content with its
  stored content type and `Content-Disposition: inline`, with no file name, since original names are not stored. It
  returns 404 when there is no appeal or the appeal has no document, 404 when DocNet does not have the file, and 502
  when the file does not match or DocNet fails, each with a Ukrainian message for the screen.
- The appeal screen fetches the scan itself when it is not stored yet, saying it is downloading, and shows the
  route's message if it fails; a stored scan goes straight into the `<iframe>`.
- **Tables:** both tables are shadcn/ui's data table: `src/client/components/DataTable.tsx` renders TanStack Table
  (v9, `useTable` with `rowSelectionFeature`) with the Table components, and a selection column of checkboxes.
- **Deleting:** the main list deletes the selected appeals after a confirmation, through
  `AppealsController.deleteAppeals(ids)`. In one transaction it deletes them and every stored scan no remaining appeal
  uses, since scans hold personal data. The appeals stay in DocNet and can be imported again.
- **Layout:** actions sit on the right of a header or footer, with titles and counts on the left: the import button
  beside the list's heading, the paging buttons under it, the period and «Отримати з DocNet» in the import window's
  header, and the selection and import buttons in its footer.
- **State names:** a map in `src/client` from DocNet's state codes to Ukrainian names, with the code as the fallback.
  It starts with the codes found in the imported data.

## Risks / Trade-offs

- [The server serves scans with no authentication] → it listens on `127.0.0.1` only. `SUPLIKA_ADDR` is required, so a
  wider address is a deliberate choice, and the server logs a warning when it is not a loopback address.
- [Remult details assumed, not tried: upserts inside a transaction, `sqlExpression` fields, `bytea` through a value
  converter] → the first task is a spike on these with one entity. If one fails, `pg` is used directly for that part
  and the design is updated.
- [Opening an appeal waits for DocNet when its scan is not stored] → a scan of a few megabytes takes seconds; the
  screen says it is downloading. If DocNet is unreachable the scan cannot be shown, while the metadata still is.
- [An appeal that changes in DocNet without its modification time moving shows as imported] → the status compares
  every stored field, so a changed state shows as changed whether or not the modification time moved. An appeal
  modified before the chosen period is not listed at all; a longer period finds it.
- [A year's listing is large] → the test account sees about 16,200 appeals over several years, so a year is a few
  thousand rows: some dozens of DocNet requests, and one table the browser renders at once. Paging the import table
  is the fix if it is slow.
- [A port can drift from the Go behaviour] → the Go tests' scenarios are carried over as Vitest cases, and the
  integration test runs against the test DocNet before the Go code is deleted.

## Migration Plan

1. Build the TypeScript version beside the Go code. Nothing uses both, and they never run against the same database.
2. Recreate the development database: `docker compose down -v` with the project's Compose file, then `make db-start`.
   The TypeScript server creates the new schema from its entities.
3. Run the integration tests and an import from the screen against the test DocNet.
4. Delete the Go code, `go.mod`, `go.sum` and `.golangci.yml`, and replace the Go Makefile targets.

Rollback until step 4: the Go code still builds, and its own schema comes back with `make migrate-up` on a recreated
database.
