// Package unitybase is a client for servers built on the UnityBase platform, such as Megapolis.DocNet.
//
// It is usually imported as ub:
//
//	import ub "github.com/cyphysical/suplika/pkg/integrations/docnet/internal/unitybase"
//
// The package takes all its settings from the caller and reads no environment variables or files.
package unitybase

import (
	"errors"
	"net/http"
	"strings"
)

// Config holds everything a connection needs. All fields are required.
type Config struct {
	// BaseURL is the server's root URL, for example "https://docnet.example:8443".
	BaseURL string
	// User is the login sent in the UBIP authorization header.
	User string
	// HTTPClient sends every request. TLS, timeouts and proxies are configured on it.
	HTTPClient *http.Client
}

// Conn is a connection to a UnityBase server. It holds no session and is safe for concurrent use.
type Conn struct {
	baseURL string
	user    string
	http    *http.Client
}

// New returns a connection for cfg, or an error naming the first missing setting.
func New(cfg Config) (*Conn, error) {
	switch {
	case cfg.BaseURL == "":
		return nil, errors.New("unitybase: Config.BaseURL is required")
	case cfg.User == "":
		return nil, errors.New("unitybase: Config.User is required")
	case cfg.HTTPClient == nil:
		return nil, errors.New("unitybase: Config.HTTPClient is required")
	}

	return &Conn{
		baseURL: strings.TrimRight(cfg.BaseURL, "/"),
		user:    cfg.User,
		http:    cfg.HTTPClient,
	}, nil
}
