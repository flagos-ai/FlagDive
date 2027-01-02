#!/usr/bin/env bash
# Exercise real Linux flock descriptors across independent processes.
set -eu
source "$(dirname "$0")/lease.sh"
base=$(mktemp -d)
trap 'rm -f "$base"/.lab-slot-*.lock; rmdir "$base"' EXIT
(
    claim_slots "$base" 2 0,1,2
    test "$device" = 0,1
    (claim_slots "$base" 1 0,1,2; test "$device" = 2)
    if (claim_slots "$base" 2 0,1,2); then exit 3; fi
    if (claim_slots "$base" 1 '0,error'); then exit 4; fi
)
claim_slots "$base" 2 0,1,2
test "$device" = 0,1
echo 'leases OK'
