// Package api is Suplika's GraphQL API over its own store: synced appeals, sync status and runs, and starting a
// sync. The schema is schema.graphqls; gqlgen generates the executable schema in generated/ and the API's types in
// model/ (go generate ./pkg/api). The store keeps its own types; the toModel functions here map them to the API's.
//
// It takes its store, syncer and settings from the caller and reads no environment variables or files.
package api

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/99designs/gqlgen/graphql/handler"
	"github.com/99designs/gqlgen/graphql/handler/extension"
	"github.com/99designs/gqlgen/graphql/handler/transport"
	"github.com/99designs/gqlgen/graphql/playground"

	"github.com/google/uuid"

	"github.com/cyphysical/suplika/pkg/api/generated"
	"github.com/cyphysical/suplika/pkg/api/model"
	"github.com/cyphysical/suplika/pkg/store"
	"github.com/cyphysical/suplika/pkg/syncer"
)

// maxPage is the most appeals or runs one query returns.
const maxPage = 100

// Config holds everything the API needs. All fields are required.
type Config struct {
	Store  *store.Store
	Syncer *syncer.Syncer
	// BaseContext is the context syncs started through the API run under. Cancelling it stops them; they are then
	// recorded as failed.
	BaseContext context.Context
	// SyncPageSize is how many appeals or files a sync asks DocNet for at a time.
	SyncPageSize int
}

// Server serves the GraphQL API. Call Wait after cancelling Config.BaseContext to let running syncs record their end.
type Server struct {
	cfg  Config
	runs sync.WaitGroup
}

// New returns a server for cfg, or an error naming the first missing setting.
func New(cfg Config) (*Server, error) {
	switch {
	case cfg.Store == nil:
		return nil, errors.New("api: Config.Store is required")
	case cfg.Syncer == nil:
		return nil, errors.New("api: Config.Syncer is required")
	case cfg.BaseContext == nil:
		return nil, errors.New("api: Config.BaseContext is required")
	case cfg.SyncPageSize < 1:
		return nil, fmt.Errorf("api: Config.SyncPageSize must be at least 1, got %d", cfg.SyncPageSize)
	}

	return &Server{cfg: cfg}, nil
}

// Handler serves the API at /graphql and the GraphiQL explorer at /.
func (s *Server) Handler() http.Handler {
	gql := handler.New(generated.NewExecutableSchema(generated.Config{Resolvers: &Resolver{s: s}}))
	gql.AddTransport(transport.POST{})
	gql.Use(extension.Introspection{})

	mux := http.NewServeMux()
	mux.Handle("/graphql", gql)
	mux.Handle("/{$}", playground.Handler("Suplika", "/graphql"))

	return mux
}

// Wait blocks until the syncs started through the API have ended.
func (s *Server) Wait() {
	s.runs.Wait()
}

// Resolver resolves the schema's queries and mutations against the server's store and syncer.
type Resolver struct {
	s *Server
}

// appealToModel maps a stored appeal to the API's. Its document is resolved on its own, by Appeal.document.
func appealToModel(a store.Appeal) model.Appeal {
	return model.Appeal{
		ID:         a.ID,
		RegNumber:  nonZero(a.RegNumber),
		RegDate:    nonZero(a.RegDate),
		State:      a.State,
		ModifiedAt: a.ModifiedAt,
		SyncedAt:   a.SyncedAt,
	}
}

func documentToModel(d store.Document) model.Document {
	return model.Document{
		ContentType:   d.ContentType,
		Size:          int(d.Size),
		MD5:           d.MD5,
		Revision:      d.Revision,
		State:         model.DocumentState(strings.ToUpper(string(d.State))),
		FailureReason: nonZero(d.FailureReason),
	}
}

func runToModel(r store.Run) (model.SyncRun, error) {
	var o syncer.Options
	if err := json.Unmarshal(r.Options, &o); err != nil {
		return model.SyncRun{}, fmt.Errorf("run %s: options: %w", r.ID, err)
	}

	return model.SyncRun{
		ID:             r.ID,
		Trigger:        r.Trigger,
		Status:         model.SyncRunStatus(strings.ToUpper(string(r.Status))),
		MaxAppeals:     o.MaxAppeals,
		MaxFiles:       o.MaxFiles,
		OverlapSeconds: int(o.Overlap / time.Second),
		StartedAt:      r.StartedAt,
		FinishedAt:     nonZero(r.FinishedAt),
		AppealsSaved:   r.AppealsSaved,
		FilesStored:    r.FilesStored,
		FilesFailed:    r.FilesFailed,
		Error:          nonZero(r.Error),
	}, nil
}

func statusToModel(st store.Status) model.SyncStatus {
	out := model.SyncStatus{
		Appeals:      st.Appeals,
		FilesStored:  st.FilesStored,
		FilesPending: st.FilesPending,
		FilesFailed:  st.FilesFailed,
	}

	if st.HasPosition {
		out.PositionModifiedAt = &st.Position.ModifiedAt
	}

	return out
}

// encodeCursor and decodeCursor turn an appeal's place in the listing into an opaque string and back.
func encodeCursor(c store.AppealCursor) string {
	return base64.RawURLEncoding.EncodeToString(fmt.Appendf(nil, "%d:%s", c.ModifiedAt.UnixMicro(), c.ID))
}

func decodeCursor(s string) (store.AppealCursor, error) {
	errCursor := errors.New("after is not a cursor from this API")

	b, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil {
		return store.AppealCursor{}, errCursor
	}

	micros, id, ok := strings.Cut(string(b), ":")

	us, err := strconv.ParseInt(micros, 10, 64)
	if !ok || err != nil || uuid.Validate(id) != nil {
		return store.AppealCursor{}, errCursor
	}

	return store.AppealCursor{ModifiedAt: time.UnixMicro(us), ID: id}, nil
}

// checkID returns an error unless id is a UUID, as all of Suplika's IDs are.
func checkID(id string) error {
	if uuid.Validate(id) != nil {
		return fmt.Errorf("id must be a UUID, got %q", id)
	}

	return nil
}

func checkPage(name string, n int) error {
	if n < 1 || n > maxPage {
		return fmt.Errorf("%s must be between 1 and %d, got %d", name, maxPage, n)
	}

	return nil
}

// nonZero returns a pointer to v, or nil when v is its type's zero value.
func nonZero[T comparable](v T) *T {
	var zero T
	if v == zero {
		return nil
	}

	return &v
}
