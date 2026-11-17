package ai

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"bpmnaistudio/api/internal/store"
)

func openPG(t *testing.T) (*PGStore, string) {
	t.Helper()
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		t.Skip("DATABASE_URL not set")
	}
	ctx := context.Background()
	st, err := store.Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(st.Close)
	if err := st.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	sub := "ai-test-" + t.Name()
	u, err := st.UpsertUser(ctx, sub, "")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Pool().Exec(ctx, `delete from users where sub = $1`, sub) }) //nolint:errcheck
	return NewPGStore(st.Pool()), u.ID
}

func TestPGClaimQuotaCallCapAndRecord(t *testing.T) {
	s, uid := openPG(t)
	ctx := context.Background()
	now := time.Date(2026, 11, 17, 10, 0, 0, 0, time.UTC)

	c1, err := s.Claim(ctx, uid, "msg-0001-aaaa", now, 2, 3, 0)
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ { // 3 calls in all
		if _, err := s.Claim(ctx, uid, "msg-0001-aaaa", now, 2, 3, 0); err != nil {
			t.Fatalf("repeat %d: %v", i, err)
		}
	}
	if _, err := s.Claim(ctx, uid, "msg-0001-aaaa", now, 2, 3, 0); !errors.Is(err, ErrCallCap) {
		t.Fatalf("4th call: %v", err)
	}
	if _, err := s.Claim(ctx, uid, "msg-0002-bbbb", now, 2, 3, 0); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Claim(ctx, uid, "msg-0003-cccc", now, 2, 3, 0); !errors.Is(err, ErrQuota) {
		t.Fatalf("3rd message: %v", err)
	}
	if n, _ := s.MessagesToday(ctx, uid, now); n != 2 {
		t.Fatalf("messages today = %d", n)
	}
	// 2026-11-17 17:30 UTC is already 18 Nov 00:30 in Jakarta: a new day, a fresh quota.
	next := time.Date(2026, 11, 17, 17, 30, 0, 0, time.UTC)
	if _, err := s.Claim(ctx, uid, "msg-0003-cccc", next, 2, 3, 0); err != nil {
		t.Fatalf("new Jakarta day: %v", err)
	}

	if err := s.Record(ctx, c1, Usage{InputTokens: 100, CachedTokens: 10, OutputTokens: 20}, 55); err != nil {
		t.Fatal(err)
	}
	var cost int64
	if err := s.pool.QueryRow(ctx, `select cost_micro from ai_messages where user_id = $1 and message_id = 'msg-0001-aaaa'`, uid).Scan(&cost); err != nil || cost != 55 {
		t.Fatalf("message cost = %d %v", cost, err)
	}
	if m, err := s.MonthCostMicro(ctx, now); err != nil || m < 55 {
		t.Fatalf("month cost = %d %v", m, err)
	}
}

