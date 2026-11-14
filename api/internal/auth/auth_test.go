package auth

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math/big"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

const (
	testIss = "https://securetoken.google.com/proj"
	testAud = "proj"
)

type fixture struct {
	key  *rsa.PrivateKey
	kid  string
	srv  *httptest.Server
	hits atomic.Int32
	keys func() []map[string]string
}

func b64(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }

func jwkOf(kid string, pub *rsa.PublicKey) map[string]string {
	return map[string]string{
		"kty": "RSA", "alg": "RS256", "use": "sig", "kid": kid,
		"n": b64(pub.N.Bytes()), "e": b64(big.NewInt(int64(pub.E)).Bytes()),
	}
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	f := &fixture{key: key, kid: "k1"}
	f.keys = func() []map[string]string { return []map[string]string{jwkOf(f.kid, &key.PublicKey)} }
	f.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.hits.Add(1)
		w.Header().Set("Cache-Control", "public, max-age=3600, must-revalidate")
		_ = json.NewEncoder(w).Encode(map[string]any{"keys": f.keys()})
	}))
	t.Cleanup(f.srv.Close)
	return f
}

func (f *fixture) verifier() *Verifier {
	return New(Config{Issuer: testIss, Audience: testAud, JWKSURL: f.srv.URL}, nil)
}

func sign(t *testing.T, key *rsa.PrivateKey, header, claims map[string]any) string {
	t.Helper()
	hb, _ := json.Marshal(header)
	cb, _ := json.Marshal(claims)
	signing := b64(hb) + "." + b64(cb)
	sum := sha256.Sum256([]byte(signing))
	sig, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, sum[:])
	if err != nil {
		t.Fatal(err)
	}
	return signing + "." + b64(sig)
}

func good() map[string]any {
	return map[string]any{
		"iss": testIss, "aud": testAud, "sub": "user-1", "email": "a@b.c",
		"exp": time.Now().Add(time.Hour).Unix(),
	}
}

func hdr(kid string) map[string]any { return map[string]any{"alg": "RS256", "kid": kid} }

func TestVerifyAccepts(t *testing.T) {
	f := newFixture(t)
	c, err := f.verifier().Verify(context.Background(), sign(t, f.key, hdr("k1"), good()))
	if err != nil {
		t.Fatal(err)
	}
	if c.Sub != "user-1" || c.Email != "a@b.c" {
		t.Fatalf("claims = %+v", c)
	}
}

func TestVerifyAudienceArray(t *testing.T) {
	f := newFixture(t)
	cl := good()
	cl["aud"] = []string{"other", testAud}
	if _, err := f.verifier().Verify(context.Background(), sign(t, f.key, hdr("k1"), cl)); err != nil {
		t.Fatal(err)
	}
}

func TestVerifyRejects(t *testing.T) {
	f := newFixture(t)
	other, _ := rsa.GenerateKey(rand.Reader, 2048)
	mut := func(k string, v any) map[string]any { c := good(); c[k] = v; return c }
	del := func(k string) map[string]any { c := good(); delete(c, k); return c }

	cases := map[string]string{
		"bad issuer":     sign(t, f.key, hdr("k1"), mut("iss", "https://evil.example")),
		"bad audience":   sign(t, f.key, hdr("k1"), mut("aud", "other")),
		"expired":        sign(t, f.key, hdr("k1"), mut("exp", time.Now().Add(-time.Hour).Unix())),
		"no exp":         sign(t, f.key, hdr("k1"), del("exp")),
		"not yet valid":  sign(t, f.key, hdr("k1"), mut("nbf", time.Now().Add(time.Hour).Unix())),
		"no sub":         sign(t, f.key, hdr("k1"), del("sub")),
		"wrong key":      sign(t, other, hdr("k1"), good()),
		"unknown kid":    sign(t, f.key, hdr("nope"), good()),
		"alg none":       sign(t, f.key, map[string]any{"alg": "none", "kid": "k1"}, good()),
		"alg HS256":      sign(t, f.key, map[string]any{"alg": "HS256", "kid": "k1"}, good()),
		"no kid":         sign(t, f.key, map[string]any{"alg": "RS256"}, good()),
		"garbage":        "not-a-jwt",
		"empty":          "",
		"bad b64 header": "!!!.e30.AAAA",
	}
	for name, tok := range cases {
		t.Run(name, func(t *testing.T) {
			_, err := f.verifier().Verify(context.Background(), tok)
			if !errors.Is(err, ErrUnauthorized) {
				t.Fatalf("err = %v, want ErrUnauthorized", err)
			}
		})
	}
}

func TestVerifyTamperedPayload(t *testing.T) {
	f := newFixture(t)
	tok := sign(t, f.key, hdr("k1"), good())
	forged, _ := json.Marshal(map[string]any{"iss": testIss, "aud": testAud, "sub": "admin", "exp": time.Now().Add(time.Hour).Unix()})
	parts := splitToken(tok)
	parts[1] = b64(forged)
	if _, err := f.verifier().Verify(context.Background(), parts[0]+"."+parts[1]+"."+parts[2]); !errors.Is(err, ErrUnauthorized) {
		t.Fatalf("err = %v", err)
	}
}

func splitToken(s string) [3]string {
	var out [3]string
	i := 0
	for _, c := range s {
		if c == '.' {
			i++
			continue
		}
		out[i] += string(c)
	}
	return out
}

func TestJWKSIsCached(t *testing.T) {
	f := newFixture(t)
	v := f.verifier()
	for i := 0; i < 3; i++ {
		if _, err := v.Verify(context.Background(), sign(t, f.key, hdr("k1"), good())); err != nil {
			t.Fatal(err)
		}
	}
	if n := f.hits.Load(); n != 1 {
		t.Fatalf("jwks fetched %d times, want 1", n)
	}
}

func TestUnknownKidRefetchIsRateLimited(t *testing.T) {
	f := newFixture(t)
	v := f.verifier()
	clock := time.Now()
	v.now = func() time.Time { return clock }
	if _, err := v.Verify(context.Background(), sign(t, f.key, hdr("k1"), good())); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 3; i++ {
		_, _ = v.Verify(context.Background(), sign(t, f.key, hdr("rotated"), good()))
	}
	if n := f.hits.Load(); n != 1 {
		t.Fatalf("fetches within the floor = %d, want 1", n)
	}
	// After the floor, a rotated-in key is picked up.
	f.kid = "rotated"
	clock = clock.Add(2 * time.Minute)
	if _, err := v.Verify(context.Background(), sign(t, f.key, hdr("rotated"), good())); err != nil {
		t.Fatal(err)
	}
}

func TestJWKSFetchFailure(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(500) }))
	defer srv.Close()
	key, _ := rsa.GenerateKey(rand.Reader, 2048)
	v := New(Config{Issuer: testIss, Audience: testAud, JWKSURL: srv.URL}, nil)
	if _, err := v.Verify(context.Background(), sign(t, key, hdr("k1"), good())); err == nil {
		t.Fatal("want error")
	}
}

func TestTTL(t *testing.T) {
	cases := map[string]time.Duration{
		"public, max-age=24390, must-revalidate": 24390 * time.Second,
		"max-age=1":                              minTTL,
		"max-age=99999999":                       maxTTL,
		"no-store":                               defaultTTL,
		"":                                       defaultTTL,
	}
	for in, want := range cases {
		if got := ttl(in); got != want {
			t.Errorf("ttl(%q) = %v, want %v", in, got, want)
		}
	}
}
