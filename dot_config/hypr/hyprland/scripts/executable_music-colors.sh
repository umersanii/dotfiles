#!/usr/bin/env bash
# Album colours for bar, borders, keyboard and wallpaper while music plays.
# Started and stopped by quickshell (services/MusicColors.qml); prints each key colour.
# The lock passes to the children, so a new run waits until the last one has restored everything.
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec 9>"${XDG_RUNTIME_DIR:-/tmp}/music-colors.lock"
trap 'exit 0' TERM INT
flock 9 & wait $! || exit 1

pids=()
stop() { trap - TERM INT; kill "${pids[@]}" 2>/dev/null; wait; exit 0; }
trap stop TERM INT
# --pdeathsig: they also clean up if this script is killed outright
setpriv --pdeathsig TERM python3 -u "$DIR/cava-colors.py" & pids+=($!)
setpriv --pdeathsig TERM python3 "$DIR/keyboard-music-sync.py" >/dev/null & pids+=($!)
setpriv --pdeathsig TERM bash "$DIR/music-theme-sync.sh" >/dev/null & pids+=($!)
wait
