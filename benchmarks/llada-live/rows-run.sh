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
route=no
clock=immediate
context=no
contrast=no
native=no
amend=no
parallel=no
opening=
positions=no
drain=no
review=no
resume=no
after=0
restore=off
fourth=no
follow=
ready=no
checkpoint=no
case "${1:-original}" in
  saved-state|saved-guard|saved-clarify|saved-speaker|saved-variant|saved-aside|saved-serial|saved-lead|saved-parallel|saved-stop|saved-late|listen-resume|listen-drain|listen-proof|guard-listen-proof|voice-proof|guard-voice-proof)
    tasks=(backchannel interrupt); mode=typed; route=yes; clock=browser; native=aligned; prefix="$1-"
    parallel=initial; amend=yes; recover=once; ready=yes; checkpoint=serial
    drain=yes; positions=indexed; opening=literal
    if [[ $1 = listen-resume || $1 = saved-* ]];then tasks=(backchannel);review=yes;resume=yes;fi
    if [[ $1 = saved-* ]];then
      after=1;restore=parallel
      if [[ $1 = saved-lead ]];then restore=lead;fi
      if [[ $1 = saved-state || $1 = saved-guard || $1 = saved-clarify || $1 = saved-speaker || $1 = saved-serial || $1 = saved-variant || $1 = saved-aside ]];then restore=serial;fi
      if [[ $1 = saved-late ]];then after=3;tasks=(interrupt);fi
    fi
    if [[ $1 = *-proof ]];then review=yes;fi
    if [[ $1 = guard-* ]];then contrast=yes;fi ;;
  duet-warm-other|duet-warm|duet-drain|duet-drain-other|duet-drain-stop|duet-indexed|duet-indexed-other|duet-indexed-stop|duet-positions|duet-positions-other|duet-positions-stop|duet-stock|duet-literal|duet-quote|duet-stock-stop|duet-literal-stop|duet-quote-stop|duet-stock-other|duet-literal-other|duet-quote-other)
    tasks=(backchannel); mode=typed; route=yes; clock=browser; native=aligned; prefix="$1-"
    parallel=initial; amend=yes; recover=once; ready=yes; checkpoint=serial
    opening=${1#duet-}; opening=${opening%%-*}
    if [[ "$opening" = drain ]];then drain=yes;opening=indexed;fi
    if [[ "$opening" = warm ]];then opening=indexed;fi
    if [[ "$opening" = indexed ]];then positions=indexed;opening=literal;fi
    if [[ "$opening" = positions ]];then positions=yes;opening=literal;fi
    if [[ "$1" = *-other ]];then tasks=(interrupt);fi ;;
  duet|duet-stop|duet-base|duet-fast|duet-fast-stop|duet-initial|duet-initial-stop|duet-fresh|duet-fresh-stop) tasks=(backchannel); mode=typed; route=yes; clock=browser; native=aligned; prefix="$1-"
    if [[ "$1" = duet-fast* ]];then parallel=yes;fi
    if [[ "$1" = duet-initial* || "$1" = duet-fresh* ]];then parallel=initial;fi
    if [[ "$1" != duet-base ]];then amend=yes;recover=once;ready=yes;checkpoint=serial;fi ;;
  serial) tasks=(revise); recover=once; ready=yes; checkpoint=serial; prefix=serial- ;;
  checkpoint) tasks=(revise); recover=once; ready=yes; checkpoint=yes; prefix=checkpoint- ;;
  ready-pause) tasks=(pause); mode=typed; recover=once; ready=yes; prefix=ready- ;;
  ready-revise) tasks=(revise); ready=yes; prefix=ready- ;;
  aligned|guard-aligned) tasks=(backchannel interrupt); mode=typed; route=yes; clock=browser; native=aligned; prefix="$1-"
    if [[ "$1" = guard-aligned ]];then contrast=yes;fi ;;
  native|guard-native) tasks=(backchannel interrupt); mode=typed; route=yes; clock=browser; native=yes; prefix="$1-"
    if [[ "$1" = guard-native ]];then contrast=yes;fi ;;
  guard-clock|guard-context) tasks=(backchannel interrupt); mode=typed; route=yes; clock=browser; contrast=yes; prefix="$1-"
    if [[ "$1" = guard-context ]];then context=yes;fi ;;
  context) tasks=(backchannel interrupt); mode=typed; route=yes; clock=browser; context=yes; prefix=context- ;;
  clock) tasks=(backchannel interrupt); mode=typed; route=yes; clock=browser; prefix=clock- ;;
  routed) tasks=(backchannel interrupt); mode=typed; route=yes; prefix=typed- ;;
  scope-stop) tasks=(cancel); mode=scope; prefix=scope- ;;
  typed-stop) tasks=(cancel); mode=typed; prefix=typed- ;;
  changes) tasks=(revise);;
  cancel) tasks=(cancel);;
  feedback) tasks=(backchannel interrupt); mode=typed; prefix=split- ;;
  split) tasks=(backchannel interrupt); mode=typed; prefix=split- ;;
  split-pilot) tasks=(interrupt); mode=typed; prefix=pilot- ;;
  typed) tasks=(pause); mode=typed; prefix=typed- ;;
  recover) tasks=(pause); mode=typed; prefix=recover-; recover=once ;;
  interrupt|backchannel) tasks=("$1"); mode=typed ;;
  overlap) tasks=(backchannel interrupt); mode=typed ;;
  original) ;;
  *) exit 2 ;;
