# Design

## Context

- The repository has no Go code yet; `go.mod` declares `github.com/cyphysical/suplika`.
- DocNet runs on UnityBase 5.26. Its `POST /ubql` endpoint takes an array of queries and answers each with
  `resultData.fields` (column names) and `resultData.data` (rows as arrays). It accepts `Authorization: UBIP <user>` on
  every request, with no session, but only from whitelisted IP addresses.
- A condition is sent as `{"expression": "[attr]", "condition": "<name>", "values": {"<key>": <value>}}`; conditions
  are combined with AND. Order items are `{"expression": "[attr]", "order": "asc"|"desc"}`. Limit and offset go in
  `options`.
- Failures seen so far: `{"success": false, "errMsg": "<<<Access deny>>>"}` with HTTP 403, sometimes briefly for
  queries that work minutes later; and a bare HTTP 500 for an unknown attribute.
- The test server's certificate is self-signed, and its data appears to be a copy of production.
- `AGENTS.md`, "Explicit over implicit": library packages take everything as parameters and read no environment.

## Goals / Non-Goals

**Goals:**

- A `ub` API close enough to `@unitybase/ub-pub`'s `ClientRepository` that its documentation maps over directly.
- Standard library only.

**Non-Goals:**

- Sending several queries in one request, transactions, `insert`/`update`/`delete`.
- Checking attribute names against `getDomainInfo` before sending.
- Decoding rows into structs.

## Decisions

### Packages

- `pkg/integrations/docnet/internal/unitybase` (package `unitybase`, imported as `ub` by convention): `Config`, `Conn`,
  `Repository`, conditions, rows, errors. Knows nothing about DocNet. It is internal to `docnet`, so only `docnet` can
  import it until another package needs it.
- `pkg/integrations/docnet`: `Config`, `Client`, `Appeal`, `ListAppeals`, `AppealDocument`. Its exported API names no
  `ub` type, since other packages cannot import `ub`: what callers need from `ub` is exposed from `docnet` as type
  aliases (`FileMeta`, `Error`), the same error values (`ErrAccessDenied`, `ErrNotFound`, `ErrIntegrity`) and a
  `VerifyFile` wrapper, so `errors.Is` and `errors.As` work with either name.
- Alternative: one `docnet` package. Rejected because the platform logic is reusable and matches how UnityBase itself
  splits its client from applications.

### Connection settings

`ub.New(ub.Config{BaseURL, User, HTTPClient})` returns `(*Conn, error)` and fails if any field is empty. TLS,
timeouts and proxies are configured on the caller's `*http.Client`; `context.Context` on each call handles
cancellation.

- Alternative: an `Insecure bool` that makes `ub` build its own transport. Rejected: it hides how the transport is
  built and still needs a default client for everything else.

### Repository builder

`conn.Repository(entity)` returns a `Repository` value bound to the connection. Methods follow ub-pub's names:
`Attrs(...string)`, `Where(attr, cond, value)`, `OrderBy(attr)`, `OrderByDesc(attr)`, `Limit(n)`, `Start(n)`.

- **Copies.** `Repository` is a struct held by value; every method clones its slices before appending and returns the
  new value. This is what lets callers branch from a shared base, as with squirrel.
- **Conditions** are a `ub.Condition` string type with constants named after UBQL's own: `Equal`, `NotEqual`,
  `More`, `MoreEqual`, `Less`, `LessEqual`, `Like`, `In`, `IsNull`, `NotIsNull`. A value is sent as given; a
  `time.Time` encodes as RFC 3339 through `encoding/json`.
- **Keys.** `whereList` and `orderList` are maps in UBQL. The builder names their entries `w1`, `w2`, … and `o1`,
  `o2`, … in the order they were added, so the request is the same every time.
- **Errors at the end.** Builder methods never fail. An empty entity or an empty attribute list is reported by
  `ToUBQL` and `Select`, as squirrel reports from `ToSql`.
- **`ToUBQL() ([]byte, error)`** returns the JSON of the single query item. `Select` sends exactly these bytes wrapped
  in an array, so testing `ToUBQL` tests what goes on the wire.
- Alternative: a plain `Query` struct. Discussed and set aside for the ub-pub and squirrel likeness.

### Running a select

`Select(ctx) ([]ub.Row, error)`, with `type Row map[string]any`:

1. POST `[<item>]` to `BaseURL + "/ubql"` with `Content-Type: application/json` and the UBIP header.
2. Map errors (below), else decode with `UseNumber`, so IDs keep full precision as `json.Number`.
3. Zip `resultData.fields` with each row of `resultData.data`. A row whose length differs from the fields is a decode
   error.

