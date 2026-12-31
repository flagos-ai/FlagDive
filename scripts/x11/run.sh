#!/bin/bash
# Operator-side wrapper. The model process receives no fixture contents.
set -euo pipefail
umask 077
if [[ $# != 3 || ! $1 =~ ^(pick|copy)$ || ! -r $2 || -e $3 || ${FD_GUEST:-} != /* ]]; then
    echo 'Set FD_GUEST and supply pick|copy WAV FRESH_DIRECTORY' >&2
    exit 2
fi
here=$(cd "$(dirname "$0")" && pwd)
task=$1
out=$3
id="$task$(date +%s)-$$"
fixture() {
    "$FD_GUEST" "sudo -n -Hu fdtrial env DISPLAY=:0 XDG_RUNTIME_DIR=/run/fdtrial DBUS_SESSION_BUS_ADDRESS=unix:path=/run/fdtrial/bus /usr/bin/python3 /home/fdtrial/bench/fixture.py $1 $id ${2:-}"
}
finish() {
    trap - EXIT
    fixture end
}
fixture start "$task"
trap finish EXIT
node "$here/trial.cjs" "$here/relay.sh" "$2" "$out"
finish
for file in grade.json before.png after.png material.json; do
    "$FD_GUEST" "sudo -n -Hu fdtrial cat /home/fdtrial/bench/$id/$file" > "$out/$file"
done
