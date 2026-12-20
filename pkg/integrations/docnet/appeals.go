// Package docnet reads from Megapolis.DocNet through a UnityBase connection.
package docnet

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"time"

	ub "github.com/cyphysical/suplika/pkg/integrations/unitybase"
)

// Client reads DocNet records through a UnityBase connection.
type Client struct {
	conn *ub.Conn
}

// New returns a client that sends its requests through conn.
func New(conn *ub.Conn) *Client {
	return &Client{conn: conn}
}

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
	File *ub.FileMeta
}

// appealEntity applies the account's access rights; the base registry doc_document does not, so it is never read.
const appealEntity = "doc_appldoc"

// appealDocumentAttr is the file attribute holding an appeal's main document.
const appealDocumentAttr = "document"

// ListAppeals returns up to limit appeals the account can see, most recently modified first.
// Errors from the connection, such as ub.ErrAccessDenied, are returned unchanged.
func (c *Client) ListAppeals(ctx context.Context, limit int) ([]Appeal, error) {
	if limit < 1 {
		return nil, fmt.Errorf("docnet: ListAppeals: limit must be at least 1, got %d", limit)
	}

	rows, err := c.conn.Repository(appealEntity).
		Attrs("ID", "regNumber", "regDate", "mi_wfState", "mi_modifyDate", appealDocumentAttr).
		OrderByDesc("mi_modifyDate").
		Limit(limit).
		Select(ctx)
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

// AppealDocument downloads the main document of the appeal with the given ID. The caller must close the returned
// body. The content is not checked; compare it with Appeal.File using ub.VerifyFile. A missing file is an error that
// matches ub.ErrNotFound.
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
