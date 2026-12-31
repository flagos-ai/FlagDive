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
previous=${FD_PAIR_FROM:-}
if [[ -n "$previous" && ! "$previous" =~ ^[a-z][a-z0-9-]{0,39}$ ]]; then
    echo "Invalid paired trial ID" >&2
    exit 2
fi
unset FD_PAIR_FROM
fixture start "$task $previous"
trap finish EXIT
node "$here/trial.cjs" "$here/relay.sh" "$2" "$out"
finish
printf '%s\n' "$id" > "$out/trial-id"
for file in grade.json before.png after.png material.json; do
    "$FD_GUEST" "sudo -n -Hu fdtrial cat /home/fdtrial/bench/$id/$file" > "$out/$file"
done
if [[ ${FLAGDIVE_X11_PROFILE:-legacy} != legacy ]]; then
    node "$here/verify.cjs" "$out"
fi
