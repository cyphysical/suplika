package syncer_test

import (
	"bytes"
	"cmp"
	"context"
	"crypto/md5" //nolint:gosec // DocNet identifies files by MD5; this is not security.
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"slices"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/cyphysical/suplika/pkg/integrations/docnet"
	"github.com/cyphysical/suplika/pkg/store"
	"github.com/cyphysical/suplika/pkg/syncer"
)

var t0 = time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)

// fakeSource serves appeals and files from memory, filtering and ordering like DocNet.
type fakeSource struct {
	appeals []docnet.Appeal
	files   map[int64][]byte // by appeal ID; missing means not found
}

func (f *fakeSource) ListAppeals(_ context.Context, q docnet.AppealQuery) ([]docnet.Appeal, error) {
	if q.Order != docnet.OldestFirst {
		return nil, fmt.Errorf("fake: want OldestFirst, got %d", q.Order)
	}

	var out []docnet.Appeal

	for _, a := range f.appeals {
		if !q.ModifiedAt.IsZero() && !a.ModifiedAt.Equal(q.ModifiedAt) ||
			!q.ModifiedAfter.IsZero() && !a.ModifiedAt.After(q.ModifiedAfter) ||
			a.ID <= q.AfterID {
			continue
		}

		out = append(out, a)
	}

	slices.SortFunc(out, func(a, b docnet.Appeal) int {
		return cmp.Or(a.ModifiedAt.Compare(b.ModifiedAt), cmp.Compare(a.ID, b.ID))
	})

	return out[:min(len(out), q.Limit)], nil
}

func (f *fakeSource) AppealDocument(_ context.Context, id int64) (io.ReadCloser, error) {
	content, ok := f.files[id]
	if !ok {
		return nil, fmt.Errorf("fake: appeal %d: %w", id, docnet.ErrNotFound)
	}

	return io.NopCloser(bytes.NewReader(content)), nil
}

// fakeStore keeps everything in memory and counts how often each appeal is saved.
type fakeStore struct {
	mu       sync.Mutex
	locked   bool
	appeals  map[int64]store.Appeal
	saves    map[int64]int
	pos      *store.Position
	files    map[string][]byte
	failures map[string]string // by "appealID/md5"
	runs     []store.Run
}

func newFakeStore() *fakeStore {
	return &fakeStore{
		appeals: map[int64]store.Appeal{}, saves: map[int64]int{}, files: map[string][]byte{},
		failures: map[string]string{},
	}
}

func (s *fakeStore) TryLock(context.Context) (func(), bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.locked {
		return nil, false, nil
	}

	s.locked = true

	return func() { s.mu.Lock(); s.locked = false; s.mu.Unlock() }, true, nil
}

func (s *fakeStore) InterruptRuns(context.Context) (int64, error) {
	var n int64

	for i := range s.runs {
		if s.runs[i].Status == store.RunRunning {
			s.runs[i].Status = store.RunInterrupted
			n++
		}
	}

	return n, nil
}

func (s *fakeStore) StartRun(_ context.Context, trigger string, options json.RawMessage) (string, error) {
	id := strconv.Itoa(len(s.runs) + 1)
	s.runs = append(s.runs, store.Run{ID: id, Trigger: trigger, Options: options, Status: store.RunRunning})

	return id, nil
}

func (s *fakeStore) FinishRun(_ context.Context, id string, runErr error) error {
	r := s.run(id)
	r.Status = store.RunSucceeded

	if runErr != nil {
		r.Status, r.Error = store.RunFailed, runErr.Error()
	}

	return nil
}

func (s *fakeStore) Position(context.Context, string) (store.Position, bool, error) {
	if s.pos == nil {
		return store.Position{}, false, nil
	}

	return *s.pos, true, nil
}

func (s *fakeStore) SaveAppeals(_ context.Context, runID, _ string, appeals []store.Appeal,
	pos store.Position,
) error {
	for _, a := range appeals {
		a.ID = fmt.Sprintf("appeal-%d", a.DocnetID)
		s.appeals[a.DocnetID] = a
		s.saves[a.DocnetID]++
	}

	s.pos = &pos
	s.run(runID).AppealsSaved += len(appeals)

	return nil
}