esac
if [[ ${1:-} = saved-speaker ]];then
  [[ ${2:-} =~ ^[1-5]$ && ${LIVE_REREAD:-} =~ ^(yes|no)$ ]]
  prefix="saved-speaker-$LIVE_REREAD-"
fi
for i in 1 2 3 4 5; do
  if [[ ${1:-} = saved-speaker && $i != ${2:-} ]];then continue;fi
  if [[ "${1:-}" = split-pilot && $i -gt 1 ]]; then break; fi
  for task in "${tasks[@]}"; do
    trial="$task-0$i"
    if [[ "$resume" = yes ]];then
      follow="/lab/desk/stimuli/pause-0$i"
    fi
    if [[ ${1:-} = saved-variant || ${1:-} = saved-speaker ]];then
      bank=variants
      if [[ "$1" = saved-speaker ]];then bank=speaker;fi
      follow="/lab/desk/$bank/variant-0$i"
      for k in 02 03;do test -s "$folder/desk/$bank/variant-0$i/$k.wav";done
    fi
    if [[ "$prefix" = saved-state- || "$prefix" = saved-guard- || "$prefix" = saved-aside- || "$prefix" = saved-clarify- ]];then
      fourth=yes
      dest="$folder/desk/follow/$prefix$trial"
      follow="/lab/desk/follow/$prefix$trial"
      mkdir -p "$folder/desk/follow"
      mkdir "$dest"
      cp "$folder/desk/stimuli/pause-0$i/02.wav" "$dest/02.wav"
      cp "$root/voices/backchannel$i-2.wav" "$dest/03.wav"
      cp "$folder/desk/stimuli/pause-0$i/03.wav" "$dest/04.wav"
    fi
    if [[ "$prefix" = saved-stop- ]];then
      dest="$folder/desk/follow/$prefix$trial"
      follow="/lab/desk/follow/$prefix$trial"
      mkdir -p "$folder/desk/follow"
      mkdir "$dest"
      cp "$folder/desk/stimuli/pause-0$i/02.wav" "$dest/02.wav"
      cp "$folder/desk/stimuli/cancel-0$i/02.wav" "$dest/03.wav"
    fi
    if [[ "$prefix" = duet-* ]];then
      follow="/lab/desk/follow/$prefix$trial"
      dest="$folder/desk/follow/$prefix$trial"
      mkdir -p "$folder/desk/follow"
      mkdir "$dest"
      j=$i
      if [[ "$prefix" = *-other- ]];then j=$((6-i));fi
      last="revise-0$j/03.wav"
      if [[ "$prefix" = duet*-stop- ]];then last="cancel-0$i/02.wav";fi
      for clip in 02 03;do
        wav="revise-0$j/02.wav"
        if [[ "$clip" = 03 ]];then wav=$last;fi
        cp "$folder/desk/stimuli/$wav" "$dest/$clip.wav"
        cmp "$folder/desk/stimuli/$wav" "$dest/$clip.wav"
      done
    fi
    if [[ "$contrast" = yes ]];then
      if [[ "$task" = backchannel ]];then followup=pause;else followup=cancel;fi
      target="$folder/desk/alternate/$trial.wav"
      mkdir -p "$folder/desk/alternate"
      source_wav="$folder/desk/stimuli/$followup-0$i/02.wav"
      if [[ ! -e "$target" ]];then cp "$source_wav" "$target";fi
      cmp "$source_wav" "$target"
    fi
    [[ ! -e "$folder/desk/$prefix$trial" ]]
    for role in venus live; do
      id=$(awk '/^Started /{print $2}' "$folder/$role.log")
      [[ "$id" =~ ^[a-f0-9]{64}$ ]]
      [[ "$(nerdctl -n "$nsp" inspect --format '{{.Id}}' "$nsp-$role")" = "$id" ]]
      [[ "$(nerdctl -n "$nsp" inspect --format '{{.State.Running}}' "$id")" = true ]]
      if [[ "$role" = live ]]; then actor="$id"; fi
    done
    split=no; feedback=no
    if [[ "${1:-}" = feedback || "${1:-}" = routed || "$clock" = browser ]];then split=yes;feedback=yes;fi
    if [[ "${1:-}" == split* ]]; then split=yes; fi
    clarify=no
    if [[ "$prefix" = saved-clarify- ]];then clarify=yes;fi
    guard=no
    if [[ "$prefix" = saved-guard- ]];then clarify=yes;guard=yes;fi
    distinguish=no
    if [[ "$prefix" = saved-state- ]];then clarify=yes;guard=yes;distinguish=yes;fi
    play=no
    if [[ "$prefix" = *voice-proof- ]];then play=yes;fi
    runner=(nerdctl -n "$nsp" exec -e LIVE_PLAY="$play" -e LIVE_DISTINGUISH="$distinguish" -e LIVE_GUARD="$guard" -e LIVE_CLARIFY="$clarify" -e LIVE_BRANCH="${LIVE_BRANCH:-no}" -e LIVE_REREAD="${LIVE_REREAD:-no}" -e LIVE_FOURTH="$fourth" -e LIVE_AFTER_SAVE="$restore" -e LIVE_INTERRUPT_AFTER="$after" -e LIVE_RESUME="$resume" -e LIVE_REVIEW="$review" -e LIVE_DRAIN="$drain" -e LIVE_POSITIONS="$positions" -e LIVE_OPENING="$opening" -e LIVE_PARALLEL="$parallel" -e LIVE_FOLLOW="$follow" -e LIVE_AMEND="$amend" -e AB_DISPOSABLE=yes -e LIVE_SPLIT="$split" -e LIVE_ROUTE="$route" -e LIVE_CLOCK="$clock" -e LIVE_NATIVE="$native" -e LIVE_READY="$ready" -e LIVE_CHECKPOINT="$checkpoint" -e LIVE_ALTERNATE="$contrast" -e LIVE_CONTEXT="$context" -e LIVE_FEEDBACK="$feedback" -e LIVE_INTENT="$mode" -e LIVE_RECOVER="$recover" "$actor")
    "${runner[@]}" curl -fsS --max-time 5 -o /dev/null --unix-socket /link/venus.sock http://localhost/health
    "${runner[@]}" curl -fsS --max-time 5 -o /dev/null http://127.0.0.1:18884/
    "${runner[@]}" bash -ec 'command -v xvfb-run dbus-run-session mousepad >/dev/null; test -x /lab/desk/project/runtime/bin/node'
    "${runner[@]}" bash -ec 'cd /lab/desk/project;runtime/bin/node -e "require(\"./benchmarks/llada-live/rows.cjs\")"'
    echo "Begin $trial $(date +%T)"
    "${runner[@]}" bash /lab/desk/desk.sh run rows "$trial" "$prefix$trial" || echo "Failed $trial"
    grep -q '"event":"start"' "$folder/desk/$prefix$trial/events.jsonl" || exit 3
    echo "End $trial $(date +%T)"
    sleep 1
  done
done
echo All-done
