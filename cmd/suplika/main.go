// Command suplika serves Suplika's GraphQL API at /graphql and the GraphiQL explorer at /.
//
// Settings come from the environment: DOCNET_BASE_URL, DOCNET_USER, DOCNET_INSECURE (1 to accept the test server's
// self-signed certificate) and SUPLIKA_DATABASE_URL. The address and the sync page size come from required flags:
//
//	suplika -addr 127.0.0.1:8080 -page-size 100
//
// The API has no authentication yet, so listen on a loopback address only. On Ctrl-C it stops serving, cancels a
// sync started through the API (recorded as failed), and waits for it to record its end.
package main

import (
	"context"
	"crypto/tls"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/cyphysical/suplika/pkg/api"
	"github.com/cyphysical/suplika/pkg/integrations/docnet"
	"github.com/cyphysical/suplika/pkg/store"
	"github.com/cyphysical/suplika/pkg/syncer"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "suplika:", err)
		os.Exit(1)
	}
}

func run() error {
	addr := flag.String("addr", "", "address to listen on, such as 127.0.0.1:8080 (required)")
	pageSize := flag.Int("page-size", 0, "appeals or files a sync asks DocNet for at a time (required)")
	flag.Parse()

	if *addr == "" || *pageSize < 1 {
		flag.Usage()

		return errors.New("-addr and -page-size are required")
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

	// Syncs run under their own context, cancelled only after the HTTP server has stopped.
	syncCtx, cancelSyncs := context.WithCancel(context.WithoutCancel(ctx))
	defer cancelSyncs()

	srv, err := api.New(api.Config{
		Store: st, Syncer: syncer.New(client, st), BaseContext: syncCtx, SyncPageSize: *pageSize,
	})
	if err != nil {
		return err
	}

	httpServer := &http.Server{Addr: *addr, Handler: srv.Handler(), ReadHeaderTimeout: 10 * time.Second}
	serveErr := make(chan error, 1)

	go func() { serveErr <- httpServer.ListenAndServe() }()

	log.Printf("serving GraphiQL at http://%s/ and the API at http://%s/graphql", *addr, *addr)

	select {
	case err := <-serveErr:
		return err
	case <-ctx.Done():
	}

	log.Print("stopping")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	err = httpServer.Shutdown(shutdownCtx)

	cancelSyncs()
	srv.Wait()

	return err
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
