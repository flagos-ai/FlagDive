#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
case "${1:-}" in
    "") target="$PWD/../.build" ;;
    --install) target="$HOME/Applications" ;;
    *) echo "Usage: $0 [--install]" >&2; exit 2 ;;
esac
mkdir -p "$target"
dst="$target/FlagDive.app"
if [[ -e "$dst" ]]; then
    [[ ! -L "$dst" && "$(plutil -extract CFBundleIdentifier raw "$dst/Contents/Info.plist")" == local.flagdive.voice ]] || exit 1
    if [[ "${1:-}" == --install ]] && pgrep -x FlagDive >/dev/null; then echo '请先退出 FlagDive'; exit 2; fi
fi
stage="$(mktemp -d "$target/.flagdive.XXXXXX")"
app="$stage/FlagDive.app"
res="$app/Contents/Resources"
mkdir -p "$app/Contents/MacOS" "$res"
cp Info.plist "$app/Contents/"
plutil -insert FlagDiveNode -string "$(command -v node)" "$app/Contents/Info.plist"
mkdir -p "$res/node_modules"
cp -R ../node_modules/ws "$res/node_modules/"
if [[ -n "${FLAGDIVE_GATEWAY-${SKY_GATEWAY:-}}" || -f gateway.local ]]; then
    node -e 'console.log(require("./gateway.cjs").gateway())' > "$res/gateway.local"
fi
for source in live.cjs desktop.cjs duplex.cjs intent.cjs rehearsal.cjs gateway.cjs; do
    node --check "$source"
    cp "$source" "$res/"
done
for wav in ../bench/fixtures/{listen,spoken-A2,spoken-B2,spoken-C3}.wav; do
    if [[ -f "$wav" ]]; then cp "$wav" "$res/"; fi
done
swiftc -swift-version 5 -O -target arm64-apple-macosx15.0 -parse-as-library Transcribe.swift -o "$app/Contents/MacOS/LocalSpeech"
codesign --force --sign - "$app/Contents/MacOS/LocalSpeech"
swiftc -swift-version 5 -O -target arm64-apple-macosx15.0 -parse-as-library AudioIO.swift WindowPreview.swift Panel.swift -o "$app/Contents/MacOS/FlagDive"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
if [[ -d "$dst" ]]; then mv "$dst" "$stage/previous.app"; fi
mv "$app" "$dst"
if [[ -e "$stage/previous.app" ]]; then echo "原版备份 $stage/previous.app"; else rmdir "$stage"; fi
echo "$dst"
