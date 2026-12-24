# Proposal

## Why

Suplika needs a working prototype with a user interface: the list of appeals with their states, an appeal with its
scan, and a way to bring appeals over from DocNet. The decision is to build it, and Suplika from now on, in
TypeScript on Node.js with Remult, React and shadcn/ui, so one language covers the DocNet client, the import, the API and
the screens. The Go code and its GraphQL API are replaced rather than kept beside it.

## What Changes

- **BREAKING:** rewrite the DocNet client and the store in TypeScript, and delete the Go code (`pkg/`,
  `cmd/`, `go.mod`) once the TypeScript version passes the same checks against the test DocNet.
- **BREAKING:** remove the GraphQL API. The screens use Remult's API instead, plus one route that serves scans.
- **BREAKING:** replace the automatic sync with an import that staff control:
	- listing for import reads the appeals modified in a chosen period (1 day, 1 week, 1 month, 90 days, 1 year) from
	  DocNet, stores nothing, and marks each one new, imported or changed against the store;
	- importing stores the metadata of the selected appeals only, adding new ones and updating changed ones;
	- no runs, positions, look-back settings or failures are kept.
- **Scans on request:** an appeal's scan is downloaded from DocNet the first time it is opened, checked against its
  size and MD5, and stored, so later openings are served from the store.
- **A web app** with two screens, in Ukrainian:
	- the main screen lists the stored appeals, newest modified first, with registration number and date, state,
	  modification time and whether a scan is stored, and has a button that opens the import window;
	- the import window, a modal dialog over the main screen, lists the appeals of the chosen period with their import status and checkboxes, and imports the
	  selected ones;
	- an appeal's screen shows its metadata and its scan.
- Three more fields are read from DocNet: the appeal type, the executor and the execution deadline. The citizen's
  personal data and text fields are still not read.
- Unchanged: the DocNet client's behaviour, the store's
  `appeals` table with Suplika's own UUIDs, scans stored once per MD5, nothing written to DocNet.
- Out of scope, for later changes:
	- a debug screen with past listings and imports, which needs records of them;
	- searching DocNet for an appeal by number, or refreshing imported appeals outside a listing;
	- assignees and further appeal fields, which need DocNet's attribute names first;
	- authentication and per-user access;
	- the README's single-executable deployment constraint.

## Capabilities

### New Capabilities

- `appeals-ui`: the screens for choosing which appeals to import, browsing the imported appeals and their scans.

### Modified Capabilities

- `docnet-sync`: the automatic metadata and file sync is replaced by listing appeals for import over a chosen period,
  marking their import status, importing the selected ones, and downloading scans on request; runs, caps, overlap and
  recorded failures are removed.
- `document-store`: the saved position, run history, failure records and the list of pending files are removed; the
  schema comes from the entities instead of migrations.
- `graphql-api`: removed as a whole.

`unitybase-client` and `docnet-appeals` keep their requirements; only the language of the implementation changes.

## Impact

- **New code:** a Node.js project at the repository root: DocNet client, Remult entities and backend methods, an
  Express server, a React front end with shadcn/ui, and tests.
- **Removed code:** all Go code, its tests and `.golangci.yml`, after the TypeScript version works.
- **Tooling:** the Makefile targets move to the Node project; `AGENTS.md`'s Code section is rewritten for TypeScript.
- **Database:** the schema is created from the Remult entities at startup, with no migrations. The development
  database is recreated; its content is a copy of DocNet and is
  imported again.
- **No authentication:** the server listens on `127.0.0.1` only, as the GraphQL server did, but it now also serves the
  scans, which hold citizens' personal data.
