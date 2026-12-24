# Spec Delta

## Purpose

The screens through which the department's staff choose which appeals to import from DocNet in a window, browse the imported
appeals, and open an appeal with its scan.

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

Opening an appeal SHALL show its registration number and date, state, modification time, the time Suplika last imported
it, and its main document's content type and size. The appeal SHALL be addressed by Suplika's ID, never by DocNet's.

#### Scenario: Opened from the list

- **WHEN** a user opens an appeal from the list
- **THEN** its screen shows that appeal's metadata, and its address holds the appeal's UUID

#### Scenario: Unknown appeal

- **WHEN** a user opens the address of an appeal that is not stored
- **THEN** the screen says the appeal was not found

### Requirement: Scan shown with the appeal

The appeal screen SHALL show the scan of the appeal's main document in the page, with its stored content type. A scan
that is not stored yet SHALL be downloaded when the appeal is opened, the screen saying it is downloading meanwhile; a
download that fails SHALL show why. An appeal without a document SHALL say it has none.

#### Scenario: Scan stored

- **GIVEN** an appeal's PDF scan is stored
- **WHEN** a user opens the appeal
- **THEN** the PDF is shown in the page, served by Suplika and not fetched from DocNet

#### Scenario: Scan not stored yet

- **GIVEN** an appeal has document metadata but its content is not stored
- **WHEN** a user opens the appeal
- **THEN** the screen says the scan is downloading from DocNet, then shows it

#### Scenario: Scan missing in DocNet

- **GIVEN** DocNet does not have an appeal's file
- **WHEN** a user opens the appeal
- **THEN** the screen shows the appeal's metadata and says the scan could not be downloaded because DocNet does not
  have it

### Requirement: Import window

The main screen SHALL have a button that opens the import window over it. The import window SHALL have a choice of period (1
day, 1 week, 1 month, 90 days, 1 year; 1 month at first) and a button that lists the appeals modified in that period
from DocNet, showing for each its registration number and date, state, modification time and whether it is new,
imported or changed. While the listing runs the window SHALL say so; if it fails the window SHALL show the error.

#### Scenario: Listing

- **GIVEN** DocNet has 4 appeals modified in the last week, one of them stored unchanged and one stored with an older
  state
- **WHEN** a user chooses 1 week and lists the appeals
- **THEN** the 4 appeals are shown newest first, 2 marked new, 1 imported and 1 changed, and nothing is stored

#### Scenario: DocNet unreachable

- **WHEN** a user lists the appeals and DocNet does not answer
- **THEN** the window says the listing failed and shows the error

### Requirement: Choosing what to import

Each listed appeal SHALL have a checkbox, with one checkbox to select every listed appeal and a button to select the
new and changed ones; nothing SHALL be selected at first. A button SHALL import the selected appeals, showing how many
are selected. After the import the window SHALL say how many were imported and mark them imported, and the main
screen SHALL list them.

#### Scenario: Importing two

- **GIVEN** 3 new appeals are listed
- **WHEN** a user ticks 2 of them and presses the import button
- **THEN** the window reports 2 appeals imported and marks them imported, the third stays new, and the main screen
  lists the 2

#### Scenario: Nothing selected

- **WHEN** no listed appeal is selected
- **THEN** the import button cannot be pressed

### Requirement: Interface in Ukrainian

All text on the screens SHALL be in Ukrainian, using the department's terms.

#### Scenario: Main screen

- **WHEN** a user opens the main screen
- **THEN** its headings, column names, buttons and messages are in Ukrainian
