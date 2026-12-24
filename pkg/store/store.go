// Package store is Suplika's own database of records synced from DocNet and of their files' contents.
//
// It works on a PostgreSQL pool its caller opens and passes in, and reads no environment variables or files. It knows
// the records it stores, not DocNet's API.
package store

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"time"

	"github.com/golang-migrate/migrate/v4"
	pgxmigrate "github.com/golang-migrate/migrate/v4/database/pgx/v5"
	"github.com/golang-migrate/migrate/v4/source/iofs"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
)

// migrations are the schema's versions, in golang-migrate's format. `make migrate-up` applies the same files.
//
//go:embed migrations/*.sql
var migrations embed.FS

// syncLockKey is the advisory lock that lets only one sync run against a database at a time.
const syncLockKey int64 = 0x5375706c696b61 // "Suplika"

// Store reads and writes Suplika's tables through a PostgreSQL pool. It is safe for concurrent use.
type Store struct {
	pool *pgxpool.Pool
}

// New returns a store using pool. It does not change the schema; call Migrate for that.
func New(pool *pgxpool.Pool) *Store {
	return &Store{pool: pool}
}

// Migrate applies the migrations the database does not have yet, in the schema the pool's search_path names.
// Running it on an up-to-date database changes nothing.
func (s *Store) Migrate(ctx context.Context) error {
	src, err := iofs.New(migrations, "migrations")
	if err != nil {
		return fmt.Errorf("store: reading migrations: %w", err)
	}

	// The driver checks out a connection of the pool for its whole life. Closing it gives the connection back and
	// closes db, but not the pool.
	db := stdlib.OpenDBFromPool(s.pool)

	driver, err := pgxmigrate.WithInstance(db, &pgxmigrate.Config{})
	if err != nil {
		_ = db.Close()

		return fmt.Errorf("store: migrating: %w", err)
	}

	m, err := migrate.NewWithInstance("iofs", src, "pgx5", driver)
	if err != nil {
		_ = driver.Close()

		return fmt.Errorf("store: migrating: %w", err)
	}

	defer func() { _, _ = m.Close() }()

	// Stop between migrations when ctx is cancelled; a migration already started runs to its end.
	stop := context.AfterFunc(ctx, func() { m.GracefulStop <- true })
	defer stop()

	if err := m.Up(); err != nil && !errors.Is(err, migrate.ErrNoChange) {
		return fmt.Errorf("store: migrating: %w", err)
	}

	return nil
}

// Appeal is an appeal as stored: what the DocNet client returns for it, without personal or text fields.
type Appeal struct {
	// ID is Suplika's own ID, a UUID the store assigns on the first save; SaveAppeals ignores it.
	ID string
	// DocnetID is the ID of the record in DocNet the appeal was synced from. Saving matches appeals by it.
	DocnetID int64
	// RegNumber is empty and RegDate zero while the appeal is not registered.
	RegNumber  string
	RegDate    time.Time
	State      string
	ModifiedAt time.Time
	// File is the main document's metadata, or nil when the appeal has none.
	File *FileInfo
	// SyncedAt is when the appeal was last saved. SaveAppeals sets it.
	SyncedAt time.Time
}

// FileInfo is a file's metadata, without its original name, which can hold personal data.
type FileInfo struct {
	ContentType string
	Size        int64
	MD5         string
	Revision    int
}

// Position is where a walk over DocNet's records stopped: the modification time and DocNet ID of the last record it
// saved.
type Position struct {
	ModifiedAt   time.Time
	LastDocnetID int64
}

// Position returns the saved position of the walk called name; ok is false when there is none.
func (s *Store) Position(ctx context.Context, name string) (pos Position, ok bool, err error) {
	err = s.pool.QueryRow(ctx, `select modified_at, last_docnet_id from sync_positions where name = $1`, name).
		Scan(&pos.ModifiedAt, &pos.LastDocnetID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Position{}, false, nil
	}

	if err != nil {
		return Position{}, false, fmt.Errorf("store: reading position %s: %w", name, err)
	}

	return pos, true, nil
}

// SaveAppeals upserts appeals, saves pos as the position of the walk called name, and adds the number of appeals to
// the run's count, all in one transaction.
func (s *Store) SaveAppeals(ctx context.Context, runID, name string, appeals []Appeal, pos Position) error {
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		now := time.Now()

		batch := &pgx.Batch{}
		for _, a := range appeals {
			var contentType, md5 *string
			var size *int64
			var revision *int
			if f := a.File; f != nil {
				contentType, md5, size, revision = &f.ContentType, &f.MD5, &f.Size, &f.Revision
			}

			batch.Queue(`
				insert into appeals (docnet_id, reg_number, reg_date, state, modified_at, file_content_type, file_size,
					file_md5, file_revision, synced_at)
				values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
				on conflict (docnet_id) do update set reg_number = excluded.reg_number, reg_date = excluded.reg_date,
					state = excluded.state, modified_at = excluded.modified_at,
					file_content_type = excluded.file_content_type, file_size = excluded.file_size,
					file_md5 = excluded.file_md5, file_revision = excluded.file_revision,
					synced_at = excluded.synced_at`,
				a.DocnetID, nullString(a.RegNumber), nullTime(a.RegDate), a.State, a.ModifiedAt, contentType, size, md5,
				revision, now)
		}

		batch.Queue(`
			insert into sync_positions (name, modified_at, last_docnet_id) values ($1, $2, $3)
			on conflict (name) do update set modified_at = excluded.modified_at,
				last_docnet_id = excluded.last_docnet_id`,
			name, pos.ModifiedAt, pos.LastDocnetID)
		batch.Queue(`update sync_runs set appeals_saved = appeals_saved + $2 where id = $1`, runID, len(appeals))

		return tx.SendBatch(ctx, batch).Close()
	})
	if err != nil {
		return fmt.Errorf("store: saving %d appeals: %w", len(appeals), err)
	}

	return nil
}

func nullString(s string) *string {
	if s == "" {
		return nil
	}

	return &s
}

func nullTime(t time.Time) *time.Time {
	if t.IsZero() {
		return nil
	}

	return &t
}

func deref[T any](p *T) T {
	var zero T
	if p == nil {
		return zero
	}

	return *p
}
