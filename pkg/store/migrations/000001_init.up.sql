-- Suplika's store: the first schema.

-- Appeals as the DocNet client returns them: no personal or text fields, and no original file names.
create table appeals (
    id                bigint primary key,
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

-- File contents, once per MD5. No foreign key from appeals: metadata arrives before content.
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
    appeal_id bigint      not null,
    md5       text        not null,
    reason    text        not null,
    failed_at timestamptz not null,
    primary key (appeal_id, md5)
);

-- Where each walk stopped: the modification time and ID of the last record it saved.
create table sync_positions (
    name        text primary key,
    modified_at timestamptz not null,
    last_id     bigint      not null
);

create table sync_runs (
    id            bigserial primary key,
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
