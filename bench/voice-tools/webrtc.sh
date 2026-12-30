#!/bin/sh
# Original recordings, no microphone or planner. Select 1/5/10 model slots
# per second independently of the Mac's 10 FPS WebRTC video track.
set -eu
export FLAGDIVE_REALTIME=1 FLAGDIVE_RTC=1 FLAGDIVE_EARLY=1 FLAGDIVE_STATUS=1 FLAGDIVE_TABLE=1
export FLAGDIVE_CAPTURE_HZ=10 FLAGDIVE_SEND_HZ="${FLAGDIVE_SEND_HZ:-${SKY_SEND_HZ:-10}}"
export FLAGDIVE_PREVIEW_HINT=0 FLAGDIVE_REMEMBER=0
exec node "$(dirname "$0")/solo.cjs" "$@"
