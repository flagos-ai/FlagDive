#!/usr/bin/env bash
# Run from the lab root. The only inbound input is the fixture name and arm.
set -euo pipefail
umask 077
: "${nsp:?}" "${root:?}" "${AB_DIRECTORY:?}"
[[ "$PWD" = "$root" && "$root" != / && "$nsp" = fd-live-* && "$AB_DIRECTORY" =~ ^ab-[a-z0-9-]+$ ]]
folder=$root/$AB_DIRECTORY
case "${1:-}" in
  pilot|pilot2) tasks=(cancel); trials=(b1); prefix=$1 ;;
  turns) tasks=(cancel pause revise); trials=(a1 b1 b2 a2 a3 b3 b4 a4 a5 b5); prefix=test ;;
  progress) tasks=(revise); trials=(l1 l2 l3 l4 l5); prefix=test ;;
  finish) tasks=(revise); trials=(k1 k2 k3 k4 k5); prefix=test ;;
  fenced) tasks=(revise); trials=(j1 j2 j3 j4 j5); prefix=test ;;
  inline) tasks=(revise); trials=(i1 i2 i3 i4 i5); prefix=test ;;
  audit) tasks=(interrupt backchannel); trials=(a1 a2 a3 a4 a5); prefix=test ;;
  overlap) tasks=(backchannel interrupt); trials=(a1 b1 b2 a2 a3 b3 b4 a4 a5 b5); prefix=test ;;
  *) exit 2 ;;
esac
grep -qx function "$folder/install.log"
grep -q 'Application startup complete' "$folder/server.log"
for r in "${trials[@]}";do
  for name in "${tasks[@]}";do
    key="$name-0${r:1}"
    side=${r:0:1}
    tag="$prefix-$side-$key"
    [[ ! -e "$folder/desk/$tag" ]]
    id=$(awk '/^Started /{print $2}' "$folder/server.log")
    [[ "$id" =~ ^[a-f0-9]{64}$ && "$(nerdctl -n "$nsp" inspect --format '{{.Id}}' "$nsp-omni")" = "$id" ]]
    runner=(nerdctl -n "$nsp" exec -e AB_DISPOSABLE=yes "$id")
    "${runner[@]}" bash -ec 'for f in xvfb-run dbus-run-session mousepad;do command -v "$f" >/dev/null;done;test -x /lab/desk/project/runtime/bin/node'
    echo "Begin $tag $(date +%T)"
    "${runner[@]}" bash /lab/desk/desk.sh run "turn-${side^^}" "$key" "$tag" || echo "Failed $tag"
    echo "End $tag $(date +%T)"
    test -s "$folder/desk/$tag/events.jsonl" && test -e "$folder/desk/$tag/status" || exit 3
    sleep 1
  done
done
echo All-done
