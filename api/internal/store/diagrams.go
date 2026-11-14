package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// MaxDiagramsPerAccount is the number of live (not deleted) diagrams one account may hold.
const MaxDiagramsPerAccount = 200

// ErrLimit means the account already holds MaxDiagramsPerAccount live diagrams.
var ErrLimit = errors.New("diagram limit reached")

// Diagram is one synced diagram. Doc is opaque JSON built by the client.
type Diagram struct {
	ClientID      string          `json:"client_id"`
	Name          string          `json:"name"`
	Rev           int             `json:"rev"`
	SchemaVersion int             `json:"schema_version"`
	Doc           json.RawMessage `json:"doc,omitempty"`
	UpdatedAt     time.Time       `json:"updated_at"`
	Seq           int64           `json:"-"` // sync cursor; the API exposes only max(seq) as the list cursor
	Deleted       bool            `json:"deleted"`
}

// DiagramInput is the writable part of a diagram.
type DiagramInput struct {
	Name          string
	SchemaVersion int
	Doc           json.RawMessage
}

// SaveResult tells how SaveDiagram ended. Conflict holds the server document.
type SaveResult struct {
	Diagram  Diagram
	Conflict bool
}

const diagramCols = `client_id, name, rev, schema_version, updated_at, seq, deleted_at is not null`

// ListDiagrams returns diagram metadata (no doc), ordered by seq. With since set it returns
// everything whose seq is greater, tombstones included; without it only live ones.
func (s *Store) ListDiagrams(ctx context.Context, userID string, since *int64) ([]Diagram, error) {
	q := `select ` + diagramCols + ` from diagrams where user_id = $1`
	args := []any{userID}
	if since != nil {
		q += ` and seq > $2`
		args = append(args, *since)
	} else {
		q += ` and deleted_at is null`
	}
	q += ` order by seq`
	rows, err := s.pool.Query(ctx, q, args...)
	if err != nil {
		return nil, fmt.Errorf("list diagrams: %w", err)
	}
	defer rows.Close()
	out := []Diagram{}
	for rows.Next() {
		var d Diagram
		if err := rows.Scan(&d.ClientID, &d.Name, &d.Rev, &d.SchemaVersion, &d.UpdatedAt, &d.Seq, &d.Deleted); err != nil {
			return nil, fmt.Errorf("scan diagram: %w", err)
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

// GetDiagram returns one live diagram with its doc; ErrNotFound for a missing, deleted or foreign one.
func (s *Store) GetDiagram(ctx context.Context, userID, clientID string) (Diagram, error) {
	d, err := scanFull(s.pool.QueryRow(ctx,
		`select `+diagramCols+`, doc from diagrams where user_id = $1 and client_id = $2 and deleted_at is null`,
		userID, clientID))
	if errors.Is(err, pgx.ErrNoRows) {
		return Diagram{}, ErrNotFound
	}
	return d, err
}

func scanFull(row pgx.Row) (Diagram, error) {
	var d Diagram
	var doc []byte
	if err := row.Scan(&d.ClientID, &d.Name, &d.Rev, &d.SchemaVersion, &d.UpdatedAt, &d.Seq, &d.Deleted, &doc); err != nil {
		return Diagram{}, err
	}
	d.Doc = doc
	return d, nil
}

// lockUser takes the account's users-row lock until the transaction ends. Every diagram
// write holds it, which (1) caps the live count without races and (2) makes the sequence safe
// as a sync cursor: nextval() is allocated before commit, so without this a row with a lower
// seq could commit after one with a higher seq and a client already past it would miss it.
// With one writer per account at a time, commit order equals seq order.
func lockUser(ctx context.Context, tx pgx.Tx, userID string) error {
	if _, err := tx.Exec(ctx, `select 1 from users where id = $1 for update`, userID); err != nil {
		return fmt.Errorf("lock user: %w", err)
	}
	return nil
}

// SaveDiagram creates (baseRev 0) or updates a diagram when baseRev equals the stored rev.
// A mismatch returns Conflict with the server document. A tombstone can be revived
// with its current rev. baseRev > 0 on a missing diagram is ErrNotFound.
func (s *Store) SaveDiagram(ctx context.Context, userID, clientID string, baseRev int, in DiagramInput) (SaveResult, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return SaveResult{}, fmt.Errorf("begin: %w", err)
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	if err := lockUser(ctx, tx, userID); err != nil {
		return SaveResult{}, err
	}
	cur, err := scanFull(tx.QueryRow(ctx,
		`select `+diagramCols+`, doc from diagrams where user_id = $1 and client_id = $2 for update`, userID, clientID))
	exists := err == nil
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return SaveResult{}, fmt.Errorf("load diagram: %w", err)
	}

	if !exists && baseRev != 0 {
		return SaveResult{}, ErrNotFound
	}
	if exists && baseRev != cur.Rev {
		if cur.Deleted {
			cur.Doc = nil
		}
		return SaveResult{Diagram: cur, Conflict: true}, nil
	}
	if !exists || cur.Deleted {
		var live int
		if err := tx.QueryRow(ctx, `select count(*) from diagrams where user_id = $1 and deleted_at is null`, userID).Scan(&live); err != nil {
			return SaveResult{}, fmt.Errorf("count diagrams: %w", err)
		}
		if live >= MaxDiagramsPerAccount {
			return SaveResult{}, ErrLimit
		}
	}

	var out Diagram
	if !exists {
		out, err = scanFull(tx.QueryRow(ctx,
			`insert into diagrams (user_id, client_id, name, schema_version, doc, seq) values ($1, $2, $3, $4, $5, nextval('diagrams_seq'))
			 returning `+diagramCols+`, doc`, userID, clientID, in.Name, in.SchemaVersion, []byte(in.Doc)))
	} else {
		out, err = scanFull(tx.QueryRow(ctx,
			`update diagrams set name = $3, schema_version = $4, doc = $5, rev = rev + 1, updated_at = now(), seq = nextval('diagrams_seq'), deleted_at = null
			 where user_id = $1 and client_id = $2 returning `+diagramCols+`, doc`,
			userID, clientID, in.Name, in.SchemaVersion, []byte(in.Doc)))
	}
	if err != nil {
		return SaveResult{}, fmt.Errorf("save diagram: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return SaveResult{}, fmt.Errorf("commit: %w", err)
	}
	return SaveResult{Diagram: out}, nil
}

// DeleteDiagram turns a live diagram into a tombstone (doc dropped, rev bumped).
// ErrNotFound for a missing, already deleted or foreign one.
func (s *Store) DeleteDiagram(ctx context.Context, userID, clientID string) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	if err := lockUser(ctx, tx, userID); err != nil {
		return err
	}
	tag, err := tx.Exec(ctx,
		`update diagrams set deleted_at = now(), updated_at = now(), seq = nextval('diagrams_seq'), rev = rev + 1, doc = '{}'::jsonb
		 where user_id = $1 and client_id = $2 and deleted_at is null`, userID, clientID)
	if err != nil {
		return fmt.Errorf("delete diagram: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}
	return nil
}

// DeleteUser removes the account; diagrams and shares go with it by cascade.
func (s *Store) DeleteUser(ctx context.Context, userID string) error {
	if _, err := s.pool.Exec(ctx, `delete from users where id = $1`, userID); err != nil {
		return fmt.Errorf("delete user: %w", err)
	}
	return nil
}
