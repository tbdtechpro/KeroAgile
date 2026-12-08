package domain_test

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tbdtechpro/KeroAgile/internal/domain"
)

func batchFixture(t *testing.T) (*domain.Service, *mockStore) {
	t.Helper()
	m := newMock()
	svc := domain.NewService(m)
	require.NoError(t, svc.CreateProject("KA", "Test", ""))
	for _, title := range []string{"a", "b", "c"} {
		_, err := svc.CreateTask(title, "", "KA", domain.TaskCreateOpts{})
		require.NoError(t, err)
	}
	require.NoError(t, svc.AddDep("KA-002", "KA-001"))
	require.NoError(t, svc.AddDep("KA-001", "KA-003"))
	m.depCalls, m.batchCalls = 0, 0
	return svc, m
}

func TestListTasks_UsesOneBatchedLookup(t *testing.T) {
	svc, m := batchFixture(t)

	tasks, err := svc.ListTasks("KA", domain.TaskFilters{})
	require.NoError(t, err)
	require.Len(t, tasks, 3)

	assert.Equal(t, 1, m.batchCalls)
	assert.Equal(t, 0, m.depCalls)
	for _, task := range tasks {
		wantBlockers, wantBlocking, _ := m.GetTaskDeps(task.ID)
		assert.Equal(t, wantBlockers, task.Blockers, task.ID)
		assert.Equal(t, wantBlocking, task.Blocking, task.ID)
	}
}

func TestFindTasks_UsesOneBatchedLookup(t *testing.T) {
	svc, m := batchFixture(t)

	tasks, total, err := svc.FindTasks(domain.TaskQuery{ProjectID: "KA"})
	require.NoError(t, err)
	require.Len(t, tasks, 3)
	assert.Equal(t, 3, total)

	assert.Equal(t, 1, m.batchCalls)
	assert.Equal(t, 0, m.depCalls)
	for _, task := range tasks {
		wantBlockers, wantBlocking, _ := m.GetTaskDeps(task.ID)
		assert.Equal(t, wantBlockers, task.Blockers, task.ID)
		assert.Equal(t, wantBlocking, task.Blocking, task.ID)
	}
}
