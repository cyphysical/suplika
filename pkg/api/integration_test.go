//go:build integrations || api

// Integration test of the GraphQL API against a local PostgreSQL, with a fake DocNet. It runs only with -tags
// integrations or -tags api, reads SUPLIKA_DATABASE_URL from the environment (`make test-integration` loads
// .env.local; `make db-start` starts the database), and works in a temporary PostgreSQL schema it drops afterwards.
package api_test

import (
	"bytes"
	"context"
	"crypto/md5" //nolint:gosec // DocNet identifies files by MD5; this is not security.
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/cyphysical/suplika/pkg/api"
	"github.com/cyphysical/suplika/pkg/integrations/docnet"
	"github.com/cyphysical/suplika/pkg/store"
	"github.com/cyphysical/suplika/pkg/syncer"
)

// fakeDocNet serves 30 appeals with a file each, except that appeal 1's file is missing. While gate is set, listings
// wait until it is closed.
type fakeDocNet struct {
	mu      sync.Mutex
	appeals []docnet.Appeal
	files   map[int64][]byte
	gate    chan struct{}
}

func newFakeDocNet() *fakeDocNet {
	f := &fakeDocNet{files: map[int64][]byte{}}
	t0 := time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)

	for i := range 30 {
		id := int64(i + 1)
		content := fmt.Appendf(nil, "%%PDF-1.7 appeal %d", id)
		sum := md5.Sum(content) //nolint:gosec // see import

		f.appeals = append(f.appeals, docnet.Appeal{
			ID: id, RegNumber: fmt.Sprintf("T-%d", id), RegDate: t0, State: "ONCONSIDERATION",
			ModifiedAt: t0.Add(time.Duration(i) * time.Minute),
			File: &docnet.FileMeta{
				ContentType: "application/pdf", Size: int64(len(content)), MD5: hex.EncodeToString(sum[:]), Revision: 1,
			},
		})

		if id != 1 {
			f.files[id] = content
		}
	}

	return f
}

