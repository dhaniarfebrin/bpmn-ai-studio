package httpx

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"bpmnaistudio/api/internal/store"
)

const (
	// A token is 16 random bytes (128 bits), base64url without padding = 22 characters.
	tokenBytes    = 16
	maxShareBody  = 1 << 10
	publicLimit   = 60 // requests per IP per window on the public endpoint
	publicWindow  = time.Minute
	limiterMaxIPs = 10000
)

var (
	tokenRe = regexp.MustCompile(`^[A-Za-z0-9_-]{22}$`)
	uuidRe  = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
)

// Shares is the share-link storage used by the handlers (implemented by store.Store).
type Shares interface {
	CreateShare(ctx context.Context, userID, clientID, tokenHash string, expiresAt *time.Time) (store.Share, error)
	RevokeShare(ctx context.Context, userID, shareID string) error
	GetShared(ctx context.Context, tokenHash string) (store.SharedDiagram, error)
}

func hashToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func (a *api) createShare(w http.ResponseWriter, r *http.Request) {
	id, ok := clientID(w, r)
	if !ok {
		return
	}
	var body struct {
		ExpiresAt *time.Time `json:"expires_at"`
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxShareBody))
	if err != nil {
		errBody(w, http.StatusBadRequest, "invalid body")
		return
	}
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &body); err != nil {
			errBody(w, http.StatusBadRequest, "invalid JSON body")
			return
		}
	}
	if body.ExpiresAt != nil && !body.ExpiresAt.After(time.Now()) {
		errBody(w, http.StatusBadRequest, "expires_at must be in the future")
		return
	}
	var b [tokenBytes]byte
	if _, err := rand.Read(b[:]); err != nil {
		internalError(w, r, err)
		return
	}
	token := base64.RawURLEncoding.EncodeToString(b[:])
	sh, err := a.shares.CreateShare(r.Context(), currentUser(r).ID, id, hashToken(token), body.ExpiresAt)
	if errors.Is(err, store.ErrNotFound) {
		errBody(w, http.StatusNotFound, "not found")
		return
	}
	if err != nil {
		internalError(w, r, err)
		return
	}
	// The token is shown only here; the server keeps its hash.
	writeJSON(w, http.StatusCreated, map[string]any{
		"id": sh.ID, "token": token, "created_at": sh.CreatedAt, "expires_at": sh.ExpiresAt,
	})
}

func (a *api) revokeShare(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !uuidRe.MatchString(id) {
		errBody(w, http.StatusNotFound, "not found")
		return
	}
	err := a.shares.RevokeShare(r.Context(), currentUser(r).ID, id)
	if errors.Is(err, store.ErrNotFound) {
		errBody(w, http.StatusNotFound, "not found")
		return
	}
	if err != nil {
		internalError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// getShared is public: no auth, read only. Unknown, malformed, revoked, expired and
// tombstoned all look the same (404).
func (a *api) getShared(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("X-Robots-Tag", "noindex")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("Cache-Control", "no-store") // a revoked link must stop working at once

	if wait, ok := a.limiter.allow(a.clientIP(r)); !ok {
		h.Set("Retry-After", strconv.Itoa(int(wait.Seconds())+1))
		errBody(w, http.StatusTooManyRequests, "too many requests")
		return
	}
	token := r.PathValue("token")
	if !tokenRe.MatchString(token) {
		errBody(w, http.StatusNotFound, "not found")
		return
	}
	d, err := a.shares.GetShared(r.Context(), hashToken(token))
	if errors.Is(err, store.ErrNotFound) {
		errBody(w, http.StatusNotFound, "not found")
		return
	}
	if err != nil {
		internalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, d)
}

// clientIP is the address the rate limit counts. By default it is the TCP peer, which behind a
// reverse proxy is the proxy itself (every caller would share one limit). With proxyHops = n the
// n-th entry from the right of X-Forwarded-For is used: entries to its left are client-supplied and
// can be forged, entries to its right were added by proxies we trust. If the header is shorter than
// that, it falls back to the TCP peer rather than trusting a value we cannot place.
func (a *api) clientIP(r *http.Request) string {
	if a.proxyHops > 0 {
		var parts []string
		for _, line := range r.Header.Values("X-Forwarded-For") {
			for _, p := range strings.Split(line, ",") {
				if p = strings.TrimSpace(p); p != "" {
					parts = append(parts, p)
				}
			}
		}
		if len(parts) >= a.proxyHops {
			if ip := net.ParseIP(parts[len(parts)-a.proxyHops]); ip != nil {
				return ip.String()
			}
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// ipLimiter is a fixed-window counter per IP. It lives in memory, so it is per process and
// resets on restart: enough for one instance, to be replaced by a shared store if the API scales out.
type ipLimiter struct {
	mu     sync.Mutex
	limit  int
	window time.Duration
	now    func() time.Time
	seen   map[string]*window
}

type window struct {
	start time.Time
	n     int
}

func newIPLimiter(limit int, win time.Duration) *ipLimiter {
	return &ipLimiter{limit: limit, window: win, now: time.Now, seen: map[string]*window{}}
}

// allow counts one request; when over the limit it returns the time until the window ends.
func (l *ipLimiter) allow(ip string) (time.Duration, bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	if len(l.seen) >= limiterMaxIPs {
		for k, v := range l.seen {
			if now.Sub(v.start) >= l.window {
				delete(l.seen, k)
			}
		}
	}
	w := l.seen[ip]
	if w == nil || now.Sub(w.start) >= l.window {
		l.seen[ip] = &window{start: now, n: 1}
		return 0, true
	}
	if w.n >= l.limit {
		return l.window - now.Sub(w.start), false
	}
	w.n++
	return 0, true
}
