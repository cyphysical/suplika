//go:build integrations || docnet

// Integration tests against a real DocNet server. They run only with -tags integrations (every integration test) or
// -tags docnet (only these), and read their settings from the environment, for example from .env.local:
//
//	set -a; . ./.env.local; set +a; go test -tags docnet ./pkg/integrations/docnet/
//
// DocNet accepts the login only from whitelisted IP addresses. The server holds real personal data, so the tests log
// only counts and IDs.
//
// Set DOCNET_DEBUG_HTTP=1 to log every request and response, with the Authorization header blanked out and
// non-text bodies (such as scans) left out. The responses can hold personal data: use it only locally, and keep the
// output out of issues and commits.
//
// Set DOCNET_DOWNLOAD_DIR to an absolute path to keep the document TestAppealDocument downloads there, named by the
// appeal's ID. Scans hold personal data: use a git-ignored directory, such as one ending in .local.
package docnet_test

import (
	"crypto/tls"
	"io"
	"net/http"
	"net/http/httputil"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/cyphysical/suplika/pkg/integrations/docnet"
)

func connect(t *testing.T) *docnet.Client {
	t.Helper()
	baseURL, user := os.Getenv("DOCNET_BASE_URL"), os.Getenv("DOCNET_USER")
	if baseURL == "" || user == "" {
		t.Skip("DOCNET_BASE_URL and DOCNET_USER are not set")
	}

	var transport http.RoundTripper = &http.Transport{
		// The test server's certificate is self-signed.
		TLSClientConfig: &tls.Config{InsecureSkipVerify: envFlag("DOCNET_INSECURE")},
	}
	if envFlag("DOCNET_DEBUG_HTTP") {
		transport = dumpTransport{next: transport, t: t}
	}

	httpClient := &http.Client{Timeout: 30 * time.Second, Transport: transport}
	client, err := docnet.New(docnet.Config{BaseURL: baseURL, User: user, HTTPClient: httpClient})
	if err != nil {
		t.Fatal(err)
	}

	return client
}

// envFlag reports whether the environment variable name is "1" or "true".
func envFlag(name string) bool {
	v := os.Getenv(name)
	return v == "1" || v == "true"
}

// authorization matches the Authorization header line in a dump, so the account name stays out of the log.
var authorization = regexp.MustCompile(`(?mi)^(Authorization:).*$`)

// dumpTransport logs each request and response in full through t.Logf, then passes them on unchanged.
type dumpTransport struct {
	next http.RoundTripper
	t    *testing.T
}

func (d dumpTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	if b, err := httputil.DumpRequestOut(req, true); err != nil {
		d.t.Logf("dumping request: %v", err)
	} else {
		d.t.Logf(">>> request\n%s", authorization.ReplaceAll(b, []byte("$1 <redacted>")))
	}

	resp, err := d.next.RoundTrip(req)
	if err != nil {
		return nil, err
	}

	ct := resp.Header.Get("Content-Type")
	textBody := strings.Contains(ct, "json") || strings.HasPrefix(ct, "text/")

	if b, err := httputil.DumpResponse(resp, textBody); err != nil {
		d.t.Logf("dumping response: %v", err)
	} else if textBody {
		d.t.Logf("<<< response\n%s", b)
	} else {
		d.t.Logf("<<< response (%s body left out)\n%s", ct, b)
	}

	return resp, nil
}

