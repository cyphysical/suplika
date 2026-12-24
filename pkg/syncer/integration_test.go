//go:build integrations || sync

// Integration test of the syncer against the DocNet test server and a local PostgreSQL. It runs only with -tags
// integrations or -tags sync, and reads DOCNET_BASE_URL, DOCNET_USER, DOCNET_INSECURE and SUPLIKA_DATABASE_URL from
// the environment (`make test-integration` loads .env.local; `make db-start` starts the database). It works in a
// temporary PostgreSQL schema and drops it afterwards. The scans hold personal data, so it logs only counts and IDs.
package syncer_test

import (
	"context"
	"crypto/md5" //nolint:gosec // DocNet identifies files by MD5; this is not security.
	"crypto/tls"
	"encoding/hex"
	"fmt"
	"net/http"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/cyphysical/suplika/pkg/integrations/docnet"
	"github.com/cyphysical/suplika/pkg/store"
	"github.com/cyphysical/suplika/pkg/syncer"
)

func TestSyncFromDocNet(t *testing.T) {
	baseURL, user, dbURL := os.Getenv("DOCNET_BASE_URL"), os.Getenv("DOCNET_USER"), os.Getenv("SUPLIKA_DATABASE_URL")
	if baseURL == "" || user == "" || dbURL == "" {
		t.Skip("DOCNET_BASE_URL, DOCNET_USER and SUPLIKA_DATABASE_URL must be set")
	}

	insecure := os.Getenv("DOCNET_INSECURE") == "1" || os.Getenv("DOCNET_INSECURE") == "true"
	client, err := docnet.New(docnet.Config{BaseURL: baseURL, User: user, HTTPClient: &http.Client{
		Timeout:   60 * time.Second,
		Transport: &http.Transport{TLSClientConfig: &tls.Config{InsecureSkipVerify: insecure}}, //nolint:gosec // see above
	}})
	if err != nil {
		t.Fatal(err)
	}

	pool := tempSchema(t, dbURL)
	st := store.New(pool)

	if err := st.Migrate(t.Context()); err != nil {
		t.Fatal(err)
	}

	// Start the walk among recent appeals: the test copy lacks the files of older ones (of all appeals before 2026,
	// and of a batch modified on 2026-03-26), so a walk from the oldest appeal would only record failures. The
	// position goes to just before the 15th most recently modified appeal.
	recent, err := client.ListAppeals(t.Context(), docnet.AppealQuery{Limit: 15, Order: docnet.NewestFirst})
	if err != nil {
		t.Fatal(err)
	}

	if len(recent) < 15 {
		t.Fatalf("got %d recent appeals, want 15", len(recent))
	}

	start := recent[len(recent)-1].ModifiedAt.Add(-time.Second)
	if _, err := pool.Exec(t.Context(), `insert into sync_positions (name, modified_at, last_docnet_id) values ('appeals', $1, 0)`,
		start); err != nil {
		t.Fatal(err)
	}

	s := syncer.New(client, st)
	o := syncer.Options{PageSize: 3, MaxAppeals: 5, MaxFiles: 0, Overlap: 0}

	// The first run saves the next 5 appeals and downloads their files, 3 at a time.
	id, err := s.Run(t.Context(), "test", o)
	if err != nil {
		t.Fatal(err)
	}

	run1 := checkRun(t, st, id, 5)

	if n := len(appealIDs(t, pool)); n != 5 {
		t.Fatalf("stored %d appeals after the first run, want 5", n)
	}

	pos1, _, err := st.Position(t.Context(), "appeals")
	if err != nil {
		t.Fatal(err)
	}

	checkFiles(t, pool)

	// The second run resumes after the first one's position, with an overlap whose re-reads do not count: 5 more. The
	// overlap reaches back before the position the test planted, so it also reads appeals never stored before; they
	// are not counted either, since in real use everything before the position is stored.
	o.Overlap = 5 * time.Minute

	id, err = s.Run(t.Context(), "test", o)
	if err != nil {
		t.Fatal(err)
	}

	run2 := checkRun(t, st, id, 5)

	var past int
	if err := pool.QueryRow(t.Context(), `select count(*) from appeals where (modified_at, docnet_id) > ($1, $2)`,
		pos1.ModifiedAt, pos1.LastDocnetID).Scan(&past); err != nil {
		t.Fatal(err)
	}

	if past != 5 {
		t.Errorf("second run saved %d appeals past the first run's position, want 5", past)
	}

	pos2, _, err := st.Position(t.Context(), "appeals")
	if err != nil {
		t.Fatal(err)
	}

	moved := pos2.ModifiedAt.After(pos1.ModifiedAt) || pos2.ModifiedAt.Equal(pos1.ModifiedAt) && pos2.LastDocnetID > pos1.LastDocnetID
	if !moved {
		t.Errorf("position did not move forward: %+v, then %+v", pos1, pos2)
	}

	checkFiles(t, pool)

	if run1.FilesStored+run2.FilesStored == 0 {
		t.Errorf("no file stored in either run")
	}

	t.Logf("run 1: %d appeals, %d files stored, %d failed; run 2: %d appeals (incl. %d re-read), %d files stored, "+
		"%d failed", run1.AppealsSaved, run1.FilesStored, run1.FilesFailed, run2.AppealsSaved, run2.AppealsSaved-past,
		run2.FilesStored, run2.FilesFailed)
}

// tempSchema returns a pool whose connections work in a new PostgreSQL schema, dropped when the test ends.
func tempSchema(t *testing.T, dbURL string) *pgxpool.Pool {
	t.Helper()

	name := fmt.Sprintf("test_sync_%d", time.Now().UnixNano())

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

// checkRun checks the run succeeded and saved at least wantAppeals appeals, and handled every pending file.
func checkRun(t *testing.T, st *store.Store, id string, wantAppeals int) store.Run {
	t.Helper()

	r, ok, err := st.Run(t.Context(), id)
	if err != nil || !ok {
		t.Fatalf("run %s: ok %v, err %v", id, ok, err)
	}

	if r.Status != store.RunSucceeded || r.FinishedAt.IsZero() || r.AppealsSaved < wantAppeals {
		t.Errorf("run %s: status %s, %d appeals saved, finished %v; want succeeded with at least %d", id, r.Status,
			r.AppealsSaved, r.FinishedAt, wantAppeals)
	}

	pending, err := st.PendingFiles(t.Context(), 100)
	if err != nil {
		t.Fatal(err)
	}

	if len(pending) != 0 {
		t.Errorf("after run %s: %d files still pending", id, len(pending))
	}

	return r
}

func appealIDs(t *testing.T, pool *pgxpool.Pool) []string {
	t.Helper()

	rows, err := pool.Query(t.Context(), "select id::text from appeals order by id")
	if err != nil {
		t.Fatal(err)
	}

	ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}

	return ids
}

// checkFiles checks every stored file's content against its MD5 and size.
func checkFiles(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()

	rows, err := pool.Query(t.Context(), "select md5, size, content from files")
	if err != nil {
		t.Fatal(err)
	}

	defer rows.Close()

	for rows.Next() {
		var sum string
		var size int64
		var content []byte

		if err := rows.Scan(&sum, &size, &content); err != nil {
			t.Fatal(err)
		}

		got := md5.Sum(content) //nolint:gosec // see import
		if hex.EncodeToString(got[:]) != sum || int64(len(content)) != size {
			t.Errorf("file %s: content does not match its MD5 or size", sum)
		}
	}

	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
}
