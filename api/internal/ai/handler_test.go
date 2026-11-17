package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

const testKey = "sk-test-secret-key-0123456789"

// memStore is an in-memory Store with the same rules as PGStore.
type memStore struct {
	mu       sync.Mutex
	calls    map[string]int
	messages int
	month    int64
	dayCost  int64
	recorded []int64
	usages   []Usage
}

func newMem() *memStore { return &memStore{calls: map[string]int{}} }

func (m *memStore) MonthCostMicro(context.Context, time.Time) (int64, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.month, nil
}

func (m *memStore) Claim(_ context.Context, userID, id string, _ time.Time, limit, callCap int, ceiling int64) (Claim, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if ceiling > 0 && m.dayCost >= ceiling {
		return Claim{}, ErrCostCeiling
	}
	if n, ok := m.calls[id]; ok {
		if n >= callCap {
			return Claim{}, ErrCallCap
		}
		m.calls[id]++
		return Claim{UserID: userID, MessageID: id}, nil
	}
	if m.messages >= limit {
		return Claim{}, ErrQuota
	}
	m.messages++
	m.calls[id] = 1
	return Claim{UserID: userID, MessageID: id, Created: true}, nil
}

func (m *memStore) Refund(_ context.Context, c Claim) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if c.Created {
		delete(m.calls, c.MessageID)
		m.messages--
	} else {
		m.calls[c.MessageID]--
	}
	return nil
}

func (m *memStore) Record(_ context.Context, _ Claim, u Usage, cost int64) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.recorded = append(m.recorded, cost)
	m.usages = append(m.usages, u)
	return nil
}

func (m *memStore) MessagesToday(context.Context, string, time.Time) (int, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.messages, nil
}

const sseBody = "data: {\"choices\":[{\"delta\":{\"content\":\"hi\"}}]}\n\n" +
	"data: {\"choices\":[],\"usage\":{\"prompt_tokens\":1000,\"completion_tokens\":200,\"prompt_cache_hit_tokens\":400}}\n\n" +
	"data: [DONE]\n\n"

type upstream struct {
	*httptest.Server
	mu     sync.Mutex
	bodies []map[string]json.RawMessage
	auths  []string
}

func newUpstream(t *testing.T, h http.HandlerFunc) *upstream {
	t.Helper()
	u := &upstream{}
	u.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		var m map[string]json.RawMessage
		_ = json.Unmarshal(raw, &m)
		u.mu.Lock()
		u.bodies = append(u.bodies, m)
		u.auths = append(u.auths, r.Header.Get("Authorization"))
		u.mu.Unlock()
		h(w, r)
	}))
	t.Cleanup(u.Close)
	return u
}

func sseHandler(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "text/event-stream")
	_, _ = io.WriteString(w, sseBody)
}

func setup(t *testing.T, up *upstream, st *memStore, mut func(*Config)) *httptest.Server {
	t.Helper()
	cfg := Config{APIKey: testKey, BaseURL: up.URL, Enabled: true, MonthlyBudgetUSD: 30}
	if mut != nil {
		mut(&cfg)
	}
	h := New(cfg, st)
	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/quota" {
			h.Quota(w, r, "user-1")
			return
		}
		h.Chat(w, r, "user-1", "req-1")
	}))
	return srv
}

