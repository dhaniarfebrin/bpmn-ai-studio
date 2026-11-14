package store

import (
	"context"
	"os"
	"testing"
)

func open(t *testing.T) *Store {
	t.Helper()
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL not set")
	}
	st, err := Open(context.Background(), url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(st.Close)
	if err := st.Migrate(context.Background()); err != nil {
		t.Fatal(err)
	}
	return st
}

func TestMigrateIsIdempotent(t *testing.T) {
	st := open(t)
	if err := st.Migrate(context.Background()); err != nil {
		t.Fatal(err)
	}
}

func TestUpsertUser(t *testing.T) {
	st := open(t)
	ctx := context.Background()
	sub := "test-sub-" + t.Name()
	t.Cleanup(func() { st.pool.Exec(ctx, `delete from users where sub = $1`, sub) }) //nolint:errcheck

	a, err := st.UpsertUser(ctx, sub, "a@example.com")
	if err != nil {
		t.Fatal(err)
	}
	b, err := st.UpsertUser(ctx, sub, "")
	if err != nil {
		t.Fatal(err)
	}
	if a.ID != b.ID {
		t.Fatalf("second upsert created a new user: %s vs %s", a.ID, b.ID)
	}
	if b.Email != "a@example.com" {
		t.Fatalf("empty email overwrote the stored one: %q", b.Email)
	}
	c, err := st.UpsertUser(ctx, sub, "new@example.com")
	if err != nil || c.Email != "new@example.com" {
		t.Fatalf("email refresh: %+v %v", c, err)
	}
}
