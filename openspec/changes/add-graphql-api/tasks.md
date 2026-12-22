# Tasks

## 1. Schema and generated code (`pkg/api`)

- [ ] 1.1 Add `github.com/99designs/gqlgen`, its config, the schema from design.md and `go generate ./pkg/api`
  producing `pkg/api/generated`; verify `go build ./...` passes and `make lint` reports no issues in generated code

## 2. Background sync start (`pkg/syncer`)

- [ ] 2.1 Add `Syncer.Start(ctx, trigger, Options)`, which takes the lock and records the run before returning and
  runs the steps in a goroutine; verify with a unit test using fakes that a second `Start` during a run fails with the
  already-running error and records no run, and that cancelling the context records the run as failed

## 3. Resolvers

- [ ] 3.1 Add the store queries the resolvers need: appeals by keyset cursor, one appeal with its document state, the
  sync status counts, recent runs and one run; verify with the integration test in 3.3
- [ ] 3.2 Add `api.Server` and the resolvers for every query and `startSync`, validating `first`, `last` and the sync
  input with errors naming the argument; verify `go vet ./...` and `make lint` pass
- [ ] 3.3 Add the integration test tagged `integrations || api` from design.md: 30 appeals over two pages, document
  states including a failed file, `startSync` polled until it succeeds, a second `startSync` while one runs, and an
  invalid cap; verify `make test-integration` passes

## 4. Server (`cmd/suplika`)

- [ ] 4.1 Add the command reading `DOCNET_*` and `SUPLIKA_DATABASE_URL`, with required `-addr` and `-page-size`
  flags, serving `/graphql` and GraphiQL at `/`; verify by opening GraphiQL in a browser, starting a sync with caps of
  20 appeals and 20 files, polling `syncRun` until it succeeds, and listing the synced appeals
- [ ] 4.2 Add a `serve` Makefile target with `-addr 127.0.0.1:8080` and settings from `.env.local`; verify `make serve`
  starts the server and `make lint` passes

## Workflow follow-up

- Implement and archive `add-docnet-appeal-sync` first; this change builds on its store, syncer and run records.
