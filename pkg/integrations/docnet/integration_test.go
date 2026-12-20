//go:build integrations || docnet

// Integration tests against a real DocNet server. They run only with -tags integrations (every integration test) or
// -tags docnet (only these), and read their settings from the environment, for example from .env.local:
//
//	set -a; . ./.env.local; set +a; go test -tags docnet ./pkg/integrations/docnet/
//
// DocNet accepts the login only from whitelisted IP addresses. The server holds real personal data, so the tests log
// only counts and IDs.
package docnet_test

import (
	"crypto/tls"
	"net/http"
	"os"
	"testing"
	"time"

	"github.com/cyphysical/suplika/pkg/integrations/docnet"
	ub "github.com/cyphysical/suplika/pkg/integrations/unitybase"
)

func connect(t *testing.T) *docnet.Client {
	t.Helper()
	baseURL, user := os.Getenv("DOCNET_BASE_URL"), os.Getenv("DOCNET_USER")
	if baseURL == "" || user == "" {
		t.Skip("DOCNET_BASE_URL and DOCNET_USER are not set")
	}
	insecure := os.Getenv("DOCNET_INSECURE") == "1" || os.Getenv("DOCNET_INSECURE") == "true"

	httpClient := &http.Client{
		Timeout: 30 * time.Second,
		Transport: &http.Transport{
			// The test server's certificate is self-signed.
			TLSClientConfig: &tls.Config{InsecureSkipVerify: insecure},
		},
	}
	conn, err := ub.New(ub.Config{BaseURL: baseURL, User: user, HTTPClient: httpClient})
	if err != nil {
		t.Fatal(err)
	}
	return docnet.New(conn)
}

func TestListAppeals(t *testing.T) {
	client := connect(t)

	appeals, err := client.ListAppeals(t.Context(), 5)
	if err != nil {
		t.Fatal(err)
	}

	if len(appeals) != 5 {
		t.Fatalf("got %d appeals, want 5", len(appeals))
	}
	ids := make([]int64, len(appeals))
	for i, a := range appeals {
		ids[i] = a.ID
		if a.ID == 0 {
			t.Errorf("appeal %d has no ID", i)
		}
		if a.ModifiedAt.IsZero() {
			t.Errorf("appeal %d has no modification time", a.ID)
		}
		if i > 0 && a.ModifiedAt.After(appeals[i-1].ModifiedAt) {
			t.Errorf("appeal %d is newer than the one before it; want newest first", a.ID)
		}
	}
	t.Logf("listed %d appeals: %v", len(appeals), ids)
}
