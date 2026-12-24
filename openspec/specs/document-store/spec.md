# document-store Specification

## Purpose

Suplika's own database of records synced from DocNet and of their files' contents, so OCR, search and analytics can
work without asking DocNet each time.

## Requirements

### Requirement: Appeals stored as synced

The store SHALL keep one record per appeal, with an ID of Suplika's own (a UUID) and the DocNet ID it came from as a
reference, holding what the DocNet client returns for it and the time it was last synced. Saving an appeal whose
DocNet ID is already stored SHALL replace its fields and keep its ID. Records Suplika keeps of its own, such as sync
runs, SHALL also have UUIDs. DocNet's IDs SHALL NOT leave the store as identifiers of Suplika's records.

#### Scenario: Appeal changed in DocNet

- **GIVEN** an appeal is stored with workflow state `ONCONSIDERATION`
- **WHEN** the same appeal is saved again with state `ONEXECUTION`
- **THEN** the store holds one record for that appeal, with state `ONEXECUTION`

### Requirement: No personal fields stored

The store SHALL NOT hold citizens' personal fields (name, address, contacts) or appeals' text fields. Files' original
names, which can contain personal data, SHALL NOT be stored either.

#### Scenario: Stored appeal

- **WHEN** an appeal is saved
- **THEN** its record holds only the ID, registration number and date, workflow state, modification time, sync time
  and the main document's content type, size, MD5 and revision

### Requirement: File contents stored once per MD5

The store SHALL keep each file's content in the database, keyed by its MD5, so a content shared by several records is
stored once.

#### Scenario: Same scan on two appeals

- **WHEN** two appeals reference documents with the same MD5 and both files are synced
- **THEN** the store holds that content once

### Requirement: Pending files

The store SHALL list the appeals whose main document has metadata but no stored content and no recorded failure for
that MD5, so the syncer knows what to download.

#### Scenario: Scan replaced in DocNet

- **GIVEN** an appeal's scan is stored
- **WHEN** the appeal is saved again with document metadata carrying a different MD5
- **THEN** the appeal is listed as pending until content with the new MD5 is stored

### Requirement: Failed downloads recorded

The store SHALL record, per appeal and MD5, why a file could not be stored, such as missing in DocNet or not matching
its metadata, so later runs skip it.

#### Scenario: File missing in DocNet

- **WHEN** a download fails because DocNet has no file for the appeal
- **THEN** the failure is recorded for that appeal and MD5, and the appeal is no longer listed as pending

### Requirement: Saved sync position

The store SHALL keep the syncer's position, the modification time and ID of the last appeal it saved, and return it on
the next run. An empty store SHALL have no position.

#### Scenario: Resuming

- **GIVEN** a run saved its position at an appeal modified at time T with ID N
- **WHEN** the next run reads the position
- **THEN** it gets time T and ID N

### Requirement: Sync run history

The store SHALL keep a record of every sync run: what started it, the options it ran with, when it started and
finished, its outcome, the numbers of appeals saved and files stored or failed, and its error if it failed. The counts
SHALL be updated while the run progresses.

#### Scenario: Run in progress

- **GIVEN** a metadata sync has saved 300 appeals and is still running
- **WHEN** the run's record is read
- **THEN** it shows the run as running, with 300 appeals saved and no finish time

### Requirement: Schema migrated explicitly

The store SHALL change its schema only when its caller asks for it, by applying versioned migrations the database does
not have yet. Applying them to an up-to-date database SHALL change nothing.

#### Scenario: Second setup

- **WHEN** the migrations are applied to an up-to-date database that holds synced appeals
- **THEN** the call succeeds and the appeals remain
