package docnet

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"time"

	ub "github.com/cyphysical/suplika/pkg/integrations/docnet/internal/unitybase"
)

// Appeal is a citizen's written appeal (DocNet entity doc_appldoc), without personal or text fields.
type Appeal struct {
	ID int64
	// RegNumber is empty while the appeal is not registered.
	RegNumber string
	// RegDate is the zero time while the appeal is not registered.
	RegDate time.Time
	// State is the workflow state (mi_wfState), such as "ONCONSIDERATION".
	State      string
	ModifiedAt time.Time
	// File is the metadata of the appeal's main document (its scan), or nil when it has none. Fetch the content with
	// Client.AppealDocument.
	File *FileMeta
}

// appealEntity applies the account's access rights; the base registry doc_document does not, so it is never read.
const appealEntity = "doc_appldoc"

// appealDocumentAttr is the file attribute holding an appeal's main document.
const appealDocumentAttr = "document"

// appealAttrs are the attributes every appeal listing selects: no personal or text fields.
var appealAttrs = []string{"ID", "regNumber", "regDate", "mi_wfState", "mi_modifyDate", appealDocumentAttr}

// AppealOrder is the order ListAppeals returns appeals in.
type AppealOrder int

const (
	// NewestFirst orders by modification time, then ID, descending.
	NewestFirst AppealOrder = iota + 1
	// OldestFirst orders by modification time, then ID, ascending: the order to walk appeals from a saved position.
	OldestFirst
)

// AppealQuery selects which appeals ListAppeals returns. Limit and Order are required; the filters are ANDed, and a
// zero filter field selects all appeals.
//
// To walk all appeals from a saved position (time T, ID N) even when many share a modification time, list
// ModifiedAt T with AfterID N until a page comes back short, then ModifiedAfter T. DocNet keeps modification times to
// the second.
type AppealQuery struct {
	// Limit is the most appeals to return, at least 1.
	Limit int
	Order AppealOrder
	// ModifiedAt selects appeals modified at exactly this time.
	ModifiedAt time.Time
	// ModifiedAfter selects appeals modified after this time. It cannot be combined with ModifiedAt.
	ModifiedAfter time.Time
	// AfterID selects appeals with an ID above this one.
	AfterID int64
}

// ListAppeals returns the appeals the account can see that match q, in q.Order.
// A request the account has no rights for returns an error matching ErrAccessDenied.
func (c *Client) ListAppeals(ctx context.Context, q AppealQuery) ([]Appeal, error) {
	repo, err := q.repository(c.conn.Repository(appealEntity))
	if err != nil {
		return nil, fmt.Errorf("docnet: ListAppeals: %w", err)
	}

	rows, err := repo.Attrs(appealAttrs...).Select(ctx)
	if err != nil {
		return nil, err
	}

	appeals := make([]Appeal, 0, len(rows))
	for _, row := range rows {
		a, err := appealFromRow(row)
		if err != nil {
			return nil, fmt.Errorf("docnet: ListAppeals: %w", err)
		}

		appeals = append(appeals, a)
	}

	return appeals, nil
}

// repository adds q's conditions, order and limit to r, or returns an error naming the invalid field.
func (q AppealQuery) repository(r ub.Repository) (ub.Repository, error) {
	if q.Limit < 1 {
		return r, fmt.Errorf("query: Limit must be at least 1, got %d", q.Limit)
	}

	if !q.ModifiedAt.IsZero() && !q.ModifiedAfter.IsZero() {
		return r, errors.New("query: ModifiedAt and ModifiedAfter cannot both be set")
	}

	if !q.ModifiedAt.IsZero() {
		r = r.Where("mi_modifyDate", ub.Equal, q.ModifiedAt.UTC())
	}

	if !q.ModifiedAfter.IsZero() {
		r = r.Where("mi_modifyDate", ub.More, q.ModifiedAfter.UTC())
	}

	if q.AfterID != 0 {
		r = r.Where("ID", ub.More, q.AfterID)
	}

	switch q.Order {
	case NewestFirst:
		r = r.OrderByDesc("mi_modifyDate").OrderByDesc("ID")
	case OldestFirst:
		r = r.OrderBy("mi_modifyDate").OrderBy("ID")
	default:
		return r, fmt.Errorf("query: Order must be NewestFirst or OldestFirst, got %d", q.Order)
	}

	return r.Limit(q.Limit), nil
}

// AppealDocument downloads the main document of the appeal with the given ID. The caller must close the returned
// body. The content is not checked; compare it with Appeal.File using VerifyFile. A missing file is an error that
// matches ErrNotFound.
func (c *Client) AppealDocument(ctx context.Context, appealID int64) (io.ReadCloser, error) {
	return c.conn.GetDocument(ctx, ub.DocumentRef{Entity: appealEntity, Attribute: appealDocumentAttr, ID: appealID})
}

func appealFromRow(row ub.Row) (Appeal, error) {
	var a Appeal
	var err error
	if a.ID, err = int64Attr(row, "ID"); err != nil {
		return a, err
	}

	if a.RegNumber, _, err = stringAttr(row, "regNumber"); err != nil {
		return a, err
	}

	if a.RegDate, err = timeAttr(row, "regDate", true); err != nil {
		return a, err
	}

	var ok bool
	if a.State, ok, err = stringAttr(row, "mi_wfState"); err != nil {
		return a, err
	} else if !ok {
		return a, fmt.Errorf("appeal %d: mi_wfState is null", a.ID)
	}

	if a.ModifiedAt, err = timeAttr(row, "mi_modifyDate", false); err != nil {
		return a, fmt.Errorf("appeal %d: %w", a.ID, err)
	}

	v, err := value(row, appealDocumentAttr)
	if err != nil {
		return a, err
	}

	if a.File, err = ub.ParseFileMeta(v); err != nil {
		return a, fmt.Errorf("appeal %d: %w", a.ID, err)
	}

	return a, nil
}

// value returns the row's value for attr, or an error when the column is missing.
func value(row ub.Row, attr string) (any, error) {
	v, ok := row[attr]
	if !ok {
		return nil, fmt.Errorf("column %s missing from the response", attr)
	}

	return v, nil
}

func int64Attr(row ub.Row, attr string) (int64, error) {
	v, err := value(row, attr)
	if err != nil {
		return 0, err
	}

	n, ok := v.(json.Number)
	if !ok {
		return 0, fmt.Errorf("%s: want a number, got %T", attr, v)
	}

	return n.Int64()
}

// stringAttr returns the string value of attr; ok is false when it is null.
func stringAttr(row ub.Row, attr string) (s string, ok bool, err error) {
	v, err := value(row, attr)
	if err != nil || v == nil {
		return "", false, err
	}

	s, ok = v.(string)
	if !ok {
		return "", false, fmt.Errorf("%s: want a string, got %T", attr, v)
	}

	return s, true, nil
}

// timeAttr parses attr as an RFC 3339 time. A null value is the zero time if nullable, an error otherwise.
func timeAttr(row ub.Row, attr string, nullable bool) (time.Time, error) {
	s, ok, err := stringAttr(row, attr)
	if err != nil {
		return time.Time{}, err
	}

	if !ok {
		if nullable {
			return time.Time{}, nil
		}

		return time.Time{}, errors.New(attr + " is null")
	}

	t, err := time.Parse(time.RFC3339, s)
	if err != nil {
		return time.Time{}, fmt.Errorf("%s: %w", attr, err)
	}

	return t, nil
}
