package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// PendingFile is an appeal's main document whose content is not stored and has not failed for this MD5.
type PendingFile struct {
	AppealID string
	// DocnetID is the appeal's ID in DocNet, to download the file by.
	DocnetID int64
	File     FileInfo
}

// PendingFiles returns up to limit pending files, for the most recently modified appeals first.
func (s *Store) PendingFiles(ctx context.Context, limit int) ([]PendingFile, error) {
	rows, err := s.pool.Query(ctx, `
		select a.id, a.docnet_id, a.file_content_type, a.file_size, a.file_md5, a.file_revision
		from appeals a
		where a.file_md5 is not null
			and not exists (select 1 from files f where f.md5 = a.file_md5)
			and not exists (select 1 from file_failures ff where ff.appeal_id = a.id and ff.md5 = a.file_md5)
		order by a.modified_at desc, a.id desc
		limit $1`, limit)
	if err != nil {
		return nil, fmt.Errorf("store: listing pending files: %w", err)
	}

	pending, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (PendingFile, error) {
		var p PendingFile

		err := row.Scan(&p.AppealID, &p.DocnetID, &p.File.ContentType, &p.File.Size, &p.File.MD5, &p.File.Revision)

		return p, err
	})
	if err != nil {
		return nil, fmt.Errorf("store: listing pending files: %w", err)
	}

	return pending, nil
}

// StoreFile saves content under info.MD5 and counts it as stored by the run, in one transaction. Content already
// stored under that MD5 is kept as it is.
func (s *Store) StoreFile(ctx context.Context, runID string, info FileInfo, content []byte) error {
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `
			insert into files (md5, size, content_type, content, stored_at) values ($1, $2, $3, $4, $5)
			on conflict (md5) do nothing`,
			info.MD5, info.Size, info.ContentType, content, time.Now()); err != nil {
			return err
		}

		_, err := tx.Exec(ctx, `update sync_runs set files_stored = files_stored + 1 where id = $1`, runID)

		return err
	})
	if err != nil {
		return fmt.Errorf("store: storing file %s: %w", info.MD5, err)
	}

	return nil
}

// RecordFileFailure records why the appeal's file with the given MD5 could not be stored, and counts it as failed by
// the run, in one transaction.
func (s *Store) RecordFileFailure(ctx context.Context, runID, appealID, md5, reason string) error {
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `
			insert into file_failures (appeal_id, md5, reason, failed_at) values ($1, $2, $3, $4)
			on conflict (appeal_id, md5) do update set reason = excluded.reason, failed_at = excluded.failed_at`,
			appealID, md5, reason, time.Now()); err != nil {
			return err
		}

		_, err := tx.Exec(ctx, `update sync_runs set files_failed = files_failed + 1 where id = $1`, runID)

		return err
	})
	if err != nil {
		return fmt.Errorf("store: recording failure of appeal %s file %s: %w", appealID, md5, err)
	}

	return nil
}

// FileContent returns the stored content with the given MD5; ok is false when it is not stored.
func (s *Store) FileContent(ctx context.Context, md5 string) (content []byte, ok bool, err error) {
	err = s.pool.QueryRow(ctx, `select content from files where md5 = $1`, md5).Scan(&content)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, false, nil
	}

	if err != nil {
		return nil, false, fmt.Errorf("store: reading file %s: %w", md5, err)
	}

	return content, true, nil
}
