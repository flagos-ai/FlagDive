#!/bin/sh
# Original recordings, no microphone or planner. Select 1/5/10 model slots
# per second independently of the Mac's 10 FPS WebRTC video track.
set -eu
export SKY_REALTIME=1 SKY_RTC=1 SKY_EARLY=1 SKY_STATUS=1 SKY_TABLE=1
export SKY_CAPTURE_HZ=10 SKY_SEND_HZ="${SKY_SEND_HZ:-10}"
export SKY_PREVIEW_HINT=0 SKY_REMEMBER=0
exec node "$(dirname "$0")/solo.cjs" "$@"
