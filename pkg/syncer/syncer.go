// Package syncer copies appeals and their main documents from DocNet into Suplika's store, first as a backfill and
// then incrementally from the position the last run saved.
//
// It takes its DocNet source, its store and all its options from the caller, and reads no environment variables or
// files.
package syncer

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"time"

	"github.com/cyphysical/suplika/pkg/integrations/docnet"
	"github.com/cyphysical/suplika/pkg/store"
)

// ErrAlreadyRunning is returned by Run when another sync holds the store's sync lock.
var ErrAlreadyRunning = errors.New("syncer: a sync is already running")

// appealsWalk names the saved position of the walk over appeals.
const appealsWalk = "appeals"

// Source is what the syncer reads from DocNet. *docnet.Client satisfies it.
type Source interface {
	ListAppeals(ctx context.Context, q docnet.AppealQuery) ([]docnet.Appeal, error)
	AppealDocument(ctx context.Context, appealID int64) (io.ReadCloser, error)
}

// Store is where the syncer saves what it reads. *store.Store satisfies it.
type Store interface {
	TryLock(ctx context.Context) (unlock func(), ok bool, err error)
	InterruptRuns(ctx context.Context) (int64, error)
	StartRun(ctx context.Context, trigger string, options json.RawMessage) (string, error)
	FinishRun(ctx context.Context, id string, runErr error) error
	Position(ctx context.Context, name string) (store.Position, bool, error)
	SaveAppeals(ctx context.Context, runID, name string, appeals []store.Appeal, pos store.Position) error
	PendingFiles(ctx context.Context, limit int) ([]store.PendingFile, error)
	StoreFile(ctx context.Context, runID string, info store.FileInfo, content []byte) error
	RecordFileFailure(ctx context.Context, runID, appealID, md5, reason string) error
}

// Options control one sync. All are required; there are no defaults.
type Options struct {
	// PageSize is how many appeals or files to ask for at a time, at least 1.
	PageSize int `json:"pageSize"`
	// MaxAppeals and MaxFiles cap how many appeals one run saves and files it handles. 0 means no limit. Appeals
	// re-read in the overlap, at or before the saved position, do not count, so a capped run always moves forward.
	MaxAppeals int `json:"maxAppeals"`
	MaxFiles   int `json:"maxFiles"`
	// Overlap is how far before the saved position a run starts re-reading, to catch appeals DocNet committed late
	// with an earlier modification time.
	Overlap time.Duration `json:"overlap"`
}

func (o Options) validate() error {
	switch {
	case o.PageSize < 1:
		return fmt.Errorf("syncer: Options.PageSize must be at least 1, got %d", o.PageSize)
	case o.MaxAppeals < 0:
		return fmt.Errorf("syncer: Options.MaxAppeals must be 0 (no limit) or more, got %d", o.MaxAppeals)
	case o.MaxFiles < 0:
		return fmt.Errorf("syncer: Options.MaxFiles must be 0 (no limit) or more, got %d", o.MaxFiles)
	case o.Overlap < 0:
		return fmt.Errorf("syncer: Options.Overlap must not be negative, got %s", o.Overlap)
	}

	return nil
}

// Syncer copies appeals from a Source into a Store.
type Syncer struct {
	src Source
	st  Store
}

// New returns a syncer reading from src and saving into st.
func New(src Source, st Store) *Syncer {
	return &Syncer{src: src, st: st}
}

// Run starts a sync like Start and waits for it to end. It returns the run's ID, with the error that stopped it if
// any.
func (s *Syncer) Run(ctx context.Context, trigger string, o Options) (string, error) {
	id, done, err := s.Start(ctx, trigger, o)
	if err != nil {
		return id, err
	}

	return id, <-done
}

// Start takes the sync lock, records a run started by trigger (such as "command" or "api"), and returns its ID at
// once. The sync itself, appeals and then their files, goes on in a goroutine until it ends or ctx is cancelled; its
// outcome is recorded on the run and sent on done, which is then closed. A run left recorded as running by a process
// that died is marked interrupted first. Start fails with ErrAlreadyRunning, recording nothing, while another sync
// holds the lock.
func (s *Syncer) Start(ctx context.Context, trigger string, o Options) (id string, done <-chan error, err error) {
	if err := o.validate(); err != nil {
		return "", nil, err
	}

	options, err := json.Marshal(o)
	if err != nil {
		return "", nil, fmt.Errorf("syncer: encoding options: %w", err)
	}

	unlock, ok, err := s.st.TryLock(ctx)
	if err != nil {
		return "", nil, err
	}

	if !ok {
		return "", nil, ErrAlreadyRunning
	}

	if _, err := s.st.InterruptRuns(ctx); err != nil {
		unlock()

		return "", nil, err
	}

	id, err = s.st.StartRun(ctx, trigger, options)
	if err != nil {
		unlock()

		return "", nil, err
	}

	ch := make(chan error, 1)

	go func() {
		defer close(ch)
		defer unlock()

		runErr := s.SyncAppeals(ctx, id, o)
		if runErr == nil {
			runErr = s.SyncFiles(ctx, id, o)
		}

		// Record the outcome even when ctx was cancelled, which is then the outcome.
		if err := s.st.FinishRun(context.WithoutCancel(ctx), id, runErr); err != nil {
			runErr = errors.Join(runErr, err)
		}

		ch <- runErr
	}()

	return id, ch, nil
}

