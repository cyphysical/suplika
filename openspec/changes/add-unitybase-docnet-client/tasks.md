# Tasks

## 1. UnityBase client (`pkg/integrations/docnet/internal/unitybase`)

- [x] 1.1 Add `Config`, `Conn` and `New`, failing on a missing base URL, user or HTTP client; verify `go vet ./...`
  passes
- [x] 1.2 Add `Repository` with `Attrs`, `Where`, `OrderBy`, `OrderByDesc`, `Limit`, `Start`, the `Condition`
  constants and `ToUBQL`; verify with a unit test comparing `ToUBQL` output for a query using every method against
  the expected JSON, and a unit test that branching from a shared base leaves the base and the other branch unchanged
- [x] 1.3 Add `Select`, `Row`, `ErrAccessDenied` and `*Error`, sending the UBIP header to `POST /ubql`; verify with a
  unit test that HTTP 403 with `Access deny` matches `ErrAccessDenied`, and a bare HTTP 500 gives `*Error` with status
  500 that does not

## 2. DocNet appeals (`pkg/integrations/docnet`)

- [x] 2.1 Add `Client`, `New`, `Appeal` and `ListAppeals` over `doc_appldoc`, selecting only ID, registration number
  and date, workflow state and modification time; verify `go vet ./...` and `go test ./...` pass
- [x] 2.2 Add the integration test tagged `integrations || docnet`, which reads the `DOCNET_*` settings itself and
  lists 5 appeals; verify it passes with `set -a; . ./.env.local; set +a; go test -tags docnet
  ./pkg/integrations/docnet/` and logs only the count and IDs

## 3. Appeal documents

- [x] 3.1 Add `FileMeta`, `ParseFileMeta`, `GetDocument`, `ErrNotFound`, `VerifyFile` and `ErrIntegrity` to `ub`;
  verify with unit tests for the download request, a 404 matching `ErrNotFound`, metadata decoding and the integrity
  check
- [x] 3.2 Add `Appeal.File` and `AppealDocument` to `docnet`, and an integration test that downloads and checks one
  appeal's document and saves it to `DOCNET_DOWNLOAD_DIR`; verify `make test-integration` passes and the file appears
  in `downloads.local/`
- [x] 3.3 Move `ub` to `pkg/integrations/docnet/internal/unitybase` and expose `Config`, `New(cfg)`, `FileMeta`,
  `Error`, the error values and `VerifyFile` from `docnet`; verify `go vet`, the unit tests and `make lint` pass
