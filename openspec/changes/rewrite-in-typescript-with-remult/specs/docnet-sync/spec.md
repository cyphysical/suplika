# Spec Delta

## MODIFIED Requirements

### Requirement: Appeals sharing a modification time

Listing appeals for import SHALL neither skip nor repeat forever appeals that share a modification time, including
when more of them share it than fit in one request.

#### Scenario: Batch update in DocNet

- **GIVEN** 250 appeals share one modification time and DocNet is asked for 100 appeals at a time
- **WHEN** appeals are listed for import over a period that includes that time
- **THEN** all 250 are listed once each, with the appeals modified later

## ADDED Requirements

### Requirement: Appeals listed for import

Listing for import SHALL read from DocNet every appeal the account can see that was modified within the chosen period
before now, newest modified first, and SHALL NOT store anything. The periods SHALL be 1 day, 1 week, 1 month (30
days), 90 days and 1 year.

#### Scenario: One week

- **GIVEN** DocNet has 3 appeals modified in the last week and 2 modified before it
- **WHEN** appeals are listed for import with the period of 1 week
- **THEN** the 3 appeals are listed, newest first, and the store is unchanged

#### Scenario: Unknown period

- **WHEN** a listing is asked for a period that is not one of the five
- **THEN** it fails without asking DocNet

### Requirement: Import status of listed appeals

Each listed appeal SHALL be marked new if it is not stored, imported if it is stored with the same registration number
and date, state, modification time and document metadata, and changed if it is stored and any of those differ.

#### Scenario: State changed in DocNet

- **GIVEN** an appeal is stored with state `ONCONSIDERATION`, and DocNet now has it with state `ONEXECUTION`
- **WHEN** appeals are listed for import over a period that includes it
- **THEN** it is marked changed

#### Scenario: Not stored

- **WHEN** a listed appeal is not stored
- **THEN** it is marked new

### Requirement: Selected appeals imported

Importing SHALL store the metadata of the selected appeals from the latest listing, in one transaction: a new appeal is
added and a stored one is updated, keeping its ID. It SHALL NOT download files or touch appeals that were not selected.
Selecting an appeal that is not in the latest listing SHALL fail and store nothing.

#### Scenario: Two of three

- **GIVEN** a listing holds 3 new appeals
- **WHEN** 2 of them are imported
- **THEN** those 2 are stored with their document metadata and no scan, and the third is still new in the listing

#### Scenario: Changed appeal updated

- **GIVEN** a listed appeal is marked changed
- **WHEN** it is imported
- **THEN** its stored copy has DocNet's current fields and the same ID as before, and it is marked imported

#### Scenario: Stale selection

- **GIVEN** the server restarted after a listing
- **WHEN** appeals from that listing are imported
- **THEN** the import fails asking to list again, and nothing is stored

### Requirement: Scan downloaded on request

The main document of an appeal SHALL be downloaded from DocNet only when its scan is requested and its content is not
stored yet. It SHALL be stored only if it matches the appeal's recorded size and MD5, and later requests SHALL be
served from the store. A failed download SHALL NOT be stored, and SHALL be logged with the appeal's Suplika ID and the
reason. Simultaneous requests for the same file SHALL download it once.

#### Scenario: First request

- **GIVEN** an appeal is stored with document metadata and no content
- **WHEN** its scan is requested
- **THEN** the file is downloaded from DocNet, stored under its MD5, and returned

#### Scenario: Later request

- **GIVEN** an appeal's scan was stored on an earlier request
- **WHEN** its scan is requested again
- **THEN** it is returned from the store and nothing is requested from DocNet

#### Scenario: Missing in DocNet

- **GIVEN** DocNet returns not found for an appeal's file
- **WHEN** its scan is requested
- **THEN** the request fails saying the scan is missing in DocNet, nothing is stored, and the next request tries again

#### Scenario: Content does not match

- **GIVEN** DocNet returns a file whose MD5 differs from the appeal's metadata
- **WHEN** its scan is requested
- **THEN** the request fails saying the scan does not match, and nothing is stored

#### Scenario: Two requests at once

- **WHEN** an appeal's scan is requested twice before the first download ends
- **THEN** DocNet is asked for the file once, and both requests get it

## REMOVED Requirements

### Requirement: Incremental metadata sync

**Reason**: Appeals are no longer copied automatically. Staff list the appeals modified in a chosen period and import
the ones they select.

**Migration**: See «Appeals listed for import» and «Selected appeals imported».

### Requirement: Overlap with the previous run

**Reason**: There is no position to continue from; each listing covers the chosen period up to now.

**Migration**: None.

### Requirement: Capped runs

**Reason**: A listing covers a chosen period, and an import covers the selected appeals.

**Migration**: None.

### Requirement: File sync

**Reason**: Downloading every scan is slow and fetches files nobody opens.

**Migration**: Scans are downloaded when requested, per «Scan downloaded on request».

### Requirement: File failures do not stop the run

**Reason**: Files are no longer downloaded in bulk.

**Migration**: A failed download is reported to whoever requested the scan, per «Scan downloaded on request».

### Requirement: Only one sync at a time

**Reason**: A listing stores nothing, and an import is one transaction, so running two at once is harmless.

**Migration**: None.

### Requirement: Runs recorded

**Reason**: The prototype keeps no records of listings or imports.

**Migration**: Records return with a debug screen in a later change, if needed.
