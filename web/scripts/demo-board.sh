#!/usr/bin/env bash
# Builds an isolated demo board and serves it, for looking at the web UI and
# for scripts/layout-check.mjs. Nothing here touches your own board: the
# database and config live in a temporary directory.
#
#   web/scripts/demo-board.sh start [path/to/KeroAgile]   # prints the login
#   web/scripts/demo-board.sh stop <dir>                  # stops it and removes <dir>
#
# Environment: DEMO_PORT (default 17432). The binary defaults to ./KeroAgile.
# Login: user "demo", password "demo-password".
#
# stop removes only a directory this script made (keroagile-demo.*, holding
# serve.pid). start fails, leaving nothing behind, if the port already
# answers or the server does not come up.
set -euo pipefail

PORT="${DEMO_PORT:-17432}"
PASSWORD="demo-password"

stop() {
  local dir="${1:?usage: demo-board.sh stop <dir>}"
  case "$(basename -- "$dir")" in
    keroagile-demo.*) ;;
    *) echo "refusing to remove $dir: not a demo board directory (keroagile-demo.*)" >&2; exit 1 ;;
  esac
  if [ ! -d "$dir" ] || [ ! -f "$dir/serve.pid" ]; then
    echo "refusing to remove $dir: no serve.pid there" >&2
    exit 1
  fi
  kill "$(cat "$dir/serve.pid")" 2>/dev/null || true
  rm -rf -- "$dir"
}

# Anything answering HTTP on the port (any status) means it is taken.
answers() { [ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/" 2>/dev/null || true)" != "000" ]; }

if [ "${1:-}" = "stop" ]; then
  stop "${2:-}"
  exit 0
fi

BIN="$(realpath "${2:-./KeroAgile}")"
[ -x "$BIN" ] || { echo "no KeroAgile binary at $BIN (run make build-web && go build first)" >&2; exit 1; }
if answers; then
  echo "something already answers on port $PORT; choose another with DEMO_PORT" >&2
  exit 1
fi

DIR="$(mktemp -d -t keroagile-demo.XXXXXX)"
# Until the board is up, a failure stops the server (if started) and removes
# the directory.
cleanup() {
  if [ -f "$DIR/serve.pid" ]; then kill "$(cat "$DIR/serve.pid")" 2>/dev/null || true; fi
  rm -rf -- "$DIR"
}
trap cleanup EXIT
export XDG_CONFIG_HOME="$DIR"
export KEROAGILE_DATA_DIR="$DIR/keroagile"
mkdir -p "$KEROAGILE_DATA_DIR" "$DIR/keroagile"
ka() { "$BIN" "$@" >/dev/null; }

cat > "$DIR/keroagile/config.toml" <<TOML
api_secret = "demo-signing-secret-not-for-real-use"
default_assignee = "demo"
TOML

ka user add demo "Demo User"
ka user add sam "Sam Sample"
python3 -I - "$BIN" "$PASSWORD" <<'PY'
import os, pty, sys, time
binary, password = sys.argv[1], sys.argv[2]
pid, fd = pty.fork()
if pid == 0:
    os.execv(binary, [binary, "user", "set-password", "demo"])
buf = b""
sent = False
while True:
    try:
        data = os.read(fd, 1024)
    except OSError:
        break
    if not data:
        break
    buf += data
    if not sent and b"password" in buf.lower():
        time.sleep(0.1)
        os.write(fd, password.encode() + b"\r")
        sent = True
_, status = os.waitpid(pid, 0)
sys.exit(os.waitstatus_to_exitcode(status))
PY

# One real project with a remote (so links get URLs), thirty more so the sidebar overflows.
ka project add DM "Demo"
ka project set DM --remote github.com/example/demo
for i in $(seq -w 1 30); do ka project add "P$i" "Project $i"; done

add() { ka task add "$1" --project DM --status "$2" --priority "$3" ${4:+--assignee "$4"} --labels "${5:-demo}"; }

