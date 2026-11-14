package httpx

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"bpmnaistudio/api/internal/store"
)

// MaxBodyBytes caps a diagram request body (docs/CLOUD-ARCHITECTURE.md section 2).
const MaxBodyBytes = 1 << 20

const maxNameRunes = 200

var clientIDRe = regexp.MustCompile(`^[A-Za-z0-9._-]{1,128}$`)

// Diagrams is the diagram and account storage used by the handlers (implemented by store.Store).
type Diagrams interface {
	ListDiagrams(ctx context.Context, userID string, since *int64) ([]store.Diagram, error)
	GetDiagram(ctx context.Context, userID, clientID string) (store.Diagram, error)
	SaveDiagram(ctx context.Context, userID, clientID string, baseRev int, in store.DiagramInput) (store.SaveResult, error)
	DeleteDiagram(ctx context.Context, userID, clientID string) error
	DeleteUser(ctx context.Context, userID string) error
}

func currentUser(r *http.Request) store.User { return r.Context().Value(userKey).(store.User) }

func errBody(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

// clientID reads and validates the path parameter; it writes the 400 itself.
func clientID(w http.ResponseWriter, r *http.Request) (string, bool) {
	id := r.PathValue("clientId")
	if !clientIDRe.MatchString(id) {
		errBody(w, http.StatusBadRequest, "invalid client id")
		return "", false
	}
	return id, true
}

func setETag(w http.ResponseWriter, rev int) { w.Header().Set("ETag", `"`+strconv.Itoa(rev)+`"`) }

func (a *api) deleteMe(w http.ResponseWriter, r *http.Request) {
	if err := a.diagrams.DeleteUser(r.Context(), currentUser(r).ID); err != nil {
		internalError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *api) listDiagrams(w http.ResponseWriter, r *http.Request) {
	var since *int64
	if raw := r.URL.Query().Get("since"); raw != "" {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n < 0 {
			errBody(w, http.StatusBadRequest, "since must be a non-negative integer cursor")
			return
		}
		since = &n
	}
	list, err := a.diagrams.ListDiagrams(r.Context(), currentUser(r).ID, since)
	if err != nil {
		internalError(w, r, err)
		return
	}
	// The cursor is the highest seq returned (the list is ordered by seq); with no change the
	// caller's own cursor stays, and a first empty pull starts at 0.
	var cursor int64
	if since != nil {
		cursor = *since
	}
	if n := len(list); n > 0 {
		cursor = list[n-1].Seq
	}
	writeJSON(w, http.StatusOK, map[string]any{"diagrams": list, "cursor": strconv.FormatInt(cursor, 10)})
}

func (a *api) getDiagram(w http.ResponseWriter, r *http.Request) {
	id, ok := clientID(w, r)
	if !ok {
		return
	}
	d, err := a.diagrams.GetDiagram(r.Context(), currentUser(r).ID, id)
	if errors.Is(err, store.ErrNotFound) {
		errBody(w, http.StatusNotFound, "not found")
		return
	}
	if err != nil {
		internalError(w, r, err)
		return
	}
	setETag(w, d.Rev)
	writeJSON(w, http.StatusOK, d)
}

// parseIfMatch accepts 3 or "3"; 0 means "create".
func parseIfMatch(h string) (int, bool) {
	n, err := strconv.Atoi(strings.Trim(strings.TrimSpace(h), `"`))
	return n, err == nil && n >= 0
}

func (a *api) putDiagram(w http.ResponseWriter, r *http.Request) {
	id, ok := clientID(w, r)
	if !ok {
		return
	}
	hdr := r.Header.Get("If-Match")
	if hdr == "" {
		errBody(w, http.StatusPreconditionRequired, "If-Match is required (0 creates)")
		return
	}
	baseRev, ok := parseIfMatch(hdr)
	if !ok {
		errBody(w, http.StatusBadRequest, "If-Match must be a revision number")
		return
	}
	var body struct {
		Name          string          `json:"name"`
		SchemaVersion int             `json:"schema_version"`
		Doc           json.RawMessage `json:"doc"`
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, MaxBodyBytes))
	if err := dec.Decode(&body); err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			errBody(w, http.StatusRequestEntityTooLarge, "diagram is larger than 1 MB")
			return
		}
		errBody(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if len(body.Doc) == 0 || body.Doc[0] != '{' {
		errBody(w, http.StatusBadRequest, "doc must be a JSON object")
		return
	}
	if utf8.RuneCountInString(body.Name) > maxNameRunes {
		errBody(w, http.StatusBadRequest, "name is longer than 200 characters")
		return
	}
	if body.SchemaVersion < 1 {
		body.SchemaVersion = 1
	}
	res, err := a.diagrams.SaveDiagram(r.Context(), currentUser(r).ID, id, baseRev,
		store.DiagramInput{Name: body.Name, SchemaVersion: body.SchemaVersion, Doc: body.Doc})
	switch {
	case errors.Is(err, store.ErrNotFound):
		errBody(w, http.StatusNotFound, "not found")
	case errors.Is(err, store.ErrLimit):
		errBody(w, http.StatusForbidden, "diagram limit reached (200 per account)")
	case err != nil:
		internalError(w, r, err)
	case res.Conflict:
		setETag(w, res.Diagram.Rev)
		writeJSON(w, http.StatusConflict, map[string]any{"error": "conflict", "diagram": res.Diagram})
	default:
		setETag(w, res.Diagram.Rev)
		d := res.Diagram
		d.Doc = nil
		writeJSON(w, http.StatusOK, d)
	}
}

func (a *api) deleteDiagram(w http.ResponseWriter, r *http.Request) {
	id, ok := clientID(w, r)
	if !ok {
		return
	}
	err := a.diagrams.DeleteDiagram(r.Context(), currentUser(r).ID, id)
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
