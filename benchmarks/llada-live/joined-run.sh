#!/usr/bin/env bash
# Run only after both isolated containers are running. Distinct private
# folders preserve aborted attempts as well as scored runs.
set -euo pipefail
umask 077
: "${nsp:?}" "${root:?}" "${LAB_JOIN:?}"
[[ "$PWD" = "$root" && "$root" != / && "$nsp" = fd-live-* ]]
[[ "$LAB_JOIN" =~ ^join-[a-z0-9]+$ ]]
folder=$root/$LAB_JOIN
case "${1:-}" in
  pilot) rows=(1); prefix=pilot ;;
  paired) rows=(1 2 3 4 5); prefix=paired ;;
  gui) rows=(1 2 3 4 5); prefix=gui ;;
  *) exit 2 ;;
esac
function check_id {
  local id
  id=$(awk '/^Started /{print $2}' "$folder/$1.log")
  [[ "$id" =~ ^[a-f0-9]{64}$ ]]
  [[ "$(nerdctl -n "$nsp" inspect --format '{{.Id}}' "$nsp-$1")" = "$id" ]]
  [[ "$(nerdctl -n "$nsp" inspect --format '{{.State.Running}}' "$id")" = true ]]
}
for i in "${rows[@]}"; do
  [[ ! -e "$folder/desk/$prefix-c$i" ]]
  for _ in {1..90}; do
    check_id venus
    check_id live
    if grep -q 'Application startup complete' "$folder/venus.log" && grep -q 'Open http' "$folder/live.log"; then break; fi
    sleep 3
  done
  id=$(awk '/^Started /{print $2}' "$folder/live.log")
  profile=web
  if [[ "$prefix" == gui ]]; then profile=gui; fi
  runner=(nerdctl -n "$nsp" exec -e AB_DISPOSABLE=yes -e LIVE_PROFILE="$profile" "$id")
  "${runner[@]}" curl -fsS --max-time 5 -o /dev/null --unix-socket /link/venus.sock http://localhost/health
  "${runner[@]}" curl -fsS --max-time 5 -o /dev/null http://127.0.0.1:18884/
  echo "Begin $prefix-c$i $(date +%T)"
  "${runner[@]}" bash /lab/desk/desk.sh run C "input$i" "$prefix-c$i" || echo "Failed $prefix-c$i"
  echo "End $prefix-c$i $(date +%T)"
  sleep 2
done
echo All-done