func (f *fakeDocNet) ListAppeals(ctx context.Context, q docnet.AppealQuery) ([]docnet.Appeal, error) {
	f.mu.Lock()
	gate := f.gate
	f.mu.Unlock()

	if gate != nil {
		select {
		case <-gate:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}

	var out []docnet.Appeal

	for _, a := range f.appeals {
		if !q.ModifiedAt.IsZero() && !a.ModifiedAt.Equal(q.ModifiedAt) ||
			!q.ModifiedAfter.IsZero() && !a.ModifiedAt.After(q.ModifiedAfter) || a.ID <= q.AfterID {
			continue
		}

		out = append(out, a)
	}

	slices.SortFunc(out, func(a, b docnet.Appeal) int {
		if c := a.ModifiedAt.Compare(b.ModifiedAt); c != 0 {
			return c
		}

		return int(a.ID - b.ID)
	})

	return out[:min(len(out), q.Limit)], nil
}

func (f *fakeDocNet) AppealDocument(_ context.Context, id int64) (io.ReadCloser, error) {
	content, ok := f.files[id]
	if !ok {
		return nil, fmt.Errorf("fake: appeal %d: %w", id, docnet.ErrNotFound)
	}

	return io.NopCloser(bytes.NewReader(content)), nil
}

func (f *fakeDocNet) setGate(gate chan struct{}) {
	f.mu.Lock()
	f.gate = gate
	f.mu.Unlock()
}

func TestAPI(t *testing.T) {
	dbURL := os.Getenv("SUPLIKA_DATABASE_URL")
	if dbURL == "" {
		t.Skip("SUPLIKA_DATABASE_URL is not set")
	}

	pool := tempSchema(t, dbURL)
	st := store.New(pool)

	if err := st.Migrate(t.Context()); err != nil {
		t.Fatal(err)
	}

	docNet := newFakeDocNet()
	baseCtx, cancel := context.WithCancel(context.Background())

	srv, err := api.New(api.Config{
		Store: st, Syncer: syncer.New(docNet, st), BaseContext: baseCtx, SyncPageSize: 7,
	})
	if err != nil {
		t.Fatal(err)
	}

	t.Cleanup(func() { cancel(); srv.Wait() })

	ts := httptest.NewServer(srv.Handler())
	t.Cleanup(ts.Close)

	c := client{t: t, url: ts.URL + "/graphql"}

	t.Run("invalid cap", func(t *testing.T) {
		err := c.errorOf(`mutation { startSync(input: {maxAppeals: -1, maxFiles: 0, overlapSeconds: 0}) { id } }`)
		if !strings.Contains(err, "maxAppeals") {
			t.Errorf("got error %q, want one naming maxAppeals", err)
		}

		var runs struct{ SyncRuns []struct{ ID string } }
		c.do(`{ syncRuns(last: 10) { id } }`, &runs)

		if len(runs.SyncRuns) != 0 {
			t.Errorf("%d runs recorded, want none", len(runs.SyncRuns))
		}
	})

	t.Run("sync, then a second start while it runs", func(t *testing.T) {
		gate := make(chan struct{})
		docNet.setGate(gate)

		var started struct {
			StartSync struct{ ID, Status string }
		}
		c.do(`mutation { startSync(input: {maxAppeals: 0, maxFiles: 0, overlapSeconds: 300}) { id status } }`,
			&started)

		if started.StartSync.Status != "RUNNING" {
			t.Errorf("new run status %s, want RUNNING", started.StartSync.Status)
		}

		err := c.errorOf(`mutation { startSync(input: {maxAppeals: 0, maxFiles: 0, overlapSeconds: 0}) { id } }`)
		if !strings.Contains(err, "already running") {
			t.Errorf("second start: got %q, want an already-running error", err)
		}

		var status struct {
			SyncStatus struct{ Running *struct{ ID string } }
		}
		c.do(`{ syncStatus { running { id } } }`, &status)

		if status.SyncStatus.Running == nil || status.SyncStatus.Running.ID != started.StartSync.ID {
			t.Errorf("syncStatus.running %+v, want run %s", status.SyncStatus.Running, started.StartSync.ID)
		}

		close(gate)
		docNet.setGate(nil)

		run := c.waitForRun(started.StartSync.ID)
		if run.Status != "SUCCEEDED" || run.AppealsSaved != 30 || run.FilesStored != 29 || run.FilesFailed != 1 ||
			run.OverlapSeconds != 300 || run.Trigger != "api" {
			t.Errorf("run %+v: want succeeded via api, 30 appeals, 29 files stored, 1 failed, overlap 300", run)
		}
	})

	ids := map[string]string{} // Suplika's appeal IDs by registration number

	t.Run("two pages of appeals", func(t *testing.T) {
		type page struct {
			Appeals struct {
				Nodes       []struct{ ID, RegNumber string }
				EndCursor   *string
				HasNextPage bool
			}
		}

		var p1, p2 page
		c.do(`{ appeals(first: 20) { nodes { id regNumber } endCursor hasNextPage } }`, &p1)
		c.do(fmt.Sprintf(`{ appeals(first: 20, after: %q) { nodes { id regNumber } endCursor hasNextPage } }`,
			*p1.Appeals.EndCursor), &p2)

		if len(p1.Appeals.Nodes) != 20 || !p1.Appeals.HasNextPage || len(p2.Appeals.Nodes) != 10 ||
			p2.Appeals.HasNextPage {
			t.Fatalf("pages of %d (next %v) and %d (next %v), want 20 (true) and 10 (false)", len(p1.Appeals.Nodes),
				p1.Appeals.HasNextPage, len(p2.Appeals.Nodes), p2.Appeals.HasNextPage)
		}

		// Newest modified first: DocNet's appeal 30 down to 1, each with its own UUID.
		for i, n := range append(p1.Appeals.Nodes, p2.Appeals.Nodes...) {
			if want := fmt.Sprintf("T-%d", 30-i); n.RegNumber != want {
				t.Errorf("appeal %d of the listing is %s, want %s", i, n.RegNumber, want)
			}

			if uuid.Validate(n.ID) != nil || slices.Contains(slices.Collect(maps.Values(ids)), n.ID) {
				t.Errorf("appeal %s has ID %q, want a UUID of its own", n.RegNumber, n.ID)
			}

			ids[n.RegNumber] = n.ID
		}
	})

	t.Run("document states", func(t *testing.T) {
		type doc struct {
			Appeal *struct {
				RegNumber string
				Document  struct {
					State         string
					FailureReason *string
				}
			}
		}

		query := `{ appeal(id: %q) { regNumber document { state failureReason } } }`

		var missing, stored, unknown doc
		c.do(fmt.Sprintf(query, ids["T-1"]), &missing)
		c.do(fmt.Sprintf(query, ids["T-2"]), &stored)
		c.do(fmt.Sprintf(query, uuid.NewString()), &unknown)

		if missing.Appeal == nil || stored.Appeal == nil {
			t.Fatalf("appeals T-1 and T-2 by ID: got %+v and %+v", missing.Appeal, stored.Appeal)
		}

		if d := missing.Appeal.Document; d.State != "FAILED" || d.FailureReason == nil || *d.FailureReason != "not found" {
			t.Errorf("appeal T-1 document %+v, want FAILED, not found", d)
		}

		if d := stored.Appeal.Document; d.State != "STORED" || d.FailureReason != nil {
			t.Errorf("appeal T-2 document %+v, want STORED", d)
		}

		if unknown.Appeal != nil {
			t.Errorf("unknown appeal: got %+v, want null", unknown.Appeal)
		}

		// DocNet's IDs are not Suplika's.
		if err := c.errorOf(`{ appeal(id: "2") { regNumber } }`); !strings.Contains(err, "UUID") {
			t.Errorf("appeal by DocNet ID: got %q, want an error asking for a UUID", err)
		}

		var status struct {
			SyncStatus struct {
				Appeals, FilesStored, FilesPending, FilesFailed int
				PositionModifiedAt                              time.Time
			}
		}
		c.do(`{ syncStatus { appeals filesStored filesPending filesFailed positionModifiedAt } }`, &status)

		s, last := status.SyncStatus, docNet.appeals[29].ModifiedAt
		if s.Appeals != 30 || s.FilesStored != 29 || s.FilesPending != 0 || s.FilesFailed != 1 ||
			!s.PositionModifiedAt.Equal(last) {
			t.Errorf("syncStatus %+v, want 30 appeals, 29 stored, 0 pending, 1 failed, position at %s", s, last)
		}
	})
}

type runResult struct {
	ID, Status, Trigger                                    string
	AppealsSaved, FilesStored, FilesFailed, OverlapSeconds int
}

type client struct {
	t   *testing.T
	url string
}

// post sends query and returns the response's data and the first error message, if any.
func (c client) post(query string) (json.RawMessage, string) {
	c.t.Helper()

	body, _ := json.Marshal(map[string]string{"query": query})

	req, err := http.NewRequestWithContext(c.t.Context(), http.MethodPost, c.url, bytes.NewReader(body))
	if err != nil {
		c.t.Fatal(err)
	}

	req.Header.Set("Content-Type", "application/json")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		c.t.Fatal(err)
	}

	defer func() { _ = resp.Body.Close() }()

	var out struct {
		Data   json.RawMessage
		Errors []struct{ Message string }
	}

	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil {
		c.t.Fatalf("decoding response to %s: %v", query, err)
	}

	if len(out.Errors) > 0 {
		return out.Data, out.Errors[0].Message
	}

	return out.Data, ""
}

