package httpx

import (
	"net/http"
	"testing"
	"time"
)

func TestShareRoutesNeedAuth(t *testing.T) {
	srv := newServer(t, fakeVerifier{}, fakeUsers{}, "")
	for _, c := range []struct{ m, p string }{
		{"POST", "/v1/diagrams/a/shares"}, {"DELETE", "/v1/shares/6f1f8a52-0000-4000-8000-000000000000"},
	} {
		if code, _, _ := call(t, c.m, srv.URL+c.p, "", "", ""); code != 401 {
			t.Fatalf("%s %s = %d", c.m, c.p, code)
		}
	}
}

func TestShareLifecycle(t *testing.T) {
	srv := dbServer(t)
	owner, other := "http-share-owner-"+t.Name(), "http-share-other-"+t.Name()
	cleanup(t, srv, owner, other)
	d := srv.URL + "/v1/diagrams/d1"
	if code, _, _ := call(t, "PUT", d, owner, "0", okBody); code != 200 {
		t.Fatalf("create diagram = %d", code)
	}

	// owner only: another account and an unknown diagram both get 404
	if code, _, _ := call(t, "POST", d+"/shares", other, "", ""); code != 404 {
		t.Fatalf("foreign create = %d", code)
	}
	if code, _, _ := call(t, "POST", srv.URL+"/v1/diagrams/nope/shares", owner, "", ""); code != 404 {
		t.Fatalf("unknown diagram = %d", code)
	}
	if code, _, _ := call(t, "POST", d+"/shares", owner, "", `{"expires_at":"2000-01-01T00:00:00Z"}`); code != 400 {
		t.Fatalf("past expiry = %d", code)
	}
	if code, _, _ := call(t, "POST", d+"/shares", owner, "", `{nope`); code != 400 {
		t.Fatalf("bad body = %d", code)
	}

	code, _, b := call(t, "POST", d+"/shares", owner, "", "")
	token, _ := b["token"].(string)
	id, _ := b["id"].(string)
	if code != 201 || len(token) != 22 || id == "" {
		t.Fatalf("create share = %d %v", code, b)
	}

	// public read: no auth, latest synced doc, hardening headers
	code, h, b := call(t, "GET", srv.URL+"/v1/shares/"+token, "", "", "")
	doc, _ := b["doc"].(map[string]any)
	if code != 200 || b["name"] != "Order" || doc["x"] != float64(1) || b["client_id"] != nil {
		t.Fatalf("get shared = %d %v", code, b)
	}
	if h.Get("X-Robots-Tag") != "noindex" || h.Get("Referrer-Policy") != "no-referrer" || h.Get("Cache-Control") != "no-store" {
		t.Fatalf("headers = %v", h)
	}
	// the share shows the latest revision, not a frozen copy
	call(t, "PUT", d, owner, "1", `{"name":"Order 2","doc":{"x":2}}`)
	if _, _, b = call(t, "GET", srv.URL+"/v1/shares/"+token, "", "", ""); b["name"] != "Order 2" {
		t.Fatalf("not latest: %v", b)
	}

	// malformed and unknown tokens are 404
	for _, tk := range []string{"short", "AAAAAAAAAAAAAAAAAAAAAA", "AAAAAAAAAAAAAAAAAAAAA!"} {
		if code, _, _ := call(t, "GET", srv.URL+"/v1/shares/"+tk, "", "", ""); code != 404 {
			t.Fatalf("token %q = %d", tk, code)
		}
	}

	// another account cannot revoke; a non-uuid id is 404
	if code, _, _ := call(t, "DELETE", srv.URL+"/v1/shares/"+id, other, "", ""); code != 404 {
		t.Fatalf("foreign revoke = %d", code)
	}
	if code, _, _ := call(t, "DELETE", srv.URL+"/v1/shares/not-a-uuid", owner, "", ""); code != 404 {
		t.Fatalf("bad id revoke = %d", code)
	}
	if code, _, _ := call(t, "GET", srv.URL+"/v1/shares/"+token, "", "", ""); code != 200 {
		t.Fatalf("still shared after foreign revoke = %d", code)
	}
	if code, _, _ := call(t, "DELETE", srv.URL+"/v1/shares/"+id, owner, "", ""); code != 204 {
		t.Fatalf("revoke = %d", code)
	}
	if code, _, _ := call(t, "DELETE", srv.URL+"/v1/shares/"+id, owner, "", ""); code != 204 {
		t.Fatalf("revoke again = %d", code)
	}
	if code, _, _ := call(t, "GET", srv.URL+"/v1/shares/"+token, "", "", ""); code != 404 {
		t.Fatalf("revoked = %d", code)
	}

	// tombstone: a live share goes 404 when the diagram is deleted
	_, _, b = call(t, "POST", d+"/shares", owner, "", "")
	token2, _ := b["token"].(string)
	call(t, "DELETE", d, owner, "", "")
	if code, _, _ := call(t, "GET", srv.URL+"/v1/shares/"+token2, "", "", ""); code != 404 {
		t.Fatalf("tombstoned = %d", code)
	}
}

