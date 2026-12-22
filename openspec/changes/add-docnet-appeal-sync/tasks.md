# Tasks

## 1. Reading appeals from a position (`pkg/integrations/docnet`)

- [x] 1.1 Check against the test server, read-only, that selecting `doc_appldoc` with `mi_modifyDate` `equal` to an
  appeal's own returned `mi_modifyDate` finds that appeal; record the result and the precision DocNet returns in
  design.md's Risks; verify by the recorded result
- [x] 1.2 Replace `ListAppeals(ctx, limit)` with `ListAppeals(ctx, AppealQuery)` holding the limit, the order and the
  filters from design.md; verify `make lint` passes, and an integration test lists 3 appeals after a time, then
  lists at the first one's time after its ID, and gets them in the specified order

## 2. Store (`pkg/store`)

- [x] 2.1 Add `github.com/jackc/pgx/v5`, `SUPLIKA_DATABASE_URL` to the local `.env.local` (not committed), and a note in
  the Makefile's integration targets that they need it; verify `go build ./...` passes and `psql
  "$SUPLIKA_DATABASE_URL" -c 'select 1'` connects
- [x] 2.2 Add `store.New(pool)`, the first golang-migrate migration with the schema from design.md (`content` set to
  `STORAGE EXTERNAL`), `Migrate`, and the `migrate-up`, `migrate-down` and `migrate-create` Makefile targets; verify
  `make migrate-up` applies it, a second run reports no change, and `make migrate-down` then `make migrate-up` succeed
- [x] 2.3 Add saving appeals in one transaction with the position, reading the position, listing pending files,
  storing a file and recording a failure; verify with the integration test in 3.3

## 3. Syncer (`pkg/syncer`)

- [x] 3.1 Add `Syncer`, `Source`, `Options` and `SyncAppeals` with the walk, overlap and cap from design.md, and the
  advisory lock; verify with a unit test using fakes: 250 appeals sharing a time with page size 100 then 20 later
  ones are all saved once, a cap of 120 stops inside the shared time, and a second run saves the rest
- [x] 3.2 Add `SyncFiles`, recording `ErrNotFound` and `ErrIntegrity` as failures and stopping on other errors; verify
  with a unit test where the first of two files is not found and the second is stored
- [x] 3.3 Add the integration test tagged `integrations || sync`: a temporary PostgreSQL schema, a walk started among
  recent appeals (the test copy lacks older files), two capped runs of 5 appeals each, stored MD5s matching, the
  second run moving past the first one's position, logging only counts; verify `make test-integration` passes
- [x] 3.4 Add `sync_runs`, `Syncer.Run` and the run records from design.md; verify with a unit test that a failing
  source leaves a `failed` run with its error and counts, and one that a leftover `running` run becomes `interrupted`
  when the next run starts

## 4. Command (`cmd/suplika-sync`)

- [x] 4.1 Add the command reading `DOCNET_*` and `SUPLIKA_DATABASE_URL`, with required `-appeals`, `-files`,
  `-overlap` and `-page-size` flags, running `Syncer.Run` with trigger `command` and printing the run's ID and counts
  only; verify by running it with `-appeals 50 -files 50` twice against the local database and checking the second run
  continues past the first one's position
- [x] 4.2 Add a `sync` Makefile target that runs it with settings from `.env.local`; verify `make sync` runs and `make
  lint` passes

## Workflow follow-up

- Archive `add-unitybase-docnet-client` before archiving this change, since this one adds to its `docnet-appeals`
  capability.