// SyncAppeals saves, for the run with the given ID, the appeals modified after the saved position less o.Overlap, in
// order of modification time and then ID, and advances the position with each page. Callers other than Run must hold
// the store's sync lock.
func (s *Syncer) SyncAppeals(ctx context.Context, runID string, o Options) error {
	if err := o.validate(); err != nil {
		return err
	}

	pos, ok, err := s.st.Position(ctx, appealsWalk)
	if err != nil {
		return err
	}

	w := walk{s: s, runID: runID, o: o, pos: pos, saved: pos, started: ok}
	if ok && o.Overlap > 0 {
		// Re-read from the start of the overlap. Every appeal at that time is read, so the ID starts over.
		w.pos = store.Position{ModifiedAt: pos.ModifiedAt.Add(-o.Overlap)}
	}

	return w.run(ctx)
}

// walk is one pass over appeals in modification order.
type walk struct {
	s     *Syncer
	runID string
	o     Options
	pos   store.Position
	// saved is the position the previous run saved. Appeals at or before it are re-reads and do not count toward
	// the cap.
	saved store.Position
	// started is false until the walk has a position; until then there is no time to drain.
	started bool
	// counted is how many appeals past saved this run has saved.
	counted int
}

// run alternates between draining the appeals at the position's time (by ID) and moving to later times, until a page
// of later appeals comes back short or the cap is reached.
func (w *walk) run(ctx context.Context) error {
	for {
		if w.started {
			limit := w.limit()
			if limit == 0 {
				return nil
			}

			page, err := w.s.src.ListAppeals(ctx, docnet.AppealQuery{
				Limit: limit, Order: docnet.OldestFirst, ModifiedAt: w.pos.ModifiedAt, AfterID: w.pos.LastDocnetID,
			})
			if err != nil {
				return fmt.Errorf("syncer: listing appeals at %s after ID %d: %w", w.pos.ModifiedAt, w.pos.LastDocnetID, err)
			}

			if err := w.save(ctx, page); err != nil {
				return err
			}

			if len(page) == limit {
				continue // more may share this time, or the cap was reached
			}
		}

		limit := w.limit()
		if limit == 0 {
			return nil
		}

		q := docnet.AppealQuery{Limit: limit, Order: docnet.OldestFirst}
		if w.started {
			q.ModifiedAfter = w.pos.ModifiedAt
		}

		page, err := w.s.src.ListAppeals(ctx, q)
		if err != nil {
			return fmt.Errorf("syncer: listing appeals after %s: %w", w.pos.ModifiedAt, err)
		}

		if err := w.save(ctx, page); err != nil {
			return err
		}

		if len(page) < limit {
			return nil
		}
	}
}

// limit is the size of the next page: the page size, or less near the cap. 0 means the cap is reached.
func (w *walk) limit() int {
	if w.o.MaxAppeals == 0 {
		return w.o.PageSize
	}

	return min(w.o.PageSize, w.o.MaxAppeals-w.counted)
}

// save stores page and moves the position to its last appeal, in one transaction.
func (w *walk) save(ctx context.Context, page []docnet.Appeal) error {
	if len(page) == 0 {
		return nil
	}

	appeals := make([]store.Appeal, len(page))
	for i, a := range page {
		appeals[i] = storeAppeal(a)
	}

	last := page[len(page)-1]
	pos := store.Position{ModifiedAt: last.ModifiedAt, LastDocnetID: last.ID}

	if err := w.s.st.SaveAppeals(ctx, w.runID, appealsWalk, appeals, pos); err != nil {
		return err
	}

	w.pos, w.started = pos, true

	for _, a := range page {
		if a.ModifiedAt.After(w.saved.ModifiedAt) || a.ModifiedAt.Equal(w.saved.ModifiedAt) && a.ID > w.saved.LastDocnetID {
			w.counted++
		}
	}

	return nil
}

func storeAppeal(a docnet.Appeal) store.Appeal {
	sa := store.Appeal{DocnetID: a.ID, RegNumber: a.RegNumber, RegDate: a.RegDate, State: a.State, ModifiedAt: a.ModifiedAt}
	if f := a.File; f != nil {
		sa.File = &store.FileInfo{ContentType: f.ContentType, Size: f.Size, MD5: f.MD5, Revision: f.Revision}
	}

	return sa
}