func TestShareExpiry(t *testing.T) {
	srv := dbServer(t)
	u := "http-share-exp-" + t.Name()
	cleanup(t, srv, u)
	d := srv.URL + "/v1/diagrams/d1"
	call(t, "PUT", d, u, "0", okBody)
	exp := time.Now().Add(1500 * time.Millisecond).UTC().Format(time.RFC3339Nano)
	code, _, b := call(t, "POST", d+"/shares", u, "", `{"expires_at":"`+exp+`"}`)
	token, _ := b["token"].(string)
	if code != 201 || b["expires_at"] == nil {
		t.Fatalf("create = %d %v", code, b)
	}
	if code, _, _ := call(t, "GET", srv.URL+"/v1/shares/"+token, "", "", ""); code != 200 {
		t.Fatalf("before expiry = %d", code)
	}
	time.Sleep(1700 * time.Millisecond)
	if code, _, _ := call(t, "GET", srv.URL+"/v1/shares/"+token, "", "", ""); code != 404 {
		t.Fatalf("after expiry = %d", code)
	}
}

func TestSharedRateLimitAndCORS(t *testing.T) {
	srv := newServer(t, fakeVerifier{}, fakeUsers{}, "https://app.example")
	// malformed/unknown tokens never reach the store, so a nil Shares is fine up to the limit
	for i := 0; i < publicLimit; i++ {
		if code, _, _ := call(t, "GET", srv.URL+"/v1/shares/bad", "", "", ""); code != 404 {
			t.Fatalf("request %d = %d", i, code)
		}
	}
	code, h, _ := call(t, "GET", srv.URL+"/v1/shares/bad", "", "", "")
	if code != 429 || h.Get("Retry-After") == "" || h.Get("X-Robots-Tag") != "noindex" {
		t.Fatalf("over limit = %d %v", code, h)
	}
	if h.Get("Access-Control-Allow-Origin") != "https://app.example" {
		t.Fatalf("cors = %v", h)
	}
}

func TestIPLimiterWindow(t *testing.T) {
	l := newIPLimiter(2, time.Minute)
	now := time.Unix(1000, 0)
	l.now = func() time.Time { return now }
	for i := 0; i < 2; i++ {
		if _, ok := l.allow("1.1.1.1"); !ok {
			t.Fatal("blocked under the limit")
		}
	}
	if wait, ok := l.allow("1.1.1.1"); ok || wait <= 0 {
		t.Fatalf("over limit: %v %v", wait, ok)
	}
	if _, ok := l.allow("2.2.2.2"); !ok {
		t.Fatal("other ip blocked")
	}
	now = now.Add(time.Minute)
	if _, ok := l.allow("1.1.1.1"); !ok {
		t.Fatal("not reset after the window")
	}
}

func TestPublicOptionsPreflight(t *testing.T) {
	srv := newServer(t, fakeVerifier{}, fakeUsers{}, "https://app.example")
	req, _ := http.NewRequest(http.MethodOptions, srv.URL+"/v1/shares/x", nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent || resp.Header.Get("Access-Control-Allow-Origin") != "https://app.example" {
		t.Fatalf("preflight = %d %v", resp.StatusCode, resp.Header)
	}
}

func TestClientIP(t *testing.T) {
	req := func(remote string, xff ...string) *http.Request {
		r, _ := http.NewRequest(http.MethodGet, "/", nil)
		r.RemoteAddr = remote
		for _, v := range xff {
			r.Header.Add("X-Forwarded-For", v)
		}
		return r
	}
	cases := []struct {
		name string
		hops int
		r    *http.Request
		want string
	}{
		{"default ignores the header", 0, req("10.0.0.1:5000", "9.9.9.9"), "10.0.0.1"},
		{"one hop takes the last entry", 1, req("10.0.0.1:5000", "6.6.6.6, 9.9.9.9"), "9.9.9.9"},
		{"a forged left entry is ignored", 1, req("10.0.0.1:5000", "1.1.1.1, 9.9.9.9"), "9.9.9.9"},
		{"two hops take the second from the right", 2, req("10.0.0.1:5000", "9.9.9.9, 8.8.8.8"), "9.9.9.9"},
		{"header split over lines", 2, req("10.0.0.1:5000", "9.9.9.9", "8.8.8.8"), "9.9.9.9"},
		{"too short falls back to the peer", 2, req("10.0.0.1:5000", "9.9.9.9"), "10.0.0.1"},
		{"missing header falls back", 1, req("10.0.0.1:5000"), "10.0.0.1"},
		{"garbage entry falls back", 1, req("10.0.0.1:5000", "not-an-ip"), "10.0.0.1"},
	}
	for _, c := range cases {
		a := &api{proxyHops: c.hops}
		if got := a.clientIP(c.r); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}
