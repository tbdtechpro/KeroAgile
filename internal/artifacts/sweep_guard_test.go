package artifacts_test

import (
	"fmt"
	"path/filepath"
	"sort"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// KA-086: a scratch folder can hold copies of databases, config files with
// secrets in them, and whole source trees. The sweep keeps none of those,
// but never lets that cost a screenshot, recording or audio capture.

// Real file headers: media is recognised by its contents, not its name.
const (
	pngData  = "\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x10"
	wavData  = "RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00"
	webmData = "\x1a\x45\xdf\xa3\x9f\x42\x86\x81\x01"
	mp4Data  = "\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00"
)

func names(t *testing.T, f *fixture) []string {
	t.Helper()
	var out []string
	for _, a := range f.unfiled(t) {
		out = append(out, a.Name)
	}
	sort.Strings(out)
	return out
}

func TestSweep_SkipsDatabases(t *testing.T) {
	f := newFixture(t, nil)
	dir := scratch(t, map[string]string{
		"notes.txt":             "kept",
		"copy/keroagile.db":     "SQLite format 3\x00rest",
		"copy/keroagile.db-wal": "wal",
		"copy/keroagile.db-shm": "shm",
		"cache.sqlite3":         "SQLite format 3\x00rest",
		"old.sqlite":            "x",
		"tx-journal":            "x",
		"board.dat":             "SQLite format 3\x00a database under another name",
	})

	res := f.sweep(t, dir)

	assert.Equal(t, []string{"notes.txt"}, names(t, f))
	assert.Equal(t, 7, res.Reasons["database"])
}

func TestSweep_SkipsAnyDotEnvFile(t *testing.T) {
	f := newFixture(t, nil)
	dir := scratch(t, map[string]string{"record_ticket_ids.env": "A=1", "prod.ENV": "B=2", "envoy.log": "kept"})

	res := f.sweep(t, dir)

	assert.Equal(t, []string{"envoy.log"}, names(t, f))
	assert.Equal(t, 2, res.Reasons["secret"])
}

func TestSweep_SkipsFilesThatHoldSecrets(t *testing.T) {
	f := newFixture(t, nil)
	dir := scratch(t, map[string]string{
		"keroagile/config.toml": "default_project = \"KA\"\napi_secret = \"9f3c2a7d41b85e60c1d2e3f4a5b6c7d8\"\n",
		"aws.ini":               "[keroagile]\naws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY\n",
		"settings.json":         `{"apiKey": "AIzaSyA-1234567890abcdefghijklmnopqrs"}`,
		"deploy.yaml":           "env:\n  DB_PASSWORD: hunter2hunter2\n",
		"server.txt":            "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\n",
		"gh.log":                "using ghp_abcdefghijklmnopqrstuvwxyz0123456789AB for the push\n",
		"anthropic.out":         "key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123\n",
		"awsid.txt":             "AKIAIOSFODNN7EXAMPLE\n",
	})

	res := f.sweep(t, dir)

	assert.Empty(t, names(t, f))
	assert.Equal(t, 8, res.Reasons["secret"])
}

// Talking about secrets is not holding one: placeholders, variables and
// prose stay, or a test log of a login flow would be lost.
func TestSweep_KeepsFilesThatOnlyMentionSecrets(t *testing.T) {
	f := newFixture(t, nil)
	dir := scratch(t, map[string]string{
		"login-test.log":  "token refreshed ok\npassword field shows 8 dots\nPASS: rejects an empty password\n",
		"example.toml":    "api_secret = \"<your secret here>\"\ntoken = \"${GITHUB_TOKEN}\"\npassword = \"\"\n",
		"compose.yaml":    "environment:\n  - DB_PASSWORD=${DB_PASSWORD}\n  - API_KEY={{ api_key }}\n",
		"redacted.json":   `{"secret_access_key": "(redacted)", "token": "REDACTED"}`,
		"review.md":       "The api_secret signs web sessions; keep it out of logs.\n",
		"short-value.txt": "token = abc\n",
	})

	f.sweep(t, dir)

	assert.Equal(t, []string{"compose.yaml", "example.toml", "login-test.log", "redacted.json", "review.md", "short-value.txt"}, names(t, f))
}

// A screenshot is never searched for secrets: binary data can contain
// anything, and losing the image is the worse mistake.
func TestSweep_MediaIsNotSearchedForSecrets(t *testing.T) {
	f := newFixture(t, nil)
	dir := scratch(t, map[string]string{"shot.png": "\x89PNG\r\n\x1a\napi_secret = \"9f3c2a7d41b85e60c1d2e3f4a5b6c7d8\""})

	f.sweep(t, dir)

	assert.Equal(t, []string{"shot.png"}, names(t, f))
}

// A screenshot of a login test is evidence, whatever its name says.
func TestSweep_MediaNamedAfterSecretsIsKept(t *testing.T) {
	f := newFixture(t, nil)
	dir := scratch(t, map[string]string{"password-dialog.png": pngData, "token-expiry.webm": webmData, "secret-menu.wav": wavData})

	f.sweep(t, dir)

	assert.Equal(t, []string{"password-dialog.png", "secret-menu.wav", "token-expiry.webm"}, names(t, f))
}

func sourceTree(prefix string, n int) map[string]string {
	files := map[string]string{prefix + "go.mod": "module example.com/x\n"}
	for i := 0; i < n; i++ {
		files[fmt.Sprintf("%sinternal/pkg/f%03d.go", prefix, i)] = "package pkg\n"
	}
	return files
}

// A copied checkout floods a board with files git already keeps; but a
// screenshot or recording saved inside one is still kept.
func TestSweep_KeepsOnlyMediaInsideASourceTree(t *testing.T) {
	f := newFixture(t, nil)
	files := sourceTree("export/", 120)
	files["export/docs/shot.png"] = pngData
	files["export/out/run.wav"] = wavData
	files["export/out/demo.mp4"] = mp4Data
	files["export/out/run.log"] = "log"
	files["clone/.git/HEAD"] = "ref: refs/heads/main\n"
	for i := 0; i < 110; i++ {
		files[fmt.Sprintf("clone/src/f%03d.cpp", i)] = "int x;\n"
	}
	files["clone/snap/frame.png"] = pngData
	files["notes.md"] = "kept"
	dir := scratch(t, files)

	res := f.sweep(t, dir)

	assert.Equal(t, []string{"demo.mp4", "frame.png", "notes.md", "run.wav", "shot.png"}, names(t, f))
	assert.Positive(t, res.Reasons["source tree"])
	assert.Zero(t, res.Reasons["sweep limit"], "skipped source files do not use up the sweep's allowance")
}

// A small project made for a test (a probe module, a reproduction) is a
// work product, not a copy of a checkout.
func TestSweep_KeepsASmallTestProject(t *testing.T) {
	f := newFixture(t, nil)
	dir := scratch(t, sourceTree("probe/", 3))

	f.sweep(t, dir)

	assert.Len(t, names(t, f), 4)
}

// The scratch folder itself is never treated as a source tree.
func TestSweep_ScratchRootIsNeverASourceTree(t *testing.T) {
	f := newFixture(t, nil)
	dir := scratch(t, sourceTree("", 120))

	f.sweep(t, dir)

	assert.Len(t, names(t, f), 121)
	require.NotEmpty(t, filepath.Base(dir))
}

// Review finding 1: a name is not proof of media. Text dressed as an image,
// and text-based recordings, get every check.
func TestSweep_TextNamedAsMediaIsChecked(t *testing.T) {
	f := newFixture(t, nil)
	dir := scratch(t, map[string]string{
		"creds.png":           "aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY\n",
		"session.cast":        "{\"version\": 2}\n[1.0, \"o\", \"export GH=ghp_abcdefghijklmnopqrstuvwxyz0123456789AB\"]\n",
		"password-login.cast": "{\"version\": 2}\n[0.5, \"o\", \"login ok\"]\n",
		"diagram.svg":         "<svg xmlns=\"http://www.w3.org/2000/svg\"/>",
	})

	res := f.sweep(t, dir)

	assert.Equal(t, []string{"diagram.svg"}, names(t, f))
	assert.Equal(t, 3, res.Reasons["secret"])
}

// Review finding 2: the whole file is searched, in the encodings a secret
// can hide in.
func TestSweep_FindsSecretsAnywhereInTheFile(t *testing.T) {
	filler := strings.Repeat("step ok\n", (2<<20)/8)
	key := "ghp_abcdefghijklmnopqrstuvwxyz0123456789AB"
	boundary := strings.Repeat("x", (1<<20)-20) + " " + key + "\n"
	f := newFixture(t, nil)
	dir := scratch(t, map[string]string{
		"late.log":        filler + "api_secret = \"9f3c2a7d41b85e60c1d2e3f4a5b6c7d8\"\n",
		"straddle.log":    boundary,
		"dump.bin":        "\x00\x01\x02binary\x00" + key + "\x00",
		"utf16.txt":       utf16le("\ufeffapi_secret = \"9f3c2a7d41b85e60c1d2e3f4a5b6c7d8\"\n"),
		"utf16-nobom.txt": utf16le("token = 9f3c2a7d41b85e60c1d2e3f4a5b6c7d8\n"),
		"clean.log":       filler,
	})

	res := f.sweep(t, dir)

	assert.Equal(t, []string{"clean.log"}, names(t, f))
	assert.Equal(t, 5, res.Reasons["secret"])
}

// A binary file is not searched for settings, which random bytes could
// imitate: a ROM dump with "token=" in it is kept.
func TestSweep_BinaryWithSettingLikeBytesIsKept(t *testing.T) {
	f := newFixture(t, nil)
	dir := scratch(t, map[string]string{"rom.bin": "\x00\xff\x10token=ABCDEFGHIJKLMNOP\x00\x7f"})

	f.sweep(t, dir)

	assert.Equal(t, []string{"rom.bin"}, names(t, f))
}

func utf16le(s string) string {
	var b strings.Builder
	for _, r := range s {
		b.WriteByte(byte(r))
		b.WriteByte(byte(r >> 8))
	}
	return b.String()
}

// Review finding 3: one stray NUL must not hide a setting. Whether a file is
// text is decided once, from its start; in binary files a setting is still
// found when it begins a line or a NUL-separated string.
func TestSweep_StrayNULDoesNotHideASetting(t *testing.T) {
	secret := `api_secret = "9f3c2a7d41b85e60c1d2e3f4a5b6c7d8"` + "\n"
	f := newFixture(t, nil)
	dir := scratch(t, map[string]string{
		"config.toml": strings.Repeat("name = \"value\"\n", 1000) + "\x00" + secret,
		"dump.bin":    "\x00\x01\x02bin\x00" + secret + "\x00\xff",
		"rom.bin":     "\x00\xff\x10token=ABCDEFGHIJKLMNOP\x00\x7f",
	})

	res := f.sweep(t, dir)

	assert.Equal(t, []string{"rom.bin"}, names(t, f))
	assert.Equal(t, 2, res.Reasons["secret"])
}