func (s *fakeStore) PendingFiles(_ context.Context, limit int) ([]store.PendingFile, error) {
	var out []store.PendingFile

	for _, a := range s.appeals {
		if a.File == nil {
			continue
		}

		if _, ok := s.files[a.File.MD5]; ok {
			continue
		}

		if _, ok := s.failures[a.ID+"/"+a.File.MD5]; ok {
			continue
		}

		out = append(out, store.PendingFile{AppealID: a.ID, DocnetID: a.DocnetID, File: *a.File})
	}

	slices.SortFunc(out, func(a, b store.PendingFile) int { return cmp.Compare(a.DocnetID, b.DocnetID) })

	return out[:min(len(out), limit)], nil
}

func (s *fakeStore) StoreFile(_ context.Context, runID string, info store.FileInfo, content []byte) error {
	s.files[info.MD5] = content
	s.run(runID).FilesStored++

	return nil
}

func (s *fakeStore) RecordFileFailure(_ context.Context, runID, appealID, md5, reason string) error {
	s.failures[appealID+"/"+md5] = reason
	s.run(runID).FilesFailed++

	return nil
}

func (s *fakeStore) run(id string) *store.Run {
	i, err := strconv.Atoi(id)
	if err != nil || i < 1 || i > len(s.runs) {
		return &store.Run{} // SyncAppeals and SyncFiles called without a recorded run
	}

	return &s.runs[i-1]
}

// appeals returns n appeals with IDs from firstID, modified at t, plus one second per appeal if step is set.
func appeals(firstID int64, n int, t time.Time, step bool) []docnet.Appeal {
	out := make([]docnet.Appeal, n)
	for i := range out {
		out[i] = docnet.Appeal{ID: firstID + int64(i), State: "ONCONSIDERATION", ModifiedAt: t}
		if step {
			out[i].ModifiedAt = t.Add(time.Duration(i+1) * time.Second)
		}
	}

	return out
}

func opts(maxAppeals int, overlap time.Duration) syncer.Options {
	return syncer.Options{PageSize: 100, MaxAppeals: maxAppeals, MaxFiles: 0, Overlap: overlap}
}

// TestSharedModificationTime covers 250 appeals sharing one modification time, more than a page, followed by 20 later
// ones: every appeal must be saved exactly once, and a cap inside the shared time must not stall the next run.
func TestSharedModificationTime(t *testing.T) {
	src := &fakeSource{appeals: append(appeals(1, 250, t0, false), appeals(1001, 20, t0, true)...)}

	t.Run("one run saves each appeal once", func(t *testing.T) {
		st := newFakeStore()

		if err := syncer.New(src, st).SyncAppeals(t.Context(), "", opts(0, 0)); err != nil {
			t.Fatal(err)
		}

		assertSavedOnce(t, st, 270)

		want := store.Position{ModifiedAt: t0.Add(20 * time.Second), LastDocnetID: 1020}
		if *st.pos != want {
			t.Errorf("position %+v, want %+v", *st.pos, want)
		}
	})

	t.Run("capped runs resume inside the shared time", func(t *testing.T) {
		st := newFakeStore()
		s := syncer.New(src, st)

		if err := s.SyncAppeals(t.Context(), "", opts(120, 0)); err != nil {
			t.Fatal(err)
		}

		if len(st.appeals) != 120 {
			t.Fatalf("first run saved %d appeals, want 120", len(st.appeals))
		}

		if want := (store.Position{ModifiedAt: t0, LastDocnetID: 120}); *st.pos != want {
			t.Errorf("position after the first run %+v, want %+v", *st.pos, want)
		}

		if err := s.SyncAppeals(t.Context(), "", opts(120, 0)); err != nil {
			t.Fatal(err)
		}

		if err := s.SyncAppeals(t.Context(), "", opts(120, 0)); err != nil {
			t.Fatal(err)
		}

		assertSavedOnce(t, st, 270)
	})

	t.Run("re-reads in the overlap do not count toward the cap", func(t *testing.T) {
		st := newFakeStore()
		s := syncer.New(src, st)

		// The overlap reaches back over all 250 appeals at t0, more than the cap; runs must still move forward.
		for range 3 {
			if err := s.SyncAppeals(t.Context(), "", opts(120, time.Minute)); err != nil {
				t.Fatal(err)
			}
		}

		if len(st.appeals) != 270 {
			t.Errorf("saved %d distinct appeals after 3 runs, want 270", len(st.appeals))
		}
	})
}

