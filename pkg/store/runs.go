package store

import (
	"context"
	"encoding/json"
	"fmt"
	"time"
)

// RunStatus is the outcome of a sync run, or RunRunning while it goes on.
type RunStatus string

const (
	RunRunning     RunStatus = "running"
	RunSucceeded   RunStatus = "succeeded"
	RunFailed      RunStatus = "failed"
	RunInterrupted RunStatus = "interrupted"
)

// Run is the record of one sync run. The counts grow while it runs.
type Run struct {
	ID      string
	Trigger string
	// Options are the options the run was started with, as JSON.
	Options    json.RawMessage
	Status     RunStatus
	StartedAt  time.Time
	FinishedAt time.Time // zero while running
	AppealsSaved,
	FilesStored,
	FilesFailed int
	Error string
}

// TryLock takes the lock that lets only one sync run against the database at a time, across processes. ok is false
// when another holder has it. The lock lives on a connection of its own until unlock is called.
func (s *Store) TryLock(ctx context.Context) (unlock func(), ok bool, err error) {
	conn, err := s.pool.Acquire(ctx)
	if err != nil {
		return nil, false, fmt.Errorf("store: taking the sync lock: %w", err)
	}

	if err := conn.QueryRow(ctx, `select pg_try_advisory_lock($1)`, syncLockKey).Scan(&ok); err != nil {
		conn.Release()

		return nil, false, fmt.Errorf("store: taking the sync lock: %w", err)
	}

	if !ok {
		conn.Release()

		return nil, false, nil
	}

	return func() {
		// Without a working connection the lock goes when the connection closes; destroy it rather than reuse it.
		if _, err := conn.Exec(context.Background(), `select pg_advisory_unlock($1)`, syncLockKey); err != nil {
			_ = conn.Hijack().Close(context.Background())

			return
		}

		conn.Release()
	}, true, nil
}

// InterruptRuns marks every run still recorded as running as interrupted, and returns how many there were. Call it
// only while holding the sync lock, when no run can really be in progress.
func (s *Store) InterruptRuns(ctx context.Context) (int64, error) {
	tag, err := s.pool.Exec(ctx, `
		update sync_runs set status = $1, finished_at = $2, error = 'the process running it stopped'
		where status = $3`, RunInterrupted, time.Now(), RunRunning)
	if err != nil {
		return 0, fmt.Errorf("store: interrupting leftover runs: %w", err)
	}

	return tag.RowsAffected(), nil
}

// StartRun records a new running run and returns its ID.
func (s *Store) StartRun(ctx context.Context, trigger string, options json.RawMessage) (string, error) {
	var id string

	err := s.pool.QueryRow(ctx, `
		insert into sync_runs (trigger, options, status, started_at) values ($1, $2, $3, $4) returning id`,
		trigger, options, RunRunning, time.Now()).Scan(&id)
	if err != nil {
		return "", fmt.Errorf("store: starting a run: %w", err)
	}

	return id, nil
}

// FinishRun records the run's outcome: succeeded if runErr is nil, failed with runErr's message otherwise.
func (s *Store) FinishRun(ctx context.Context, id string, runErr error) error {
	status, message := RunSucceeded, (*string)(nil)
	if runErr != nil {
		status = RunFailed
		m := runErr.Error()
		message = &m
	}

	if _, err := s.pool.Exec(ctx, `update sync_runs set status = $2, finished_at = $3, error = $4 where id = $1`,
		id, status, time.Now(), message); err != nil {
		return fmt.Errorf("store: finishing run %s: %w", id, err)
	}

	return nil
}
