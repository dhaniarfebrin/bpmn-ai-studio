// Package store is the PostgreSQL access layer.
package store

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"bpmnaistudio/api/db"
)

var ErrNotFound = errors.New("not found")

// migrationLockKey serialises concurrent migration runners (pg advisory lock).
const migrationLockKey = 7272002

type Store struct {
	pool *pgxpool.Pool
}

type User struct {
	ID        string
	Sub       string
	Email     string
	CreatedAt time.Time
}

// Open connects to the database. Neon needs sslmode=require in the URL.
func Open(ctx context.Context, url string) (*Store, error) {
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		return nil, fmt.Errorf("open pool: %w", err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping database: %w", err)
	}
	return &Store{pool: pool}, nil
}

func (s *Store) Close() { s.pool.Close() }

// Pool exposes the connection pool to packages that own their own queries (internal/ai).
func (s *Store) Pool() *pgxpool.Pool { return s.pool }

// Migrate applies embedded migrations not yet recorded in schema_migrations.
func (s *Store) Migrate(ctx context.Context) error {
	conn, err := s.pool.Acquire(ctx)
	if err != nil {
		return fmt.Errorf("acquire connection: %w", err)
	}
	defer conn.Release()

	if _, err := conn.Exec(ctx, `select pg_advisory_lock($1)`, migrationLockKey); err != nil {
		return fmt.Errorf("lock migrations: %w", err)
	}
	defer conn.Exec(context.Background(), `select pg_advisory_unlock($1)`, migrationLockKey) //nolint:errcheck

	if _, err := conn.Exec(ctx, `create table if not exists schema_migrations (
		version text primary key,
		applied_at timestamptz not null default now())`); err != nil {
		return fmt.Errorf("create schema_migrations: %w", err)
	}

	entries, err := fs.ReadDir(db.Migrations, "migrations")
	if err != nil {
		return fmt.Errorf("read migrations: %w", err)
	}
	for _, e := range entries {
		version := e.Name()
		var applied bool
		if err := conn.QueryRow(ctx, `select exists (select 1 from schema_migrations where version = $1)`, version).Scan(&applied); err != nil {
			return fmt.Errorf("check %s: %w", version, err)
		}
		if applied {
			continue
		}
		body, err := fs.ReadFile(db.Migrations, "migrations/"+version)
		if err != nil {
			return fmt.Errorf("read %s: %w", version, err)
		}
		tx, err := conn.Begin(ctx)
		if err != nil {
			return fmt.Errorf("begin %s: %w", version, err)
		}
		if _, err := tx.Exec(ctx, string(body)); err != nil {
			tx.Rollback(ctx) //nolint:errcheck
			return fmt.Errorf("apply %s: %w", version, err)
		}
		if _, err := tx.Exec(ctx, `insert into schema_migrations (version) values ($1)`, version); err != nil {
			tx.Rollback(ctx) //nolint:errcheck
			return fmt.Errorf("record %s: %w", version, err)
		}
		if err := tx.Commit(ctx); err != nil {
			return fmt.Errorf("commit %s: %w", version, err)
		}
	}
	return nil
}

// UpsertUser creates the local user on the first valid token and returns it.
// A non-empty email refreshes the stored one; an empty email keeps it.
func (s *Store) UpsertUser(ctx context.Context, sub, email string) (User, error) {
	var u User
	var em *string
	err := s.pool.QueryRow(ctx,
		`insert into users (sub, email) values ($1, nullif($2, ''))
		 on conflict (sub) do update set email = coalesce(nullif($2, ''), users.email)
		 returning id::text, sub, email, created_at`, sub, email).
		Scan(&u.ID, &u.Sub, &em, &u.CreatedAt)
	if err != nil {
		return User{}, fmt.Errorf("upsert user: %w", err)
	}
	if em != nil {
		u.Email = *em
	}
	return u, nil
}
