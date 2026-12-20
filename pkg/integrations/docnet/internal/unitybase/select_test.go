package unitybase_test

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	ub "github.com/cyphysical/suplika/pkg/integrations/docnet/internal/unitybase"
)

// serve starts a fake server that answers POST /ubql with status and body, and checks the request it gets.
func serve(t *testing.T, status int, body string) *ub.Conn {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.URL.Path != "/ubql" {
			t.Errorf("request: %s %s, want POST /ubql", r.Method, r.URL.Path)
		}

		if got := r.Header.Get("Authorization"); got != "UBIP integration" {
			t.Errorf("Authorization: %q, want %q", got, "UBIP integration")
		}

		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}))
	t.Cleanup(srv.Close)
	return newConn(t, srv.URL)
}

func TestSelectAccessDenied(t *testing.T) {
	conn := serve(t, http.StatusForbidden, `{"success":false,"errCode":0,"errMsg":"<<<Access deny>>>"}`)

	_, err := conn.Repository("doc_appldoc").Attrs("ID").Select(context.Background())

	if !errors.Is(err, ub.ErrAccessDenied) {
		t.Fatalf("error %v does not match ErrAccessDenied", err)
	}

	var ubErr *ub.Error
	if !errors.As(err, &ubErr) || ubErr.Status != http.StatusForbidden || ubErr.Message != "<<<Access deny>>>" {
		t.Errorf("error %#v, want *Error with status 403 and the server's message", err)
	}
}

func TestSelectBareServerError(t *testing.T) {
	// DocNet answers an unknown attribute with HTTP 500 and an empty body.
	conn := serve(t, http.StatusInternalServerError, "")

	_, err := conn.Repository("doc_appldoc").Attrs("noSuchAttr").Select(context.Background())

	var ubErr *ub.Error
	if !errors.As(err, &ubErr) || ubErr.Status != http.StatusInternalServerError {
		t.Fatalf("error %#v, want *Error with status 500", err)
	}

	if errors.Is(err, ub.ErrAccessDenied) {
		t.Errorf("error %v matches ErrAccessDenied, want it not to", err)
	}
}