func post(t *testing.T, srv *httptest.Server, msgID, body string) (*http.Response, string) {
	t.Helper()
	req, _ := http.NewRequest(http.MethodPost, srv.URL+"/chat", strings.NewReader(body))
	if msgID != "" {
		req.Header.Set(MessageHeader, msgID)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	return resp, string(b)
}

func msg(i int) string { return fmt.Sprintf("00000000-0000-0000-0000-%012d", i) }

const chatBody = `{"model":"gpt-x","stream":true,"max_tokens":999999,"messages":[{"role":"user","content":"SECRET PROMPT TEXT"}],"response_format":{"type":"json_object"},"thinking":{"type":"enabled"}}`

func TestChatPinsBodyAndStreams(t *testing.T) {
	var logs bytes.Buffer
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, nil)))
	t.Cleanup(func() { slog.SetDefault(prev) })

	up := newUpstream(t, sseHandler)
	st := newMem()
	srv := setup(t, up, st, nil)
	srv.Start()
	defer srv.Close()

	resp, body := post(t, srv, msg(1), chatBody)
	if resp.StatusCode != 200 || body != sseBody {
		t.Fatalf("status %d body %q", resp.StatusCode, body)
	}
	if got := up.auths[0]; got != "Bearer "+testKey {
		t.Fatalf("upstream auth = %q", got)
	}
	b := up.bodies[0]
	for k, want := range map[string]string{
		"model":           `"deepseek-flash"`,
		"thinking":        `{"type":"disabled"}`,
		"max_tokens":      `8192`,
		"stream_options":  `{"include_usage":true}`,
		"response_format": `{"type":"json_object"}`,
	} {
		if string(b[k]) != want {
			t.Errorf("%s = %s, want %s", k, b[k], want)
		}
	}
	// 600 fresh x 0.3 + 400 cached x 0.006 + 200 x 1.2 = 422.4 -> 423
	if len(st.recorded) != 1 || st.recorded[0] != 423 {
		t.Fatalf("recorded = %v", st.recorded)
	}
	if st.usages[0] != (Usage{InputTokens: 1000, CachedTokens: 400, OutputTokens: 200}) {
		t.Fatalf("usage = %+v", st.usages[0])
	}
	// The key and the prompt must not appear in the response, the headers or the logs.
	for _, s := range []string{body, fmt.Sprint(resp.Header), logs.String()} {
		if strings.Contains(s, testKey) || strings.Contains(s, "SECRET PROMPT") {
			t.Fatalf("leak in %q", s)
		}
	}
	if !strings.Contains(logs.String(), "cost_micro=423") {
		t.Fatalf("call not logged: %s", logs.String())
	}
}

func TestMaxTokensBelowCapIsKept(t *testing.T) {
	body, _, err := pinBody([]byte(`{"messages":[],"max_tokens":512}`))
	if err != nil || !strings.Contains(string(body), `"max_tokens":512`) {
		t.Fatalf("%s %v", body, err)
	}
}

func TestNonStreamRequestIsRefusedWithoutClaim(t *testing.T) {
	up := newUpstream(t, sseHandler)
	st := newMem()
	srv := setup(t, up, st, nil)
	srv.Start()
	defer srv.Close()
	for _, body := range []string{`{"messages":[]}`, `{"messages":[],"stream":false}`} {
		resp, out := post(t, srv, msg(1), body)
		if resp.StatusCode != 400 || !strings.Contains(out, "stream_required") {
			t.Fatalf("%s: %d %s", body, resp.StatusCode, out)
		}
	}
	if st.messages != 0 || len(up.bodies) != 0 || len(st.recorded) != 0 {
		t.Fatal("a refused non-stream call took a message or reached the provider")
	}
}

func TestPinBodyDropsFieldsOutsideTheAllowlist(t *testing.T) {
	up := newUpstream(t, sseHandler)
	srv := setup(t, up, newMem(), nil)
	srv.Start()
	defer srv.Close()
	post(t, srv, msg(1), `{"stream":true,"n":50,"tools":[{}],"tool_choice":"auto","logit_bias":{"1":2},"messages":[],"temperature":0.2,"seed":7}`)
	b := up.bodies[0]
	for _, k := range []string{"n", "tools", "tool_choice", "logit_bias"} {
		if _, has := b[k]; has {
			t.Errorf("%s reached the provider", k)
		}
	}
	if string(b["temperature"]) != "0.2" || string(b["seed"]) != "7" || string(b["stream"]) != "true" {
		t.Errorf("allowed fields lost: %v", b)
	}
}

