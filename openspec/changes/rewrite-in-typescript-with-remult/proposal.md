# Proposal

## Why

Suplika needs a working prototype with a user interface: the list of appeals with their states, an appeal with its
scan, and a button that syncs new appeals from DocNet. The decision is to build it, and Suplika from now on, in
TypeScript on Node.js with Remult, React and shadcn/ui, so one language covers the DocNet client, the sync, the API and
the screens. The Go code and its GraphQL API are replaced rather than kept beside it.

## What Changes

- **BREAKING:** rewrite the DocNet client, the store and the sync in TypeScript, and delete the Go code (`pkg/`,
  `cmd/`, `go.mod`) once the TypeScript version passes the same checks against the test DocNet.
- **BREAKING:** remove the GraphQL API. The screens use Remult's API instead, plus one route that serves scans.
- **Sync without records of its own:** a sync saves every appeal modified since the newest stored one, and then
  downloads the scans not yet stored. It keeps no runs, no saved position and no failures:
	- the position is read from the stored appeals;
	- the first sync, into an empty store, starts a configured look-back period before now, one month by default, so
	  historic appeals are not fetched;
	- a file that is missing in DocNet or does not match its metadata is logged and retried on the next sync;
	- runs are not capped.
- **A web app** with two screens, in Ukrainian:
	- the main screen lists the stored appeals, newest modified first, with registration number and date, state,
	  modification time and whether a scan is stored, and has a button that starts a sync;
	- an appeal's screen shows its metadata and its scan.
- Unchanged: the DocNet client's behaviour, what is read from DocNet (no personal or text fields), the store's
  `appeals` table with Suplika's own UUIDs, scans stored once per MD5, nothing written to DocNet.
- Out of scope, for later changes:
	- a debug screen with the latest and earlier sync runs, which needs run records again;
	- refetching single appeals whose changes in DocNet do not move their modification time;
	- assignees and further appeal fields, which need DocNet's attribute names first;
	- authentication and per-user access;
	- the README's single-executable deployment constraint.

## Capabilities

### New Capabilities

- `appeals-ui`: the screens for browsing synced appeals and their scans, and for starting a sync.

### Modified Capabilities

- `docnet-sync`: the position comes from the stored appeals, and the first sync from a look-back period; runs, caps
  and recorded failures are removed; one sync at a time within the server.
- `document-store`: the saved position, run history and failure records are removed; pending files no longer depend on
  recorded failures; the store returns the position of its newest appeal; the schema comes from the entities instead
  of migrations.
- `graphql-api`: removed as a whole.

`unitybase-client` and `docnet-appeals` keep their requirements; only the language of the implementation changes.

## Impact

- **New code:** a Node.js project at the repository root: DocNet client, Remult entities and backend methods, an
  Express server, a React front end with shadcn/ui, and tests.
- **Removed code:** all Go code, its tests and `.golangci.yml`, after the TypeScript version works.
- **Tooling:** the Makefile targets move to the Node project; `AGENTS.md`'s Code section is rewritten for TypeScript.
- **Database:** the schema is created from the Remult entities at startup, with no migrations. The development
  database is recreated; its content is a copy of DocNet and is
  synced again.
- **No authentication:** the server listens on `127.0.0.1` only, as the GraphQL server did, but it now also serves the
  scans, which hold citizens' personal data.
