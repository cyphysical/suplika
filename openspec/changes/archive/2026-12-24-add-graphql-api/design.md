# Design

## Context

- The store and the syncer, including `Syncer.Run` and the `sync_runs` table, come from `add-docnet-appeal-sync`. A
  sync is serialized by a PostgreSQL advisory lock, whichever process starts it.
- There is no front end yet. The API has to be usable on its own to see whether its shape is right.
- Library packages take everything as parameters (AGENTS.md); only `cmd/suplika` reads the environment.

## Goals / Non-Goals

**Goals:**

- A schema the front end can build on: appeals, document state, sync status and runs, and starting a sync.
- Trying it in a browser with GraphiQL, against the local database and the DocNet test server.

**Non-Goals:**

- Authentication, sessions, per-user access. The server is for local use.
- Live updates. Clients poll `syncRun(id)`; a subscription can come once a front end needs it.
- Cancelling a run.

## Decisions

### Library: gqlgen

`github.com/99designs/gqlgen`: schema first, generated types and resolver stubs, and handlers for HTTP and GraphiQL.

- Alternative: `graph-gophers/graphql-go`. Rejected: resolvers matched by reflection at runtime, so a schema mismatch
  shows up as a startup panic instead of a compile error.
- Alternative: REST with JSON. Possible, but the front end will want appeals with their documents, runs and status in
  varying combinations, which GraphQL serves without new endpoints.
- Generated code is committed; `go generate ./pkg/api` regenerates it. The executable schema goes to
  `pkg/api/generated`, the API's types to `pkg/api/model`. golangci-lint skips generated files by default.
- The store keeps its own types; resolvers map them to the API's with explicit `toModel` functions. Sharing one set of
  types was considered and dropped: the store's shapes follow the tables, the API's follow the schema.
- Nested objects (`Appeal.document`, `SyncStatus.running`) have their own resolvers, so a parent doesn't assemble them
  and a query that doesn't ask for them doesn't read them.

### Schema

```graphql
scalar Time

type Query {
  appeals(first: Int!, after: String): AppealConnection!
  appeal(id: ID!): Appeal
  syncStatus: SyncStatus!
  syncRuns(last: Int!): [SyncRun!]!
  syncRun(id: ID!): SyncRun
}

type Mutation {
  startSync(input: StartSyncInput!): SyncRun!
}

input StartSyncInput { maxAppeals: Int!, maxFiles: Int!, overlapSeconds: Int! }

type AppealConnection { nodes: [Appeal!]!, endCursor: String, hasNextPage: Boolean! }

type Appeal {
  id: ID!                 # Suplika's UUID; DocNet's ID stays in the store
  regNumber: String
  regDate: Time
  state: String!
  modifiedAt: Time!
  syncedAt: Time!
  document: Document
}

type Document {
  contentType: String!, size: Int!, md5: String!, revision: Int!
  state: DocumentState!, failureReason: String
}
enum DocumentState { STORED PENDING FAILED }

type SyncStatus {
  positionModifiedAt: Time
  appeals: Int!, filesStored: Int!, filesPending: Int!, filesFailed: Int!
  running: SyncRun
}

type SyncRun {
  id: ID!, trigger: String!, status: SyncRunStatus!
  maxAppeals: Int!, maxFiles: Int!, overlapSeconds: Int!
  startedAt: Time!, finishedAt: Time
  appealsSaved: Int!, filesStored: Int!, filesFailed: Int!, error: String
}
enum SyncRunStatus { RUNNING SUCCEEDED FAILED INTERRUPTED }
```

- `appeals` uses a keyset cursor over `(modified_at desc, id desc)`, encoded as an opaque string, not an offset, so
  pages stay stable while a sync inserts appeals.
- `first` and `last` are required and capped at 100; above that is an error naming the argument.
- No filters yet. A state filter is the likely first addition once the front end shows a list.

### Starting a sync in the background

- `api.Server` holds the store, the syncer and a base context the server owns, all passed in.
- `startSync` validates the input, then calls `Syncer.Start(baseCtx, "api", Options)`: it takes the advisory lock and
  records the run synchronously, so the mutation can return the run or the "already running" error, then continues the
  steps in a goroutine. This adds `Start` next to `Run` in the syncer from `add-docnet-appeal-sync`.
- The run uses the server's base context, not the request's, so it outlives the request. Stopping the server cancels
  it, and the run is recorded as failed with the cancellation error.
- Alternative: a job queue table and a separate worker. Rejected for the prototype: one process with one sync at a time
  does not need it, and the run record already gives the client something to poll.

### Server command

`cmd/suplika` reads `DOCNET_*` and `SUPLIKA_DATABASE_URL`, takes a required `-addr` flag (`127.0.0.1:8080` in the
Makefile target), creates the schema, and serves `/graphql` and GraphiQL at `/`. The syncer's page size is a required
flag as well. It is the start of the single binary the README asks for; the sync command can become a subcommand later.

### Tests

An integration test, tag `integrations || api`, that needs only PostgreSQL: a temporary schema, a fake DocNet source
with 30 appeals and one missing file, and the GraphQL handler through `httptest`. It covers two pages of appeals,
`startSync` and polling until the run succeeds, a second `startSync` during a run (the fake source blocks until
released), document states, and an invalid cap. DocNet itself is covered by the syncer's tests.

## Risks / Trade-offs

- [No authentication on an API over citizens' appeal metadata] → bound to `127.0.0.1`, no personal fields or file
  contents exposed; access control is an open question in the README and has to be settled before any shared
  deployment.
- [A run outlives a crashed server as `running`] → the syncer marks it interrupted when the next run starts, per
  `add-docnet-appeal-sync`.
- [gqlgen's generated code is large and churns on upgrades] → committed and regenerated only with the schema.

## Migration Plan

New server and package; nothing to migrate.
