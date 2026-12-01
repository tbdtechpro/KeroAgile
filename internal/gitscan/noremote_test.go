package gitscan_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/tbdtechpro/KeroAgile/internal/domain"
)

// KA-088: a checkout with no remote can have no pull requests, so asking gh
// only produces "no git remotes found" as a warning on every scan.

// countingGH puts a gh on PATH that records each call and fails the way the
// real one does in a repository with no remote.
func countingGH(t *testing.T) string {
	dir := t.TempDir()
	calls := filepath.Join(dir, "calls")
	script := "#!/bin/sh\necho x >> '" + calls + "'\necho 'no git remotes found' >&2\nexit 1\n"
	require.NoError(t, os.WriteFile(filepath.Join(dir, "gh"), []byte(script), 0o755))
	t.Setenv("PATH", dir+":"+os.Getenv("PATH"))
	return calls
}

func ghCalls(t *testing.T, calls string) int {
	b, err := os.ReadFile(calls)
	if os.IsNotExist(err) {
		return 0
	}
	require.NoError(t, err)
	return strings.Count(string(b), "x")
}

func (f *fixture) dropRemotes(t *testing.T) {
	t.Helper()
	f.git(t, "remote", "remove", "origin")
	var err error
	f.proj, err = f.svc.PatchProject("KA", domain.ProjectPatch{RepoRemote: domain.To("")})
	require.NoError(t, err)
	require.Empty(t, f.proj.RepoRemote)
}

func TestScan_NoRemoteSkipsThePRCheckQuietly(t *testing.T) {
	f := newFixture(t)
	f.dropRemotes(t)
	calls := countingGH(t)
	f.commit(t, "fix (KA-001)")

	res := f.run(t)

	assert.Equal(t, 1, res.Commits, "commits are still linked")
	assert.Empty(t, res.Warnings)
	assert.Zero(t, ghCalls(t, calls), "gh is not asked about a repository with no remote")
}

// gh finds pull requests through any remote, not only one named origin.
func TestScan_ARemoteNotNamedOriginStillChecksPRs(t *testing.T) {
	f := newFixture(t)
	f.dropRemotes(t)
	f.git(t, "remote", "add", "upstream", "git@github.com:o/ka.git")
	calls := fakeGH(t, `[]`)

	f.run(t)

	assert.Equal(t, 1, ghCalls(t, calls))
}
