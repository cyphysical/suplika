package unitybase

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
)

// Row is one result row, keyed by attribute name as the server named it in the response. Numbers are json.Number,
// so identifiers keep full precision; strings, booleans and nulls are as decoded by encoding/json.
type Row map[string]any

// ubqlResult is one item of a UBQL response.
type ubqlResult struct {
	ResultData struct {
		Fields []string `json:"fields"`
		Data   [][]any  `json:"data"`
	} `json:"resultData"`
}

// Select sends the query to POST /ubql and returns its rows in the order the server sent them.
//
// A refusal for lack of rights is an *Error that matches ErrAccessDenied. Other server failures are an *Error that
// does not. Transport and context errors are returned wrapped.
func (r Repository) Select(ctx context.Context) ([]Row, error) {
	if r.conn == nil {
		return nil, errors.New("unitybase: repository has no connection; create it with Conn.Repository")
	}

	item, err := r.ToUBQL()
	if err != nil {
		return nil, err
	}

	body := make([]byte, 0, len(item)+2)
	body = append(append(append(body, '['), item...), ']')

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, r.conn.baseURL+"/ubql", bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("unitybase: select on %s: %w", r.entity, err)
	}

	req.Header.Set("Authorization", "UBIP "+r.conn.user)
	req.Header.Set("Content-Type", "application/json")

	resp, err := r.conn.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("unitybase: select on %s: %w", r.entity, err)
	}

	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("unitybase: select on %s: reading response: %w", r.entity, err)
	}

	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return nil, newError(resp.StatusCode, data)
	}

	return decodeRows(resp.StatusCode, data)
}

// decodeRows reads a successful UBQL response holding one result. A UnityBase error body ("success": false) or any
// other unexpected body becomes an *Error.
func decodeRows(status int, data []byte) ([]Row, error) {
	trimmed := bytes.TrimSpace(data)
	if len(trimmed) == 0 || trimmed[0] != '[' {
		return nil, newError(status, data)
	}

	dec := json.NewDecoder(bytes.NewReader(trimmed))
	dec.UseNumber()
	var results []ubqlResult
	if err := dec.Decode(&results); err != nil {
		return nil, &Error{Status: status, Message: "decoding response: " + err.Error()}
	}

	if len(results) != 1 {
		return nil, &Error{Status: status, Message: fmt.Sprintf("expected 1 result, got %d", len(results))}
	}

	fields := results[0].ResultData.Fields
	rows := make([]Row, 0, len(results[0].ResultData.Data))
	for i, values := range results[0].ResultData.Data {
		if len(values) != len(fields) {
			return nil, &Error{
				Status:  status,
				Message: fmt.Sprintf("row %d has %d values for %d fields", i, len(values), len(fields)),
			}
		}

		row := make(Row, len(fields))
		for j, f := range fields {
			row[f] = values[j]
		}

		rows = append(rows, row)
	}

	return rows, nil
}