LONG="that is deliberately long so the title has to be cut to fit the board panel at any width"
add "Backlog item one $LONG" backlog low
add "Backlog item two" backlog medium sam
add "Backlog item three $LONG" backlog low
for n in 4 5 6 7 8 9 10 11 12 13 14 15; do add "Backlog item $n" backlog medium; done
add "Write the first draft of the guide $LONG" todo high demo docs
for n in 17 18 19 20 21 22 23 24 25 26 27 28; do add "Todo item $n" todo medium sam; done
add "Make the board list scroll smoothly $LONG" in_progress high demo ui
add "Check keys on a narrow window" in_progress medium demo ui
for n in 31 32 33 34 35 36 37 38; do add "In progress item $n" in_progress medium; done
add "Review the detail panel" review high sam ui
for n in 40 41 42 43 44 45; do add "Review item $n" review low sam; done
for n in 46 47 48 49 50 51 52 53 54 55 56 57 58 59 60; do add "Done item $n" done low demo; done
# DM-001..DM-060 in the order created above.

# A blocker chain: 003 waits for 002, which waits for 001.
ka task block DM-002 DM-001
ka task block DM-003 DM-002
ka task block DM-016 DM-030

# The selected ticket for screenshots: notes, a link, an image, an audio file and a log.
ka task note DM-016 "Started on the outline. **Bold** text and \`code\` render in notes."
ka task note DM-016 "Second note
with a line break."
ka task link DM-016 --commit 0123abc
ka task link DM-016 --branch feature/demo-guide

python3 -I - "$DIR/files" <<'PY'
import math, os, struct, sys, wave, zlib
out = sys.argv[1]
os.makedirs(out)
w, h = 160, 100
rows = b"".join(b"\x00" + bytes(v for x in range(w) for v in (x * 255 // w, y * 255 // h, 160)) for y in range(h))
def chunk(t, d):
    c = struct.pack(">I", len(d)) + t + d
    return c + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")
open(os.path.join(out, "gradient.png"), "wb").write(png)
with wave.open(os.path.join(out, "tone.wav"), "wb") as f:
    f.setnchannels(1); f.setsampwidth(2); f.setframerate(8000)
    f.writeframes(b"".join(struct.pack("<h", int(8000 * math.sin(2 * math.pi * 440 * i / 8000))) for i in range(8000)))
open(os.path.join(out, "run.log"), "w").write("".join(f"line {i}: demo output\n" for i in range(1, 41)))
PY
ka artifacts attach DM-016 "$DIR/files/gradient.png" --note "A generated gradient"
ka artifacts attach DM-016 "$DIR/files/tone.wav" --note "A one-second tone"
ka artifacts attach DM-016 "$DIR/files/run.log" --note "Demo log"

# Unfiled files: a swept scratch folder (the sweep skips files changed in the
# last two seconds, so they are dated a minute back).
mkdir -p "$DIR/scratch"
for n in 1 2 3 4 5 6; do echo "scratch output $n" > "$DIR/scratch/notes-$n.txt"; done
touch -d '1 minute ago' "$DIR"/scratch/*
ka artifacts sweep --dir "$DIR/scratch" --project DM

setsid "$BIN" serve --addr "127.0.0.1:$PORT" >"$DIR/serve.log" 2>&1 &
echo $! > "$DIR/serve.pid"
ready=0
for _ in $(seq 1 50); do
  if curl -fs "http://127.0.0.1:$PORT/" >/dev/null 2>&1; then ready=1; break; fi
  sleep 0.2
done
if [ "$ready" != 1 ]; then
  echo "the demo server did not answer on port $PORT within 10 seconds; its log:" >&2
  tail -n 20 "$DIR/serve.log" >&2 || true
  exit 1
fi
trap - EXIT

echo "Demo board: http://127.0.0.1:$PORT   user: demo   password: $PASSWORD"
echo "Directory:  $DIR"
echo "Stop with:  $0 stop $DIR"
