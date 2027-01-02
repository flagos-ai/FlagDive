#!/usr/bin/env bash
# Run in a fresh subdirectory of the authorized Linux lab. No host installs.
set -euo pipefail
umask 077
: "${root:?}" "${nsp:?}" "${tag:?}"
[[ "$PWD" = "$root/desk" && "$root" != / && "$nsp" = fd-live-* ]]
[[ -f package-lock.json && ! -e lists && ! -e project ]]
mkdir lists debs pinned
base=https://mirrors.tuna.tsinghua.edu.cn/ubuntu/dists
for suite in jammy jammy-updates; do
  prefix=lists/mirrors.tencent.com_ubuntu_dists_${suite}
  curl -fsSL --proto '=https' "$base/$suite/InRelease" -o "${prefix}_InRelease"
  gpgv --keyring /usr/share/keyrings/ubuntu-archive-keyring.gpg "${prefix}_InRelease"
  for section in main universe; do
    item=$section/binary-amd64/Packages.xz
    list=${prefix}_${section}_binary-amd64_Packages
    curl -fsSL --proto '=https' "$base/$suite/$item" -o "$list.xz"
    hash=$(awk -v key="$item" '$3==key && length($1)==64 {print $1}' "${prefix}_InRelease")
    [[ "$hash" =~ ^[a-f0-9]{64}$ ]]
    echo "$hash  $list.xz" |sha256sum -c -
    xz -dc "$list.xz" > "$list"
  done
done
# This local source name matches the file names above. Resolution is offline.
printf 'deb http://mirrors.tencent.com/ubuntu %s main universe\n' jammy jammy-updates > sources.list
nerdctl -n "$nsp" run --rm --pull never --net none --name "$nsp-resolve" \
  -v "$PWD:/bench" -w /bench --entrypoint /bin/bash "$tag" -ec '
  apt-get -o Dir::Etc::sourcelist=/bench/sources.list -o Dir::Etc::sourceparts=- \
    -o Dir::State::Lists=/bench/lists -o Acquire::Languages=none --print-uris \
    --download-only --no-install-recommends -y install xvfb xdotool xclip xauth \
    mousepad netsurf-gtk fonts-wqy-zenhei dbus-x11 > plan.log'
python3 -Bu ../stage_desk.py
python3 -B - <<'PY'
import json,os
from pathlib import Path
for name in json.load(open('desktop.lock')):
    if name.startswith('pool/'):
        f=Path(name).name
        os.link(Path('debs')/f,Path('pinned')/f)
PY
