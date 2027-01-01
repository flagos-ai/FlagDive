#!/usr/bin/env bash
# Invoke from the private lab root. Never restart a scored trial automatically.
set -euo pipefail
umask 077
: "${nsp:?}" "${root:?}" "${LAB_JOIN:?}"
[[ "$PWD" = "$root" && "$root" != / && "$nsp" = fd-live-* && "$LAB_JOIN" =~ ^join-[a-z0-9]+$ ]]
folder=$root/$LAB_JOIN
tasks=(cancel revise pause)
mode=original
recover=off
prefix=
case "${1:-original}" in
  split) tasks=(backchannel interrupt); mode=typed; prefix=split- ;;
  split-pilot) tasks=(interrupt); mode=typed; prefix=pilot- ;;
  typed) tasks=(pause); mode=typed; prefix=typed- ;;
  recover) tasks=(pause); mode=typed; prefix=recover-; recover=once ;;
  interrupt|backchannel) tasks=("$1"); mode=typed ;;
  overlap) tasks=(backchannel interrupt); mode=typed ;;
  original) ;;
  *) exit 2 ;;
esac
for i in 1 2 3 4 5; do
  if [[ "${1:-}" = split-pilot && $i -gt 1 ]]; then break; fi
  for task in "${tasks[@]}"; do
    trial="$task-0$i"
    [[ ! -e "$folder/desk/$prefix$trial" ]]
    for role in venus live; do
      id=$(awk '/^Started /{print $2}' "$folder/$role.log")
      [[ "$id" =~ ^[a-f0-9]{64}$ ]]
      [[ "$(nerdctl -n "$nsp" inspect --format '{{.Id}}' "$nsp-$role")" = "$id" ]]
      [[ "$(nerdctl -n "$nsp" inspect --format '{{.State.Running}}' "$id")" = true ]]
      if [[ "$role" = live ]]; then actor="$id"; fi
    done
    split=no
    if [[ "${1:-}" == split* ]]; then split=yes; fi
    runner=(nerdctl -n "$nsp" exec -e AB_DISPOSABLE=yes -e LIVE_SPLIT="$split" -e LIVE_INTENT="$mode" -e LIVE_RECOVER="$recover" "$actor")
    "${runner[@]}" curl -fsS --max-time 5 -o /dev/null --unix-socket /link/venus.sock http://localhost/health
    "${runner[@]}" curl -fsS --max-time 5 -o /dev/null http://127.0.0.1:18884/
    "${runner[@]}" bash -ec 'command -v xvfb-run dbus-run-session mousepad >/dev/null; test -x /lab/desk/project/runtime/bin/node'
    echo "Begin $trial $(date +%T)"
    "${runner[@]}" bash /lab/desk/desk.sh run rows "$trial" "$prefix$trial" || echo "Failed $trial"
    echo "End $trial $(date +%T)"
    sleep 1
  done
done
echo All-done