func TestPGRefundAndPruning(t *testing.T) {
	s, uid := openPG(t)
	ctx := context.Background()
	now := time.Date(2026, 11, 17, 10, 0, 0, 0, time.UTC)

	c1, err := s.Claim(ctx, uid, "msg-0001-aaaa", now, 2, 3, 0)
	if err != nil || !c1.Created {
		t.Fatalf("claim: %+v %v", c1, err)
	}
	if err := s.Refund(ctx, c1); err != nil {
		t.Fatal(err)
	}
	if n, _ := s.MessagesToday(ctx, uid, now); n != 0 {
		t.Fatalf("messages after refund = %d", n)
	}
	var rows int
	s.pool.QueryRow(ctx, `select count(*) from ai_messages where user_id = $1`, uid).Scan(&rows) //nolint:errcheck
	if rows != 0 {
		t.Fatalf("refunded message row kept: %d", rows)
	}

	// A refunded repeat call gives back only its call.
	if _, err := s.Claim(ctx, uid, "msg-0001-aaaa", now, 2, 3, 0); err != nil {
		t.Fatal(err)
	}
	c2, err := s.Claim(ctx, uid, "msg-0001-aaaa", now, 2, 3, 0)
	if err != nil || c2.Created {
		t.Fatalf("repeat claim: %+v %v", c2, err)
	}
	if err := s.Refund(ctx, c2); err != nil {
		t.Fatal(err)
	}
	var calls int
	s.pool.QueryRow(ctx, `select calls from ai_messages where user_id = $1 and message_id = 'msg-0001-aaaa'`, uid).Scan(&calls) //nolint:errcheck
	if n, _ := s.MessagesToday(ctx, uid, now); n != 1 || calls != 1 {
		t.Fatalf("messages=%d calls=%d", n, calls)
	}

	// A new message prunes this user's rows older than 7 days and keeps newer ones.
	for id, age := range map[string]int{"msg-old-8days": 8, "msg-new-2days": 2} {
		if _, err := s.pool.Exec(ctx, `insert into ai_messages (user_id, message_id, day, calls) values ($1, $2, $3, 1)`, uid, id, dayOf(now).AddDate(0, 0, -age)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.Claim(ctx, uid, "msg-0002-bbbb", now, 5, 3, 0); err != nil {
		t.Fatal(err)
	}
	var old, recent int
	s.pool.QueryRow(ctx, `select count(*) from ai_messages where user_id = $1 and message_id = 'msg-old-8days'`, uid).Scan(&old)    //nolint:errcheck
	s.pool.QueryRow(ctx, `select count(*) from ai_messages where user_id = $1 and message_id = 'msg-new-2days'`, uid).Scan(&recent) //nolint:errcheck
	if old != 0 || recent != 1 {
		t.Fatalf("old=%d recent=%d", old, recent)
	}
}

func TestPGRefundKeepsAMessageAConcurrentCallJoined(t *testing.T) {
	s, uid := openPG(t)
	ctx := context.Background()
	now := time.Date(2026, 11, 17, 10, 0, 0, 0, time.UTC)

	// Two same-id calls in flight; the first (the creator) fails upstream and refunds.
	c1, err := s.Claim(ctx, uid, "msg-race-aaaa", now, 5, 3, 0)
	if err != nil || !c1.Created {
		t.Fatalf("claim 1: %+v %v", c1, err)
	}
	c2, err := s.Claim(ctx, uid, "msg-race-aaaa", now, 5, 3, 0)
	if err != nil || c2.Created {
		t.Fatalf("claim 2: %+v %v", c2, err)
	}
	if err := s.Refund(ctx, c1); err != nil {
		t.Fatal(err)
	}
	if n, _ := s.MessagesToday(ctx, uid, now); n != 1 {
		t.Fatalf("messages used = %d, want 1", n)
	}
	if err := s.Record(ctx, c2, Usage{InputTokens: 10, OutputTokens: 5}, 77); err != nil {
		t.Fatal(err)
	}
	var cost int64
	if err := s.pool.QueryRow(ctx, `select cost_micro from ai_messages where user_id = $1 and message_id = 'msg-race-aaaa'`, uid).Scan(&cost); err != nil || cost != 77 {
		t.Fatalf("second call cost = %d %v", cost, err)
	}

	// A message refunded before a late Record is re-created as charged.
	c3, _ := s.Claim(ctx, uid, "msg-late-bbbb", now, 5, 3, 0)
	if err := s.Refund(ctx, c3); err != nil {
		t.Fatal(err)
	}
	if err := s.Record(ctx, c3, Usage{}, 5); err != nil {
		t.Fatal(err)
	}
	if n, _ := s.MessagesToday(ctx, uid, now); n != 2 {
		t.Fatalf("messages used after late record = %d, want 2", n)
	}
}

func TestPGClaimRefusesAnAccountOverTheCostCeiling(t *testing.T) {
	s, uid := openPG(t)
	ctx := context.Background()
	now := time.Date(2026, 11, 17, 10, 0, 0, 0, time.UTC)
	c, err := s.Claim(ctx, uid, "msg-cost-aaaa", now, 5, 3, 1000)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Record(ctx, c, Usage{}, 1000); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Claim(ctx, uid, "msg-cost-aaaa", now, 5, 3, 1000); !errors.Is(err, ErrCostCeiling) {
		t.Fatalf("repeat call over ceiling: %v", err)
	}
	if _, err := s.Claim(ctx, uid, "msg-cost-bbbb", now, 5, 3, 1000); !errors.Is(err, ErrCostCeiling) {
		t.Fatalf("new message over ceiling: %v", err)
	}
	if _, err := s.Claim(ctx, uid, "msg-cost-bbbb", now, 5, 3, 0); err != nil {
		t.Fatalf("no ceiling: %v", err)
	}
}
