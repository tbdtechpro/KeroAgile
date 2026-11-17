package api_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"github.com/tbdtechpro/KeroAgile/internal/api"
	"github.com/tbdtechpro/KeroAgile/internal/artifacts"
	"github.com/tbdtechpro/KeroAgile/internal/domain"
	"github.com/tbdtechpro/KeroAgile/internal/store"
	"github.com/tbdtechpro/KeroAgile/internal/syncsrv"
)

var (
	reTimestamp = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$`)
	reSHA256    = regexp.MustCompile(`^[0-9a-f]{64}$`)
)

// normalise replaces values that change from run to run: timestamps, content
// hashes, tokens and the temporary folder a file came from.
func normalise(v any, key string) any {
	switch x := v.(type) {
	case map[string]any:
		for k, e := range x {
			x[k] = normalise(e, k)
		}
		return x
	case []any:
		for i, e := range x {
			x[i] = normalise(e, key)
		}
		return x
	case string:
		switch {
		case reTimestamp.MatchString(x):
			return "2026-01-01T00:00:00Z"
		case reSHA256.MatchString(x):
			return "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
		case key == "source_path":
			return "/work/" + filepath.Base(x)
		case key == "token":
			return "<token>"
		}
	}
	return v
}

// TestContractFixtures records what the real handlers send for a demo board
// and compares it with the files the web client's tests decode, so the two
// cannot drift apart unnoticed. UPDATE_FIXTURES=1 rewrites the files.
func TestContractFixtures(t *testing.T) {
	db, err := store.Open(":memory:")
	require.NoError(t, err)
	t.Cleanup(func() { db.Close() })
	st := store.New(db)
	svc := domain.NewService(st)
	srv := api.New(svc, st, st, "test-secret", syncsrv.ModeStandalone, nil)
	k := artifacts.New(svc, st, artifacts.Settings{Dir: t.TempDir(), LocalMax: 1 << 30, MaxFile: 1 << 30,
		KeepUnreferenced: time.Hour, DefaultPolicy: domain.PolicyLocal,
		DiskFree: func(string) (uint64, error) { return 1 << 40, nil }})
	srv.SetFiles(k)

	_, err = svc.CreateUser("demo", "Demo User", false)
	require.NoError(t, err)
	_, err = svc.CreateUser("claude", "Claude", true)
	require.NoError(t, err)
	hash, err := api.HashPassword("demo-pw")
	require.NoError(t, err)
	require.NoError(t, svc.SetUserPasswordHash("demo", hash))
	require.NoError(t, svc.CreateProject("DM", "Demo", ""))
	sp, err := svc.CreateSprint("Sprint 1", "DM", nil, nil)
	require.NoError(t, err)
	mk := func(title string, o domain.TaskCreateOpts) {
		_, err := svc.CreateTask(title, "", "DM", o)
		require.NoError(t, err)
	}
	mk("Design the login page", domain.TaskCreateOpts{Status: domain.StatusDone, Priority: domain.PriorityHigh, AssigneeID: "demo", SprintID: &sp.ID})
	mk("Build the login form", domain.TaskCreateOpts{Status: domain.StatusInProgress, Priority: domain.PriorityMedium, AssigneeID: "claude", Labels: []string{"web"}, SprintID: &sp.ID})
	mk("Write the user guide", domain.TaskCreateOpts{Status: domain.StatusTodo, Priority: domain.PriorityLow})
	mk("Plan the next release", domain.TaskCreateOpts{Status: domain.StatusBacklog, Priority: domain.PriorityCritical})
	mk("Review the form", domain.TaskCreateOpts{Status: domain.StatusReview, Priority: domain.PriorityMedium})
	require.NoError(t, svc.AddDep("DM-001", "DM-002"))
	require.NoError(t, svc.AddDep("DM-003", "DM-002"))
	_, err = svc.AddNote("DM-002", "claude", "Started on the form.")
	require.NoError(t, err)
	_, _, err = svc.AddLink("DM-002", domain.Link{Kind: domain.LinkCommit, Ref: "abc1234def", Title: "Add the form", Source: "manual"})
	require.NoError(t, err)
	work := t.TempDir()
	file := filepath.Join(work, "form-notes.txt")
	require.NoError(t, os.WriteFile(file, []byte("form notes"), 0o644))
	_, err = k.Attach("DM-002", file, "document", "How the form looks", "claude")
	require.NoError(t, err)

	call := func(method, path, token, body string) (int, []byte) {
		req := httptest.NewRequest(method, path, bytes.NewBufferString(body))
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		srv.ServeHTTP(w, req)
		return w.Code, w.Body.Bytes()
	}

	code, body := call(http.MethodPost, "/api/auth/login", "", `{"user_id":"demo","password":"demo-pw"}`)
	require.Equal(t, http.StatusOK, code)
	var lr map[string]string
	require.NoError(t, json.Unmarshal(body, &lr))
	token := lr["token"]

	got := map[string][]byte{}
	record := func(name, method, path, reqBody string, want int) {
		code, body := call(method, path, token, reqBody)
		require.Equal(t, want, code, name+": "+string(body))
		got[name] = body
	}
	record("projects", http.MethodGet, "/api/projects", "", 200)
	record("tasks", http.MethodGet, "/api/tasks?project_id=DM", "", 200)
	record("task", http.MethodGet, "/api/tasks/DM-002", "", 200)
	record("sprints", http.MethodGet, "/api/sprints?project_id=DM", "", 200)

	code, body = call(http.MethodPost, "/api/sync/secondaries", token, `{"id":"office-node","display_name":"Office Node"}`)
	require.Equal(t, http.StatusCreated, code, string(body))
	record("grants-put", http.MethodPut, "/api/sync/grants/office-node/DM", "", http.StatusNoContent)
	delete(got, "grants-put")
	record("grants", http.MethodGet, "/api/sync/secondaries/office-node/grants", "", 200)

	// A stale expected_updated_at: change the ticket, then patch with the old stamp.
	var before struct {
		UpdatedAt string `json:"updated_at"`
	}
	require.NoError(t, json.Unmarshal(got["task"], &before))
	record("patch-ok", http.MethodPatch, "/api/tasks/DM-003", `{"title":"Write the user guide now"}`, 200)
	delete(got, "patch-ok")
	_, err = svc.PatchTask("DM-002", domain.TaskPatch{Title: domain.To("Build the sign-in form")})
	require.NoError(t, err)
	record("patch-conflict", http.MethodPatch, "/api/tasks/DM-002", `{"title":"Stale edit","expected_updated_at":"`+before.UpdatedAt+`"}`, http.StatusConflict)

	code, body = call(http.MethodPost, "/api/auth/login", "", `{"user_id":"demo","password":"wrong"}`)
	require.Equal(t, http.StatusUnauthorized, code)
	got["login-failed"] = body

	dir := filepath.Join("..", "..", "web", "src", "api", "fixtures")
	update := os.Getenv("UPDATE_FIXTURES") != ""
	if update {
		require.NoError(t, os.MkdirAll(dir, 0o755))
	}
	for name, raw := range got {
		var v any
		require.NoError(t, json.Unmarshal(raw, &v), name)
		out, err := json.MarshalIndent(normalise(v, ""), "", "  ")
		require.NoError(t, err)
		out = append(out, '\n')
		path := filepath.Join(dir, name+".json")
		if update {
			require.NoError(t, os.WriteFile(path, out, 0o644))
			continue
		}
		want, err := os.ReadFile(path)
		require.NoError(t, err, "fixtures are out of date: run UPDATE_FIXTURES=1 go test ./internal/api -run TestContractFixtures")
		require.Equal(t, string(want), string(out), name+".json: fixtures are out of date: run UPDATE_FIXTURES=1 go test ./internal/api -run TestContractFixtures")
	}
}