func TestNothingChanged(t *testing.T) {
	src := &fakeSource{appeals: appeals(1, 30, t0, true)}
	st := newFakeStore()
	s := syncer.New(src, st)

	if err := s.SyncAppeals(t.Context(), "", opts(0, 0)); err != nil {
		t.Fatal(err)
	}

	before := *st.pos

	if err := s.SyncAppeals(t.Context(), "", opts(0, 0)); err != nil {
		t.Fatal(err)
	}

	assertSavedOnce(t, st, 30)

	if *st.pos != before {
		t.Errorf("position moved from %+v to %+v with nothing changed", before, *st.pos)
	}
}

func TestSyncFiles(t *testing.T) {
	content := []byte("%PDF-1.7 scan")
	sum := md5.Sum(content) //nolint:gosec // see import
	hexSum := hex.EncodeToString(sum[:])

	src := &fakeSource{
		appeals: appeals(1, 2, t0, true),
		files:   map[int64][]byte{2: content}, // appeal 1's file is missing in DocNet
	}
	for i := range src.appeals {
		src.appeals[i].File = &docnet.FileMeta{ContentType: "application/pdf", Size: int64(len(content)), MD5: hexSum}
	}

	src.appeals[0].File.MD5 = "0123456789abcdef0123456789abcdef" // a different file, so it is not stored with appeal 2's

	st := newFakeStore()
	s := syncer.New(src, st)

	if err := s.SyncAppeals(t.Context(), "", opts(0, 0)); err != nil {
		t.Fatal(err)
	}

	if err := s.SyncFiles(t.Context(), "", opts(0, 0)); err != nil {
		t.Fatal(err)
	}

	if reason := st.failures["appeal-1/0123456789abcdef0123456789abcdef"]; reason != "not found" {
		t.Errorf("appeal 1: failure %q, want %q", reason, "not found")
	}

	if !bytes.Equal(st.files[hexSum], content) {
		t.Errorf("appeal 2's file is not stored")
	}

	if pending, _ := st.PendingFiles(t.Context(), 10); len(pending) != 0 {
		t.Errorf("%d files still pending, want 0", len(pending))
	}
}

func TestRunRecords(t *testing.T) {
	t.Run("failed run keeps its error and counts", func(t *testing.T) {
		src := &fakeSource{appeals: appeals(1, 150, t0, true)}
		st := newFakeStore()

		// Fail on the second page: the first one's 100 appeals stay counted.
		denied := fmt.Errorf("fake: %w", docnet.ErrAccessDenied)
		failing := &failAfter{Source: src, n: 1, err: denied}

		id, err := syncer.New(failing, st).Run(t.Context(), "test", opts(0, 0))
		if !errors.Is(err, docnet.ErrAccessDenied) {
			t.Fatalf("Run: got %v, want access denied", err)
		}

		r := *st.run(id)
		if r.Status != store.RunFailed || r.AppealsSaved != 100 || r.Error == "" {
			t.Errorf("run %+v: want failed, 100 appeals saved and the error", r)
		}
	})

	t.Run("leftover running run becomes interrupted", func(t *testing.T) {
		st := newFakeStore()
		st.runs = []store.Run{{ID: "1", Status: store.RunRunning}}

		id, err := syncer.New(&fakeSource{}, st).Run(t.Context(), "test", opts(0, 0))
		if err != nil {
			t.Fatal(err)
		}

		if st.runs[0].Status != store.RunInterrupted {
			t.Errorf("leftover run: status %s, want interrupted", st.runs[0].Status)
		}

		if st.run(id).Status != store.RunSucceeded {
			t.Errorf("new run: status %s, want succeeded", st.run(id).Status)
		}
	})

	t.Run("second sync while one holds the lock", func(t *testing.T) {
		st := newFakeStore()

		unlock, _, _ := st.TryLock(t.Context())
		defer unlock()

		if _, err := syncer.New(&fakeSource{}, st).Run(t.Context(), "test", opts(0, 0)); !errors.Is(err,
			syncer.ErrAlreadyRunning) {
			t.Fatalf("Run: got %v, want ErrAlreadyRunning", err)
		}

		if len(st.runs) != 0 {
			t.Errorf("%d runs recorded, want none", len(st.runs))
		}
	})
}

