# Source this file in the same process that owns the container and monitor.
claim_slots() {
    local base=$1 count=$2 candidates=$3 slot fd
    local -a selected=() choices
    [[ "$count" =~ ^[12]$ && "$candidates" =~ ^[0-9]+(,[0-9]+)*$ ]] || return 2
    IFS=, read -ra choices <<< "$candidates"
    for slot in "${choices[@]}"; do
        exec {fd}>>"$base/.lab-slot-$slot.lock" || return 2
        if flock -n "$fd"; then
            selected+=("$slot")
            if (( ${#selected[@]} == count )); then
                local IFS=,
                device="${selected[*]}"
                return 0
            fi
        else
            exec {fd}>&-
        fi
    done
    echo 'Insufficient unclaimed idle devices' >&2
    return 1
}
