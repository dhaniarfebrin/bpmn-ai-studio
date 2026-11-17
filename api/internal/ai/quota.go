package ai

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	// ErrQuota means the account used its messages for the day.
	ErrQuota = errors.New("daily message quota reached")
	// ErrCallCap means one message used its provider-call cap.
	ErrCallCap = errors.New("per-message call cap reached")
	// ErrCostCeiling means the account's cost for the day reached the per-account ceiling.
	ErrCostCeiling = errors.New("daily cost ceiling reached")
)

// jakarta is UTC+7 without DST; a fixed zone needs no tzdata in the container.
var jakarta = time.FixedZone("Asia/Jakarta", 7*60*60)

// Claim is what one admitted provider call is charged against.
type Claim struct {
	UserID    string
	MessageID string
	Day       time.Time
	// Created is true when this call started the message (it took one of the day's messages).
	Created bool
}

// Store is the usage ledger the handler needs.
type Store interface {
	// MonthCostMicro is the cost of the month containing now, over all accounts.
	MonthCostMicro(ctx context.Context, now time.Time) (int64, error)
	// Claim admits one provider call for a message: a new id takes one of limit messages of the day,
	// a known id is free up to callCap calls. An account whose cost today is at or over ceilingMicro
	// (when above 0) is refused first. It returns ErrCostCeiling, ErrQuota or ErrCallCap.
	Claim(ctx context.Context, userID, messageID string, now time.Time, limit, callCap int, ceilingMicro int64) (Claim, error)
	// Refund undoes a claim whose provider call failed before any byte reached the client: a message
	// this call created is deleted and its day count decremented only while its calls is 1; a repeat
	// call, or a created message a concurrent repeat call already joined, decrements calls only.
	Refund(ctx context.Context, c Claim) error
	// Record adds the usage and cost of a finished call to the claim's message and day. A message row
	// that was refunded in the meantime is re-created as charged.
	Record(ctx context.Context, c Claim, u Usage, costMicro int64) error
	// MessagesToday is how many messages the account started on the day of now.
	MessagesToday(ctx context.Context, userID string, now time.Time) (int, error)
}

// PGStore keeps the ledger in PostgreSQL (migration 0003).
type PGStore struct{ pool *pgxpool.Pool }

func NewPGStore(pool *pgxpool.Pool) *PGStore { return &PGStore{pool: pool} }