// failAfter passes the first n listings through, then fails every call with err.
type failAfter struct {
	syncer.Source
	n   int
	err error
}

func (f *failAfter) ListAppeals(ctx context.Context, q docnet.AppealQuery) ([]docnet.Appeal, error) {
	if f.n == 0 {
		return nil, f.err
	}

	f.n--

	return f.Source.ListAppeals(ctx, q)
}

func assertSavedOnce(t *testing.T, st *fakeStore, want int) {
	t.Helper()

	if len(st.appeals) != want {
		t.Errorf("saved %d distinct appeals, want %d", len(st.appeals), want)
	}

	for id, n := range st.saves {
		if n != 1 {
			t.Errorf("appeal %d saved %d times, want once", id, n)
		}
	}
}

// blockingSource blocks every listing until release is closed or ctx is cancelled, then serves no appeals.
type blockingSource struct {
	syncer.Source
	started chan struct{} // closed when the first listing begins
	release chan struct{}
	once    sync.Once
}

func newBlockingSource() *blockingSource {
	return &blockingSource{Source: &fakeSource{}, started: make(chan struct{}), release: make(chan struct{})}
}

func (b *blockingSource) ListAppeals(ctx context.Context, q docnet.AppealQuery) ([]docnet.Appeal, error) {
	b.once.Do(func() { close(b.started) })

	select {
	case <-b.release:
		return b.Source.ListAppeals(ctx, q)
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func TestStart(t *testing.T) {
	t.Run("second start during a run", func(t *testing.T) {
		src, st := newBlockingSource(), newFakeStore()
		s := syncer.New(src, st)

		id, done, err := s.Start(t.Context(), "api", opts(0, 0))
		if err != nil {
			t.Fatal(err)
		}

		<-src.started

		if _, _, err := s.Start(t.Context(), "api", opts(0, 0)); !errors.Is(err, syncer.ErrAlreadyRunning) {
			t.Fatalf("second Start: got %v, want ErrAlreadyRunning", err)
		}

		close(src.release)

		if err := <-done; err != nil {
			t.Fatal(err)
		}

		if len(st.runs) != 1 || st.run(id).Status != store.RunSucceeded {
			t.Errorf("runs %+v: want only the first, succeeded", st.runs)
		}
	})

	t.Run("cancelled context fails the run", func(t *testing.T) {
		src, st := newBlockingSource(), newFakeStore()
		ctx, cancel := context.WithCancel(t.Context())

		id, done, err := syncer.New(src, st).Start(ctx, "api", opts(0, 0))
		if err != nil {
			t.Fatal(err)
		}

		<-src.started
		cancel()

		if err := <-done; !errors.Is(err, context.Canceled) {
			t.Fatalf("got %v, want context.Canceled", err)
		}

		if r := *st.run(id); r.Status != store.RunFailed || r.Error == "" {
			t.Errorf("run %+v: want failed with the cancellation", r)
		}

		if unlock, ok, _ := st.TryLock(t.Context()); !ok {
			t.Error("the lock is still held after the run ended")
		} else {
			unlock()
		}
	})
}
