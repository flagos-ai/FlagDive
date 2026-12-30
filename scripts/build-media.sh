#!/bin/bash
# Builds the isolated capture helper and local speech recognizer. No install.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build
flags=(-parse-as-library -swift-version 5 -target arm64-apple-macosx15.0 -O)
swiftc "${flags[@]}" -D RTC FlagDive/solo/{Surface,WindowStream,PixelWindow,H264}.swift third_party/deepseek-harness/cua-macos/{DesktopInputActivity,SystemPointerInput}.swift -o .build/SurfaceRTC
swiftc "${flags[@]}" FlagDive/Transcribe.swift -o .build/LocalSpeech
swiftc "${flags[@]}" FlagDive/solo/ApplicationCommand.swift -o .build/ApplicationCommand
swiftc "${flags[@]}" -module-name FlagDiveAX FlagDive/solo/Accessibility.swift \
  third_party/deepseek-harness/cua-macos/*.swift -o .build/Accessibility
swiftc "${flags[@]}" FlagDive/Activity.swift -o .build/Activity
swiftc "${flags[@]}" FlagDive/VoiceBar.swift -o .build/VoiceBar
swiftc "${flags[@]}" FlagDive/{AudioIO,VoiceIO}.swift -o .build/VoiceIO
swiftc -O FlagDive/solo/ReadRows.swift -o .build/read-rows
swiftc -O scripts/CloseTrial.swift -o .build/CloseTrial
