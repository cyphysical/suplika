package unitybase

import (
	"context"
	"crypto/md5"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
)

// ErrNotFound matches, through errors.Is, an *Error for a document the server does not have (HTTP 404).
var ErrNotFound = errors.New("unitybase: not found")

// ErrIntegrity is returned by VerifyFile when content does not match its metadata.
var ErrIntegrity = errors.New("unitybase: file does not match its metadata")

// FileMeta is the metadata UnityBase keeps in a file attribute, such as doc_appldoc.document.
type FileMeta struct {
	// OrigName is the file's original name. It can contain personal data, such as a citizen's surname.
	OrigName    string `json:"origName"`
	ContentType string `json:"ct"`
	Size        int64  `json:"size"`
	// MD5 is the hex MD5 of the content.
	MD5      string `json:"md5"`
	Revision int    `json:"revision"`
	Store    string `json:"store"`
	RelPath  string `json:"relPath"`
	FName    string `json:"fName"`
	V        int    `json:"v"`
}

// ParseFileMeta decodes a file attribute's value as returned by a select: a JSON string, or null when the record has
// no file. It returns nil, nil for null and for an empty string.
func ParseFileMeta(value any) (*FileMeta, error) {
	if value == nil {
		return nil, nil
	}

	s, ok := value.(string)
	if !ok {
		return nil, fmt.Errorf("unitybase: file metadata: want a JSON string, got %T", value)
	}

	if s == "" {
		return nil, nil
	}

	var m FileMeta
	if err := json.Unmarshal([]byte(s), &m); err != nil {
		return nil, fmt.Errorf("unitybase: file metadata: %w", err)
	}

	return &m, nil
}

// DocumentRef names a file attribute of one record.
type DocumentRef struct {
	Entity    string
	Attribute string
	ID        int64
}

// GetDocument downloads the content of a file attribute from GET /getDocument. The caller must close the returned
// body. A missing file is an *Error that matches ErrNotFound. The content is not checked; see VerifyFile.
func (c *Conn) GetDocument(ctx context.Context, ref DocumentRef) (io.ReadCloser, error) {
	if ref.Entity == "" || ref.Attribute == "" || ref.ID == 0 {
		return nil, fmt.Errorf("unitybase: GetDocument needs an entity, an attribute and an ID, got %+v", ref)
	}

	q := url.Values{}
	q.Set("entity", ref.Entity)
	q.Set("attribute", ref.Attribute)
	q.Set("ID", strconv.FormatInt(ref.ID, 10))

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+"/getDocument?"+q.Encode(), nil)
	if err != nil {
		return nil, fmt.Errorf("unitybase: GetDocument %s.%s %d: %w", ref.Entity, ref.Attribute, ref.ID, err)
	}

	req.Header.Set("Authorization", "UBIP "+c.user)

	resp, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("unitybase: GetDocument %s.%s %d: %w", ref.Entity, ref.Attribute, ref.ID, err)
	}

	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		defer func() { _ = resp.Body.Close() }()

		body, _ := io.ReadAll(io.LimitReader(resp.Body, maxMessage))

		return nil, newError(resp.StatusCode, body)
	}

	return resp.Body, nil
}

// VerifyFile checks content against the size and MD5 in meta, and returns an error matching ErrIntegrity on a
// mismatch.
func VerifyFile(content []byte, meta FileMeta) error {
	if int64(len(content)) != meta.Size {
		return fmt.Errorf("%w: size %d, metadata says %d", ErrIntegrity, len(content), meta.Size)
	}

	// UnityBase records files by MD5. It detects corruption, not tampering.
	sum := md5.Sum(content)

	if got := hex.EncodeToString(sum[:]); got != meta.MD5 {
		return fmt.Errorf("%w: MD5 %s, metadata says %s", ErrIntegrity, got, meta.MD5)
	}

	return nil
}
