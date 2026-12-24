// Command suplika-sync copies appeals and their scans from DocNet into Suplika's database, once, and prints what it
// did. Run it again to sync what changed since.
//
// Settings come from the environment: DOCNET_BASE_URL, DOCNET_USER, DOCNET_INSECURE (1 to accept the test server's
// self-signed certificate) and SUPLIKA_DATABASE_URL. Limits come from flags, which are all required:
//
//	suplika-sync -appeals 50 -files 50 -overlap 5m -page-size 100
//
// It prints only counts and the run's ID: the scans and the error messages can hold personal data or the server's
// address, so errors go to stderr and stay local.
package main

import (
	"context"
	"crypto/tls"
	"errors"
	"flag"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/cyphysical/suplika/pkg/integrations/docnet"
	"github.com/cyphysical/suplika/pkg/store"
	"github.com/cyphysical/suplika/pkg/syncer"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "suplika-sync:", err)
		os.Exit(1)
	}
}

func run() error {
	maxAppeals := flag.Int("appeals", -1, "most appeals to save past the saved position; 0 for no limit (required)")
	maxFiles := flag.Int("files", -1, "most files to download; 0 for no limit (required)")
	overlap := flag.Duration("overlap", -1, "how far before the saved position to re-read, such as 5m (required)")
	pageSize := flag.Int("page-size", 0, "appeals or files to ask DocNet for at a time (required)")
	flag.Parse()

	if *maxAppeals < 0 || *maxFiles < 0 || *overlap < 0 || *pageSize < 1 {
		flag.Usage()

		return errors.New("-appeals, -files, -overlap and -page-size are required")
	}

	env, err := requireEnv("DOCNET_BASE_URL", "DOCNET_USER", "SUPLIKA_DATABASE_URL")
	if err != nil {
		return err
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()

	insecure := os.Getenv("DOCNET_INSECURE") == "1" || os.Getenv("DOCNET_INSECURE") == "true"

	client, err := docnet.New(docnet.Config{
		BaseURL: env["DOCNET_BASE_URL"],
		User:    env["DOCNET_USER"],
		HTTPClient: &http.Client{
			Timeout: 2 * time.Minute, // the largest scans are tens of MB
			Transport: &http.Transport{
				TLSClientConfig: &tls.Config{InsecureSkipVerify: insecure}, //nolint:gosec // only when DOCNET_INSECURE says so
			},
		},
	})
	if err != nil {
		return err
	}

	pool, err := pgxpool.New(ctx, env["SUPLIKA_DATABASE_URL"])
	if err != nil {
		return fmt.Errorf("connecting to the database: %w", err)
	}

	defer pool.Close()

	st := store.New(pool)
	if err := st.Migrate(ctx); err != nil {
		return err
	}

	o := syncer.Options{PageSize: *pageSize, MaxAppeals: *maxAppeals, MaxFiles: *maxFiles, Overlap: *overlap}
	id, runErr := syncer.New(client, st).Run(ctx, "command", o)

	if id != "" {
		r, ok, err := st.Run(context.WithoutCancel(ctx), id)
		if err != nil {
			return errors.Join(runErr, err)
		}

		if ok {
			fmt.Printf("run %s %s in %s: %d appeals saved, %d files stored, %d files failed\n", r.ID, r.Status,
				r.FinishedAt.Sub(r.StartedAt).Round(time.Millisecond), r.AppealsSaved, r.FilesStored, r.FilesFailed)
		}
	}

	return runErr
}

// requireEnv returns the named environment variables, or an error listing those that are empty.
func requireEnv(names ...string) (map[string]string, error) {
	values := make(map[string]string, len(names))

	var missing []string

	for _, n := range names {
		values[n] = os.Getenv(n)
		if values[n] == "" {
			missing = append(missing, n)
		}
	}

	if len(missing) > 0 {
		return nil, fmt.Errorf("environment variables not set: %v", missing)
	}

	return values, nil
}
