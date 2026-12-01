package mcp_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tbdtechpro/KeroAgile/internal/domain"
	"github.com/tbdtechpro/KeroAgile/internal/mcp"
)

// KA-087: screenshots, recordings and audio captured while testing are what
// the owner most often wants kept, and agents tend to treat them as scratch.

func attachNamed(t *testing.T, env mcp.Env, work, name string) any {
	t.Helper()
	p := filepath.Join(work, name)
	require.NoError(t, os.WriteFile(p, []byte(name), 0o644))
	return callEnv(t, env, "attach_file", map[string]any{"task_id": "TST-001", "path": p})["id"]
}

func kept(t *testing.T, env mcp.Env) int {
	t.Helper()
	list, err := env.Svc.ListArtifacts(domain.ArtifactQuery{TaskID: "TST-001"})
	require.NoError(t, err)
	return len(list)
}

func TestDiscard_RefusesMediaUnlessTheUserAsked(t *testing.T) {
	for _, name := range []string{"shot.png", "take.wav", "demo.mp4"} {
		t.Run(name, func(t *testing.T) {
			env, work := filesEnv(t)
			id := attachNamed(t, env, work, name)

			_, err := mcp.CallToolEnv(env, "discard_artifact", map[string]any{"artifact_id": id})

			require.Error(t, err)
			assert.Contains(t, err.Error(), name)
			assert.Contains(t, err.Error(), "user_confirmed")
			assert.Equal(t, 1, kept(t, env))
		})
	}
}

func TestDiscard_MediaGoesWhenTheUserAsked(t *testing.T) {
	env, work := filesEnv(t)
	id := attachNamed(t, env, work, "shot.png")

	callEnv(t, env, "discard_artifact", map[string]any{"artifact_id": id, "user_confirmed": true})

	assert.Equal(t, 0, kept(t, env))
}

// One image in a bulk discard stops the whole call, so nothing is half done.
func TestDiscard_AMixedListDiscardsNothing(t *testing.T) {
	env, work := filesEnv(t)
	ids := []any{attachNamed(t, env, work, "a.log"), attachNamed(t, env, work, "b.png"), attachNamed(t, env, work, "c.log")}

	_, err := mcp.CallToolEnv(env, "discard_artifact", map[string]any{"artifact_ids": ids})

	require.Error(t, err)
	assert.Contains(t, err.Error(), "b.png")
	assert.NotContains(t, err.Error(), "a.log")
	assert.Equal(t, 3, kept(t, env))
}

func TestDiscard_OtherFilesNeedNoConfirmation(t *testing.T) {
	env, work := filesEnv(t)
	id := attachNamed(t, env, work, "build.log")

	callEnv(t, env, "discard_artifact", map[string]any{"artifact_id": id})

	assert.Equal(t, 0, kept(t, env))
}

func TestInstructions_SayMediaIsKept(t *testing.T) {
	in := mcp.ServerInstructions()

	for _, want := range []string{"screenshot", "audio", "video", "user_confirmed"} {
		assert.Contains(t, strings.ToLower(in), want)
	}
	// Clients may cut long server instructions; all of it must arrive.
	assert.LessOrEqual(t, len(in), 2048)
}