func TestUpstreamFailureRefundsTheClaim(t *testing.T) {
	cases := map[string]struct {
		handler http.HandlerFunc
		mut     func(*Config)
	}{
		"upstream 502": {handler: func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(502) }},
		"timeout": {
			handler: func(http.ResponseWriter, *http.Request) { time.Sleep(400 * time.Millisecond) },
			mut:     func(c *Config) { c.Client = &http.Client{Timeout: 100 * time.Millisecond} },
		},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			failing := true
			var mu sync.Mutex
			up := newUpstream(t, func(w http.ResponseWriter, r *http.Request) {
				mu.Lock()
				f := failing
				mu.Unlock()
				if f {
					c.handler(w, r)
					return
				}
				sseHandler(w, r)
			})
			st := newMem()
			srv := setup(t, up, st, c.mut)
			srv.Start()
			defer srv.Close()
			if resp, _ := post(t, srv, msg(1), chatBody); resp.StatusCode != 502 {
				t.Fatalf("status %d", resp.StatusCode)
			}
			if st.messages != 0 || len(st.recorded) != 0 {
				t.Fatalf("not refunded: messages=%d recorded=%v", st.messages, st.recorded)
			}
			mu.Lock()
			failing = false
			mu.Unlock()
			if resp, _ := post(t, srv, msg(1), chatBody); resp.StatusCode != 200 {
				t.Fatalf("retry with the same id: %d", resp.StatusCode)
			}
			if st.messages != 1 || st.calls[msg(1)] != 1 {
				t.Fatalf("after retry: messages=%d calls=%d", st.messages, st.calls[msg(1)])
			}
		})
	}
}

func TestFailedRepeatCallRefundsOnlyItsCall(t *testing.T) {
	fail := false
	up := newUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		if fail {
			w.WriteHeader(500)
			return
		}
		sseHandler(w, r)
	})
	st := newMem()
	srv := setup(t, up, st, nil)
	srv.Start()
	defer srv.Close()
	post(t, srv, msg(1), chatBody)
	fail = true
	post(t, srv, msg(1), chatBody)
	if st.messages != 1 || st.calls[msg(1)] != 1 {
		t.Fatalf("messages=%d calls=%d", st.messages, st.calls[msg(1)])
	}
}

func TestMidStreamAbortStaysCharged(t *testing.T) {
	up := newUpstream(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = io.WriteString(w, "data: {\"choices\":[{\"delta\":{\"content\":\"partial\"}}]}\n\n")
		w.(http.Flusher).Flush()
		conn, _, _ := w.(http.Hijacker).Hijack()
		_ = conn.Close() // cut the stream without a terminating chunk
	})
	st := newMem()
	srv := setup(t, up, st, nil)
	srv.Start()
	defer srv.Close()
	post(t, srv, msg(1), chatBody)
	if st.messages != 1 || len(st.recorded) != 1 || st.recorded[0] <= 0 {
		t.Fatalf("messages=%d recorded=%v", st.messages, st.recorded)
	}
}

func TestSameMessageIDIsFreeUntilCallCap(t *testing.T) {
	up := newUpstream(t, sseHandler)
	st := newMem()
	srv := setup(t, up, st, nil)
	srv.Start()
	defer srv.Close()
	for i := 0; i < 12; i++ {
		if resp, _ := post(t, srv, msg(1), chatBody); resp.StatusCode != 200 {
			t.Fatalf("call %d: %d", i+1, resp.StatusCode)
		}
	}
	if st.messages != 1 {
		t.Fatalf("12 calls of one message took %d messages", st.messages)
	}
	resp, body := post(t, srv, msg(1), chatBody)
	if resp.StatusCode != 429 || !strings.Contains(body, "message_call_cap") {
		t.Fatalf("13th call: %d %s", resp.StatusCode, body)
	}
	if len(up.bodies) != 12 {
		t.Fatalf("a refused call reached the provider: %d", len(up.bodies))
	}
}

