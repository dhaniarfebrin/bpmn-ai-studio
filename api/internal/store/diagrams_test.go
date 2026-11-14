package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sync"
	"testing"
)

func newUser(t *testing.T, st *Store) string {
	t.Helper()
	ctx := context.Background()
	sub := "diag-" + t.Name()
	u, err := st.UpsertUser(ctx, sub, "")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.pool.Exec(ctx, `delete from users where sub = $1`, sub) }) //nolint:errcheck
	return u.ID
}

func in(name string) DiagramInput {
	return DiagramInput{Name: name, SchemaVersion: 1, Doc: json.RawMessage(`{"a":1}`)}
}

func TestSaveRevAndConflict(t *testing.T) {
	st := open(t)
	ctx := context.Background()
	uid := newUser(t, st)

	r, err := st.SaveDiagram(ctx, uid, "d1", 0, in("one"))
	if err != nil || r.Conflict || r.Diagram.Rev != 1 {
		t.Fatalf("create: %+v %v", r, err)
	}
	r, err = st.SaveDiagram(ctx, uid, "d1", 1, in("two"))
	if err != nil || r.Conflict || r.Diagram.Rev != 2 || r.Diagram.Name != "two" {
		t.Fatalf("update: %+v %v", r, err)
	}
	// stale rev
	r, err = st.SaveDiagram(ctx, uid, "d1", 1, in("stale"))
	if err != nil || !r.Conflict || r.Diagram.Rev != 2 || r.Diagram.Name != "two" || len(r.Diagram.Doc) == 0 {
		t.Fatalf("stale: %+v %v", r, err)
	}
	// create over an existing id
	r, err = st.SaveDiagram(ctx, uid, "d1", 0, in("dup"))
	if err != nil || !r.Conflict {
		t.Fatalf("create over existing: %+v %v", r, err)
	}
	// update of a missing diagram
	if _, err = st.SaveDiagram(ctx, uid, "nope", 3, in("x")); !errors.Is(err, ErrNotFound) {
		t.Fatalf("missing: %v", err)
	}
}

func TestTombstoneAndRevive(t *testing.T) {
	st := open(t)
	ctx := context.Background()
	uid := newUser(t, st)

	before := int64(0)
	if _, err := st.SaveDiagram(ctx, uid, "d1", 0, in("one")); err != nil {
		t.Fatal(err)
	}
	if err := st.DeleteDiagram(ctx, uid, "d1"); err != nil {
		t.Fatal(err)
	}
	if _, err := st.GetDiagram(ctx, uid, "d1"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("get tombstone: %v", err)
	}
	if err := st.DeleteDiagram(ctx, uid, "d1"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("second delete: %v", err)
	}
	live, _ := st.ListDiagrams(ctx, uid, nil)
	if len(live) != 0 {
		t.Fatalf("live list = %+v", live)
	}
	changed, _ := st.ListDiagrams(ctx, uid, &before)
	if len(changed) != 1 || !changed[0].Deleted || changed[0].Rev != 2 {
		t.Fatalf("since list = %+v", changed)
	}
	// revive with the tombstone's rev
	r, err := st.SaveDiagram(ctx, uid, "d1", 2, in("back"))
	if err != nil || r.Conflict || r.Diagram.Rev != 3 || r.Diagram.Deleted {
		t.Fatalf("revive: %+v %v", r, err)
	}
}

func TestSinceCursor(t *testing.T) {
	st := open(t)
	ctx := context.Background()
	uid := newUser(t, st)
	a, _ := st.SaveDiagram(ctx, uid, "a", 0, in("a"))
	if _, err := st.SaveDiagram(ctx, uid, "b", 0, in("b")); err != nil {
		t.Fatal(err)
	}
	got, err := st.ListDiagrams(ctx, uid, &a.Diagram.Seq)
	if err != nil || len(got) != 1 || got[0].ClientID != "b" || len(got[0].Doc) != 0 {
		t.Fatalf("since a: %+v %v", got, err)
	}
}

func TestSinceSeesTombstoneAndReviveAfterCursor(t *testing.T) {
	st := open(t)
	ctx := context.Background()
	uid := newUser(t, st)
	r, _ := st.SaveDiagram(ctx, uid, "a", 0, in("a"))
	cur := r.Diagram.Seq

	if err := st.DeleteDiagram(ctx, uid, "a"); err != nil {
		t.Fatal(err)
	}
	got, _ := st.ListDiagrams(ctx, uid, &cur)
	if len(got) != 1 || !got[0].Deleted || got[0].Seq <= cur {
		t.Fatalf("tombstone after cursor: %+v", got)
	}
	cur = got[0].Seq
	if r, err := st.SaveDiagram(ctx, uid, "a", got[0].Rev, in("back")); err != nil || r.Conflict {
		t.Fatalf("revive: %+v %v", r, err)
	}
	got, _ = st.ListDiagrams(ctx, uid, &cur)
	if len(got) != 1 || got[0].Deleted || got[0].Name != "back" || got[0].Seq <= cur {
		t.Fatalf("revive after cursor: %+v", got)
	}
}

