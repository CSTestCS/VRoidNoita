#!/usr/bin/env bash
# Builds dist/VRoidNoita.exe (Windows) and dist/vroidnoita-linux (for testing).
set -euo pipefail
cd "$(dirname "$0")"

(cd converter && npm ci --no-audit --no-fund >/dev/null && npm run build)

rm -rf app/embed
mkdir -p app/embed/web app/embed/mod
cp converter/web/index.html converter/web/app.js app/embed/web/
cp converter/web/app.js.LEGAL.txt app/embed/web/THIRD_PARTY_LICENSES.txt
cp -r mod/. app/embed/mod/
rm -f app/embed/mod/files/avatar_data.lua app/embed/mod/files/avatar_atlas.png

mkdir -p dist
(cd app && GOTOOLCHAIN=local CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o ../dist/VRoidNoita.exe .)
(cd app && GOTOOLCHAIN=local CGO_ENABLED=0 go build -trimpath -o ../dist/vroidnoita-linux .)
ls -la dist
