package artifacts

import (
	"bytes"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/tbdtechpro/KeroAgile/internal/domain"
)

// What the sweep keeps out besides secret-looking names (KA-086): database
// files, files whose contents hold a secret, and copies of source trees. None
// of these rules ever costs an image, a recording or an audio capture, which
// are often what the owner most wants kept (KA-087).

// dbNames are SQLite databases and their side files. A database copied into
// a scratch folder is usually a copy of real data.
var dbNames = []string{"*.db", "*.db3", "*.sqlite", "*.sqlite3", "*-wal", "*-shm", "*-journal"}

var sqliteHeader = []byte("SQLite format 3\x00")

// isMedia reports whether k is an image, audio or video kind.
func isMedia(k domain.ArtifactKind) bool {
	return k == domain.KindImage || k == domain.KindAudio || k == domain.KindVideo
}

// secretScanLimit is how much of a file is searched for secrets.
const secretScanLimit = 1 << 20

// secretAssign finds a setting whose name says it holds a secret, with its
// value: api_secret = "…", "apiKey": "…", DB_PASSWORD: … and the like.
var secretAssign = regexp.MustCompile(`(?i)["']?[a-z0-9_.\-]*(?:secret|passw(?:or)?d|token|api[_\-]?key|access[_\-]?key|private[_\-]?key|auth[_\-]?key)[a-z0-9_.\-]*["']?[ \t]*[:=][ \t]*["']?([^\s"',;]*)`)

// secretFormats are secrets recognisable by their own shape.
var secretFormats = regexp.MustCompile(`-----BEGIN [A-Z ]*PRIVATE KEY-----|\bgh[pousr]_[A-Za-z0-9]{36,}|\bgithub_pat_[A-Za-z0-9_]{22,}|\bsk-ant-[A-Za-z0-9_\-]{20,}|\bAKIA[0-9A-Z]{16}\b|\bxox[abprs]-[A-Za-z0-9\-]{10,}`)

// minSecretLen is the shortest value taken for a real secret; shorter ones
// are test values and examples.
const minSecretLen = 12

// placeholder reports whether v stands in for a secret rather than being one:
// ${VAR}, <your key>, {{ var }}, %VAR%, (redacted).
func placeholder(v string) bool {
	if v == "" || strings.ContainsAny(v[:1], "$<{%(") {
		return true
	}
	return strings.Contains(strings.ToLower(v), "redact")
}

// contentVerdict reads the start of a file that is not media and says
// whether the sweep must leave it: "database" for an SQLite file under any
// name, "secret" for one holding a secret, or "".
func contentVerdict(path string) string {
	f, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer f.Close()
	head, _ := io.ReadAll(io.LimitReader(f, secretScanLimit))
	if bytes.HasPrefix(head, sqliteHeader) {
		return "database"
	}
	probe := head
	if len(probe) > 8<<10 {
		probe = probe[:8<<10]
	}
	if bytes.IndexByte(probe, 0) >= 0 {
		return "" // binary: not a text file that could hold a setting
	}
	if secretFormats.Match(head) {
		return "secret"
	}
	for _, m := range secretAssign.FindAllSubmatch(head, -1) {
		v := string(m[1])
		if len(v) >= minSecretLen && !placeholder(v) {
			return "secret"
		}
	}
	return ""
}

// treeMarkers are names whose presence makes a folder look like a checkout.
var treeMarkers = []string{".git", "go.mod", "package.json", "Cargo.toml", "pyproject.toml", "setup.py",
	"CMakeLists.txt", "configure.ac", "meson.build", "build.gradle", "pom.xml"}

// treeMinFiles is how many files a marked folder must hold to count as a
// copy of a source tree. A smaller one is a test project, kept like any work.
const treeMinFiles = 100

// sourceTree reports whether dir is a copy of a source tree: it has a marker
// and more than treeMinFiles files.
func sourceTree(dir string) bool {
	marked := false
	for _, m := range treeMarkers {
		if _, err := os.Lstat(filepath.Join(dir, m)); err == nil {
			marked = true
			break
		}
	}
	if !marked {
		return false
	}
	n := 0
	_ = filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if d.IsDir() {
			if path != dir && matchAny(d.Name(), skipDirs) {
				return fs.SkipDir
			}
			return nil
		}
		if n++; n > treeMinFiles {
			return fs.SkipAll
		}
		return nil
	})
	return n > treeMinFiles
}