// Writers race while a client polls with its cursor; the poller must still see every diagram.
func TestInterleavedWritesAreNeverMissed(t *testing.T) {
	st := open(t)
	ctx := context.Background()
	uid := newUser(t, st)
	const n = 40

	var wg sync.WaitGroup
	done := make(chan struct{})
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			if _, err := st.SaveDiagram(ctx, uid, fmt.Sprintf("d%d", i), 0, in("x")); err != nil {
				t.Error(err)
			}
		}(i)
	}
	go func() { wg.Wait(); close(done) }()

	seen := map[string]bool{}
	var cur int64
	pull := func() {
		got, err := st.ListDiagrams(ctx, uid, &cur)
		if err != nil {
			t.Fatal(err)
		}
		for _, d := range got {
			seen[d.ClientID] = true
			cur = d.Seq
		}
	}
	for finished := false; !finished; {
		select {
		case <-done:
			finished = true
		default:
		}
		pull()
	}
	pull()
	if len(seen) != n {
		t.Fatalf("poller saw %d of %d diagrams", len(seen), n)
	}
}

func TestDiagramCap(t *testing.T) {
	st := open(t)
	ctx := context.Background()
	uid := newUser(t, st)
	for i := 0; i < MaxDiagramsPerAccount; i++ {
		if _, err := st.SaveDiagram(ctx, uid, fmt.Sprintf("d%d", i), 0, in("x")); err != nil {
			t.Fatalf("diagram %d: %v", i, err)
		}
	}
	if _, err := st.SaveDiagram(ctx, uid, "extra", 0, in("x")); !errors.Is(err, ErrLimit) {
		t.Fatalf("over cap: %v", err)
	}
	// updating an existing one still works
	if r, err := st.SaveDiagram(ctx, uid, "d0", 1, in("y")); err != nil || r.Conflict {
		t.Fatalf("update at cap: %+v %v", r, err)
	}
	// deleting frees a slot; reviving past the cap is refused
	if err := st.DeleteDiagram(ctx, uid, "d1"); err != nil {
		t.Fatal(err)
	}
	if _, err := st.SaveDiagram(ctx, uid, "extra", 0, in("x")); err != nil {
		t.Fatalf("after delete: %v", err)
	}
	if _, err := st.SaveDiagram(ctx, uid, "d1", 2, in("x")); !errors.Is(err, ErrLimit) {
		t.Fatalf("revive over cap: %v", err)
	}
}

func TestUsersAreIsolated(t *testing.T) {
	st := open(t)
	ctx := context.Background()
	a := newUser(t, st)
	b, err := st.UpsertUser(ctx, "diag-other-"+t.Name(), "")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.pool.Exec(ctx, `delete from users where id = $1`, b.ID) }) //nolint:errcheck

	if _, err := st.SaveDiagram(ctx, a, "d1", 0, in("mine")); err != nil {
		t.Fatal(err)
	}
	if _, err := st.GetDiagram(ctx, b.ID, "d1"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("foreign get: %v", err)
	}
	if err := st.DeleteDiagram(ctx, b.ID, "d1"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("foreign delete: %v", err)
	}
	if _, err := st.SaveDiagram(ctx, b.ID, "d1", 1, in("hijack")); !errors.Is(err, ErrNotFound) {
		t.Fatalf("foreign update: %v", err)
	}
	if l, _ := st.ListDiagrams(ctx, b.ID, nil); len(l) != 0 {
		t.Fatalf("foreign list: %+v", l)
	}
	// same clientId in another account is independent
	if r, err := st.SaveDiagram(ctx, b.ID, "d1", 0, in("theirs")); err != nil || r.Conflict {
		t.Fatalf("same id other user: %+v %v", r, err)
	}
}

func TestDeleteUserCascades(t *testing.T) {
	st := open(t)
	ctx := context.Background()
	uid := newUser(t, st)
	if _, err := st.SaveDiagram(ctx, uid, "d1", 0, in("x")); err != nil {
		t.Fatal(err)
	}
	if err := st.DeleteUser(ctx, uid); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := st.pool.QueryRow(ctx, `select count(*) from diagrams where user_id = $1`, uid).Scan(&n); err != nil || n != 0 {
		t.Fatalf("diagrams left: %d %v", n, err)
	}
}
