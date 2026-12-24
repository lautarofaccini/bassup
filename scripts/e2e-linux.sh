#!/bin/bash
# Runs the e2e in a Linux copy, from WSL: some Windows computers have a slow audio clock.
# Build first. From the root: wsl bash scripts/e2e-linux.sh [Playwright arguments]
set -e
SRC=$(cd "$(dirname "$0")/.." && pwd)
HOME_DIR=~/.cache/bassup-e2e
MAJOR=$(tr -dc 0-9 < "$SRC/.node-version")
PNPM=$(grep -oP '"packageManager": "pnpm@\K[0-9.]+' "$SRC/package.json")
mkdir -p "$HOME_DIR/repo" && cd "$HOME_DIR"
if ! ls -d node-v"$MAJOR".*/ > /dev/null 2>&1; then
  LATEST=https://nodejs.org/dist/latest-v$MAJOR.x
  FILE=$(curl -fsSL "$LATEST/SHASUMS256.txt" | grep -oP 'node-v[0-9.]+-linux-x64\.tar\.xz')
  curl -fsSL "$LATEST/$FILE" | tar xJ
fi
export PATH=$(echo "$HOME_DIR"/node-v"$MAJOR".*/bin):/usr/bin:/bin
command -v pnpm > /dev/null || npm install --global "pnpm@$PNPM" > /dev/null
# What the browser needs, without installing anything in the system.
if [ ! -d libs ]; then
  mkdir -p debs && (cd debs && apt-get download libnss3 libnspr4 libasound2t64 > /dev/null)
  for package in debs/*.deb; do dpkg -x "$package" libs; done
fi
export LD_LIBRARY_PATH=$HOME_DIR/libs/usr/lib/x86_64-linux-gnu
(cd "$SRC" && git -c safe.directory='*' ls-files -co --exclude-standard) > files
rsync -a --files-from=files --ignore-missing-args "$SRC/" repo/
rsync -a --delete "$SRC/apps/web/e2e/" repo/apps/web/e2e/
rsync -a --delete "$SRC/apps/web/dist/" repo/apps/web/dist/
cd repo
LEFTHOOK=0 CI=1 pnpm install --frozen-lockfile --ignore-scripts > ../install.log 2>&1 ||
  { tail -20 ../install.log && exit 1; }
cd apps/web
pnpm exec playwright install chromium > /dev/null
pnpm exec playwright test --reporter=list "$@"
