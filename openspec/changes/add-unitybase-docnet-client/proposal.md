# Proposal

## Why

Every Suplika feature starts from appeals stored in Megapolis.DocNet, and there is no code to read them yet. Reading has
been proven by hand with curl against the test server. This change turns that into a minimal Go client that reads
appeals through one endpoint, so later work (the syncer, #2) has something to build on. Tracked in issue #1.

## What Changes

- Add the package `pkg/integrations/docnet/internal/unitybase`, imported as `ub`: a client for the UnityBase platform
  that DocNet runs on. It is internal to `docnet` until another package needs it.
	- A connection built from an explicit `Config` passed by the caller: base URL, user and HTTP client. TLS settings,
	  such as accepting a self-signed certificate, belong to the caller's HTTP client. The package reads no
	  environment variables or files and has no hidden defaults.
	- UBIP authentication on every request.
	- A query builder modelled on `ClientRepository` from UnityBase's JS client `@unitybase/ub-pub`, written the way
	  Go's squirrel is: `Repository`, `Attrs`, `Where`, `OrderBy`, `OrderByDesc`, `Limit`, `Start`, `ToUBQL`, `Select`.
	- `Select` sends a `select` to `POST /ubql` and returns rows keyed by column name.
	- DocNet's error responses become Go errors: `ErrAccessDenied`, `ErrNotFound` and a general `*Error`.
	- File attributes: their metadata decoded, their content downloaded from `GET /getDocument`, and a separate check
	  of content against the recorded size and MD5.
- Add the package `pkg/integrations/docnet` on top of a `ub` connection:
	- `New` takes a `Config` with the same three settings and creates the connection itself. The package exposes
	  `FileMeta`, `Error`, `ErrAccessDenied`, `ErrNotFound`, `ErrIntegrity` and `VerifyFile`, so callers never need
	  `ub`.
	- `ListAppeals` reads written appeals from `doc_appldoc` and returns their ID, registration number and date, state,
	  modification time and the metadata of their main document. No personal fields are read.
	- `AppealDocument` downloads an appeal's main document (its scan).
- Tests:
	- Unit tests in `ub`, with no network, for what the integration tests cannot reach: mapping DocNet's error
	  responses (access denied, a bare HTTP 500, a missing file), builder calls returning independent copies, the
	  request `ToUBQL` produces, file metadata, the download request and the integrity check. No unit tests in
	  `docnet`.
	- Integration tests that list appeals and download one appeal's document from the test server, run only with the
	  `integrations` or `docnet` build tag. DocNet accepts the login only from whitelisted IP addresses, so they run
	  only from such a machine. The downloaded document can be kept in a git-ignored folder to look at.
- Out of scope: linked records (resolutions, requests, replies), attachments (`doc_attachment`), writes, incremental
  fetching and storage, `getDomainInfo`, retries.

## Capabilities

### New Capabilities

- `unitybase-client`: connecting to a UnityBase server, building and running select queries, and reporting its errors.
- `docnet-appeals`: reading citizens' written appeals from DocNet as typed records.

### Modified Capabilities

None. The project has no specs yet.

## Impact

- **New code:** the two packages and their tests. Standard library only. The module `github.com/cyphysical/suplika`
  already exists in `go.mod`.
- **Configuration:** the packages take everything as parameters. Callers read their own settings; the integration
  test reads the `DOCNET_BASE_URL`, `DOCNET_USER` and `DOCNET_INSECURE` keys already used in `.env.local` and passes
  them in. No address or account is committed.
- **External system:** read-only `POST /ubql` calls to the DocNet test server, from the integration test only. The
  server appears to hold real personal data, so the test logs only counts and IDs.
