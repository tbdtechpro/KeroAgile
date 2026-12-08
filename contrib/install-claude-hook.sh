#!/usr/bin/env bash
# Installs the KeroAgile Stop hook in Claude Code's user settings, so that
# after every turn, in every project, KeroAgile keeps the session's new files
# and links commits to tickets. See docs/ticket-records.md.
#
#   install-claude-hook.sh install [--dry-run]    add the hook (the default)
#   install-claude-hook.sh uninstall [--dry-run]  remove it
#   install-claude-hook.sh status                 say whether it is installed
#   install-claude-hook.sh test [DIR]             run the hook once for DIR
#
# The settings file is ~/.claude/settings.json. Before changing it the script
# saves a copy beside it (settings.json.bak-<date>-<time>), changes only the
# KeroAgile entry, checks the result is valid JSON and replaces the file in one
# step, keeping its permissions. Running install twice adds one hook.
#
# Needs bash, jq, KeroAgile with the hook command on PATH, and Claude Code
# 2.1.257 or later. Claude Code reads hooks when a session starts, so the hook
# applies to sessions started afterwards.
set -euo pipefail

min_claude=2.1.257
settings=$HOME/.claude/settings.json
# Matches the hook however it was written: by name, by full path, or quoted.
hook_re='(^|[/"'"'"'])KeroAgile["'"'"']?[[:space:]]+hook[[:space:]]+stop'

usage() {
	sed -n '6,9p' "$0" | sed 's/^#   /usage: /' >&2
	exit 2
}

die() {
	echo "install-claude-hook: $*" >&2
	exit 1
}

need_jq() {
	command -v jq >/dev/null 2>&1 || die "jq is needed: install it with your package manager"
}

keroagile_bin() {
	local bin
	bin=$(command -v KeroAgile) || die "KeroAgile is not on PATH"
	"$bin" hook stop --help >/dev/null 2>&1 ||
		die "$bin has no 'hook stop' command: install a newer KeroAgile first"
	printf '%s\n' "$bin"
}

# version_lt A B: is version A older than B? Compares dot-separated numbers.
version_lt() {
	local IFS=.
	local -a a=($1) b=($2)
	local i
	for i in 0 1 2; do
		((${a[i]:-0} < ${b[i]:-0})) && return 0
		((${a[i]:-0} > ${b[i]:-0})) && return 1
	done
	return 1
}

check_claude() {
	if ! command -v claude >/dev/null 2>&1; then
		echo "warning: claude is not on PATH; make sure Claude Code is $min_claude or later" >&2
		return
	fi
	local v
	v=$(claude --version 2>/dev/null | awk '{print $1}')
	if [[ $v =~ ^[0-9]+(\.[0-9]+)*$ ]] && version_lt "$v" "$min_claude"; then
		die "Claude Code $v is too old: the hook needs $min_claude or later (run: claude update)"
	fi
}

# current prints the settings, or {} when there is no file yet.
current() {
	if [[ -e $settings ]]; then
		jq -e 'type == "object"' "$settings" >/dev/null 2>&1 ||
			die "$settings is not valid JSON (or not an object); fix it first, nothing was changed"
		cat "$settings"
	else
		echo '{}'
	fi
}

installed() {
	jq -e --arg re "$hook_re" \
		'[.hooks.Stop[]?.hooks[]?.command? // empty | strings | select(test($re))] | length > 0' \
		>/dev/null
}

# write NEW_JSON: back up the old file, then replace it in one step.
write() {
	local new=$1 dir tmp mode stamp backup n=1
	dir=$(dirname "$settings")
	mkdir -p "$dir"
	tmp=$(mktemp "$dir/.settings.json.XXXXXX")
	trap 'rm -f "$tmp"' EXIT
	printf '%s\n' "$new" | jq . >"$tmp"
	if [[ -e $settings ]]; then
		stamp=$(date +%Y%m%d-%H%M%S)
		backup=$settings.bak-$stamp
		while [[ -e $backup ]]; do backup=$settings.bak-$stamp-$((n++)); done
		cp -p "$settings" "$backup"
		echo "saved the old settings as $backup"
		mode=$(stat -c %a "$settings" 2>/dev/null || stat -f %Lp "$settings")
		chmod "$mode" "$tmp"
	else
		chmod 600 "$tmp"
	fi
	mv "$tmp" "$settings"
	trap - EXIT
}

