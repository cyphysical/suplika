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

- One Node.js project that runs the DocNet client, the sync, the API and the screens in one server process.
- The DocNet client and the sync logic testable without Remult, a database or DocNet, as the Go versions were.

**Non-Goals:**

- A schedule. A sync starts only from the button.
- Concurrency inside a sync. Pages and downloads are sequential, as in Go.
- Server-side rendering. The front end is a single-page app.

## Decisions

### Stack and layout

One package at the repository root, laid out as in Remult's React tutorial, with the DocNet client kept apart:

```
src/
  docnet/      DocNet client: unitybase/ (UBQL, errors, file metadata, getDocument) and appeals.ts. No Remult imports.
  shared/      Remult entities and backend methods, imported by both server and client.
  server/      Express app, Remult API, scan route, sync service, entry point.
  client/      React app: routes, screens, components/ui (shadcn/ui), state names.
```

- Node.js 26, TypeScript in strict mode, npm.
- Vite for the front end. In development it proxies `/api` to the Express server; in production Express serves the
  built files, so it stays one process on one port.
- React Router for the two screens; shadcn/ui on Tailwind CSS for tables, buttons, badges and toasts.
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
- `appealDocument(id)` returns the response body. The sync reads it into a `Buffer` (33 MB at most), and
  `verifyFile` checks its size and MD5 with `node:crypto`.

### Data model

Remult entities over PostgreSQL through `createPostgresDataProvider`:

- `Appeal` (`appeals`):
	- `id`: a UUIDv7 generated in TypeScript when the appeal is first saved;
	- `docnetId`: a `bigint` column through a value converter that reads it back as a number. DocNet IDs exceed 2^32,
	  which Remult's integer fields store as `integer`, but stay far below 2^53;
	- `regNumber` and `regDate`: null until registration;
	- `state`, `modifiedAt` and `syncedAt`;
	- `fileContentType`, `fileSize`, `fileMd5` and `fileRevision`: null without a document.

  Read-only through the API: `allowApiCrud: false`, `allowApiRead: true`. Only the sync service writes, on the
  server.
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

- No unique constraint on `docnet_id` and no index: `ensureSchema` creates neither. Saving matches appeals by DocNet ID
  in the sync, and only one sync runs at a time. A few thousand rows need no index.
- IDs are `varchar` columns, and scans lose the `storage external` setting. Neither matters for the prototype.
- A change that `ensureSchema` cannot make, such as a changed column type, means recreating the development database.
  Its content is a copy of DocNet and is synced again.
- The Go schema is not converted. The development database is recreated once (see Migration Plan).
- Alternative: Remult's migrations (`remult/migrations`) or node-pg-migrate, which would keep the constraint and the
  index. Rejected for now: a second definition of the schema to keep in step with the entities.

### Sync

A `SyncService` on the server holds the only sync state, in memory: whether a sync is running and the outcome of the
last one. The sync logic itself is in functions that take a `Source` (the DocNet client) and a `Store` (appeals upsert,
position, pending files, file insert), so unit tests use fakes, as `pkg/syncer` did.

- **Position:** `select modified_at, docnet_id from appeals order by modified_at desc, docnet_id desc limit 1`. With
  no row, the walk starts at now minus the look-back.
- **Walk:** ported from Go's `walk`. From `(T, N)`, it lists appeals modified at exactly `T` with an ID above `N` until
  a page is short, then those modified after `T`, oldest first. Each page is upserted by `docnetId` in one transaction,
  which keeps the newest stored appeal a correct position after a sync that stops part-way.
- **Overlap:** the walk starts at `(T minus overlap, 0)`. Appeals in the overlap are re-saved, which is harmless.
- **Files:** pending appeals are those with `file_md5` set and no `files` row for it, newest modified first. Each is
  downloaded, verified and inserted with `on conflict (md5) do nothing`. Not-found and integrity errors are logged
  with the appeal's UUID and the reason, and their MD5s are added to a set for this sync. The pending query excludes
  that set, so each file is tried once per sync. Any other error ends the sync.
