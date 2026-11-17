// Package httpx is the JSON HTTP layer of the API.
package httpx

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"bpmnaistudio/api/internal/auth"
	"bpmnaistudio/api/internal/store"
)

type ctxKey int

const (
	requestIDKey ctxKey = iota
	userKey
)

// Config holds the HTTP settings read from the environment.
type Config struct {
	// CORSOrigin is the single allowed origin; empty disables CORS headers.
	CORSOrigin string
	// TrustedProxyHops is the number of trusted reverse proxies in front of the API (0 = none); see api.clientIP.
	TrustedProxyHops int
	// AI serves the managed-AI routes; nil leaves them unregistered.
	AI AIHandler
}

// AIHandler is the managed-AI proxy (implemented by ai.Handler).
type AIHandler interface {
	Chat(w http.ResponseWriter, r *http.Request, userID, reqID string)
	Quota(w http.ResponseWriter, r *http.Request, userID string)
}

// TokenVerifier validates a bearer token (implemented by auth.Verifier).
type TokenVerifier interface {
	Verify(ctx context.Context, token string) (auth.Claims, error)
}

// Users creates or loads the local user for a verified token (implemented by store.Store).
type Users interface {
	UpsertUser(ctx context.Context, sub, email string) (store.User, error)
}

// Backend is everything the handlers need from the store.
type Backend interface {
	Users
	Diagrams
	Shares
}

type api struct {
	verifier TokenVerifier
	users    Users
	diagrams Diagrams
	shares   Shares
	limiter  *ipLimiter
	// proxyHops is how many trusted reverse proxies append to X-Forwarded-For; 0 ignores the header.
	proxyHops int
}

// NewHandler builds the router with request id, access log and CORS middleware.
func NewHandler(v TokenVerifier, b Backend, cfg Config) http.Handler {
	a := &api{verifier: v, users: b, diagrams: b, shares: b, limiter: newIPLimiter(publicLimit, publicWindow), proxyHops: cfg.TrustedProxyHops}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/healthz", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	mux.Handle("GET /v1/me", a.requireUser(http.HandlerFunc(a.me)))
	mux.Handle("DELETE /v1/me", a.requireUser(http.HandlerFunc(a.deleteMe)))
	mux.Handle("GET /v1/diagrams", a.requireUser(http.HandlerFunc(a.listDiagrams)))
	mux.Handle("GET /v1/diagrams/{clientId}", a.requireUser(http.HandlerFunc(a.getDiagram)))
	mux.Handle("PUT /v1/diagrams/{clientId}", a.requireUser(http.HandlerFunc(a.putDiagram)))
	mux.Handle("DELETE /v1/diagrams/{clientId}", a.requireUser(http.HandlerFunc(a.deleteDiagram)))
	mux.Handle("POST /v1/diagrams/{clientId}/shares", a.requireUser(http.HandlerFunc(a.createShare)))
	mux.Handle("DELETE /v1/shares/{id}", a.requireUser(http.HandlerFunc(a.revokeShare)))
	mux.HandleFunc("GET /v1/shares/{token}", a.getShared) // public, read only
	if cfg.AI != nil {
		mux.Handle("POST /v1/ai/chat/completions", a.requireUser(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			cfg.AI.Chat(w, r, r.Context().Value(userKey).(store.User).ID, reqID(r))
		})))
		mux.Handle("GET /v1/ai/quota", a.requireUser(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			cfg.AI.Quota(w, r, r.Context().Value(userKey).(store.User).ID)
		})))
	}
	return requestID(cors(cfg.CORSOrigin, mux))
}

func requestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var b [8]byte
		_, _ = rand.Read(b[:])
		id := hex.EncodeToString(b[:])
		w.Header().Set("X-Request-Id", id)
		ctx := context.WithValue(r.Context(), requestIDKey, id)
		sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
		start := time.Now()
		next.ServeHTTP(sw, r.WithContext(ctx))
		slog.Info("request", "id", id, "method", r.Method, "path", r.URL.Path, "status", sw.status, "ms", time.Since(start).Milliseconds())
	})
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) WriteHeader(code int) {
	w.status = code
	w.ResponseWriter.WriteHeader(code)
}

// Unwrap lets http.ResponseController reach Flush and SetWriteDeadline of the real writer (AI streams).
func (w *statusWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

func cors(origin string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if origin != "" {
			h := w.Header()
			h.Set("Access-Control-Allow-Origin", origin)
			h.Add("Vary", "Origin")
			h.Set("Access-Control-Expose-Headers", "ETag")
			if r.Method == http.MethodOptions {
				h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
				h.Set("Access-Control-Allow-Headers", "Authorization, Content-Type, If-Match, X-Studio-Message")
				h.Set("Access-Control-Max-Age", "600")
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

// requireUser verifies the bearer token and puts the local user in the context.
func (a *api) requireUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token, ok := bearer(r)
		if !ok {
			unauthorized(w)
			return
		}
		claims, err := a.verifier.Verify(r.Context(), token)
		if err != nil {
			if errors.Is(err, auth.ErrUnauthorized) {
				unauthorized(w)
				return
			}
			// Not a bad token: the JWKS could not be fetched.
			slog.Error("token verification unavailable", "id", reqID(r), "err", err)
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "auth unavailable"})
			return
		}
		u, err := a.users.UpsertUser(r.Context(), claims.Sub, claims.Email)
		if err != nil {
			internalError(w, r, err)
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), userKey, u)))
	})
}

func bearer(r *http.Request) (string, bool) {
	scheme, token, ok := strings.Cut(r.Header.Get("Authorization"), " ")
	token = strings.TrimSpace(token)
	if !ok || !strings.EqualFold(scheme, "Bearer") || token == "" {
		return "", false
	}
	return token, true
}

func unauthorized(w http.ResponseWriter) {
	w.Header().Set("WWW-Authenticate", `Bearer realm="bpmn-ai-studio"`)
	writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
}

func reqID(r *http.Request) string {
	id, _ := r.Context().Value(requestIDKey).(string)
	return id
}

func internalError(w http.ResponseWriter, r *http.Request, err error) {
	slog.Error("internal error", "id", reqID(r), "err", err)
	writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal error"})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func (a *api) me(w http.ResponseWriter, r *http.Request) {
	u := r.Context().Value(userKey).(store.User)
	writeJSON(w, http.StatusOK, map[string]any{
		"id":         u.ID,
		"email":      u.Email,
		"created_at": u.CreatedAt,
	})
}
