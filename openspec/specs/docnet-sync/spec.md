# docnet-sync Specification

## Purpose

Copies appeals and their main documents from DocNet into Suplika's store, first as a full backfill and then
incrementally, resuming where the last run stopped.

## Requirements

### Requirement: Incremental metadata sync

A metadata sync SHALL save, in order of modification time and then ID, every appeal the account can see that was
modified after the saved position, and advance the position as it goes. With no saved position it SHALL start from the
oldest appeal.

#### Scenario: Backfill

- **GIVEN** an empty store
- **WHEN** a metadata sync runs with no cap
- **THEN** every appeal the account can see is stored, and the position is at the most recently modified one

#### Scenario: Nothing changed

- **GIVEN** a metadata sync has completed
- **WHEN** another runs and no appeal was modified since
- **THEN** no appeal is saved and the position stays the same

### Requirement: Appeals sharing a modification time

A metadata sync SHALL neither skip nor repeat forever appeals that share a modification time, including when more of
them share it than fit in one request.

#### Scenario: Batch update in DocNet

- **GIVEN** 250 appeals share one modification time and the sync requests 100 appeals at a time
- **WHEN** a metadata sync runs
- **THEN** all 250 are saved and the sync moves on to later appeals

### Requirement: Overlap with the previous run

A metadata sync SHALL start re-reading from a caller-given interval before the saved position, so appeals committed in
DocNet with an earlier modification time after the previous run read past it are still picked up. Re-saving an appeal
SHALL be harmless.

#### Scenario: Late commit

- **GIVEN** the previous run's position is at time T, and an appeal with modification time T minus 1 second appears in
  DocNet afterwards
- **WHEN** a metadata sync runs with an overlap of 5 minutes
- **THEN** that appeal is stored

### Requirement: Capped runs

A sync step SHALL handle at most the number of appeals or files its caller gives, and a later run SHALL continue from
where the capped one stopped. Appeals re-read in the overlap SHALL NOT count toward the cap.

#### Scenario: Two capped runs

- **GIVEN** an empty store and 30 visible appeals
- **WHEN** two metadata syncs run with a cap of 20
- **THEN** the first stores 20 appeals and the second the remaining 10

### Requirement: File sync

A file sync SHALL download the main document of each pending appeal, check it against the appeal's recorded size and
MD5, and store it only if it matches.

#### Scenario: Scan synced

- **GIVEN** an appeal is stored with document metadata and no content
- **WHEN** a file sync runs
- **THEN** the content is stored under the document's MD5, and the appeal is no longer pending

### Requirement: File failures do not stop the run

A file that is missing in DocNet or does not match its metadata SHALL be recorded as failed for that appeal and MD5,
and the file sync SHALL go on with the next appeal. Other errors, such as an unreachable server or access denied, SHALL
stop the run and be returned.

#### Scenario: Missing old file

- **GIVEN** two pending appeals, and DocNet returns not found for the first one's file
- **WHEN** a file sync runs
- **THEN** a failure is recorded for the first appeal and the second appeal's file is stored

### Requirement: Only one sync at a time

A sync step SHALL refuse to start while another sync is running against the same store, rather than interleave with it.

#### Scenario: Second process

- **GIVEN** a metadata sync is running
- **WHEN** another process starts a sync against the same database
- **THEN** the second one fails with an error saying a sync is already running, and changes nothing

### Requirement: Runs recorded

Each sync SHALL be recorded as a run in the store when it starts, with its trigger and options, update its counts as
each page or file is saved, and record its outcome when it ends. A run interrupted without recording an outcome SHALL
be marked as interrupted by the next sync that starts.

#### Scenario: Failed run

- **WHEN** a sync stops because DocNet denies access
- **THEN** its run is recorded as failed, with the error and the counts reached before it

#### Scenario: Process killed

- **GIVEN** a run is recorded as running and its process was killed
- **WHEN** the next sync starts
- **THEN** the earlier run is recorded as interrupted

### Requirement: Nothing written to DocNet

Syncing SHALL only read from DocNet.

#### Scenario: Requests sent

- **WHEN** a metadata or file sync runs
- **THEN** every request to DocNet is a select or a file download
