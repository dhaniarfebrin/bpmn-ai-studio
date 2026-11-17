// Package ai is the managed-AI proxy: it forwards chat completions to DeepSeek on the app's own key
// and enforces the per-account message quota and the global monthly budget. Prompts and replies
// are never stored or logged.
package ai

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
)

const (
	// Model is the only model the proxy serves; the client's choice is overwritten.
	Model = "deepseek-flash"

	DefaultLimit   = 20
	DefaultCallCap = 12
	// DefaultUserDailyBudgetUSD is an unmeasured proposal; revisit after the first real usage numbers.
	DefaultUserDailyBudgetUSD = 0.50
	DefaultBaseURL            = "https://api.deepseek.com/v1"
	maxBodyBytes              = 256 << 10
	maxOutputTokens           = 8192
	maxInFlightPerUser        = 3
	callTimeout               = 5 * time.Minute
	writeIdleDeadline         = 30 * time.Second
)

// MessageHeader carries the client-made id of the chat message a call belongs to.
const MessageHeader = "X-Studio-Message"

var messageIDRe = regexp.MustCompile(`^[A-Za-z0-9_-]{8,64}$`)

// Config is the proxy setting. Zero values take the defaults above.
type Config struct {
	// APIKey is the DeepSeek key. Empty makes every call answer 503 ai_unavailable.
	APIKey  string
	BaseURL string
	// Enabled is the AI_ENABLED kill switch.
	Enabled bool
	// MonthlyBudgetUSD stops all calls once the month's cost reaches it.
	MonthlyBudgetUSD float64
	// UserDailyBudgetUSD is the per-account cost ceiling for one day (Asia/Jakarta); at or over it
	// the account gets 429 quota_exceeded. Zero takes the default.
	UserDailyBudgetUSD float64
	Limit              int
	CallCap            int
	Client             *http.Client
	Now                func() time.Time
}

// Handler serves POST /v1/ai/chat/completions and GET /v1/ai/quota for a verified user.
type Handler struct {
	cfg      Config
	store    Store
	mu       sync.Mutex
	inFlight map[string]int
}

func New(cfg Config, store Store) *Handler {
	if cfg.BaseURL == "" {
		cfg.BaseURL = DefaultBaseURL
	}
	if cfg.Limit <= 0 {
		cfg.Limit = DefaultLimit
	}
	if cfg.CallCap <= 0 {
		cfg.CallCap = DefaultCallCap
	}
	if cfg.UserDailyBudgetUSD <= 0 {
		cfg.UserDailyBudgetUSD = DefaultUserDailyBudgetUSD
	}
	if cfg.Client == nil {
		cfg.Client = &http.Client{Transport: &http.Transport{ResponseHeaderTimeout: 60 * time.Second}}
	}
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	return &Handler{cfg: cfg, store: store, inFlight: map[string]int{}}
}

func writeError(w http.ResponseWriter, status int, code string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"error": code})
}

func (h *Handler) acquire(userID string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.inFlight[userID] >= maxInFlightPerUser {
		return false
	}
	h.inFlight[userID]++
	return true
}

func (h *Handler) release(userID string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.inFlight[userID]--; h.inFlight[userID] <= 0 {
		delete(h.inFlight, userID)
	}
}

