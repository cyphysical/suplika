# Proposal

## Why

Suplika's front end needs an API over its own store. The first thing to show is the synced appeals and the sync
itself: what has been copied from DocNet, what is pending or failed, and runs started by hand with their results. This
change prototypes that API in GraphQL, on top of the store and syncer from `add-docnet-appeal-sync`.

## What Changes

- Add a GraphQL API, `pkg/api`, with:
	- **Appeals:** a paginated list, newest modified first, and one appeal by ID, each with its main document's
	  metadata and whether its content is stored, pending or failed (with the reason).
	- **Sync status:** the saved position, the numbers of stored appeals and of stored, pending and failed files, and
	  the run in progress, if any.
	- **Sync runs:** the most recent runs and one run by ID, with trigger, options, status, times, counts and error.
	- **Starting a sync:** a mutation that starts a run in the background with caps and overlap given by the caller,
	  and returns the run at once, so the caller can poll it. Starting while a run is in progress is an error.
- Add a server command, `cmd/suplika`, that reads its settings from the environment and flags, and serves the API at
  `/graphql` and the GraphiQL explorer at `/`, on an address it is given, so the API can be tried in a browser before
  a front end exists.
- Tests: an integration test running the API against a temporary PostgreSQL schema with a fake DocNet source.
- Out of scope: the front end itself; authentication and per-user access; file contents over the API; subscriptions
  (clients poll); writing to DocNet; stopping a running sync.

## Capabilities

### New Capabilities

- `graphql-api`: the GraphQL API the front end uses to read appeals and to watch and start syncs.

### Modified Capabilities

None. The store and the syncer, including run records, are specified in `add-docnet-appeal-sync`.

## Impact

- **New code:** `pkg/api` (schema, generated code, resolvers), `cmd/suplika` and their tests.
- **New dependency:** `github.com/99designs/gqlgen`, with its generated code committed.
- **Depends on** `add-docnet-appeal-sync`, including its run records.
- **No authentication:** the server binds to the given address, which for the prototype is `127.0.0.1`. It exposes
  appeal metadata (registration numbers, states, dates) but no personal fields and no file contents. Who may see what
  is an open question in the README.
