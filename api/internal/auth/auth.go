// Package auth verifies OIDC ID tokens (RS256) against a cached JWKS.
// Issuer, audience and JWKS URL are configuration, so the provider can be replaced.
package auth

import (
	"context"
	"crypto"
	"crypto/rsa"
	_ "crypto/sha256" // registers SHA-256 for rsa.VerifyPKCS1v15
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ErrUnauthorized is returned for any token that must be rejected.
var ErrUnauthorized = errors.New("unauthorized")

const (
	leeway          = 30 * time.Second
	defaultTTL      = time.Hour
	minTTL          = time.Minute
	maxTTL          = 24 * time.Hour
	minRefetchEvery = time.Minute // floor between fetches triggered by an unknown kid
	maxJWKSBytes    = 1 << 20
)

// Config selects the provider.
type Config struct {
	Issuer   string // exact iss claim, e.g. https://securetoken.google.com/<project>
	Audience string // exact aud claim, e.g. <project>
	JWKSURL  string
}

// Claims are the verified identity fields the API uses.
type Claims struct {
	Sub   string
	Email string
}

// Verifier validates tokens. The zero value is not usable; call New.
type Verifier struct {
	cfg    Config
	client *http.Client
	now    func() time.Time

	mu        sync.Mutex
	keys      map[string]*rsa.PublicKey
	expires   time.Time
	lastFetch time.Time
}

// New returns a Verifier. client may be nil.
func New(cfg Config, client *http.Client) *Verifier {
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	return &Verifier{cfg: cfg, client: client, now: time.Now}
}

type jwtHeader struct {
	Alg string `json:"alg"`
	Kid string `json:"kid"`
}

type jwtClaims struct {
	Iss   string          `json:"iss"`
	Aud   json.RawMessage `json:"aud"`
	Sub   string          `json:"sub"`
	Email string          `json:"email"`
	Exp   *float64        `json:"exp"`
	Nbf   *float64        `json:"nbf"`
}

// Verify checks signature, iss, aud, exp and nbf. Every failure wraps ErrUnauthorized.
func (v *Verifier) Verify(ctx context.Context, token string) (Claims, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return Claims{}, fmt.Errorf("%w: malformed token", ErrUnauthorized)
	}
	var h jwtHeader
	if err := decodeSegment(parts[0], &h); err != nil {
		return Claims{}, fmt.Errorf("%w: bad header", ErrUnauthorized)
	}
	if h.Alg != "RS256" || h.Kid == "" {
		return Claims{}, fmt.Errorf("%w: unsupported alg or missing kid", ErrUnauthorized)
	}
	key, err := v.key(ctx, h.Kid)
	if err != nil {
		return Claims{}, err
	}
	sig, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return Claims{}, fmt.Errorf("%w: bad signature encoding", ErrUnauthorized)
	}
	sum := crypto.SHA256.New()
	sum.Write([]byte(parts[0] + "." + parts[1]))
	if err := rsa.VerifyPKCS1v15(key, crypto.SHA256, sum.Sum(nil), sig); err != nil {
		return Claims{}, fmt.Errorf("%w: bad signature", ErrUnauthorized)
	}

	var c jwtClaims
	if err := decodeSegment(parts[1], &c); err != nil {
		return Claims{}, fmt.Errorf("%w: bad claims", ErrUnauthorized)
	}
	now := v.now()
	if c.Iss != v.cfg.Issuer {
		return Claims{}, fmt.Errorf("%w: wrong issuer", ErrUnauthorized)
	}
	if !audienceMatches(c.Aud, v.cfg.Audience) {
		return Claims{}, fmt.Errorf("%w: wrong audience", ErrUnauthorized)
	}
	if c.Exp == nil || !now.Before(unix(*c.Exp).Add(leeway)) {
		return Claims{}, fmt.Errorf("%w: expired", ErrUnauthorized)
	}
	if c.Nbf != nil && now.Add(leeway).Before(unix(*c.Nbf)) {
		return Claims{}, fmt.Errorf("%w: not yet valid", ErrUnauthorized)
	}
	if c.Sub == "" {
		return Claims{}, fmt.Errorf("%w: missing sub", ErrUnauthorized)
	}
	return Claims{Sub: c.Sub, Email: c.Email}, nil
}

