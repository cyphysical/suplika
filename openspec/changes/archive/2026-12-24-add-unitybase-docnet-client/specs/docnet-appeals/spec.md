# Spec Delta

## Purpose

Lets Suplika read citizens' written appeals from Megapolis.DocNet as typed records, through the access rights of the
account it connects with.

## ADDED Requirements

### Requirement: Listing appeals

A caller SHALL be able to list written appeals, given a limit, ordered from the most recently modified. Each appeal
SHALL carry its ID, registration number, registration date, workflow state and modification time.

#### Scenario: Latest appeals

- **WHEN** a caller lists appeals with limit 5 and the account can see at least 5 appeals
- **THEN** the caller gets 5 appeals, each with an ID, ordered by modification time, newest first

#### Scenario: Unregistered appeal

- **WHEN** an appeal the account can see has no registration number or date yet
- **THEN** it is returned with those fields empty, not as an error

### Requirement: Reading through access-checked records

Appeals SHALL be read from DocNet's appeal entity `doc_appldoc`, which applies the account's access rights, and never
from the base registry `doc_document`, which does not.

#### Scenario: Request names the appeal entity

- **WHEN** a caller lists appeals
- **THEN** the request sent to DocNet selects from `doc_appldoc`

### Requirement: No personal data read

Listing appeals SHALL NOT request the citizen's personal fields (name, address, contacts) or the appeal's text fields,
such as its short summary.

#### Scenario: Requested attributes

- **WHEN** a caller lists appeals
- **THEN** the request asks only for the ID, registration number, registration date, workflow state, modification
  time and the main document's metadata

### Requirement: Errors passed through

Errors from the connection SHALL reach the caller unchanged, so an access-denied refusal stays identifiable as such.

#### Scenario: Access denied while listing

- **WHEN** DocNet refuses the select with `Access deny`
- **THEN** the caller gets an error identified as access denied, and no appeals

### Requirement: Main document metadata

Each listed appeal SHALL carry the metadata of its main document (original name, content type, size, MD5, revision),
or none when the appeal has no document. The original name can contain personal data.

#### Scenario: Appeal with a scan

- **WHEN** a caller lists appeals and an appeal has a scanned document
- **THEN** that appeal carries the document's content type, size and MD5

#### Scenario: Appeal without a document

- **WHEN** an appeal has no document
- **THEN** it is returned with no document metadata, not as an error

### Requirement: Downloading the main document

A caller SHALL be able to download an appeal's main document by the appeal's ID, as a stream of its content, through
the appeal entity's access rights. The content SHALL NOT be checked implicitly.

#### Scenario: Download and check

- **WHEN** a caller downloads the main document of an appeal returned by a listing, and checks it against that
  appeal's document metadata
- **THEN** the content's size and MD5 match the metadata
