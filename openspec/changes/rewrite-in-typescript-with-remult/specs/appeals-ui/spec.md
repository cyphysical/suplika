# Spec Delta

## Purpose

The screens through which the department's staff browse the appeals synced from DocNet, open an appeal with its scan,
and start a sync.

## ADDED Requirements

### Requirement: Appeal list

The main screen SHALL list the stored appeals, newest modified first, in pages. Each row SHALL show the registration
number and date, the state, the modification time and whether the appeal's scan is stored, and SHALL open the appeal.

#### Scenario: Stored appeals

- **GIVEN** 30 appeals are stored and a page holds 25
- **WHEN** a user opens the main screen
- **THEN** the 25 most recently modified appeals are listed, newest first, and the next page holds the other 5

#### Scenario: Unregistered appeal

- **WHEN** a listed appeal has no registration number or date yet
- **THEN** its row says it is not registered, instead of showing empty values

### Requirement: Readable states

The screens SHALL show an appeal's workflow state by a Ukrainian name, and SHALL show a state that has no known name as
DocNet's code for it.

#### Scenario: Unknown state

- **GIVEN** an appeal's state is a code Suplika has no name for
- **WHEN** the appeal is listed
- **THEN** its row shows that code

### Requirement: Appeal screen

Opening an appeal SHALL show its registration number and date, state, modification time, the time Suplika last synced
it, and its main document's content type and size. The appeal SHALL be addressed by Suplika's ID, never by DocNet's.

#### Scenario: Opened from the list

- **WHEN** a user opens an appeal from the list
- **THEN** its screen shows that appeal's metadata, and its address holds the appeal's UUID

#### Scenario: Unknown appeal

- **WHEN** a user opens the address of an appeal that is not stored
- **THEN** the screen says the appeal was not found

### Requirement: Scan shown with the appeal

The appeal screen SHALL show the stored scan of the appeal's main document in the page, with its stored content type.
An appeal whose scan is not stored yet SHALL say so, and one without a document SHALL say it has none.

#### Scenario: Scan stored

- **GIVEN** an appeal's PDF scan is stored
- **WHEN** a user opens the appeal
- **THEN** the PDF is shown in the page, served by Suplika and not fetched from DocNet

#### Scenario: Scan not stored yet

- **GIVEN** an appeal has document metadata but its content is not stored
- **WHEN** a user opens the appeal
- **THEN** the screen says the scan has not been downloaded yet

### Requirement: Starting a sync

The main screen SHALL have a button that starts a sync in the background. While the sync runs the button SHALL show it
is running and SHALL NOT start another. When the sync ends the screen SHALL say whether it succeeded, with the numbers
of appeals saved and files stored, or failed, with its error, and the list SHALL show the saved appeals.

#### Scenario: Sync from the button

- **WHEN** a user presses the sync button and the sync saves 3 appeals and stores 2 scans
- **THEN** the button shows the sync running until it ends, then the screen reports 3 appeals and 2 files, and the
  list includes the 3 appeals

#### Scenario: Sync fails

- **WHEN** a sync started from the button stops because DocNet denies access
- **THEN** the screen says the sync failed and shows the error

#### Scenario: Two users press the button

- **GIVEN** a sync is running
- **WHEN** a user on another screen presses the sync button
- **THEN** no second sync starts, and that user sees that a sync is already running

### Requirement: Interface in Ukrainian

All text on the screens SHALL be in Ukrainian, using the department's terms.

#### Scenario: Main screen

- **WHEN** a user opens the main screen
- **THEN** its headings, column names, button and messages are in Ukrainian