// dayOf is the Asia/Jakarta calendar date of t, as a UTC midnight for a date column.
func dayOf(t time.Time) time.Time {
	y, m, d := t.In(jakarta).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

func (s *PGStore) MonthCostMicro(ctx context.Context, now time.Time) (int64, error) {
	d := dayOf(now)
	first := time.Date(d.Year(), d.Month(), 1, 0, 0, 0, 0, time.UTC)
	var sum int64
	if err := s.pool.QueryRow(ctx, `select coalesce(sum(cost_micro), 0)::bigint from ai_usage where day >= $1`, first).Scan(&sum); err != nil {
		return 0, fmt.Errorf("month cost: %w", err)
	}
	return sum, nil
}

func (s *PGStore) Claim(ctx context.Context, userID, messageID string, now time.Time, limit, callCap int, ceilingMicro int64) (Claim, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Claim{}, fmt.Errorf("begin: %w", err)
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	// Same lock as store.lockUser: one claim per account at a time keeps the counters exact.
	if _, err := tx.Exec(ctx, `select 1 from users where id = $1 for update`, userID); err != nil {
		return Claim{}, fmt.Errorf("lock user: %w", err)
	}
	day := dayOf(now)
	c := Claim{UserID: userID, MessageID: messageID, Day: day}

	if ceilingMicro > 0 {
		var cost int64
		if err := tx.QueryRow(ctx, `select coalesce((select cost_micro from ai_usage where user_id = $1 and day = $2), 0)`, userID, day).Scan(&cost); err != nil {
			return Claim{}, fmt.Errorf("read cost: %w", err)
		}
		if cost >= ceilingMicro {
			return Claim{}, ErrCostCeiling
		}
	}

	var calls int
	var msgDay time.Time
	err = tx.QueryRow(ctx, `select calls, day from ai_messages where user_id = $1 and message_id = $2`, userID, messageID).Scan(&calls, &msgDay)
	switch {
	case err == nil:
		if calls >= callCap {
			return Claim{}, ErrCallCap
		}
		c.Day = msgDay // charge the day the message started, even across midnight
		if _, err := tx.Exec(ctx, `update ai_messages set calls = calls + 1 where user_id = $1 and message_id = $2`, userID, messageID); err != nil {
			return Claim{}, fmt.Errorf("count call: %w", err)
		}
		if _, err := tx.Exec(ctx, `update ai_usage set calls = calls + 1 where user_id = $1 and day = $2`, userID, c.Day); err != nil {
			return Claim{}, fmt.Errorf("count day call: %w", err)
		}
	case errors.Is(err, pgx.ErrNoRows):
		var used int
		if err := tx.QueryRow(ctx, `select coalesce((select messages from ai_usage where user_id = $1 and day = $2), 0)`, userID, day).Scan(&used); err != nil {
			return Claim{}, fmt.Errorf("read quota: %w", err)
		}
		if used >= limit {
			return Claim{}, ErrQuota
		}
		// Rows older than a week are no longer needed for call caps; ai_usage keeps the aggregate.
		if _, err := tx.Exec(ctx, `delete from ai_messages where user_id = $1 and day < $2`, userID, day.AddDate(0, 0, -7)); err != nil {
			return Claim{}, fmt.Errorf("prune messages: %w", err)
		}
		c.Created = true
		if _, err := tx.Exec(ctx, `insert into ai_messages (user_id, message_id, day, calls) values ($1, $2, $3, 1)`, userID, messageID, day); err != nil {
			return Claim{}, fmt.Errorf("insert message: %w", err)
		}
		if _, err := tx.Exec(ctx,
			`insert into ai_usage (user_id, day, messages, calls) values ($1, $2, 1, 1)
			 on conflict (user_id, day) do update set messages = ai_usage.messages + 1, calls = ai_usage.calls + 1`, userID, day); err != nil {
			return Claim{}, fmt.Errorf("count message: %w", err)
		}
	default:
		return Claim{}, fmt.Errorf("read message: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return Claim{}, fmt.Errorf("commit: %w", err)
	}
	return c, nil
}

func (s *PGStore) Refund(ctx context.Context, c Claim) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	if _, err := tx.Exec(ctx, `select 1 from users where id = $1 for update`, c.UserID); err != nil {
		return fmt.Errorf("lock user: %w", err)
	}
	deleteMsg := false
	if c.Created {
		var calls int
		err := tx.QueryRow(ctx, `select calls from ai_messages where user_id = $1 and message_id = $2`, c.UserID, c.MessageID).Scan(&calls)
		switch {
		case err == nil:
			deleteMsg = calls <= 1
		case errors.Is(err, pgx.ErrNoRows):
			return tx.Commit(ctx) // already gone, nothing to give back
		default:
			return fmt.Errorf("read message: %w", err)
		}
	}
	if deleteMsg {
		if _, err := tx.Exec(ctx, `delete from ai_messages where user_id = $1 and message_id = $2`, c.UserID, c.MessageID); err != nil {
			return fmt.Errorf("refund message: %w", err)
		}
		if _, err := tx.Exec(ctx, `update ai_usage set messages = greatest(messages - 1, 0), calls = greatest(calls - 1, 0) where user_id = $1 and day = $2`, c.UserID, c.Day); err != nil {
			return fmt.Errorf("refund day: %w", err)
		}
	} else {
		if _, err := tx.Exec(ctx, `update ai_messages set calls = greatest(calls - 1, 0) where user_id = $1 and message_id = $2`, c.UserID, c.MessageID); err != nil {
			return fmt.Errorf("refund call: %w", err)
		}
		if _, err := tx.Exec(ctx, `update ai_usage set calls = greatest(calls - 1, 0) where user_id = $1 and day = $2`, c.UserID, c.Day); err != nil {
			return fmt.Errorf("refund day call: %w", err)
		}
	}
	return tx.Commit(ctx)
}

func (s *PGStore) Record(ctx context.Context, c Claim, u Usage, cost int64) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	// Same lock as Claim and Refund, so a refund cannot delete the row between the check and the update.
	if _, err := tx.Exec(ctx, `select 1 from users where id = $1 for update`, c.UserID); err != nil {
		return fmt.Errorf("lock user: %w", err)
	}
	tag, err := tx.Exec(ctx, `update ai_messages set cost_micro = cost_micro + $3 where user_id = $1 and message_id = $2`, c.UserID, c.MessageID, cost)
	if err != nil {
		return fmt.Errorf("record message cost: %w", err)
	}
	if tag.RowsAffected() == 0 {
		// The message was refunded while this call was still in flight: it is charged after all.
		if _, err := tx.Exec(ctx, `insert into ai_messages (user_id, message_id, day, calls, cost_micro) values ($1, $2, $3, 1, $4)`, c.UserID, c.MessageID, c.Day, cost); err != nil {
			return fmt.Errorf("re-create message: %w", err)
		}
		if _, err := tx.Exec(ctx,
			`insert into ai_usage (user_id, day, messages, calls) values ($1, $2, 1, 1)
			 on conflict (user_id, day) do update set messages = ai_usage.messages + 1, calls = ai_usage.calls + 1`, c.UserID, c.Day); err != nil {
			return fmt.Errorf("re-count message: %w", err)
		}
	}
	if _, err := tx.Exec(ctx,
		`update ai_usage set input_tokens = input_tokens + $3, cached_tokens = cached_tokens + $4,
		 output_tokens = output_tokens + $5, cost_micro = cost_micro + $6 where user_id = $1 and day = $2`,
		c.UserID, c.Day, u.InputTokens, u.CachedTokens, u.OutputTokens, cost); err != nil {
		return fmt.Errorf("record usage: %w", err)
	}
	return tx.Commit(ctx)
}

func (s *PGStore) MessagesToday(ctx context.Context, userID string, now time.Time) (int, error) {
	var n int
	if err := s.pool.QueryRow(ctx, `select coalesce((select messages from ai_usage where user_id = $1 and day = $2), 0)`, userID, dayOf(now)).Scan(&n); err != nil {
		return 0, fmt.Errorf("messages today: %w", err)
	}
	return n, nil
}
