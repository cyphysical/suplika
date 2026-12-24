# graphql-api Specification

## Purpose

The GraphQL API Suplika's front end uses to browse synced appeals and to watch, start and review syncs from DocNet.

## Requirements

### Requirement: Listing appeals

The API SHALL list stored appeals, newest modified first, in pages of a size the client gives, with an opaque cursor
to fetch the next page. Each appeal SHALL carry its ID, registration number and date, state, modification and sync
times, and its main document if it has one.

#### Scenario: Two pages

- **GIVEN** 30 appeals are stored
- **WHEN** a client asks for 20 appeals, then for 20 more after the returned cursor
- **THEN** it gets 20 and then 10 appeals, none twice, newest modified first, and the second page says there are no
  more

### Requirement: One appeal by ID

The API SHALL return one stored appeal by Suplika's ID for it, a UUID, or null when there is none. An ID that is not a
UUID, such as a DocNet ID, SHALL be an error.

#### Scenario: Unknown appeal

- **WHEN** a client asks for an appeal ID that is not stored
- **THEN** it gets null and no error

### Requirement: Document state

An appeal's document SHALL show its content type, size, MD5 and revision, and whether its content is stored, pending
or failed, with the failure's reason. File contents and original names SHALL NOT be exposed.

#### Scenario: Missing file

- **GIVEN** an appeal whose file download failed because DocNet had no file
- **WHEN** a client reads the appeal
- **THEN** its document shows the state failed and the reason not found

### Requirement: Sync status

The API SHALL report the saved sync position, the numbers of stored appeals and of stored, pending and failed files,
and the run in progress, or none.

#### Scenario: Idle store

- **GIVEN** a completed sync and no run in progress
- **WHEN** a client reads the sync status
- **THEN** it gets the position and counts, and no run in progress

### Requirement: Sync runs

The API SHALL list the most recent sync runs, newest first, up to a number the client gives, and return one run by
ID. Each run SHALL carry its trigger, options, status, start and finish times, counts and error.

#### Scenario: Run history

- **GIVEN** three runs have been recorded
- **WHEN** a client asks for the 2 most recent runs
- **THEN** it gets the newest two, newest first

### Requirement: Starting a sync

A client SHALL be able to start a sync with explicit caps for appeals and files, where 0 means no limit, and an
explicit overlap. The run SHALL be recorded with the trigger `api`, returned at once as running, and continue after the
request ends.

#### Scenario: Manual sync

- **WHEN** a client starts a sync with caps of 50 appeals and 50 files and an overlap of 5 minutes
- **THEN** it gets a running run with those options, and polling that run later shows it succeeded with its counts

### Requirement: One sync at a time through the API

Starting a sync while another is in progress, from the API or from the sync command, SHALL fail with an error saying a
sync is already running, and SHALL NOT record a new run.

#### Scenario: Double click

- **GIVEN** a sync started through the API is running
- **WHEN** a client starts another
- **THEN** it gets an error saying a sync is already running

### Requirement: Invalid sync options

Starting a sync with a cap below 0 or a negative overlap SHALL fail with an error naming the option, before any run
is recorded.

#### Scenario: Negative cap

- **WHEN** a client starts a sync with an appeals cap of -1
- **THEN** it gets an error naming the appeals cap, and no run is recorded
