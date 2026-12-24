# Spec Delta

## MODIFIED Requirements

### Requirement: Appeals stored as synced

The store SHALL keep one record per appeal, with an ID of Suplika's own (a UUID) and the DocNet ID it came from as a
reference, holding what the DocNet client returns for it and the time it was last synced. Saving an appeal whose
DocNet ID is already stored SHALL replace its fields and keep its ID. Records Suplika keeps of its own SHALL also have
UUIDs. DocNet's IDs SHALL NOT leave the store as identifiers of Suplika's records.

#### Scenario: Appeal changed in DocNet

- **GIVEN** an appeal is stored with workflow state `ONCONSIDERATION`
- **WHEN** the same appeal is saved again with state `ONEXECUTION`
- **THEN** the store holds one record for that appeal, with state `ONEXECUTION` and the same ID as before

### Requirement: Pending files

The store SHALL list the appeals whose main document has metadata but no stored content, so the syncer knows what to
download.

#### Scenario: Scan replaced in DocNet

- **GIVEN** an appeal's scan is stored
- **WHEN** the appeal is saved again with document metadata carrying a different MD5
- **THEN** the appeal is listed as pending until content with the new MD5 is stored

## ADDED Requirements

### Requirement: Position of the newest stored appeal

The store SHALL return the modification time and DocNet ID of its newest stored appeal, ordered by modification time
and then DocNet ID, as the position a sync continues from. An empty store SHALL have no position.

#### Scenario: Resuming

- **GIVEN** the newest stored appeal was modified at time T and has DocNet ID N, and another appeal modified at T has a
  lower DocNet ID
- **WHEN** a sync reads the position
- **THEN** it gets time T and DocNet ID N

#### Scenario: Empty store

- **WHEN** a sync reads the position of a store with no appeals
- **THEN** it gets no position

### Requirement: Schema created from the entities

The store SHALL create, when the server starts, the tables and columns its record definitions need and the database
does not have yet. It SHALL NOT drop or change existing tables or columns, so starting again keeps what is stored.

#### Scenario: Second setup

- **GIVEN** a database that holds synced appeals
- **WHEN** the server starts again
- **THEN** it starts and the appeals remain

#### Scenario: Fresh database

- **WHEN** the server starts against an empty database
- **THEN** the tables for appeals and files are created

## REMOVED Requirements

### Requirement: Failed downloads recorded

**Reason**: The prototype keeps no records of the sync. A failed file is logged and stays pending, so each sync tries it
again (see `docnet-sync`, «File failures do not stop the run»).

**Migration**: None; the `file_failures` table is not created.

### Requirement: Saved sync position

**Reason**: The position is read from the stored appeals instead, per «Position of the newest stored appeal».

**Migration**: None; the `sync_positions` table is not created.

### Requirement: Sync run history

**Reason**: The prototype keeps no records of the sync itself.

**Migration**: Run history returns with the debug screen in a later change; the `sync_runs` table is not created.

### Requirement: Schema migrated explicitly

**Reason**: The schema is defined once, by the record definitions, and created from them at startup.

**Migration**: Recreate the development database when a change cannot be made by adding tables or columns, per
«Schema created from the entities».
