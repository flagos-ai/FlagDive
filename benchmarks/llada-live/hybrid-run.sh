#!/usr/bin/env bash
# Run after A, with both --net none containers admitted to separate devices.
set -euo pipefail
umask 077
: "${root:?}" "${AB_DIRECTORY:?}" "${nsp:?}"
[[ "$PWD" = "$root" && "$root" != / && "$nsp" = fd-live-* && "$AB_DIRECTORY" =~ ^ab-[a-z0-9-]+$ ]]
dir=$root/$AB_DIRECTORY
ctl=(nerdctl -n "$nsp")
omni=$(awk '/^Started /{print $2}' "$dir/server.log")
live=$(awk '/^Started /{print $2}' "$dir/live.log")
verify() {
  [[ "$omni" =~ ^[a-f0-9]{64}$ && "$live" =~ ^[a-f0-9]{64}$ && "$omni" != "$live" ]]
  [[ "$("${ctl[@]}" inspect --format '{{.Id}}' "$nsp-omni")" = "$omni" ]]
  [[ "$("${ctl[@]}" inspect --format '{{.Id}}' "$nsp-live")" = "$live" ]]
}
verify
grep -q 'Open http' "$dir/live.log"
grep -q 'Application startup complete' "$dir/server.log"
link=$root/hfenv/$AB_DIRECTORY
prefix=hybrid
if [[ "${FD_FINISH_BARRIER:-no}" = yes ]]; then
  prefix=fenced
  [[ -S "$link/live.sock" ]]
else
  mkdir -m700 "$link"
  cp "$dir/desk/project/benchmarks/llada-live/live_socket.py" "$link/"
  "${ctl[@]}" exec -d -e FD_VOICE_LINK="$AB_DIRECTORY" "$live" /lab/hfenv/py/bin/python -B "/lab/hfenv/$AB_DIRECTORY/live_socket.py"
  for n in $(seq 1 20); do [[ ! -S "$link/live.sock" ]] || break; sleep 1; done
  [[ -S "$link/live.sock" ]]
fi
for i in 1 2 3 4 5; do
  verify
  tag=$prefix-d$i
  [[ ! -e "$dir/desk/$tag" ]]
  echo "Begin $tag $(date +%T)"
  "${ctl[@]}" exec -e FD_FINISH_BARRIER="${FD_FINISH_BARRIER:-no}" -e AB_DISPOSABLE=yes -e FD_VOICE_LINK="$AB_DIRECTORY" "$omni" \
    bash /lab/desk/desk.sh run D "input$i" "$tag" || echo "Failed $tag"
  test -e "$dir/desk/$tag/status"
  grep -q '"event":"start"' "$dir/desk/$tag/events.jsonl"
  echo "End $tag $(date +%T)"
  sleep 1
done
echo All-done