func TestTwentyFirstMessageIsRefused(t *testing.T) {
	up := newUpstream(t, sseHandler)
	st := newMem()
	srv := setup(t, up, st, nil)
	srv.Start()
	defer srv.Close()
	for i := 1; i <= 20; i++ {
		if resp, _ := post(t, srv, msg(i), chatBody); resp.StatusCode != 200 {
			t.Fatalf("message %d: %d", i, resp.StatusCode)
		}
	}
	resp, body := post(t, srv, msg(21), chatBody)
	if resp.StatusCode != 429 || !strings.Contains(body, "quota_exceeded") {
		t.Fatalf("21st: %d %s", resp.StatusCode, body)
	}
	// A call of an existing message still passes at the limit.
	if resp, _ := post(t, srv, msg(5), chatBody); resp.StatusCode != 200 {
		t.Fatalf("follow-up call at the limit: %d", resp.StatusCode)
	}
	qresp, err := http.Get(srv.URL + "/quota")
	if err != nil {
		t.Fatal(err)
	}
	defer qresp.Body.Close()
	var q map[string]int
	_ = json.NewDecoder(qresp.Body).Decode(&q)
	if q["limit"] != 20 || q["used"] != 20 || q["remaining"] != 0 {
		t.Fatalf("quota = %v", q)
	}
}

func TestBudgetAndKillSwitch(t *testing.T) {
	cases := map[string]func(*memStore, *Config){
		"month cost at budget": func(m *memStore, _ *Config) { m.month = 30_000_000 },
		"AI_ENABLED false":     func(_ *memStore, c *Config) { c.Enabled = false },
	}
	for name, mut := range cases {
		t.Run(name, func(t *testing.T) {
			up := newUpstream(t, sseHandler)
			st := newMem()
			srv := setup(t, up, st, func(c *Config) { mut(st, c) })
			srv.Start()
			defer srv.Close()
			resp, body := post(t, srv, msg(1), chatBody)
			if resp.StatusCode != 503 || !strings.Contains(body, "budget_exhausted") {
				t.Fatalf("%d %s", resp.StatusCode, body)
			}
			if len(up.bodies) != 0 || st.messages != 0 {
				t.Fatal("a blocked call reached the provider or took a message")
			}
		})
	}
}

func TestMissingKeyAndBadInput(t *testing.T) {
	up := newUpstream(t, sseHandler)
	srv := setup(t, up, newMem(), nil)
	srv.Start()
	defer srv.Close()
	for name, c := range map[string]struct {
		id, body string
		want     int
	}{
		"no message id":  {"", chatBody, 400},
		"bad message id": {"x y", chatBody, 400},
		"not an object":  {msg(1), `[1]`, 400},
		"no messages":    {msg(1), `{}`, 400},
		"too large":      {msg(1), `{"messages":"` + strings.Repeat("a", 600<<10) + `"}`, 413},
	} {
		if resp, _ := post(t, srv, c.id, c.body); resp.StatusCode != c.want {
			t.Errorf("%s: %d, want %d", name, resp.StatusCode, c.want)
		}
	}

	nokey := setup(t, up, newMem(), func(c *Config) { c.APIKey = "" })
	nokey.Start()
	defer nokey.Close()
	if resp, body := post(t, nokey, msg(1), chatBody); resp.StatusCode != 503 || !strings.Contains(body, "ai_unavailable") {
		t.Fatalf("no key: %d %s", resp.StatusCode, body)
	}
}

func TestUpstreamErrorHidesProviderBody(t *testing.T) {
	up := newUpstream(t, func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(401)
		_, _ = io.WriteString(w, "invalid key "+testKey)
	})
	srv := setup(t, up, newMem(), nil)
	srv.Start()
	defer srv.Close()
	resp, body := post(t, srv, msg(1), chatBody)
	if resp.StatusCode != 502 || strings.Contains(body, testKey) {
		t.Fatalf("%d %s", resp.StatusCode, body)
	}
}

