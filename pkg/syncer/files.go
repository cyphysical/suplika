package syncer

import (
	"context"
	"errors"
	"fmt"
	"io"

	"github.com/cyphysical/suplika/pkg/integrations/docnet"
)

// SyncFiles downloads, for the run with the given ID, the main documents the store does not have yet, newest appeals
// first, checks each against its recorded size and MD5, and stores it. A file DocNet does not have, or that does not
// match, is recorded as failed and the run goes on; any other error stops it. Callers other than Run must hold the
// store's sync lock.
func (s *Syncer) SyncFiles(ctx context.Context, runID string, o Options) error {
	if err := o.validate(); err != nil {
		return err
	}

	handled := 0

	for {
		limit := o.PageSize
		if o.MaxFiles != 0 {
			limit = min(limit, o.MaxFiles-handled)
		}

		if limit == 0 {
			return nil
		}

		pending, err := s.st.PendingFiles(ctx, limit)
		if err != nil {
			return err
		}

		// Every pending file is stored or recorded as failed below, so the next page holds new ones.
		for _, p := range pending {
			content, err := s.download(ctx, p.DocnetID)
			if err == nil {
				err = docnet.VerifyFile(content, docnet.FileMeta{Size: p.File.Size, MD5: p.File.MD5})
			}

			switch {
			case err == nil:
				err = s.st.StoreFile(ctx, runID, p.File, content)
			case errors.Is(err, docnet.ErrNotFound):
				err = s.st.RecordFileFailure(ctx, runID, p.AppealID, p.File.MD5, "not found")
			case errors.Is(err, docnet.ErrIntegrity):
				err = s.st.RecordFileFailure(ctx, runID, p.AppealID, p.File.MD5, err.Error())
			default:
				return fmt.Errorf("syncer: file of DocNet appeal %d: %w", p.DocnetID, err)
			}

			if err != nil {
				return err
			}
		}

		handled += len(pending)

		if len(pending) < limit {
			return nil
		}
	}
}

func (s *Syncer) download(ctx context.Context, docnetID int64) ([]byte, error) {
	body, err := s.src.AppealDocument(ctx, docnetID)
	if err != nil {
		return nil, err
	}

	defer func() { _ = body.Close() }()

	return io.ReadAll(body)
}
