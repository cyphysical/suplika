package unitybase_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	ub "github.com/cyphysical/suplika/pkg/integrations/docnet/internal/unitybase"
)

func newConn(t *testing.T, baseURL string) *ub.Conn {
	t.Helper()
	conn, err := ub.New(ub.Config{BaseURL: baseURL, User: "integration", HTTPClient: http.DefaultClient})
	if err != nil {
		t.Fatal(err)
	}

	return conn
}

// assertUBQL compares a query's request with the expected JSON byte for byte, ignoring whitespace in want, so the
// order of keys is checked too.
func assertUBQL(t *testing.T, r ub.Repository, want string) {
	t.Helper()
	got, err := r.ToUBQL()
	if err != nil {
		t.Fatal(err)
	}

	var compact bytes.Buffer
	if err := json.Compact(&compact, []byte(want)); err != nil {
		t.Fatalf("bad expected JSON: %v", err)
	}

	if string(got) != compact.String() {
		t.Errorf("ToUBQL:\n got %s\nwant %s", got, compact.String())
	}
}

func TestToUBQL(t *testing.T) {
	from := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	q := newConn(t, "https://docnet.invalid").Repository("doc_appldoc").
		Attrs("ID", "regDate").
		Where("regDate", ub.MoreEqual, from).
		Where("ID", ub.In, []int64{1, 2}).
		OrderByDesc("regDate").
		OrderBy("ID").
		Limit(10).
		Start(20)

	assertUBQL(t, q, `{
		"entity": "doc_appldoc",
		"method": "select",
		"fieldList": ["ID", "regDate"],
		"whereList": {
			"w1": {"expression": "[regDate]", "condition": "moreEqual", "values": {"w1": "2026-12-01T00:00:00Z"}},
			"w2": {"expression": "[ID]", "condition": "in", "values": {"w2": [1, 2]}}
		},
		"orderList": {
			"o1": {"expression": "[regDate]", "order": "desc"},
			"o2": {"expression": "[ID]", "order": "asc"}
		},
		"options": {"limit": 10, "start": 20}
	}`)
}

func TestRepositoryBranchesIndependently(t *testing.T) {
	// Three conditions leave spare capacity in the base's slice (len 3, cap 4), so a builder that appended without
	// copying would let the two branches overwrite each other's fourth condition.
	base := newConn(t, "https://docnet.invalid").Repository("doc_appldoc").Attrs("ID").
		Where("ID", ub.More, 1).
		Where("ID", ub.More, 2).
		Where("ID", ub.More, 3)
	a := base.Where("ID", ub.Less, 100)
	b := base.Where("ID", ub.Less, 200)

	const prefix = `{"entity": "doc_appldoc", "method": "select", "fieldList": ["ID"], "whereList": {
		"w1": {"expression": "[ID]", "condition": "more", "values": {"w1": 1}},
		"w2": {"expression": "[ID]", "condition": "more", "values": {"w2": 2}},
		"w3": {"expression": "[ID]", "condition": "more", "values": {"w3": 3}}`
	assertUBQL(t, base, prefix+`}}`)
	assertUBQL(t, a, prefix+`, "w4": {"expression": "[ID]", "condition": "less", "values": {"w4": 100}}}}`)
	assertUBQL(t, b, prefix+`, "w4": {"expression": "[ID]", "condition": "less", "values": {"w4": 200}}}}`)
}