# change OLD NEW DRY: show or apply the change.
change() {
	local old=$1 new=$2 dry=$3
	if [[ $dry == yes ]]; then
		diff -u --label "$settings" --label "$settings (new)" \
			<(printf '%s\n' "$old" | jq .) <(printf '%s\n' "$new" | jq .) || true
		echo "(dry run: nothing written)"
	else
		write "$new"
	fi
}

do_install() {
	local dry=$1 bin cmd old new
	need_jq
	bin=$(keroagile_bin)
	check_claude
	old=$(current)
	if printf '%s\n' "$old" | installed; then
		echo "the KeroAgile Stop hook is already installed in $settings"
		return
	fi
	cmd="$bin hook stop"
	if [[ $bin =~ [^A-Za-z0-9_./+-] ]]; then
		cmd="'$bin' hook stop"
	fi
	new=$(printf '%s\n' "$old" | jq --arg cmd "$cmd" \
		'.hooks.Stop = ((.hooks.Stop // []) + [{hooks: [{type: "command", command: $cmd, timeout: 60}]}])')
	change "$old" "$new" "$dry"
	[[ $dry == yes ]] && return
	echo "installed: $cmd"
	echo "It runs in Claude Code sessions started from now on. Check it with: $0 test <a project folder>"
}

do_uninstall() {
	local dry=$1 old new
	need_jq
	old=$(current)
	if ! printf '%s\n' "$old" | installed; then
		echo "the KeroAgile Stop hook is not installed in $settings"
		return
	fi
	new=$(printf '%s\n' "$old" | jq --arg re "$hook_re" '
		def ours: (.command? // "") | strings | test($re);
		.hooks.Stop |= map(
			if (.hooks | type) == "array" and any(.hooks[]; ours) then
				(.hooks |= map(select(ours | not))) | select((.hooks | length) > 0)
			else . end)
		| if (.hooks.Stop | length) == 0 then del(.hooks.Stop) else . end')
	change "$old" "$new" "$dry"
	[[ $dry == yes ]] || echo "removed the KeroAgile Stop hook"
}

do_status() {
	need_jq
	if current | installed; then
		echo "installed in $settings:"
		current | jq -r --arg re "$hook_re" '.hooks.Stop[]?.hooks[]?.command? // empty | strings | select(test($re)) | "  " + .'
	else
		echo "not installed in $settings"
	fi
}

do_test() {
	local dir=${1:-$PWD} bin board scratch rc err
	need_jq
	bin=$(keroagile_bin)
	[[ -d $dir ]] || die "$dir is not a folder"
	dir=$(cd "$dir" && pwd)
	if board=$("$bin" --json project which --dir "$dir" 2>/dev/null); then
		echo "board for $dir: $(printf '%s\n' "$board" | jq -r '"\(.id) (\(.name))"')"
	else
		echo "no board for $dir: the hook will record a skip (see: KeroAgile artifacts status)"
	fi
	scratch=$(mktemp -d)
	rc=0
	jq -n --arg s "install-claude-hook-test-$$" --arg c "$dir" --arg p "$scratch" \
		'{session_id: $s, cwd: $c, scratchpad_dir: $p, hook_event_name: "Stop"}' |
		"$bin" hook stop || rc=$?
	rm -rf "$scratch"
	err=$("$bin" --json artifacts status 2>/dev/null | jq -r '.last_hook_error // empty')
	[[ $rc == 0 ]] || die "the hook exited with $rc"
	[[ -z $err ]] || die "the hook ran but reported: $err"
	echo "the hook ran cleanly"
}

mode=${1:-install}
[[ $# -gt 0 ]] && shift
dry=no
if [[ ${1:-} == --dry-run ]]; then
	dry=yes
	shift
fi

case $mode in
install) do_install "$dry" ;;
uninstall) do_uninstall "$dry" ;;
status) do_status ;;
test) do_test "$@" ;;
-h | --help | help) usage ;;
*) usage ;;
esac
