#!/usr/bin/env bash
# Invoke from the private lab root. Never restart a scored trial automatically.
set -euo pipefail
umask 077
: "${nsp:?}" "${root:?}" "${LAB_JOIN:?}"
[[ "$PWD" = "$root" && "$root" != / && "$nsp" = fd-live-* && "$LAB_JOIN" =~ ^join-[a-z0-9]+$ ]]
folder=$root/$LAB_JOIN
for i in 1 2 3 4 5; do
  for task in cancel revise pause; do
    trial="$task-0$i"
    [[ ! -e "$folder/desk/$trial" ]]
    for role in venus live; do
      id=$(awk '/^Started /{print $2}' "$folder/$role.log")
      [[ "$id" =~ ^[a-f0-9]{64}$ ]]
      [[ "$(nerdctl -n "$nsp" inspect --format '{{.Id}}' "$nsp-$role")" = "$id" ]]
      [[ "$(nerdctl -n "$nsp" inspect --format '{{.State.Running}}' "$id")" = true ]]
      if [[ "$role" = live ]]; then actor="$id"; fi
    done
    runner=(nerdctl -n "$nsp" exec -e AB_DISPOSABLE=yes "$actor")
    "${runner[@]}" curl -fsS --max-time 5 -o /dev/null --unix-socket /link/venus.sock http://localhost/health
    "${runner[@]}" curl -fsS --max-time 5 -o /dev/null http://127.0.0.1:18884/
    echo "Begin $trial $(date +%T)"
    "${runner[@]}" bash /lab/desk/desk.sh run rows "$trial" "$trial" || echo "Failed $trial"
    echo "End $trial $(date +%T)"
    sleep 1
  done
done
echo All-done
