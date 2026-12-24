# Spec Delta

## MODIFIED Requirements

### Requirement: Incremental metadata sync

A metadata sync SHALL save, in order of modification time and then ID, every appeal the account can see that was
modified after the position: the modification time and DocNet ID of the newest stored appeal. With no stored appeal it
SHALL start from the appeals modified within the configured look-back period before now, one month unless configured
otherwise. A sync that stops part-way SHALL leave the store so the next sync continues after the last appeal it saved.

#### Scenario: Backfill

- **GIVEN** an empty store and no look-back configured
- **WHEN** a metadata sync runs
- **THEN** every appeal the account can see that was modified in the last month is stored, and no older one

#### Scenario: Look-back configured

- **GIVEN** an empty store and a look-back of 7 days
- **WHEN** a metadata sync runs
- **THEN** only the appeals modified in the last 7 days are stored

#### Scenario: Later sync after a long pause

- **GIVEN** the newest stored appeal was modified 3 months ago
- **WHEN** a metadata sync runs
- **THEN** it saves every appeal modified since that one, regardless of the look-back

#### Scenario: Nothing changed

- **GIVEN** a metadata sync has completed
- **WHEN** another runs and no appeal was modified since
- **THEN** no appeal is added and no stored appeal changes, other than appeals re-read in the overlap

#### Scenario: Sync stopped part-way

- **GIVEN** a metadata sync saved the first 2 pages of appeals and then stopped because DocNet was unreachable
- **WHEN** the next metadata sync runs
- **THEN** it starts after the last appeal of the second page

### Requirement: Overlap with the previous run

A metadata sync SHALL start re-reading from a configured interval before the position, so appeals committed in DocNet
with an earlier modification time after the previous run read past it are still picked up. Re-saving an appeal SHALL
be harmless.

#### Scenario: Late commit

- **GIVEN** the newest stored appeal was modified at time T, and an appeal with modification time T minus 1 second
  appears in DocNet afterwards
- **WHEN** a metadata sync runs with an overlap of 5 minutes
- **THEN** that appeal is stored

### Requirement: File failures do not stop the run

A file that is missing in DocNet or does not match its metadata SHALL be logged with the appeal's Suplika ID and the
reason, left pending so the next sync tries it again, and the file sync SHALL go on with the next appeal. Other
errors, such as an unreachable server or access denied, SHALL stop the run and be returned.

#### Scenario: Missing old file

- **GIVEN** two pending appeals, and DocNet returns not found for the first one's file
- **WHEN** a file sync runs
- **THEN** the second appeal's file is stored, and the first appeal is still pending

#### Scenario: Each file tried once per sync

- **GIVEN** a pending appeal whose file DocNet does not have
- **WHEN** a file sync runs
- **THEN** it requests that file once and then ends, rather than requesting it again

## ADDED Requirements

### Requirement: One sync at a time in the server

A sync SHALL refuse to start while another sync is running in the same server, rather than interleave with it.

#### Scenario: Second start

- **GIVEN** a sync is running
- **WHEN** another sync is started in the same server
- **THEN** the second one fails with an error saying a sync is already running, and changes nothing

## REMOVED Requirements

### Requirement: Capped runs

**Reason**: A sync fetches everything since the newest stored appeal; the prototype has no use for caps yet.

**Migration**: None. A sync that is stopped part-way continues on the next run, per «Incremental metadata sync».

### Requirement: Runs recorded

**Reason**: The prototype keeps no records of the sync itself. The outcome of the running sync is held in memory and
shown on the screen (see `appeals-ui`, «Starting a sync»).

**Migration**: Run records return with the debug screen in a later change.

### Requirement: Only one sync at a time

**Reason**: Syncs now run only inside the server, started from its screens, so a lock shared between processes is not
needed. Replaced by «One sync at a time in the server».

**Migration**: Run one server against a database.