func TestListAppeals(t *testing.T) {
	client := connect(t)

	appeals, err := client.ListAppeals(t.Context(), docnet.AppealQuery{Limit: 5, Order: docnet.NewestFirst})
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

func TestAppealsFromPosition(t *testing.T) {
	client := connect(t)

	// Three appeals a little back in time, so later modifications while the test runs do not change the result.
	newest, err := client.ListAppeals(t.Context(), docnet.AppealQuery{Limit: 50, Order: docnet.NewestFirst})
	if err != nil {
		t.Fatal(err)
	}

	if len(newest) < 50 {
		t.Fatalf("got %d appeals, want 50", len(newest))
	}

	from := newest[len(newest)-1].ModifiedAt.Add(-time.Second)

	after, err := client.ListAppeals(t.Context(), docnet.AppealQuery{
		Limit: 3, Order: docnet.OldestFirst, ModifiedAfter: from,
	})
	if err != nil {
		t.Fatal(err)
	}

	if len(after) != 3 {
		t.Fatalf("ModifiedAfter: got %d appeals, want 3", len(after))
	}

	for i, a := range after {
		if !a.ModifiedAt.After(from) {
			t.Errorf("appeal %d modified at %s, not after %s", a.ID, a.ModifiedAt, from)
		}

		if i > 0 {
			prev := after[i-1]
			if a.ModifiedAt.Before(prev.ModifiedAt) || a.ModifiedAt.Equal(prev.ModifiedAt) && a.ID <= prev.ID {
				t.Errorf("appeal %d comes after %d; want modification time, then ID, ascending", a.ID, prev.ID)
			}
		}
	}

	first := after[0]

	at, err := client.ListAppeals(t.Context(), docnet.AppealQuery{
		Limit: 5, Order: docnet.OldestFirst, ModifiedAt: first.ModifiedAt,
	})
	if err != nil {
		t.Fatal(err)
	}

	if len(at) == 0 || at[0].ID != first.ID {
		t.Fatalf("ModifiedAt %s: want appeal %d first, got %d appeals", first.ModifiedAt, first.ID, len(at))
	}

	past, err := client.ListAppeals(t.Context(), docnet.AppealQuery{
		Limit: 5, Order: docnet.OldestFirst, ModifiedAt: first.ModifiedAt, AfterID: first.ID,
	})
	if err != nil {
		t.Fatal(err)
	}

	for _, a := range past {
		if a.ID <= first.ID || !a.ModifiedAt.Equal(first.ModifiedAt) {
			t.Errorf("ModifiedAt %s after ID %d returned appeal %d modified at %s", first.ModifiedAt, first.ID, a.ID,
				a.ModifiedAt)
		}
	}

	t.Logf("after %s: %d, %d, %d; %d more at the first one's time", from.Format(time.RFC3339), after[0].ID, after[1].ID,
		after[2].ID, len(past))
}

func TestAppealDocument(t *testing.T) {
	client := connect(t)

	appeals, err := client.ListAppeals(t.Context(), docnet.AppealQuery{Limit: 20, Order: docnet.NewestFirst})
	if err != nil {
		t.Fatal(err)
	}

	// The newest appeal with a file small enough to keep in memory.
	var appeal *docnet.Appeal

	for i := range appeals {
		if f := appeals[i].File; f != nil && f.Size > 0 && f.Size < 20<<20 {
			appeal = &appeals[i]

			break
		}
	}

	if appeal == nil {
		t.Fatalf("none of the %d newest appeals has a file under 20 MB", len(appeals))
	}

	body, err := client.AppealDocument(t.Context(), appeal.ID)
	if err != nil {
		t.Fatalf("appeal %d: %v", appeal.ID, err)
	}

	defer func() { _ = body.Close() }()

	content, err := io.ReadAll(body)
	if err != nil {
		t.Fatalf("appeal %d: reading document: %v", appeal.ID, err)
	}

	if err := docnet.VerifyFile(content, *appeal.File); err != nil {
		t.Fatalf("appeal %d: %v", appeal.ID, err)
	}

	// The original name can hold a citizen's surname, so neither the log nor the saved file uses it.
	t.Logf("appeal %d: downloaded %d bytes of %s, size and MD5 match", appeal.ID, len(content), appeal.File.ContentType)

	dir := os.Getenv("DOCNET_DOWNLOAD_DIR")
	if dir == "" {
		return
	}

	if !filepath.IsAbs(dir) {
		t.Fatalf("DOCNET_DOWNLOAD_DIR must be an absolute path, got %q", dir)
	}

	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}

	path := filepath.Join(dir, strconv.FormatInt(appeal.ID, 10)+strings.ToLower(filepath.Ext(appeal.File.OrigName)))
	if err := os.WriteFile(path, content, 0o600); err != nil {
		t.Fatal(err)
	}

	t.Logf("saved to %s", path)
}
