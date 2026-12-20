package unitybase

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
)

// ErrAccessDenied matches, through errors.Is, an *Error for a request the server refused for lack of rights.
var ErrAccessDenied = errors.New("unitybase: access denied")

// Error is a failure reported by the server: a non-2xx response, a body with "success": false, or a body that is
// not a UBQL result.
type Error struct {
	// Status is the HTTP status code of the response.
	Status int
	// Message is the server's error message, or the start of the body when there is none.
	Message string
}

func (e *Error) Error() string {
	if e.Message == "" {
		return fmt.Sprintf("unitybase: HTTP %d", e.Status)
	}

	return fmt.Sprintf("unitybase: HTTP %d: %s", e.Status, e.Message)
}

// Is reports whether e matches target. It matches ErrAccessDenied when the status is 403 or the message says
// "Access deny", and ErrNotFound when the status is 404.
func (e *Error) Is(target error) bool {
	switch target {
	case ErrAccessDenied:
		return e.Status == http.StatusForbidden || strings.Contains(e.Message, "Access deny")
	case ErrNotFound:
		return e.Status == http.StatusNotFound
	default:
		return false
	}
}

// maxMessage limits how much of an unrecognised body goes into an error message.
const maxMessage = 500

// newError builds an *Error from a response, taking errMsg from a UnityBase error body when there is one.
func newError(status int, body []byte) *Error {
	var envelope struct {
		ErrMsg string `json:"errMsg"`
	}
	if json.Unmarshal(body, &envelope) == nil && envelope.ErrMsg != "" {
		return &Error{Status: status, Message: envelope.ErrMsg}
	}

	msg := strings.TrimSpace(string(body))
	if len(msg) > maxMessage {
		msg = strings.ToValidUTF8(msg[:maxMessage], "") + "…"
	}

	return &Error{Status: status, Message: msg}
}
