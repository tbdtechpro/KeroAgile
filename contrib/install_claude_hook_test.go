package contrib_test

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// The installer is run against a throwaway HOME, with stand-in KeroAgile and
// claude programs first on PATH, so no real settings file is touched.

const standInKeroAgile = `#!/bin/sh
case "$*" in
  "hook stop --help") exit 0 ;;
  "hook stop") cat > "$HOME/hook-stdin.json"; exit 0 ;;
  "--json project which --dir "*) echo '{"id":"KA","name":"KeroAgile"}' ;;
  "--json artifacts status") cat "$HOME/status.json" 2>/dev/null || echo '{}' ;;
  *) echo "unknown command: $*" >&2; exit 1 ;;
esac
`

// An old KeroAgile has no hook command.
const oldKeroAgile = `#!/bin/sh
echo 'Error: unknown command "hook" for "KeroAgile"' >&2
exit 1
`

type hookEnv struct {
	t    *testing.T
	home string
	bin  string
}

func newHookEnv(t *testing.T) hookEnv {
	t.Helper()
	e := hookEnv{t: t, home: t.TempDir(), bin: t.TempDir()}
	e.program("KeroAgile", standInKeroAgile)
	e.claudeVersion("2.1.326")
	return e
}

func (e hookEnv) program(name, body string) {
	e.t.Helper()
	require.NoError(e.t, os.WriteFile(filepath.Join(e.bin, name), []byte(body), 0o755))
}

func (e hookEnv) claudeVersion(v string) {
	e.program("claude", "#!/bin/sh\necho '"+v+" (Claude Code)'\n")
}

func (e hookEnv) settingsPath() string { return filepath.Join(e.home, ".claude", "settings.json") }

func (e hookEnv) writeSettings(s string) {
	e.t.Helper()
	require.NoError(e.t, os.MkdirAll(filepath.Dir(e.settingsPath()), 0o755))
	require.NoError(e.t, os.WriteFile(e.settingsPath(), []byte(s), 0o600))
}

func (e hookEnv) rawSettings() string {
	e.t.Helper()
	b, err := os.ReadFile(e.settingsPath())
	require.NoError(e.t, err)
	return string(b)
}

func (e hookEnv) settings() map[string]any {
	e.t.Helper()
	var m map[string]any
	require.NoError(e.t, json.Unmarshal([]byte(e.rawSettings()), &m))
	return m
}

func (e hookEnv) run(args ...string) (string, error) {
	cmd := exec.Command("bash", append([]string{"install-claude-hook.sh"}, args...)...)
	cmd.Env = []string{"HOME=" + e.home, "PATH=" + e.bin + ":" + os.Getenv("PATH")}
	out, err := cmd.CombinedOutput()
	return string(out), err
}

func (e hookEnv) mustRun(args ...string) string {
	e.t.Helper()
	out, err := e.run(args...)
	require.NoError(e.t, err, out)
	return out
}

func (e hookEnv) backups() []string {
	e.t.Helper()
	m, err := filepath.Glob(e.settingsPath() + ".bak-*")
	require.NoError(e.t, err)
	return m
}

// stopCommands lists the command of every Stop hook in the settings.
func stopCommands(t *testing.T, s map[string]any) []string {
	t.Helper()
	var cmds []string
	hooks, _ := s["hooks"].(map[string]any)
	groups, _ := hooks["Stop"].([]any)
	for _, g := range groups {
		inner, _ := g.(map[string]any)["hooks"].([]any)
		for _, h := range inner {
			cmds = append(cmds, h.(map[string]any)["command"].(string))
		}
	}
	return cmds
}

func TestInstallCreatesSettingsWithTheStopHook(t *testing.T) {
	e := newHookEnv(t)

	e.mustRun("install")

	s := e.settings()
	require.Equal(t, []string{filepath.Join(e.bin, "KeroAgile") + " hook stop"}, stopCommands(t, s),
		"the hook names the binary by its full path, not whatever PATH a hook gets")
	h := s["hooks"].(map[string]any)["Stop"].([]any)[0].(map[string]any)["hooks"].([]any)[0].(map[string]any)
	assert.Equal(t, "command", h["type"])
	assert.EqualValues(t, 60, h["timeout"])
}

func TestInstallKeepsEverythingElse(t *testing.T) {
	e := newHookEnv(t)
	e.writeSettings(`{
  "model": "opus",
  "permissions": {"allow": ["Bash(ls:*)"]},
  "hooks": {
    "Stop": [{"hooks": [{"type": "command", "command": "notify-send done"}]}],
    "PreToolUse": [{"matcher": "Bash", "hooks": [{"type": "command", "command": "audit"}]}]
  }
}`)

	e.mustRun("install")

	s := e.settings()
	assert.Equal(t, "opus", s["model"])
	assert.Equal(t, map[string]any{"allow": []any{"Bash(ls:*)"}}, s["permissions"])
	assert.Equal(t, []string{"notify-send done", filepath.Join(e.bin, "KeroAgile") + " hook stop"}, stopCommands(t, s))
	assert.Contains(t, s["hooks"].(map[string]any), "PreToolUse")
}

func TestInstallTwiceAddsOneHook(t *testing.T) {
	e := newHookEnv(t)
	e.writeSettings(`{"model": "opus"}`)
	e.mustRun("install")
	before := e.rawSettings()

	out := e.mustRun("install")

	assert.Contains(t, out, "already installed")
	assert.Equal(t, before, e.rawSettings())
	assert.Len(t, e.backups(), 1, "an unchanged file is not backed up again")
}

