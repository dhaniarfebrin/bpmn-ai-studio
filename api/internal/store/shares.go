package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// Share is a created share link. The token is never stored, only its hash.
type Share struct {
	ID        string     `json:"id"`
	CreatedAt time.Time  `json:"created_at"`
	ExpiresAt *time.Time `json:"expires_at"`
}

// SharedDiagram is what the public share endpoint returns: no owner and no client id.
type SharedDiagram struct {
	Name          string          `json:"name"`
	Rev           int             `json:"rev"`
	SchemaVersion int             `json:"schema_version"`
	Doc           json.RawMessage `json:"doc"`
	UpdatedAt     time.Time       `json:"updated_at"`
}

// CreateShare stores a share for the owner's live diagram. ErrNotFound for a missing,
// deleted or foreign diagram.
func (s *Store) CreateShare(ctx context.Context, userID, clientID, tokenHash string, expiresAt *time.Time) (Share, error) {
	var sh Share
	err := s.pool.QueryRow(ctx,
		`insert into shares (diagram_id, token_hash, expires_at)
		 select id, $3, $4 from diagrams where user_id = $1 and client_id = $2 and deleted_at is null
		 returning id::text, created_at, expires_at`,
		userID, clientID, tokenHash, expiresAt).Scan(&sh.ID, &sh.CreatedAt, &sh.ExpiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Share{}, ErrNotFound
	}
	if err != nil {
		return Share{}, fmt.Errorf("create share: %w", err)
	}
	return sh, nil
}

// RevokeShare revokes a share of one of the owner's diagrams (idempotent). ErrNotFound for
// an unknown id or another account's share. shareID must be a UUID.
func (s *Store) RevokeShare(ctx context.Context, userID, shareID string) error {
	tag, err := s.pool.Exec(ctx,
		`update shares set revoked_at = coalesce(shares.revoked_at, now())
		 from diagrams d where d.id = shares.diagram_id and d.user_id = $1 and shares.id = $2::uuid`,
		userID, shareID)
	if err != nil {
		return fmt.Errorf("revoke share: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// GetShared returns the latest document behind a share token hash. ErrNotFound when the
// share is unknown, revoked or expired, or its diagram is deleted.
func (s *Store) GetShared(ctx context.Context, tokenHash string) (SharedDiagram, error) {
	var d SharedDiagram
	var doc []byte
	err := s.pool.QueryRow(ctx,
		`select d.name, d.rev, d.schema_version, d.doc, d.updated_at
		 from shares sh join diagrams d on d.id = sh.diagram_id
		 where sh.token_hash = $1 and sh.revoked_at is null
		   and (sh.expires_at is null or sh.expires_at > now()) and d.deleted_at is null`,
		tokenHash).Scan(&d.Name, &d.Rev, &d.SchemaVersion, &doc, &d.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return SharedDiagram{}, ErrNotFound
	}
	if err != nil {
		return SharedDiagram{}, fmt.Errorf("get shared: %w", err)
	}
	d.Doc = doc
	return d, nil
}