// do sends query, fails the test on an error, and decodes the data into v.
func (c client) do(query string, v any) {
	c.t.Helper()

	data, msg := c.post(query)
	if msg != "" {
		c.t.Fatalf("%s: %s", query, msg)
	}

	if err := json.Unmarshal(data, v); err != nil {
		c.t.Fatalf("%s: %v", query, err)
	}
}

// errorOf sends query and returns its error message, failing the test when there is none.
func (c client) errorOf(query string) string {
	c.t.Helper()

	_, msg := c.post(query)
	if msg == "" {
		c.t.Fatalf("%s: want an error, got none", query)
	}

	return msg
}

// waitForRun polls the run until it is no longer running.
func (c client) waitForRun(id string) runResult {
	c.t.Helper()

	for range 100 {
		var r struct{ SyncRun runResult }
		c.do(fmt.Sprintf(`{ syncRun(id: %q) { id status trigger appealsSaved filesStored filesFailed overlapSeconds } }`,
			id), &r)

		if r.SyncRun.Status != "RUNNING" {
			return r.SyncRun
		}

		time.Sleep(50 * time.Millisecond)
	}

	c.t.Fatalf("run %s still running after 5 seconds", id)

	return runResult{}
}

// tempSchema returns a pool whose connections work in a new PostgreSQL schema, dropped when the test ends.
func tempSchema(t *testing.T, dbURL string) *pgxpool.Pool {
	t.Helper()

	name := fmt.Sprintf("test_api_%d", time.Now().UnixNano())

	cfg, err := pgxpool.ParseConfig(dbURL)
	if err != nil {
		t.Fatal(err)
	}

	cfg.ConnConfig.RuntimeParams["search_path"] = name

	pool, err := pgxpool.NewWithConfig(t.Context(), cfg)
	if err != nil {
		t.Fatal(err)
	}

	if _, err := pool.Exec(t.Context(), "create schema "+pgx.Identifier{name}.Sanitize()); err != nil {
		t.Fatal(err)
	}

	t.Cleanup(func() {
		// t.Context() is already cancelled when cleanup runs.
		if _, err := pool.Exec(context.Background(), "drop schema "+pgx.Identifier{name}.Sanitize()+" cascade"); err != nil {
			t.Errorf("dropping schema %s: %v", name, err)
		}

		pool.Close()
	})

	return pool
}