- **Starting:** `SyncController.start()` is a Remult `@BackendMethod`. It refuses with "a sync is already running" if
  the flag is set, and otherwise sets it, starts the sync without awaiting it, and returns.
  `SyncController.status()` returns `{ running, last: { ok, error, appealsSaved, filesStored, finishedAt } }`. The
  screen polls it every two seconds while a sync runs.
- **Shutdown:** on SIGINT or SIGTERM the server stops accepting requests and aborts the running sync through an
  `AbortSignal`. The DocNet client passes it to `fetch`, so a download in progress stops too.
- Alternative: live queries for progress. Rejected for now: the status is not an entity, and polling one small method
  is simpler than exposing an entity for it.

### Settings

The server's entry point reads its settings, and nothing else does:

| Setting | Required | Meaning |
|---|---|---|
| `DOCNET_BASE_URL`, `DOCNET_USER` | yes | DocNet server and integration account |
| `DOCNET_INSECURE` | no | `1` accepts the test server's self-signed certificate |
| `SUPLIKA_DATABASE_URL` | yes | PostgreSQL, as `make db-start` provides it |
| `SUPLIKA_ADDR` | yes | address to listen on, `127.0.0.1:8080` in the Makefile |
| `SUPLIKA_SYNC_PAGE_SIZE` | yes | appeals per DocNet request, 100 in the Makefile |
| `SUPLIKA_SYNC_LOOKBACK_DAYS` | no | the first sync's look-back, 30 days when not set |
| `SUPLIKA_SYNC_OVERLAP_SECONDS` | no | re-read before the position, 300 when not set |

- The two defaults are set in the entry point, the one place that reads settings, and the server logs the values it
  starts with. The sync functions take every value as a parameter.
- A month is taken as 30 days, so the setting is an integer with no calendar arithmetic.

### Screens

- `/`: the appeal list, as a table paged 50 at a time with Remult's paginator, ordered by `modifiedAt` and then `id`
  descending. Unregistered appeals show «Не зареєстровано». Above the table are the sync button and the outcome of the
  last sync. When a sync ends, the list reloads.
- `/appeals/:id`: metadata on the left and the scan on the right in an `<iframe>` pointed at `/api/appeals/:id/scan`,
  where `:id` is the UUID.
- **Scan route:** looks up the appeal by UUID and the file by its MD5, and returns the content with its stored content
  type and `Content-Disposition: inline`, with no file name, since original names are not stored. It returns 404 when
  there is no appeal or no stored scan.
- **State names:** a map in `src/client` from DocNet's state codes to Ukrainian names, with the code as the fallback.
  It starts with the codes found in the synced data.

## Risks / Trade-offs

- [The server serves scans with no authentication] → it listens on `127.0.0.1` only. `SUPLIKA_ADDR` is required, so a
  wider address is a deliberate choice, and the server logs a warning when it is not a loopback address.
- [Remult details assumed, not tried: upserts inside a transaction, `sqlExpression` fields, `bytea` through a value
  converter] → the first task is a spike on these with one entity. If one fails, `pg` is used directly for that part
  and the design is updated.
- [Failed files are retried on every sync] → with a one-month look-back few old files are pending. The log shows
  repeat failures. A failure table is the fix if they add up.
- [An appeal that changes in DocNet without its modification time moving is never refreshed] → whether a state change
  moves `mi_modifyDate` is checked on the test server during the port. Refetching single appeals is a later change.
- [The look-back only applies to an empty store] → to sync a longer period, empty the store and set a longer
  look-back. That is acceptable for a prototype, and documented with the setting.
- [A port can drift from the Go behaviour] → the Go tests' scenarios are carried over as Vitest cases, and the
  integration test runs against the test DocNet before the Go code is deleted.

## Migration Plan

1. Build the TypeScript version beside the Go code. Nothing uses both, and they never run against the same database.
2. Recreate the development database: `docker compose down -v` with the project's Compose file, then `make db-start`.
   The TypeScript server creates the new schema from its entities.
3. Run the integration tests and a sync from the screen against the test DocNet.
4. Delete the Go code, `go.mod`, `go.sum` and `.golangci.yml`, and replace the Go Makefile targets.

Rollback until step 4: the Go code still builds, and its own schema comes back with `make migrate-up` on a recreated
database.
