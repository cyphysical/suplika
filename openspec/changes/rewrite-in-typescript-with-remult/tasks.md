# Tasks

## 1. Project setup

- [x] 1.1 Create the Node.js project at the repository root per design.md «Stack and layout» (Vite, React, TypeScript
  strict, Express, Remult, React Router, Tailwind with shadcn/ui, Vitest, ESLint with typescript-eslint), with npm
  scripts `dev`, `build`, `start`, `lint` (ESLint and `tsc --noEmit`) and `test`; verify `npm run build`, `npm run
  lint` and `npm test` pass on the empty app, and `npm run dev` shows a shadcn/ui button in the browser
- [x] 1.2 Add to `AGENTS.md`'s Code section the TypeScript rule to run `npm run lint` and fix every issue before calling
  work done, next to the Go one for now; verify the section names the command and the Markdown is wrapped at 120
- [x] 1.3 Spike Remult with throwaway entities against the development database: a UUIDv7 ID generated in
  TypeScript, an upsert by another column inside a transaction, a `sqlExpression` field, a `bytea` field through a
  value converter, and tables created by `ensureSchema`; verify each works with a short script, or record in design.md
  what replaces it, then delete the spike

## 2. DocNet client (`src/docnet`)

- [x] 2.1 Port `internal/unitybase`: connection settings with a passed-in `fetch`, the UBIP header, the immutable query
  builder with `toUbql()`, `POST /ubql`, the error classes, file metadata, `getDocument` and `verifyFile`; verify with
  Vitest cases carrying over every scenario in `openspec/specs/unitybase-client/spec.md` and the Go unit tests
- [x] 2.2 Port `docnet` appeals: `listAppeals` with its query checks, the attributes it selects, and `appealDocument`;
  verify with Vitest cases for every scenario in `openspec/specs/docnet-appeals/spec.md`, including the exact attribute
  list
- [ ] 2.3 Port the DocNet integration test, run only when `DOCNET_BASE_URL` is set and reading `.env.local`, logging
  only counts, IDs, sizes and content types; verify it passes against the test server

## 3. Store (`src/shared`, `src/server`)

- [x] 3.1 Add the `Appeal` entity per design.md «Data model», read-only through the API, with `scanStored`; verify
  `GET /api/appeals` returns appeals and that `POST`, `PUT` and `DELETE` on it are refused
- [x] 3.2 Add the server-only `StoredFile` entity per design.md «Data model», and let `ensureSchema` create both tables
  at server start; verify on a fresh database that the tables are created, that a second start keeps stored appeals,
  and that `/api` exposes no files
- [x] 3.3 Add the store functions the sync uses: upsert a page of appeals by `docnetId` in one transaction keeping
  UUIDs, the position of the newest appeal, pending files excluding a given set of MD5s, and insert a file once per
  MD5; verify with integration tests on a temporary PostgreSQL schema covering every scenario in
  `openspec/specs/document-store/spec.md` as changed by this change

## 4. Sync (`src/server`)

- [x] 4.1 Port the walk with the look-back for an empty store and the overlap; verify with Vitest cases using fakes for
  the scenarios in this change's `docnet-sync` delta: first sync, look-back configured, late commit, 250 appeals sharing
  a modification time, a sync stopped part-way, a long pause
- [x] 4.2 Port the file sync with logged failures tried once per sync; verify with fakes that a missing file is
  logged and stays pending while the next file is stored, that it is requested once per sync, and that access denied
  ends the sync
- [x] 4.3 Add `SyncService` and `SyncController.start()` and `status()` per design.md «Sync»; verify with a unit test
  that a second start while one runs is refused and changes nothing, and that an aborted sync is reported as failed
- [ ] 4.4 Port the sync integration test against the test DocNet and a temporary schema: a first sync with a short
  look-back, a second one continuing from the newest appeal, every pending file handled; verify it passes, and record
  in design.md whether a state change in DocNet moves `mi_modifyDate`, if the test server shows one

## 5. Server (`src/server`)

- [x] 5.1 Add the entry point reading the settings in design.md «Settings», with required ones checked together, the
  undici agent for `DOCNET_INSECURE`, the values logged at start, a warning for a non-loopback address, and shutdown
  aborting a running sync; verify that a missing setting fails with all missing names, and that Ctrl-C during a sync
  stops it and reports it as failed
- [x] 5.2 Add the scan route `GET /api/appeals/:id/scan` per design.md «Screens»; verify with an integration test the
  stored content type and bytes, `inline` with no file name, and 404 for an unknown UUID, for a DocNet ID and for an
  appeal whose scan is not stored
- [x] 5.3 Add Makefile targets `serve` (settings from `.env.local`, `SUPLIKA_ADDR=127.0.0.1:8080`,
  `SUPLIKA_SYNC_PAGE_SIZE=100`) and `dev`, and document the settings in the Makefile comments; verify `make serve`
  starts the server and serves the built front end at `http://127.0.0.1:8080/`

## 6. Screens (`src/client`)

- [x] 6.1 Add the appeal list at `/` per this change's `appeals-ui` spec and design.md «Screens», with Ukrainian text
  and state names falling back to the code; verify in the browser against synced data: 50 per page, newest first,
  unregistered appeals marked, scan column, and that a row opens the appeal
- [x] 6.2 Add the appeal screen at `/appeals/:id` with metadata and the scan in the page; verify in the browser a
  stored PDF scan, an appeal whose scan is pending, one without a document and an unknown UUID
- [ ] 6.3 Add the sync button and the last outcome, polling `status()` while a sync runs and reloading the list when
  it ends; verify in the browser on an empty database that a sync saves the last month's appeals and reports its
  counts, that a second tab cannot start another, and that a failure (a wrong `DOCNET_USER`) shows its error
- [ ] 6.4 Fill the state names from the distinct states in the synced data, with Ukrainian names as DocNet shows them;
  verify no listed appeal falls back to a code, or list the codes still without a name in the change

## 7. Replacing the Go code

- [ ] 7.1 Run the whole check against the test DocNet: recreate the development database, start `make serve`, sync
  from the screen, open appeals and their scans; verify every scenario in this change's specs holds
- [ ] 7.2 Delete `pkg/`, `cmd/`, `go.mod`, `go.sum`, `.golangci.yml` and the Go Makefile targets, and remove the Go
  rules from `AGENTS.md`'s Code section; verify `npm run lint`, `npm test` and `make serve` still pass and no file
  references removed targets
- [ ] 7.3 Update the Purpose of `openspec/specs/unitybase-client/spec.md` to say TypeScript instead of Go; verify
  `openspec validate --specs` passes

## Workflow follow-up

- Archive the change once the department has seen the prototype, which also deletes the `graphql-api` spec
  (`retire_capabilities: true`).
- Later changes: the debug screen with sync runs, refetching single appeals, assignees and further appeal fields,
  authentication.
