package httpx

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"bpmnaistudio/api/internal/auth"
	"bpmnaistudio/api/internal/store"
)

type fakeVerifier struct{ err error }

func (f fakeVerifier) Verify(_ context.Context, token string) (auth.Claims, error) {
	if f.err != nil {
		return auth.Claims{}, f.err
	}
	if token != "good" {
		return auth.Claims{}, fmt.Errorf("%w: bad", auth.ErrUnauthorized)
	}
	return auth.Claims{Sub: "sub-1", Email: "a@example.com"}, nil
}

type fakeUsers struct {
	Diagrams
	Shares
	err error
}

func (f fakeUsers) UpsertUser(_ context.Context, sub, email string) (store.User, error) {
	if f.err != nil {
		return store.User{}, f.err
	}
	return store.User{ID: "uid-1", Sub: sub, Email: email, CreatedAt: time.Unix(0, 0).UTC()}, nil
}

func newServer(t *testing.T, v TokenVerifier, u Backend, cors string) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(NewHandler(v, u, Config{CORSOrigin: cors}))
	t.Cleanup(srv.Close)
	return srv
}

func get(t *testing.T, url, authz string) *http.Response {
	t.Helper()
	req, _ := http.NewRequest(http.MethodGet, url, nil)
	if authz != "" {
		req.Header.Set("Authorization", authz)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { resp.Body.Close() })
	return resp
}

func TestHealthzNeedsNoAuth(t *testing.T) {
	srv := newServer(t, fakeVerifier{}, fakeUsers{}, "")
	if resp := get(t, srv.URL+"/v1/healthz", ""); resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d", resp.StatusCode)
	}
}

func TestMe(t *testing.T) {
	srv := newServer(t, fakeVerifier{}, fakeUsers{}, "")
	cases := []struct {
		name, authz string
		want        int
	}{
		{"no header", "", 401},
		{"wrong scheme", "Basic good", 401},
		{"empty bearer", "Bearer ", 401},
		{"bad token", "Bearer nope", 401},
		{"good token", "Bearer good", 200},
		{"scheme case", "bearer good", 200},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			resp := get(t, srv.URL+"/v1/me", c.authz)
			if resp.StatusCode != c.want {
				t.Fatalf("status = %d, want %d", resp.StatusCode, c.want)
			}
			if c.want == 200 {
				var body map[string]any
				if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
					t.Fatal(err)
				}
				if body["id"] != "uid-1" || body["email"] != "a@example.com" {
					t.Fatalf("body = %v", body)
				}
			}
		})
	}
}

func TestMeJWKSOutageIs503(t *testing.T) {
	srv := newServer(t, fakeVerifier{err: errors.New("fetch jwks: boom")}, fakeUsers{}, "")
	if resp := get(t, srv.URL+"/v1/me", "Bearer x"); resp.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("status = %d", resp.StatusCode)
	}
}

func TestMeStoreFailureIs500(t *testing.T) {
	srv := newServer(t, fakeVerifier{}, fakeUsers{err: errors.New("db down")}, "")
	resp := get(t, srv.URL+"/v1/me", "Bearer good")
	if resp.StatusCode != http.StatusInternalServerError {
		t.Fatalf("status = %d", resp.StatusCode)
	}
}

func TestCORS(t *testing.T) {
	srv := newServer(t, fakeVerifier{}, fakeUsers{}, "https://app.example")
	req, _ := http.NewRequest(http.MethodOptions, srv.URL+"/v1/me", nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent {
		t.Fatalf("preflight status = %d (must not require auth)", resp.StatusCode)
	}
	if got := resp.Header.Get("Access-Control-Allow-Origin"); got != "https://app.example" {
		t.Fatalf("allow-origin = %q", got)
	}
	if got := resp.Header.Get("Access-Control-Allow-Headers"); got != "Authorization, Content-Type, If-Match" {
		t.Fatalf("allow-headers = %q", got)
	}

	off := newServer(t, fakeVerifier{}, fakeUsers{}, "")
	if h := get(t, off.URL+"/v1/healthz", "").Header.Get("Access-Control-Allow-Origin"); h != "" {
		t.Fatalf("CORS header set while disabled: %q", h)
	}
}
