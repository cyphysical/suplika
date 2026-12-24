package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// AppealCursor is the position after which ListAppeals continues: the last appeal of the previous page.
type AppealCursor struct {
	ModifiedAt time.Time
	ID         string
}

const appealSelect = `
	select id, docnet_id, reg_number, reg_date, state, modified_at, file_content_type, file_size, file_md5,
		file_revision, synced_at
	from appeals`

// ListAppeals returns up to limit stored appeals, newest modified first, after the cursor if it is not nil.
func (s *Store) ListAppeals(ctx context.Context, limit int, after *AppealCursor) ([]Appeal, error) {
	q, args := appealSelect+` order by modified_at desc, id desc limit $1`, []any{limit}
	if after != nil {
		q = appealSelect + ` where (modified_at, id) < ($2, $3) order by modified_at desc, id desc limit $1`
		args = append(args, after.ModifiedAt, after.ID)
	}

	rows, err := s.pool.Query(ctx, q, args...)
	if err != nil {
		return nil, fmt.Errorf("store: listing appeals: %w", err)
	}

	appeals, err := pgx.CollectRows(rows, scanAppeal)
	if err != nil {
		return nil, fmt.Errorf("store: listing appeals: %w", err)
	}

	return appeals, nil
}

// Appeal returns the stored appeal with the given ID; ok is false when there is none.
func (s *Store) Appeal(ctx context.Context, id string) (a Appeal, ok bool, err error) {
	rows, err := s.pool.Query(ctx, appealSelect+` where id = $1`, id)
	if err != nil {
		return Appeal{}, false, fmt.Errorf("store: reading appeal %s: %w", id, err)
	}

	a, err = pgx.CollectExactlyOneRow(rows, scanAppeal)
	if errors.Is(err, pgx.ErrNoRows) {
		return Appeal{}, false, nil
	}

	if err != nil {
		return Appeal{}, false, fmt.Errorf("store: reading appeal %s: %w", id, err)
	}

	return a, true, nil
}

func scanAppeal(row pgx.CollectableRow) (Appeal, error) {
	var a Appeal
	var regNumber, contentType, md5 *string
	var regDate *time.Time
	var size *int64
	var revision *int

	if err := row.Scan(&a.ID, &a.DocnetID, &regNumber, &regDate, &a.State, &a.ModifiedAt, &contentType, &size, &md5,
		&revision, &a.SyncedAt); err != nil {
		return a, err
	}

	a.RegNumber, a.RegDate = deref(regNumber), deref(regDate)

	if md5 != nil {
		a.File = &FileInfo{ContentType: deref(contentType), Size: deref(size), MD5: *md5, Revision: deref(revision)}
	}

	return a, nil
}

// DocumentState is whether an appeal's main document content is stored.
type DocumentState string

const (
	DocumentStored  DocumentState = "stored"
	DocumentPending DocumentState = "pending"
	DocumentFailed  DocumentState = "failed"
)

// Document is an appeal's main document: its metadata and whether its content is stored.
type Document struct {
	FileInfo
	State DocumentState
	// FailureReason is set when State is DocumentFailed.
	FailureReason string
}

// Document returns the main document of the appeal with the given ID; ok is false when the appeal is not stored or
// has no document.
func (s *Store) Document(ctx context.Context, appealID string) (d Document, ok bool, err error) {
	var stored bool
	var reason *string

	err = s.pool.QueryRow(ctx, `
		select a.file_content_type, a.file_size, a.file_md5, a.file_revision, f.md5 is not null, ff.reason
		from appeals a
		left join files f on f.md5 = a.file_md5
		left join file_failures ff on ff.appeal_id = a.id and ff.md5 = a.file_md5
		where a.id = $1 and a.file_md5 is not null`, appealID).
		Scan(&d.ContentType, &d.Size, &d.MD5, &d.Revision, &stored, &reason)
	if errors.Is(err, pgx.ErrNoRows) {
		return Document{}, false, nil
	}

	if err != nil {
		return Document{}, false, fmt.Errorf("store: reading document of appeal %s: %w", appealID, err)
	}

	switch {
	case stored:
		d.State = DocumentStored
	case reason != nil:
		d.State, d.FailureReason = DocumentFailed, *reason
	default:
		d.State = DocumentPending
	}

	return d, true, nil
}

