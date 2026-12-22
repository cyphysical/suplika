# Design

## Context

- The DocNet client from `add-unitybase-docnet-client` lists the newest appeals and downloads a document. It has no
  way to read from a position, which an incremental sync needs.
- UBQL `whereList` conditions are always ANDed. An `(time > T) OR (time = T AND ID > N)` keyset condition needs UBQL's
  logical predicates, which the `ub` builder does not support.
- The test account sees about 16,200 appeals; the median scan is 106 KB and the largest 33.4 MB (measured 2026-12-22).
  Files from 2024 return 404 on the test copy.
- Library packages take everything as parameters and read no environment (AGENTS.md). Only the command and the tests
  read `.env.local`.

## Goals / Non-Goals

**Goals:**

- A store and a syncer whose shape survives into production: keyed by DocNet IDs and file MD5s, resumable, idempotent.
- A prototype small enough to run on a laptop, through explicit caps.

**Non-Goals:**

- A schedule or daemon. The command runs once; something else repeats it.
- Migrations beyond creating the first schema.
- Concurrency inside one run. Downloads are sequential.

## Decisions

### Packages

- `pkg/store`: PostgreSQL access through `pgx/v5` and its `pgxpool.Pool`, passed in by the caller. `store.New(pool)`,
  `CreateSchema(ctx)`, and methods for appeals, files, failures and the position. It knows nothing about DocNet's API,
  only about the records it stores.
- `pkg/syncer`: `Syncer{Source, Store}` with `SyncAppeals(ctx, Options)` and `SyncFiles(ctx, Options)`. `Source` is a
  small interface the DocNet client satisfies (the two keyset listings and `AppealDocument`), so the walk can be unit
  tested with a fake. `Options` holds the page size, the caps on appeals and files, and the overlap; all are required,
  with no defaults. A cap of 0 means no limit, which a caller has to write out.
- `cmd/suplika-sync`: reads `DOCNET_*` and `SUPLIKA_DATABASE_URL`, takes `-appeals N` and `-files N` caps and
  `-overlap`, creates the schema, then runs the metadata step and the file step and prints counts.
- Alternative: syncer inside `docnet`. Rejected: issue #2 keeps storage and scheduling out of the client.

### Walking appeals without OR

The position is `(modifiedAt T, ID N)`. Each page:

1. List appeals modified at exactly `T` with `ID > N`, by ID. Save them and advance `N`. If the page was full, repeat.
2. Otherwise list appeals modified after `T`, by modification time then ID. Save them, and move the position to the
   last one. If the page was full, go to step 1 with the new position.
3. Stop when step 2 returns a short page, or the cap is reached.

Step 1 drains a timestamp however many appeals share it; step 2 never returns an appeal already seen at `T`. Each page
is saved and the position advanced in one database transaction, so a crash repeats at most one page.

- Alternative: `moreEqual` on the time alone and skipping known IDs. Rejected: it loops forever once more appeals share
  a timestamp than fit in a page.
- Alternative: adding OR predicates to `ub`. Possible later; two ANDed queries need no builder changes.

### Overlap

At the start of a run the position becomes `(T - overlap, 0)`. Appeals in that window are re-read and upserted; that is
cheap and catches rows DocNet committed late with an earlier `mi_modifyDate`. The overlap is a required option, so the
command decides it (5 minutes for the prototype).

### Schema

```sql
appeals(id bigint primary key, reg_number text, reg_date timestamptz, state text not null,
        modified_at timestamptz not null, file_content_type text, file_size bigint, file_md5 text,
        file_revision int, synced_at timestamptz not null)
files(md5 text primary key, size bigint not null, content_type text not null, content bytea not null,
      stored_at timestamptz not null)          -- content: STORAGE EXTERNAL, PDFs barely compress
file_failures(appeal_id bigint, md5 text, reason text not null, failed_at timestamptz not null,
              primary key (appeal_id, md5))
sync_positions(name text primary key, modified_at timestamptz not null, last_id bigint not null)
sync_runs(id bigserial primary key, trigger text not null, options jsonb not null, status text not null,
          started_at timestamptz not null, finished_at timestamptz, appeals_saved int not null,
          files_stored int not null, files_failed int not null, error text)
```

- A pending appeal: `file_md5` set, no `files` row with that MD5, no `file_failures` row for `(id, file_md5)`.
- No foreign key from `appeals.file_md5` to `files`: metadata arrives before content.
- `CREATE TABLE IF NOT EXISTS` in one embedded SQL file. A migration tool waits until the schema has to change.
- `sync_positions` is keyed by name (`appeals`) so incoming documents can get their own position later.

### Files

- Each pending file is read whole into memory, checked with `docnet.VerifyFile`, and inserted with `ON CONFLICT DO
  NOTHING`. The largest measured file is 33 MB, so streaming is not needed yet.
- `ErrNotFound` and `ErrIntegrity` become a `file_failures` row; any other error stops the run.
- Alternative: large objects (`lo_*`). Rejected: manual orphan cleanup and a clumsier API, for files far below
  `bytea`'s 1 GB limit.

### One sync at a time, and run records

- A sync takes a PostgreSQL session advisory lock with `pg_try_advisory_lock` and fails at once if it is held.
- `Syncer.Run(ctx, Trigger, Options)` takes the lock, marks any run still `running` as `interrupted` (it can only be
  left over from a dead process, since the lock is free), inserts a `running` run, runs the metadata step and then the
  file step, and records `succeeded` or `failed`. Counts are updated in the same transaction as each page or file, so
  a reader sees progress. `SyncAppeals` and `SyncFiles` stay separate for tests.
- The trigger is a caller-given string such as `command` or `api`, so the record shows who started a run.

### Tests

- Unit test in `syncer` with a fake `Source` and an in-memory fake store: 250 appeals sharing a timestamp with a page
  size of 100, then later appeals, a cap that stops in the middle of a shared timestamp, and a second run resuming.
  This is the logic the integration test cannot reach on demand.
- Integration test, tag `integrations || sync`, against the DocNet test server and `SUPLIKA_DATABASE_URL`: creates a
  fresh schema in a temporary PostgreSQL schema, syncs 20 appeals and their files, checks the counts and that each
  stored file's MD5 matches, then drops the schema. Logs only counts and IDs.
- No store unit tests: the integration test covers the SQL against a real database.

## Risks / Trade-offs

- [`mi_modifyDate` precision] If DocNet stores milliseconds but returns or compares at another precision, the equality
  query in step 1 could miss rows → a task checks that an appeal's own `mi_modifyDate` finds it with `equal` before
  the walk is built on it.
- [Deleted or hidden appeals stay in the store] Appeals deleted in DocNet, or no longer visible to the account, are
  never removed → out of scope; noted for #2's follow-up.
- [A second copy of citizens' scans] → the database is local to the developer's machine during development; where it
  may run later is the README's open question on the protected contour.
- [Late commits beyond the overlap] → a periodic full re-walk from no position would catch them; not needed for the
  prototype.
- [Database size] About 3.6 GB for appeals' scans → acceptable for PostgreSQL; backups need physical backups rather
  than `pg_dump` once more is synced.

## Migration Plan

New tables in a new database; nothing to migrate. Rollback is dropping the database.

## Open Questions

- Which overlap is enough in practice. Five minutes is a guess; the integration runs can log how many re-read appeals
  had actually changed.
