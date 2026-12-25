#!/bin/bash
# Launch the release build on Hyprland workspace 9 without switching to it (for testing).
# Usage: scripts/run-ws9.sh [VAR=value ...] [-- file]
# Settings and recent files are its own (in /tmp/allwrite-ws9), never the user's; the pywal palette is the real one.
here=$(cd "$(dirname "$0")/.." && pwd)
own=/tmp/allwrite-ws9; envs=" XDG_CONFIG_HOME=$own/config XDG_STATE_HOME=$own/state XDG_DATA_HOME=$own/data"; file=""
while [ $# -gt 0 ]; do
  if [ "$1" = "--" ]; then file="$2"; break; fi
  envs="$envs $1"; shift
done
hyprctl eval "hl.exec_cmd(\"env$envs $here/src-tauri/target/release/allwrite $file\", { workspace = \"9 silent\" })" >/dev/null
