#!/bin/bash
# Builds the isolated capture helper and local speech recognizer. No install.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build
flags=(-parse-as-library -swift-version 5 -target arm64-apple-macosx15.0 -O)
swiftc "${flags[@]}" -D RTC SkyCPM/solo/{Surface,WindowStream,H264}.swift -o .build/SurfaceRTC
swiftc "${flags[@]}" SkyCPM/Transcribe.swift -o .build/LocalSpeech
swiftc "${flags[@]}" SkyCPM/solo/ApplicationCommand.swift -o .build/ApplicationCommand
swiftc "${flags[@]}" SkyCPM/Activity.swift -o .build/Activity
swiftc -O SkyCPM/solo/ReadRows.swift -o .build/read-rows
