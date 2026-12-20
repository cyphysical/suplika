package unitybase_test

import (
	"context"
	"crypto/md5"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	ub "github.com/cyphysical/suplika/pkg/integrations/docnet/internal/unitybase"
)

func TestGetDocument(t *testing.T) {
	const content = "%PDF-1.4 test"

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if r.Method != http.MethodGet || r.URL.Path != "/getDocument" ||
			q.Get("entity") != "doc_appldoc" || q.Get("attribute") != "document" || q.Get("ID") != "42" {
			t.Errorf("request: %s %s, want GET /getDocument?attribute=document&ID=42&entity=doc_appldoc",
				r.Method, r.URL)
		}

		if got := r.Header.Get("Authorization"); got != "UBIP integration" {
			t.Errorf("Authorization: %q, want %q", got, "UBIP integration")
		}

		_, _ = io.WriteString(w, content)
	}))
	t.Cleanup(srv.Close)

	body, err := newConn(t, srv.URL).GetDocument(context.Background(),
		ub.DocumentRef{Entity: "doc_appldoc", Attribute: "document", ID: 42})
	if err != nil {
		t.Fatal(err)
	}

	defer func() { _ = body.Close() }()

	got, err := io.ReadAll(body)
	if err != nil {
		t.Fatal(err)
	}

	if string(got) != content {
		t.Errorf("content %q, want %q", got, content)
	}
}

func TestGetDocumentNotFound(t *testing.T) {
	// The test server answers 404 for files it no longer holds.
	srv := httptest.NewServer(http.NotFoundHandler())
	t.Cleanup(srv.Close)

	_, err := newConn(t, srv.URL).GetDocument(context.Background(),
		ub.DocumentRef{Entity: "doc_appldoc", Attribute: "document", ID: 1})

	if !errors.Is(err, ub.ErrNotFound) {
		t.Fatalf("error %v does not match ErrNotFound", err)
	}

	if errors.Is(err, ub.ErrAccessDenied) {
		t.Errorf("error %v matches ErrAccessDenied, want it not to", err)
	}
}

func TestParseFileMeta(t *testing.T) {
	// The shape the test server returns for doc_appldoc.document, with made-up values.
	const value = `{"v":1,"store":"docs","fName":"x.pdf","origName":"scan.pdf","relPath":"2026/12/18",` +
		`"ct":"application/pdf","size":48213,"md5":"0123456789abcdef0123456789abcdef","revision":2}`

	m, err := ub.ParseFileMeta(value)
	if err != nil {
		t.Fatal(err)
	}

	want := ub.FileMeta{
		OrigName: "scan.pdf", ContentType: "application/pdf", Size: 48213,
		MD5: "0123456789abcdef0123456789abcdef", Revision: 2, Store: "docs", RelPath: "2026/12/18", FName: "x.pdf", V: 1,
	}
	if m == nil || *m != want {
		t.Errorf("got %+v, want %+v", m, want)
	}

	for _, empty := range []any{nil, ""} {
		if m, err := ub.ParseFileMeta(empty); m != nil || err != nil {
			t.Errorf("ParseFileMeta(%#v) = %v, %v; want nil, nil", empty, m, err)
		}
	}

	if _, err := ub.ParseFileMeta(42); err == nil {
		t.Error("ParseFileMeta(42): want an error")
	}
}

func TestVerifyFile(t *testing.T) {
	content := []byte("%PDF-1.4 test")
	sum := md5.Sum(content)
	meta := ub.FileMeta{Size: int64(len(content)), MD5: hex.EncodeToString(sum[:])}

	if err := ub.VerifyFile(content, meta); err != nil {
		t.Errorf("matching content: %v", err)
	}

	if err := ub.VerifyFile(content[:5], meta); !errors.Is(err, ub.ErrIntegrity) {
		t.Errorf("short content: got %v, want ErrIntegrity", err)
	}

	tampered := []byte("%PDF-1.4 tesT")
	if err := ub.VerifyFile(tampered, meta); !errors.Is(err, ub.ErrIntegrity) {
		t.Errorf("same size, different content: got %v, want ErrIntegrity", err)
	}
}
