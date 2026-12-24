-- Suplika's store: the first schema. IDs are Suplika's own UUIDs (version 7, ordered by time); DocNet's IDs are kept
-- only as references to the records they came from.

-- Appeals as the DocNet client returns them: no personal or text fields, and no original file names.
create table appeals (
    id                uuid primary key default uuidv7(),
    docnet_id         bigint      not null unique,
    reg_number        text,
    reg_date          timestamptz,
    state             text        not null,
    modified_at       timestamptz not null,
    file_content_type text,
    file_size         bigint,
    file_md5          text,
    file_revision     int,
    synced_at         timestamptz not null
);

create index appeals_modified_at on appeals (modified_at desc, id desc);
create index appeals_file_md5 on appeals (file_md5);

-- File contents, once per MD5, which is their key. No foreign key from appeals: metadata arrives before content.
create table files (
    md5          text primary key,
    size         bigint      not null,
    content_type text        not null,
    content      bytea       not null,
    stored_at    timestamptz not null
);

-- PDFs barely compress, so don't try.
alter table files alter column content set storage external;

-- Files that could not be stored, per appeal and MD5, so later runs skip them.
create table file_failures (
    appeal_id uuid        not null references appeals on delete cascade,
    md5       text        not null,
    reason    text        not null,
    failed_at timestamptz not null,
    primary key (appeal_id, md5)
);

-- Where each walk over DocNet stopped: the modification time and DocNet ID of the last record it saved.
create table sync_positions (
    name           text primary key,
    modified_at    timestamptz not null,
    last_docnet_id bigint      not null
);

create table sync_runs (
    id            uuid primary key default uuidv7(),
    trigger       text        not null,
    options       jsonb       not null,
    status        text        not null,
    started_at    timestamptz not null,
    finished_at   timestamptz,
    appeals_saved int         not null default 0,
    files_stored  int         not null default 0,
    files_failed  int         not null default 0,
    error         text
);

create index sync_runs_started_at on sync_runs (started_at desc, id desc);