// Status is where syncing stands.
type Status struct {
	// Position is the appeals walk's saved position; HasPosition is false before the first sync.
	Position    Position
	HasPosition bool
	Appeals     int
	// Files counts appeals' main documents by state.
	FilesStored, FilesPending, FilesFailed int
}

// Status returns where syncing stands.
func (s *Store) Status(ctx context.Context) (Status, error) {
	var st Status

	err := s.pool.QueryRow(ctx, `
		select count(*),
			count(*) filter (where a.file_md5 is not null and f.md5 is not null),
			count(*) filter (where a.file_md5 is not null and f.md5 is null and ff.md5 is null),
			count(*) filter (where a.file_md5 is not null and f.md5 is null and ff.md5 is not null)
		from appeals a
		left join files f on f.md5 = a.file_md5
		left join file_failures ff on ff.appeal_id = a.id and ff.md5 = a.file_md5`).
		Scan(&st.Appeals, &st.FilesStored, &st.FilesPending, &st.FilesFailed)
	if err != nil {
		return Status{}, fmt.Errorf("store: reading status: %w", err)
	}

	st.Position, st.HasPosition, err = s.Position(ctx, "appeals")
	if err != nil {
		return Status{}, err
	}

	return st, nil
}

// runSelect reads sync runs. Callers add where, order and limit.
const runSelect = `
	select id, trigger, options, status, started_at, finished_at, appeals_saved, files_stored, files_failed, error
	from sync_runs`

// ListRuns returns up to limit runs, newest first.
func (s *Store) ListRuns(ctx context.Context, limit int) ([]Run, error) {
	rows, err := s.pool.Query(ctx, runSelect+` order by started_at desc, id desc limit $1`, limit)
	if err != nil {
		return nil, fmt.Errorf("store: listing runs: %w", err)
	}

	runs, err := pgx.CollectRows(rows, scanRun)
	if err != nil {
		return nil, fmt.Errorf("store: listing runs: %w", err)
	}

	return runs, nil
}

// RunningRun returns the run recorded as running; ok is false when there is none. A run left running by a process
// that died stays recorded as running until the next sync starts.
func (s *Store) RunningRun(ctx context.Context) (r Run, ok bool, err error) {
	return s.oneRun(ctx, runSelect+` where status = $1 order by started_at desc limit 1`, RunRunning)
}

// Run returns the run with the given ID; ok is false when there is none.
func (s *Store) Run(ctx context.Context, id string) (r Run, ok bool, err error) {
	return s.oneRun(ctx, runSelect+` where id = $1`, id)
}

func (s *Store) oneRun(ctx context.Context, q string, args ...any) (Run, bool, error) {
	rows, err := s.pool.Query(ctx, q, args...)
	if err != nil {
		return Run{}, false, fmt.Errorf("store: reading run: %w", err)
	}

	r, err := pgx.CollectExactlyOneRow(rows, scanRun)
	if errors.Is(err, pgx.ErrNoRows) {
		return Run{}, false, nil
	}

	if err != nil {
		return Run{}, false, fmt.Errorf("store: reading run: %w", err)
	}

	return r, true, nil
}

func scanRun(row pgx.CollectableRow) (Run, error) {
	var r Run
	var finishedAt *time.Time
	var message *string

	err := row.Scan(&r.ID, &r.Trigger, &r.Options, &r.Status, &r.StartedAt, &finishedAt, &r.AppealsSaved,
		&r.FilesStored, &r.FilesFailed, &message)
	r.FinishedAt, r.Error = deref(finishedAt), deref(message)

	return r, err
}
