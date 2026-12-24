# unitybase-client Specification

## Purpose

Lets Go code connect to a UnityBase server, such as Megapolis.DocNet, and run select queries against its entities,
with the server's errors reported in a form callers can branch on.

## Requirements

### Requirement: Explicit connection settings

A connection SHALL be created only from settings the caller passes in: the server's base URL, the user to authenticate
as, and the HTTP client to send requests with. The client SHALL NOT read environment variables or files, and SHALL NOT
substitute a default for a missing setting.

#### Scenario: All settings given

- **WHEN** a caller creates a connection with a base URL, a user and an HTTP client
- **THEN** the connection is created and sends its requests through that HTTP client

#### Scenario: A setting is missing

- **WHEN** a caller creates a connection without a base URL, a user or an HTTP client
- **THEN** creation fails with an error naming the missing setting, and no request is sent

### Requirement: UBIP authentication

Every request to the server SHALL carry the header `Authorization: UBIP <user>`, with the user from the connection
settings.

#### Scenario: Header on a select

- **WHEN** a caller runs a select through a connection created for user `integration`
- **THEN** the HTTP request carries `Authorization: UBIP integration`

### Requirement: Building select queries

A caller SHALL be able to build a select on one entity by naming its attributes, adding conditions (combined with AND),
ordering by attributes ascending or descending, and setting a limit and an offset. Each building step SHALL return a
new query and leave the one it was called on unchanged.

#### Scenario: Branching from a shared base

- **WHEN** a caller builds a base query on `doc_appldoc` with attribute `ID`, then adds condition `ID equal 1` to it in
  one branch and `ID equal 2` in another
- **THEN** the first branch holds only the first condition, the second only the second, and the base holds none

### Requirement: Inspecting the request without sending it

A caller SHALL be able to get the exact UBQL request a query would send, without sending it. Attributes SHALL appear in
`fieldList`, conditions in `whereList` as `{"expression": "[attr]", "condition": ..., "values": {...}}`, ordering in
`orderList`, and the limit and offset in `options`.

#### Scenario: A full query

- **WHEN** a caller builds a select on `doc_appldoc` with attributes `ID` and `regDate`, condition `regDate moreEqual
  2026-12-01T00:00:00Z`, descending order by `regDate`, and limit 10, and asks for its request
- **THEN** the result is a `select` on `doc_appldoc` with those two attributes in `fieldList`, one `moreEqual` condition
  on `[regDate]` whose value is `2026-12-01T00:00:00Z`, one descending order on `[regDate]`, and `limit` 10 in `options`

### Requirement: Running a select

Running a query SHALL send it to the server's `POST /ubql` endpoint as a one-element array and return the result rows
in server order, each row keyed by attribute name as given in the response's `resultData.fields`.

#### Scenario: Rows returned

- **WHEN** the server answers with fields `ID` and `regNumber` and two rows of data
- **THEN** the caller gets two rows, each with values under `ID` and `regNumber`, in the order the server sent them

### Requirement: Access-denied errors

When the server refuses a request with `{"success": false}` and an error message containing `Access deny`, or with HTTP
403, the client SHALL return an error that callers can identify as access denied, keeping the HTTP status and the
server's message available.

#### Scenario: Server refuses the read

- **WHEN** the server answers a select with HTTP 403 and `{"success": false, "errMsg": "<<<Access deny>>>"}`
- **THEN** the returned error is identified as access denied and carries status 403 and the server's message

### Requirement: Other server errors

Any other non-2xx response, or a body that cannot be read as a UBQL result, SHALL produce an error carrying the HTTP
status and whatever message the server sent, distinct from access denied.

#### Scenario: Bare HTTP 500

- **WHEN** the server answers a select with HTTP 500 and an empty body, as it does for an unknown attribute
- **THEN** the returned error carries status 500, and is not identified as access denied

### Requirement: File metadata

The client SHALL decode a file attribute's value, a JSON string, into its original name, content type, size, MD5,
revision and storage fields. A null or empty value SHALL mean the record has no file.

#### Scenario: Metadata present

- **WHEN** a select returns `{"origName": "scan.pdf", "ct": "application/pdf", "size": 48213, "md5": "…"}` as a file
  attribute's value
- **THEN** decoding it gives that name, content type, size and MD5

#### Scenario: No file

- **WHEN** a file attribute's value is null or an empty string
- **THEN** decoding it gives no metadata and no error

### Requirement: Downloading a file

A caller SHALL be able to download the content of a record's file attribute, given the entity, attribute and record
ID, through `GET /getDocument` with UBIP authentication. A missing file (HTTP 404) SHALL produce an error callers can
identify as not found.

#### Scenario: File downloaded

- **WHEN** a caller downloads attribute `document` of record 42 in `doc_appldoc`
- **THEN** the client requests `/getDocument` with `entity=doc_appldoc`, `attribute=document` and `ID=42`, and returns
  the response body as the content

#### Scenario: File missing

- **WHEN** the server answers the download with HTTP 404
- **THEN** the returned error is identified as not found, and not as access denied

### Requirement: Checking a file's integrity

The client SHALL offer a check of content against a file's metadata that fails, identifiably, when the size or the MD5
differ. The check SHALL run only when the caller asks for it.

#### Scenario: Content differs

- **WHEN** a caller checks content of the recorded size but with one byte changed
- **THEN** the check fails with an integrity error
