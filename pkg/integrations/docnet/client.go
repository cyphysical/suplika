// Package docnet reads from Megapolis.DocNet.
//
// DocNet runs on the UnityBase platform; the package talks to it through internal/unitybase and exposes only what its
// callers need. It takes all its settings from the caller and reads no environment variables or files.
package docnet

import (
	"net/http"

	ub "github.com/cyphysical/suplika/pkg/integrations/docnet/internal/unitybase"
)

// Config holds everything a client needs. All fields are required.
type Config struct {
	// BaseURL is the server's root URL, for example "https://docnet.example:8443".
	BaseURL string
	// User is the login sent in the UBIP authorization header. DocNet accepts it only from whitelisted IP addresses.
	User string
	// HTTPClient sends every request. TLS, timeouts and proxies are configured on it.
	HTTPClient *http.Client
}

// Client reads DocNet records. It holds no session and is safe for concurrent use.
type Client struct {
	conn *ub.Conn
}

// New returns a client for cfg, or an error naming the first missing setting.
func New(cfg Config) (*Client, error) {
	conn, err := ub.New(ub.Config{BaseURL: cfg.BaseURL, User: cfg.User, HTTPClient: cfg.HTTPClient})
	if err != nil {
		return nil, err
	}

	return &Client{conn: conn}, nil
}

// FileMeta describes a file stored in DocNet, such as an appeal's scan: its original name, content type, size, MD5
// and storage details.
type FileMeta = ub.FileMeta

// Error is a failure reported by the server, with its HTTP status and message. Use errors.As to read them.
type Error = ub.Error

var (
	// ErrAccessDenied matches, through errors.Is, an error for a request the account has no rights for.
	ErrAccessDenied = ub.ErrAccessDenied
	// ErrNotFound matches, through errors.Is, an error for a file the server does not have.
	ErrNotFound = ub.ErrNotFound
	// ErrIntegrity matches, through errors.Is, an error from VerifyFile for content that does not match its metadata.
	ErrIntegrity = ub.ErrIntegrity
)

// VerifyFile checks content against the size and MD5 in meta, and returns an error matching ErrIntegrity on a
// mismatch.
func VerifyFile(content []byte, meta FileMeta) error {
	return ub.VerifyFile(content, meta)
}
