package api_test

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tbdtechpro/KeroAgile/internal/domain"
)

func TestListProjects_CountsAndNeverNull(t *testing.T) {
	srv, svc, _ := newTestServer(t)
	token := loginTestUser(t, srv, svc)
	f := patchFixture{srv: srv, svc: svc, token: token}

	code, body := f.do(t, http.MethodGet, "/api/projects", "")
	require.Equal(t, http.StatusOK, code)
	assert.JSONEq(t, `[]`, string(body))

	require.NoError(t, svc.CreateProject("TST", "Test", ""))
	_, err := svc.CreateTask("a", "", "TST", domain.TaskCreateOpts{Status: domain.StatusTodo})
	require.NoError(t, err)
	_, err = svc.CreateTask("b", "", "TST", domain.TaskCreateOpts{Status: domain.StatusTodo})
	require.NoError(t, err)
	_, err = svc.CreateTask("c", "", "TST", domain.TaskCreateOpts{Status: domain.StatusDone})
	require.NoError(t, err)

	code, body = f.do(t, http.MethodGet, "/api/projects", "")
	require.Equal(t, http.StatusOK, code)
	var rows []map[string]any
	require.NoError(t, json.Unmarshal(body, &rows))
	require.Len(t, rows, 1)
	assert.Equal(t, "TST", rows[0]["id"])
	assert.Equal(t, "Test", rows[0]["name"])
	assert.Equal(t, map[string]any{"backlog": 0.0, "todo": 2.0, "in_progress": 0.0, "review": 0.0, "done": 1.0}, rows[0]["counts"])
	assert.Equal(t, 2.0, rows[0]["open"])
}

func TestListTasks_NoProjectIs400(t *testing.T) {
	srv, svc, _ := newTestServer(t)
	f := patchFixture{srv: srv, svc: svc, token: loginTestUser(t, srv, svc)}
	code, body := f.do(t, http.MethodGet, "/api/tasks", "")
	assert.Equal(t, http.StatusBadRequest, code)
	assert.JSONEq(t, `{"error":"project_id is required"}`, string(body))
}
