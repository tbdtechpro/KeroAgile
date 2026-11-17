package store_test

import (
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tbdtechpro/KeroAgile/internal/domain"
)

func TestGetDepsForTasks_MatchesPerTicketLookup(t *testing.T) {
	s := testStore(t)
	seedProject(t, s)

	ids := []string{"KA-001", "KA-002", "KA-003", "KA-004"}
	for _, id := range ids {
		st := domain.StatusTodo
		if id == "KA-003" {
			st = domain.StatusDone
		}
		require.NoError(t, s.CreateTask(&domain.Task{
			ID: id, ProjectID: "KA", Title: id, Status: st,
			Priority:  domain.PriorityMedium,
			CreatedAt: time.Now().UTC(), UpdatedAt: time.Now().UTC(),
		}))
	}
	// A (001) is blocked by B (002) and C (003, done); D (004) is blocked by A.
	require.NoError(t, s.AddDep("KA-002", "KA-001"))
	require.NoError(t, s.AddDep("KA-003", "KA-001"))
	require.NoError(t, s.AddDep("KA-001", "KA-004"))

	blockers, blocking, err := s.GetDepsForTasks(ids)
	require.NoError(t, err)
	for _, id := range ids {
		wantBlockers, wantBlocking, err := s.GetTaskDeps(id)
		require.NoError(t, err)
		assert.ElementsMatch(t, wantBlockers, blockers[id], "blockers of %s", id)
		assert.ElementsMatch(t, wantBlocking, blocking[id], "blocking of %s", id)
	}
	assert.Equal(t, []string{"KA-002"}, blockers["KA-001"], "done blocker excluded")
	assert.Equal(t, []string{"KA-001"}, blocking["KA-002"])

	empty1, empty2, err := s.GetDepsForTasks(nil)
	require.NoError(t, err)
	assert.Empty(t, empty1)
	assert.Empty(t, empty2)
}

func TestGetDepsForTasks_MoreIDsThanOneChunk(t *testing.T) {
	s := testStore(t)
	seedProject(t, s)
	const n = 1200
	ids := make([]string, n)
	for i := range ids {
		ids[i] = fmt.Sprintf("KA-%04d", i+1)
		require.NoError(t, s.CreateTask(&domain.Task{
			ID: ids[i], ProjectID: "KA", Title: ids[i], Status: domain.StatusTodo,
			Priority:  domain.PriorityMedium,
			CreatedAt: time.Now().UTC(), UpdatedAt: time.Now().UTC(),
		}))
	}
	require.NoError(t, s.AddDep(ids[0], ids[n-1]))

	blockers, blocking, err := s.GetDepsForTasks(ids)
	require.NoError(t, err)
	assert.Equal(t, []string{ids[0]}, blockers[ids[n-1]])
	assert.Equal(t, []string{ids[n-1]}, blocking[ids[0]])
}
