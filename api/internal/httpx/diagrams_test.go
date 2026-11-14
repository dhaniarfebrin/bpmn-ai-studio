package httpx

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"bpmnaistudio/api/internal/auth"
	"bpmnaistudio/api/internal/store"
)

// subVerifier maps the bearer token "tok-<sub>" to the subject <sub>.
type subVerifier struct{}

func (subVerifier) Verify(_ context.Context, token string) (auth.Claims, error) {
	sub, ok := strings.CutPrefix(token, "tok-")
	if !ok {
		return auth.Claims{}, fmt.Errorf("%w: bad", auth.ErrUnauthorized)
	}
	return auth.Claims{Sub: sub}, nil
}

// dbServer runs the real handlers on a real Postgres (skipped without DATABASE_URL).
func dbServer(t *testing.T) *httptest.Server {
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
	return newServer(t, subVerifier{}, st, "")
}

func call(t *testing.T, method, url, user, ifMatch, body string) (int, http.Header, map[string]any) {
	t.Helper()
	req, _ := http.NewRequest(method, url, bytes.NewBufferString(body))
	if user != "" {
		req.Header.Set("Authorization", "Bearer tok-"+user)
	}
	if ifMatch != "" {
		req.Header.Set("If-Match", ifMatch)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	var out map[string]any
	_ = json.Unmarshal(raw, &out)
	return resp.StatusCode, resp.Header, out
}

func cleanup(t *testing.T, srv *httptest.Server, users ...string) {
	t.Cleanup(func() {
		for _, u := range users {
			call(t, http.MethodDelete, srv.URL+"/v1/me", u, "", "")
		}
	})
}

const okBody = `{"name":"Order","schema_version":1,"doc":{"x":1}}`

func TestDiagramRoutesNeedAuth(t *testing.T) {
	srv := newServer(t, fakeVerifier{}, fakeUsers{}, "")
	for _, c := range []struct{ m, p string }{
		{"GET", "/v1/diagrams"}, {"GET", "/v1/diagrams/a"}, {"PUT", "/v1/diagrams/a"},
		{"DELETE", "/v1/diagrams/a"}, {"DELETE", "/v1/me"},
	} {
		if code, _, _ := call(t, c.m, srv.URL+c.p, "", "", ""); code != 401 {
			t.Fatalf("%s %s = %d", c.m, c.p, code)
		}
	}
}

func TestDiagramLifecycleAndConflict(t *testing.T) {
	srv := dbServer(t)
	u := "http-life-" + t.Name()
	cleanup(t, srv, u)
	url := srv.URL + "/v1/diagrams/d1"

	if code, _, _ := call(t, "PUT", url, u, "", okBody); code != 428 {
		t.Fatalf("no If-Match = %d", code)
	}
	if code, _, _ := call(t, "PUT", url, u, "abc", okBody); code != 400 {
		t.Fatalf("bad If-Match = %d", code)
	}
	code, h, b := call(t, "PUT", url, u, "0", okBody)
	if code != 200 || b["rev"] != float64(1) || h.Get("ETag") != `"1"` {
		t.Fatalf("create = %d %v %v", code, b, h)
	}
	if code, _, b = call(t, "PUT", url, u, `"1"`, `{"name":"Order 2","doc":{"x":2}}`); code != 200 || b["rev"] != float64(2) {
		t.Fatalf("update = %d %v", code, b)
	}
	// stale: 409 carries the server document
	code, _, b = call(t, "PUT", url, u, "1", `{"name":"stale","doc":{"x":3}}`)
	d, _ := b["diagram"].(map[string]any)
	if code != 409 || d == nil || d["rev"] != float64(2) || d["name"] != "Order 2" || d["doc"] == nil {
		t.Fatalf("conflict = %d %v", code, b)
	}
	code, h, b = call(t, "GET", url, u, "", "")
	if code != 200 || b["name"] != "Order 2" || h.Get("ETag") != `"2"` {
		t.Fatalf("get = %d %v", code, b)
	}
	code, _, b = call(t, "GET", srv.URL+"/v1/diagrams", u, "", "")
	list, _ := b["diagrams"].([]any)
	cursor, _ := b["cursor"].(string)
	if code != 200 || len(list) != 1 || cursor == "" {
		t.Fatalf("list = %d %v", code, b)
	}
	if code, _, _ = call(t, "DELETE", url, u, "", ""); code != 204 {
		t.Fatalf("delete = %d", code)
	}
	if code, _, _ = call(t, "GET", url, u, "", ""); code != 404 {
		t.Fatalf("get after delete = %d", code)
	}
	code, _, b = call(t, "GET", srv.URL+"/v1/diagrams?since="+cursor, u, "", "")
	list, _ = b["diagrams"].([]any)
	if code != 200 || len(list) != 1 || list[0].(map[string]any)["deleted"] != true {
		t.Fatalf("since after delete = %d %v", code, b)
	}
	if code, _, _ = call(t, "GET", srv.URL+"/v1/diagrams?since=2024-01-01T00:00:00Z", u, "", ""); code != 400 {
		t.Fatalf("bad since = %d", code)
	}
	if code, _, _ = call(t, "GET", srv.URL+"/v1/diagrams?since=-1", u, "", ""); code != 400 {
		t.Fatalf("negative since = %d", code)
	}
}

func TestOtherUsersDiagramIs404(t *testing.T) {
	srv := dbServer(t)
	a, b := "http-a-"+t.Name(), "http-b-"+t.Name()
	cleanup(t, srv, a, b)
	url := srv.URL + "/v1/diagrams/secret"
	if code, _, _ := call(t, "PUT", url, a, "0", okBody); code != 200 {
		t.Fatalf("create = %d", code)
	}
	if code, _, _ := call(t, "GET", url, b, "", ""); code != 404 {
		t.Fatalf("foreign get = %d", code)
	}
	if code, _, _ := call(t, "PUT", url, b, "1", okBody); code != 404 {
		t.Fatalf("foreign put = %d", code)
	}
	if code, _, _ := call(t, "DELETE", url, b, "", ""); code != 404 {
		t.Fatalf("foreign delete = %d", code)
	}
	if code, _, _ := call(t, "GET", url, a, "", ""); code != 200 {
		t.Fatalf("owner lost it: %d", code)
	}
	_, _, list := call(t, "GET", srv.URL+"/v1/diagrams", b, "", "")
	if l, _ := list["diagrams"].([]any); len(l) != 0 {
		t.Fatalf("foreign list = %v", list)
	}
}

func TestPutValidation(t *testing.T) {
	srv := dbServer(t)
	u := "http-val-" + t.Name()
	cleanup(t, srv, u)
	cases := []struct {
		name, id, body string
		want           int
	}{
		{"bad client id", "a%20b", okBody, 400},
		{"doc missing", "v1", `{"name":"x"}`, 400},
		{"doc not object", "v1", `{"name":"x","doc":[1]}`, 400},
		{"not json", "v1", `nope`, 400},
		{"name too long", "v1", `{"name":"` + strings.Repeat("a", 201) + `","doc":{}}`, 400},
		{"over 1 MB", "v1", `{"name":"x","doc":{"p":"` + strings.Repeat("a", MaxBodyBytes) + `"}}`, 413},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if code, _, _ := call(t, "PUT", srv.URL+"/v1/diagrams/"+c.id, u, "0", c.body); code != c.want {
				t.Fatalf("status = %d, want %d", code, c.want)
			}
		})
	}
}

func TestDeleteMeCascades(t *testing.T) {
	srv := dbServer(t)
	u := "http-del-" + t.Name()
	cleanup(t, srv, u)
	if code, _, _ := call(t, "PUT", srv.URL+"/v1/diagrams/d1", u, "0", okBody); code != 200 {
		t.Fatalf("create = %d", code)
	}
	if code, _, _ := call(t, "DELETE", srv.URL+"/v1/me", u, "", ""); code != 204 {
		t.Fatalf("delete me = %d", code)
	}
	// The same token signs up a fresh, empty account.
	_, _, b := call(t, "GET", srv.URL+"/v1/diagrams?since=0", u, "", "")
	if l, _ := b["diagrams"].([]any); len(l) != 0 {
		t.Fatalf("diagrams survived: %v", b)
	}
}