func unix(f float64) time.Time { return time.Unix(int64(f), 0) }

func decodeSegment(seg string, dst any) error {
	b, err := base64.RawURLEncoding.DecodeString(seg)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, dst)
}

// audienceMatches accepts aud as a string or an array of strings.
func audienceMatches(raw json.RawMessage, want string) bool {
	var one string
	if json.Unmarshal(raw, &one) == nil {
		return one == want
	}
	var many []string
	if json.Unmarshal(raw, &many) == nil {
		for _, a := range many {
			if a == want {
				return true
			}
		}
	}
	return false
}

// key returns the public key for kid. An unknown kid triggers one refetch,
// rate limited, to follow key rotation without hammering the provider.
func (v *Verifier) key(ctx context.Context, kid string) (*rsa.PublicKey, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	now := v.now()
	if v.keys == nil || !now.Before(v.expires) {
		if err := v.fetch(ctx); err != nil {
			return nil, err
		}
	}
	if k, ok := v.keys[kid]; ok {
		return k, nil
	}
	if now.Sub(v.lastFetch) >= minRefetchEvery {
		if err := v.fetch(ctx); err != nil {
			return nil, err
		}
		if k, ok := v.keys[kid]; ok {
			return k, nil
		}
	}
	return nil, fmt.Errorf("%w: unknown key id", ErrUnauthorized)
}

type jwk struct {
	Kty string `json:"kty"`
	Kid string `json:"kid"`
	Alg string `json:"alg"`
	Use string `json:"use"`
	N   string `json:"n"`
	E   string `json:"e"`
}

// fetch replaces the key set. The caller holds v.mu. A failed fetch keeps the old keys.
func (v *Verifier) fetch(ctx context.Context) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, v.cfg.JWKSURL, nil)
	if err != nil {
		return err
	}
	resp, err := v.client.Do(req)
	if err != nil {
		return fmt.Errorf("fetch jwks: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("fetch jwks: status %d", resp.StatusCode)
	}
	var set struct {
		Keys []jwk `json:"keys"`
	}
	dec := json.NewDecoder(io.LimitReader(resp.Body, maxJWKSBytes))
	if err := dec.Decode(&set); err != nil {
		return fmt.Errorf("decode jwks: %w", err)
	}
	keys := make(map[string]*rsa.PublicKey, len(set.Keys))
	for _, k := range set.Keys {
		if k.Kty != "RSA" || k.Kid == "" || (k.Use != "" && k.Use != "sig") || (k.Alg != "" && k.Alg != "RS256") {
			continue
		}
		pub, err := rsaKey(k)
		if err != nil {
			continue
		}
		keys[k.Kid] = pub
	}
	if len(keys) == 0 {
		return errors.New("fetch jwks: no usable RSA keys")
	}
	now := v.now()
	v.keys, v.lastFetch = keys, now
	v.expires = now.Add(ttl(resp.Header.Get("Cache-Control")))
	return nil
}

func rsaKey(k jwk) (*rsa.PublicKey, error) {
	nb, err := base64.RawURLEncoding.DecodeString(k.N)
	if err != nil {
		return nil, err
	}
	eb, err := base64.RawURLEncoding.DecodeString(k.E)
	if err != nil {
		return nil, err
	}
	e := new(big.Int).SetBytes(eb)
	if !e.IsInt64() || e.Int64() < 3 || e.Int64() > 1<<31-1 {
		return nil, errors.New("bad exponent")
	}
	n := new(big.Int).SetBytes(nb)
	if n.BitLen() < 2048 {
		return nil, errors.New("modulus too small")
	}
	return &rsa.PublicKey{N: n, E: int(e.Int64())}, nil
}

var maxAge = regexp.MustCompile(`(?i)max-age=(\d+)`)

// ttl reads max-age from Cache-Control, clamped; it falls back to defaultTTL.
func ttl(cacheControl string) time.Duration {
	m := maxAge.FindStringSubmatch(cacheControl)
	if m == nil {
		return defaultTTL
	}
	secs, err := strconv.Atoi(m[1])
	if err != nil {
		return defaultTTL
	}
	d := time.Duration(secs) * time.Second
	if d < minTTL {
		return minTTL
	}
	if d > maxTTL {
		return maxTTL
	}
	return d
}