### Errors

- `ub.ErrAccessDenied`, a sentinel.
- `*ub.Error{Status int, Message string}` for every server failure. Its `Is` method matches `ErrAccessDenied` when the
  status is 403 or the message contains `Access deny`, so `errors.Is(err, ub.ErrAccessDenied)` works while status and
  message stay available.
- A 2xx body with `"success": false` is treated like a non-2xx one. Transport and context errors are returned wrapped
  with `%w`, unchanged.

### Files

- `ub.ParseFileMeta(value any)` decodes a file attribute's value. The test server returns a JSON string with `v`,
  `store`, `fName`, `origName`, `relPath`, `ct`, `size`, `md5` and `revision`, or null when there is no file.
- `conn.GetDocument(ctx, ub.DocumentRef{Entity, Attribute, ID})` returns the body as an `io.ReadCloser`, so large files
  need not fit in memory. HTTP 404 gives an `*Error` matching `ub.ErrNotFound`.
- `ub.VerifyFile(content, meta)` compares size and MD5 and returns an error matching `ub.ErrIntegrity`. It is
  separate from the download because checking needs the whole content in memory; the caller decides.
- `docnet.Client.AppealDocument(ctx, appealID)` downloads `doc_appldoc.document`. `ListAppeals` selects `document` too,
  so each `Appeal` carries `File *FileMeta` without an extra request.
- Alternative: downloading inside `ListAppeals`. Rejected: one listing would trigger a download per appeal behind the
  caller's back, with no good way to report a single missing file.

### DocNet appeals

`docnet.New(docnet.Config{BaseURL, User, HTTPClient})` creates the `ub` connection and returns `(*Client, error)`.
`ListAppeals(ctx, limit int) ([]Appeal, error)` fails for `limit < 1`, then selects `ID, regNumber, regDate,
mi_wfState, mi_modifyDate` from `doc_appldoc`, ordered by `mi_modifyDate` descending.

`Appeal{ID int64, RegNumber string, RegDate time.Time, State string, ModifiedAt time.Time}`. A null registration
number or date becomes the zero value. A missing column or a value of the wrong type is an error naming the attribute.

### Tests

- **Unit tests** in `unitybase`, using `httptest` and no network:
	- `ToUBQL` output for a query using every builder method, compared as JSON;
	- branching from a shared base leaves the base and the other branch unchanged;
	- error mapping: HTTP 403 with `Access deny` matches `ErrAccessDenied`; a bare HTTP 500 gives `*Error` with status
	  500 and does not match it.
- **Integration test** `pkg/integrations/docnet/integration_test.go`, tagged `//go:build integrations || docnet`:
	- reads `DOCNET_BASE_URL`, `DOCNET_USER` and `DOCNET_INSECURE` itself and skips when the first two are missing;
	- builds its own `http.Client`, with `InsecureSkipVerify` only when `DOCNET_INSECURE` is `1` or `true`;
	- with `DOCNET_DEBUG_HTTP` set to `1` or `true`, wraps that client's transport to log each request and response
	  through `t.Logf`, with the `Authorization` header blanked out and non-text bodies left out;
	- lists 5 appeals and checks there are 5, each with a non-zero ID, ordered by modification time;
	- logs only the count and IDs;
	- downloads the newest listed appeal's document under 20 MB, checks it with `VerifyFile`, logs its ID, size and
	  content type but never its original name, and saves it as `<ID><extension>` when `DOCNET_DOWNLOAD_DIR` is set to
	  an absolute path. `make test-integration` sets it to the git-ignored `downloads.local/`.
	- Run: `set -a; . ./.env.local; set +a; go test -tags docnet ./pkg/integrations/docnet/`.

## Risks / Trade-offs

- [`/ubql` is undocumented and may change with a DocNet update] → It is the only way to list documents; the
  integration test shows breakage first.
- [An unknown attribute gives a bare HTTP 500 with no reason] → `*Error` carries the status, and `ToUBQL` lets the
  caller see exactly what was sent.
- [Brief `Access deny` refusals] → Reported as `ErrAccessDenied`, no retries; the caller decides.
- [Real personal data on the test server] → `ListAppeals` requests no personal or text fields, and the tests log only
  counts, IDs, sizes and content types. File names and scans hold personal data: names are never logged, and saved
  scans go only to a git-ignored folder.
- [`Row` as `map[string]any` pushes type conversion to every caller] → Acceptable for one helper; decoding into
  structs can come with the next one.
