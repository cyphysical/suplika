# Proposal

## Why

OCR, full-text search and analytics need DocNet's documents in a store Suplika controls: DocNet searches only
«Короткий зміст», and re-running OCR or extraction must not depend on DocNet each time. This change prototypes the
first part of that pipeline: a syncer that copies appeals and their scans from DocNet into Suplika's own database,
first as a backfill and then incrementally. Tracked in issue #2.

## What Changes

- Add a PostgreSQL store, `pkg/store`, holding:
	- appeals as the DocNet client returns them (ID, registration number and date, workflow state, modification time,
	  main document metadata), and no personal fields;
	- file contents, stored once per MD5, in the database itself, so no separate object storage is needed;
	- the syncer's progress, so a run resumes where the last one stopped.
- Add a syncer, `pkg/syncer`, with two steps a caller runs explicitly:
	- **Metadata:** walks appeals in modification order from the saved position and upserts them. The first run is the
	  backfill; later runs pick up only what changed. It neither skips nor loops on appeals sharing a modification time.
	- **Files:** downloads the scans the store does not yet have, checks each against its size and MD5, and stores it.
	  A missing or corrupt file is recorded on its appeal and does not stop the run.
	- Both steps take an explicit cap on how many records or files one run handles, so the prototype can stay small.
- Extend `docnet`'s appeal listing with the filters the syncer needs: modified at exactly a given time, modified after
  a given time, and with an ID above a given one, oldest first. **BREAKING** for `docnet` callers: `ListAppeals` takes
  a query instead of a limit.
- Add a command, `cmd/suplika-sync`, that reads the settings from the environment (DocNet as before, plus
  `SUPLIKA_DATABASE_URL`), applies the database migrations, and runs one sync.
- Tests: a unit test for the syncer's walk over appeals sharing a modification time, and an integration test that syncs
  a few appeals and their scans from the test server into a local database.
- Out of scope: providers' replies and other incoming documents, attachments, resolutions and links; appeals deleted in
  DocNet or no longer visible to the account; running on a schedule; OCR and search; writing to DocNet.

The store is PostgreSQL. Assumed for the prototype, to confirm on review: appeals only, and file bytes kept in the
database rather than only their metadata.

## Capabilities

### New Capabilities

- `document-store`: Suplika's own database of synced DocNet records and file contents, and the syncer's saved position.
- `docnet-sync`: copying appeals and their main documents from DocNet into the store, as a backfill and incrementally.

### Modified Capabilities

- `docnet-appeals`: adds listing appeals by modification time from a given position, for incremental reads. The
  capability is introduced by the change `add-unitybase-docnet-client`, which is complete but not archived yet.

## Impact

- **New code:** `pkg/store`, `pkg/syncer`, `cmd/suplika-sync` and their tests; a query for `ListAppeals` in
  `pkg/integrations/docnet`.
- **First external dependency:** a PostgreSQL driver (`github.com/jackc/pgx/v5`).
- **Local setup:** a PostgreSQL database for development, its URL in `.env.local` as `SUPLIKA_DATABASE_URL`.
- **Personal data:** the database holds copies of citizens' scans. During development it stays on the developer's
  machine, like `downloads.local/`. Where it may run in production depends on the protected-contour requirement, an
  open question in the README.
- **Volume:** the test account sees about 16,200 appeals with 3.6 GB of scans (measured 2026-12-22 from file metadata).
