#!/usr/bin/env bash
# Run inside the disposable, non-networked inference container only.
set -euo pipefail
umask 077
cd /lab/desk
[[ "$PWD" = /lab/desk && -f /lab/fc.yaml && -f /lab/desk/desktop.lock ]]
[[ -f /.dockerenv || -f /run/.containerenv || -n "${AB_DISPOSABLE:-}" ]]
case "${1:-}" in
  install)
    [[ "${AB_DISPOSABLE:-}" = yes ]]
    export DEBIAN_FRONTEND=noninteractive
    python3 -B - <<'PY'
import hashlib,json
from pathlib import Path
files={Path(k).name:v for k,v in json.load(open('desktop.lock')).items() if k.startswith('pool/')}
if not files or {p.name for p in Path('pinned').glob('*.deb')} != files.keys():
    raise SystemExit("Package set changed")
for name,digest in files.items():
    if hashlib.sha256((Path('pinned')/name).read_bytes()).hexdigest()!=digest:
        raise SystemExit("Invalid package")
PY
    dpkg -i pinned/*.deb
    cd project
    ./runtime/bin/node -e 'import("./FlagDive/pi/runtime.mjs").then(m=>console.log(typeof m.createRuntime))'
    ;;
  run)
    [[ "$4" =~ ^[a-z0-9-]+$ ]]
    limit=80
    actor=desk-run.cjs
    if [[ "$2" =~ ^turn-[ABIJKL]$ ]]; then
      [[ "$3" =~ ^(cancel|pause|revise|backchannel|interrupt)-0[1-5]$ ]]
      actor=ab-turns.cjs
      limit=85
    elif [[ "$2" = rows ]]; then
      [[ -S /link/venus.sock && "$3" =~ ^(cancel|pause|revise|backchannel|interrupt)-0[1-5]$ ]]
      actor=rows.cjs
      limit=120
    else
      [[ "$2" =~ ^[ABCD]$ && "$3" =~ ^input[1-5]$ ]]
    fi
    if [[ "$2" = D ]]; then
      [[ "$FD_VOICE_LINK" =~ ^ab-[a-z0-9-]+$ && -S "/lab/hfenv/$FD_VOICE_LINK/live.sock" ]]
      export LIVE_PROFILE=gui
      actor=joined.cjs
    elif [[ "$2" = C ]]; then
      [[ -S /link/venus.sock && -f /lab/livehf/examples/agent_venus/bridge.py ]]
      actor=joined.cjs
    fi
    run=$PWD/$4
    mkdir "$run"
    export LANG=C.UTF-8 NO_AT_BRIDGE=1 HOME=/tmp/user AB_ISOLATED=yes
    export HF_HUB_OFFLINE=1 PYTHONNOUSERSITE=1
    # An opaque path keeps the arm and input index out of the picture.
    trial=$(mktemp -d /tmp/fd-XXXXXXXX)
    export HOME="$trial"
    cd "$trial"
    set +e
    timeout "$limit" xvfb-run -a -s "-screen 0 960x640x24 -nolisten tcp" dbus-run-session -- \
      /lab/desk/project/runtime/bin/node /lab/desk/project/benchmarks/llada-live/"$actor" "$2" "$3" \
      > "$run/events.jsonl" 2>"$run/stderr.log"
    rc=$?
    set -e
    cp -t "$run" -- Note.txt *.png
    echo "$rc" >"$run/status"
    exit "$rc"
    ;;
  *) exit 2 ;;
esac
