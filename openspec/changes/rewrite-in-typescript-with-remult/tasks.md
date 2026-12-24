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
- [ ] 3.3 Add the store functions the import and scans use: upsert appeals by `docnetId` in one transaction keeping
  UUIDs and setting `importedAt`, read the stored appeals with given DocNet IDs, and insert a file once per MD5; drop
  the position and pending-files queries; verify with integration tests on a temporary PostgreSQL schema covering
  every scenario in `openspec/specs/document-store/spec.md` as changed by this change

## 4. Import and scans (`src/server`, `src/shared`)

- [x] 4.1 Port the walk; verify with Vitest cases using fakes, including 250 appeals sharing a modification time
- [ ] 4.2 Turn the sync into the listing for import per design.md «Import»: the five periods, newest first, the
  status of each appeal against the store, and the latest listing kept in memory; replace `SyncService` and
  `SyncController` with `ImportController.list(period)` and `importSelected(ids)`, one import at a time; drop the
  look-back and overlap settings; verify with fakes every scenario of «Appeals listed for import», «Import status of
  listed appeals» and «Selected appeals imported» in this change's `docnet-sync` delta
- [ ] 4.3 Add `Scans` per design.md «Scans on request» and use it in the scan route; verify with fakes every scenario
  of «Scan downloaded on request»
- [ ] 4.4 Port the integration test against the test DocNet and a temporary schema: list a week, import some appeals,
  list again and see them imported, request one scan; verify it passes, and record in design.md whether a state change
  in DocNet moves `mi_modifyDate`, if the test server shows one

## 5. Server (`src/server`)

- [x] 5.1 Add the entry point reading the settings in design.md «Settings», with required ones checked together, the
  undici agent for `DOCNET_INSECURE`, the values logged at start, and a warning for a non-loopback address; verify that
  a missing setting fails with all missing names
- [ ] 5.2 Add the scan route `GET /api/appeals/:id/scan` per design.md «Screens»; verify with an integration test the
  stored content type and bytes, `inline` with no file name, a scan downloaded on the first request, 404 for an
  unknown UUID, a DocNet ID, an appeal without a document and a file DocNet does not have, and 502 for a mismatch
- [x] 5.3 Add Makefile targets `serve` (settings from `.env.local`, `SUPLIKA_ADDR=127.0.0.1:8080`,
  `SUPLIKA_PAGE_SIZE=100`) and `dev`, and document the settings in the Makefile comments; verify `make serve` starts
  the server and serves the built front end at `http://127.0.0.1:8080/`

## 6. Screens (`src/client`)

- [x] 6.1 Add the appeal list at `/` per this change's `appeals-ui` spec and design.md «Screens», with Ukrainian text
  and state names falling back to the code; verify in the browser against stored data: 50 per page, newest first,
  unregistered appeals marked, scan column, and that a row opens the appeal
- [ ] 6.2 Add the appeal screen at `/appeals/:id` with metadata and the scan in the page, downloading a scan not
  stored yet; verify in the browser a stored PDF scan, a scan downloaded on opening, a failed download, an appeal
  without a document and an unknown UUID
- [ ] 6.3 Replace the sync button with «Імпорт з DocNet» and add the import window, a modal dialog, per design.md
  «Screens»; verify in the browser against the test DocNet: listing a week, the three statuses, selecting all and the
  new and changed ones, the disabled import button with nothing selected, an import that marks rows imported and shows
  them on the main screen, and a listing error shown when DocNet does not answer
- [x] 6.4 Fill the state names from the distinct states in the imported data, with Ukrainian names as DocNet shows
  them; verify no listed appeal falls back to a code, or list the codes still without a name in the change

## 7. Replacing the Go code

- [ ] 7.1 Run the whole check against the test DocNet: recreate the development database, start `make serve`, import
  from the screen, open appeals and their scans; verify every scenario in this change's specs holds
- [ ] 7.2 Delete `pkg/`, `cmd/`, `go.mod`, `go.sum`, `.golangci.yml` and the Go Makefile targets, and remove the Go
  rules from `AGENTS.md`'s Code section; verify `npm run lint`, `npm test` and `make serve` still pass and no file
  references removed targets
- [ ] 7.3 Update the Purpose of `openspec/specs/unitybase-client/spec.md` to say TypeScript instead of Go, and that of
  `openspec/specs/docnet-sync/spec.md` to describe listing, importing and scans on request; verify
  `openspec validate --specs` passes

## Workflow follow-up

- Archive the change once the department has seen the prototype, which also deletes the `graphql-api` spec
  (`retire_capabilities: true`).
- Later changes: a debug screen with listings and imports, finding an appeal in DocNet by number, assignees and further appeal fields,
  authentication.
