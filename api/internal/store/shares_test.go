package store

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestSharesStore(t *testing.T) {
	st := open(t)
	ctx := context.Background()
	uid := newUser(t, st)
	other, err := st.UpsertUser(ctx, "diag-other-"+t.Name(), "")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.pool.Exec(ctx, `delete from users where id = $1`, other.ID) }) //nolint:errcheck
	if _, err := st.SaveDiagram(ctx, uid, "d1", 0, in("one")); err != nil {
		t.Fatal(err)
	}

	if _, err := st.CreateShare(ctx, other.ID, "d1", "h-foreign", nil); !errors.Is(err, ErrNotFound) {
		t.Fatalf("foreign create: %v", err)
	}
	sh, err := st.CreateShare(ctx, uid, "d1", "h-"+t.Name(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if d, err := st.GetShared(ctx, "h-"+t.Name()); err != nil || d.Name != "one" {
		t.Fatalf("get: %+v %v", d, err)
	}
	if _, err := st.GetShared(ctx, "h-unknown"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("unknown: %v", err)
	}
	if err := st.RevokeShare(ctx, other.ID, sh.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("foreign revoke: %v", err)
	}
	past := time.Now().Add(-time.Hour)
	if _, err := st.CreateShare(ctx, uid, "d1", "h-exp-"+t.Name(), &past); err != nil {
		t.Fatal(err)
	}
	if _, err := st.GetShared(ctx, "h-exp-"+t.Name()); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expired: %v", err)
	}
	if err := st.RevokeShare(ctx, uid, sh.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := st.GetShared(ctx, "h-"+t.Name()); !errors.Is(err, ErrNotFound) {
		t.Fatalf("revoked: %v", err)
	}
}
