# Spec Delta

## MODIFIED Requirements

### Requirement: Appeals stored as synced

The store SHALL keep one record per appeal, with an ID of Suplika's own (a UUID) and the DocNet ID it came from as a
reference, holding what the DocNet client returns for it and the time it was last imported. Saving an appeal whose
DocNet ID is already stored SHALL replace its fields and keep its ID. Records Suplika keeps of its own SHALL also have
UUIDs. DocNet's IDs SHALL NOT leave the store as identifiers of Suplika's records.

#### Scenario: Appeal changed in DocNet

- **GIVEN** an appeal is stored with workflow state `ONCONSIDERATION`
- **WHEN** the same appeal is saved again with state `ONEXECUTION`
- **THEN** the store holds one record for that appeal, with state `ONEXECUTION` and the same ID as before

## ADDED Requirements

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

### Requirement: Pending files

**Reason**: Files are no longer downloaded in bulk, so nothing needs the list of appeals whose scan is not stored.
Whether a scan is stored is read per appeal instead.

**Migration**: None.

### Requirement: Failed downloads recorded

**Reason**: The prototype keeps no records of downloads. A failed download is logged and tried again on the next
request (see `docnet-sync`, «Scan downloaded on request»).

**Migration**: None; the `file_failures` table is not created.

### Requirement: Saved sync position

**Reason**: There is no position: each listing for import covers a chosen period up to now.

**Migration**: None; the `sync_positions` table is not created.

### Requirement: Sync run history

**Reason**: The prototype keeps no records of listings or imports.

**Migration**: Run history returns with the debug screen in a later change; the `sync_runs` table is not created.

### Requirement: Schema migrated explicitly

**Reason**: The schema is defined once, by the record definitions, and created from them at startup.

**Migration**: Recreate the development database when a change cannot be made by adding tables or columns, per
«Schema created from the entities».