func TestInstallBacksUpTheOldFileAndKeepsItsMode(t *testing.T) {
	e := newHookEnv(t)
	original := `{"model": "opus"}`
	e.writeSettings(original)
	require.NoError(t, os.Chmod(e.settingsPath(), 0o640))

	e.mustRun("install")

	b := e.backups()
	require.Len(t, b, 1)
	saved, err := os.ReadFile(b[0])
	require.NoError(t, err)
	assert.Equal(t, original, string(saved))
	info, err := os.Stat(e.settingsPath())
	require.NoError(t, err)
	assert.Equal(t, os.FileMode(0o640), info.Mode().Perm())
}

func TestDryRunChangesNothing(t *testing.T) {
	e := newHookEnv(t)
	e.writeSettings(`{"model": "opus"}`)

	out := e.mustRun("install", "--dry-run")

	assert.Contains(t, out, "hook stop", "the dry run shows the change")
	assert.Equal(t, `{"model": "opus"}`, e.rawSettings())
	assert.Empty(t, e.backups())
}

func TestUninstallRemovesOnlyTheKeroAgileHook(t *testing.T) {
	e := newHookEnv(t)
	e.writeSettings(`{"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "notify-send done"}]}]}}`)
	e.mustRun("install")

	e.mustRun("uninstall")

	assert.Equal(t, []string{"notify-send done"}, stopCommands(t, e.settings()))
}

func TestUninstallLeavesNoEmptyStopList(t *testing.T) {
	e := newHookEnv(t)
	e.writeSettings(`{"model": "opus"}`)
	e.mustRun("install")

	e.mustRun("uninstall")

	hooks, _ := e.settings()["hooks"].(map[string]any)
	assert.NotContains(t, hooks, "Stop")
	assert.Equal(t, "opus", e.settings()["model"])
}

func TestUninstallLeavesEntriesItDoesNotUnderstandAlone(t *testing.T) {
	e := newHookEnv(t)
	e.writeSettings(`{"hooks": {"Stop": [{"matcher": "odd"}, {"hooks": [{"type": "prompt", "prompt": "check"}]}]}}`)
	e.mustRun("install")

	e.mustRun("uninstall")

	stop := e.settings()["hooks"].(map[string]any)["Stop"].([]any)
	assert.Equal(t, []any{
		map[string]any{"matcher": "odd"},
		map[string]any{"hooks": []any{map[string]any{"type": "prompt", "prompt": "check"}}},
	}, stop)
}

func TestUninstallFindsAHookAddedByHand(t *testing.T) {
	e := newHookEnv(t)
	e.writeSettings(`{"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "KeroAgile hook stop", "timeout": 60}]}]}}`)

	out := e.mustRun("status")
	assert.Contains(t, out, "installed")
	assert.NotContains(t, out, "not installed")

	e.mustRun("uninstall")
	assert.Empty(t, stopCommands(t, e.settings()))
}

func TestStatusSaysWhetherTheHookIsInstalled(t *testing.T) {
	e := newHookEnv(t)

	assert.Contains(t, e.mustRun("status"), "not installed")
	e.mustRun("install")
	assert.NotContains(t, e.mustRun("status"), "not installed")
}

func TestABrokenSettingsFileIsLeftAlone(t *testing.T) {
	e := newHookEnv(t)
	e.writeSettings(`{"model": "opus",`)

	out, err := e.run("install")

	require.Error(t, err)
	assert.Contains(t, out, "not valid JSON")
	assert.Equal(t, `{"model": "opus",`, e.rawSettings())
	assert.Empty(t, e.backups())
}

func TestAnOldClaudeCodeIsRefused(t *testing.T) {
	e := newHookEnv(t)
	e.claudeVersion("2.1.200")

	out, err := e.run("install")

	require.Error(t, err)
	assert.Contains(t, out, "2.1.257")
	assert.NoFileExists(t, e.settingsPath())
}

func TestAKeroAgileWithoutTheHookIsRefused(t *testing.T) {
	e := newHookEnv(t)
	e.program("KeroAgile", oldKeroAgile)

	out, err := e.run("install")

	require.Error(t, err)
	assert.Contains(t, out, "hook stop")
	assert.NoFileExists(t, e.settingsPath())
}

func TestTestRunsTheHookOnceForAFolder(t *testing.T) {
	e := newHookEnv(t)
	dir := t.TempDir()

	out := e.mustRun("test", dir)

	assert.Contains(t, out, "KA", "it says which board the folder belongs to")
	b, err := os.ReadFile(filepath.Join(e.home, "hook-stdin.json"))
	require.NoError(t, err, "the hook ran")
	var in map[string]string
	require.NoError(t, json.Unmarshal(b, &in))
	assert.Equal(t, dir, in["cwd"])
	assert.NotEmpty(t, in["session_id"])
	assert.DirExists(t, filepath.Dir(in["scratchpad_dir"]), "the scratch folder is a real, empty folder")
	assert.NoDirExists(t, in["scratchpad_dir"], "and it is removed afterwards")
}

func TestTestReportsTheHooksLastError(t *testing.T) {
	e := newHookEnv(t)
	require.NoError(t, os.WriteFile(filepath.Join(e.home, "status.json"),
		[]byte(`{"last_hook_error":"2026-11-17T00:00:00Z: [git] scan failed"}`), 0o600))

	out, err := e.run("test", t.TempDir())

	require.Error(t, err)
	assert.Contains(t, out, "scan failed")
}

func TestUnknownModeShowsUsage(t *testing.T) {
	e := newHookEnv(t)

	out, err := e.run("frobnicate")

	require.Error(t, err)
	assert.True(t, strings.Contains(out, "usage") || strings.Contains(out, "Usage"), out)
}
