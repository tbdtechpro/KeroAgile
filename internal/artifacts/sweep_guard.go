package artifacts

import (
	"bytes"
	"encoding/binary"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"unicode/utf16"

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

// realMedia reports whether path, named as an image, audio or video file,
// really is one: its first bytes are a known media format, or binary. Text
// under a media name (a disguised file, an SVG, a terminal recording) gets
// every check, because it can hold a secret as plainly as any text file.
func realMedia(path string) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	head := make([]byte, 8<<10)
	n, _ := io.ReadFull(f, head)
	head = head[:n]
	t := http.DetectContentType(head)
	if strings.HasPrefix(t, "image/") || strings.HasPrefix(t, "audio/") || strings.HasPrefix(t, "video/") {
		return true
	}
	return bytes.IndexByte(head, 0) >= 0 && utf16Order(head) == nil
}

// The whole file is searched, a chunk at a time; chunks overlap so a secret
// across a boundary is still seen whole.
const (
	scanChunk   = 1 << 20
	scanOverlap = 4 << 10
)

// secretAssign finds a setting whose name says it holds a secret, with its
// value: api_secret = "…", "apiKey": "…", DB_PASSWORD: … and the like.
var secretAssign = regexp.MustCompile(`(?i)["']?[a-z0-9_.\-]*(?:secret|passw(?:or)?d|token|api[_\-]?key|access[_\-]?key|private[_\-]?key|auth[_\-]?key)[a-z0-9_.\-]*["']?[ \t]*[:=][ \t]*["']?([^\s"',;]*)`)

// lineSetting is secretAssign anchored to the start of a line.
var lineSetting = regexp.MustCompile(`(?im)^[ \t]*` + strings.TrimPrefix(secretAssign.String(), "(?i)"))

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

// contentVerdict searches a file that is not media and says whether the
// sweep must leave it: "database" for an SQLite file under any name, "secret"
// for one holding a secret, or "". Key formats are looked for everywhere,
// even in binary files; settings only in text, where random bytes cannot
// imitate one. UTF-16 text is decoded first.
func contentVerdict(path string) string {
	f, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer f.Close()
	buf := make([]byte, scanChunk)
	var carry []byte
	var order binary.ByteOrder
	binFile := false
	first := true
	for {
		n, err := io.ReadFull(f, buf)
		if n == 0 {
			return ""
		}
		data := append(append([]byte(nil), carry...), buf[:n]...)
		if first {
			if bytes.HasPrefix(data, sqliteHeader) {
				return "database"
			}
			order = utf16Order(data)
			binFile = order == nil && bytes.IndexByte(data[:min(len(data), 8<<10)], 0) >= 0
			first = false
		}
		text := data
		if order != nil {
			text = decodeUTF16(data[:len(data)&^1], order)
		}
		if holdsSecret(text, binFile) {
			return "secret"
		}
		if err != nil { // io.EOF or io.ErrUnexpectedEOF: that was the last chunk
			return ""
		}
		keep := min(scanOverlap, len(data))
		carry = data[len(data)-keep:]
	}
}

// holdsSecret reports whether text holds a key in a known format, or a
// secret-named setting with a real-looking value. Whether the file is binary
// is decided once, from its start, so a stray NUL cannot hide a setting in a
// text file. In a binary file a setting counts only where it begins a line
// or a NUL-separated string, so bytes that merely spell "token=..." in the
// middle of a ROM dump do not cost the file.
func holdsSecret(text []byte, binFile bool) bool {
	if secretFormats.Match(text) {
		return true
	}
	if !binFile {
		return realSetting(secretAssign.FindAllSubmatch(text, -1))
	}
	for _, run := range bytes.Split(text, []byte{0}) {
		if realSetting(lineSetting.FindAllSubmatch(run, -1)) {
			return true
		}
	}
	return false
}

// realSetting reports whether any matched setting has a real-looking value.
func realSetting(matches [][][]byte) bool {
	for _, m := range matches {
		v := string(m[len(m)-1])
		if len(v) >= minSecretLen && !placeholder(v) {
			return true
		}
	}
	return false
}

// utf16Order says whether data is UTF-16 text, by its byte-order mark or by
// the zero bytes that pad every ASCII character, and in which byte order.
func utf16Order(data []byte) binary.ByteOrder {
	switch {
	case bytes.HasPrefix(data, []byte{0xff, 0xfe}):
		return binary.LittleEndian
	case bytes.HasPrefix(data, []byte{0xfe, 0xff}):
		return binary.BigEndian
	}
	probe := data[:min(len(data), 512)&^1]
	if len(probe) < 8 {
		return nil
	}
	var zeroEven, zeroOdd int
	for i, b := range probe {
		if b == 0 {
			if i%2 == 0 {
				zeroEven++
			} else {
				zeroOdd++
			}
		}
	}
	half := len(probe) / 2
	switch {
	case zeroOdd*10 >= half*9 && zeroEven*10 <= half:
		return binary.LittleEndian
	case zeroEven*10 >= half*9 && zeroOdd*10 <= half:
		return binary.BigEndian
	}
	return nil
}

func decodeUTF16(data []byte, order binary.ByteOrder) []byte {
	units := make([]uint16, len(data)/2)
	for i := range units {
		units[i] = order.Uint16(data[2*i:])
	}
	return []byte(string(utf16.Decode(units)))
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