// Quota answers GET /v1/ai/quota for the user.
func (h *Handler) Quota(w http.ResponseWriter, r *http.Request, userID string) {
	used, err := h.store.MessagesToday(r.Context(), userID, h.cfg.Now())
	if err != nil {
		slog.Error("ai quota", "err", err)
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(map[string]int{"limit": h.cfg.Limit, "used": used, "remaining": max(h.cfg.Limit-used, 0)})
}

// Chat answers POST /v1/ai/chat/completions for the user.
func (h *Handler) Chat(w http.ResponseWriter, r *http.Request, userID, reqID string) {
	if h.cfg.APIKey == "" {
		writeError(w, http.StatusServiceUnavailable, "ai_unavailable")
		return
	}
	if !h.cfg.Enabled {
		writeError(w, http.StatusServiceUnavailable, "budget_exhausted")
		return
	}
	messageID := r.Header.Get(MessageHeader)
	if !messageIDRe.MatchString(messageID) {
		writeError(w, http.StatusBadRequest, "bad_message_id")
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBodyBytes))
	if err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			writeError(w, http.StatusRequestEntityTooLarge, "body_too_large")
		} else {
			writeError(w, http.StatusBadRequest, "bad_request")
		}
		return
	}
	body, stream, err := pinBody(raw)
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_request")
		return
	}
	if !stream {
		writeError(w, http.StatusBadRequest, "stream_required")
		return
	}

	now := h.cfg.Now()
	spent, err := h.store.MonthCostMicro(r.Context(), now)
	if err != nil {
		slog.Error("ai budget", "id", reqID, "err", err)
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	if float64(spent) >= h.cfg.MonthlyBudgetUSD*1e6 {
		writeError(w, http.StatusServiceUnavailable, "budget_exhausted")
		return
	}
	if !h.acquire(userID) {
		writeError(w, http.StatusTooManyRequests, "too_many_requests")
		return
	}
	defer h.release(userID)

	claim, err := h.store.Claim(r.Context(), userID, messageID, now, h.cfg.Limit, h.cfg.CallCap, int64(h.cfg.UserDailyBudgetUSD*1e6))
	switch {
	case errors.Is(err, ErrQuota), errors.Is(err, ErrCostCeiling):
		writeError(w, http.StatusTooManyRequests, "quota_exceeded")
		return
	case errors.Is(err, ErrCallCap):
		writeError(w, http.StatusTooManyRequests, "message_call_cap")
		return
	case err != nil:
		slog.Error("ai claim", "id", reqID, "err", err)
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}

	// A call that ends early still costs something: charge an estimate when no usage chunk arrived.
	usage, gotUsage, outBytes := Usage{}, false, 0
	status := http.StatusOK
	refunded := false
	// refund undoes the claim when the call failed before any byte reached the client. It runs on a
	// context that survives a client disconnect.
	refund := func(code int, msg string) {
		status, refunded = code, true
		if err := h.store.Refund(context.WithoutCancel(r.Context()), claim); err != nil {
			slog.Error("ai refund", "id", reqID, "err", err)
		}
		writeError(w, code, msg)
	}
	defer func() {
		if refunded {
			slog.Info("ai call", "id", reqID, "user", userID, "message", messageID, "status", status, "refunded", true)
			return
		}
		if !gotUsage {
			usage = Usage{InputTokens: int64(len(body)/4) + 1, OutputTokens: int64(outBytes/4) + 1}
		}
		cost := costMicro(usage)
		if err := h.store.Record(context.WithoutCancel(r.Context()), claim, usage, cost); err != nil {
			slog.Error("ai record", "id", reqID, "err", err)
		}
		slog.Info("ai call", "id", reqID, "user", userID, "message", messageID, "status", status,
			"input_tokens", usage.InputTokens, "cached_tokens", usage.CachedTokens, "output_tokens", usage.OutputTokens,
			"estimated", !gotUsage, "cost_micro", cost)
	}()

	ctx, cancel := context.WithTimeout(r.Context(), callTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(h.cfg.BaseURL, "/")+"/chat/completions", bytes.NewReader(body))
	if err != nil {
		refund(http.StatusInternalServerError, "internal error")
		return
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+h.cfg.APIKey)
	resp, err := h.cfg.Client.Do(req)
	if err != nil {
		slog.Warn("ai upstream", "id", reqID, "err", errors.Unwrap(err))
		refund(http.StatusBadGateway, "upstream_error")
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		slog.Warn("ai upstream status", "id", reqID, "upstream_status", resp.StatusCode)
		refund(http.StatusBadGateway, "upstream_error")
		return
	}

	rc := http.NewResponseController(w)
	extend := func() { _ = rc.SetWriteDeadline(time.Now().Add(writeIdleDeadline)) }
	extend()

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	br := bufio.NewReader(resp.Body)
	for {
		line, rerr := br.ReadBytes('\n')
		if len(line) > 0 {
			outBytes += len(line)
			if rest, ok := bytes.CutPrefix(line, []byte("data:")); ok && bytes.Contains(rest, []byte(`"usage"`)) {
				if u, ok := parseUsage(rest, "usage"); ok {
					usage, gotUsage = u, true
				}
			}
			extend()
			if _, werr := w.Write(line); werr != nil {
				return
			}
			_ = rc.Flush()
		}
		if rerr != nil {
			return
		}
	}
}

// allowedFields are the request fields forwarded to the provider; the ai-sdk openai-compatible chat
// provider sends these (plus tool and logit_bias fields that the client never uses and that could
// multiply the cost of one call, such as n).
var allowedFields = []string{"messages", "temperature", "top_p", "frequency_penalty", "presence_penalty", "stop", "seed", "response_format"}

// pinBody builds the provider request from an allowlist and sets the fields the server decides:
// model, thinking off, the output cap and stream usage. stream reports whether the client asked for one.
func pinBody(raw []byte) (body []byte, stream bool, err error) {
	var m map[string]json.RawMessage
	if err := json.Unmarshal(raw, &m); err != nil || m == nil {
		return nil, false, errors.New("body is not a JSON object")
	}
	if _, ok := m["messages"]; !ok {
		return nil, false, errors.New("messages is required")
	}
	_ = json.Unmarshal(m["stream"], &stream)
	maxTokens := maxOutputTokens
	var asked int
	if json.Unmarshal(m["max_tokens"], &asked) == nil && asked > 0 && asked < maxTokens {
		maxTokens = asked
	}
	out := map[string]json.RawMessage{
		"model":          json.RawMessage(`"` + Model + `"`),
		"thinking":       json.RawMessage(`{"type":"disabled"}`),
		"max_tokens":     json.RawMessage(itoa(maxTokens)),
		"stream":         json.RawMessage(`true`),
		"stream_options": json.RawMessage(`{"include_usage":true}`),
	}
	for _, k := range allowedFields {
		if v, ok := m[k]; ok {
			out[k] = v
		}
	}
	body, err = json.Marshal(out)
	return body, stream, err
}

func itoa(n int) string {
	b, _ := json.Marshal(n)
	return string(b)
}

type usageJSON struct {
	PromptTokens         int64 `json:"prompt_tokens"`
	CompletionTokens     int64 `json:"completion_tokens"`
	PromptCacheHitTokens int64 `json:"prompt_cache_hit_tokens"`
	PromptTokensDetails  *struct {
		CachedTokens int64 `json:"cached_tokens"`
	} `json:"prompt_tokens_details"`
}

// parseUsage reads the usage object of a completion or a stream chunk (field is "usage").
func parseUsage(data []byte, field string) (Usage, bool) {
	var v map[string]json.RawMessage
	if json.Unmarshal(bytes.TrimSpace(data), &v) != nil {
		return Usage{}, false
	}
	var u usageJSON
	if raw, ok := v[field]; !ok || json.Unmarshal(raw, &u) != nil || u.PromptTokens+u.CompletionTokens == 0 {
		return Usage{}, false
	}
	cached := u.PromptCacheHitTokens
	if cached == 0 && u.PromptTokensDetails != nil {
		cached = u.PromptTokensDetails.CachedTokens
	}
	return Usage{InputTokens: u.PromptTokens, CachedTokens: cached, OutputTokens: u.CompletionTokens}, true
}