func TestStreamWithoutUsageIsChargedAnEstimate(t *testing.T) {
	up := newUpstream(t, func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, "data: {\"choices\":[{\"delta\":{\"content\":\"partial answer\"}}]}\n\n")
	})
	st := newMem()
	srv := setup(t, up, st, nil)
	srv.Start()
	defer srv.Close()
	post(t, srv, msg(1), chatBody)
	if len(st.recorded) != 1 || st.recorded[0] <= 0 {
		t.Fatalf("recorded = %v", st.recorded)
	}
}

func TestStreamOutlastsServerWriteTimeout(t *testing.T) {
	up := newUpstream(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		f := w.(http.Flusher)
		for i := 0; i < 8; i++ {
			_, _ = io.WriteString(w, "data: {\"choices\":[{\"delta\":{\"content\":\"x\"}}]}\n\n")
			f.Flush()
			time.Sleep(100 * time.Millisecond)
		}
		_, _ = io.WriteString(w, "data: {\"usage\":{\"prompt_tokens\":1,\"completion_tokens\":1}}\n\ndata: [DONE]\n\n")
	})
	srv := setup(t, up, newMem(), nil)
	srv.Config.WriteTimeout = 300 * time.Millisecond // stands in for the 15 s of main.go
	srv.Start()
	defer srv.Close()
	resp, body := post(t, srv, msg(1), chatBody)
	if resp.StatusCode != 200 || !strings.HasSuffix(body, "data: [DONE]\n\n") {
		t.Fatalf("stream was cut: %d %q", resp.StatusCode, body)
	}
}

func TestInFlightLimitPerUser(t *testing.T) {
	release := make(chan struct{})
	up := newUpstream(t, func(w http.ResponseWriter, r *http.Request) {
		<-release
		sseHandler(w, r)
	})
	srv := setup(t, up, newMem(), nil)
	srv.Start()
	defer srv.Close()
	var wg sync.WaitGroup
	for i := 1; i <= 3; i++ {
		wg.Add(1)
		go func(i int) { defer wg.Done(); post(t, srv, msg(i), chatBody) }(i)
	}
	deadline := time.Now().Add(3 * time.Second)
	for {
		up.mu.Lock()
		n := len(up.bodies)
		up.mu.Unlock()
		if n == 3 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("calls did not reach the provider")
		}
		time.Sleep(10 * time.Millisecond)
	}
	resp, _ := post(t, srv, msg(4), chatBody)
	close(release)
	wg.Wait()
	if resp.StatusCode != 429 {
		t.Fatalf("4th in-flight call: %d", resp.StatusCode)
	}
}

func TestCostMicroRoundsUp(t *testing.T) {
	if got := costMicro(Usage{InputTokens: 1}); got != 1 {
		t.Fatalf("1 input token = %d", got)
	}
	if got := costMicro(Usage{InputTokens: 1_000_000, OutputTokens: 1_000_000}); got != 1_500_000 {
		t.Fatalf("1M+1M = %d", got)
	}
}

func TestAccountOverDailyCeilingIsRefusedBeforeUpstream(t *testing.T) {
	up := newUpstream(t, sseHandler)
	st := newMem()
	st.dayCost = 500_000 // the default ceiling, 0.50 USD
	srv := setup(t, up, st, nil)
	srv.Start()
	defer srv.Close()
	resp, body := post(t, srv, msg(1), chatBody)
	if resp.StatusCode != 429 || !strings.Contains(body, "quota_exceeded") {
		t.Fatalf("%d %s", resp.StatusCode, body)
	}
	if len(up.bodies) != 0 || st.messages != 0 {
		t.Fatal("a refused call reached the provider or took a message")
	}
}

func TestBodyOver256KBIsRefused(t *testing.T) {
	up := newUpstream(t, sseHandler)
	srv := setup(t, up, newMem(), nil)
	srv.Start()
	defer srv.Close()
	big := `{"stream":true,"messages":[{"role":"user","content":"` + strings.Repeat("a", 257<<10) + `"}]}`
	resp, body := post(t, srv, msg(1), big)
	if resp.StatusCode != 413 || !strings.Contains(body, "body_too_large") {
		t.Fatalf("%d %s", resp.StatusCode, body)
	}
}
